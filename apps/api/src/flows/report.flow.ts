import { Injectable } from '@nestjs/common';
import { DEFAULT_LANG, Lang, langOf } from '../common/i18n';
import { inr, istDateKey } from '../common/util';
import { LedgerService } from '../core/ledger.service';
import { MessagingService } from '../core/messaging.service';
import { Company, User } from '../schemas';
import { ReportService } from './report.service';
import { Turn } from './turn';
import { OutboundMessage } from '../channels/channel.types';
import { MENU_BUTTON } from './menu';
import { goId } from './tap';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { REPORT } from './text/report.text';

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
      const t = REPORT(turn);
      const lines = await Promise.all(
        turn.sites.map(async (s) => {
          const b = await this.ledger.walletBalance(turn.company._id, turn.user._id, s._id);
          return t.walletLine(s.name, inr(b.given), inr(b.spent), inr(b.balance));
        }),
      );
      return turn.reply(t.myAccounts(lines.join('\n')));
    }
    await this.sendSummary(turn.user, turn.company, false);
  }

  /** The owner's daily summary, in the owner's language (their own choice, else the company's). */
  async sendSummary(owner: User, company: Company, proactive: boolean, dateKey = istDateKey()) {
    const lang = langOf(owner, company);
    const s = await this.reports.build(company._id, dateKey);
    const pdf = await this.reports.pdf(s, owner.phone, company._id, lang);
    const text = this.reports.text(s, lang);
    const doc = { kind: 'document' as const, mediaId: String(pdf._id), filename: pdf.filename!, caption: `${REPORT(lang).title} · ${s.dateLabel}` };
    const messages = summaryMessages(text, s.pendingUpi.length, doc, lang);
    if (!proactive) {
      for (const m of messages) await this.messaging.send(owner.phone, m);
      return;
    }
    // The template is approved in Hindi on Meta and goes as it is.
    await this.messaging.sendProactive(
      owner.phone,
      messages,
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

/**
 * The summary, its PDF and what to do next: [Tag N UPI] [Dashboard] [Menu]. A WhatsApp button
 * message holds 1024 characters, so a longer summary goes as text and the buttons follow the PDF.
 */
export function summaryMessages(text: string, pendingUpi: number, doc: OutboundMessage, lang: Lang = DEFAULT_LANG): OutboundMessage[] {
  const t = REPORT(lang);
  const buttons = [...(pendingUpi ? [{ id: 'upi_next', title: t.tagUpi(pendingUpi) }] : []), { id: goId('DASHBOARD'), title: '📊 Dashboard' }, MENU_BUTTON];
  if (text.length <= 1024) return [{ kind: 'buttons', text, buttons }, doc];
  return [{ kind: 'text', text }, doc, { kind: 'buttons', text: t.whatNext, buttons }];
}
