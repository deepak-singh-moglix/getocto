import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { BillingAccess, BillingView, PlanInput } from '@octo/shared';
import { langOf } from '../common/i18n';
import { IST_TZ, publicUrl } from '../common/util';
import { Wire } from '../common/wire';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { SharingService } from '../core/sharing.service';
import { BILLING } from '../flows/text/billing.text';
import {
  BillingPaymentRepository,
  CompanyRepository,
  CouponRedemptionRepository,
  CouponRepository,
  PlanRepository,
  SubscriptionRepository,
} from '../repositories';
import type { SubscriptionPatch } from '../repositories';
import { Coupon, Plan, Subscription } from '../schemas';
import {
  accessOf,
  addMonths,
  amountOff,
  AUTOPAY_ON,
  couponProblem,
  current,
  discountMonths,
  firstSubscription,
  gstOn,
  reminderDue,
  settle,
  withGst,
} from './billing.rules';
import { BillingService } from './billing.service';
import { cleanGstin } from './invoice.pdf';

/** The free trial is at most 21 days (and 21 by default). */
export const MAX_TRIAL_DAYS = 21;
import { RazorpayGateway } from './razorpay.gateway';

type Ref = string;

/** Monthly charges on a subscription with no end (Razorpay needs a count): 10 years. */
const OPEN_ENDED_MONTHS = 120;
const PLAN_CACHE_MS = 60_000;
/** Razorpay states in which the page we made is still the one to use. */
const REUSABLE = ['created', 'authenticated', 'active', 'pending'];
const NO_RAZORPAY: SubscriptionPatch = { razorpaySubscriptionId: null, razorpayStatus: null, shortUrl: null };

const day = (d: Date | string) => new Date(d).toLocaleDateString('en-IN', { timeZone: IST_TZ, day: 'numeric', month: 'short', year: 'numeric' });

/** One line for the owner: what the subscription means today. */
export function headline(
  s: Pick<Subscription, 'status' | 'trialEndsAt' | 'currentPeriodEnd' | 'graceEndsAt' | 'razorpayStatus'>,
  access: BillingAccess,
): string {
  const autopay = AUTOPAY_ON.includes(s.razorpayStatus ?? '') ? ' · auto-pay is on' : '';
  if (s.status === 'trialing') return `Free trial till ${day(s.trialEndsAt!)}${autopay}`;
  if (s.status === 'active') return s.currentPeriodEnd ? `Paid till ${day(s.currentPeriodEnd)}${autopay}` : `Active${autopay}`;
  if (s.status === 'free') return s.currentPeriodEnd ? `Free till ${day(s.currentPeriodEnd)}` : 'Free';
  if (s.status === 'cancelled') return access === 'full' && s.currentPeriodEnd ? `Cancelled · works till ${day(s.currentPeriodEnd)}` : 'Cancelled · read-only';
  return access === 'full' && s.graceEndsAt ? `Payment due · full access till ${day(s.graceEndsAt)}` : 'Payment overdue · the bot takes no new entries';
}

@Injectable()
export class BillingServiceImpl implements BillingService {
  private readonly log = new Logger(BillingService.name);
  private planCache: { plan: Plan; at: number } | null = null;

  constructor(
    private readonly plans: PlanRepository,
    private readonly subs: SubscriptionRepository,
    private readonly coupons: CouponRepository,
    private readonly redemptions: CouponRedemptionRepository,
    private readonly payments: BillingPaymentRepository,
    private readonly companies: CompanyRepository,
    private readonly razorpay: RazorpayGateway,
    private readonly dir: DirectoryService,
    private readonly sharing: SharingService,
    private readonly messaging: MessagingService,
  ) {}

  async plan(): Promise<Plan> {
    if (this.planCache && Date.now() - this.planCache.at < PLAN_CACHE_MS) return this.planCache.plan;
    const plan = await this.plans.standard();
    this.planCache = { plan, at: Date.now() };
    return plan;
  }

