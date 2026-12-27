import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage } from 'mongoose';
import { LlmCall } from '../schemas';
import { BaseRepository } from './base.repository';
import { oid, plain } from './record';

const TZ = 'Asia/Kolkata';

/** Which model calls to count. Unset fields don't filter. LLM calls are platform data: no company guard. */
export interface CallFilter {
  /** Calls made for this company (`who.companyId`). */
  companyId?: string;
  since?: Date;
  model?: string;
  status?: 'ok' | 'error' | 'fixed';
  kind?: string;
}

/** Money and token totals of a set of calls. */
export interface CallTotals {
  calls: number;
  errors: number;
  inputTokens: number;
  audioTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUsd: number;
  costInr: number;
  unpriced: number;
  avgLatencyMs: number;
}

/** What to break the totals down by. */
export type CallGroup = 'model' | 'kind' | 'purpose' | 'company' | 'day';

/** Sums every money and token field of a set of calls. */
const SUMS = {
  calls: { $sum: 1 },
  errors: { $sum: { $cond: [{ $eq: ['$status', 'error'] }, 1, 0] } },
  inputTokens: { $sum: { $ifNull: ['$usage.inputTokens', 0] } },
  audioTokens: { $sum: { $ifNull: ['$usage.inputByType.audio', 0] } },
  outputTokens: { $sum: { $ifNull: ['$usage.outputTokens', 0] } },
  thinkingTokens: { $sum: { $ifNull: ['$usage.thinkingTokens', 0] } },
  totalTokens: { $sum: { $ifNull: ['$usage.totalTokens', 0] } },
  costUsd: { $sum: { $ifNull: ['$cost.total', 0] } },
  costInr: { $sum: { $ifNull: ['$cost.totalInr', 0] } },
  unpriced: { $sum: { $cond: [{ $eq: ['$cost.priced', false] }, 1, 0] } },
  avgLatencyMs: { $avg: '$latencyMs' },
};

const ZERO: CallTotals = {
  calls: 0,
  errors: 0,
  inputTokens: 0,
  audioTokens: 0,
  outputTokens: 0,
  thinkingTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  costInr: 0,
  unpriced: 0,
  avgLatencyMs: 0,
};

const GROUP_BY: Record<CallGroup, unknown> = {
  model: { provider: '$provider', model: '$model' },
  kind: '$inputKind',
  purpose: '$purpose',
  company: '$who.companyId',
  day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } },
};

/** Every language-model call: what was asked, what came back, tokens and cost (admin "AI usage"). */
@Injectable()
export class LlmCallRepository extends BaseRepository<LlmCall> {
  constructor(@InjectModel('LlmCall') model: Model<LlmCall>) {
    super(model);
  }

  private match(f: CallFilter): Record<string, unknown> {
    const m: Record<string, unknown> = {};
    if (f.companyId) m['who.companyId'] = oid(f.companyId);
    if (f.since) m.createdAt = { $gte: f.since };
    if (f.model) m.model = f.model;
    if (f.status) m.status = f.status;
    if (f.kind) m.inputKind = f.kind;
    return m;
  }

  async totals(f: CallFilter): Promise<CallTotals> {
    const [g] = await this.model.aggregate([{ $match: this.match(f) }, { $group: { _id: null, ...SUMS } }]);
    if (!g) return { ...ZERO };
    const { _id, ...rest } = g;
    return rest as CallTotals;
  }

  /** Totals per model, input kind, purpose, company or IST day (days oldest first, others costliest first). */
  async groupBy(f: CallFilter, by: CallGroup): Promise<(CallTotals & { key: any })[]> {
    const sort: Record<string, 1 | -1> = by === 'day' ? { _id: 1 } : { costUsd: -1, calls: -1 };
    const pipeline: PipelineStage[] = [{ $match: this.match(f) }, { $group: { _id: GROUP_BY[by], ...SUMS } } as PipelineStage, { $sort: sort }];
    const rows = await this.model.aggregate<CallTotals & { _id: unknown }>(pipeline);
    return rows.map(({ _id, ...r }) => ({ key: plain(_id), ...r }));
  }

  /** The costliest successful calls, without the big fields. */
  costliest(f: CallFilter, limit = 20) {
    return this.many(
      this.model
        .find(
          { ...this.match(f), status: { $in: ['ok', 'fixed'] } },
          {
            provider: 1,
            model: 1,
            inputKind: 1,
            purpose: 1,
            hint: 1,
            usage: 1,
            cost: 1,
            who: 1,
            createdAt: 1,
            'input.text': 1,
            latencyMs: 1,
            attempt: 1,
            status: 1,
            error: 1,
          },
        )
        .sort({ 'cost.total': -1 })
        .limit(limit)
        .lean(),
    );
  }

  /** The price list the latest priced call used. */
  async latestRates() {
    const c = await this.model
      .findOne({ cost: { $ne: null } }, { cost: 1 })
      .sort({ createdAt: -1 })
      .lean();
    return c?.cost?.rates ?? null;
  }

  /** One page of calls, newest first, without the big fields. */
  page(f: CallFilter, page: number, size: number) {
    return this.many(
      this.model
        .find(this.match(f), { raw: 0, 'input.userPrompt': 0, 'output.text': 0, 'output.parsed': 0 })
        .sort({ createdAt: -1 })
        .skip((page - 1) * size)
        .limit(size)
        .lean(),
    );
  }

  count(f: CallFilter) {
    return this.model.countDocuments(this.match(f));
  }

  byId(id: string) {
    return this.one(this.model.findById(id).lean());
  }

  /** Drops the raw provider bodies of calls older than `before`; returns how many. */
  async clearRawBefore(before: Date): Promise<number> {
    const r = await this.model.updateMany({ createdAt: { $lt: before }, raw: { $ne: null } }, { $set: { raw: null } });
    return r.modifiedCount;
  }
}
