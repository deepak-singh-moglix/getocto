import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Store } from '../../store';
import { Icon } from '../../ui/icon';
import { dateTime, inr } from '../../ui/ui.service';
import { EmptyCompany } from './shared';

@Component({
  selector: 'octo-overview',
  imports: [Icon, RouterLink, EmptyCompany],
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>Today</h1>
          <p>{{ d()?.summary?.dateLabel ?? 'Today' }} · site spend, cash in hand and verifications across {{ store.company()?.name ?? 'your company' }}</p>
        </div>
        <div class="o-actions">
          @if (store.lastUpdated(); as t) {
            <span class="o-muted small">Updated {{ time(t) }}</span>
          }
          <button class="o-btn" (click)="store.loadDashboard()" [disabled]="store.dashboardLoading()"><octo-icon name="refresh" [size]="16" /> Refresh</button>
        </div>
      </div>

      @if (!store.companyId()) {
        <octo-empty-company />
      } @else if (d(); as d) {
        <div class="o-grid kpi">
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="rupee" [size]="16" /> Spend today</span>
            <span class="value">{{ inr(d.summary.totals.all) }}</span>
            <span class="foot">{{ d.summary.sites.length }} site{{ d.summary.sites.length === 1 ? '' : 's' }}</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="cash" [size]="16" /> Cash spend</span>
            <span class="value">{{ inr(d.summary.totals.cash) }}</span>
            <span class="foot">{{ pct(d.summary.totals.cash, d.summary.totals.all) }}% of today</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="card" [size]="16" /> UPI spend</span>
            <span class="value">{{ inr(d.summary.totals.upi) }}</span>
            <span class="foot">{{ d.summary.pendingUpi.length }} awaiting a tag</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="wallet" [size]="16" /> Cash with engineers</span>
            <span class="value" [class.neg]="cashInHand() < 0">{{ inr(cashInHand()) }}</span>
            <span class="foot">{{ d.wallets.length }} imprest wallet{{ d.wallets.length === 1 ? '' : 's' }}</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="truck" [size]="16" /> Deliveries</span>
            <span class="value">{{ d.summary.materialCounts.VERIFIED }}<small> verified</small></span>
            <span class="foot">{{ d.summary.materialCounts.PENDING }} pending · {{ d.summary.materialCounts.DISPUTED }} disputed</span>
          </div>
        </div>

        <div class="o-grid main-side">
          <div class="o-grid">
            @for (s of d.summary.sites; track s.siteId) {
              <section class="o-card">
                <div class="o-card-head">
                  <octo-icon name="building" [size]="17" />
                  <h3>{{ s.name }}</h3>
                  <span class="o-right"
                    ><b class="amt">{{ inr(s.cash + s.upi) }}</b></span
                  >
                </div>
                <div class="o-card-body site">
                  <div class="col">
                    <div class="mini-title">Spend by category</div>
                    @for (c of s.byCategory; track c.category) {
                      <div class="cat">
                        <span>{{ c.category }}</span>
                        <span class="amt">{{ inr(c.amount) }}</span>
                        <div class="o-bar"><span [style.width.%]="pct(c.amount, s.cash + s.upi)"></span></div>
                      </div>
                    } @empty {
                      <p class="o-muted small">No spend recorded today.</p>
                    }
                  </div>
                  <div class="col">
                    <div class="mini-title">Cash in hand</div>
                    @for (w of s.wallets; track w.engineer) {
                      <div class="wallet">
                        <span class="who"><octo-icon name="user" [size]="15" /> {{ w.engineer }}</span>
                        <span class="amt" [class.neg]="w.balance < 0">{{ inr(w.balance) }}</span>
                        <span class="o-muted small">+{{ inr(w.givenToday) }} given · −{{ inr(w.spentToday) }} spent today</span>
                      </div>
                    } @empty {
                      <p class="o-muted small">No imprest issued.</p>
                    }
                    <div class="mini-title">Progress</div>
                    @if (s.progress; as p) {
                      <p class="prog">{{ p.work.join('; ') || 'No work note' }}</p>
                      <div class="chips">
                        <span class="o-badge">{{ p.mistri ?? '–' }} mistri</span>
                        <span class="o-badge">{{ p.beldar ?? '–' }} beldar</span>
                        <span class="o-badge">{{ p.photos }} photos</span>
                      </div>
                    } @else {
                      <p class="o-muted small">Not reported yet (asked at 6 PM).</p>
                    }
                  </div>
                </div>
              </section>
            } @empty {
              <div class="o-card">
                <div class="o-empty">
                  <octo-icon name="building" [size]="28" /><b>No sites yet</b>
                  <p>The owner adds sites from WhatsApp, e.g. "naya site Sector 57".</p>
                </div>
              </div>
            }
          </div>

          <div class="o-grid side">
            <section class="o-card">
              <div class="o-card-head">
                <h3>Needs attention</h3>
                <a class="o-right link" routerLink="../alerts">View all</a>
              </div>
              <div class="o-list">
                @for (a of d.alerts.slice(0, 5); track a._id) {
                  <div class="alert">
                    <span class="o-badge" [class.danger]="a.kind !== 'RATE_SPIKE'" [class.warn]="a.kind === 'RATE_SPIKE'">{{ alertLabel(a.kind) }}</span>
                    <span class="msg">{{ clean(a.message) }}</span>
                    <span class="o-muted small">{{ dt(a.createdAt) }}</span>
                  </div>
                } @empty {
                  <div class="o-empty">
                    <octo-icon name="check" [size]="26" /><b>All clear</b>
                    <p>No duplicate bills, rate spikes or disputes.</p>
                  </div>
                }
              </div>
            </section>

            <section class="o-card">
              <div class="o-card-head">
                <h3>Recent ledger activity</h3>
                <a class="o-right link" routerLink="../ledger">Open ledger</a>
              </div>
              <div class="o-list">
                @for (e of d.entries.slice(0, 6); track e._id) {
                  <div class="act" [class.struck]="e.status === 'REVERSED'">
                    <span class="o-badge" [class.info]="e.kind === 'IMPREST'" [class.primary]="e.kind !== 'IMPREST'">{{
                      e.kind === 'IMPREST' ? 'Imprest' : e.mode === 'UPI' ? 'UPI' : 'Cash'
                    }}</span>
                    <span class="msg"
                      >{{ e.item ?? 'To ' + e.holder }}<span class="o-muted small"> · {{ e.site }}</span></span
                    >
                    <span class="amt">{{ inr(e.amount) }}</span>
                  </div>
                } @empty {
                  <div class="o-empty"><p>No entries yet.</p></div>
                }
              </div>
            </section>
          </div>
        </div>
      } @else {
        <div class="o-grid kpi">
          @for (i of [1, 2, 3, 4, 5]; track i) {
            <div class="o-card o-kpi">
              <div class="o-skel" style="height:14px;width:60%"></div>
              <div class="o-skel" style="height:26px;width:80%"></div>
            </div>
          }
        </div>
        <div class="o-card"><div class="o-skel" style="height:240px;margin:16px"></div></div>
      }
    </div>
  `,
  styles: `
    .small {
      font-size: 12px;
    }
    .o-kpi small {
      font-size: 13px;
      font-weight: 500;
      color: var(--o-text-2);
    }
    .amt {
      font-variant-numeric: tabular-nums;
      font-weight: 600;
      white-space: nowrap;
    }
    .site {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 24px;
    }
    @media (max-width: 760px) {
      .site {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .col {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 10px;
      align-content: start;
      min-width: 0;
    }
    .mini-title {
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--o-text-3);
      font-weight: 600;
      margin-top: 2px;
    }
    .cat {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 4px 10px;
      font-size: 13.5px;
    }
    .cat .o-bar {
      grid-column: 1 / -1;
    }
    .wallet {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 2px 10px;
      font-size: 13.5px;
    }
    .wallet .o-muted {
      grid-column: 1 / -1;
    }
    .who {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .prog {
      margin: 0;
      font-size: 13.5px;
    }
    .chips {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .side {
      align-content: start;
    }
    .link {
      font-size: 12.5px;
      color: var(--o-primary);
      text-decoration: none;
      font-weight: 600;
    }
    .link:hover {
      text-decoration: underline;
    }
    .alert {
      display: grid;
      gap: 6px;
      justify-items: start;
      font-size: 13px;
    }
    .act {
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: 10px;
      align-items: center;
      font-size: 13.5px;
    }
    .act .msg {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .act.struck .amt {
      text-decoration: line-through;
      color: var(--o-text-3);
    }
  `,
})
export class OverviewPage {
  readonly store = inject(Store);
  readonly d = computed(() => this.store.dashboard());
  readonly inr = inr;
  readonly dt = dateTime;
  readonly cashInHand = computed(() => (this.d()?.wallets ?? []).reduce((a: number, w: any) => a + (w.balance ?? 0), 0));

  pct(part: number, whole: number) {
    return whole ? Math.round((part / whole) * 100) : 0;
  }
  time(d: Date) {
    return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
  }
  clean(s: string) {
    return s.replace(/\*/g, '');
  }
  alertLabel(kind: string) {
    return (
      ({ DUPLICATE_BILL: 'Duplicate bill', DUPLICATE_UTR: 'Duplicate UTR', RATE_SPIKE: 'Rate spike', DISPUTE: 'Dispute' } as Record<string, string>)[kind] ??
      kind
    );
  }
}