  async updatePlan(patch: PlanInput): Promise<Plan> {
    const plan = await this.plan();
    const whole = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
    const set: Omit<PlanInput, 'seller'> & { seller?: Plan['seller'] } = {};
    if (patch.name !== undefined) set.name = String(patch.name).trim().slice(0, 60) || plan.name;
    if (patch.amount !== undefined && !whole((set.amount = patch.amount), 1, 1_000_000)) throw new BadRequestException('Price: whole rupees, 1 or more');
    if (patch.gstPercent !== undefined && !whole((set.gstPercent = patch.gstPercent), 0, 28)) throw new BadRequestException('GST: 0–28%');
    if (patch.trialDays !== undefined && !whole((set.trialDays = patch.trialDays), 0, MAX_TRIAL_DAYS))
      throw new BadRequestException(`Trial: 0–${MAX_TRIAL_DAYS} days`);
    if (patch.graceDays !== undefined && !whole((set.graceDays = patch.graceDays), 0, 60)) throw new BadRequestException('Grace: 0–60 days');
    if (patch.seller) set.seller = sellerOf(patch.seller);
    const saved = await this.plans.update(plan.id, set);
    this.planCache = null;
    if (!saved) throw new NotFoundException('Plan not found');
    return saved;
  }

  async subscription(companyId: Ref): Promise<Subscription> {
    const plan = await this.plan();
    let sub: Subscription | null = await this.subs.ofCompany(companyId);
    if (!sub) {
      const company = await this.companies.byId(companyId);
      if (!company) throw new NotFoundException('Company not found');
      sub = await this.subs.ensure(companyId, firstSubscription(company.createdAt, plan));
    }
    // While nobody can pay (no Razorpay keys), nothing lapses.
    const patch = this.razorpay.enabled() ? settle(sub, new Date(), plan.graceDays) : null;
    return patch ? ((await this.subs.update(companyId, patch)) ?? { ...sub, ...patch }) : sub;
  }

  async access(companyId: Ref): Promise<BillingAccess> {
    if (!this.razorpay.enabled()) return 'full';
    return accessOf(await this.subscription(companyId), new Date(), (await this.plan()).graceDays);
  }

  async view(companyId: Ref): Promise<Wire<BillingView>> {
    const [plan, sub] = await Promise.all([this.plan(), this.subscription(companyId)]);
    const [coupon, payments] = await Promise.all([sub.couponId ? this.coupons.byId(sub.couponId) : null, this.payments.latest(companyId, 24)]);
    const shared = await this.sharing.ofPayments(
      companyId,
      payments.map((p) => p.id),
    );
    const enabled = this.razorpay.enabled();
    const access = enabled ? accessOf(sub, new Date(), plan.graceDays) : 'full';
    const autopay = AUTOPAY_ON.includes(sub.razorpayStatus ?? '');
    const freeForGood = sub.status === 'free' && !sub.currentPeriodEnd;
    const pending = !autopay && REUSABLE.includes(sub.razorpayStatus ?? '');
    const key = this.razorpay.publicKey();
    const amount = sub.status === 'free' ? 0 : sub.amount;
    return {
      status: sub.status,
      access,
      headline: headline(sub, access),
      planName: plan.name,
      listPrice: sub.listPrice ?? plan.amount,
      amount,
      gstPercent: plan.gstPercent,
      gst: gstOn(amount, plan.gstPercent),
      total: withGst(amount, plan.gstPercent),
      coupon: coupon ? { code: coupon.code, note: coupon.note } : null,
      trialEndsAt: sub.trialEndsAt ?? null,
      currentPeriodEnd: sub.currentPeriodEnd ?? null,
      graceEndsAt: sub.status === 'past_due' ? (sub.graceEndsAt ?? null) : null,
      // Once auto-pay is on there is nothing left to set up: no link.
      payUrl: pending ? (sub.shortUrl ?? null) : null,
      checkout: pending && sub.razorpaySubscriptionId && key ? { key, subscriptionId: sub.razorpaySubscriptionId } : null,
      canSubscribe: enabled && !freeForGood && !autopay,
      canCancel: enabled && autopay && sub.status !== 'cancelled',
      paymentsEnabled: enabled,
      details: { name: sub.billingDetails?.name || '', gstin: sub.billingDetails?.gstin ?? null, address: sub.billingDetails?.address ?? null },
      payments: payments.map((p) => ({
        id: p.id,
        amount: p.amount,
        gst: p.gst,
        status: p.status,
        method: p.method ?? null,
        periodStart: p.periodStart ?? null,
        periodEnd: p.periodEnd ?? null,
        failureReason: p.failureReason ?? null,
        razorpayPaymentId: p.razorpayPaymentId,
        invoiceNumber: p.invoice?.number ?? null,
        shares: shared.filter((s) => s.paymentId === String(p.id)).map(({ paymentId: _, ...row }) => row),
        createdAt: p.createdAt,
      })),
    };
  }

