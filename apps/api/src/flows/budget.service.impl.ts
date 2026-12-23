import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Types } from 'mongoose';
import { Subscription } from 'rxjs';
import type { BudgetView } from '@octo/shared';
import { DEFAULT_LANG, Lang, langOf } from '../common/i18n';
import { ExpenseCategory } from '../common/types';
import { inr, istDateLabel } from '../common/util';
import { Wire } from '../common/wire';
import { DirectoryService } from '../core/directory.service';
import { EventsService } from '../core/events.service';
import { MessagingService } from '../core/messaging.service';
import { Site, SiteBudget } from '../schemas';
import { alertKey, BudgetKey, BudgetLine, budgetLines, crossings, isEmpty, Level, LEVELS, project, withLine } from './budget';
import { AlertRepository, CompanyRepository, LedgerEntryRepository, SiteRepository } from '../repositories';
import { BUDGET } from './text/budget.text';
import { BudgetService } from './budget.service';

type Oid = Types.ObjectId;

const DAY = 86_400_000;

/** Spend speed is the average over this many recent days (fewer for a new site). */
const WINDOW_DAYS = 30;

/**
 * Site budgets: what is set, what is spent against it, and the owner's alerts. Every ledger
 * change (EventsService.spend) re-checks that site: crossing 80% or 100% of a line sends one
 * WhatsApp alert; an undo that drops below a threshold re-arms it.
 */
@Injectable()
export class BudgetServiceImpl implements BudgetService, OnModuleDestroy {
  private readonly log = new Logger(BudgetService.name);
  private readonly sub: Subscription;
  /** Checks in flight, so a test or shutdown can wait for alerts to go out. */
  private readonly pending = new Set<Promise<void>>();

  constructor(
    private readonly sites: SiteRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly alerts: AlertRepository,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
    private readonly companyRepo: CompanyRepository,
    events: EventsService,
  ) {
    this.sub = events.spend.subscribe(({ companyId, siteIds }) => {
      for (const siteId of siteIds) {
        const p = this.check(companyId, siteId)
          .catch((e) => this.log.error(`Budget check failed for site ${siteId}: ${e?.message ?? e}`, e?.stack))
          .finally(() => this.pending.delete(p));
        this.pending.add(p);
      }
    });
  }

  onModuleDestroy() {
    this.sub.unsubscribe();
  }

  /** Waits for budget checks already started (used after recording spend in a flow). */
  async settled() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  /** Spend per category (all time), and the recent speed per category. */
  private async spend(companyId: Oid, siteId: Oid, now: Date) {
    const since = new Date(now.getTime() - WINDOW_DAYS * DAY);
    const [all, recent, first] = await Promise.all([
      this.entries.spendByCategory(companyId, siteId),
      this.entries.spendByCategory(companyId, siteId, since),
      this.entries.first(companyId, { siteIds: [siteId], kind: 'EXPENSE' }),
    ]);
    const byCat = (rows: { _id: ExpenseCategory; amount: number }[]) =>
      Object.fromEntries(rows.map((r) => [r._id, r.amount])) as Partial<Record<ExpenseCategory, number>>;
    const age = first ? Math.ceil((now.getTime() - new Date(first.occurredAt).getTime()) / DAY) : WINDOW_DAYS;
    return { spent: byCat(all), recent: byCat(recent), recentDays: Math.min(WINDOW_DAYS, Math.max(1, age)) };
  }

  private recentFor(key: BudgetKey, recent: Partial<Record<ExpenseCategory, number>>) {
    if (key !== 'TOTAL') return recent[key] ?? 0;
    return Object.entries(recent).reduce((a, [c, v]) => (c === 'PERSONAL' ? a : a + (v ?? 0)), 0);
  }

  /** Budget vs spend for a site, with when each line runs out at the current speed. Null if no budget. */
  async view(site: Pick<Site, '_id' | 'companyId' | 'budget'>, now = new Date()): Promise<Wire<BudgetView> | null> {
    if (isEmpty(site.budget)) return null;
    const s = await this.spend(site.companyId, site._id, now);
    const lines = budgetLines(site.budget, s.spent);
    return {
      lines: lines.map((l) => ({ ...l, projection: project(l.left, this.recentFor(l.key, s.recent), s.recentDays, now) })),
      recentDays: s.recentDays,
      updatedAt: site.budget?.updatedAt ?? null,
    };
  }

