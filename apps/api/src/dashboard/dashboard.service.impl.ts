import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomInt } from 'crypto';
import { Types } from 'mongoose';
import { AuthService } from '../auth/auth.service';
import { CATEGORY_LABEL, ExpenseCategory } from '../common/types';
import { inr, istDateKey, itemsText, normalizePhone, publicUrl } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MessagingService } from '../core/messaging.service';
import { KhataFlow } from '../flows/khata.flow';
import { periodRange } from '../flows/query.flow';
import { rentAccrued, rentDays, SiteOpsFlow } from '../flows/site-ops.flow';
import { Turn } from '../flows/turn';
import { DailyProgress, Indent, LedgerEntry, MaterialReceipt, Site, TradeJob, User } from '../schemas';
import { ANY_COMPANY } from '../core/tenancy';
import { DailyProgressRepository, IndentRepository, LedgerEntryRepository, MaterialReceiptRepository, TradeJobRepository } from '../repositories';
import { DashboardService } from './dashboard.service';

const OTP_TTL_MS = 10 * 60_000;

/**
 * Flow 7: the web dashboard. Opened from WhatsApp ("dashboard" → magic link, 15 min) or
 * with a one-time code sent on WhatsApp. Owner: spend by site, categories, dealer balances,
 * photo gallery, CSV export. Supervisor: only their sites, their wallet passbook and bills.
 */
@Injectable()
export class DashboardServiceImpl implements DashboardService {
  private readonly otps = new Map<string, { hash: string; exp: number; tries: number }>();

  constructor(
    private readonly auth: AuthService,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
    private readonly ledger: LedgerService,
    private readonly khata: KhataFlow,
    private readonly siteOps: SiteOpsFlow,
    private readonly entries: LedgerEntryRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly progress: DailyProgressRepository,
    private readonly indents: IndentRepository,
    private readonly tradeJobs: TradeJobRepository,
  ) {}

  /* ───────── Login: magic link + OTP ───────── */

  async sendLink(turn: Turn) {
    const token = this.auth.signLink({ k: 'dash', p: turn.user.phone }, 0.25);
    await turn.reply(
      `📊 *OCTO Dashboard*\n${publicUrl()}/d/${token}\n\nYe link 15 minute tak valid hai aur sirf aapke liye hai — forward na karein.` +
        (turn.user.role === 'OWNER' ? '\nSites ka kharcha, dealer baaki, photos aur CSV export.' : '\nAapki sites, wallet passbook aur bills.'),
    );
  }

  async magic(token: string) {
    const d = this.auth.verifyLink<{ k: string; p: string }>(token);
    if (!d || d.k !== 'dash') throw new UnauthorizedException('Link expired. WhatsApp par "dashboard" likh kar naya link lein.');
    return this.session(d.p, 'magic');
  }

  /** Sends a 6-digit code on WhatsApp to a registered owner / supervisor. */
  async requestOtp(raw: string) {
    const phone = normalizePhone(raw ?? '');
    const user = await this.dir.users.findOne({ phone, active: true }).setOptions(ANY_COMPANY).lean();
    if (!user) return { sent: true }; // same answer either way: no account probing
    const code = String(randomInt(100000, 1000000));
    this.otps.set(phone, { hash: sha(code), exp: Date.now() + OTP_TTL_MS, tries: 0 });
    const text = `🔐 OCTO dashboard login code: *${code}*\n10 minute valid. Kisi ke saath share na karein.`;
    await this.messaging.sendProactive(
      phone,
      { kind: 'text', text },
      { kind: 'template', name: 'octo_login_otp', language: 'en', params: [code], preview: text },
    );
    return { sent: true };
  }

  async verifyOtp(raw: string, code: string) {
    const phone = normalizePhone(raw ?? '');
    const o = this.otps.get(phone);
    if (!o || o.exp < Date.now() || o.tries >= 5) {
      this.otps.delete(phone);
      throw new UnauthorizedException('Code expired. Naya code mangwayein.');
    }
    o.tries++;
    if (sha(String(code ?? '').trim()) !== o.hash) throw new UnauthorizedException('Galat code');
    this.otps.delete(phone);
    return this.session(phone, 'otp');
  }

