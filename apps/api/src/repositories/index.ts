/*
 * One repository per collection (schemas/index.ts MODELS). Register new ones in REPOSITORIES.
 */
import { LeadRepository } from './lead.repository';
import { CompanyRepository } from './company.repository';
import { SiteRepository } from './site.repository';
import { UserRepository } from './user.repository';
import { DealerRepository } from './dealer.repository';
import { TradeRepository } from './trade.repository';
import { ConversationStateRepository } from './conversation-state.repository';
import { GroupRepository } from './group.repository';
import { MessageLogRepository } from './message-log.repository';
import { MediaRepository } from './media.repository';
import { LedgerEntryRepository } from './ledger-entry.repository';
import { PayeeRepository } from './payee.repository';
import { UpiPaymentRepository } from './upi-payment.repository';
import { MaterialReceiptRepository } from './material-receipt.repository';
import { DailyProgressRepository } from './daily-progress.repository';
import { AlertRepository } from './alert.repository';
import { WorkerRepository } from './worker.repository';
import { AttendanceRepository } from './attendance.repository';
import { WageSheetRepository } from './wage-sheet.repository';
import { IndentRepository } from './indent.repository';
import { TradeJobRepository } from './trade-job.repository';
import { TransferRepository } from './transfer.repository';
import { RentalRepository } from './rental.repository';
import { RaBillRepository } from './ra-bill.repository';
import { LlmCallRepository } from './llm-call.repository';
import { LlmPromptRepository } from './llm-prompt.repository';
import { StockEntryRepository } from './stock-entry.repository';
import { StockRegisterRepository } from './stock-register.repository';
import { MessageTraceRepository } from './message-trace.repository';
import { PlanRepository } from './plan.repository';
import { SubscriptionRepository } from './subscription.repository';
import { CouponRepository } from './coupon.repository';
import { CouponRedemptionRepository } from './coupon-redemption.repository';
import { BillingPaymentRepository } from './billing-payment.repository';
import { BillingEventRepository } from './billing-event.repository';
import { PdfShareRepository } from './pdf-share.repository';

import { DatabaseRepository } from './database.repository';
import { ErasureRepository } from './erasure.repository';

export { BaseRepository } from './base.repository';
export { DatabaseRepository } from './database.repository';
export { ErasureRepository } from './erasure.repository';
export type { CollectionCounts } from './erasure.repository';
export type { EntryQuery, EntryOrder, SiteCategorySpend, Wallet } from './ledger-entry.repository';
export type { ReceiptQuery } from './material-receipt.repository';
export type { ProgressQuery, ProgressAdd } from './daily-progress.repository';
export type { HaazriMark } from './attendance.repository';
export type { SheetApproval } from './wage-sheet.repository';
export type { CallFilter, CallTotals, CallGroup } from './llm-call.repository';
export type { SubscriptionPatch } from './subscription.repository';
export type { PaymentRecord } from './billing-payment.repository';
export { PLAN_DEFAULTS } from './plan.repository';
export {
  LeadRepository,
  CompanyRepository,
  SiteRepository,
  UserRepository,
  DealerRepository,
  TradeRepository,
  ConversationStateRepository,
  GroupRepository,
  MessageLogRepository,
  MediaRepository,
  LedgerEntryRepository,
  PayeeRepository,
  UpiPaymentRepository,
  MaterialReceiptRepository,
  DailyProgressRepository,
  AlertRepository,
  WorkerRepository,
  AttendanceRepository,
  WageSheetRepository,
  IndentRepository,
  TradeJobRepository,
  TransferRepository,
  RentalRepository,
  RaBillRepository,
  LlmCallRepository,
  LlmPromptRepository,
  StockEntryRepository,
  StockRegisterRepository,
  MessageTraceRepository,
  PlanRepository,
  SubscriptionRepository,
  CouponRepository,
  CouponRedemptionRepository,
  BillingPaymentRepository,
  BillingEventRepository,
  PdfShareRepository,
};

export const REPOSITORIES = [
  DatabaseRepository,
  ErasureRepository,
  LeadRepository,
  CompanyRepository,
  SiteRepository,
  UserRepository,
  DealerRepository,
  TradeRepository,
  ConversationStateRepository,
  GroupRepository,
  MessageLogRepository,
  MediaRepository,
  LedgerEntryRepository,
  PayeeRepository,
  UpiPaymentRepository,
  MaterialReceiptRepository,
  DailyProgressRepository,
  AlertRepository,
  WorkerRepository,
  AttendanceRepository,
  WageSheetRepository,
  IndentRepository,
  TradeJobRepository,
  TransferRepository,
  RentalRepository,
  RaBillRepository,
  LlmCallRepository,
  LlmPromptRepository,
  StockEntryRepository,
  StockRegisterRepository,
  MessageTraceRepository,
  PlanRepository,
  SubscriptionRepository,
  CouponRepository,
  CouponRedemptionRepository,
  BillingPaymentRepository,
  BillingEventRepository,
  PdfShareRepository,
];
export type { NewRecord } from './base.repository';
export { isRecordId, newId } from './record';