  async subscribe(companyId: Ref): Promise<Wire<BillingView>> {
    if (!this.razorpay.enabled()) throw new ServiceUnavailableException('Online payment is not set up yet. Please contact OCTO.');
    const sub = await this.subscription(companyId);
    if (sub.status === 'free' && !sub.currentPeriodEnd) throw new BadRequestException('OCTO is free for your company; there is nothing to pay.');
    if (sub.razorpaySubscriptionId && REUSABLE.includes(sub.razorpayStatus ?? '') && sub.shortUrl) return this.view(companyId);

    const plan = await this.plan();
    const listPrice = sub.listPrice ?? plan.amount;
    const coupon = sub.couponId && (sub.discountMonthsLeft ?? 1) > 0 ? await this.coupons.byId(sub.couponId) : null;
    const amount = coupon ? listPrice - amountOff(listPrice, coupon) : listPrice;
    if (amount <= 0) throw new BadRequestException('Nothing to pay with this coupon.');
    // Razorpay charges the price plus GST; each total has its own Razorpay plan.
    const charge = withGst(amount, plan.gstPercent);
    const planId = await this.razorpayPlan(plan, charge);
    const rz = await this.razorpay.createSubscription({
      planId,
      totalCount: coupon && sub.discountMonthsLeft ? sub.discountMonthsLeft : OPEN_ENDED_MONTHS,
      startAt: this.firstChargeAt(sub),
      notes: { companyId: String(companyId), plan: plan.code },
    });
    this.log.log(`subscribe: CREATED - company: ${companyId} - razorpay: ${rz.id} - amount: ${amount} + GST = ${charge}`);
    await this.subs.update(companyId, {
      amount,
      listPrice,
      ...(coupon ? {} : { couponId: null, discountMonthsLeft: null }),
      razorpaySubscriptionId: rz.id,
      razorpayStatus: rz.status,
      shortUrl: rz.shortUrl,
    });
    return this.view(companyId);
  }

  async redeem(companyId: Ref, code: string): Promise<Wire<BillingView>> {
    const coupon = code ? await this.coupons.byCode(String(code)) : null;
    if (!coupon) throw new NotFoundException('No such coupon.');
    const problem =
      couponProblem(coupon, companyId, new Date()) ?? ((await this.redemptions.used(companyId, coupon.id)) ? 'You have already used this coupon.' : null);
    if (problem) throw new BadRequestException(problem);
    const [plan, sub] = await Promise.all([this.plan(), this.subscription(companyId)]);
    const listPrice = sub.listPrice ?? plan.amount;
    const off = amountOff(listPrice, coupon);
    if (off < listPrice && AUTOPAY_ON.includes(sub.razorpayStatus ?? ''))
      throw new BadRequestException('Auto-pay is already on at the current price. Ask OCTO to cancel it first, then use the coupon.');
    if (!(await this.coupons.claimUse(coupon.id))) throw new BadRequestException('This coupon has been used up.');
    try {
      await this.redemptions.create({ companyId: String(companyId), couponId: coupon.id, amountOff: off });
    } catch {
      await this.coupons.releaseUse(coupon.id);
      throw new BadRequestException('You have already used this coupon.');
    }
    this.log.log(`redeem: USED - company: ${companyId} - coupon: ${coupon.code} - off: ${off}/${listPrice}`);
    if (off >= listPrice) return this.makeFree(companyId, sub, discountMonths(coupon), `Coupon ${coupon.code}`, coupon);
    await this.dropUnusedRazorpay(sub);
    await this.subs.update(companyId, { couponId: coupon.id, amount: listPrice - off, listPrice, discountMonthsLeft: discountMonths(coupon), ...NO_RAZORPAY });
    return this.view(companyId);
  }

