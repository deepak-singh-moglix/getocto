import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ExpenseItem } from '../common/types';
import { istDateKey, istDayRange, round2 } from '../common/util';
import { LedgerEntry } from '../schemas';
import { EventsService } from './events.service';
import { LedgerEntryRepository } from '../repositories';
import { ExpenseGroup, LedgerService } from './ledger.service';

type Oid = string;

/**
 * The money ledger. Every user action creates a *group* of entries (one voice note with
 * labour + diesel = one group of two). Undo/correct/move work on whole groups and never
 * mutate an amount: they mark the old group REVERSED and write a new one.
 */
@Injectable()
export class LedgerServiceImpl implements LedgerService {
  private readonly log = new Logger(LedgerService.name);

  constructor(
    private readonly entries: LedgerEntryRepository,
    private readonly events: EventsService,
  ) {}

  /** Tells listeners (site budgets) that money on these sites changed. */
  private changed(companyId: Oid, siteIds: Oid[]) {
    const unique = [...new Map(siteIds.map((s) => [String(s), s])).values()];
    if (unique.length) this.events.spend.next({ companyId, siteIds: unique });
  }

  async creditImprest(p: { companyId: Oid; siteId: Oid; holderId: Oid; amount: number; createdBy: Oid; sourceMessageId?: Oid | null }) {
    const groupId = randomUUID();
    await this.entries.create({
      companyId: p.companyId,
      siteId: p.siteId,
      groupId,
      kind: 'IMPREST',
      mode: 'CASH',
      holderId: p.holderId,
      amount: round2(p.amount),
      createdBy: p.createdBy,
      sourceMessageId: p.sourceMessageId ?? null,
    });
    this.log.log(`imprest: CREDITED - amount: ${round2(p.amount)} - site: ${p.siteId} - holder: ${p.holderId} - group: ${groupId}`);
    return groupId;
  }

  async recordExpenses(p: {
    companyId: Oid;
    siteId: Oid;
    items: ExpenseItem[];
    mode: 'CASH' | 'UPI';
    /** Whose cash wallet is debited (CASH mode). Null = owner's own pocket. */
    holderId?: Oid | null;
    createdBy: Oid;
    paidTo?: string | null;
    sourceMessageId?: Oid | null;
    mediaIds?: Oid[];
    upiPaymentId?: Oid | null;
    flags?: string[];
    replacesGroupId?: string | null;
    occurredAt?: Date;
  }) {
    const groupId = randomUUID();
    await this.entries.insertMany(
      p.items.map((it) => ({
        companyId: p.companyId,
        siteId: p.siteId,
        groupId,
        kind: 'EXPENSE',
        mode: p.mode,
        holderId: p.mode === 'CASH' ? (p.holderId ?? null) : null,
        category: it.category,
        item: it.item,
        qty: it.qty ?? null,
        unit: it.unit ?? null,
        amount: round2(it.amount),
        paidTo: it.paidTo ?? p.paidTo ?? null,
        createdBy: p.createdBy,
        sourceMessageId: p.sourceMessageId ?? null,
        mediaIds: p.mediaIds ?? [],
        upiPaymentId: p.upiPaymentId ?? null,
        flags: p.flags ?? [],
        replacesGroupId: p.replacesGroupId ?? null,
        occurredAt: p.occurredAt ?? new Date(),
      })),
    );
    this.changed(p.companyId, [p.siteId]);
    const total = round2(p.items.reduce((a, it) => a + it.amount, 0));
    const heads = [...new Set(p.items.map((it) => it.category))].join(',');
    this.log.log(
      `expense: SAVED - amount: ${total} - items: ${p.items.length} (${heads}) - mode: ${p.mode} - site: ${p.siteId} - group: ${groupId}${p.flags?.length ? ` - flags: ${p.flags.join(',')}` : ''}${p.replacesGroupId ? ` - replaces: ${p.replacesGroupId}` : ''}`,
    );
    return groupId;
  }

  group(companyId: Oid, groupId: string) {
    return this.entries.group(companyId, groupId);
  }

  async recentGroups(companyId: Oid, createdBy: Oid, siteId: Oid, since: Date): Promise<ExpenseGroup[]> {
    const rows = await this.entries.search(companyId, { kind: 'EXPENSE', siteIds: [siteId], createdBy, from: since }, { sort: 'created', limit: 100 });
    return groupTotals(rows);
  }