  /**
   * Sets (or, with 0/null, removes) one budget line. Thresholds already crossed are not alerted
   * again: the owner sees them in the reply.
   */
  async setLine(site: Site, key: BudgetKey, amount: number | null) {
    return this.save(site, withLine(site.budget, key, amount));
  }

  /** Replaces the whole budget (the portal form). */
  async setAll(site: Site, total: number | null, categories: { category: ExpenseCategory; amount: number }[]) {
    let b: SiteBudget = { total: null, categories: [], alerted: [], updatedAt: new Date() };
    b = withLine(b, 'TOTAL', total);
    for (const c of categories) b = withLine(b, c.category, c.amount);
    // Keep what was already told for lines whose amount did not change.
    const same = (k: BudgetKey) =>
      k === 'TOTAL'
        ? site.budget?.total === b.total
        : site.budget?.categories.find((c) => c.category === k)?.amount === b.categories.find((c) => c.category === k)?.amount;
    b.alerted = (site.budget?.alerted ?? []).filter((a) => same(a.split(':')[0] as BudgetKey));
    return this.save(site, b);
  }

  private async save(site: Site, b: SiteBudget) {
    const s = await this.spend(site.companyId, site._id, new Date());
    b.alerted = [...new Set([...b.alerted, ...crossings(budgetLines(b, s.spent), []).crossed])];
    const budget = isEmpty(b) ? null : b;
    await this.sites.setBudget(site.companyId, site._id, budget);
    return this.view({ ...site, budget });
  }

  /** After money moved on a site: alert newly crossed thresholds, forget ones no longer crossed. */
  async check(companyId: Oid, siteId: Oid) {
    const site = await this.sites.inCompany(companyId, siteId);
    if (!site || isEmpty(site.budget)) return;
    const now = new Date();
    const s = await this.spend(companyId, siteId, now);
    const lines = budgetLines(site.budget, s.spent);
    const { fresh, crossed } = crossings(lines, site.budget!.alerted ?? []);
    const stale = (site.budget!.alerted ?? []).filter((a) => !crossed.includes(a));
    if (stale.length) await this.sites.forgetAlerts(companyId, siteId, stale);
    for (const { line, level } of fresh) {
      const key = alertKey(line.key, level);
      // Claim the alert atomically, so two expenses at once send it once.
      const keys = LEVELS.filter((lv) => lv <= level).map((lv) => alertKey(line.key, lv));
      if (!(await this.sites.claimAlert(companyId, siteId, key, keys))) continue;
      await this.alert(site, line, level, project(line.left, this.recentFor(line.key, s.recent), s.recentDays, now));
    }
  }

  private async alert(site: Site, line: BudgetLine, level: Level, p: ReturnType<typeof project>) {
    // The stored alert keeps the Hinglish text; the owner gets theirs.
    const stored = alertText(site.name, line, level, p);
    await this.alerts.create({ companyId: site.companyId, kind: 'BUDGET', message: stored, refs: { siteId: site._id, line: line.key, level }, status: 'INFO' });
    const owner = await this.dir.owner(site.companyId);
    if (!owner) return;
    const lang = langOf(owner, await this.companyRepo.byId(site.companyId));
    const text = alertText(site.name, line, level, p, lang);
    // The approved template's button stays Hinglish.
    const button = { id: `budget_view:${site._id}`, title: BUDGET('hinglish').viewBtn };
    await this.messaging.sendProactive(
      owner.phone,
      { kind: 'buttons', text, buttons: [{ ...button, title: BUDGET(lang).viewBtn }] },
      {
        kind: 'template',
        name: 'octo_budget_alert',
        language: 'hi',
        params: [site.name, text.replace(/^\S+ \*[^*]+\*\s*/, '')],
        preview: text,
        buttons: [button],
      },
      { alert: 'BUDGET', siteId: String(site._id) },
    );
  }
}

const what = (l: BudgetLine) => (l.key === 'TOTAL' ? 'total budget' : `${l.label} budget`);

/** The WhatsApp alert for a line passing 80% or 100%. */
export function alertText(site: string, l: BudgetLine, level: Level, p: ReturnType<typeof project>, lang: Lang = DEFAULT_LANG): string {
  const t = BUDGET(lang);
  if (level >= 100) return t.alertOver(site, what(l), inr(l.budget), inr(l.spent), inr(-l.left));
  const speed = p.daysLeft ? t.alertSpeed(inr(p.perDay), p.daysLeft, p.runsOutOn ? istDateLabel(p.runsOutOn) : '') : '';
  return t.alertPct(l.pct, site, what(l), inr(l.spent), inr(l.budget), inr(l.left), speed);
}
