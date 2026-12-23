import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { maskPhones } from '../common/instrument';
import { createHash, randomInt } from 'crypto';
import { Types } from 'mongoose';
import { AuthService } from '../auth/auth.service';
import type { LanguageSettings } from '@octo/shared';
import { isLang, langOf } from '../common/i18n';
import { CATEGORY_LABEL, ExpenseCategory } from '../common/types';
import { inr, istDateKey, itemsText, normalizePhone, publicUrl } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MessagingService } from '../core/messaging.service';
import { KhataService } from '../flows/khata.service';
import { periodRange } from '../flows/query.flow';
import { rentAccrued, rentDays } from '../flows/site-ops.flow';
import { Turn } from '../flows/turn';
import { Site, User } from '../schemas';
import {
  DailyProgressRepository,
  IndentRepository,
  LedgerEntryRepository,
  MaterialReceiptRepository,
  TradeJobRepository,
  SiteRepository,
  UserRepository,
  RentalRepository,
} from '../repositories';
import { DashboardService } from './dashboard.service';
import { DASH } from './dashboard.text';

const OTP_TTL_MS = 10 * 60_000;

/**
 * Flow 7: the web dashboard. Opened from WhatsApp ("dashboard" → magic link, 15 min) or
 * with a one-time code sent on WhatsApp. Owner: spend by site, categories, dealer balances,
 * photo gallery, CSV export. Supervisor: only their sites, their wallet passbook and bills.
 */
@Injectable()
export class DashboardServiceImpl implements DashboardService {
  private readonly log = new Logger(DashboardService.name);
  private readonly otps = new Map<string, { hash: string; exp: number; tries: number }>();

  constructor(
    private readonly rentalRepo: RentalRepository,
    private readonly userRepo: UserRepository,
    private readonly siteRepo: SiteRepository,
    private readonly auth: AuthService,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
    private readonly ledger: LedgerService,
    private readonly khata: KhataService,
    private readonly entries: LedgerEntryRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly progress: DailyProgressRepository,
    private readonly indents: IndentRepository,
    private readonly tradeJobs: TradeJobRepository,
  ) {}

  /* ───────── Login: magic link + OTP ───────── */

  async sendLink(turn: Turn) {
    const token = this.auth.signLink({ k: 'dash', p: turn.user.phone }, 0.25);
    await turn.reply(DASH(turn).link(`${publicUrl()}/d/${token}`, turn.user.role === 'OWNER'));
  }

  async magic(token: string) {
    const d = this.auth.verifyLink<{ k: string; p: string }>(token);
    if (!d || d.k !== 'dash') throw new UnauthorizedException('Link expired. WhatsApp par "dashboard" likh kar naya link lein.');
    return this.session(d.p, 'magic');
  }

  /** Sends a 6-digit code on WhatsApp to a registered owner / supervisor. */
  async requestOtp(raw: string) {
    const phone = normalizePhone(raw ?? '');
    const actor = await this.dir.resolve(phone);
    if (actor.kind !== 'user') {
      this.log.warn(`otp: NOT_SENT - ${maskPhones(phone)} is not a registered user`);
      return { sent: true }; // same answer either way: no account probing
    }
    const code = String(randomInt(100000, 1000000));
    this.otps.set(phone, { hash: sha(code), exp: Date.now() + OTP_TTL_MS, tries: 0 });
    // The template (closed 24h window) is approved on Meta in English and is sent as it is.
    const text = DASH(langOf(actor.user, actor.company)).otp(code);
    await this.messaging.sendProactive(
      phone,
      { kind: 'text', text },
      { kind: 'template', name: 'octo_login_otp', language: 'en', params: [code], copyCode: code, preview: text },
    );
    this.log.log(`otp: SENT - to: ${maskPhones(phone)} - valid: ${OTP_TTL_MS / 60_000} min`);
    return { sent: true };
  }

