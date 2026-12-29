import type { Customer, CustomerLanguages, CustomerRow, DeliveryStats, FailedSend, PlatformStats } from '@octo/shared';
import { Wire } from '../common/wire';

/** OCTO team portal: the business overview and every customer. Implemented by PlatformServiceImpl. */
export abstract class PlatformService {
  /** Leads, customers, usage and activity across the platform. */
  abstract stats(): Promise<Wire<PlatformStats>>;
  abstract customers(): Promise<Wire<CustomerRow[]>>;
  /** Everything about one customer: people, each site's money/material/labour/progress, usage, alerts. */
  abstract customer(id: string): Promise<Wire<Customer>>;
  /** The bot's reply language: the company default and each owner/supervisor's own choice. */
  abstract languages(id: string): Promise<CustomerLanguages>;
  /** Sets the company default (`team`) and/or one person's language (`userId` + `language`, null = company default). */
  /** Outbound messages that failed in the last `days` days, newest first, with the companies they belong to. */
  abstract failedSends(days: number): Promise<Wire<FailedSend[]>>;
  /** WhatsApp messages sent in the last `days` days, counted by delivery status. */
  abstract deliveryStats(days: number): Promise<DeliveryStats>;
  abstract setLanguage(id: string, body: { team?: unknown; userId?: unknown; language?: unknown }): Promise<CustomerLanguages>;
}
