import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'crypto';
import { BillingEventRepository, BillingPaymentRepository, PlanRepository, SubscriptionRepository } from '../repositories';
import type { SubscriptionPatch } from '../repositories';
import { Subscription } from '../schemas';
import { addDays, gstPart, statusFromRazorpay } from './billing.rules';
import { BillingService } from './billing.service';
import { BillingWebhookService, WebhookResult } from './billing-webhook.service';
import { InvoiceService } from './invoice.service';
import { RazorpayGateway, RazorpaySubscription } from './razorpay.gateway';
import { subscriptionOf } from './razorpay.gateway.impl';

const HANDLED = [
  'subscription.authenticated',
  'subscription.activated',
  'subscription.charged',
  'subscription.pending',
  'subscription.halted',
  'subscription.cancelled',
  'subscription.completed',
  'payment.failed',
];

/** A Razorpay payment entity → the fields we keep (paise → rupees). */
export function paymentOf(e: any, gstPercent: number) {
  const amount = Math.round(Number(e?.amount ?? 0)) / 100;
  return {
    razorpayPaymentId: String(e?.id ?? ''),
    razorpayInvoiceId: e?.invoice_id ?? null,
    amount,
    gst: gstPart(amount, gstPercent),
    method: e?.method ?? null,
    failureReason: e?.error_description ?? e?.error_reason ?? null,
  };
}

/** The first charge is over an hour away (a charge sooner is told by its own invoice message). */
export function laterCharge(rz: RazorpaySubscription | null, now = Date.now()): boolean {
  return !!rz?.chargeAt && rz.chargeAt.getTime() > now + 3_600_000;
}

@Injectable()
export class BillingWebhookServiceImpl implements BillingWebhookService {
  private readonly log = new Logger(BillingWebhookService.name);

  constructor(
    private readonly razorpay: RazorpayGateway,
    private readonly events: BillingEventRepository,
    private readonly subs: SubscriptionRepository,
    private readonly payments: BillingPaymentRepository,
    private readonly plans: PlanRepository,
    private readonly billing: BillingService,
    private readonly invoices: InvoiceService,
  ) {}

  async receive(rawBody: Buffer | undefined, signature: string, eventId: string, body: any): Promise<WebhookResult> {
    if (!rawBody || !this.razorpay.verifyWebhook(rawBody, signature)) {
      this.log.warn('webhook: REFUSED - bad or missing X-Razorpay-Signature');
      throw new UnauthorizedException('Bad signature');
    }
    const event = String(body?.event ?? '');
    if (!HANDLED.includes(event)) return { ok: true, event, skipped: 'ignored_event' };
    const rz = body?.payload?.subscription?.entity ? subscriptionOf(body.payload.subscription.entity) : null;
    const payment = body?.payload?.payment?.entity ?? null;
    const rzId = rz?.id || payment?.subscription_id || null;
    const id = eventId || createHash('sha256').update(rawBody).digest('hex');
    if (!(await this.events.claim(id, event, rzId))) return { ok: true, event, skipped: 'duplicate' };
    try {
      const skipped = await this.apply(event, rzId, rz, payment);
      this.log.log(`webhook: ${event} - razorpay: ${rzId ?? '-'}${skipped ? ` - skipped: ${skipped}` : ''}`);
      return skipped ? { ok: true, event, skipped } : { ok: true, event };
    } catch (e) {
      // Not applied: forget it, so Razorpay's retry gets another go.
      await this.events.release(id);
      throw e;
    }
  }

