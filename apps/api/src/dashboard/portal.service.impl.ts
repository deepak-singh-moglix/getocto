import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CATEGORY_LABEL, EXPENSE_CATEGORIES, ExpenseCategory } from '../common/types';
import { istDateKey, istDayRange, itemsText } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { KhataFlow } from '../flows/khata.flow';
import { rentAccrued, rentDays, SiteOpsFlow } from '../flows/site-ops.flow';
import { Alert, Attendance, DailyProgress, Indent, LedgerEntry, MaterialReceipt, RaBill, TradeJob, UpiPayment, Worker } from '../schemas';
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
@Injectable()
export class PortalServiceImpl implements PortalService {
  constructor(
    private readonly dash: DashboardService,
    private readonly wages: WagesService,
    private readonly dir: DirectoryService,
    private readonly ledger: LedgerService,
    private readonly khata: KhataFlow,
    private readonly siteOps: SiteOpsFlow,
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
    const { user, company, sites } = await this.dash.user(phone);
    const owner = user.role === 'OWNER';
    const cid = company._id;
    const siteIds = sites.map((s) => s._id);
    const inRange = { $gte: r.start, $lt: r.end };
    const [spend, daily, given, wallets, receipts, att, prog, pendingUpi, alerts, toVerify, toApprove] = await Promise.all([
      this.entries.aggregate([
        { $match: { companyId: cid, siteId: { $in: siteIds }, kind: 'EXPENSE', status: 'ACTIVE', category: { $ne: 'PERSONAL' }, occurredAt: inRange } },
        { $group: { _id: { siteId: '$siteId', category: '$category', mode: '$mode' }, amount: { $sum: '$amount' }, n: { $sum: 1 } } },
      ]),
      this.entries.aggregate([
        { $match: { companyId: cid, siteId: { $in: siteIds }, kind: 'EXPENSE', status: 'ACTIVE', category: { $ne: 'PERSONAL' }, occurredAt: inRange } },
        {
          $group: {
            _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$occurredAt', timezone: 'Asia/Kolkata' } }, siteId: '$siteId' },
            amount: { $sum: '$amount' },
          },
        },
      ]),
      this.entries.aggregate([
        { $match: { companyId: cid, siteId: { $in: siteIds }, kind: 'IMPREST', status: 'ACTIVE', occurredAt: inRange } },
        { $group: { _id: '$siteId', amount: { $sum: '$amount' } } },
      ]),
      this.ledger.wallets(cid),
      this.receipts.find({ companyId: cid, siteId: { $in: siteIds }, createdAt: inRange }, { siteId: 1, status: 1, amount: 1 }).lean(),
      this.attendance
        .find({ companyId: cid, siteId: { $in: siteIds }, dateKey: { $gte: r.from, $lte: r.to } }, { siteId: 1, dateKey: 1, headCount: 1, present: 1 })
        .lean(),
      this.progress
        .find({ companyId: cid, siteId: { $in: siteIds } }, { siteId: 1, dateKey: 1, work: 1, photoIds: 1 })
        .sort({ dateKey: -1 })
        .lean(),
      owner ? this.payments.countDocuments({ companyId: cid, status: 'PENDING_TAG' }) : 0,
      owner ? this.alerts.find({ companyId: cid, status: 'OPEN' }).sort({ createdAt: -1 }).limit(5).lean() : [],
      this.tradeJobs.countDocuments({ companyId: cid, siteId: { $in: siteIds }, status: 'PENDING_VERIFY' }),
      owner ? this.indents.countDocuments({ companyId: cid, status: 'PENDING_APPROVAL' }) : 0,
    ]);
    const myWallets = wallets.filter((w: any) => siteIds.some((s) => idStr(s) === idStr(w.siteId)) && (owner || idStr(w.holderId) === idStr(user._id)));
    const today = istDateKey();
    const heads = (a: { headCount?: number | null; present: unknown[] }) => a.headCount ?? a.present.length;

    // Budgets cover the whole project, not the date range; only the owner sees them.
    const budgetViews = owner ? await Promise.all(sites.map((s) => this.budgets.view(s))) : [];
    const siteRows = sites.map((s, i) => {
      const sid = idStr(s._id);
      const main = budgetViews[i]?.lines[0] ?? null;
      const rows = spend.filter((x: any) => idStr(x._id.siteId) === sid);
      const recs = receipts.filter((x) => idStr(x.siteId) === sid);
      const a = att.filter((x) => idStr(x.siteId) === sid);
      const p = prog.filter((x) => idStr(x.siteId) === sid);
      const inR = p.filter((x) => x.dateKey >= r.from && x.dateKey <= r.to);
      const cash = myWallets.filter((w: any) => idStr(w.siteId) === sid).reduce((x: number, w: any) => x + w.balance, 0);
      const last = p[0] ?? null;
      const staleDays = last ? Math.round((istDayRange(today).start.getTime() - istDayRange(last.dateKey).start.getTime()) / DAY) : null;
      const flags: string[] = [];
      if (staleDays == null) flags.push('No progress reported yet');
      else if (staleDays >= 3) flags.push(`No progress for ${staleDays} days`);
      const disputed = recs.filter((x) => x.status === 'DISPUTED').length;
      if (disputed) flags.push(`${disputed} disputed deliver${disputed === 1 ? 'y' : 'ies'}`);
      if (cash < 0) flags.push('Engineer cash below zero');
      return {
        id: sid,
        name: s.name,
        spend: rows.reduce((x, y: any) => x + y.amount, 0),
        cash: rows.filter((y: any) => y._id.mode === 'CASH').reduce((x, y: any) => x + y.amount, 0),
        upi: rows.filter((y: any) => y._id.mode === 'UPI').reduce((x, y: any) => x + y.amount, 0),
        entries: rows.reduce((x, y: any) => x + y.n, 0),
        imprest: given.find((g: any) => idStr(g._id) === sid)?.amount ?? 0,
        cashWithEngineers: cash,
        deliveries: recs.length,
        verified: recs.filter((x) => x.status === 'VERIFIED').length,
        disputed,
        pendingDealer: recs.filter((x) => x.status === 'PENDING_DEALER').length,
        manDays: a.reduce((x, y) => x + heads(y), 0),
        labourToday: a.find((x) => x.dateKey === today) ? heads(a.find((x) => x.dateKey === today)!) : null,
        progressDays: inR.length,
        photos: inR.reduce((x, y) => x + y.photoIds.length, 0),
        lastProgress: last ? { date: last.dateKey, work: last.work.join('; ') } : null,
        budget: main ? { label: main.label, budget: main.budget, spent: main.spent, pct: main.pct } : null,
        categories: this.cats(rows),
        flags,
      };
    });

    const attention: { kind: string; text: string; link?: string }[] = [];
    for (const s of siteRows) for (const f of s.flags) attention.push({ kind: 'site', text: `${s.name}: ${f}`, link: `/dash/site/${s.id}` });
    budgetViews.forEach((v, i) => {
      for (const l of v?.lines ?? []) {
        if (l.pct < 80) continue;
        const head = l.key === 'TOTAL' ? 'budget' : `${l.label} budget`;
        const text =
          l.left < 0
            ? `${sites[i].name}: over the ${head} by ${inrPlain(-l.left)}`
            : `${sites[i].name}: ${l.pct}% of the ${head} used, ${inrPlain(l.left)} left`;
        attention.push({ kind: 'budget', text, link: `/dash/site/${idStr(sites[i]._id)}` });
      }
    });
    if (pendingUpi)
      attention.push({ kind: 'upi', text: `${pendingUpi} UPI payment${pendingUpi === 1 ? '' : 's'} waiting for a site/head`, link: '/dash/money' });
    if (toVerify)
      attention.push({ kind: 'trade', text: `${toVerify} subcontractor job${toVerify === 1 ? '' : 's'} waiting for site verification`, link: '/dash/labour' });
    if (toApprove)
      attention.push({ kind: 'indent', text: `${toApprove} material indent${toApprove === 1 ? '' : 's'} waiting for your approval`, link: '/dash/materials' });
    for (const a of alerts) attention.push({ kind: 'alert', text: a.message.replace(/\*/g, '').split('\n')[0], link: '/dash/alerts' });

    const total = (k: keyof (typeof siteRows)[number]) => siteRows.reduce((x, s) => x + (s[k] as number), 0);
    return {
      range: { from: r.from, to: r.to, days: r.days.length },
      role: user.role,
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
      categories: this.cats(spend),
      trend: r.days.map((d) => ({
        day: d,
        total: daily.filter((x: any) => x._id.day === d).reduce((a, x: any) => a + x.amount, 0),
        bySite: Object.fromEntries(siteRows.map((s) => [s.id, daily.find((x: any) => x._id.day === d && idStr(x._id.siteId) === s.id)?.amount ?? 0])),
      })),
      attention,
    };
  }

