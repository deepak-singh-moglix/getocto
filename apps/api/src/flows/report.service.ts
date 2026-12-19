import { Types } from 'mongoose';
import { Media } from '../schemas';

export interface SiteSummary {
  siteId: string;
  name: string;
  cash: number;
  upi: number;
  byCategory: { category: string; amount: number }[];
  wallets: { engineer: string; givenToday: number; spentToday: number; balance: number }[];
  materials: { text: string; dealer: string; status: string; at: string }[];
  /** Material paid for today with no delivery entry (e.g. a UPI tagged Material). */
  materialPaid: { amount: number; to: string; item: string }[];
  progress: { work: string[]; labour: string; photos: number } | null;
}

export interface DailySummary {
  companyName: string;
  ownerName: string;
  dateKey: string;
  dateLabel: string;
  generatedAt: Date;
  totals: { cash: number; upi: number; all: number };
  sites: SiteSummary[];
  pendingUpi: { amount: number; payee: string; utr: string; at: string }[];
  materialCounts: { VERIFIED: number; PENDING: number; DISPUTED: number };
  alerts: string[];
}

/** Flow D: builds the 7 PM "Malik Summary" (WhatsApp text + 1-page PDF). */
export abstract class ReportService {
  abstract build(companyId: Types.ObjectId, dateKey?: string): Promise<DailySummary>;
  abstract text(s: DailySummary): string;
  /** Renders the 1-page branded PDF and stores it as media. */
  abstract pdf(s: DailySummary, ownerPhone: string, companyId: Types.ObjectId): Promise<Media>;
}
