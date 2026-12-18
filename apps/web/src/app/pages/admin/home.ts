import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../../ui/icon';
import { inr } from '../../ui/ui.service';
import { AdminApi, ago, Bars, compactInr, LEAD_LABEL, LEAD_STATUSES, LEAD_TONE, LeadStatus, shortDate } from './biz';
import type { PlatformStats as Stats } from '@octo/shared';

/** OCTO team home: pipeline, customers, usage and what changed recently. */
@Component({
  selector: 'octo-biz-home',
  imports: [Icon, RouterLink, Bars],
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>OCTO business</h1>
          <p>Leads, customers and how actively they use OCTO.</p>
        </div>
        <div class="o-actions">
          @if (s(); as s) {
            <span class="o-muted small">Updated {{ ago(s.generatedAt) }}</span>
          }
          <button class="o-btn" (click)="load()"><octo-icon name="refresh" [size]="16" /> Refresh</button>
        </div>
      </div>

      @if (s(); as s) {
        <div class="o-grid kpi">
          <a class="o-card o-kpi link" routerLink="/admin/leads">
            <span class="label"><octo-icon name="user" [size]="16" /> Leads</span>
            <span class="value">{{ s.leads.total }}</span>
            <span class="foot">{{ s.leads.thisWeek }} this week · {{ s.leads.open }} open</span>
          </a>
          <a class="o-card o-kpi link" routerLink="/admin/leads" [queryParams]="{ view: 'due' }">
            <span class="label"><octo-icon name="calendar" [size]="16" /> Follow-ups due</span>
            <span class="value" [class.warn]="s.leads.dueToday > 0">{{ s.leads.dueToday }}</span>
            <span class="foot">{{ s.leads.conversion == null ? 'No closed leads yet' : s.leads.conversion + '% of leads won' }}</span>
          </a>
          <a class="o-card o-kpi link" routerLink="/admin/customers">
            <span class="label"><octo-icon name="building" [size]="16" /> Customers</span>
            <span class="value">{{ s.customers.companies }}</span>
            <span class="foot">{{ s.customers.owners }} owner{{ s.customers.owners === 1 ? '' : 's' }} · {{ s.customers.newThisMonth }} new this month</span>
          </a>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="sprout" [size]="16" /> Sites</span>
            <span class="value">{{ s.customers.sites }}</span>
            <span class="foot">{{ s.customers.supervisors }} supervisors · {{ s.customers.dealers }} dealers · {{ s.customers.trades }} subcons</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="activity" [size]="16" /> Active customers</span>
            <span class="value"
              >{{ s.customers.active7d }}<small> / {{ s.customers.companies }}</small></span
            >
            <span class="foot">sent a message in the last 7 days</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="rupee" [size]="16" /> Money tracked</span>
            <span class="value">{{ compactInr(s.usage.spendMonth) }}</span>
            <span class="foot">this month · {{ compactInr(s.usage.spendAll) }} all time</span>
          </div>
        </div>

        <div class="o-grid main-side">
          <div class="o-grid">
            <section class="o-card">
              <div class="o-card-head">
                <octo-icon name="filter" [size]="17" />
                <h3>Sales pipeline</h3>
                <a class="o-right more" routerLink="/admin/leads">Open leads →</a>
              </div>
              <div class="o-card-body funnel">
                @for (st of statuses; track st) {
                  <a class="stage" routerLink="/admin/leads" [queryParams]="{ view: st }">
                    <span class="o-badge {{ tone[st] }}">{{ label[st] }}</span>
                    <div class="o-bar"><span [style.width.%]="pct(s.leads.byStatus[st], s.leads.total)"></span></div>
                    <b>{{ s.leads.byStatus[st] }}</b>
                  </a>
                }
              </div>
            </section>

            <section class="o-card">
              <div class="o-card-head">
                <octo-icon name="activity" [size]="17" />
                <h3>Last 12 weeks</h3>
              </div>
              <div class="o-card-body charts">
                <div>
                  <div class="mini-title">Leads and sign-ups</div>
                  <octo-bars
                    [labels]="weekLabels()"
                    [series]="[
                      { name: 'Leads', color: '#6366f1', values: col('leads') },
                      { name: 'Sign-ups', color: '#14b8a6', values: col('signups') },
                    ]"
                  />
                </div>
                <div>
                  <div class="mini-title">Messages from customers</div>
                  <octo-bars [labels]="weekLabels()" [series]="[{ name: 'Messages', color: '#25d366', values: col('messages') }]" />
                  <p class="o-muted small">{{ s.usage.messagesToday }} messages today · {{ s.usage.inbound7d }} received in 7 days</p>
                </div>
              </div>
            </section>
          </div>

          <div class="o-grid side">
            <section class="o-card">
              <div class="o-card-head">
                <octo-icon name="calendar" [size]="17" />
                <h3>Follow-ups due</h3>
              </div>
              <div class="o-list">
                @for (l of s.leads.due; track l.id) {
                  <a class="row" routerLink="/admin/leads" [queryParams]="{ open: l.id }">
                    <div>
                      <b>{{ l.name }}</b><span class="o-muted small">{{ l.company || '+' + l.phone }}</span>
                    </div>
                    <span class="o-badge warn">{{ shortDate(l.followUpAt) }}</span>
                  </a>
                } @empty {
                  <div class="o-empty sm">
                    <octo-icon name="check" [size]="22" />
                    <p>Nothing due today.</p>
                  </div>
                }
              </div>
            </section>

            <section class="o-card">
              <div class="o-card-head">
                <octo-icon name="clock" [size]="17" />
                <h3>Gone quiet</h3>
                <span class="o-sub">No message in 3+ days</span>
              </div>
              <div class="o-list">
                @for (c of s.quiet; track c.id) {
                  <a class="row" [routerLink]="['/admin/customers', c.id]">
                    <b>{{ c.name }}</b>
                    <span class="o-muted small">{{ c.lastActive ? ago(c.lastActive) : 'Never messaged' }}</span>
                  </a>
                } @empty {
                  <div class="o-empty sm">
                    <octo-icon name="check" [size]="22" />
                    <p>Every customer is active.</p>
                  </div>
                }
              </div>
            </section>

            <section class="o-card">
              <div class="o-card-head">
                <octo-icon name="bell" [size]="17" />
                <h3>Recent updates</h3>
              </div>
              <div class="o-list feed">
                @for (f of s.feed; track $index) {
                  <a class="row" [attr.href]="f.link ?? null" (click)="go($event, f.link)">
                    <span class="dot {{ f.kind.split(':')[0] }}"></span>
                    <div>
                      <span>{{ f.text }}</span><span class="o-muted small">{{ ago(f.at) }}</span>
                    </div>
                  </a>
                } @empty {
                  <div class="o-empty sm"><p>No activity yet.</p></div>
                }
              </div>
            </section>
          </div>
        </div>
      } @else if (error()) {
        <div class="o-card">
          <div class="o-empty">
            <octo-icon name="alert" [size]="26" /><b>Could not load</b>
            <p>{{ error() }}</p>
          </div>
        </div>
      } @else {
        <div class="o-grid kpi">
          @for (i of [1, 2, 3, 4]; track i) {
            <div class="o-card"><div class="o-skel" style="height:92px;margin:14px"></div></div>
          }
        </div>
      }
    </div>
  `,
  styles: `
    a.link {
      color: inherit;
      text-decoration: none;
      transition: transform 0.15s;
    }
    a.link:hover {
      transform: translateY(-2px);
    }
    .value.warn {
      color: var(--o-warn-ink);
    }
    .value small {
      font-size: 15px;
      color: var(--o-text-3);
      font-weight: 500;
    }
    .more {
      font-size: 12.5px;
      color: var(--o-primary-ink);
      text-decoration: none;
      font-weight: 600;
    }
    .funnel {
      display: grid;
      gap: 12px;
    }
    .stage {
      display: grid;
      grid-template-columns: 110px 1fr 36px;
      align-items: center;
      gap: 14px;
      color: inherit;
      text-decoration: none;
    }
    .stage b {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .charts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr));
      gap: 26px;
    }
    .mini-title {
      font-size: 12px;
      font-weight: 620;
      color: var(--o-text-2);
      margin-bottom: 10px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      color: inherit;
      text-decoration: none;
      cursor: pointer;
    }
    .row > div {
      display: grid;
      gap: 2px;
      min-width: 0;
    }
    .feed .row {
      justify-content: flex-start;
      align-items: flex-start;
    }
    .feed .row span:first-child {
      font-size: 13px;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      margin-top: 6px;
      flex: none;
      background: var(--o-primary);
    }
    .dot.signup {
      background: #14b8a6;
    }
    .dot.alert {
      background: var(--o-danger);
    }
    .dot.lead {
      background: #6366f1;
    }
    .o-empty.sm {
      padding: 18px;
    }
    .o-sub {
      margin-left: auto;
      font-size: 11.5px;
      color: var(--o-text-3);
    }
  `,
})
export class BizHomePage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly router = inject(Router);
  readonly s = signal<Stats | null>(null);
  readonly error = signal('');
  readonly statuses = LEAD_STATUSES;
  readonly label = LEAD_LABEL;
  readonly tone = LEAD_TONE;
  readonly ago = ago;
  readonly shortDate = shortDate;
  readonly inr = inr;
  readonly compactInr = compactInr;
  readonly weekLabels = computed(() => (this.s()?.series ?? []).map((w) => new Date(w.week).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })));

  ngOnInit() {
    this.load();
  }

  async load() {
    try {
      this.s.set(await this.api.get<Stats>('/platform/stats'));
      this.error.set('');
    } catch (e: any) {
      this.error.set(e?.message ?? 'Network error');
    }
  }

  col(k: 'leads' | 'signups' | 'messages') {
    return (this.s()?.series ?? []).map((w) => w[k]);
  }

  pct(n: number, total: number) {
    return total ? Math.round((n / total) * 100) : 0;
  }

  go(e: Event, link?: string) {
    // Let the router handle internal links without a page reload.
    if (!link) return;
    e.preventDefault();
    const [path, q] = link.split('?');
    this.router.navigate([path], { queryParams: Object.fromEntries(new URLSearchParams(q ?? '')) });
  }
}