  async markFree(companyId: Ref, months: number | null, reason: string): Promise<Wire<BillingView>> {
    if (months !== null && !(Number.isInteger(months) && months >= 1 && months <= 120)) throw new BadRequestException('Months: 1–120, or empty for always');
    return this.makeFree(companyId, await this.subscription(companyId), months, reason.trim().slice(0, 120) || 'Free (OCTO team)');
  }

  async requirePayment(companyId: Ref): Promise<Wire<BillingView>> {
    const [plan, sub] = await Promise.all([this.plan(), this.subscription(companyId)]);
    if (sub.status !== 'free') throw new BadRequestException('Only a free company can be switched to paid.');
    const graceEndsAt = new Date(Date.now() + plan.graceDays * 86_400_000);
    await this.subs.update(companyId, {
      status: 'past_due',
      graceEndsAt,
      freeReason: null,
      couponId: null,
      discountMonthsLeft: null,
      amount: sub.listPrice ?? plan.amount,
    });
    return this.view(companyId);
  }

  async cancel(companyId: Ref): Promise<Wire<BillingView>> {
    const sub = await this.subscription(companyId);
    if (sub.status === 'cancelled') return this.view(companyId);
    if (sub.razorpaySubscriptionId && REUSABLE.includes(sub.razorpayStatus ?? '')) {
      const paid = sub.razorpayStatus === 'active';
      const rz = await this.razorpay.cancelSubscription(sub.razorpaySubscriptionId, paid);
      await this.subs.update(companyId, { razorpayStatus: rz.status });
    }
    await this.subs.update(companyId, {
      status: 'cancelled',
      currentPeriodEnd: worksTill(sub, new Date()),
      // Auto-pay is off from now on, even while Razorpay keeps the paid month "active" till it ends.
      ...(sub.razorpaySubscriptionId ? { razorpayStatus: 'cancelled' } : {}),
      lastReminder: null,
    });
    this.log.log(`cancel: DONE - company: ${companyId} - works till: ${worksTill(sub, new Date()).toISOString()}`);
    await this.noteCancelled(companyId).catch((e) => this.log.error(`cancel: NOT TOLD - company: ${companyId} - ${e.message}`));
    return this.view(companyId);
  }

  async noteCancelled(companyId: Ref) {
    const sub = await this.subscription(companyId);
    const till = sub.currentPeriodEnd && new Date(sub.currentPeriodEnd).getTime() > Date.now() ? day(sub.currentPeriodEnd) : null;
    await this.tellOwner(companyId, 'cancelled', (t, url) => t.cancelled(till, url));
  }

