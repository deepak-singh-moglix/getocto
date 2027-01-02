import { Injectable } from '@nestjs/common';
import { MaterialItem } from '../common/types';
import { istDateKey } from '../common/util';
import { MaterialReceipt, StockEntry, StockRegister, Transfer } from '../schemas';
import { MaterialReceiptRepository, StockEntryRepository, StockRegisterRepository, TransferRepository } from '../repositories';
import { materialKey, normQty, round3 } from './stock';
import { RegisterPlan, StockHistory, StockLevel, StockService, UseResult } from './stock.service';
import { newId } from '../repositories';

/** One change to a site's stock, in the material's own unit. OPENING sets the count; the rest add (+) or take (−). */
export interface Move {
  key: string;
  material: string;
  unit: string;
  dateKey: string;
  qty: number;
  kind: 'OPENING' | 'IN' | 'OUT' | 'USED';
}

/** Stock per material from its moves: the latest opening, plus everything on or after its day. */
export function tally(moves: Move[]): Map<string, { key: string; material: string; unit: string; qty: number }> {
  const out = new Map<string, { key: string; material: string; unit: string; qty: number }>();
  const groups = new Map<string, Move[]>();
  for (const m of moves) groups.set(`${m.key}|${m.unit}`, [...(groups.get(`${m.key}|${m.unit}`) ?? []), m]);
  for (const [k, list] of groups) {
    const opening = list
      .filter((m) => m.kind === 'OPENING')
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .pop();
    const from = opening?.dateKey ?? '';
    const flow = list.filter((m) => m.kind !== 'OPENING' && m.dateKey >= from).reduce((s, m) => s + (m.kind === 'IN' ? m.qty : -m.qty), 0);
    out.set(k, { key: list[0].key, material: list[0].material, unit: list[0].unit, qty: round3((opening?.qty ?? 0) + flow) });
  }
  return out;
}

/** A stock entry as a move (an adjustment is signed: + adds, − takes). */
export function entryMove(e: Pick<StockEntry, 'key' | 'material' | 'unit' | 'dateKey' | 'qty' | 'kind'>): Move {
  if (e.kind === 'ADJUST') return { ...e, kind: e.qty >= 0 ? 'IN' : 'OUT', qty: Math.abs(e.qty) };
  return { ...e, kind: e.kind === 'OPENING' ? 'OPENING' : 'USED' };
}

/** Delivered or moved material as moves, in each material's stock unit. */
function itemMoves(items: MaterialItem[], at: Date, kind: 'IN' | 'OUT'): Move[] {
  return items.flatMap((i) => {
    if (!i.qty) return [];
    const m = materialKey(i.material);
    const q = normQty(m.key, i.qty, i.unit);
    return [{ key: m.key, material: m.label, unit: q.unit, dateKey: istDateKey(at), qty: q.qty, kind }];
  });
}

/** Noon IST of a day: a delivery dated from a register page sorts into the right day everywhere. */
const noonOf = (dateKey: string) => new Date(`${dateKey}T12:00:00+05:30`);

@Injectable()
export class StockServiceImpl implements StockService {
  constructor(
    private readonly entries: StockEntryRepository,
    private readonly registers: StockRegisterRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly transfers: TransferRepository,
  ) {}

  async levels(companyId: string, siteId: string): Promise<StockLevel[]> {
    const { moves, entries } = await this.load(companyId, siteId);
    const since = istDateKey(new Date(Date.now() - 14 * 86_400_000));
    return [...tally(moves).values()]
      .filter((l) => l.qty !== 0)
      .map((l) => {
        const used = entries.filter((e) => e.kind === 'USED' && e.key === l.key && e.unit === l.unit && e.dateKey >= since);
        const days = new Set(used.map((e) => e.dateKey)).size;
        const perDay = days ? round3(used.reduce((s, e) => s + e.qty, 0) / days) : null;
        return { ...l, perDay, daysLeft: perDay && l.qty > 0 ? Math.floor(l.qty / perDay) : null };
      })
      .sort((a, b) => b.qty - a.qty);
  }

  async history(companyId: string, siteId: string, key: string): Promise<StockHistory | null> {
    const { moves } = await this.load(companyId, siteId);
    return moveHistory(moves, key);
  }

