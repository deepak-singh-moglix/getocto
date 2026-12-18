import { Injectable } from '@nestjs/common';
import { inr, istDateKey } from '../common/util';
import { LedgerService } from '../core/ledger.service';
import { MessagingService } from '../core/messaging.service';
import { Company, User } from '../schemas';
import { ReportService } from './report.service';
import { Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';

/** Flow D: "Report" / "Hisaab" on demand, and the 7 PM push. */
@Injectable()
export class ReportFlow implements FlowHandler {
  constructor(
    private readonly reports: ReportService,
    private readonly messaging: MessagingService,
    private readonly ledger: LedgerService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: { REPORT: (t) => this.onDemand(t) },
      buttons: { report: (t) => this.onDemand(t) },
    };
  }

  async onDemand(turn: Turn) {
    if (turn.user.role !== 'OWNER') {
      // Supervisors get their own site cash position, not the company report.
      const lines = await Promise.all(
        turn.sites.map(async (s) => {
          const b = await this.ledger.walletBalance(turn.company._id, turn.user._id, s._id);
          return `• ${s.name}: mila ${inr(b.given)}, kharcha ${inr(b.spent)}, bacha *${inr(b.balance)}*`;
        }),
      );
      return turn.reply(`📒 Aapka hisaab:\n${lines.join('\n')}`);
    }
    await this.sendSummary(turn.user, turn.company, false);
  }

  async sendSummary(owner: User, company: Company, proactive: boolean, dateKey = istDateKey()) {
    const s = await this.reports.build(company._id, dateKey);
    const pdf = await this.reports.pdf(s, owner.phone, company._id);
    const text = this.reports.text(s);
    const doc = { kind: 'document' as const, mediaId: String(pdf._id), filename: pdf.filename!, caption: `Malik Summary · ${s.dateLabel}` };
    if (!proactive) {
      await this.messaging.send(owner.phone, { kind: 'text', text });
      await this.messaging.send(owner.phone, doc);
      return;
    }
    await this.messaging.sendProactive(
      owner.phone,
      [{ kind: 'text', text }, doc],
      {
        kind: 'template',
        name: 'octo_daily_summary',
        language: 'hi',
        params: [s.dateLabel, inr(s.totals.all), String(s.pendingUpi.length)],
        preview: `📊 Malik Summary ${s.dateLabel}: aaj ka kharcha ${inr(s.totals.all)}. ${s.pendingUpi.length} UPI tag baaki. PDF attached.`,
        headerMediaId: String(pdf._id),
        headerType: 'document',
        headerFilename: pdf.filename!,
        buttons: [{ id: 'report', title: 'Details dekhein' }],
      },
      { job: 'daily_summary' },
    );
  }
}
