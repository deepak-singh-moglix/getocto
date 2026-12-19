import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CATEGORY_LABEL, EXPENSE_CATEGORIES, ExpenseCategory } from '../common/types';
import { istDateKey, istDayRange, itemsText } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { KhataService } from '../flows/khata.service';
import { rentAccrued, rentDays } from '../flows/site-ops.flow';
import { DashboardService } from './dashboard.service';
import { PortalService, Range } from './portal.service';
import { Wire } from '../common/wire';
import { WagesService } from '../flows/wages.service';
import type { WageSheetView } from '@octo/shared';
import { BudgetService } from '../flows/budget.service';
import type { BudgetInput } from '@octo/shared';
import {
  AlertRepository,
  AttendanceRepository,
  DailyProgressRepository,
  IndentRepository,
  LedgerEntryRepository,
  MaterialReceiptRepository,
  RaBillRepository,
  TradeJobRepository,
  UpiPaymentRepository,
  WorkerRepository,
  UserRepository,
  TransferRepository,
  RentalRepository,
} from '../repositories';

/** ₹1,23,456 (portal text). */
/** Heads a budget can be set for (not the engineer's personal spend). */
const BUDGET_CATEGORIES = EXPENSE_CATEGORIES.filter((c) => c !== 'PERSONAL') as ExpenseCategory[];
const inrPlain = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

const DAY = 86_400_000;
const MAX_DAYS = 400;
const idStr = (v: unknown) => String(v);
const label = (c?: string | null) => (c ? (CATEGORY_LABEL[c as ExpenseCategory] ?? c) : 'Other');

/**
 * The owner portal: every site side by side, one site in full (money, material, labour,
 * subcontractors, progress, bills), the ledger, dealers, alerts and downloadable reports, for
 * any date range. Owners see the whole company; supervisors only their own sites.
 */
/** Head count for a haazri day: the counted heads, else the named workers. */
const heads = (a: { headCount?: number | null; present: unknown[] }) => a.headCount ?? a.present.length;

type SiteData = Awaited<ReturnType<PortalServiceImpl['loadSite']>>;
type OverviewData = Awaited<ReturnType<PortalServiceImpl['loadOverview']>>;

@Injectable()
export class PortalServiceImpl implements PortalService {
  constructor(
    private readonly rentalRepo: RentalRepository,
    private readonly transferRepo: TransferRepository,
    private readonly userRepo: UserRepository,
    private readonly dash: DashboardService,
    private readonly wages: WagesService,
    private readonly dir: DirectoryService,
    private readonly ledger: LedgerService,
    private readonly khata: KhataService,
    private readonly budgets: BudgetService,
    private readonly entries: LedgerEntryRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly progress: DailyProgressRepository,
    private readonly attendance: AttendanceRepository,
    private readonly workers: WorkerRepository,
    private readonly indents: IndentRepository,
    private readonly tradeJobs: TradeJobRepository,
    private readonly payments: UpiPaymentRepository,
    private readonly alerts: AlertRepository,
    private readonly raBills: RaBillRepository,
  ) {}

  /** YYYY-MM-DD bounds (IST, inclusive). Default: this month so far. */
  range(from?: string, to?: string): Range {
    const today = istDateKey();
    const ok = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(+new Date(s)) && new Date(s).toISOString().slice(0, 10) === s;
    if ((from && !ok(from)) || (to && !ok(to))) throw new BadRequestException('Dates must be YYYY-MM-DD');
    const f = from || `${today.slice(0, 7)}-01`;
    const t = to || today;
    if (f > t) throw new BadRequestException('Start date is after end date');
    const start = istDayRange(f).start;
    const end = istDayRange(t).end;
    const n = Math.round((end.getTime() - start.getTime()) / DAY);
    if (n > MAX_DAYS) throw new BadRequestException(`Pick ${MAX_DAYS} days or fewer`);
    const days = Array.from({ length: n }, (_, i) => istDateKey(new Date(start.getTime() + i * DAY)));
    return { from: f, to: t, start, end, days };
  }

