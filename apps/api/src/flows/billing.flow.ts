import { Injectable, Logger } from '@nestjs/common';
import { langOf } from '../common/i18n';
import { STOP_WISH_RE } from '../ai/heuristic.engine';
import { Intent } from '../common/types';
import { publicUrl } from '../common/util';
import { BillingService, READ_ONLY_INTENTS } from '../billing/billing.service';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { CompanyRepository } from '../repositories';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { BILLING } from './text/billing.text';
import { Turn } from './turn';

const OPEN: readonly string[] = READ_ONLY_INTENTS;

/**
 * OCTO's own subscription in the chat: "subscription" shows it with the auto-pay link,
 * "cancel subscription" asks once and stops the auto-pay, the daily reminder goes to the owner,
 * and once access is read-only new entries get the pay link.
 */
@Injectable()
export class BillingFlow implements FlowHandler {
  private readonly log = new Logger(BillingFlow.name);

  constructor(
    private readonly billing: BillingService,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
    private readonly companyRepo: CompanyRepository,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: { SUBSCRIPTION: (t) => this.status(t) },
      buttons: {
        bill_pay: (t) => this.status(t),
        bill_stop: (t) => this.askStop(t),
        bill_stop_yes: (t) => this.stop(t),
        bill_stop_no: (t) => t.reply(BILLING(t).stopKept),
      },
    };
  }

  /** Read-only access: questions and reports go through, new entries get the pay link. */
  async gate(turn: Turn, intent: Intent): Promise<boolean> {
    if (OPEN.includes(intent)) return true;
    if ((await this.billing.access(turn.company.id)) === 'full') return true;
    const t = BILLING(turn);
    if (turn.user.role !== 'OWNER') await turn.reply(t.lockedSupervisor);
    else await turn.reply(t.locked(await this.payUrl(turn.company.id)));
    return false;
  }

  /** "subscription": the status, and for the owner the auto-pay link when one is needed. */
  async status(turn: Turn) {
    const t = BILLING(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerOnly);
    if (STOP_WISH_RE.test(turn.msg.text ?? '')) return this.askStop(turn);
    const view = await this.billing.view(turn.company.id);
    const headline = String(view.headline);
    if (view.status === 'free' && !view.currentPeriodEnd) return turn.reply(t.free(headline));
    let text = view.status === 'free' ? t.free(headline) : t.status(headline, view.amount, view.total);
    if (view.canSubscribe) {
      const url = await this.payUrl(turn.company.id);
      text += url ? t.payLink(url) : '';
    } else if (!view.paymentsEnabled) text += t.notSetUp;
    if (view.canCancel) return turn.reply({ kind: 'buttons', text, buttons: [{ id: 'bill_stop', title: t.stopButton }] });
    return turn.reply(text);
  }

  /** "cancel subscription": one question before the auto-pay stops. */
  async askStop(turn: Turn) {
    const t = BILLING(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerOnly);
    const view = await this.billing.view(turn.company.id);
    if (!view.canCancel) return turn.reply(t.stopNotOn(String(view.headline)));
    return turn.reply({
      kind: 'buttons',
      text: t.stopAsk(String(view.headline)),
      buttons: [
        { id: 'bill_stop_yes', title: t.stopYes },
        { id: 'bill_stop_no', title: t.stopNo },
      ],
    });
  }

  /** "Yes, stop it": the same cancel as the dashboard; BillingService tells the owner it stopped. */
  async stop(turn: Turn) {
    const t = BILLING(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerOnly);
    const view = await this.billing.view(turn.company.id);
    if (!view.canCancel) return turn.reply(t.stopNotOn(String(view.headline)));
    try {
      await this.billing.cancel(turn.company.id);
    } catch (e) {
      this.log.error(`stop: FAILED - company: ${turn.company.id} - ${e?.message ?? e}`);
      return turn.reply(`${t.stopFailed}\n${publicUrl()}/dash/billing`);
    }
  }

  /** Scheduler: the reminder due today to the owner, with the auto-pay link. Returns messages sent. */
  async nudge(companyId: string): Promise<number> {
    const due = await this.billing.reminderDue(companyId);
    if (!due) return 0;
    const owner = await this.dir.owner(companyId);
    if (!owner) return 0;
    const t = BILLING(langOf(owner, await this.companyRepo.byId(companyId)));
    const url = await this.payUrl(companyId);
    const text = t.reminder[due.kind](due.daysLeft) + (url ? t.payLink(url) : '');
    await this.messaging.sendProactive(
      owner.phone,
      { kind: 'text', text },
      { kind: 'template', name: 'octo_billing', language: 'hi', params: [text], preview: text },
      { billing: due.kind },
    );
    await this.billing.reminded(companyId, due.key);
    return 1;
  }

  /** Razorpay's auto-pay page (made if needed); the portal billing page when Razorpay cannot make one. */
  private async payUrl(companyId: string): Promise<string | null> {
    try {
      const v = await this.billing.subscribe(companyId);
      if (v.payUrl) return String(v.payUrl);
    } catch (e) {
      this.log.warn(`pay link for ${companyId}: ${e?.message ?? e}`);
    }
    return `${publicUrl()}/dash/billing`;
  }
}
