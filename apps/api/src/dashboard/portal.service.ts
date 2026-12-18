import type { AlertRow, BudgetInput, BudgetView, DealerAccount, LabourGrid, LedgerRow, Overview, PortalMe, SiteDetail, WageSheetView } from '@octo/shared';
import { Wire } from '../common/wire';

/** A portal date range: YYYY-MM-DD bounds (IST, inclusive) and the days in it. */
export interface Range {
  from: string;
  to: string;
  start: Date;
  end: Date;
  days: string[];
}

/**
 * The owner portal: every site side by side, one site in full (money, material, labour,
 * subcontractors, progress, bills), the ledger, dealers, alerts and the weekly hafta sheet, for
 * any date range. Owners see the whole company; supervisors only their own sites.
 * Implemented by PortalServiceImpl.
 */
export abstract class PortalService {
  /** YYYY-MM-DD bounds (IST, inclusive). Default: this month so far. */
  abstract range(from?: string, to?: string): Range;
  abstract me(phone: string): Promise<Wire<PortalMe>>;
  /** Every site side by side for the range, plus what needs the owner's attention. */
  abstract overview(phone: string, r: Range): Promise<Wire<Overview>>;
  /** One site in full for the range. */
  abstract site(phone: string, siteId: string, r: Range): Promise<Wire<SiteDetail>>;
  /** Every ledger line in the range, optionally one site only. */
  abstract ledgerRows(phone: string, r: Range, siteId?: string): Promise<Wire<LedgerRow[]>>;
  /** Labour across sites: attendance per site per day and subcontractor jobs. */
  abstract labour(phone: string, r: Range): Promise<Wire<LabourGrid>>;
  abstract dealers(phone: string): Promise<Wire<DealerAccount[]>>;
  abstract alertList(phone: string): Promise<Wire<AlertRow[]>>;
  /** Replaces a site's budget from the portal form. Amounts in rupees; 0 or empty removes a line. */
  abstract setBudget(phone: string, siteId: string, body: BudgetInput): Promise<Wire<BudgetView | null>>;
  /** A site's hafta sheet for the wage week ending `week` (YYYY-MM-DD; default this week). */
  abstract wageSheet(phone: string, siteId: string, week?: string): Promise<Wire<WageSheetView>>;
  /** Owner only: approve the sheet (supervisors get it on WhatsApp) or pay it from their own pocket. */
  abstract wageAction(phone: string, action: string, siteId: string, week: string): Promise<Wire<WageSheetView>>;
  /** The weekday the hafta is paid on (0 = Sunday … 6 = Saturday). */
  abstract setWageDay(phone: string, day: number): Promise<{ day: string }>;
}