  private async session(phone: string, via: string) {
    const user = await this.dir.users.findOne({ phone, active: true }).setOptions(ANY_COMPANY).lean();
    if (!user) throw new UnauthorizedException('Ye number OCTO par registered nahi hai');
    return { token: this.auth.sign({ kind: 'user', sub: phone, phone, via }, 12), phone, role: user.role, name: user.name };
  }

  /* ───────── Data ───────── */

  async user(phone: string) {
    const actor = await this.dir.resolve(phone);
    if (actor.kind !== 'user') throw new UnauthorizedException();
    return actor;
  }

  async summary(phone: string) {
    const { user, company, sites } = await this.user(phone);
    const siteIds = sites.map((s) => s._id);
    const siteName = (id: any) => sites.find((s) => String(s._id) === String(id))?.name ?? '—';
    const month = periodRange('MONTH').from!;
    const today = periodRange('TODAY').from!;
    const spend = await this.entries.aggregate([
      { $match: { companyId: company._id, siteId: { $in: siteIds }, kind: 'EXPENSE', status: 'ACTIVE', category: { $ne: 'PERSONAL' } } },
      {
        $group: {
          _id: { siteId: '$siteId', category: '$category' },
          all: { $sum: '$amount' },
          month: { $sum: { $cond: [{ $gte: ['$occurredAt', month] }, '$amount', 0] } },
          today: { $sum: { $cond: [{ $gte: ['$occurredAt', today] }, '$amount', 0] } },
        },
      },
    ]);
    const label = (c: string) => CATEGORY_LABEL[c as ExpenseCategory] ?? c ?? 'Other';
    const siteRows = sites.map((s) => {
      const rows = spend.filter((r: any) => String(r._id.siteId) === String(s._id));
      return {
        id: String(s._id),
        name: s.name,
        spendAll: sum(rows, 'all'),
        spendMonth: sum(rows, 'month'),
        spendToday: sum(rows, 'today'),
        byCategory: rows.map((r: any) => ({ category: r._id.category, label: label(r._id.category), amount: r.all })).sort((a, b) => b.amount - a.amount),
      };
    });
    const catMap = new Map<string, number>();
    for (const r of spend as any[]) catMap.set(r._id.category, (catMap.get(r._id.category) ?? 0) + r.all);
    const categories = [...catMap.entries()].map(([category, amount]) => ({ category, label: label(category), amount })).sort((a, b) => b.amount - a.amount);

    const wallets = (await this.ledger.wallets(company._id)).filter((w: any) => siteIds.some((id) => String(id) === String(w.siteId)));
    const engineers = await this.dir.companySupervisors(company._id);
    const walletRows = wallets
      .filter((w: any) => user.role === 'OWNER' || String(w.holderId) === String(user._id))
      .map((w: any) => ({
        engineer: engineers.find((e) => String(e._id) === String(w.holderId))?.name ?? '—',
        site: siteName(w.siteId),
        given: w.given,
        spent: w.spent,
        balance: w.balance,
      }));

    const base = {
      role: user.role,
      name: user.name,
      company: company.name,
      generatedAt: new Date(),
      kpis: {
        spendAll: siteRows.reduce((a, s) => a + s.spendAll, 0),
        spendMonth: siteRows.reduce((a, s) => a + s.spendMonth, 0),
        spendToday: siteRows.reduce((a, s) => a + s.spendToday, 0),
        cashWithEngineers: walletRows.reduce((a, w) => a + w.balance, 0),
      },
      sites: siteRows,
      categories,
      wallets: walletRows,
      gallery: await this.gallery(company._id, siteIds, user),
    };
    if (user.role !== 'OWNER') return { ...base, passbook: await this.passbook(user, sites), bills: await this.bills(user, sites) };

    const dealers = await this.dir.companyDealers(company._id);
    const dealerRows = (await Promise.all(dealers.map((d) => this.khata.build(d))))
      .map((k) => ({ name: k.dealer.name, billed: k.billed, paid: k.paid, due: k.due, unpriced: k.unpriced, pending: k.pending }))
      .filter((d) => d.billed || d.paid || d.pending)
      .sort((a, b) => b.due - a.due);
    const rentals = (await this.siteOps.openRentals(company._id)).map((r) => ({
      item: r.item,
      qty: r.qty,
      site: siteName(r.siteId),
      vendor: r.vendor,
      days: rentDays(r),
      accrued: rentAccrued(r),
      perDay: r.qty * r.ratePerDay,
    }));
    const indents = (
      await this.indents
        .find({ companyId: company._id, status: { $in: ['PENDING_APPROVAL', 'ORDERED', 'HOLD'] } })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean()
    ).map((i) => ({
      number: i.number,
      site: siteName(i.siteId),
      items: itemsText(i),
      dealer: i.dealerName,
      status: i.status,
    }));
    const trades = await this.dir.companyTrades(company._id);
    const jobs = await this.tradeJobs.find({ companyId: company._id, status: { $in: ['PENDING_VERIFY', 'VERIFIED'] } }).lean();
    const tradeRows = trades.map((t) => {
      const mine = jobs.filter((j) => String(j.tradeId) === String(t._id));
      return {
        name: t.name,
        trade: t.trade,
        toVerify: mine.filter((j) => j.status === 'PENDING_VERIFY').length,
        toPay: mine.filter((j) => j.kind === 'PAYOUT' && j.status === 'VERIFIED').reduce((a, j) => a + (j.amount ?? 0), 0),
      };
    });
    return {
      ...base,
      kpis: { ...base.kpis, dealerDue: dealerRows.reduce((a, d) => a + Math.max(0, d.due), 0), rentAccrued: rentals.reduce((a, r) => a + r.accrued, 0) },
      dealers: dealerRows,
      rentals,
      indents,
      trades: tradeRows,
    };
  }

