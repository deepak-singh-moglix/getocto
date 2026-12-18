import type { Range } from './portal.service';

/** Downloads from the owner portal. Implemented by PortalReportServiceImpl. */
export abstract class PortalReportService {
  /** type: summary | ledger | materials | labour | dealers. */
  abstract csv(phone: string, type: string, r: Range, siteId?: string): Promise<{ filename: string; body: string }>;
  /** A shareable PDF: all sites (or one site) for the range. */
  abstract pdf(phone: string, r: Range, siteId?: string): Promise<{ filename: string; body: Buffer }>;
}