  async verifyOtp(raw: string, code: string) {
    const phone = normalizePhone(raw ?? '');
    const o = this.otps.get(phone);
    if (!o || o.exp < Date.now() || o.tries >= 5) {
      this.log.warn(`otp: EXPIRED - ${maskPhones(phone)}${o ? ` - tries: ${o.tries}` : ' - none requested'}`);
      this.otps.delete(phone);
      throw new UnauthorizedException('Code expired. Naya code mangwayein.');
    }
    o.tries++;
    if (sha(String(code ?? '').trim()) !== o.hash) {
      this.log.warn(`otp: WRONG_CODE - ${maskPhones(phone)} - tries: ${o.tries}`);
      throw new UnauthorizedException('Galat code');
    }
    this.otps.delete(phone);
    return this.session(phone, 'otp');
  }

  private async session(phone: string, via: string) {
    const user = await this.userRepo.activeByPhone(phone);
    if (!user) {
      this.log.warn(`dashboard: LOGIN_REFUSED - ${maskPhones(phone)} - via: ${via} - not registered`);
      throw new UnauthorizedException('Ye number OCTO par registered nahi hai');
    }
    this.log.log(`dashboard: LOGIN - ${user.name} (${user.role}) - via: ${via}`);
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
    const spend = await this.entries.spendBySiteCategory(company._id, month, today, siteIds);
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
    const rentals = (await this.rentalRepo.out(company._id)).map((r) => ({
      item: r.item,
      qty: r.qty,
      site: siteName(r.siteId),
      vendor: r.vendor,
      days: rentDays(r),
      accrued: rentAccrued(r),
      perDay: r.qty * r.ratePerDay,
    }));
    const indents = (await this.indents.open(company._id)).map((i) => ({
      number: i.number,
      site: siteName(i.siteId),
      items: itemsText(i),
      dealer: i.dealerName,
      status: i.status,
    }));
    const trades = await this.dir.companyTrades(company._id);
    const jobs = await this.tradeJobs.open(company._id);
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
    const sites = await this.siteRepo.byIds(companyId, siteIds);
    const siteName = (id: any) => sites.find((s) => String(s._id) === String(id))?.name ?? '';
    const mine = user.role !== 'OWNER';
    const [prog, recs, bills] = await Promise.all([
      this.progress.search(companyId, { siteIds, ...(mine ? { reportedBy: user._id } : {}) }, { limit: 20 }),
      this.receipts.withPhotos(companyId, siteIds, mine ? user._id : undefined),
      this.entries.search(companyId, { siteIds, withMedia: true, ...(mine ? { createdBy: user._id } : {}) }, { limit: 30 }),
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
    const rows = await this.entries.search(user.companyId, { holderId: user._id, mode: 'CASH' }, { sort: 'oldest' });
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
    const rows = await this.entries.search(user.companyId, { createdBy: user._id, kind: 'EXPENSE' }, { limit: 100 });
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
    const rows = await this.entries.search(
      company._id,
      { siteIds: sites.map((s) => s._id), status: 'ANY', ...(user.role !== 'OWNER' ? { madeOrHeldBy: user._id } : {}) },
      { sort: 'oldest' },
    );
    const people = await this.userRepo.ofCompany(company._id);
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
  /* ───────── Reply language ───────── */

  async language(phone: string): Promise<LanguageSettings> {
    const { user, company } = await this.user(phone);
    return { mine: user.language ?? null, team: langOf(null, company), canSetTeam: user.role === 'OWNER' };
  }

  async setLanguage(phone: string, body: { mine?: unknown; team?: unknown }): Promise<LanguageSettings> {
    const { user, company } = await this.user(phone);
    if (body?.mine !== undefined) {
      if (body.mine !== null && !isLang(body.mine)) throw new BadRequestException('language must be en, hinglish or null');
      await this.dir.setUserLanguage(company._id, user._id, body.mine);
    }
    if (body?.team !== undefined) {
      if (user.role !== 'OWNER') throw new BadRequestException('Only the owner sets the team language');
      if (!isLang(body.team)) throw new BadRequestException('language must be en or hinglish');
      await this.dir.setCompanyLanguage(company._id, body.team);
    }
    return this.language(phone);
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