  /** Recent photos: site progress, challans, bills (supervisor: only what they sent). */
  private async gallery(companyId: Types.ObjectId, siteIds: Types.ObjectId[], user: User) {
    const out: { mediaId: string; kind: string; site: string; date: string; caption: string }[] = [];
    const sites = await this.dir.sites.find({ companyId, _id: { $in: siteIds } }).lean();
    const siteName = (id: any) => sites.find((s) => String(s._id) === String(id))?.name ?? '';
    const mine = user.role !== 'OWNER';
    const [prog, recs, bills] = await Promise.all([
      this.progress
        .find({ companyId, siteId: { $in: siteIds }, ...(mine ? { reportedBy: user._id } : {}) })
        .sort({ dateKey: -1 })
        .limit(20)
        .lean(),
      this.receipts
        .find({ companyId, siteId: { $in: siteIds }, 'mediaIds.0': { $exists: true }, ...(mine ? { loggedBy: user._id } : {}) })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      this.entries
        .find({ companyId, siteId: { $in: siteIds }, status: 'ACTIVE', 'mediaIds.0': { $exists: true }, ...(mine ? { createdBy: user._id } : {}) })
        .sort({ occurredAt: -1 })
        .limit(30)
        .lean(),
    ]);
    for (const p of prog)
      for (const id of p.photoIds) out.push({ mediaId: String(id), kind: 'Site', site: siteName(p.siteId), date: p.dateKey, caption: p.work.join('; ') });
    for (const r of recs)
      for (const id of r.mediaIds)
        out.push({
          mediaId: String(id),
          kind: 'Challan',
          site: siteName(r.siteId),
          date: istDateKey(r.createdAt),
          caption: `${itemsText(r)} · ${r.dealerName}`,
        });
    const seen = new Set<string>();
    for (const e of bills)
      for (const id of e.mediaIds) {
        if (seen.has(e.groupId + id)) continue;
        seen.add(e.groupId + id);
        out.push({
          mediaId: String(id),
          kind: e.mode === 'UPI' ? 'UPI' : 'Bill',
          site: siteName(e.siteId),
          date: istDateKey(e.occurredAt),
          caption: `${inr(e.amount)} · ${e.item ?? ''}`,
        });
      }
    const uniq = new Map(out.map((g) => [g.mediaId, g]));
    return [...uniq.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 36);
  }

