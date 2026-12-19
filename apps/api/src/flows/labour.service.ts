import { Types } from 'mongoose';
import { Site, Worker } from '../schemas';

/** Hafta settlements are written with this item label, so they are not counted as kharchi. */
export const HAFTA_ITEM = 'Hafta settlement';

/** What one worker earned and was paid between two instants. */
export interface WorkerTally {
  days: number;
  gross: number;
  kharchi: number;
  kharchiCount: number;
  settled: number;
  net: number;
  from: Date | null;
  to: Date | null;
}

/** Daily-wage workers: who works where, and haazri days × rate against advances and hafta paid. */
export abstract class LabourService {
  /** Names of the company's workers (for the AI's name list). */
  abstract workerNames(companyId: Types.ObjectId): Promise<string[]>;
  /** Active workers of a site, by name. */
  abstract siteWorkers(site: Pick<Site, '_id' | 'companyId'>): Promise<Worker[]>;
  /** Haazri days, kharchi (advances) and hafta already paid for one worker between two instants (to exclusive). */
  abstract tally(companyId: Types.ObjectId, worker: Pick<Worker, '_id' | 'name' | 'dailyRate'>, from: Date | null, to: Date | null): Promise<WorkerTally>;
}