  private async apply(event: string, rzId: string | null, rz: RazorpaySubscription | null, payment: any): Promise<WebhookResult['skipped'] | null> {
    const sub = rzId ? await this.subs.byRazorpayIdAnyCompany(rzId) : null;
    if (!sub) return 'unknown_subscription';
    const plan = await this.plans.standard();
    if (payment && (event === 'subscription.charged' || event === 'payment.failed')) {
      const saved = await this.payments.record(sub.companyId, {
        companyId: sub.companyId,
        subscriptionId: sub.id,
        ...paymentOf(payment, plan.gstPercent),
        status: event === 'payment.failed' ? 'failed' : 'captured',
        periodStart: rz?.currentStart ?? null,
        periodEnd: rz?.currentEnd ?? null,
      });
      // The invoice is numbered now and sent to the owner; if that fails it is issued the first time someone opens it.
      if (saved?.status === 'captured')
        await this.invoices.notifyPaid(sub.companyId, saved.id).catch((e) => this.log.error(`invoice: FAILED - payment: ${saved.id} - ${e.message}`));
    }
    if (event === 'payment.failed') return null;
    const patch = this.patchFor(event, sub, rz, plan.graceDays);
    if (patch) await this.subs.update(sub.companyId, patch);
    // Stopped outside OCTO (the owner's UPI app or bank): tell the owner, as a cancel in OCTO does.
    if (patch?.status === 'cancelled' && sub.status !== 'cancelled')
      await this.billing.noteCancelled(sub.companyId).catch((e) => this.log.error(`cancel: NOT TOLD - company: ${sub.companyId} - ${e.message}`));
    // Auto-pay set up (or set up again) with the first charge later: say so; a charge now sends the invoice instead.
    if (event === 'subscription.authenticated' && sub.status !== 'free' && patch?.razorpayStatus && laterCharge(rz))
      await this.billing
        .noteAutopayOn(sub.companyId, rz!.chargeAt!)
        .catch((e) => this.log.error(`autopay on: NOT TOLD - company: ${sub.companyId} - ${e.message}`));
    if (event === 'subscription.charged' && sub.couponId && (sub.discountMonthsLeft ?? 0) > 0) await this.subs.useDiscountMonth(sub.companyId);
    if (event === 'subscription.completed') await this.afterDiscount(sub);
    return null;
  }

  /** The subscription's new state for a Razorpay event (a free company stays free). */
  private patchFor(event: string, sub: Subscription, rz: RazorpaySubscription | null, graceDays: number): SubscriptionPatch | null {
    const patch: SubscriptionPatch = rz?.status ? { razorpayStatus: rz.status } : {};
    // Cancelled by OCTO: Razorpay may still call the old auto-pay "active" till its paid month ends; ignore it.
    if (sub.status === 'cancelled' && sub.razorpayStatus === 'cancelled') return {};
    if (sub.status === 'free' || event === 'subscription.completed') return patch;
    // Auto-pay set up again after cancelling, with paid time left: back to active.
    if (event === 'subscription.authenticated' && sub.status === 'cancelled' && sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > new Date())
      return { ...patch, status: 'active', lastReminder: null };
    const status = event === 'subscription.authenticated' ? null : statusFromRazorpay(rz?.status ?? '');
    if (event === 'subscription.activated' || event === 'subscription.charged' || status === 'active') {
      Object.assign(patch, { status: 'active', graceEndsAt: null, trialEndsAt: null, lastReminder: null });
      if (rz?.currentStart) patch.currentPeriodStart = rz.currentStart;
      if (rz?.currentEnd) patch.currentPeriodEnd = rz.currentEnd;
    } else if (status === 'past_due') {
      Object.assign(patch, { status: 'past_due', graceEndsAt: sub.graceEndsAt ?? addDays(new Date(), graceDays) });
    } else if (status === 'cancelled') {
      patch.status = 'cancelled';
    }
    return patch;
  }

  /** A coupon's discounted months are over: the company goes back to the full price on a new auto-pay. */
  private async afterDiscount(sub: Subscription) {
    if (sub.status === 'free') return;
    await this.subs.update(sub.companyId, {
      couponId: null,
      discountMonthsLeft: null,
      amount: sub.listPrice ?? sub.amount,
      razorpaySubscriptionId: null,
      razorpayStatus: null,
      shortUrl: null,
      lastReminder: null,
    });
    try {
      await this.billing.subscribe(sub.companyId);
    } catch (e) {
      // The daily reminder offers auto-pay again; the event itself is done.
      this.log.warn(`after discount, company ${sub.companyId}: ${e?.message ?? e}`);
    }
  }
}
