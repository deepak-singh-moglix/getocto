import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { CustomerLanguages, CustomerRow, DeliveryStats, FailedSend } from '@octo/shared';
import { OnboardingService, SETUP_STEPS } from '../flows/onboarding.service';
import { setupProgress } from '../flows/onboarding.service.impl';
import { Wire } from '../common/wire';
import { isLang, langOf } from '../common/i18n';
import { CATEGORY_LABEL, ExpenseCategory } from '../common/types';
import { istDateKey, istDayRange } from '../common/util';
import { LedgerService } from '../core/ledger.service';
import { periodRange } from '../flows/query.flow';
import { Company, Lead, Site, User } from '../schemas';
import type { LeadStatus } from '@octo/shared';
import {
  isRecordId,
  AlertRepository,
  AttendanceRepository,
  DailyProgressRepository,
  LeadRepository,
  LedgerEntryRepository,
  MaterialReceiptRepository,
  MessageLogRepository,
  TradeJobRepository,
  UpiPaymentRepository,
  CompanyRepository,
  DealerRepository,
  SiteRepository,
  TradeRepository,
  UserRepository,
  GroupRepository,
} from '../repositories';
import { PlatformService } from './platform.service';

const DAY = 86_400_000;
const QUIET_DAYS = 3;
const FAILED_LIMIT = 200;
const idStr = (v: unknown) => String(v);

/**
 * The OCTO team's view across every customer: sales pipeline, who signed up, who is active,
 * and what each company and site is doing. Read-only, except the bot's reply language.
 */
@Injectable()
export class PlatformServiceImpl implements PlatformService {
  constructor(
    private readonly groupRepo: GroupRepository,
    private readonly userRepo: UserRepository,
    private readonly tradeRepo: TradeRepository,
    private readonly siteRepo: SiteRepository,
    private readonly dealerRepo: DealerRepository,
    private readonly companyRepo: CompanyRepository,
    private readonly leads: LeadRepository,
    private readonly messages: MessageLogRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly alerts: AlertRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly progress: DailyProgressRepository,
    private readonly attendance: AttendanceRepository,
    private readonly payments: UpiPaymentRepository,
    private readonly tradeJobs: TradeJobRepository,
    private readonly ledger: LedgerService,
    private readonly onboarding: OnboardingService,
  ) {}

  /** Every conversation key (phone or g:<group>) → the companies it belongs to. */
  private async phoneMap() {
    const [users, dealers, trades, groups] = await Promise.all([
      this.userRepo.allPhones(),
      this.dealerRepo.allWithPhone(),
      this.tradeRepo.allPhones(),
      this.groupRepo.allCompanyIds(),
    ]);
    const map = new Map<string, Set<string>>();
    const add = (key: string | null | undefined, cid: unknown) => {
      if (!key) return;
      if (!map.has(key)) map.set(key, new Set());
      map.get(key)!.add(idStr(cid));
    };
    for (const x of [...users, ...dealers, ...trades]) add(x.phone, x.companyId);
    for (const g of groups) add(`g:${g.id}`, g.companyId);
    return map;
  }

