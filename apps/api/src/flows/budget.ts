import { CATEGORY_LABEL, ExpenseCategory } from '../common/types';
import { istDateKey } from '../common/util';
import type { SiteBudget } from '../schemas';

/**
 * Site budget arithmetic, with no database: budget vs spend per line, which alert thresholds
 * were newly crossed, and when the money runs out at the current speed. Unit-tested.
 */

export type BudgetKey = 'TOTAL' | ExpenseCategory;
export const LEVELS = [80, 100] as const;
export type Level = (typeof LEVELS)[number];

export interface BudgetLine {
  key: BudgetKey;
  label: string;
  budget: number;
  spent: number;
  left: number;
  /** Whole percent used (can pass 100). */
  pct: number;
}

/** One line per budgeted head: the total first, then categories in the order they were set. */
export function budgetLines(b: SiteBudget | null | undefined, spentByCategory: Partial<Record<ExpenseCategory, number>>): BudgetLine[] {
  if (!b) return [];
  const line = (key: BudgetKey, label: string, budget: number, spent: number): BudgetLine => ({
    key,
    label,
    budget,
    spent,
    left: budget - spent,
    pct: budget > 0 ? Math.floor((spent / budget) * 100) : 0,
  });
  const out: BudgetLine[] = [];
  const all = Object.entries(spentByCategory).reduce((a, [c, v]) => (c === 'PERSONAL' ? a : a + (v ?? 0)), 0);
  if (b.total && b.total > 0) out.push(line('TOTAL', 'Total', b.total, all));
  for (const c of b.categories ?? [])
    if (c.amount > 0) out.push(line(c.category, CATEGORY_LABEL[c.category] ?? c.category, c.amount, spentByCategory[c.category] ?? 0));
  return out;
}

export const alertKey = (key: BudgetKey, level: Level) => `${key}:${level}`;

/**
 * The thresholds each line has crossed. `fresh` = crossed and not yet told (only the highest per
 * line: going straight past 100% sends one message, not two); `crossed` = every crossed key, so
 * the caller can forget keys that are no longer crossed (after an undo) and alert again later.
 */
export function crossings(lines: BudgetLine[], alerted: string[]) {
  const told = new Set(alerted);
  const crossed: string[] = [];
  const fresh: { line: BudgetLine; level: Level }[] = [];
  for (const l of lines) {
    const hit = LEVELS.filter((lv) => l.pct >= lv);
    crossed.push(...hit.map((lv) => alertKey(l.key, lv)));
    const top = hit[hit.length - 1];
    if (top && !told.has(alertKey(l.key, top))) fresh.push({ line: l, level: top });
  }
  return { fresh, crossed };
}

export interface Projection {
  /** Average spend per day over the recent window. */
  perDay: number;
  /** Days until the line's budget is used up at that speed (0 = already used up; null = no recent spend). */
  daysLeft: number | null;
  /** IST date the money runs out, YYYY-MM-DD. */
  runsOutOn: string | null;
}

/** Fewer days of spend than this is too little to guess a run-out date from. */
export const MIN_DAYS_TO_PROJECT = 7;

/** "At ₹85,000/day the rest lasts 14 days (27 Dec)". recentDays ≥ 1. */
export function project(left: number, recentSpend: number, recentDays: number, now = new Date()): Projection {
  const perDay = Math.round(recentSpend / Math.max(1, recentDays));
  if (left <= 0) return { perDay, daysLeft: 0, runsOutOn: istDateKey(now) };
  if (perDay <= 0 || recentDays < MIN_DAYS_TO_PROJECT) return { perDay, daysLeft: null, runsOutOn: null };
  const daysLeft = Math.ceil(left / perDay);
  return { perDay, daysLeft, runsOutOn: istDateKey(new Date(now.getTime() + daysLeft * 86_400_000)) };
}

/** A budget with one line changed (amount 0 or null removes it); alerts for that line start over. */
export function withLine(b: SiteBudget | null | undefined, key: BudgetKey, amount: number | null, now = new Date()): SiteBudget {
  const base: SiteBudget = { total: b?.total ?? null, categories: [...(b?.categories ?? [])], alerted: [...(b?.alerted ?? [])], updatedAt: now };
  const keep = amount && amount > 0 ? Math.round(amount) : null;
  if (key === 'TOTAL') base.total = keep;
  else {
    base.categories = base.categories.filter((c) => c.category !== key);
    if (keep) base.categories.push({ category: key, amount: keep });
  }
  base.alerted = base.alerted.filter((a) => !a.startsWith(`${key}:`));
  return base;
}

/** True when nothing is budgeted any more. */
export const isEmpty = (b: SiteBudget | null | undefined) => !b || (!b.total && !(b.categories ?? []).some((c) => c.amount > 0));