  async plan(reg: StockRegister): Promise<RegisterPlan> {
    const { moves, entries, receipts } = await this.load(reg.companyId, reg.siteId);
    const { key, unit, material } = reg;
    const mine = entries.filter((e) => e.key === key && e.unit === unit);
    const base = (list: Move[]) => tally(list).get(`${key}|${unit}`)?.qty ?? 0;

    const openRow = reg.rows.find((r) => r.opening != null && r.dateKey);
    const opening = openRow
      ? {
          dateKey: openRow.dateKey!,
          qty: openRow.opening!,
          already: mine.some((e) => e.kind === 'OPENING' && e.dateKey === openRow.dateKey && e.qty === openRow.opening),
        }
      : null;

    const usedByDay = new Map<string, { qty: number; notes: string[] }>();
    for (const r of reg.rows) {
      if (!r.used || !r.dateKey) continue;
      const d = usedByDay.get(r.dateKey) ?? { qty: 0, notes: [] };
      usedByDay.set(r.dateKey, { qty: round3(d.qty + r.used), notes: r.note ? [...d.notes, r.note] : d.notes });
    }
    const used = [...usedByDay].map(([dateKey, d]) => {
      const that = mine.filter((e) => e.kind === 'USED' && e.dateKey === dateKey);
      const had = round3(that.reduce((s, e) => s + e.qty, 0));
      return { dateKey, qty: d.qty, note: d.notes.join(' · ') || null, same: that.length > 0 && had === d.qty, replaces: had === d.qty ? 0 : that.length };
    });

    const delivered = (dateKey: string) => itemsOf(receipts.filter((r) => istDateKey(r.createdAt) === dateKey)).filter((m) => m.key === key);
    const received = reg.rows
      .filter((r) => r.received && r.dateKey)
      .map((r) => ({
        dateKey: r.dateKey!,
        qty: r.received!,
        dealerName: r.dealerName ?? null,
        duplicate: delivered(r.dateKey!).some((m) => m.qty === r.received),
      }));

    // After: today's moves without the days the page replaces, plus the page's own.
    const replacedDays = new Set(used.filter((u) => !u.same).map((u) => u.dateKey));
    const kept = moves.filter((m) => !(m.key === key && m.unit === unit && m.kind === 'USED' && replacedDays.has(m.dateKey)));
    const added: Move[] = [
      ...(opening && !opening.already ? [{ key, material, unit, dateKey: opening.dateKey, qty: opening.qty, kind: 'OPENING' as const }] : []),
      ...used.filter((u) => !u.same).map((u) => ({ key, material, unit, dateKey: u.dateKey, qty: u.qty, kind: 'USED' as const })),
      ...received.filter((r) => !r.duplicate).map((r) => ({ key, material, unit, dateKey: r.dateKey, qty: r.qty, kind: 'IN' as const })),
    ];
    const lastWritten = [...reg.rows].reverse().find((r) => r.balance != null || r.opening != null);
    return {
      key,
      unit,
      opening,
      used,
      received,
      before: base(moves),
      after: base([...kept, ...added]),
      lastWritten: lastWritten ? (lastWritten.balance ?? lastWritten.opening ?? null) : null,
    };
  }

  async saveRegister(reg: StockRegister, matchWritten: boolean) {
    const plan = await this.plan(reg);
    if (!(await this.registers.claim(reg.companyId, reg.id, 'DRAFT', { status: 'SAVED', savedAt: new Date() }))) return null;
    const { companyId, siteId, key, material, unit, loggedBy } = reg;
    const base = { companyId, siteId, key, material, unit, source: 'REGISTER' as const, batchId: reg.id, loggedBy, status: 'ACTIVE' as const };
    const rows: Partial<StockEntry>[] = [];
    if (plan.opening && !plan.opening.already) rows.push({ ...base, kind: 'OPENING', dateKey: plan.opening.dateKey, qty: plan.opening.qty });
    for (const u of plan.used.filter((x) => !x.same)) {
      const old = await this.entries.usedOnDay(companyId, siteId, key, u.dateKey);
      if (old.length)
        await this.entries.replace(
          companyId,
          old.map((e) => e.id),
          reg.id,
        );
      rows.push({ ...base, kind: 'USED', dateKey: u.dateKey, qty: u.qty, note: u.note });
    }
    const last = [...reg.rows].reverse().find((r) => r.dateKey)?.dateKey ?? istDateKey();
    if (matchWritten && plan.lastWritten != null && Math.abs(plan.lastWritten - plan.after) > 0.001) {
      rows.push({ ...base, kind: 'ADJUST', dateKey: last, qty: round3(plan.lastWritten - plan.after), note: 'Register ka balance' });
    }
    if (rows.length) await this.entries.insertMany(rows);

    const receiptIds: string[] = [];
    for (const r of plan.received.filter((x) => !x.duplicate)) {
      const doc = await this.receipts.create({
        companyId,
        siteId,
        dealerId: null,
        dealerName: r.dealerName ?? 'Unknown dealer',
        items: [{ material, qty: r.qty, unit }],
        mediaIds: reg.mediaId ? [reg.mediaId] : [],
        loggedBy,
        status: 'AWAITING_DEALER_PHONE',
        createdAt: noonOf(r.dateKey),
      } as Partial<MaterialReceipt>);
      receiptIds.push(String(doc.id));
    }
    if (receiptIds.length) {
      const ids = receiptIds.map((id) => id);
      await this.registers.claim(companyId, reg.id, 'SAVED', { receiptIds: ids, awaitingDealer: ids });
    }
    return { plan, receiptIds };
  }

