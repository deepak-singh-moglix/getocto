import type { Customer, CustomerRow, PlatformStats } from '@octo/shared';
import { Wire } from '../common/wire';

/** OCTO team portal: the business overview and every customer. Implemented by PlatformServiceImpl. */
export abstract class PlatformService {
  /** Leads, customers, usage and activity across the platform. */
  abstract stats(): Promise<Wire<PlatformStats>>;
  abstract customers(): Promise<Wire<CustomerRow[]>>;
  /** Everything about one customer: people, each site's money/material/labour/progress, usage, alerts. */
  abstract customer(id: string): Promise<Wire<Customer>>;
}
