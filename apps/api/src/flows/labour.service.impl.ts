import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { istDateKey, normName } from '../common/util';
import { DirectoryService, escapeRe } from '../core/directory.service';
import { Site, Worker } from '../schemas';
import { AttendanceRepository, LedgerEntryRepository, WorkerRepository } from '../repositories';
import { HAFTA_ITEM, LabourService, WorkerTally } from './labour.service';

@Injectable()
export class LabourServiceImpl implements LabourService {
  constructor(
    private readonly workers: WorkerRepository,
    private readonly attendance: AttendanceRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly dir: DirectoryService,
  ) {}

  async workerNames(companyId: Types.ObjectId) {
    return (await this.workers.names(companyId)).map((w) => w.name);
  }

  siteWorkers(site: Pick<Site, '_id' | 'companyId'>) {
    return this.workers.onSite(site.companyId, site._id);
  }

  async tally(companyId: Types.ObjectId, worker: Pick<Worker, '_id' | 'name' | 'dailyRate'>, from: Date | null, to: Date | null): Promise<WorkerTally> {
    const keys = (d: Date | null) => (d ? istDateKey(d) : null);
    const fromKey = keys(from);
    const toKey = to ? istDateKey(new Date(to.getTime() - 1)) : istDateKey();
    const days = await this.attendance.daysPresent(companyId, worker._id, toKey, fromKey);
    const first = normName(worker.name).split(' ')[0];
    const re = new RegExp(`(^|[^a-z])${escapeRe(first)}`, 'i');
    const all = await this.entries.search(companyId, { kind: 'EXPENSE', naming: { re, inItem: false }, from, to });
    // "Raju Plumber" (a trade) or "Raju Kumar" (another worker) are not this Raju.
    const others = [
      ...(await this.dir.companyTrades(companyId)).map((t) => t.name),
      ...(await this.workers.othersThan(companyId, worker._id)).map((w) => w.name),
    ]
      .map(normName)
      .filter((n) => n !== normName(worker.name));
    const paidRows = all.filter((e) => !others.includes(normName(e.paidTo ?? '')) && !/^Trade payout/.test(e.item ?? ''));
    const kharchi = paidRows.filter((e) => e.item !== HAFTA_ITEM);
    const settled = paidRows.filter((e) => e.item === HAFTA_ITEM);
    const gross = days * worker.dailyRate;
    const kharchiSum = kharchi.reduce((a, b) => a + b.amount, 0);
    const settledSum = settled.reduce((a, b) => a + b.amount, 0);
    return {
      days,
      gross,
      kharchi: kharchiSum,
      kharchiCount: new Set(kharchi.map((k) => k.groupId)).size,
      settled: settledSum,
      net: gross - kharchiSum - settledSum,
      from,
      to,
    };
  }
}
