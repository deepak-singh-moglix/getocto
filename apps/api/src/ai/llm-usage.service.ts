import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import { istDateKey } from '../common/util';
import { Company, LlmCall, LlmPrompt, Site } from '../schemas';
import { ANY_COMPANY } from '../core/tenancy';

const TZ = 'Asia/Kolkata';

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

export interface UsageQuery {
  days?: string;
  companyId?: string;
}

export interface CallsQuery extends UsageQuery {
  page?: string;
  model?: string;
  status?: string;
  kind?: string;
}

/** Admin portal "AI usage": what the language models cost, on what, and for whom. */
@Injectable()
export class LlmUsageService {
  constructor(
    @InjectModel('LlmCall') private readonly calls: Model<LlmCall>,
    @InjectModel('LlmPrompt') private readonly prompts: Model<LlmPrompt>,
    @InjectModel('Company') private readonly companies: Model<Company>,
    @InjectModel('Site') private readonly sites: Model<Site>,
  ) {}

  async summary(q: UsageQuery) {
    const today = istDateKey();
    const dayStart = new Date(`${today}T00:00:00+05:30`);
    const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00+05:30`);
    const range = this.range(q);
    const scope = q.companyId && Types.ObjectId.isValid(q.companyId) ? { 'who.companyId': new Types.ObjectId(q.companyId) } : {};
    const match = { ...scope, ...range };

    const [allTime, month, day, period, byModel, byKind, byPurpose, byCompany, byDay, top, rates] = await Promise.all([
      this.total(scope),
      this.total({ ...scope, createdAt: { $gte: monthStart } }),
      this.total({ ...scope, createdAt: { $gte: dayStart } }),
      this.total(match),
      this.group(match, { provider: '$provider', model: '$model' }),
      this.group(match, '$inputKind'),
      this.group(match, '$purpose'),
      this.group(match, '$who.companyId'),
      this.group(match, { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, { _id: 1 }),
      this.calls
        .find(
          { ...match, status: 'ok' },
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
        .limit(20)
        .lean(),
      this.calls
        .findOne({ cost: { $ne: null } }, { cost: 1 })
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const names = await this.companyNames([...byCompany.map((g) => g._id), ...top.map((t) => t.who?.companyId)]);
    const perCall = (g: any) => (g.calls ? g.costUsd / g.calls : 0);
    return {
      days: q.days ?? '30',
      allTime,
      month,
      today: day,
      period: { ...period, perCallUsd: perCall(period), perCallInr: period.calls ? period.costInr / period.calls : 0 },
      byModel: byModel.map((g) => ({ ...g, provider: g._id?.provider, model: g._id?.model, perCallUsd: perCall(g) })),
      byKind: byKind.map((g) => ({ ...g, kind: g._id, perCallUsd: perCall(g) })),
      byPurpose: byPurpose.map((g) => ({ ...g, purpose: g._id })),
      byCompany: byCompany.map((g) => ({ ...g, companyId: g._id, company: g._id ? (names.get(String(g._id)) ?? 'Deleted company') : 'No company' })),
      byDay: byDay.map((g) => ({ day: g._id, calls: g.calls, costUsd: g.costUsd, costInr: g.costInr, totalTokens: g.totalTokens })),
      top: top.map((t) => ({ ...t, company: t.who?.companyId ? (names.get(String(t.who.companyId)) ?? null) : null })),
      rates: rates?.cost?.rates ?? null,
    };
  }

  /** One page of calls, newest first, without the big fields. */
  async list(q: CallsQuery) {
    const page = Math.max(1, Number(q.page) || 1);
    const size = 50;
    const match: Record<string, unknown> = { ...this.range(q) };
    if (q.companyId && Types.ObjectId.isValid(q.companyId)) match['who.companyId'] = new Types.ObjectId(q.companyId);
    if (q.model) match.model = q.model;
    if (q.status === 'ok' || q.status === 'error') match.status = q.status;
    if (q.kind) match.inputKind = q.kind;
    const [items, total] = await Promise.all([
      this.calls
        .find(match, { raw: 0, 'input.userPrompt': 0, 'output.text': 0, 'output.parsed': 0 })
        .sort({ createdAt: -1 })
        .skip((page - 1) * size)
        .limit(size)
        .lean(),
      this.calls.countDocuments(match),
    ]);
    const names = await this.companyNames(items.map((i) => i.who?.companyId));
    return { page, size, total, items: items.map((i) => ({ ...i, company: i.who?.companyId ? (names.get(String(i.who.companyId)) ?? null) : null })) };
  }

  /** Everything about one call, with the system prompt it used. */
  async detail(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException();
    const call = await this.calls.findById(id).lean();
    if (!call) throw new NotFoundException();
    const [prompt, names, site] = await Promise.all([
      this.prompts.findOne({ version: call.input?.promptVersion }).lean(),
      this.companyNames([call.who?.companyId]),
      call.who?.siteId ? this.sites.findById(call.who.siteId, { name: 1 }).setOptions(ANY_COMPANY).lean() : null,
    ]);
    return {
      ...call,
      company: call.who?.companyId ? (names.get(String(call.who.companyId)) ?? null) : null,
      site: site?.name ?? null,
      systemPrompt: prompt?.text ?? null,
    };
  }

  private range(q: UsageQuery) {
    if (q.days === 'all') return {};
    const days = Math.min(3650, Math.max(1, Number(q.days) || 30));
    const from = new Date(`${istDateKey(new Date(Date.now() - (days - 1) * 864e5))}T00:00:00+05:30`);
    return { createdAt: { $gte: from } };
  }

  private async total(match: Record<string, unknown>) {
    const [g] = await this.calls.aggregate([{ $match: match }, { $group: { _id: null, ...SUMS } }]);
    const zero = {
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
    const { _id, ...rest } = g ?? { _id: null, ...zero };
    return rest as typeof zero;
  }

  private group(match: Record<string, unknown>, by: unknown, sort: Record<string, 1 | -1> = { costUsd: -1, calls: -1 }) {
    const pipeline: PipelineStage[] = [{ $match: match }, { $group: { _id: by, ...SUMS } } as PipelineStage, { $sort: sort }];
    return this.calls.aggregate(pipeline);
  }

  private async companyNames(ids: unknown[]) {
    const valid = [...new Set(ids.filter(Boolean).map(String))].filter((s) => Types.ObjectId.isValid(s));
    const list = valid.length ? await this.companies.find({ _id: { $in: valid } }, { name: 1 }).lean() : [];
    return new Map(list.map((c) => [String(c._id), c.name]));
  }
}
