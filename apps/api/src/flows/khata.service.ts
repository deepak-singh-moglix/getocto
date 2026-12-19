import { Types } from 'mongoose';
import { Dealer } from '../schemas';

export interface KhataRow {
  at: Date;
  kind: 'BILL' | 'PAYMENT';
  what: string;
  site?: string;
  bill: number | null;
  paid: number;
  balance: number;
}

export interface Khata {
  dealer: { id: string; name: string; phone?: string | null };
  company: string;
  rows: KhataRow[];
  billed: number;
  paid: number;
  due: number;
  /** Verified deliveries with no bill amount yet. */
  unpriced: number;
  /** Deliveries the dealer has not confirmed yet (not in the khata). */
  pending: number;
}

/**
 * A dealer's khata (statement): verified challans bill the dealer, money paid to them (cash
 * entries naming them, UPI to them) pays it off. Used by the chat, the dashboards and the
 * public khata page.
 */
export abstract class KhataService {
  /** The company's dealer whose name is closest to `name`, or null. */
  abstract findDealer(companyId: Types.ObjectId, name: string | null | undefined): Promise<Dealer | null>;
  abstract build(dealer: Dealer): Promise<Khata>;
  /** A link the owner forwards to the dealer: opens the khata page, no login. 30 days. */
  abstract link(dealerId: string): string;
  /** Public page data for a signed khata link. */
  abstract forLink(token: string): Promise<Khata | null>;
}
