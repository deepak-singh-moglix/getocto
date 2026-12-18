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
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>AI usage</h1>
          <p>Every call to a language model: tokens, cost and who it was for. Costs are estimates from the prices set on the server.</p>
        </div>
        <div class="o-actions">
          <div class="o-seg">
            @for (d of ranges; track d.id) {
              <button [class.on]="days() === d.id" (click)="setDays(d.id)">{{ d.label }}</button>
            }
          </div>
          <button class="o-btn" (click)="load()"><octo-icon name="refresh" [size]="16" /> Refresh</button>
        </div>
      </div>

      @if (s(); as s) {
        <div class="o-grid kpi">
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="rupee" [size]="16" /> Spent so far</span>
            <span class="value">{{ inr(s.allTime.costInr) }}</span>
            <span class="foot">{{ usd(s.allTime.costUsd) }} · {{ n(s.allTime.calls) }} calls since tracking began</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="calendar" [size]="16" /> This month</span>
            <span class="value">{{ inr(s.month.costInr) }}</span>
            <span class="foot">{{ usd(s.month.costUsd) }} · {{ n(s.month.calls) }} calls</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="clock" [size]="16" /> Today</span>
            <span class="value">{{ inr(s.today.costInr) }}</span>
            <span class="foot">{{ usd(s.today.costUsd) }} · {{ n(s.today.calls) }} calls</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="chat" [size]="16" /> Per call</span>
            <span class="value">{{ inr(s.period.perCallInr) }}</span>
            <span class="foot">average, {{ rangeLabel() }}</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="cpu" [size]="16" /> Tokens</span>
            <span class="value">{{ compact(s.period.totalTokens) }}</span>
            <span class="foot"
              >{{ compact(s.period.inputTokens) }} in · {{ compact(s.period.outputTokens) }} out · {{ compact(s.period.thinkingTokens) }} thinking</span
            >
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="alert" [size]="16" /> Failed calls</span>
            <span class="value" [class.warn]="s.period.errors > 0"
              >{{ s.period.errors }}<small> / {{ n(s.period.calls) }}</small></span
            >
            <span class="foot">{{ pct(s.period.errors, s.period.calls) }} · avg {{ secs(s.period.avgLatencyMs) }} per call</span>
          </div>
        </div>

        @if (s.period.unpriced) {
          <div class="o-card note">
            <octo-icon name="alert" [size]="18" />
            <p>
              <b>{{ n(s.period.unpriced) }} calls show ₹0</b> because the text gateway has no price set. Add <code>LLM_PRICE_GATEWAY_INPUT_PER_M</code> and
              <code>LLM_PRICE_GATEWAY_OUTPUT_PER_M</code> (USD per million tokens) to the server's .env and restart. Old calls keep ₹0; new ones are priced.
            </p>
          </div>
        }

        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="activity" [size]="17" />
            <h3>Spend per day</h3>
            <span class="o-sub">{{ rangeLabel() }}, in ₹</span>
          </div>
          <div class="o-card-body">
            @if (s.period.calls) {
              <octo-bars [labels]="dayLabels()" [series]="[{ name: 'Spend ₹', color: '#6366f1', values: dayValues() }]" [height]="160" [sparse]="true" />
            } @else {
              <div class="o-empty sm">
                <octo-icon name="cpu" [size]="22" />
                <p>No AI calls in this period.</p>
              </div>
            }
          </div>
        </section>

        <div class="o-grid two">
          <section class="o-card">
            <div class="o-card-head">
              <octo-icon name="cpu" [size]="17" />
              <h3>By model</h3>
            </div>
            <div class="o-table-wrap">
              <table class="o-table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th class="num">Calls</th>
                    <th class="num">Tokens</th>
                    <th class="num">Thinking</th>
                    <th class="num">Per call</th>
                    <th class="num">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of s.byModel; track m.model + m.provider) {
                    <tr>
                      <td>
                        <b>{{ provider(m.provider) }}</b><span class="sub">{{ m.model }}</span>
                      </td>
                      <td class="num">
                        {{ n(m.calls) }}
                        @if (m.errors) {
                          <span class="sub bad">{{ m.errors }} failed</span>
                        }
                      </td>
                      <td class="num">{{ compact(m.totalTokens) }}</td>
                      <td class="num">{{ compact(m.thinkingTokens) }}</td>
                      <td class="num">{{ inr(m.perCallUsd * usdInr()) }}</td>
                      <td class="num">
                        <b>{{ inr(m.costInr) }}</b><span class="sub">{{ usd(m.costUsd) }}</span>
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="6" class="o-muted">No calls yet.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          <section class="o-card">
            <div class="o-card-head">
              <octo-icon name="filter" [size]="17" />
              <h3>By kind of message</h3>
            </div>
            <div class="o-table-wrap">
              <table class="o-table">
                <thead>
                  <tr>
                    <th>Kind</th>
                    <th class="num">Calls</th>
                    <th class="num">Audio tokens</th>
                    <th class="num">Per call</th>
                    <th class="num">Cost</th>
                    <th class="num">Share</th>
                  </tr>
                </thead>
                <tbody>
                  @for (k of s.byKind; track k.kind) {
                    <tr>
                      <td>
                        <b>{{ kind(k.kind) }}</b>
                      </td>
                      <td class="num">{{ n(k.calls) }}</td>
                      <td class="num">{{ compact(k.audioTokens) }}</td>
                      <td class="num">{{ inr(k.perCallUsd * usdInr()) }}</td>
                      <td class="num">
                        <b>{{ inr(k.costInr) }}</b>
                      </td>
                      <td class="num">{{ pct(k.costUsd, s.period.costUsd) }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="6" class="o-muted">No calls yet.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          <section class="o-card">
            <div class="o-card-head">
              <octo-icon name="building" [size]="17" />
              <h3>By customer</h3>
            </div>
            <div class="o-table-wrap">
              <table class="o-table">
                <thead>
                  <tr>
                    <th>Company</th>
                    <th class="num">Calls</th>
                    <th class="num">Tokens</th>
                    <th class="num">Cost</th>
                    <th class="num">Share</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of s.byCompany; track c.companyId) {
                    <tr class="click" (click)="filterCompany(c.companyId, c.company)">
                      <td>
                        <b>{{ c.company }}</b>
                      </td>
                      <td class="num">{{ n(c.calls) }}</td>
                      <td class="num">{{ compact(c.totalTokens) }}</td>
                      <td class="num">
                        <b>{{ inr(c.costInr) }}</b>
                      </td>
                      <td class="num">{{ pct(c.costUsd, s.period.costUsd) }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="5" class="o-muted">No calls yet.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          <section class="o-card">
            <div class="o-card-head">
              <octo-icon name="chat" [size]="17" />
              <h3>By purpose</h3>
            </div>
            <div class="o-table-wrap">
              <table class="o-table">
                <thead>
                  <tr>
                    <th>Purpose</th>
                    <th class="num">Calls</th>
                    <th class="num">Tokens</th>
                    <th class="num">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of s.byPurpose; track p.purpose) {
                    <tr>
                      <td>{{ purpose(p.purpose) }}</td>
                      <td class="num">{{ n(p.calls) }}</td>
                      <td class="num">{{ compact(p.totalTokens) }}</td>
                      <td class="num">
                        <b>{{ inr(p.costInr) }}</b>
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="4" class="o-muted">No calls yet.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="rupee" [size]="17" />
            <h3>Most expensive calls</h3>
            <span class="o-sub">{{ rangeLabel() }}</span>
          </div>
          <div class="o-table-wrap">
            <table class="o-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Company</th>
                  <th>Kind</th>
                  <th>Model</th>
                  <th class="num">Tokens</th>
                  <th class="num">Thinking</th>
                  <th class="num">Cost</th>
                </tr>
              </thead>
              <tbody>
                @for (c of s.top; track c._id) {
                  <tr class="click" (click)="open(c._id)">
                    <td class="nowrap">{{ when(c.createdAt) }}</td>
                    <td>
                      {{ c.company ?? '–' }}<span class="sub">{{ c.who.phone ? '+' + c.who.phone : '' }}</span>
                    </td>
                    <td>{{ kind(c.inputKind) }}</td>
                    <td>
                      {{ provider(c.provider) }}<span class="sub">{{ c.model }}</span>
                    </td>
                    <td class="num">{{ n(c.usage?.totalTokens ?? 0) }}</td>
                    <td class="num">{{ n(c.usage?.thinkingTokens ?? 0) }}</td>
                    <td class="num">
                      <b>{{ inr(c.cost?.totalInr ?? 0) }}</b>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="7" class="o-muted">No calls yet.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      } @else {
        <div class="o-skel" style="height:320px"></div>
      }

      <section class="o-card">
        <div class="o-card-head">
          <octo-icon name="database" [size]="17" />
          <h3>All calls</h3>
          <span class="o-sub">{{ calls()?.total ?? 0 }} in {{ rangeLabel() }}</span>
          <div class="o-right">
            @if (company(); as co) {
              <button class="o-btn sm" (click)="filterCompany(null, '')"><octo-icon name="x" [size]="14" /> {{ co.name }}</button>
            }
            <select class="o-select sm" [value]="status()" (change)="status.set(val($event)); loadCalls(1)" aria-label="Status">
              <option value="">Any status</option>
              <option value="ok">Succeeded</option>
              <option value="error">Failed</option>
            </select>
            <select class="o-select sm" [value]="kindF()" (change)="kindF.set(val($event)); loadCalls(1)" aria-label="Kind">
              <option value="">Any kind</option>
              <option value="text">Text</option>
              <option value="voice">Voice note</option>
              <option value="image">Photo</option>
            </select>
            <button class="o-btn sm" (click)="exportCsv()"><octo-icon name="download" [size]="14" /> CSV</button>
          </div>
        </div>
        <div class="o-table-wrap">
          <table class="o-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Company</th>
                <th>Kind</th>
                <th>Model</th>
                <th>Status</th>
                <th class="num">In</th>
                <th class="num">Out</th>
                <th class="num">Thinking</th>
                <th class="num">Time</th>
                <th class="num">Cost</th>
              </tr>
            </thead>
            <tbody>
              @for (c of calls()?.items ?? []; track c._id) {
                <tr class="click" (click)="open(c._id)">
                  <td class="nowrap">{{ when(c.createdAt) }}</td>
                  <td>
                    {{ c.company ?? '–' }}<span class="sub">{{ purpose(c.purpose) }}</span>
                  </td>
                  <td>{{ kind(c.inputKind) }}</td>
                  <td>
                    {{ provider(c.provider) }}<span class="sub">{{ c.model }}</span>
                  </td>
                  <td>
                    @if (c.status === 'ok') {
                      <span class="o-badge success">OK</span>
                    } @else {
                      <span class="o-badge danger">Failed</span>
                    }
                    @if (c.attempt > 1) {
                      <span class="sub">fallback #{{ c.attempt }}</span>
                    }
                  </td>
                  <td class="num">{{ n(c.usage?.inputTokens ?? 0) }}</td>
                  <td class="num">{{ n(c.usage?.outputTokens ?? 0) }}</td>
                  <td class="num">{{ n(c.usage?.thinkingTokens ?? 0) }}</td>
                  <td class="num">{{ secs(c.latencyMs) }}</td>
                  <td class="num">
                    <b>{{ inr(c.cost?.totalInr ?? 0) }}</b>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="10">
                    <div class="o-empty">
                      <octo-icon name="cpu" [size]="26" /><b>No calls</b>
                      <p>Calls appear here as soon as a message is read by an AI model.</p>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (calls(); as p) {
          @if (p.total > p.size) {
            <div class="pager">
              <button class="o-btn sm" [disabled]="p.page <= 1" (click)="loadCalls(p.page - 1)">← Newer</button>
              <span class="o-muted">Page {{ p.page }} of {{ pages() }}</span>
              <button class="o-btn sm" [disabled]="p.page >= pages()" (click)="loadCalls(p.page + 1)">Older →</button>
            </div>
          }
        }
      </section>
    </div>

    @if (detail(); as d) {
      <div class="o-modal-backdrop" (click)="detail.set(null)">
        <div class="o-modal call" (click)="$event.stopPropagation()" role="dialog" aria-label="AI call details">
          <div class="call-head">
            <h3>{{ kind(d.inputKind) }} · {{ provider(d.provider) }}</h3>
            <button class="o-btn sm icon" (click)="detail.set(null)" aria-label="Close"><octo-icon name="x" [size]="16" /></button>
          </div>
          <p>
            {{ when(d.createdAt) }} · {{ d.model }} · {{ secs(d.latencyMs) }}
            @if (d.attempt > 1) {
              · fallback #{{ d.attempt }}
            }
          </p>
          @if (d.status === 'error') {
            <div class="o-badge danger err">Failed{{ d.httpStatus ? ' (HTTP ' + d.httpStatus + ')' : '' }}: {{ d.error }}</div>
          }

          <div class="facts">
            <div>
              <span>Company</span><b>{{ d.company ?? '–' }}</b>
            </div>
            <div>
              <span>Site</span><b>{{ d.site ?? '–' }}</b>
            </div>
            <div>
              <span>From</span><b>{{ d.who.phone ? '+' + d.who.phone : '–' }} {{ d.who.role ? '(' + role(d.who.role) + ')' : '' }}</b>
            </div>
            <div>
              <span>Purpose</span><b>{{ purpose(d.purpose) }}</b>
            </div>
            @if (d.hint) {
              <div class="wide">
                <span>Asked for</span><b>{{ d.hint }}</b>
              </div>
            }
          </div>

          @if (d.usage; as u) {
            <div class="facts">
              <div>
                <span>Input tokens</span><b>{{ n(u.inputTokens) }}</b
                ><small
                  >text {{ n(u.inputByType.text) }} · audio {{ n(u.inputByType.audio) }} · image {{ n(u.inputByType.image) }}
                  @if (u.cachedTokens) {
                    · cached {{ n(u.cachedTokens) }}
                  }
                </small>
              </div>
              <div>
                <span>Output tokens</span><b>{{ n(u.outputTokens) }}</b>
              </div>
              <div>
                <span>Thinking tokens</span><b>{{ n(u.thinkingTokens) }}</b
                ><small>billed as output</small>
              </div>
              <div>
                <span>Total tokens</span><b>{{ n(u.totalTokens) }}</b>
              </div>
            </div>
          }
          @if (d.cost; as c) {
            <div class="facts">
              <div>
                <span>Input cost</span><b>{{ usd(c.input) }}</b>
              </div>
              <div>
                <span>Output cost</span><b>{{ usd(c.output) }}</b>
              </div>
              <div>
                <span>Total</span><b>{{ usd(c.total) }} · {{ inr(c.totalInr) }}</b>
              </div>
              <div>
                <span>Prices used</span
                ><small
                  >in \${{ c.rates.inputPerM }} · audio \${{ c.rates.audioInputPerM }} · out \${{ c.rates.outputPerM }} per million · $1 = ₹{{
                    c.rates.usdInr
                  }}</small
                >
              </div>
            </div>
          }

          @if (d.input.media.length) {
            <p class="o-muted small">
              Attached:
              @for (m of d.input.media; track $index) {
                {{ m.kind }} ({{ m.mimeType }}, {{ kb(m.bytes) }})
              }
            </p>
          }
          <h4>Message to the model</h4>
          <pre>{{ d.input.userPrompt }}</pre>
          <h4>Answer</h4>
          <pre>{{ pretty(d.output.text) }}</pre>
          <details>
            <summary>System prompt (version {{ d.input.promptVersion }})</summary>
            <pre>{{ d.systemPrompt ?? 'Not found' }}</pre>
          </details>
          <details>
            <summary>Raw request and response</summary>
            @if (d.raw) {
              <pre>{{ d.raw | json }}</pre>
            } @else {
              <p class="o-muted">Cleared after 180 days.</p>
            }
          </details>
        </div>
      </div>
    }
  `,
  styles: `
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .nowrap {
      white-space: nowrap;
    }
    .sub {
      display: block;
      color: var(--o-text-3);
      font-size: 12px;
      font-weight: 400;
    }
    .sub.bad {
      color: var(--o-danger-ink);
    }
    tr.click {
      cursor: pointer;
    }
    .value small {
      font-size: 15px;
      color: var(--o-text-3);
      font-weight: 500;
    }
    .value.warn {
      color: var(--o-warn-ink);
    }
    .note {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      padding: 14px 18px;
      border-left: 3px solid var(--o-warn-ink);
    }
    .note octo-icon {
      color: var(--o-warn-ink);
      flex: none;
      margin-top: 2px;
    }
    .note p {
      margin: 0;
      font-size: 13.5px;
      color: var(--o-text-2);
    }
    .note code {
      font-size: 12px;
      overflow-wrap: anywhere;
    }
    .o-card-body {
      padding: 16px 20px;
    }
    .o-select.sm,
    .o-btn.sm {
      min-height: 36px;
    }
    .pager {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      padding: 12px;
      flex-wrap: wrap;
    }
    .o-modal.call {
      width: min(860px, 100%);
      max-height: calc(100dvh - 48px);
      overflow: auto;
      gap: 10px;
    }
    .call-head {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .call-head h3 {
      flex: 1;
    }
    .err {
      white-space: normal;
      display: block;
      padding: 8px 12px;
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(170px, 100%), 1fr));
      gap: 10px;
      padding: 12px;
      border: 1px solid var(--o-border);
      border-radius: 12px;
    }
    .facts > div {
      display: grid;
      gap: 2px;
      min-width: 0;
    }
    .facts .wide {
      grid-column: 1 / -1;
    }
    .facts span {
      font-size: 11.5px;
      color: var(--o-text-3);
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .facts b {
      font-size: 14px;
      overflow-wrap: anywhere;
    }
    .facts small {
      font-size: 12px;
      color: var(--o-text-3);
    }
    h4 {
      margin: 8px 0 0;
      font-size: 13px;
      color: var(--o-text-2);
    }
    pre {
      margin: 0;
      padding: 12px;
      border-radius: 10px;
      background: var(--o-nav-hover);
      font-size: 12px;
      line-height: 1.5;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      max-height: 320px;
      overflow: auto;
    }
    details summary {
      cursor: pointer;
      font-size: 13px;
      color: var(--o-text-2);
      padding: 6px 0;
    }
    @media (max-width: 640px) {
      .o-modal-backdrop:has(.call) {
        padding: 0;
        place-items: end stretch;
      }
      .o-modal.call {
        border-radius: 18px 18px 0 0;
        max-height: 92dvh;
        padding: 18px;
      }
    }
  `,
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
