import { Injectable, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { istDateKey } from '../common/util';
import { Company, LlmCall, LlmPrompt, Site } from '../schemas';
import { CallFilter, CompanyRepository, LlmCallRepository, LlmPromptRepository, SiteRepository } from '../repositories';
import { CallsQuery, LlmUsageService, UsageQuery } from './llm-usage.service';

/** Admin portal "AI usage": what the language models cost, on what, and for whom. */
@Injectable()
export class LlmUsageServiceImpl implements LlmUsageService {
  constructor(
    private readonly calls: LlmCallRepository,
    private readonly prompts: LlmPromptRepository,
    private readonly companies: CompanyRepository,
    private readonly sites: SiteRepository,
  ) {}

  async summary(q: UsageQuery) {
    const today = istDateKey();
    const dayStart = new Date(`${today}T00:00:00+05:30`);
    const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00+05:30`);
    const scope: CallFilter = q.companyId && Types.ObjectId.isValid(q.companyId) ? { companyId: new Types.ObjectId(q.companyId) } : {};
    const match: CallFilter = { ...scope, since: this.since(q) };

    const [allTime, month, day, period, byModel, byKind, byPurpose, byCompany, byDay, top, rates] = await Promise.all([
      this.calls.totals(scope),
      this.calls.totals({ ...scope, since: monthStart }),
      this.calls.totals({ ...scope, since: dayStart }),
      this.calls.totals(match),
      this.calls.groupBy(match, 'model'),
      this.calls.groupBy(match, 'kind'),
      this.calls.groupBy(match, 'purpose'),
      this.calls.groupBy(match, 'company'),
      this.calls.groupBy(match, 'day'),
      this.calls.costliest(match),
      this.calls.latestRates(),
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
      rates,
    };
  }

  /** One page of calls, newest first, without the big fields. */
  async list(q: CallsQuery) {
    const page = Math.max(1, Number(q.page) || 1);
    const size = 50;
    const match: CallFilter = { since: this.since(q) };
    if (q.companyId && Types.ObjectId.isValid(q.companyId)) match.companyId = new Types.ObjectId(q.companyId);
    if (q.model) match.model = q.model;
    if (q.status === 'ok' || q.status === 'error') match.status = q.status;
    if (q.kind) match.kind = q.kind;
    const [items, total] = await Promise.all([this.calls.page(match, page, size), this.calls.count(match)]);
    const names = await this.companyNames(items.map((i) => i.who?.companyId));
    return { page, size, total, items: items.map((i) => ({ ...i, company: i.who?.companyId ? (names.get(String(i.who.companyId)) ?? null) : null })) };
  }

  /** Everything about one call, with the system prompt it used. */
  async detail(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException();
    const call = await this.calls.byId(id);
    if (!call) throw new NotFoundException();
    const [prompt, names, site] = await Promise.all([
      this.prompts.byVersion(call.input?.promptVersion),
      this.companyNames([call.who?.companyId]),
      call.who?.siteId ? this.sites.nameAnyCompany(call.who.siteId) : null,
    ]);
    return {
      ...call,
      company: call.who?.companyId ? (names.get(String(call.who.companyId)) ?? null) : null,
      site: site?.name ?? null,
      systemPrompt: prompt?.text ?? null,
    };
  }

  /** Start of the asked range (last N IST days), or undefined for all time. */
  private since(q: UsageQuery): Date | undefined {
    if (q.days === 'all') return undefined;
    const days = Math.min(3650, Math.max(1, Number(q.days) || 30));
    return new Date(`${istDateKey(new Date(Date.now() - (days - 1) * 864e5))}T00:00:00+05:30`);
  }

  private async companyNames(ids: unknown[]) {
    const valid = [...new Set(ids.filter(Boolean).map(String))].filter((s) => Types.ObjectId.isValid(s));
    const list = valid.length ? await this.companies.names(valid) : [];
    return new Map(list.map((c) => [String(c._id), c.name]));
  }
}
