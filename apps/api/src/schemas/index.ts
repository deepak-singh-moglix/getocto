import { Schema } from 'mongoose';
import { companyScoped } from '../core/tenancy';
import { CompanySchema, DealerSchema, SiteSchema, TradeSchema, UserSchema } from './identity';
import { ConversationStateSchema, GroupSchema, MediaSchema, MessageLogSchema } from './conversation';
import { LedgerEntrySchema, PayeeSchema, UpiPaymentSchema } from './ledger';
import { AlertSchema, DailyProgressSchema, MaterialReceiptSchema } from './materials';
import { AttendanceSchema, WageSheetSchema, WorkerSchema } from './labour';
import { IndentSchema } from './indent';
import { TradeJobSchema } from './trades';
import { RentalSchema, TransferSchema } from './transfers';
import { RaBillSchema } from './ra-bill';
import { LeadSchema } from './leads';
import { LlmCallSchema, LlmPromptSchema } from './ai-audit';
import { StockEntrySchema, StockRegisterSchema } from './stock';
import { MessageTraceSchema } from './trace';
import { PdfShareSchema } from './pdf-share';
import { BillingEventSchema, BillingPaymentSchema, CouponRedemptionSchema, CouponSchema, PlanSchema, SubscriptionSchema } from './billing';

/*
 * Every MongoDB collection, one file per area. Import from '../schemas' (this file), not the
 * area files, so a schema can move between files without touching its users.
 */
export type { Id } from './common';
export * from './identity';
export * from './conversation';
export * from './ledger';
export * from './materials';
export * from './labour';
export * from './indent';
export * from './trades';
export * from './transfers';
export * from './ra-bill';
export * from './leads';
export * from './ai-audit';
export * from './stock';
export * from './trace';
export * from './billing';
export * from './pdf-share';

export const MODELS = [
  { name: 'Lead', schema: LeadSchema },
  { name: 'Company', schema: CompanySchema },
  { name: 'Site', schema: SiteSchema },
  { name: 'User', schema: UserSchema },
  { name: 'Dealer', schema: DealerSchema },
  { name: 'Trade', schema: TradeSchema },
  { name: 'ConversationState', schema: ConversationStateSchema },
  { name: 'Group', schema: GroupSchema },
  { name: 'MessageLog', schema: MessageLogSchema },
  { name: 'Media', schema: MediaSchema },
  { name: 'LedgerEntry', schema: LedgerEntrySchema },
  { name: 'Payee', schema: PayeeSchema },
  { name: 'UpiPayment', schema: UpiPaymentSchema },
  { name: 'MaterialReceipt', schema: MaterialReceiptSchema },
  { name: 'DailyProgress', schema: DailyProgressSchema },
  { name: 'Alert', schema: AlertSchema },
  { name: 'Worker', schema: WorkerSchema },
  { name: 'Attendance', schema: AttendanceSchema },
  { name: 'WageSheet', schema: WageSheetSchema },
  { name: 'Indent', schema: IndentSchema },
  { name: 'TradeJob', schema: TradeJobSchema },
  { name: 'Transfer', schema: TransferSchema },
  { name: 'Rental', schema: RentalSchema },
  { name: 'RaBill', schema: RaBillSchema },
  { name: 'StockEntry', schema: StockEntrySchema },
  { name: 'StockRegister', schema: StockRegisterSchema },
  { name: 'LlmCall', schema: LlmCallSchema },
  { name: 'LlmPrompt', schema: LlmPromptSchema },
  { name: 'MessageTrace', schema: MessageTraceSchema },
  { name: 'Plan', schema: PlanSchema },
  { name: 'Subscription', schema: SubscriptionSchema },
  { name: 'Coupon', schema: CouponSchema },
  { name: 'CouponRedemption', schema: CouponRedemptionSchema },
  { name: 'BillingPayment', schema: BillingPaymentSchema },
  { name: 'BillingEvent', schema: BillingEventSchema },
  { name: 'PdfShare', schema: PdfShareSchema },
];

/** Platform-wide collections, read by the OCTO admin across customers: not company-scoped. */
const PLATFORM_MODELS = new Set(['Lead', 'LlmCall', 'MessageTrace']);
for (const m of MODELS) {
  const schema = m.schema as unknown as Schema;
  if (!PLATFORM_MODELS.has(m.name) && schema.path('companyId')) schema.plugin(companyScoped, { model: m.name });
}