  async noteAutopayOn(companyId: Ref, chargeAt: Date) {
    const [plan, sub] = await Promise.all([this.plan(), this.subscription(companyId)]);
    const total = `₹${withGst(sub.amount, plan.gstPercent).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
    await this.tellOwner(companyId, 'autopay_on', (t, url) => t.autopayOn(total, day(chargeAt), url));
  }

  /** A billing WhatsApp to the owner, in their language, with the portal billing page link. */
  private async tellOwner(companyId: Ref, kind: string, build: (t: ReturnType<typeof BILLING>, url: string) => string) {
    const [owner, company] = await Promise.all([this.dir.owner(String(companyId)), this.companies.byId(companyId)]);
    if (!owner) return;
    const text = build(BILLING(langOf(owner, company)), `${publicUrl()}/dash/billing`);
    await this.messaging.sendProactive(
      owner.phone,
      { kind: 'text', text },
      { kind: 'template', name: 'octo_billing', language: 'hi', params: [text], preview: text },
      { billing: kind },
    );
  }

  async viewFor(phone: string) {
    return this.view(await this.ownerCompany(phone));
  }

  async cancelFor(phone: string) {
    return this.cancel(await this.ownerCompany(phone));
  }

  async subscribeFor(phone: string) {
    return this.subscribe(await this.ownerCompany(phone));
  }

  async redeemFor(phone: string, code: string) {
    return this.redeem(await this.ownerCompany(phone), code);
  }

  async reminderDue(companyId: Ref) {
    if (!this.razorpay.enabled()) return null;
    const [plan, sub] = await Promise.all([this.plan(), this.subscription(companyId)]);
    return reminderDue(sub, new Date(), plan.graceDays);
  }

  async reminded(companyId: Ref, key: string) {
    await this.subs.update(companyId, { lastReminder: key });
  }

  private async ownerCompany(phone: string) {
    const actor = await this.dir.resolve(phone);
    if (actor.kind !== 'user' || actor.user.role !== 'OWNER') throw new ForbiddenException('Only the owner manages the subscription.');
    return actor.company.id;
  }

  /** Free from today (or from the end of what is already paid or on trial) for `months`, or for good. */
  private async makeFree(companyId: Ref, sub: Subscription, months: number | null, reason: string, coupon?: Coupon) {
    await this.dropUnusedRazorpay(sub, true);
    const now = new Date();
    const s = current(sub, now, 0);
    const paidTill = [s.status === 'trialing' ? s.trialEndsAt : null, s.status === 'active' ? s.currentPeriodEnd : null]
      .map((d) => (d ? new Date(d) : null))
      .find((d) => d && d > now);
    const start = paidTill ?? now;
    await this.subs.update(companyId, {
      status: 'free',
      freeReason: reason,
      couponId: coupon?.id ?? null,
      discountMonthsLeft: null,
      currentPeriodStart: start,
      currentPeriodEnd: months === null ? null : addMonths(start, months),
      graceEndsAt: null,
      lastReminder: null,
      ...NO_RAZORPAY,
    });
    return this.view(companyId);
  }

  /** Stops a Razorpay subscription that would charge the old price: one not set up yet, or (stopPaid) any. */
  private async dropUnusedRazorpay(sub: Subscription, stopPaid = false) {
    if (!sub.razorpaySubscriptionId || !REUSABLE.includes(sub.razorpayStatus ?? '')) return;
    if (!stopPaid && sub.razorpayStatus !== 'created') return;
    try {
      await this.razorpay.cancelSubscription(sub.razorpaySubscriptionId, false);
    } catch (e) {
      this.log.warn(`cancel razorpay ${sub.razorpaySubscriptionId}: ${e?.message ?? e}`);
    }
  }

  /** The Razorpay plan for this total (GST included), made the first time it is charged. */
  private async razorpayPlan(plan: Plan, amount: number): Promise<string> {
    const known = plan.razorpayPlans.find((p) => p.amount === amount);
    if (known) return known.planId;
    const planId = await this.razorpay.createPlan(`${plan.name} ₹${amount}`, amount);
    await this.plans.addRazorpayPlan(plan.id, amount, planId);
    this.planCache = null;
    return planId;
  }

  /** The first charge waits for the trial, free or paid time already given. */
  private firstChargeAt(sub: Subscription): Date | null {
    const now = Date.now();
    const end = sub.status === 'trialing' ? sub.trialEndsAt : ['active', 'free', 'cancelled'].includes(sub.status) ? sub.currentPeriodEnd : null;
    return end && new Date(end).getTime() > now ? new Date(end) : null;
  }
}

/** OCTO's invoice details from the admin console; a bad GSTIN is refused. */
function sellerOf(x: Partial<{ name: string; gstin: string | null; address: string | null }>) {
  try {
    return {
      name:
        String(x.name ?? '')
          .trim()
          .slice(0, 100) || 'OCTO',
      gstin: cleanGstin(x.gstin),
      address:
        String(x.address ?? '')
          .trim()
          .slice(0, 300) || null,
    };
  } catch (e) {
    throw new BadRequestException(e.message);
  }
}

/**
 * Until when a cancelled company keeps full access: the month already paid for, or the rest of
 * its free trial; otherwise (nothing paid, or in grace) it turns read-only now.
 */
export function worksTill(s: Pick<Subscription, 'status' | 'currentPeriodEnd' | 'trialEndsAt'>, now: Date): Date {
  const later = (d?: Date | null) => (d && new Date(d).getTime() > now.getTime() ? new Date(d) : null);
  if (s.status === 'active') return later(s.currentPeriodEnd) ?? now;
  if (s.status === 'trialing') return later(s.trialEndsAt) ?? now;
  return now;
}
