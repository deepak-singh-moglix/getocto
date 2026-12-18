import { Injectable, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { CATEGORY_LABEL, ExpenseCategory } from '../common/types';
import { istDateKey, istDayRange } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { GroupService } from '../core/group.service';
import { LedgerService } from '../core/ledger.service';
import { periodRange } from '../flows/query.flow';
import { Alert, Attendance, DailyProgress, Lead, LedgerEntry, MaterialReceipt, MessageLog, TradeJob, UpiPayment } from '../schemas';
import { ANY_COMPANY } from '../core/tenancy';
import type { LeadStatus } from '@octo/shared';
import {
  AlertRepository,
  AttendanceRepository,
  DailyProgressRepository,
  LeadRepository,
  LedgerEntryRepository,
  MaterialReceiptRepository,
  MessageLogRepository,
  TradeJobRepository,
  UpiPaymentRepository,
} from '../repositories';
import { PlatformService } from './platform.service';

const DAY = 86_400_000;
const QUIET_DAYS = 3;
const idStr = (v: unknown) => String(v);

/**
 * The OCTO team's view across every customer: sales pipeline, who signed up, who is active,
 * and what each company and site is doing. Read-only; nothing here changes customer data.
 */
@Injectable()
export class PlatformServiceImpl implements PlatformService {
  constructor(
    private readonly leads: LeadRepository,
    private readonly messages: MessageLogRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly alerts: AlertRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly progress: DailyProgressRepository,
    private readonly attendance: AttendanceRepository,
    private readonly payments: UpiPaymentRepository,
    private readonly tradeJobs: TradeJobRepository,
    private readonly dir: DirectoryService,
    private readonly groups: GroupService,
    private readonly ledger: LedgerService,
  ) {}

  /** Every conversation key (phone or g:<group>) → the companies it belongs to. */
  private async phoneMap() {
    const [users, dealers, trades, groups] = await Promise.all([
      this.dir.users.find({}, { phone: 1, companyId: 1 }).setOptions(ANY_COMPANY).lean(),
      this.dir.dealers
        .find({ phone: { $ne: null } }, { phone: 1, companyId: 1 })
        .setOptions(ANY_COMPANY)
        .lean(),
      this.dir.trades.find({}, { phone: 1, companyId: 1 }).setOptions(ANY_COMPANY).lean(),
      this.groups.groups.find({}, { companyId: 1 }).setOptions(ANY_COMPANY).lean(),
    ]);
    const map = new Map<string, Set<string>>();
    const add = (key: string | null | undefined, cid: unknown) => {
      if (!key) return;
      if (!map.has(key)) map.set(key, new Set());
      map.get(key)!.add(idStr(cid));
    };
    for (const x of [...users, ...dealers, ...trades]) add(x.phone, x.companyId);
    for (const g of groups) add(`g:${g._id}`, g.companyId);
    return map;
  }

  /** Per company: last inbound message, inbound messages in the last 7 days, outbound in 30 days. */
  private async activityByCompany() {
    const map = await this.phoneMap();
    const since30 = new Date(Date.now() - 30 * DAY);
    const since7 = new Date(Date.now() - 7 * DAY);
    const rows = await this.messages.aggregate([
      { $match: { phone: { $in: [...map.keys()] } } },
      {
        $group: {
          _id: '$phone',
          lastIn: { $max: { $cond: [{ $eq: ['$direction', 'in'] }, '$createdAt', null] } },
          in7: { $sum: { $cond: [{ $and: [{ $eq: ['$direction', 'in'] }, { $gte: ['$createdAt', since7] }] }, 1, 0] } },
          in30: { $sum: { $cond: [{ $and: [{ $eq: ['$direction', 'in'] }, { $gte: ['$createdAt', since30] }] }, 1, 0] } },
          out30: { $sum: { $cond: [{ $and: [{ $eq: ['$direction', 'out'] }, { $gte: ['$createdAt', since30] }] }, 1, 0] } },
          templates30: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'template'] }, { $gte: ['$createdAt', since30] }] }, 1, 0] } },
        },
      },
    ]);
    const out = new Map<string, { lastIn: Date | null; in7: number; in30: number; out30: number; templates30: number }>();
    for (const r of rows) {
      for (const cid of map.get(r._id) ?? []) {
        const cur = out.get(cid) ?? { lastIn: null, in7: 0, in30: 0, out30: 0, templates30: 0 };
        if (r.lastIn && (!cur.lastIn || r.lastIn > cur.lastIn)) cur.lastIn = r.lastIn;
        cur.in7 += r.in7;
        cur.in30 += r.in30;
        cur.out30 += r.out30;
        cur.templates30 += r.templates30;
        out.set(cid, cur);
      }
    }
    return out;
  }

  private async spendByCompany(from: Date) {
    const rows = await this.entries
      .aggregate([
        { $match: { kind: 'EXPENSE', status: 'ACTIVE', category: { $ne: 'PERSONAL' } } },
        {
          $group: {
            _id: '$companyId',
            all: { $sum: '$amount' },
            period: { $sum: { $cond: [{ $gte: ['$occurredAt', from] }, '$amount', 0] } },
            entries: { $sum: 1 },
          },
        },
      ])
      .option(ANY_COMPANY);
    return new Map(rows.map((r: any) => [idStr(r._id), { all: r.all as number, period: r.period as number, entries: r.entries as number }]));
  }

  async stats() {
    const now = new Date();
    const today = istDayRange(istDateKey(now));
    const week = periodRange('WEEK', now).from!;
    const month = periodRange('MONTH', now).from!;
    const [leads, companies, owners, supervisors, dealers, trades, sites, activity, spend, msgToday, msgIn7, openAlerts] = await Promise.all([
      this.leads.find({}, { activity: { $slice: -20 } }).lean(),
      this.dir.companies.find().lean(),
      this.dir.users.countDocuments({ role: 'OWNER' }).setOptions(ANY_COMPANY),
      this.dir.users.countDocuments({ role: 'SUPERVISOR' }).setOptions(ANY_COMPANY),
      this.dir.dealers.countDocuments().setOptions(ANY_COMPANY),
      this.dir.trades.countDocuments().setOptions(ANY_COMPANY),
      this.dir.sites.countDocuments({ active: true }).setOptions(ANY_COMPANY),
      this.activityByCompany(),
      this.spendByCompany(month),
      this.messages.countDocuments({ createdAt: { $gte: today.start } }),
      this.messages.countDocuments({ direction: 'in', createdAt: { $gte: new Date(Date.now() - 7 * DAY) } }),
      this.alerts.countDocuments({ status: 'OPEN' }).setOptions(ANY_COMPANY),
    ]);

    const byStatus: Record<LeadStatus, number> = { NEW: 0, CONTACTED: 0, DEMO: 0, WON: 0, LOST: 0 };
    for (const l of leads) byStatus[l.status] = (byStatus[l.status] ?? 0) + 1;
    const open = (l: Lead) => l.status !== 'WON' && l.status !== 'LOST';
    const due = leads.filter((l) => open(l) && l.followUpAt && l.followUpAt < today.end);
    const closed = byStatus.WON + byStatus.LOST;

    // 12 weekly buckets, oldest first: leads, sign-ups, inbound messages.
    const weeks = 12;
    const start = new Date(week.getTime() - (weeks - 1) * 7 * DAY);
    const bucket = (d: Date) => Math.floor((d.getTime() - start.getTime()) / (7 * DAY));
    const series = Array.from({ length: weeks }, (_, i) => ({ week: istDateKey(new Date(start.getTime() + i * 7 * DAY)), leads: 0, signups: 0, messages: 0 }));
    for (const l of leads) if (l.createdAt >= start) series[bucket(l.createdAt)]!.leads++;
    for (const c of companies) if (c.createdAt >= start) series[bucket(c.createdAt)]!.signups++;
    const msgWeeks = await this.messages.aggregate([
      { $match: { direction: 'in', createdAt: { $gte: start } } },
      { $group: { _id: { $floor: { $divide: [{ $subtract: ['$createdAt', start] }, 7 * DAY] } }, n: { $sum: 1 } } },
    ]);
    for (const m of msgWeeks) if (series[m._id]) series[m._id]!.messages = m.n;

    const quiet = companies
      .map((c) => ({ id: idStr(c._id), name: c.name, lastActive: activity.get(idStr(c._id))?.lastIn ?? null }))
      .filter((c) => !c.lastActive || now.getTime() - c.lastActive.getTime() > QUIET_DAYS * DAY)
      .sort((a, b) => (a.lastActive?.getTime() ?? 0) - (b.lastActive?.getTime() ?? 0));

    // Recent updates across the business, newest first.
    const feed: { at: Date; kind: string; text: string; link?: string }[] = [];
    for (const l of leads)
      for (const a of l.activity?.length ? l.activity : [{ at: l.createdAt, kind: 'CREATED', text: '', by: '' }])
        feed.push({
          at: a.at,
          kind: `lead:${a.kind}`,
          text: a.kind === 'CREATED' ? `New lead: ${l.name}${l.company ? ` (${l.company})` : ''}` : `${l.name}: ${a.text}`,
          link: `/admin/leads?open=${l._id}`,
        });
    for (const c of companies) feed.push({ at: c.createdAt, kind: 'signup', text: `${c.name} signed up`, link: `/admin/customers/${c._id}` });
    const recentAlerts = await this.alerts.find().setOptions(ANY_COMPANY).sort({ createdAt: -1 }).limit(15).lean();
    const cname = (id: unknown) => companies.find((c) => idStr(c._id) === idStr(id))?.name ?? '';
    for (const a of recentAlerts)
      feed.push({
        at: a.createdAt,
        kind: 'alert',
        text: `${cname(a.companyId)}: ${a.message.replace(/\*/g, '').split('\n')[0]}`,
        link: `/admin/customers/${a.companyId}`,
      });
    feed.sort((a, b) => +new Date(b.at) - +new Date(a.at));

    const spendMonth = [...spend.values()].reduce((a, s) => a + s.period, 0);
    const spendAll = [...spend.values()].reduce((a, s) => a + s.all, 0);
    return {
      generatedAt: now,
      leads: {
        total: leads.length,
        open: leads.filter(open).length,
        thisWeek: leads.filter((l) => l.createdAt >= week).length,
        byStatus,
        dueToday: due.length,
        conversion: closed ? Math.round((byStatus.WON / leads.length) * 100) : null,
        due: due
          .sort((a, b) => +a.followUpAt! - +b.followUpAt!)
          .slice(0, 8)
          .map((l) => ({ id: idStr(l._id), name: l.name, company: l.company, phone: l.phone, status: l.status, followUpAt: l.followUpAt! })),
      },
      customers: {
        companies: companies.length,
        owners,
        supervisors,
        dealers,
        trades,
        sites,
        active7d: companies.filter((c) => (activity.get(idStr(c._id))?.in7 ?? 0) > 0).length,
        newThisMonth: companies.filter((c) => c.createdAt >= month).length,
      },
      usage: { messagesToday: msgToday, inbound7d: msgIn7, spendMonth, spendAll, openAlerts },
      series,
      quiet: quiet.slice(0, 8),
      feed: feed.slice(0, 20),
    };
  }

  async customers() {
    const month = periodRange('MONTH').from!;
    const [companies, users, sites, dealers, trades, activity, spend, alerts, leads] = await Promise.all([
      this.dir.companies.find().sort({ createdAt: -1 }).lean(),
      this.dir.users.find().setOptions(ANY_COMPANY).lean(),
      this.dir.sites.find().setOptions(ANY_COMPANY).lean(),
      this.dir.dealers.find({}, { companyId: 1 }).setOptions(ANY_COMPANY).lean(),
      this.dir.trades.find({}, { companyId: 1 }).setOptions(ANY_COMPANY).lean(),
      this.activityByCompany(),
      this.spendByCompany(month),
      this.alerts.aggregate([{ $match: { status: 'OPEN' } }, { $group: { _id: '$companyId', n: { $sum: 1 } } }]).option(ANY_COMPANY),
      this.leads.find({ companyId: { $ne: null } }, { companyId: 1, name: 1, source: 1 }).lean(),
    ]);
    const count = <T extends { companyId: unknown }>(xs: T[], cid: string) => xs.filter((x) => idStr(x.companyId) === cid).length;
    return companies.map((c) => {
      const cid = idStr(c._id);
      const owner = users.find((u) => idStr(u._id) === idStr(c.ownerId)) ?? users.find((u) => idStr(u.companyId) === cid && u.role === 'OWNER');
      const a = activity.get(cid);
      return {
        id: cid,
        name: c.name,
        owner: owner ? { name: owner.name, phone: owner.phone } : null,
        sites: sites.filter((s) => idStr(s.companyId) === cid && s.active).length,
        supervisors: users.filter((u) => idStr(u.companyId) === cid && u.role === 'SUPERVISOR').length,
        dealers: count(dealers, cid),
        trades: count(trades, cid),
        lastActive: a?.lastIn ?? null,
        messages7d: a?.in7 ?? 0,
        spendMonth: spend.get(cid)?.period ?? 0,
        spendAll: spend.get(cid)?.all ?? 0,
        openAlerts: alerts.find((x: any) => idStr(x._id) === cid)?.n ?? 0,
        fromLead: leads.some((l) => idStr(l.companyId) === cid),
        createdAt: c.createdAt,
      };
    });
  }

  /** Everything about one customer: people, each site's money/material/labour/progress, usage, alerts. */
  async customer(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException();
    const cid = new Types.ObjectId(id);
    const company = await this.dir.companies.findById(cid).lean();
    if (!company) throw new NotFoundException();
    const month = periodRange('MONTH').from!;
    const since14 = new Date(Date.now() - 13 * DAY);
    const todayKey = istDateKey();
    const [users, sites, dealers, trades, groups, spend, wallets, receipts, progress, attendance, alerts, pendingUpi, jobs, lead, activity] = await Promise.all(
      [
        this.dir.users.find({ companyId: cid }).setOptions(ANY_COMPANY).lean(),
        this.dir.sites.find({ companyId: cid }).setOptions(ANY_COMPANY).lean(),
        this.dir.dealers.find({ companyId: cid }).setOptions(ANY_COMPANY).lean(),
        this.dir.trades.find({ companyId: cid }).setOptions(ANY_COMPANY).lean(),
        this.groups.groups.find({ companyId: cid, active: true }).setOptions(ANY_COMPANY).lean(),
        this.entries
          .aggregate([
            { $match: { companyId: cid, kind: 'EXPENSE', status: 'ACTIVE', category: { $ne: 'PERSONAL' } } },
            {
              $group: {
                _id: { siteId: '$siteId', category: '$category' },
                all: { $sum: '$amount' },
                month: { $sum: { $cond: [{ $gte: ['$occurredAt', month] }, '$amount', 0] } },
                last: { $max: '$occurredAt' },
              },
            },
          ])
          .option(ANY_COMPANY),
        this.ledger.wallets(cid),
        this.receipts
          .aggregate([{ $match: { companyId: cid } }, { $group: { _id: { siteId: '$siteId', status: '$status' }, n: { $sum: 1 } } }])
          .option(ANY_COMPANY),
        this.progress.find({ companyId: cid }, { siteId: 1, dateKey: 1, work: 1, photoIds: 1 }).setOptions(ANY_COMPANY).sort({ dateKey: -1 }).lean(),
        this.attendance.find({ companyId: cid }, { siteId: 1, dateKey: 1, headCount: 1 }).setOptions(ANY_COMPANY).sort({ dateKey: -1 }).lean(),
        this.alerts.find({ companyId: cid }).setOptions(ANY_COMPANY).sort({ createdAt: -1 }).limit(20).lean(),
        this.payments.countDocuments({ companyId: cid, status: 'PENDING_TAG' }).setOptions(ANY_COMPANY),
        this.tradeJobs.countDocuments({ companyId: cid, status: 'PENDING_VERIFY' }),
        this.leads.findOne({ companyId: cid }).lean(),
        this.activityByCompany(),
      ],
    );
    const owner = users.find((u) => idStr(u._id) === idStr(company.ownerId)) ?? users.find((u) => u.role === 'OWNER');

    // Inbound messages per day, last 14 days, from this company's people and groups.
    const keys = [
      ...users.map((u) => u.phone),
      ...dealers.map((d) => d.phone).filter(Boolean),
      ...trades.map((t) => t.phone),
      ...groups.map((g) => `g:${g._id}`),
    ] as string[];
    const daily = await this.messages.aggregate([
      { $match: { phone: { $in: keys }, direction: 'in', createdAt: { $gte: istDayRange(istDateKey(since14)).start } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } }, n: { $sum: 1 } } },
    ]);
    const days = Array.from({ length: 14 }, (_, i) => istDateKey(new Date(since14.getTime() + i * DAY))).map((d) => ({
      day: d,
      messages: daily.find((x: any) => x._id === d)?.n ?? 0,
    }));
    const lastByPhone = new Map(
      (
        await this.messages.aggregate([
          { $match: { phone: { $in: keys }, direction: 'in' } },
          { $group: { _id: '$phone', last: { $max: '$createdAt' }, n: { $sum: 1 } } },
        ])
      ).map((r: any) => [r._id, r]),
    );

    const label = (c: string) => CATEGORY_LABEL[c as ExpenseCategory] ?? c ?? 'Other';
    const uname = (uid: unknown) => users.find((u) => idStr(u._id) === idStr(uid))?.name ?? '—';
    const siteRows = sites.map((s) => {
      const sid = idStr(s._id);
      const rows = spend.filter((r: any) => idStr(r._id.siteId) === sid);
      const mats = receipts.filter((r: any) => idStr(r._id.siteId) === sid);
      const prog = progress.filter((p) => idStr(p.siteId) === sid);
      const att = attendance.filter((a) => idStr(a.siteId) === sid);
      const last = rows.reduce<Date | null>((a, r: any) => (!a || r.last > a ? r.last : a), null);
      return {
        id: sid,
        name: s.name,
        active: s.active,
        supervisors: users.filter((u) => u.role === 'SUPERVISOR' && u.siteIds.some((x) => idStr(x) === sid)).map((u) => u.name),
        spendMonth: rows.reduce((a, r: any) => a + r.month, 0),
        spendAll: rows.reduce((a, r: any) => a + r.all, 0),
        topCategories: rows
          .map((r: any) => ({ label: label(r._id.category), amount: r.all }))
          .sort((a, b) => b.amount - a.amount)
          .slice(0, 3),
        cashWithEngineers: wallets.filter((w: any) => idStr(w.siteId) === sid).reduce((a: number, w: any) => a + w.balance, 0),
        deliveries: mats.reduce((a, r: any) => a + r.n, 0),
        disputed: mats.filter((r: any) => r._id.status === 'DISPUTED').reduce((a, r: any) => a + r.n, 0),
        pendingDealer: mats.filter((r: any) => r._id.status === 'PENDING_DEALER').reduce((a, r: any) => a + r.n, 0),
        lastSpend: last,
        lastProgress: prog[0]?.dateKey ?? null,
        progressDays14: prog.filter((p) => p.dateKey >= istDateKey(since14)).length,
        labourToday: att.find((a) => a.dateKey === todayKey)?.headCount ?? null,
        lastHaazri: att[0]?.dateKey ?? null,
      };
    });
    const person = (p: { name: string; phone?: string | null }, role: string, extra: Record<string, unknown> = {}) => {
      const m = p.phone ? lastByPhone.get(p.phone) : null;
      return { name: p.name, phone: p.phone ?? null, role, lastActive: m?.last ?? null, messages: m?.n ?? 0, ...extra };
    };
    const a = activity.get(id);
    return {
      id,
      name: company.name,
      createdAt: company.createdAt,
      settings: company.settings,
      owner: owner ? { name: owner.name, phone: owner.phone } : null,
      lead: lead ? { id: idStr(lead._id), name: lead.name, source: lead.source, createdAt: lead.createdAt } : null,
      kpis: {
        sites: sites.filter((s) => s.active).length,
        spendMonth: siteRows.reduce((x, s) => x + s.spendMonth, 0),
        spendAll: siteRows.reduce((x, s) => x + s.spendAll, 0),
        cashWithEngineers: siteRows.reduce((x, s) => x + s.cashWithEngineers, 0),
        openAlerts: alerts.filter((x) => x.status === 'OPEN').length,
        pendingUpi,
        toVerify: jobs,
      },
      usage: {
        lastActive: a?.lastIn ?? null,
        inbound7d: a?.in7 ?? 0,
        inbound30d: a?.in30 ?? 0,
        outbound30d: a?.out30 ?? 0,
        templates30d: a?.templates30 ?? 0,
        days,
      },
      sites: siteRows,
      people: [
        ...users.map((u) =>
          person(u, u.role === 'OWNER' ? 'Owner' : 'Supervisor', {
            sites: u.siteIds.map((x) => sites.find((s) => idStr(s._id) === idStr(x))?.name).filter(Boolean),
          }),
        ),
        ...dealers.map((d) => person(d, 'Dealer')),
        ...trades.map((t) => person(t, t.trade || 'Subcon')),
      ],
      groups: groups.map((g) => ({ name: g.name, members: g.members.length, site: sites.find((s) => idStr(s._id) === idStr(g.siteId))?.name ?? null })),
      alerts: alerts.map((x) => ({ id: idStr(x._id), kind: x.kind, message: x.message.replace(/\*/g, ''), status: x.status ?? 'OPEN', at: x.createdAt })),
      engineers: wallets.map((w: any) => ({
        engineer: uname(w.holderId),
        site: sites.find((s) => idStr(s._id) === idStr(w.siteId))?.name ?? '—',
        given: w.given,
        spent: w.spent,
        balance: w.balance,
      })),
    };
  }
}