  async me(phone: string) {
    const { user, company, sites } = await this.dash.user(phone);
    return { role: user.role, name: user.name, company: company.name, sites: sites.map((s) => ({ id: idStr(s._id), name: s.name })) };
  }

  /** Replaces a site's budget from the portal form. Amounts in rupees; 0 or empty removes a line. */
  async setBudget(phone: string, siteId: string, body: BudgetInput) {
    const { user, sites } = await this.dash.user(phone);
    if (user.role !== 'OWNER') throw new ForbiddenException('Only the owner can set budgets');
    const site = sites.find((s) => idStr(s._id) === siteId);
    if (!site) throw new NotFoundException('Site not found');
    const amount = (v: unknown, what: string) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 1e12) throw new BadRequestException(`${what}: enter an amount in rupees`);
      return Math.round(n);
    };
    const cats = Array.isArray(body?.categories) ? body.categories : [];
    const categories = cats.map((c) => {
      if (!BUDGET_CATEGORIES.includes(c?.category as ExpenseCategory)) throw new BadRequestException(`Unknown expense head: ${c?.category}`);
      return { category: c.category as ExpenseCategory, amount: amount(c.amount, CATEGORY_LABEL[c.category as ExpenseCategory]) ?? 0 };
    });
    return this.budgets.setAll(site, amount(body?.total, 'Total'), categories);
  }

  /** Every site side by side for the range, plus what needs the owner's attention. */
  async overview(phone: string, r: Range) {
    const d = await this.loadOverview(phone, r);
    const siteRows = d.sites.map((s, i) => this.siteRow(d, r, s, d.budgetViews[i]));
    const total = (k: keyof (typeof siteRows)[number]) => siteRows.reduce((x, s) => x + (s[k] as number), 0);
    return {
      range: { from: r.from, to: r.to, days: r.days.length },
      role: d.user.role,
      kpis: {
        spend: total('spend'),
        cash: total('cash'),
        upi: total('upi'),
        imprest: total('imprest'),
        cashWithEngineers: total('cashWithEngineers'),
        deliveries: total('deliveries'),
        disputed: total('disputed'),
        manDays: total('manDays'),
        progressDays: total('progressDays'),
        avgPerDay: Math.round(total('spend') / Math.max(1, Math.min(r.days.length, this.elapsedDays(r)))),
      },
      sites: siteRows,
      categories: this.cats(d.spend),
      trend: r.days.map((day) => ({
        day,
        total: d.daily.filter((x: any) => x._id.day === day).reduce((a, x: any) => a + x.amount, 0),
        bySite: Object.fromEntries(siteRows.map((s) => [s.id, d.daily.find((x: any) => x._id.day === day && idStr(x._id.siteId) === s.id)?.amount ?? 0])),
      })),
      attention: this.attention(d, siteRows),
    };
  }

  /** The numbers behind the overview, read in one go. */
  private async loadOverview(phone: string, r: Range) {
    const { user, company, sites } = await this.dash.user(phone);
    const owner = user.role === 'OWNER';
    const cid = company._id;
    const siteIds = sites.map((s) => s._id);
    const [spend, daily, given, wallets, receipts, att, prog, pendingUpi, alerts, toVerify, toApprove] = await Promise.all([
      this.entries.spendBreakdown(cid, siteIds, r.start, r.end),
      this.entries.dailySpend(cid, siteIds, r.start, r.end),
      this.entries.imprestBySite(cid, siteIds, r.start, r.end),
      this.ledger.wallets(cid),
      this.receipts.search(cid, { siteIds, from: r.start, to: r.end }),
      this.attendance.search(cid, { siteIds, fromKey: r.from, toKey: r.to }),
      this.progress.search(cid, { siteIds }),
      owner ? this.payments.pendingCount(cid) : 0,
      owner ? this.alerts.latest(cid, 5, true) : [],
      this.tradeJobs.toVerifyCount(cid, siteIds),
      owner ? this.indents.awaitingApprovalCount(cid) : 0,
    ]);
    // Budgets cover the whole project, not the date range; only the owner sees them.
    const budgetViews = owner ? await Promise.all(sites.map((s) => this.budgets.view(s))) : [];
    const myWallets = wallets.filter((w) => siteIds.some((s) => idStr(s) === idStr(w.siteId)) && (owner || idStr(w.holderId) === idStr(user._id)));
    return { user, sites, spend, daily, given, myWallets, receipts, att, prog, pendingUpi, alerts, toVerify, toApprove, budgetViews };
  }

  /** One site's line on the overview, with the flags that put it on the attention list. */
  private siteRow(d: OverviewData, r: Range, s: OverviewData['sites'][number], budget: OverviewData['budgetViews'][number] | undefined) {
    const sid = idStr(s._id);
    const today = istDateKey();
    const main = budget?.lines[0] ?? null;
    const rows = d.spend.filter((x: any) => idStr(x._id.siteId) === sid);
    const recs = d.receipts.filter((x) => idStr(x.siteId) === sid);
    const a = d.att.filter((x) => idStr(x.siteId) === sid);
    const p = d.prog.filter((x) => idStr(x.siteId) === sid);
    const inR = p.filter((x) => x.dateKey >= r.from && x.dateKey <= r.to);
    const cash = d.myWallets.filter((w) => idStr(w.siteId) === sid).reduce((x, w) => x + w.balance, 0);
    const last = p[0] ?? null;
    const staleDays = last ? Math.round((istDayRange(today).start.getTime() - istDayRange(last.dateKey).start.getTime()) / DAY) : null;
    const disputed = recs.filter((x) => x.status === 'DISPUTED').length;
    const flags: string[] = [];
    if (staleDays == null) flags.push('No progress reported yet');
    else if (staleDays >= 3) flags.push(`No progress for ${staleDays} days`);
    if (disputed) flags.push(`${disputed} disputed deliver${disputed === 1 ? 'y' : 'ies'}`);
    if (cash < 0) flags.push('Engineer cash below zero');
    const todayAtt = a.find((x) => x.dateKey === today);
    return {
      id: sid,
      name: s.name,
      spend: rows.reduce((x, y: any) => x + y.amount, 0),
      cash: rows.filter((y: any) => y._id.mode === 'CASH').reduce((x, y: any) => x + y.amount, 0),
      upi: rows.filter((y: any) => y._id.mode === 'UPI').reduce((x, y: any) => x + y.amount, 0),
      entries: rows.reduce((x, y: any) => x + y.n, 0),
      imprest: d.given.find((g: any) => idStr(g._id) === sid)?.amount ?? 0,
      cashWithEngineers: cash,
      deliveries: recs.length,
      verified: recs.filter((x) => x.status === 'VERIFIED').length,
      disputed,
      pendingDealer: recs.filter((x) => x.status === 'PENDING_DEALER').length,
      manDays: a.reduce((x, y) => x + heads(y), 0),
      labourToday: todayAtt ? heads(todayAtt) : null,
      progressDays: inR.length,
      photos: inR.reduce((x, y) => x + y.photoIds.length, 0),
      lastProgress: last ? { date: last.dateKey, work: last.work.join('; ') } : null,
      budget: main ? { label: main.label, budget: main.budget, spent: main.spent, pct: main.pct } : null,
      categories: this.cats(rows),
      flags,
    };
  }

  /** Site flags, budgets past 80%, untagged UPI, jobs to verify, indents to approve, alerts. */
  private attention(d: OverviewData, siteRows: { id: string; name: string; flags: string[] }[]) {
    const out: { kind: string; text: string; link?: string }[] = [];
    const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
    for (const s of siteRows) for (const f of s.flags) out.push({ kind: 'site', text: `${s.name}: ${f}`, link: `/dash/site/${s.id}` });
    d.budgetViews.forEach((v, i) => {
      for (const l of v?.lines ?? []) {
        if (l.pct < 80) continue;
        const head = l.key === 'TOTAL' ? 'budget' : `${l.label} budget`;
        const name = d.sites[i].name;
        const text = l.left < 0 ? `${name}: over the ${head} by ${inrPlain(-l.left)}` : `${name}: ${l.pct}% of the ${head} used, ${inrPlain(l.left)} left`;
        out.push({ kind: 'budget', text, link: `/dash/site/${idStr(d.sites[i]._id)}` });
      }
    });
    if (d.pendingUpi) out.push({ kind: 'upi', text: `${n(d.pendingUpi, 'UPI payment', 'UPI payments')} waiting for a site/head`, link: '/dash/money' });
    if (d.toVerify)
      out.push({ kind: 'trade', text: `${n(d.toVerify, 'subcontractor job', 'subcontractor jobs')} waiting for site verification`, link: '/dash/labour' });
    if (d.toApprove)
      out.push({ kind: 'indent', text: `${n(d.toApprove, 'material indent', 'material indents')} waiting for your approval`, link: '/dash/materials' });
    for (const a of d.alerts) out.push({ kind: 'alert', text: a.message.replace(/\*/g, '').split('\n')[0], link: '/dash/alerts' });
    return out;
  }

  /** One site in full for the range. */
  async site(phone: string, siteId: string, r: Range) {
    const d = await this.loadSite(phone, siteId, r);
    return {
      range: { from: r.from, to: r.to, days: r.days.length },
      site: {
        id: siteId,
        name: d.site.name,
        supervisors: d.people
          .filter((p) => p.role === 'SUPERVISOR' && p.siteIds.some((x) => idStr(x) === siteId))
          .map((p) => ({ name: p.name, phone: p.phone })),
      },
      budget: d.owner ? await this.budgets.view(d.site) : null,
      kpis: this.siteKpis(d),
      categories: this.cats(d.exp.map((e) => ({ _id: { category: e.category }, amount: e.amount }))),
      trend: this.siteTrend(d, r),
      engineers: d.siteWallets.map((w) => ({ engineer: d.who(w.holderId), given: w.given, spent: w.spent, balance: w.balance })),
      entries: this.siteEntries(d),
      materials: this.siteMaterials(d),
      labour: this.siteLabour(d),
      progress: d.prog.map((p) => ({
        date: p.dateKey,
        work: p.work,
        notes: p.notes,
        mistri: p.mistriCount,
        beldar: p.beldarCount,
        other: p.otherLabourCount,
        photos: p.photoIds.map(idStr),
        by: p.reportedBy.map(d.who),
      })),
      raBills: d.owner
        ? d.bills.map((b) => ({
            number: b.number,
            from: b.from,
            to: b.to,
            claim: b.currentClaim,
            previous: b.previousClaim,
            mediaId: b.mediaId ? idStr(b.mediaId) : null,
            at: b.createdAt,
          }))
        : [],
    };
  }

  /** Everything the site page shows, read in one go, plus name lookups. */
  private async loadSite(phone: string, siteId: string, r: Range) {
    const { user, company, sites } = await this.dash.user(phone);
    const site = sites.find((s) => idStr(s._id) === siteId);
    if (!site) throw new NotFoundException('Site not found');
    const owner = user.role === 'OWNER';
    const cid = company._id;
    const sid = site._id;
    const [people, entries, wallets, receipts, att, workers, prog, jobs, trades, indents, transfers, rentals, bills] = await Promise.all([
      this.userRepo.ofCompany(cid),
      this.entries.search(cid, { siteIds: [sid], from: r.start, to: r.end, ...(owner ? {} : { madeOrHeldBy: user._id }) }, { limit: 1000 }),
      this.ledger.wallets(cid),
      this.receipts.search(cid, { siteIds: [sid], from: r.start, to: r.end }),
      this.attendance.search(cid, { siteIds: [sid], fromKey: r.from, toKey: r.to }),
      this.workers.availableTo(cid, sid),
      this.progress.search(cid, { siteIds: [sid], fromKey: r.from, toKey: r.to }),
      this.tradeJobs.onSites(cid, [sid], r.start, r.end),
      this.dir.companyTrades(cid),
      this.indents.onSite(cid, sid, r.start, r.end),
      this.transferRepo.ofSite(cid, sid, r.start, r.end),
      this.rentalRepo.onSiteSince(cid, sid, r.start),
      this.raBills.ofSite(cid, sid),
    ]);
    return {
      site,
      siteId,
      owner,
      people,
      entries,
      receipts,
      att,
      workers,
      prog,
      jobs,
      trades,
      indents,
      transfers,
      rentals,
      bills,
      /** Expenses the owner sees as site spend (personal ones are not site cost). */
      exp: entries.filter((e) => e.kind === 'EXPENSE' && e.category !== 'PERSONAL'),
      siteWallets: wallets.filter((w) => idStr(w.siteId) === siteId && (owner || idStr(w.holderId) === idStr(user._id))),
      who: (id: unknown) => people.find((p) => idStr(p._id) === idStr(id))?.name ?? '—',
      siteName: (id: unknown) => sites.find((s) => idStr(s._id) === idStr(id))?.name ?? '—',
    };
  }

  private siteKpis(d: SiteData) {
    const sum = (xs: { amount?: number | null }[]) => xs.reduce((a, x) => a + (x.amount ?? 0), 0);
    return {
      spend: sum(d.exp),
      cash: sum(d.exp.filter((e) => e.mode === 'CASH')),
      upi: sum(d.exp.filter((e) => e.mode === 'UPI')),
      imprest: sum(d.entries.filter((e) => e.kind === 'IMPREST')),
      cashWithEngineers: d.siteWallets.reduce((a, w) => a + w.balance, 0),
      deliveries: d.receipts.length,
      disputed: d.receipts.filter((x) => x.status === 'DISPUTED').length,
      manDays: d.att.reduce((a, x) => a + heads(x), 0),
      progressDays: d.prog.length,
      photos: d.prog.reduce((a, p) => a + p.photoIds.length, 0),
    };
  }

  private siteTrend(d: SiteData, r: Range) {
    const byDay = new Map<string, number>();
    for (const e of d.exp) byDay.set(istDateKey(e.occurredAt), (byDay.get(istDateKey(e.occurredAt)) ?? 0) + e.amount);
    return r.days.map((day) => ({ day, total: byDay.get(day) ?? 0 }));
  }

  private siteEntries(d: SiteData) {
    return d.entries.slice(0, 300).map((e) => ({
      id: idStr(e._id),
      at: e.occurredAt,
      kind: e.kind,
      mode: e.mode,
      category: e.kind === 'IMPREST' ? 'Cash given' : label(e.category),
      item: e.kind === 'IMPREST' ? `Imprest to ${d.who(e.holderId)}` : (e.item ?? ''),
      qty: e.qty,
      unit: e.unit,
      amount: e.amount,
      paidTo: e.paidTo,
      by: d.who(e.createdBy),
      mediaId: e.mediaIds[0] ? idStr(e.mediaIds[0]) : null,
      flags: e.flags,
    }));
  }

  /** Material received (verified deliveries, summed by material + unit), deliveries, indents, transfers, rentals. */
  private siteMaterials(d: SiteData) {
    const totals = new Map<string, { material: string; unit: string; qty: number; deliveries: number }>();
    for (const rc of d.receipts.filter((x) => x.status === 'VERIFIED'))
      for (const it of rc.items) {
        const k = `${it.material.toLowerCase()}|${it.unit ?? ''}`;
        const cur = totals.get(k) ?? { material: it.material, unit: it.unit ?? '', qty: 0, deliveries: 0 };
        cur.qty += it.qty ?? 0;
        cur.deliveries++;
        totals.set(k, cur);
      }
    return {
      received: [...totals.values()].sort((a, b) => b.deliveries - a.deliveries),
      deliveries: d.receipts.map((x) => ({
        id: idStr(x._id),
        at: x.createdAt,
        dealer: x.dealerName,
        items: itemsText(x),
        challan: x.challanNumber,
        amount: x.amount,
        status: x.status,
        dispute: x.disputeNote,
        by: d.who(x.loggedBy),
        mediaId: x.mediaIds[0] ? idStr(x.mediaIds[0]) : null,
      })),
      indents: d.indents.map((i) => ({
        number: i.number,
        at: i.createdAt,
        items: itemsText(i),
        dealer: i.dealerName,
        status: i.status,
        by: d.who(i.requestedBy),
      })),
      transfers: d.transfers.map((t) => ({
        at: t.createdAt,
        items: itemsText(t),
        from: d.siteName(t.fromSiteId),
        to: d.siteName(t.toSiteId),
        status: t.status,
        direction: idStr(t.toSiteId) === d.siteId ? ('in' as const) : ('out' as const),
      })),
      rentals: d.rentals.map((x) => ({
        item: x.item,
        qty: x.qty,
        vendor: x.vendor,
        perDay: x.qty * x.ratePerDay,
        days: rentDays(x),
        accrued: rentAccrued(x),
        returned: !!x.returnedAt,
      })),
    };
  }

  /** Haazri days, the workers with their days, and subcontractor jobs. */
  private siteLabour(d: SiteData) {
    const trade = (id: unknown) => d.trades.find((t) => idStr(t._id) === idStr(id));
    return {
      days: d.att.map((a) => ({
        date: a.dateKey,
        heads: heads(a),
        present: a.present.map((p) => d.workers.find((w) => idStr(w._id) === idStr(p))?.name).filter((n): n is string => !!n),
        photos: a.mediaIds.map(idStr),
        by: d.who(a.reportedBy),
        located: !!a.location,
      })),
      workers: d.workers.map((w) => ({
        name: w.name,
        kind: w.kind,
        rate: w.dailyRate,
        days: d.att.filter((a) => a.present.some((p) => idStr(p) === idStr(w._id))).length,
      })),
      trades: d.jobs.map((j) => ({
        at: j.createdAt,
        trade: trade(j.tradeId)?.name ?? '—',
        type: trade(j.tradeId)?.trade ?? '',
        kind: j.kind,
        work: j.work,
        qty: j.qty,
        unit: j.unit,
        amount: j.amount,
        paid: j.paidAmount,
        status: j.status,
        mediaId: j.mediaIds[0] ? idStr(j.mediaIds[0]) : null,
      })),
    };
  }

  /** Every ledger line in the range, filterable by site and type. */
  async ledgerRows(phone: string, r: Range, siteId?: string) {
    const { user, company, sites } = await this.dash.user(phone);
    const ids = siteId ? sites.filter((s) => idStr(s._id) === siteId).map((s) => s._id) : sites.map((s) => s._id);
    if (siteId && !ids.length) throw new NotFoundException('Site not found');
    const mine = user.role !== 'OWNER' ? { madeOrHeldBy: user._id } : {};
    const [rows, people] = await Promise.all([
      this.entries.search(company._id, { siteIds: ids, from: r.start, to: r.end, ...mine }, { limit: 5000 }),
      this.userRepo.ofCompany(company._id),
    ]);
    const who = (id: unknown) => people.find((p) => idStr(p._id) === idStr(id))?.name ?? '';
    const siteName = (id: unknown) => sites.find((s) => idStr(s._id) === idStr(id))?.name ?? '';
    return rows.map((e) => ({
      id: idStr(e._id),
      at: e.occurredAt,
      site: siteName(e.siteId),
      kind: e.kind,
      mode: e.mode,
      category: e.kind === 'IMPREST' ? 'Cash given' : label(e.category),
      item: e.kind === 'IMPREST' ? `Imprest to ${who(e.holderId)}` : (e.item ?? ''),
      qty: e.qty,
      unit: e.unit,
      amount: e.amount,
      paidTo: e.paidTo,
      holder: who(e.holderId),
      by: who(e.createdBy),
      mediaId: e.mediaIds[0] ? idStr(e.mediaIds[0]) : null,
      personal: e.category === 'PERSONAL',
    }));
  }

  async dealers(phone: string) {
    const { user, company } = await this.dash.user(phone);
    if (user.role !== 'OWNER') throw new ForbiddenException();
    const dealers = await this.dir.companyDealers(company._id);
    const ks = await Promise.all(dealers.map((d) => this.khata.build(d)));
    return ks
      .map((k) => ({
        id: k.dealer.id,
        name: k.dealer.name,
        phone: k.dealer.phone ?? null,
        billed: k.billed,
        paid: k.paid,
        due: k.due,
        unpriced: k.unpriced,
        pending: k.pending,
        link: k.dealer.phone ? this.khata.link(k.dealer.id) : null,
        rows: k.rows.slice(-200).reverse(),
      }))
      .sort((a, b) => b.due - a.due);
  }

  async alertList(phone: string) {
    const { user, company } = await this.dash.user(phone);
    if (user.role !== 'OWNER') throw new ForbiddenException();
    const rows = await this.alerts.latest(company._id, 200);
    return rows.map((a) => ({ id: idStr(a._id), kind: a.kind, message: a.message.replace(/\*/g, ''), status: a.status ?? 'OPEN', at: a.createdAt }));
  }

  /** Labour across sites: attendance per site per day and subcontractor jobs. */
  async labour(phone: string, r: Range) {
    const { company, sites } = await this.dash.user(phone);
    const ids = sites.map((s) => s._id);
    const [att, jobs, trades] = await Promise.all([
      this.attendance.search(company._id, { siteIds: ids, fromKey: r.from, toKey: r.to }),
      this.tradeJobs.onSites(company._id, ids, r.start, r.end),
      this.dir.companyTrades(company._id),
    ]);
    const tradeOf = (id: unknown) => trades.find((t) => idStr(t._id) === idStr(id));
    return {
      range: { from: r.from, to: r.to },
      sites: sites.map((s) => ({ id: idStr(s._id), name: s.name })),
      grid: r.days.map((d) => ({
        day: d,
        bySite: Object.fromEntries(
          sites.map((s) => [
            idStr(s._id),
            (() => {
              const a = att.find((x) => x.dateKey === d && idStr(x.siteId) === idStr(s._id));
              return a ? (a.headCount ?? a.present.length) : null;
            })(),
          ]),
        ),
      })),
      trades: jobs.map((j) => ({
        at: j.createdAt,
        site: sites.find((s) => idStr(s._id) === idStr(j.siteId))?.name ?? '—',
        trade: tradeOf(j.tradeId)?.name ?? '—',
        type: tradeOf(j.tradeId)?.trade ?? '',
        kind: j.kind,
        work: j.work,
        amount: j.amount,
        paid: j.paidAmount,
        status: j.status,
      })),
    };
  }

  /** Spend summed by category label. */
  private cats(rows: any[]) {
    const m = new Map<string, number>();
    for (const r of rows) {
      if (r._id?.category === 'PERSONAL') continue;
      const k = label(r._id?.category);
      m.set(k, (m.get(k) ?? 0) + r.amount);
    }
    return [...m.entries()].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);
  }

  /** Days of the range up to today (for a per-day average of a range that ends in the future). */
  private elapsedDays(r: Range) {
    const today = istDateKey();
    return r.days.filter((d) => d <= today).length || 1;
  }

  async wageSheet(phone: string, siteId: string, week?: string): Promise<Wire<WageSheetView>> {
    const { company, sites } = await this.dash.user(phone);
    const w = this.wages.week(company, week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : undefined);
    return this.wages.view(await this.wages.load(this.wages.site(sites, siteId), w), this.wages.wageDay(company));
  }

  async wageAction(phone: string, action: string, siteId: string, week: string): Promise<Wire<WageSheetView>> {
    const { user, company, sites } = await this.dash.user(phone);
    if (user.role !== 'OWNER') throw new ForbiddenException('Only the owner can approve or pay the hafta here');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week ?? '')) throw new BadRequestException('week: YYYY-MM-DD');
    const site = this.wages.site(sites, siteId);
    const w = this.wages.week(company, week);
    if (action === 'approve') await this.wages.approve(user, site, w);
    else if (action === 'pay') await this.wages.pay(user, site, w);
    else throw new BadRequestException('approve or pay');
    return this.wages.view(await this.wages.load(site, w), this.wages.wageDay(company));
  }

  async setWageDay(phone: string, day: number): Promise<{ day: string }> {
    const { user } = await this.dash.user(phone);
    return { day: await this.wages.setWageDay(user, Number(day)) };
  }
}
