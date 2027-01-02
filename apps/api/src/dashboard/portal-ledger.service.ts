import type { LedgerRow, RemovedEntry } from '@octo/shared';
import { Wire } from '../common/wire';
import { Range } from './portal.service';

/** The owner portal's cash ledger: every line, and removing a wrong entry. Implemented by PortalLedgerServiceImpl. */
export abstract class PortalLedgerService {
  /** Every ledger line in the range, optionally one site only (a supervisor sees only their own). */
  abstract rows(phone: string, r: Range, siteId?: string): Promise<Wire<LedgerRow[]>>;
  /**
   * The owner removes an entry (a bill saved twice, a wrong amount): its whole group is reversed,
   * as [Undo] in the chat does, with the reason kept. Site cash and reports update.
   */
  abstract remove(phone: string, groupId: string, reason: string): Promise<RemovedEntry>;
}