  /** One site in full for the range. */
  async site(phone: string, siteId: string, r: Range) {
    const { user, company, sites } = await this.dash.user(phone);
    const site = sites.find((s) => idStr(s._id) === siteId);
    if (!site) throw new NotFoundException('Site not found');
    const owner = user.role === 'OWNER';
    const cid = company._id;
    const sid = site._id;
    const inRange = { $gte: r.start, $lt: r.end };
    const [people, entries, wallets, receipts, att, workers, prog, jobs, trades, indents, transfers, rentals, bills] = await Promise.all([
      this.dir.users.find({ companyId: cid }, { name: 1, phone: 1, role: 1, siteIds: 1 }).lean(),
      this.entries
        .find({
          companyId: cid,
          siteId: sid,
          status: 'ACTIVE',
          occurredAt: inRange,
          ...(owner ? {} : { $or: [{ createdBy: user._id }, { holderId: user._id }] }),
        })
        .sort({ occurredAt: -1 })
        .limit(1000)
        .lean(),
      this.ledger.wallets(cid),
      this.receipts.find({ companyId: cid, siteId: sid, createdAt: inRange }).sort({ createdAt: -1 }).lean(),
      this.attendance
        .find({ companyId: cid, siteId: sid, dateKey: { $gte: r.from, $lte: r.to } })
        .sort({ dateKey: -1 })
        .lean(),
      this.workers.find({ companyId: cid, active: true, $or: [{ siteId: sid }, { siteId: null }] }).lean(),
      this.progress
        .find({ companyId: cid, siteId: sid, dateKey: { $gte: r.from, $lte: r.to } })
        .sort({ dateKey: -1 })
        .lean(),
      this.tradeJobs.find({ companyId: cid, siteId: sid, createdAt: inRange }).sort({ createdAt: -1 }).lean(),
      this.dir.companyTrades(cid),
      this.indents.find({ companyId: cid, siteId: sid, createdAt: inRange }).sort({ createdAt: -1 }).lean(),
      this.siteOps.transfers
        .find({ companyId: cid, $or: [{ fromSiteId: sid }, { toSiteId: sid }], createdAt: inRange })
        .sort({ createdAt: -1 })
        .lean(),
      this.siteOps.rentals.find({ companyId: cid, siteId: sid, $or: [{ returnedAt: null }, { returnedAt: { $gte: r.start } }] }).lean(),
      this.raBills.find({ companyId: cid, siteId: sid }).sort({ number: -1 }).lean(),
    ]);
    const who = (id: unknown) => people.find((p) => idStr(p._id) === idStr(id))?.name ?? '—';
    const siteName = (id: unknown) => sites.find((s) => idStr(s._id) === idStr(id))?.name ?? '—';
    const exp = entries.filter((e) => e.kind === 'EXPENSE' && e.category !== 'PERSONAL');
    const sum = (xs: { amount?: number | null }[]) => xs.reduce((a, x) => a + (x.amount ?? 0), 0);
    const heads = (a: Attendance) => a.headCount ?? a.present.length;
    const siteWallets = wallets.filter((w: any) => idStr(w.siteId) === siteId && (owner || idStr(w.holderId) === idStr(user._id)));
    const byDay = new Map<string, number>();
    for (const e of exp) byDay.set(istDateKey(e.occurredAt), (byDay.get(istDateKey(e.occurredAt)) ?? 0) + e.amount);

    // Material received (verified deliveries), summed by material + unit.
    const matTotals = new Map<string, { material: string; unit: string; qty: number; deliveries: number }>();
    for (const rc of receipts.filter((x) => x.status === 'VERIFIED'))
      for (const it of rc.items) {
        const k = `${it.material.toLowerCase()}|${it.unit ?? ''}`;
        const cur = matTotals.get(k) ?? { material: it.material, unit: it.unit ?? '', qty: 0, deliveries: 0 };
        cur.qty += it.qty ?? 0;
        cur.deliveries++;
        matTotals.set(k, cur);
      }

    return {
      range: { from: r.from, to: r.to, days: r.days.length },
      site: {
        id: siteId,
        name: site.name,
        supervisors: people.filter((p) => p.role === 'SUPERVISOR' && p.siteIds.some((x) => idStr(x) === siteId)).map((p) => ({ name: p.name, phone: p.phone })),
      },
      budget: owner ? await this.budgets.view(site) : null,
      kpis: {
        spend: sum(exp),
        cash: sum(exp.filter((e) => e.mode === 'CASH')),
        upi: sum(exp.filter((e) => e.mode === 'UPI')),
        imprest: sum(entries.filter((e) => e.kind === 'IMPREST')),
        cashWithEngineers: siteWallets.reduce((a: number, w: any) => a + w.balance, 0),
        deliveries: receipts.length,
        disputed: receipts.filter((x) => x.status === 'DISPUTED').length,
        manDays: att.reduce((a, x) => a + heads(x), 0),
        progressDays: prog.length,
        photos: prog.reduce((a, p) => a + p.photoIds.length, 0),
      },
      categories: this.cats(exp.map((e) => ({ _id: { category: e.category }, amount: e.amount }))),
      trend: r.days.map((d) => ({ day: d, total: byDay.get(d) ?? 0 })),
      engineers: siteWallets.map((w: any) => ({ engineer: who(w.holderId), given: w.given, spent: w.spent, balance: w.balance })),
      entries: entries.slice(0, 300).map((e) => ({
        id: idStr(e._id),
        at: e.occurredAt,
        kind: e.kind,
        mode: e.mode,
        category: e.kind === 'IMPREST' ? 'Cash given' : label(e.category),
        item: e.kind === 'IMPREST' ? `Imprest to ${who(e.holderId)}` : (e.item ?? ''),
        qty: e.qty,
        unit: e.unit,
        amount: e.amount,
        paidTo: e.paidTo,
        by: who(e.createdBy),
        mediaId: e.mediaIds[0] ? idStr(e.mediaIds[0]) : null,
        flags: e.flags,
      })),
      materials: {
        received: [...matTotals.values()].sort((a, b) => b.deliveries - a.deliveries),
        deliveries: receipts.map((x) => ({
          id: idStr(x._id),
          at: x.createdAt,
          dealer: x.dealerName,
          items: itemsText(x),
          challan: x.challanNumber,
          amount: x.amount,
          status: x.status,
          dispute: x.disputeNote,
          by: who(x.loggedBy),
          mediaId: x.mediaIds[0] ? idStr(x.mediaIds[0]) : null,
        })),
        indents: indents.map((i) => ({
          number: i.number,
          at: i.createdAt,
          items: itemsText(i),
          dealer: i.dealerName,
          status: i.status,
          by: who(i.requestedBy),
        })),
        transfers: transfers.map((t) => ({
          at: t.createdAt,
          items: itemsText(t),
          from: siteName(t.fromSiteId),
          to: siteName(t.toSiteId),
          status: t.status,
          direction: idStr(t.toSiteId) === siteId ? ('in' as const) : ('out' as const),
        })),
        rentals: rentals.map((x) => ({
          item: x.item,
          qty: x.qty,
          vendor: x.vendor,
          perDay: x.qty * x.ratePerDay,
          days: rentDays(x),
          accrued: rentAccrued(x),
          returned: !!x.returnedAt,
        })),
      },
      labour: {
        days: att.map((a) => ({
          date: a.dateKey,
          heads: heads(a),
          present: a.present.map((p) => workers.find((w) => idStr(w._id) === idStr(p))?.name).filter((n): n is string => !!n),
          photos: a.mediaIds.map(idStr),
          by: who(a.reportedBy),
          located: !!a.location,
        })),
        workers: workers.map((w) => ({
          name: w.name,
          kind: w.kind,
          rate: w.dailyRate,
          days: att.filter((a) => a.present.some((p) => idStr(p) === idStr(w._id))).length,
        })),
        trades: jobs.map((j) => ({
          at: j.createdAt,
          trade: trades.find((t) => idStr(t._id) === idStr(j.tradeId))?.name ?? '—',
          type: trades.find((t) => idStr(t._id) === idStr(j.tradeId))?.trade ?? '',
          kind: j.kind,
          work: j.work,
          qty: j.qty,
          unit: j.unit,
          amount: j.amount,
          paid: j.paidAmount,
          status: j.status,
          mediaId: j.mediaIds[0] ? idStr(j.mediaIds[0]) : null,
        })),
      },
      progress: prog.map((p) => ({
        date: p.dateKey,
        work: p.work,
        notes: p.notes,
        mistri: p.mistriCount,
        beldar: p.beldarCount,
        other: p.otherLabourCount,
        photos: p.photoIds.map(idStr),
        by: p.reportedBy.map(who),
      })),
      raBills: owner
        ? bills.map((b) => ({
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

  /** Every ledger line in the range, filterable by site and type. */
  async ledgerRows(phone: string, r: Range, siteId?: string) {
    const { user, company, sites } = await this.dash.user(phone);
    const ids = siteId ? sites.filter((s) => idStr(s._id) === siteId).map((s) => s._id) : sites.map((s) => s._id);
    if (siteId && !ids.length) throw new NotFoundException('Site not found');
    const q: any = { companyId: company._id, siteId: { $in: ids }, status: 'ACTIVE', occurredAt: { $gte: r.start, $lt: r.end } };
    if (user.role !== 'OWNER') q.$or = [{ createdBy: user._id }, { holderId: user._id }];
    const [rows, people] = await Promise.all([
      this.entries.find(q).sort({ occurredAt: -1 }).limit(5000).lean(),
      this.dir.users.find({ companyId: company._id }, { name: 1 }).lean(),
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
    const rows = await this.alerts.find({ companyId: company._id }).sort({ createdAt: -1 }).limit(200).lean();
    return rows.map((a) => ({ id: idStr(a._id), kind: a.kind, message: a.message.replace(/\*/g, ''), status: a.status ?? 'OPEN', at: a.createdAt }));
  }

  /** Labour across sites: attendance per site per day and subcontractor jobs. */
  async labour(phone: string, r: Range) {
    const { company, sites } = await this.dash.user(phone);
    const ids = sites.map((s) => s._id);
    const [att, jobs, trades] = await Promise.all([
      this.attendance.find({ companyId: company._id, siteId: { $in: ids }, dateKey: { $gte: r.from, $lte: r.to } }).lean(),
      this.tradeJobs
        .find({ companyId: company._id, siteId: { $in: ids }, createdAt: { $gte: r.start, $lt: r.end } })
        .sort({ createdAt: -1 })
        .lean(),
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