  async cashTwin(companyId: Oid, siteId: Oid, amount: number, day: Date): Promise<ExpenseGroup | null> {
    const { start, end } = istDayRange(istDateKey(day));
    const rows = await this.entries.search(companyId, { kind: 'EXPENSE', mode: 'CASH', siteIds: [siteId], from: start, to: end });
    const hit = new Set(rows.filter((r) => Math.abs(r.amount - amount) < 1).map((r) => r.groupId));
    return groupTotals(rows).find((g) => hit.has(g.groupId) || Math.abs(g.total - amount) < 1) ?? null;
  }

  /** Whether a group still has active lines (a payment not undone). */
  isGroupActive(companyId: Oid, groupId: string) {
    return this.entries.isGroupActive(companyId, groupId);
  }

  /** Marks a whole group (the fraud shield: DUPLICATE_IMAGE, RATE_SPIKE). */
  async flagGroup(companyId: Oid, groupId: string, flag: string) {
    await this.entries.flagGroup(companyId, groupId, flag);
  }

  async unflagGroup(companyId: Oid, groupId: string, flags: string[]) {
    await this.entries.unflagGroup(companyId, groupId, flags);
  }

  async reverseGroup(companyId: Oid, groupId: string, reason: string) {
    const sites = await this.entries.expenseSitesOfGroup(companyId, groupId);
    const n = await this.entries.reverseGroup(companyId, groupId, reason);
    if (n) this.changed(companyId, sites);
    this.log.log(`ledger: REVERSED - group: ${groupId} - lines: ${n} - reason: ${reason}`);
    return n;
  }

  /** Re-issues a group with changes (amount fix or site move). Returns the new group id. */
  async reissue(companyId: Oid, groupId: string, reason: string, change: (e: LedgerEntry) => Partial<LedgerEntry>) {
    const old = await this.entries.activeInGroup(companyId, groupId);
    if (!old.length) return null;
    await this.reverseGroup(companyId, groupId, reason);
    const newGroup = randomUUID();
    this.log.log(`ledger: REISSUED - group: ${groupId} → ${newGroup} - lines: ${old.length} - reason: ${reason}`);
    await this.entries.insertMany(
      old.map((e) => {
        const { id, createdAt, updatedAt, status, reversedAt, reversedReason, ...rest } = e as LedgerEntry & { updatedAt?: Date };
        return { ...rest, ...change(e), groupId: newGroup, replacesGroupId: groupId };
      }),
    );
    this.changed(
      companyId,
      old.flatMap((e) => [e.siteId, change(e).siteId ?? e.siteId]),
    );
    return newGroup;
  }

  /** Cash left with an engineer for a site = imprest given − cash spent. */
  async walletBalance(companyId: Oid, holderId: Oid, siteId: Oid) {
    const { given, spent } = await this.entries.walletTotals(companyId, holderId, siteId);
    return { given, spent, balance: round2(given - spent) };
  }

  /** All wallets (engineer × site) for a company, or for one engineer. */
  wallets(companyId: Oid, holderId?: Oid) {
    return this.entries.wallets(companyId, holderId);
  }

  /** Average unit rate for an item over past entries (for the rate-spike check). */
  async pastUnitRate(companyId: Oid, category: string, itemRegex: RegExp, excludeGroup: string) {
    const rows = await this.entries.recentRated(companyId, category, itemRegex, excludeGroup);
    if (rows.length < 2) return null;
    const rates = rows.map((r) => r.amount / (r.qty as number));
    return { avg: rates.reduce((a, b) => a + b, 0) / rates.length, n: rates.length };
  }
}

/** Lines summed per group, newest group first (rows come newest first). */
export function groupTotals(rows: Pick<LedgerEntry, 'groupId' | 'amount' | 'item' | 'createdAt'>[]): ExpenseGroup[] {
  const groups = new Map<string, ExpenseGroup>();
  for (const r of rows) {
    const g = groups.get(r.groupId) ?? { groupId: r.groupId, total: 0, items: [], at: r.createdAt };
    g.total = round2(g.total + r.amount);
    if (r.item) g.items.push(r.item);
    if (r.createdAt > g.at) g.at = r.createdAt;
    groups.set(r.groupId, g);
  }
  return [...groups.values()];
}
