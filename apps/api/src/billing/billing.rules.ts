import type { BillingAccess } from '@octo/shared';
import { Coupon, Plan, Subscription, SubscriptionStatus } from '../schemas';

/*
 * Billing rules with no database: coupon maths, GST, and what a subscription allows today.
 * Prices are whole rupees before GST; GST (the plan's %) is added on top when charging.
 */

const DAY = 86_400_000;
export const addDays = (d: Date, days: number) => new Date(d.getTime() + days * DAY);
export const addMonths = (d: Date, months: number) => {
  const x = new Date(d);
  x.setMonth(x.getMonth() + months);
  return x;
};
const time = (d?: Date | string | null) => (d ? new Date(d).getTime() : null);

type CouponTerms = Pick<Coupon, 'kind' | 'value' | 'duration' | 'durationMonths'>;

/** Rupees a coupon takes off a monthly price (never more than the price). */
export function amountOff(price: number, c: Pick<Coupon, 'kind' | 'value'>): number {
  const off = c.kind === 'percent' ? Math.round((price * Math.min(100, Math.max(0, c.value))) / 100) : Math.max(0, c.value);
  return Math.min(price, off);
}

/** The monthly price after a coupon; 0 means free. */
export function priceAfter(price: number, c?: Pick<Coupon, 'kind' | 'value'> | null): number {
  return c ? price - amountOff(price, c) : price;
}

/** How many months the discount lasts; null = every month. */
export function discountMonths(c: Pick<Coupon, 'duration' | 'durationMonths'>): number | null {
  if (c.duration === 'once') return 1;
  if (c.duration === 'months') return Math.max(1, c.durationMonths ?? 1);
  return null;
}

/** "100% off for 3 months", "₹200 off forever". */
export function couponLabel(c: CouponTerms): string {
  const off = c.kind === 'percent' ? `${c.value}% off` : `₹${c.value} off`;
  const months = discountMonths(c);
  return `${off} ${months === null ? 'forever' : months === 1 ? 'for 1 month' : `for ${months} months`}`;
}

/** Why this company cannot use this coupon now; null when it can. */
export function couponProblem(
  c: Pick<Coupon, 'active' | 'expiresAt' | 'maxRedemptions' | 'redeemed' | 'companyIds'>,
  companyId: unknown,
  now: Date,
): string | null {
  if (!c.active) return 'This coupon is no longer active.';
  if (c.expiresAt && new Date(c.expiresAt).getTime() <= now.getTime()) return 'This coupon has expired.';
  if (c.maxRedemptions != null && c.redeemed >= c.maxRedemptions) return 'This coupon has been used up.';
  if (c.companyIds?.length && !c.companyIds.some((id) => String(id) === String(companyId))) return 'This coupon is not for your company.';
  return null;
}

/** Checks a coupon the OCTO team is creating; the first problem, or null. */
export function couponInputProblem(c: CouponTerms & { code: string; maxRedemptions?: number | null }): string | null {
  if (!/^[A-Z0-9_-]{3,32}$/.test(c.code)) return 'Code: 3–32 letters, digits, - or _.';
  if (c.kind === 'percent' && !(c.value > 0 && c.value <= 100)) return 'Percent off must be 1–100.';
  if (c.kind === 'flat' && !(c.value > 0)) return 'Rupees off must be more than 0.';
  if (!Number.isInteger(c.value)) return 'The value must be a whole number.';
  if (c.duration === 'months' && !(Number.isInteger(c.durationMonths) && (c.durationMonths ?? 0) >= 1)) return 'Months must be a whole number ≥ 1.';
  if (c.maxRedemptions != null && !(Number.isInteger(c.maxRedemptions) && c.maxRedemptions >= 1)) return 'Max uses must be a whole number ≥ 1.';
  return null;
}

const paisa = (n: number) => Math.round(n * 100) / 100;

/** GST on a price, to the paisa (₹999 at 18% → 179.82). */
export function gstOn(price: number, gstPercent: number): number {
  return gstPercent > 0 ? paisa((price * gstPercent) / 100) : 0;
}

/** What is charged: the price plus GST (₹999 at 18% → 1178.82). */
export function withGst(price: number, gstPercent: number): number {
  return paisa(price + gstOn(price, gstPercent));
}

/** The GST inside an amount that was paid with GST, to the paisa (₹1178.82 at 18% → 179.82). */
export function gstPart(amount: number, gstPercent: number): number {
  if (!(gstPercent > 0)) return 0;
  return Math.round(((amount * gstPercent) / (100 + gstPercent)) * 100) / 100;
}

/** The subscription a company starts with: free if it was already a customer at launch, else the trial. */
export function firstSubscription(companyCreatedAt: Date, plan: Pick<Plan, '_id' | 'amount' | 'trialDays' | 'launchedAt'>) {
  const base = { planId: plan._id, amount: plan.amount, couponId: null, discountMonthsLeft: null };
  if (new Date(companyCreatedAt).getTime() < new Date(plan.launchedAt).getTime())
    return { ...base, status: 'free' as SubscriptionStatus, freeReason: 'Existing customer', currentPeriodEnd: null, trialEndsAt: null };
  return { ...base, status: 'trialing' as SubscriptionStatus, trialEndsAt: addDays(new Date(companyCreatedAt), plan.trialDays) };
}

type SubDates = Pick<Subscription, 'status' | 'trialEndsAt' | 'currentPeriodEnd' | 'graceEndsAt'>;