  async recordUse(companyId: string, siteId: string, userId: string, items: MaterialItem[], dateKey: string): Promise<UseResult> {
    const batchId = newId();
    const lines = items
      .filter((i) => i.qty && i.qty > 0)
      .map((i) => {
        const m = materialKey(i.material);
        const q = normQty(m.key, i.qty!, i.unit);
        return { key: m.key, material: m.label, qty: q.qty, unit: q.unit };
      });
    if (lines.length) {
      await this.entries.insertMany(
        lines.map((l) => ({ companyId, siteId, ...l, dateKey, kind: 'USED', source: 'CHAT', batchId, loggedBy: userId, status: 'ACTIVE' })),
      );
    }
    return { batchId: String(batchId), lines };
  }

  async undo(companyId: string, batchId: string) {
    const reg = await this.registers.inCompany(companyId, batchId);
    if (reg) {
      if (!(await this.registers.claim(companyId, reg.id, 'SAVED', { status: 'UNDONE' }))) return false;
      await this.receipts.removeUnconfirmed(companyId, reg.receiptIds);
    }
    return (await this.entries.undoBatch(companyId, batchId)) > 0 || !!reg;
  }

  /** Every move on a site: stock entries, deliveries (not disputed) and transfers. */
  private async load(companyId: string, siteId: string) {
    const [entries, receipts, transfers] = await Promise.all([
      this.entries.activeOfSite(companyId, siteId),
      this.receipts.search(companyId, { siteIds: [siteId] }),
      this.transfers.ofSite(companyId, siteId),
    ]);
    const live = receipts.filter((r) => r.status !== 'DISPUTED');
    const moves = [...entries.map(entryMove), ...itemsOf(live), ...transferMoves(transfers, siteId)];
    return { entries, receipts: live, moves };
  }
}

function itemsOf(receipts: MaterialReceipt[]): Move[] {
  return receipts.flatMap((r) => itemMoves(r.items, r.createdAt, 'IN'));
}

/** Sent away counts as soon as it leaves; arriving counts once the site confirms it. */
function transferMoves(transfers: Transfer[], siteId: string): Move[] {
  return transfers.flatMap((t) => {
    if (String(t.fromSiteId) === String(siteId)) return itemMoves(t.items, t.createdAt, 'OUT');
    return t.status === 'RECEIVED' ? itemMoves(t.items, t.receivedAt ?? t.createdAt, 'IN') : [];
  });
}

/** Per-day arrived / used for one material, in its main unit, since its latest opening. */
export function moveHistory(moves: Move[], key: string): StockHistory | null {
  const mine = moves.filter((m) => m.key === key);
  if (!mine.length) return null;
  // The unit most of its moves use ("ltr" for diesel); a stray unit is left out rather than mixed in.
  const count = (u: string) => mine.filter((m) => m.unit === u).length;
  const level = [...tally(mine).values()].sort((a, b) => count(b.unit) - count(a.unit))[0];
  const same = mine.filter((m) => m.unit === level.unit);
  const opening =
    same
      .filter((m) => m.kind === 'OPENING')
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .pop() ?? null;
  const byDay = new Map<string, { in: number; used: number }>();
  for (const m of same) {
    if (m.kind === 'OPENING' || (opening && m.dateKey < opening.dateKey)) continue;
    const d = byDay.get(m.dateKey) ?? { in: 0, used: 0 };
    if (m.kind === 'IN') d.in = round3(d.in + m.qty);
    else d.used = round3(d.used + m.qty);
    byDay.set(m.dateKey, d);
  }
  const days = [...byDay].map(([dateKey, d]) => ({ dateKey, ...d })).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  return {
    material: level.material,
    unit: level.unit,
    left: level.qty,
    opening: opening ? { dateKey: opening.dateKey, qty: opening.qty } : null,
    days: days.slice(-14),
    totalIn: round3(days.reduce((s, d) => s + d.in, 0)),
    totalUsed: round3(days.reduce((s, d) => s + d.used, 0)),
  };
}