  /** Per company: last inbound message, inbound messages in the last 7 days, outbound in 30 days. */
  private async activityByCompany() {
    const map = await this.phoneMap();
    const since30 = new Date(Date.now() - 30 * DAY);
    const since7 = new Date(Date.now() - 7 * DAY);
    const rows = await this.messages.activity([...map.keys()], since7, since30);
    const out = new Map<string, { lastIn: Date | null; in7: number; in30: number; out30: number; templates30: number }>();
    for (const r of rows) {
      for (const cid of map.get(r.conv) ?? []) {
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
    const rows = await this.entries.spendByCompany(from);
    return new Map(rows.map((r) => [r.companyId, { all: r.all, period: r.period, entries: r.entries }]));
  }

  async stats() {
    const now = new Date();
    const today = istDayRange(istDateKey(now));
    const week = periodRange('WEEK', now).from!;
    const month = periodRange('MONTH', now).from!;
    const [leads, companies, owners, supervisors, dealers, trades, sites, activity, spend, msgToday, msgIn7, openAlerts] = await Promise.all([
      this.leads.allWithRecentActivity(),
      this.companyRepo.all(),
      this.userRepo.countByRole('OWNER'),
      this.userRepo.countByRole('SUPERVISOR'),
      this.dealerRepo.countAll(),
      this.tradeRepo.countAll(),
      this.siteRepo.countActiveAll(),
      this.activityByCompany(),
      this.spendByCompany(month),
      this.messages.countSince(today.start),
      this.messages.countSince(new Date(Date.now() - 7 * DAY), true),
      this.alerts.countOpenAll(),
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
    const msgWeeks = await this.messages.inboundPerWeek(start);
    for (const m of msgWeeks) if (series[m.week]) series[m.week]!.messages = m.n;

    const quiet = companies
      .map((c) => ({ id: idStr(c.id), name: c.name, lastActive: activity.get(idStr(c.id))?.lastIn ?? null }))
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
          link: `/admin/leads?open=${l.id}`,
        });
    for (const c of companies) feed.push({ at: c.createdAt, kind: 'signup', text: `${c.name} signed up`, link: `/admin/customers/${c.id}` });
    const recentAlerts = await this.alerts.latestAll(15);
    const cname = (id: unknown) => companies.find((c) => idStr(c.id) === idStr(id))?.name ?? '';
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
          .map((l) => ({ id: idStr(l.id), name: l.name, company: l.company, phone: l.phone, status: l.status, followUpAt: l.followUpAt! })),
      },
      customers: {
        companies: companies.length,
        owners,
        supervisors,
        dealers,
        trades,
        sites,
        active7d: companies.filter((c) => (activity.get(idStr(c.id))?.in7 ?? 0) > 0).length,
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
    const [companies, users, sites, dealers, trades, activity, spend, alerts, leads, delivered] = await Promise.all([
      this.companyRepo.all(),
      this.userRepo.all(),
      this.siteRepo.all(),
      this.dealerRepo.allCompanyIds(),
      this.tradeRepo.allCompanyIds(),
      this.activityByCompany(),
      this.spendByCompany(month),
      this.alerts.openCountByCompany(),
      this.leads.converted(),
      this.receipts.companyIdsAnyCompany(),
    ]);
    const count = <T extends { companyId: unknown }>(xs: T[], cid: string) => xs.filter((x) => idStr(x.companyId) === cid).length;
    return companies.map((c) => {
      const cid = idStr(c.id);
      const owner = users.find((u) => idStr(u.id) === idStr(c.ownerId)) ?? users.find((u) => idStr(u.companyId) === cid && u.role === 'OWNER');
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
        openAlerts: alerts.find((x) => x.companyId === cid)?.n ?? 0,
        fromLead: leads.some((l) => idStr(l.companyId) === cid),
        setup: this.setupOf(c, cid, { sites, users, spend, delivered }),
        createdAt: c.createdAt,
      };
    });
  }

  private setupOf(
    c: Company,
    cid: string,
    d: { sites: Site[]; users: User[]; spend: Map<string, { entries: number }>; delivered: string[] },
  ): CustomerRow['setup'] {
    const p = setupProgress({
      sites: d.sites.filter((s) => idStr(s.companyId) === cid && s.active).length,
      supervisors: d.users.filter((u) => idStr(u.companyId) === cid && u.role === 'SUPERVISOR' && u.active).length,
      ownerOnSite: !!c.ownerOnSite,
      expenses: d.spend.get(cid)?.entries ?? 0,
      deliveries: d.delivered.includes(cid) ? 1 : 0,
    });
    return { done: p.done.length, total: SETUP_STEPS.length, next: p.next };
  }

  /** Everything about one customer: people, each site's money/material/labour/progress, usage, alerts. */
  async customer(id: string) {
    if (!isRecordId(id)) throw new NotFoundException();
    const cid = id;
    const company = await this.companyRepo.byId(cid);
    if (!company) throw new NotFoundException();
    const month = periodRange('MONTH').from!;
    const since14 = new Date(Date.now() - 13 * DAY);
    const todayKey = istDateKey();
    const [users, sites, dealers, trades, groups, spend, wallets, receipts, progress, attendance, alerts, pendingUpi, jobs, lead, activity, setup] =
      await Promise.all([
        this.userRepo.ofCompany(cid),
        this.siteRepo.ofCompany(cid),
        this.dealerRepo.ofCompany(cid),
        this.tradeRepo.ofCompany(cid),
        this.groupRepo.activeOf(cid),
        this.entries.spendBySiteCategory(cid, month, month),
        this.ledger.wallets(cid),
        this.receipts.statusCountsBySite(cid),
        this.progress.search(cid),
        this.attendance.search(cid),
        this.alerts.latest(cid, 20),
        this.payments.pendingCount(cid),
        this.tradeJobs.toVerifyCount(cid),
        this.leads.ofCompany(cid),
        this.activityByCompany(),
        this.onboarding.detail(cid),
      ]);
    const owner = users.find((u) => idStr(u.id) === idStr(company.ownerId)) ?? users.find((u) => u.role === 'OWNER');

    // Inbound messages per day, last 14 days, from this company's people and groups.
    const keys = [
      ...users.map((u) => u.phone),
      ...dealers.map((d) => d.phone).filter(Boolean),
      ...trades.map((t) => t.phone),
      ...groups.map((g) => `g:${g.id}`),
    ] as string[];
    const daily = await this.messages.inboundPerDay(keys, istDayRange(istDateKey(since14)).start);
    const days = Array.from({ length: 14 }, (_, i) => istDateKey(new Date(since14.getTime() + i * DAY))).map((d) => ({
      day: d,
      messages: daily.find((x) => x.day === d)?.n ?? 0,
    }));
    const lastByPhone = new Map((await this.messages.lastInbound(keys)).map((r) => [r.conv, r]));

    const label = (c: string) => CATEGORY_LABEL[c as ExpenseCategory] ?? c ?? 'Other';
    const uname = (uid: unknown) => users.find((u) => idStr(u.id) === idStr(uid))?.name ?? '—';
    const siteRows = sites.map((s) => {
      const sid = idStr(s.id);
      const rows = spend.filter((r: any) => idStr(r.siteId) === sid);
      const mats = receipts.filter((r: any) => idStr(r.siteId) === sid);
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
          .map((r: any) => ({ label: label(r.category), amount: r.all }))
          .sort((a, b) => b.amount - a.amount)
          .slice(0, 3),
        cashWithEngineers: wallets.filter((w: any) => idStr(w.siteId) === sid).reduce((a: number, w: any) => a + w.balance, 0),
        deliveries: mats.reduce((a, r: any) => a + r.n, 0),
        disputed: mats.filter((r: any) => r.status === 'DISPUTED').reduce((a, r: any) => a + r.n, 0),
        pendingDealer: mats.filter((r: any) => r.status === 'PENDING_DEALER').reduce((a, r: any) => a + r.n, 0),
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
      lead: lead ? { id: idStr(lead.id), name: lead.name, source: lead.source, createdAt: lead.createdAt } : null,
      kpis: {
        sites: sites.filter((s) => s.active).length,
        spendMonth: siteRows.reduce((x, s) => x + s.spendMonth, 0),
        spendAll: siteRows.reduce((x, s) => x + s.spendAll, 0),
        cashWithEngineers: siteRows.reduce((x, s) => x + s.cashWithEngineers, 0),
        openAlerts: alerts.filter((x) => x.status === 'OPEN').length,
        pendingUpi,
        toVerify: jobs,
      },
      usage: usageOf(a, days),
      sites: siteRows,
      people: [
        ...users.map((u) =>
          person(u, u.role === 'OWNER' ? 'Owner' : 'Supervisor', {
            sites: u.siteIds.map((x) => sites.find((s) => idStr(s.id) === idStr(x))?.name).filter(Boolean),
          }),
        ),
        ...dealers.map((d) => person(d, 'Dealer')),
        ...trades.map((t) => person(t, t.trade || 'Subcon')),
      ],
      groups: groups.map((g) => ({ name: g.name, members: g.members.length, site: sites.find((s) => idStr(s.id) === idStr(g.siteId))?.name ?? null })),
      alerts: alerts.map((x) => ({ id: idStr(x.id), kind: x.kind, message: x.message.replace(/\*/g, ''), status: x.status ?? 'OPEN', at: x.createdAt })),
      engineers: wallets.map((w: any) => ({
        engineer: uname(w.holderId),
        site: sites.find((s) => idStr(s.id) === idStr(w.siteId))?.name ?? '—',
        given: w.given,
        spent: w.spent,
        balance: w.balance,
      })),
      setup: setup!,
    };
  }

  async languages(id: string): Promise<CustomerLanguages> {
    const company = isRecordId(id) ? await this.companyRepo.byId(id) : null;
    if (!company) throw new NotFoundException();
    const users = await this.userRepo.ofCompany(company.id);
    return {
      team: langOf(null, company),
      people: users.filter((u) => u.active).map((u) => ({ id: idStr(u.id), name: u.name, phone: u.phone, role: u.role, language: u.language ?? null })),
    };
  }

  async setLanguage(id: string, body: { team?: unknown; userId?: unknown; language?: unknown }): Promise<CustomerLanguages> {
    const { team, userId, language } = body ?? {};
    if (!isRecordId(id)) throw new NotFoundException();
    if (team !== undefined) {
      if (!isLang(team)) throw new BadRequestException('team must be en or hinglish');
      await this.companyRepo.setLanguage(id, team);
    }
    if (userId !== undefined) {
      if (typeof userId !== 'string' || !isRecordId(userId)) throw new BadRequestException('bad userId');
      if (language !== null && !isLang(language)) throw new BadRequestException('language must be en, hinglish or null');
      await this.userRepo.setLanguage(id, userId, language);
    }
    return this.languages(id);
  }

  async deliveryStats(days: number): Promise<DeliveryStats> {
    const d = clampDays(days);
    return deliveryTally(d, await this.messages.deliveryCountsAnyCompany(new Date(Date.now() - d * DAY)));
  }

  async failedSends(days: number): Promise<Wire<FailedSend[]>> {
    const since = new Date(Date.now() - clampDays(days) * DAY);
    const [rows, map] = await Promise.all([this.messages.failedSinceAnyCompany(since, FAILED_LIMIT), this.phoneMap()]);
    const ids = [...new Set(rows.flatMap((m) => [...(map.get(m.phone) ?? [])]))];
    const names = new Map((await this.companyRepo.names(ids)).map((c) => [idStr(c.id), c.name]));
    return rows.map((m) => ({
      id: idStr(m.id),
      phone: m.phone,
      companies: [...(map.get(m.phone) ?? [])].map((cid) => names.get(cid) ?? cid),
      channel: m.channel,
      type: m.type,
      template: m.type === 'template' ? (m.payload?.name ?? null) : null,
      text: m.text ?? null,
      error: m.error ?? m.meta?.error ?? null,
      createdAt: m.createdAt,
    }));
  }
}

type Activity = { lastIn?: Date | null; in7?: number; in30?: number; out30?: number; templates30?: number } | undefined;

/** A customer's messaging: last active, inbound and outbound counts, and messages per day. */
function usageOf(a: Activity, days: { day: string; messages: number }[]) {
  return {
    lastActive: a?.lastIn ?? null,
    inbound7d: a?.in7 ?? 0,
    inbound30d: a?.in30 ?? 0,
    outbound30d: a?.out30 ?? 0,
    templates30d: a?.templates30 ?? 0,
    days,
  };
}

/** A report period in days: 1 to 90. */
const clampDays = (days: number) => Math.min(Math.max(Math.floor(days) || 7, 1), 90);

/** Counts by latest status, turned into how many got at least that far. */
export function deliveryTally(days: number, rows: { status: string; n: number }[]): DeliveryStats {
  const by = (s: string) => rows.find((r) => r.status === s)?.n ?? 0;
  const read = by('read');
  const delivered = by('delivered') + read;
  return { days, total: rows.reduce((t, r) => t + r.n, 0), sent: by('sent') + delivered, delivered, read, failed: by('failed'), queued: by('queued') };
}
