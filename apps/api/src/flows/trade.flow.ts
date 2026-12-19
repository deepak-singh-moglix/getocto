import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { AiService } from '../ai/ai.service';
import { InboundMessage, OutboundMessage } from '../channels/channel.types';
import { inr, istDateKey, normName } from '../common/util';
import { DirectoryService, escapeRe } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { Company, DailyProgress, LedgerEntry, Media, Site, Trade, TradeJob } from '../schemas';
import { oid, Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { DailyProgressRepository, LedgerEntryRepository, TradeJobRepository, SiteRepository, TradeRepository } from '../repositories';

/** Payouts are booked with this item prefix, so they are not mistaken for advances. */
const PAYOUT_ITEM = 'Trade payout';

/**
 * Flow 13: trade subcontractors (plumber, electrician, thekedar …) in their own 1:1 chat.
 * Work photos / measurements and payout requests go to the site supervisor for
 * [Verified on Site]; a verified payout goes to the owner, who pays it with any cash
 * advance already given deducted.
 */
@Injectable()
export class TradeFlow implements FlowHandler {
  constructor(
    private readonly tradeRepo: TradeRepository,
    private readonly siteRepo: SiteRepository,
    readonly jobs: TradeJobRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly progress: DailyProgressRepository,
    private readonly dir: DirectoryService,
    private readonly ai: AiService,
    private readonly media: MediaService,
    private readonly messaging: MessagingService,
    private readonly ledger: LedgerService,
  ) {}

  routes(): FlowRoutes {
    return {
      buttons: {
        tj_ok: (t, [job]) => this.verify(t, job),
        tj_no: (t, [job]) => this.reject(t, job),
        tj_pay: (t, [job]) => this.pay(t, job),
        tj_later: (t, [job]) => this.later(t, job),
      },
    };
  }

  /* ───────── Messages from the trade ───────── */

  async onMessage(trade: Trade, company: Company, sites: Site[], msg: InboundMessage, media: Media | null, transcriptHint?: string) {
    const say = (m: OutboundMessage | string) => this.messaging.send(trade.phone, typeof m === 'string' ? { kind: 'text', text: m } : m);
    const iid = msg.interactive?.id;
    if (iid === 'trade_hisaab') return this.statement(trade, say);
    // An exact command needs no AI (QA: shortcuts only for buttons and one-line commands).
    if (!media && /^\s*(mera\s+|my\s+)?(hisaa?b|khata|statement)(\s+(dikhao|batao|bhejo|do|chahiye))?\s*[?.!]*\s*$/i.test(msg.text ?? ''))
      return this.statement(trade, say);
    const greet = !media && /^\s*(hi+|hello|hey|namaste|namaskar|ram ram|jai shree ram|ok|okay|thik hai|ji|haan)\s*[!.🙏]*\s*$/i.test(msg.text ?? '');
    if ((!msg.text && !media) || greet) return say(`🙏 Namaste ${trade.name}! Kaam ki photo, naap ya payment request yahan bhejein.`);

    const interp = await this.ai.interpret(
      {
        text: msg.text,
        transcriptHint,
        audio: media?.mimeType.startsWith('audio/') ? { buffer: await this.media.read(media), mimeType: media.mimeType } : null,
        images: media?.mimeType.startsWith('image/') ? [{ buffer: await this.media.read(media), mimeType: media.mimeType }] : [],
      },
      {
        role: 'TRADE',
        userName: `${trade.name} (${trade.trade})`,
        sites: sites.map((s) => s.name),
        engineers: [],
        dealers: [],
        today: istDateKey(),
        audit: {
          companyId: company._id,
          siteId: sites.length === 1 ? sites[0]._id : null,
          userId: trade._id,
          phone: trade.phone,
          channel: msg.channel,
          mediaId: media?._id,
          purpose: 'trade_message',
        },
      },
    );
    if (interp.intent === 'BALANCE' || interp.intent === 'PAYEE_TOTAL') return this.statement(trade, say);
    if (interp.intent === 'HELP' && !media)
      return say(
        `🙏 ${trade.name} ji — kaam ki photo + "2nd floor bathroom fitting complete", naap "tile 450 sqft", ya "40000 payment chahiye" bhejein. "Mera hisaab" se poora khata.`,
      );

    const site = this.dir.matchSite(interp.siteName, sites) ?? sites[0];
    if (!site) return say('Aap abhi kisi site se jude nahi hain. Malik se kahein aapko site par add karein.');
    const isPayout = interp.intent === 'PAYOUT_REQUEST' && !!interp.trade?.amount;
    const work = interp.trade?.work ?? interp.progress?.work?.join('; ') ?? msg.text ?? (media ? 'Kaam ki photo' : null);
    if (media?.mimeType.startsWith('image/')) await this.media.setMeta(media._id, { kind: 'SITE_PHOTO' });

    const job = await this.jobs.create({
      companyId: company._id,
      siteId: site._id,
      tradeId: trade._id,
      kind: isPayout ? 'PAYOUT' : 'WORK',
      work,
      qty: interp.trade?.qty ?? null,
      unit: interp.trade?.unit ?? null,
      amount: isPayout ? Number(interp.trade!.amount) : null,
      mediaIds: media ? [media._id] : [],
      status: 'PENDING_VERIFY',
    });
    await say(
      isPayout
        ? `💸 ${inr(job.amount!)} ki payment request mili (${site.name}). Supervisor site par verify karenge, phir Malik ko jayegi.`
        : `✅ Kaam ki update mili: "${work}"${job.qty ? ` · ${job.qty} ${job.unit ?? ''}` : ''} · ${site.name}. Supervisor verify karenge.`,
    );
    await this.askVerify(job.toObject(), trade, site);
  }

  private describe(job: TradeJob, trade: Trade) {
    const what =
      job.kind === 'PAYOUT'
        ? `💸 *Payment request ${inr(job.amount ?? 0)}*${job.work ? ` — ${job.work}` : ''}`
        : `🔧 *Kaam update:* ${job.work ?? ''}${job.qty ? ` · ${job.qty} ${job.unit ?? ''}` : ''}`;
    return `${what}\n${trade.name} (${trade.trade})`;
  }

  /** To the site's supervisors (the owner if the site has none): [Verified on Site] [Galat hai]. */
  private async askVerify(job: TradeJob, trade: Trade, site: Site) {
    const sups = (await this.dir.companySupervisors(job.companyId)).filter((u) => u.siteIds.some((id) => String(id) === String(site._id)));
    const to = sups.length ? sups : [await this.dir.owner(job.companyId)].filter((u): u is NonNullable<typeof u> => !!u);
    const text = `${this.describe(job, trade)} · ${site.name}\nSite par check karke batayein:`;
    const buttons = [
      { id: `tj_ok:${job._id}`, title: '✅ Verified on Site' },
      { id: `tj_no:${job._id}`, title: '❌ Galat hai' },
    ];
    const header = job.mediaIds[0] ? String(job.mediaIds[0]) : undefined;
    for (const u of to) {
      await this.messaging.sendProactive(
        u.phone,
        { kind: 'buttons', text, buttons, headerMediaId: header },
        {
          kind: 'template',
          name: 'octo_trade_verify',
          language: 'hi',
          params: [trade.name, trade.trade, site.name, job.kind === 'PAYOUT' ? `Payment ${inr(job.amount ?? 0)}` : (job.work ?? 'Kaam update')],
          preview: text,
          buttons,
          headerMediaId: header,
          headerType: header ? 'image' : undefined,
        },
        { tradeJobId: String(job._id) },
      );
    }
  }

  private async load(turn: Turn, id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const job = await this.jobs.findOne({ _id: oid(id), companyId: turn.company._id }).lean();
    if (!job) return null;
    const trade = await this.tradeRepo.inCompany(job.companyId, job.tradeId);
    return trade ? { job, trade } : null;
  }

  /** Supervisor (or owner) tapped [Verified on Site]. */
  async verify(turn: Turn, id: string) {
    const found = await this.load(turn, id);
    if (!found) return turn.reply('Ye request nahi mili.');
    const { job, trade } = found;
    if (job.status !== 'PENDING_VERIFY') return turn.reply(`Ye pehle hi ${job.status === 'REJECTED' ? 'reject' : 'verify'} ho chuka hai.`);
    await this.jobs.updateOne({ _id: job._id, companyId: job.companyId }, { $set: { status: 'VERIFIED', verifiedBy: turn.user._id, verifiedAt: new Date() } });
    const site = await this.siteRepo.inCompany(job.companyId, job.siteId);
    if (job.kind === 'WORK') {
      // Verified work counts as the site's progress (and shows up in the client RA bill).
      await this.progress.updateOne(
        { companyId: job.companyId, siteId: job.siteId, dateKey: istDateKey() },
        {
          $push: { work: `${trade.trade}: ${job.work}${job.qty ? ` (${job.qty} ${job.unit ?? ''})` : ''}`, photoIds: { $each: job.mediaIds } },
          $addToSet: { reportedBy: turn.user._id },
        },
        { upsert: true },
      );
    }
    await turn.reply(`✅ Verified · ${trade.name}: ${job.kind === 'PAYOUT' ? `${inr(job.amount ?? 0)} payment — Malik ko bheja` : job.work}`);
    await this.tellTrade(
      trade,
      job.kind === 'PAYOUT'
        ? `✅ ${turn.user.name} ne site par verify kiya. Payment request Malik ke paas hai.`
        : `✅ Aapka kaam "${job.work}" ${turn.user.name} ne verify kar diya.`,
    );
    if (job.kind === 'PAYOUT') await this.askOwnerToPay({ ...job, status: 'VERIFIED' }, trade, site?.name ?? '', turn.user.name);
  }

  async reject(turn: Turn, id: string) {
    const found = await this.load(turn, id);
    if (!found) return turn.reply('Ye request nahi mili.');
    const { job, trade } = found;
    await this.jobs.updateOne({ _id: job._id, companyId: job.companyId }, { $set: { status: 'REJECTED', verifiedBy: turn.user._id, verifiedAt: new Date() } });
    await turn.reply(`❌ ${trade.name} ki request galat mark ki.`);
    await this.tellTrade(
      trade,
      `❌ ${turn.user.name} ne aapki ${job.kind === 'PAYOUT' ? `${inr(job.amount ?? 0)} ki request` : `update "${job.work}"`} site par sahi nahi paayi. Unse baat karein.`,
    );
  }

  /** Cash already given to this trade (advances) that no payout has absorbed yet. */
  async advanceOutstanding(companyId: Types.ObjectId, trade: Trade) {
    // Full name: "Raju Plumber" is not "Raju" the mistri.
    const re = new RegExp(`(^|[^a-z])${normName(trade.name).split(' ').map(escapeRe).join('\\s+')}`, 'i');
    const given = await this.entries.find({ companyId, kind: 'EXPENSE', status: 'ACTIVE', paidTo: re, item: { $not: new RegExp(`^${PAYOUT_ITEM}`) } }).lean();
    const deducted = await this.jobs.find({ companyId, tradeId: trade._id, status: 'PAID' }, { advanceDeducted: 1 }).lean();
    const a = given.reduce((x, e) => x + e.amount, 0) - deducted.reduce((x, j) => x + (j.advanceDeducted ?? 0), 0);
    return Math.max(0, a);
  }

  private async askOwnerToPay(job: TradeJob, trade: Trade, siteName: string, verifier: string) {
    const owner = await this.dir.owner(job.companyId);
    if (!owner) return;
    const adv = await this.advanceOutstanding(job.companyId, trade);
    const deduct = Math.min(adv, job.amount ?? 0);
    const net = (job.amount ?? 0) - deduct;
    const text =
      `💸 *${trade.name}* (${trade.trade}) · ${siteName}\nRequest: ${inr(job.amount ?? 0)}${job.work ? ` — ${job.work}` : ''}\n✅ Verified by ${verifier}\n` +
      (deduct ? `Advance pehle diya: −${inr(deduct)}\n` : '') +
      `*Net Payable: ${inr(net)}*`;
    const buttons = [
      { id: `tj_pay:${job._id}`, title: `💸 Pay ${inr(net)}`.slice(0, 20) },
      { id: `tj_later:${job._id}`, title: '⏸️ Baad mein' },
    ];
    await this.messaging.sendProactive(
      owner.phone,
      { kind: 'buttons', text, buttons },
      { kind: 'template', name: 'octo_trade_payout', language: 'hi', params: [trade.name, siteName, inr(job.amount ?? 0), inr(net)], preview: text, buttons },
      { tradeJobId: String(job._id) },
    );
  }

  /** Owner tapped [Pay ₹X]: book the payment (advance deducted) and tell the trade. */
  async pay(turn: Turn, id: string) {
    if (turn.user.role !== 'OWNER') return turn.reply('Payment sirf Malik kar sakte hain.');
    const found = await this.load(turn, id);
    if (!found) return turn.reply('Ye request nahi mili.');
    const { job, trade } = found;
    if (job.status === 'PAID') return turn.reply(`Ye payment pehle hi ho chuki hai (${inr(job.paidAmount ?? 0)}).`);
    if (job.status !== 'VERIFIED') return turn.reply('Pehle supervisor site par verify karenge.');
    const adv = await this.advanceOutstanding(turn.company._id, trade);
    const deduct = Math.min(adv, job.amount ?? 0);
    const net = (job.amount ?? 0) - deduct;
    let groupId: string | null = null;
    if (net > 0) {
      groupId = await this.ledger.recordExpenses({
        companyId: turn.company._id,
        siteId: job.siteId,
        items: [{ category: 'LABOUR', item: `${PAYOUT_ITEM} · ${trade.trade}`, amount: net }],
        mode: 'CASH',
        holderId: null,
        createdBy: turn.user._id,
        paidTo: trade.name,
        sourceMessageId: turn.logId,
        mediaIds: job.mediaIds,
      });
    }
    await this.jobs.updateOne(
      { _id: job._id, companyId: job.companyId },
      { $set: { status: 'PAID', paidAt: new Date(), paidAmount: net, advanceDeducted: deduct, ledgerGroupId: groupId } },
    );
    await turn.reply(`✅ ${trade.name} ko ${inr(net)} payment${deduct ? ` (advance ${inr(deduct)} kata)` : ''} — Labour mein save.`);
    await this.tellTrade(trade, `💸 Payment approve: ${inr(net)}${deduct ? ` (${inr(job.amount ?? 0)} − advance ${inr(deduct)})` : ''}. Dhanyavaad 🙏`);
  }

  async later(turn: Turn, id: string) {
    const found = await this.load(turn, id);
    if (!found) return turn.reply('Ye request nahi mili.');
    await turn.reply(`⏸️ Theek hai, ${found.trade.name} ki payment baad mein. "${found.trade.name} hisaab" se dekh sakte hain.`);
  }

  /** "Mera hisaab" (trade) or "Raju plumber hisaab" (owner): work, requests, paid, advances. */
  async statement(trade: Trade, say: (m: OutboundMessage | string) => Promise<unknown>) {
    const jobs = await this.jobs.find({ companyId: trade.companyId, tradeId: trade._id }).sort({ createdAt: -1 }).lean();
    const sum = (f: (j: TradeJob) => boolean, v: (j: TradeJob) => number) => jobs.filter(f).reduce((a, j) => a + v(j), 0);
    const requested = sum(
      (j) => j.kind === 'PAYOUT' && j.status !== 'REJECTED',
      (j) => j.amount ?? 0,
    );
    const paid = sum(
      (j) => j.status === 'PAID',
      (j) => j.paidAmount ?? 0,
    );
    const deducted = sum(
      (j) => j.status === 'PAID',
      (j) => j.advanceDeducted ?? 0,
    );
    const pending = sum(
      (j) => j.kind === 'PAYOUT' && (j.status === 'PENDING_VERIFY' || j.status === 'VERIFIED'),
      (j) => j.amount ?? 0,
    );
    const adv = await this.advanceOutstanding(trade.companyId, trade);
    const works = jobs.filter((j) => j.kind === 'WORK');
    const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
    const recent = jobs
      .slice(0, 6)
      .map((j) => `${day(j.createdAt)} · ${j.kind === 'PAYOUT' ? `💸 ${inr(j.amount ?? 0)}` : `🔧 ${j.work}`} · ${STATUS[j.status]}`);
    return say(
      `📒 *${trade.name}* (${trade.trade}) — hisaab\nKaam updates: ${works.length} (${works.filter((w) => w.status === 'VERIFIED').length} verified)\n` +
        `Payment maangi: ${inr(requested)} · Mili: ${inr(paid)}${deducted ? ` (+ advance adjust ${inr(deducted)})` : ''}\n` +
        (pending ? `⏳ Pending: ${inr(pending)}\n` : '') +
        (adv ? `Advance baaki (adjust hoga): ${inr(adv)}\n` : '') +
        (recent.length ? `\n_Recent:_\n${recent.join('\n')}` : ''),
    );
  }

  /** Owner asks about a trade by name: "Raju plumber hisaab". */
  async ownerStatement(turn: Turn, name: string) {
    const trades = await this.dir.companyTrades(turn.company._id);
    const t = trades.find((x) => normName(x.name).split(' ')[0] === normName(name).split(' ')[0]);
    if (!t) return false;
    await this.statement(t, (m) => turn.reply(m));
    return true;
  }

  private tellTrade(trade: Trade, text: string) {
    return this.messaging.sendProactive(
      trade.phone,
      { kind: 'text', text },
      { kind: 'template', name: 'octo_trade_status', language: 'hi', params: [text], preview: text },
    );
  }
}

const STATUS: Record<TradeJob['status'], string> = {
  PENDING_VERIFY: '⏳ verify baaki',
  VERIFIED: '✅ verified',
  REJECTED: '❌ galat',
  PAID: '💸 paid',
};
