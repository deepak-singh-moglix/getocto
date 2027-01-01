import { Injectable } from '@nestjs/common';
import { DEFAULT_LANG, Lang, langOf } from '../common/i18n';
import { inr, istDateKey, istDateLabel } from '../common/util';
import { LedgerService } from '../core/ledger.service';
import { DirectoryService } from '../core/directory.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { parseRecipient, SharingService } from '../core/sharing.service';
import { Company, User } from '../schemas';
import { Interpretation } from '../common/types';
import { ReportService } from './report.service';
import { Turn } from './turn';
import { OutboundMessage } from '../channels/channel.types';
import { MENU_BUTTON } from './menu';
import { goId } from './tap';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { REPORT } from './text/report.text';
import { isRecordId } from '../repositories';

/** Flow D: "Report" / "Hisaab" on demand, and the 7 PM push. */
@Injectable()
export class ReportFlow implements FlowHandler {
  constructor(
    private readonly reports: ReportService,
    private readonly messaging: MessagingService,
    private readonly ledger: LedgerService,
    private readonly media: MediaService,
    private readonly sharing: SharingService,
    private readonly dir: DirectoryService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: { REPORT: (t, i) => this.onDemand(t, reportDay(i, t.msg.text)) },
      buttons: { report: (t) => this.onDemand(t), share_pdf: (t, [mediaId]) => this.askRecipient(t, mediaId) },
      replies: {
        // After [Share PDF]: "Gupta CA 98100 11111".
        SHARE_PDF: async (turn, a, ctx) => {
          const to = parseRecipient(ctx.text);
          if (ctx.isSkip || turn.media) {
            await this.dir.setAwaiting(turn.user.phone, null);
            return ctx.isSkip;
          }
          if (!to) {
            await turn.reply(REPORT(turn).shareAgain);
            return true;
          }
          await this.dir.setAwaiting(turn.user.phone, null);
          await this.share(turn, a.data, to);
          return true;
        },
      },
    };
  }

  /** [📤 Share PDF]: whom to send this summary to. */
  async askRecipient(turn: Turn, mediaId: string) {
    const t = REPORT(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.shareOwnerOnly);
    const m = isRecordId(mediaId) ? await this.media.get(mediaId) : null;
    if (!m || String(m.companyId) !== String(turn.company.id)) return turn.reply(t.shareGone);
    const date = m.filename?.match(/(\d{4}-\d{2}-\d{2})/)?.[1];
    const title = `${t.title}${date ? ` · ${istDateLabel(date)}` : ''}`;
    await this.dir.setAwaiting(turn.user.phone, 'SHARE_PDF', { mediaId, title }, 30);
    return turn.reply(t.shareAsk(title));
  }

  private async share(turn: Turn, d: { mediaId: string; title: string }, to: { name: string; phone: string }) {
    try {
      const row = await this.sharing.send(turn.company.id, { kind: 'report', mediaId: d.mediaId, title: d.title }, to, `owner:${turn.user.id}`);
      return turn.reply(REPORT(turn).shareSent(String(row.name), String(row.phone)));
    } catch (e) {
      return turn.reply(`⚠️ ${e.message}`);
    }
  }

  async onDemand(turn: Turn, dateKey = istDateKey()) {
    if (turn.user.role !== 'OWNER') return this.siteReport(turn, dateKey);
    await this.sendSummary(turn.user, turn.company, false, dateKey);
  }

  /** A supervisor's "report" / "pdf bhejo": their own sites' PDF for the day, and their cash in the caption. */
  private async siteReport(turn: Turn, dateKey: string) {
    const t = REPORT(turn);
    const lines = await Promise.all(
      turn.sites.map(async (s) => {
        const b = await this.ledger.walletBalance(turn.company.id, turn.user.id, s.id);
        return t.walletLine(s.name, inr(b.given), inr(b.spent), inr(b.balance));
      }),
    );
    if (!turn.sites.length) return turn.reply(t.myAccounts(lines.join('\n')));
    const s = await this.reports.build(
      turn.company.id,
      dateKey,
      turn.sites.map((x) => String(x.id)),
    );
    // Another supervisor's cash on the same site is not theirs to see.
    for (const site of s.sites) site.wallets = site.wallets.filter((w) => w.engineer === turn.user.name);
    const pdf = await this.reports.pdf(s, turn.user.phone, turn.company.id, turn.lang, true);
    return turn.reply({
      kind: 'document',
      mediaId: String(pdf.id),
      filename: pdf.filename!,
      caption: `${t.siteTitle} · ${s.dateLabel}\n${t.siteSpend(inr(s.totals.all))}\n\n${t.myAccounts(lines.join('\n'))}`,
    });
  }

  /** The owner's daily summary, in the owner's language (their own choice, else the company's). */
  async sendSummary(owner: User, company: Company, proactive: boolean, dateKey = istDateKey()) {
    const lang = langOf(owner, company);
    const s = await this.reports.build(company.id, dateKey);
    const pdf = await this.reports.pdf(s, owner.phone, company.id, lang);
    const text = this.reports.text(s, lang);
    const doc = { kind: 'document' as const, mediaId: String(pdf.id), filename: pdf.filename!, caption: `${REPORT(lang).title} · ${s.dateLabel}` };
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
        headerMediaId: String(pdf.id),
        headerType: 'document',
        headerFilename: pdf.filename!,
        buttons: [{ id: 'report', title: 'Details dekhein' }],
      },
      { job: 'daily_summary' },
    );
  }
}

/**
 * The summary, its PDF and what to do next: [Tag N UPI] [Share PDF] [Menu], or without UPI to tag
 * [Share PDF] [Dashboard] [Menu]. A WhatsApp button
 * message holds 1024 characters, so a longer summary goes as text and the buttons follow the PDF.
 */
export function summaryMessages(text: string, pendingUpi: number, doc: OutboundMessage, lang: Lang = DEFAULT_LANG): OutboundMessage[] {
  const t = REPORT(lang);
  // WhatsApp allows three buttons: with UPI to tag, Dashboard makes room (it is in the menu too).
  const share = doc.kind === 'document' ? [{ id: `share_pdf:${doc.mediaId}`, title: t.share }] : [];
  const dashboard = pendingUpi && share.length ? [] : [{ id: goId('DASHBOARD'), title: '📊 Dashboard' }];
  const buttons = [...(pendingUpi ? [{ id: 'upi_next', title: t.tagUpi(pendingUpi) }] : []), ...share, ...dashboard, MENU_BUTTON].slice(0, 3);
  if (text.length <= 1024) return [{ kind: 'buttons', text, buttons }, doc];
  return [{ kind: 'text', text }, doc, { kind: 'buttons', text: t.whatNext, buttons }];
}

/** "kal ka report" / "yesterday pdf": yesterday; otherwise today. */
export function reportDay(interp: Interpretation | null | undefined, text?: string | null, now = new Date()): string {
  const yesterday = interp?.query?.period === 'YESTERDAY' || /\b(kal|kl|yesterday|pichle din)\b/i.test(text ?? '');
  return istDateKey(yesterday ? new Date(now.getTime() - 24 * 3600 * 1000) : now);
}