  /** Supervisor's cash wallet: imprest in, cash spent out, running balance. */
  private async passbook(user: User, sites: Site[]) {
    const rows = await this.entries.find({ companyId: user.companyId, holderId: user._id, mode: 'CASH', status: 'ACTIVE' }).sort({ occurredAt: 1 }).lean();
    const siteName = (id: any) => sites.find((s) => String(s._id) === String(id))?.name ?? '—';
    let bal = 0;
    return rows
      .map((e) => {
        const credit = e.kind === 'IMPREST' ? e.amount : 0;
        const debit = e.kind === 'EXPENSE' ? e.amount : 0;
        bal += credit - debit;
        return {
          at: e.occurredAt,
          site: siteName(e.siteId),
          what: e.kind === 'IMPREST' ? 'Imprest mila' : `${e.item ?? ''}${e.paidTo ? ` → ${e.paidTo}` : ''}`,
          credit,
          debit,
          balance: bal,
        };
      })
      .reverse();
  }

  private async bills(user: User, sites: Site[]) {
    const rows = await this.entries
      .find({ companyId: user.companyId, createdBy: user._id, kind: 'EXPENSE', status: 'ACTIVE' })
      .sort({ occurredAt: -1 })
      .limit(100)
      .lean();
    const siteName = (id: any) => sites.find((s) => String(s._id) === String(id))?.name ?? '—';
    return rows.map((e) => ({
      at: e.occurredAt,
      site: siteName(e.siteId),
      category: CATEGORY_LABEL[e.category as ExpenseCategory] ?? e.category,
      item: e.item,
      amount: e.amount,
      mode: e.mode,
      paidTo: e.paidTo,
      mediaId: e.mediaIds[0] ? String(e.mediaIds[0]) : null,
    }));
  }

  /** CSV of the ledger (owner: every site; supervisor: entries on their sites they made or hold). */
  async csv(phone: string) {
    const { user, company, sites } = await this.user(phone);
    const q: any = { companyId: company._id, siteId: { $in: sites.map((s) => s._id) } };
    if (user.role !== 'OWNER') q.$or = [{ createdBy: user._id }, { holderId: user._id }];
    const rows = await this.entries.find(q).sort({ occurredAt: 1 }).lean();
    const people = await this.dir.users.find({ companyId: company._id }, { name: 1 }).lean();
    const who = (id: any) => people.find((p) => String(p._id) === String(id))?.name ?? '';
    const siteName = (id: any) => sites.find((s) => String(s._id) === String(id))?.name ?? '';
    const head = ['Date', 'Site', 'Type', 'Mode', 'Category', 'Item', 'Qty', 'Unit', 'Amount', 'Paid to', 'Cash holder', 'Entered by', 'Status'];
    const lines = rows.map((e) =>
      [
        istDateKey(e.occurredAt),
        siteName(e.siteId),
        e.kind,
        e.mode,
        e.category ? (CATEGORY_LABEL[e.category as ExpenseCategory] ?? e.category) : '',
        e.item ?? '',
        e.qty ?? '',
        e.unit ?? '',
        e.amount,
        e.paidTo ?? '',
        who(e.holderId),
        who(e.createdBy),
        e.status,
      ]
        .map(csvCell)
        .join(','),
    );
    return { filename: `OCTO_${company.name.replace(/\W+/g, '_')}_ledger_${istDateKey()}.csv`, body: '﻿' + [head.join(','), ...lines].join('\r\n') };
  }
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const sum = (rows: any[], k: string) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
/** Quote cells; neutralise leading = + - @ so a spreadsheet never runs them as formulas. */
function csvCell(v: unknown) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