/**
 * What a subscription has become by `now` without anyone touching it: a trial or free period
 * that ran out is past_due with grace from now; a paid period that ended + grace with no charge
 * is past_due with its grace already spent.
 * Returns the changes to save, or null when nothing changed.
 */
export function settle(sub: SubDates, now: Date, graceDays: number): Partial<Subscription> | null {
  const t = now.getTime();
  const lapse = (from: Date | string) => ({ status: 'past_due' as const, graceEndsAt: addDays(new Date(from), graceDays) });
  // Grace runs from when the lapse is noticed (daily, so the day after the end), never in the past:
  // billing switched on late must not lock anyone out without their days of grace.
  if (sub.status === 'trialing' && sub.trialEndsAt && time(sub.trialEndsAt)! <= t) return lapse(new Date(Math.max(time(sub.trialEndsAt)!, t)));
  if (sub.status === 'free' && sub.currentPeriodEnd && time(sub.currentPeriodEnd)! <= t) return lapse(new Date(Math.max(time(sub.currentPeriodEnd)!, t)));
  // A missed webhook must not mean OCTO forever: a paid period that ended + grace with no charge lapses.
  if (sub.status === 'active' && sub.currentPeriodEnd && time(addDays(new Date(sub.currentPeriodEnd), graceDays))! <= t) return lapse(sub.currentPeriodEnd);
  if (sub.status === 'past_due' && !sub.graceEndsAt) return { graceEndsAt: addDays(now, graceDays) };
  return null;
}

/** The subscription as it stands at `now` (settle() applied). */
export function current<T extends SubDates>(sub: T, now: Date, graceDays: number): T {
  const patch = settle(sub, now, graceDays);
  return patch ? { ...sub, ...patch } : sub;
}

/** What the company may do at `now`: full, or read-only once grace (or a cancelled paid period) is over. */
export function accessOf(sub: SubDates, now: Date, graceDays: number): BillingAccess {
  const s = current(sub, now, graceDays);
  const t = now.getTime();
  if (s.status === 'past_due') return s.graceEndsAt && time(s.graceEndsAt)! > t ? 'full' : 'read_only';
  if (s.status === 'cancelled') return s.currentPeriodEnd && time(s.currentPeriodEnd)! > t ? 'full' : 'read_only';
  return 'full';
}

/** Our status for a Razorpay subscription status; null = leave ours as it is. */
export function statusFromRazorpay(razorpayStatus: string): SubscriptionStatus | null {
  if (razorpayStatus === 'active') return 'active';
  if (razorpayStatus === 'pending' || razorpayStatus === 'halted') return 'past_due';
  if (razorpayStatus === 'cancelled') return 'cancelled';
  return null;
}

/** Razorpay states in which auto-pay is set up (nothing for the owner to do). */
export const AUTOPAY_ON = ['authenticated', 'active'];

export type ReminderKind = 'trial_ending' | 'free_ending' | 'renew_due' | 'grace' | 'locked';
export interface Reminder {
  kind: ReminderKind;
  /** Saved as lastReminder, so the same reminder never goes twice. */
  key: string;
  /** Days of full access left (trial, free period or grace). */
  daysLeft: number;
}

/** The IST day, "2026-12-25". */
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
/** Reminders go at 8 AM and 7 PM IST: the morning or the evening run. */
export const reminderSlot = (d: Date): 'am' | 'pm' =>
  Number(d.toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false })) < 13 ? 'am' : 'pm';
const daysUntil = (d: Date | string, now: Date) => Math.max(0, Math.ceil((new Date(d).getTime() - now.getTime()) / DAY));

/**
 * The WhatsApp reminder due in this run (8 AM or 7 PM), if any: once 3 days and once 1 day before
 * a trial, free or paid period ends with no auto-pay set up, every run (morning and evening)
 * during grace, and once when access turns read-only.
 */
export function reminderDue(sub: SubDates & Pick<Subscription, 'razorpayStatus' | 'lastReminder'>, now: Date, graceDays: number): Reminder | null {
  const s = current(sub, now, graceDays);
  const autopay = AUTOPAY_ON.includes(s.razorpayStatus ?? '');
  let r: Reminder | null = null;
  const run = `${dayKey(now)}-${reminderSlot(now)}`;
  const ending = (kind: 'trial_ending' | 'free_ending' | 'renew_due', end?: Date | null) => {
    const left = end ? daysUntil(end, now) : null;
    return left === 3 || left === 1 ? { kind, key: `${kind}-${left}-${dayKey(new Date(end!))}`, daysLeft: left } : null;
  };
  if (s.status === 'trialing' && !autopay) r = ending('trial_ending', s.trialEndsAt);
  else if (s.status === 'free' && !autopay) r = ending('free_ending', s.currentPeriodEnd);
  // Paid up but no auto-pay any more (a discount ran out and the full-price one is not set up yet).
  else if (s.status === 'active' && !autopay) r = ending('renew_due', s.currentPeriodEnd);
  else if (s.status === 'past_due' && accessOf(s, now, graceDays) === 'full')
    r = { kind: 'grace', key: `grace-${run}`, daysLeft: daysUntil(s.graceEndsAt!, now) };
  else if (s.status === 'past_due') r = { kind: 'locked', key: `locked-${dayKey(new Date(s.graceEndsAt ?? now))}`, daysLeft: 0 };
  return r && r.key !== sub.lastReminder ? r : null;
}
