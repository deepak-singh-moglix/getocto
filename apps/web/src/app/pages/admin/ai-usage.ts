import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { JsonPipe } from '@angular/common';
import { Icon } from '../../ui/icon';
import { downloadCsv } from '../../ui/ui.service';
import { AdminApi, ago, Bars, compactInr } from './biz';
import type {
  AiCallDetail as CallDetail,
  AiCallPage as Page,
  AiCallRow as CallRow,
  AiCost as Cost,
  AiSums as Sums,
  AiTokenUsage as Usage,
  AiUsageSummary as Summary,
} from '@octo/shared';

const KIND: Record<string, string> = { voice: 'Voice note', image: 'Photo', text: 'Text' };
const PURPOSE: Record<string, string> = {
  message: 'Chat message',
  group_message: 'Group message',
  awaiting: 'Answer to a question',
  dealer_note: 'Dealer note',
  trade_message: 'Subcontractor message',
};
const PROVIDER: Record<string, string> = { gemini: 'Gemini', gateway: 'Text gateway' };

/** What the language models cost: totals, breakdowns and every call (admin only). */
@Component({
  selector: 'octo-ai-usage',
  imports: [Icon, Bars, JsonPipe],
  templateUrl: './ai-usage.html',
  styleUrl: './ai-usage.scss',
})
export class AiUsagePage implements OnInit {
  private readonly api = inject(AdminApi);
  readonly s = signal<Summary | null>(null);
  readonly calls = signal<Page | null>(null);
  readonly detail = signal<CallDetail | null>(null);
  readonly days = signal('30');
  readonly status = signal('');
  readonly kindF = signal('');
  readonly company = signal<{ id: string; name: string } | null>(null);
  readonly ranges = [
    { id: '1', label: 'Today' },
    { id: '7', label: '7 days' },
    { id: '30', label: '30 days' },
    { id: '90', label: '90 days' },
    { id: 'all', label: 'All time' },
  ];
  readonly compact = (v: number) =>
    v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${(v / 1e3).toFixed(0)}k` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : String(Math.round(v));
  readonly n = (v: number) => Math.round(v).toLocaleString('en-IN');
  readonly kind = (k: string) => KIND[k] ?? k;
  readonly purpose = (p: string) => PURPOSE[p] ?? p;
  readonly provider = (p: string) => PROVIDER[p] ?? p;
  readonly role = (r: string) => r.charAt(0) + r.slice(1).toLowerCase();
  readonly usdInr = computed(() => this.s()?.rates?.usdInr ?? 85);
  readonly rangeLabel = computed(() => this.ranges.find((r) => r.id === this.days())?.label.toLowerCase() ?? '');
  readonly pages = computed(() => Math.max(1, Math.ceil((this.calls()?.total ?? 0) / (this.calls()?.size ?? 50))));

  /** Every day of the period (gaps filled with 0); "all time" shows the days that have calls. */
  private readonly series = computed(() => {
    const s = this.s();
    if (!s) return [];
    const map = new Map(s.byDay.map((d) => [d.day, d.costInr]));
    if (this.days() === 'all') return s.byDay.map((d) => ({ day: d.day, v: d.costInr }));
    const n = Number(this.days());
    const out: { day: string; v: number }[] = [];
    for (let i = n - 1; i >= 0; i--) {
      const key = new Date(Date.now() + 330 * 60_000 - i * 86_400_000).toISOString().slice(0, 10);
      out.push({ day: key, v: map.get(key) ?? 0 });
    }
    return out;
  });
  /** About 6 date labels whatever the period, so they stay readable on a phone. */
  readonly dayLabels = computed(() => {
    const s = this.series();
    const every = Math.max(1, Math.ceil(s.length / 6));
    const year = s.length > 300;
    return s.map((d, i) =>
      (s.length - 1 - i) % every === 0
        ? new Date(d.day + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(year ? { year: '2-digit' } : {}) })
        : '',
    );
  });
  readonly dayValues = computed(() => this.series().map((d) => Math.round(d.v * 100) / 100));

  ngOnInit() {
    this.load();
  }

  async load() {
    const co = this.company()?.id;
    this.s.set(await this.api.get<Summary>(`/ai-usage?days=${this.days()}${co ? `&companyId=${co}` : ''}`));
    await this.loadCalls(1);
  }

  async loadCalls(page: number) {
    const q = new URLSearchParams({ days: this.days(), page: String(page) });
    if (this.status()) q.set('status', this.status());
    if (this.kindF()) q.set('kind', this.kindF());
    if (this.company()) q.set('companyId', this.company()!.id);
    this.calls.set(await this.api.get<Page>(`/ai-calls?${q}`));
  }

  setDays(d: string) {
    this.days.set(d);
    this.load();
  }

  filterCompany(id: string | null, name: string) {
    this.company.set(id ? { id, name } : null);
    this.load();
  }

  async open(id: string) {
    this.detail.set(await this.api.get<CallDetail>(`/ai-calls/${id}`));
  }

  val(e: Event) {
    return (e.target as HTMLSelectElement).value;
  }

  /** ₹0.299 for tiny amounts, ₹12.40, then ₹1,234 and lakh/crore. */
  inr(v: number | null | undefined) {
    const x = v ?? 0;
    if (x === 0) return '₹0';
    if (x < 1) return `₹${x.toFixed(3)}`;
    if (x < 100) return `₹${x.toFixed(2)}`;
    return compactInr(x);
  }

  usd(v: number | null | undefined) {
    const x = v ?? 0;
    if (x === 0) return '$0';
    return `$${x < 0.01 ? x.toFixed(6) : x < 1 ? x.toFixed(4) : x.toFixed(2)}`;
  }

  pct(a: number, b: number) {
    return b ? `${Math.round((a / b) * 100)}%` : '–';
  }

  secs(ms: number | null | undefined) {
    return ms ? `${(ms / 1000).toFixed(1)}s` : '–';
  }

  kb(bytes: number) {
    return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  when(iso: string) {
    const d = new Date(iso);
    return Date.now() - d.getTime() < 86_400_000 ? ago(iso) : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }

  pretty(text: string | null | undefined) {
    if (!text) return '(no answer)';
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }

  async exportCsv() {
    const q = new URLSearchParams({ days: this.days() });
    if (this.company()) q.set('companyId', this.company()!.id);
    const rows: CallRow[] = [];
    for (let page = 1; page <= 200; page++) {
      q.set('page', String(page));
      const p = await this.api.get<Page>(`/ai-calls?${q}`);
      rows.push(...p.items);
      if (page * p.size >= p.total) break;
    }
    downloadCsv(
      `octo-ai-calls-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Time',
        'Company',
        'Phone',
        'Purpose',
        'Kind',
        'Provider',
        'Model',
        'Status',
        'Attempt',
        'Input tokens',
        'Audio tokens',
        'Output tokens',
        'Thinking tokens',
        'Total tokens',
        'Cost USD',
        'Cost INR',
        'Latency ms',
        'Error',
      ],
      rows.map((c) => [
        new Date(c.createdAt).toLocaleString('en-IN'),
        c.company ?? '',
        c.who.phone ? `+${c.who.phone}` : '',
        this.purpose(c.purpose),
        this.kind(c.inputKind),
        this.provider(c.provider),
        c.model,
        c.status,
        c.attempt,
        c.usage?.inputTokens ?? 0,
        c.usage?.inputByType.audio ?? 0,
        c.usage?.outputTokens ?? 0,
        c.usage?.thinkingTokens ?? 0,
        c.usage?.totalTokens ?? 0,
        c.cost?.total ?? 0,
        c.cost?.totalInr ?? 0,
        c.latencyMs,
        c.error ?? '',
      ]),
    );
  }
}
