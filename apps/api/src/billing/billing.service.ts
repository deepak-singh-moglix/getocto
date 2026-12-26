import type { BillingAccess, BillingView, PlanInput } from '@octo/shared';
import { Wire } from '../common/wire';
import { Plan, Subscription } from '../schemas';
import { Reminder } from './billing.rules';

type Ref = string;

/** Chat intents a company may still use when its access is read-only: questions, reports, settings. */
export const READ_ONLY_INTENTS = [
  'REPORT',
  'BALANCE',
  'LIST_SITES',
  'SWITCH_SITE',
  'PAYEE_TOTAL',
  'MATERIAL_TOTAL',
  'DEALER_KHATA',
  'BUDGET_STATUS',
  'DASHBOARD',
  'EXPENSE_TOTAL',
  'LABOUR_COUNT',
  'STOCK',
  'LANGUAGE',
  'SUBSCRIPTION',
  'HELP',
  'UNKNOWN',
] as const;

/**
 * Each company's subscription: trial, coupons, auto-pay on Razorpay, and what it may do today.
 * Implemented by BillingServiceImpl.
 */
export abstract class BillingService {
  /** OCTO's plan (made with the defaults the first time). */
  abstract plan(): Promise<Plan>;
  /** Changes the plan's price or terms; companies already on auto-pay keep their price. */
  abstract updatePlan(patch: PlanInput): Promise<Plan>;
  /** The company's subscription, made on first use and brought up to date (a trial that ran out…). */
  abstract subscription(companyId: Ref): Promise<Subscription>;
  /** full, or read_only once grace is over. Always full while Razorpay is not set up. */
  abstract access(companyId: Ref): Promise<BillingAccess>;
  abstract view(companyId: Ref): Promise<Wire<BillingView>>;
  /** Starts auto-pay on Razorpay (or returns the page already made); the view carries payUrl. */
  abstract subscribe(companyId: Ref): Promise<Wire<BillingView>>;
  /** Uses a coupon; 100% off makes the company free with no Razorpay at all. */
  abstract redeem(companyId: Ref, code: string): Promise<Wire<BillingView>>;
  /** OCTO team: free for `months` (null = for good), stopping any auto-pay. */
  abstract markFree(companyId: Ref, months: number | null, reason: string): Promise<Wire<BillingView>>;
  /** OCTO team: a free company starts paying (grace from today). */
  abstract requirePayment(companyId: Ref): Promise<Wire<BillingView>>;
  /** OCTO team: stop charging (auto-pay ends after the paid month). */
  abstract cancel(companyId: Ref): Promise<Wire<BillingView>>;
  /** Owner portal: the same three for the owner signed in with this phone (supervisors are refused). */
  abstract viewFor(phone: string): Promise<Wire<BillingView>>;
  abstract subscribeFor(phone: string): Promise<Wire<BillingView>>;
  /** The owner stops auto-pay: no more charges; it keeps working till the paid month (or trial) ends. */
  abstract cancelFor(phone: string): Promise<Wire<BillingView>>;
  abstract redeemFor(phone: string, code: string): Promise<Wire<BillingView>>;
  /** The WhatsApp reminder due today, if any (the scheduler sends it, then calls reminded). */
  abstract reminderDue(companyId: Ref): Promise<Reminder | null>;
  abstract reminded(companyId: Ref, key: string): Promise<void>;
  /** Tells the owner on WhatsApp that auto-pay is off and till when OCTO keeps working. */
  abstract noteCancelled(companyId: Ref): Promise<void>;
  /** Tells the owner on WhatsApp that auto-pay is on, and when the first charge comes. */
  abstract noteAutopayOn(companyId: Ref, chargeAt: Date): Promise<void>;
}
