import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Store } from '../../store';
import { Icon } from '../../ui/icon';
import { downloadCsv, inr } from '../../ui/ui.service';
import { ALERT_LABEL } from './shared';
import { AdminApi, ago, Bars, compactInr, CustomerRow, daysSince, shortDate } from './biz';
import type { Customer } from '@octo/shared';

/** Every customer company: owner, size, activity and money tracked. */
@Component({
  selector: 'octo-customers',
  imports: [Icon, FormsModule, RouterLink],
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>Customers</h1>
          <p>Every company using OCTO: who owns it, how big it is and how active it is.</p>
        </div>
        <div class="o-actions">
          <input
            class="o-input"
            type="search"
            placeholder="Search company, owner, phone"
            [ngModel]="q()"
            (ngModelChange)="q.set($event)"
            aria-label="Search customers"
          />
          <button class="o-btn" (click)="exportCsv()"><octo-icon name="download" [size]="16" /> CSV</button>
        </div>
      </div>

      <div class="o-seg">
        @for (f of filters; track f.id) {
          <button [class.on]="filter() === f.id" (click)="filter.set(f.id)">
            {{ f.label }} <span class="n">{{ count(f.id) }}</span>
          </button>
        }
      </div>

      <section class="o-card">
        @if (rows(); as rows) {
          <div class="o-table-wrap">
            <table class="o-table">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Owner</th>
                  <th class="num">Sites</th>
                  <th>Team</th>
                  <th>Last active</th>
                  <th class="num">Msgs 7d</th>
                  <th class="num">Spend this month</th>
                  <th class="num">Alerts</th>
                  <th>Since</th>
                </tr>
              </thead>
              <tbody>
                @for (c of filtered(); track c.id) {
                  <tr class="click" [routerLink]="['/admin/customers', c.id]">
                    <td>
                      <b>{{ c.name }}</b>
                      @if (c.fromLead) {
                        <span class="o-badge success tiny">from lead</span>
                      }
                    </td>
                    <td>
                      @if (c.owner) {
                        {{ c.owner.name }}<span class="sub">+{{ c.owner.phone }}</span>
                      } @else {
                        –
                      }
                    </td>
                    <td class="num">{{ c.sites }}</td>
                    <td class="muted nowrap">{{ c.supervisors }} sup · {{ c.dealers }} dealers · {{ c.trades }} subcon</td>
                    <td class="nowrap" [class.quiet]="daysSince(c.lastActive) > 3">{{ ago(c.lastActive) }}</td>
                    <td class="num">{{ c.messages7d }}</td>
                    <td class="num">{{ inr(c.spendMonth) }}</td>
                    <td class="num">
                      @if (c.openAlerts) {
                        <span class="o-badge danger">{{ c.openAlerts }}</span>
                      } @else {
                        –
                      }
                    </td>
                    <td class="muted nowrap">{{ shortDate(c.createdAt) }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="9">
                      <div class="o-empty">
                        <octo-icon name="building" [size]="26" /><b>No customers</b>
                        <p>An owner becomes a customer when they sign up on WhatsApp.</p>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <div class="o-skel" style="height:260px;margin:16px"></div>
        }
      </section>
    </div>
  `,
  styles: `
    .o-seg .n {
      opacity: 0.6;
      margin-left: 4px;
    }
    .o-actions .o-input[type='search'] {
      width: 260px;
    }
    tr.click {
      cursor: pointer;
    }
    .sub {
      display: block;
      color: var(--o-text-3);
      font-size: 12px;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    td.quiet {
      color: var(--o-warn-ink);
    }
    .tiny {
      margin-left: 8px;
      font-size: 10.5px;
    }
  `,
})
export class CustomersPage implements OnInit {
  private readonly api = inject(AdminApi);
  readonly rows = signal<CustomerRow[] | null>(null);
  readonly q = signal('');
  readonly filter = signal<'' | 'active' | 'quiet'>('');
  readonly filters = [
    { id: '' as const, label: 'All' },
    { id: 'active' as const, label: 'Active (7 days)' },
    { id: 'quiet' as const, label: 'Gone quiet' },
  ];
  readonly ago = ago;
  readonly shortDate = shortDate;
  readonly daysSince = daysSince;
  readonly inr = inr;
  readonly filtered = computed(() => {
    const q = this.q().trim().toLowerCase();
    return (this.rows() ?? [])
      .filter((c) => this.match(c, this.filter()))
      .filter((c) => !q || [c.name, c.owner?.name, c.owner?.phone].some((x) => x?.toLowerCase().includes(q)));
  });

  async ngOnInit() {
    this.rows.set(await this.api.get<CustomerRow[]>('/customers'));
  }

  private match(c: CustomerRow, f: '' | 'active' | 'quiet') {
    return f === 'active' ? c.messages7d > 0 : f === 'quiet' ? daysSince(c.lastActive) > 3 : true;
  }

  count(f: '' | 'active' | 'quiet') {
    return (this.rows() ?? []).filter((c) => this.match(c, f)).length;
  }

  exportCsv() {
    downloadCsv(
      `octo-customers-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Company',
        'Owner',
        'Owner phone',
        'Sites',
        'Supervisors',
        'Dealers',
        'Subcontractors',
        'Last active',
        'Messages 7d',
        'Spend this month',
        'Spend all time',
        'Open alerts',
        'Since',
      ],
      this.filtered().map((c) => [
        c.name,
        c.owner?.name,
        c.owner ? `+${c.owner.phone}` : '',
        c.sites,
        c.supervisors,
        c.dealers,
        c.trades,
        c.lastActive ? new Date(c.lastActive).toLocaleString('en-IN') : 'Never',
        c.messages7d,
        c.spendMonth,
        c.spendAll,
        c.openAlerts,
        shortDate(c.createdAt),
      ]),
    );
  }
}

/** One customer in full: sites, team, activity, money and alerts. */
@Component({
  selector: 'octo-customer',
  imports: [Icon, RouterLink, Bars],
  template: `
    <div class="o-page">
      @if (c(); as c) {
        <div class="o-page-head">
          <div>
            <a class="back" routerLink="/admin/customers">← Customers</a>
            <h1>{{ c.name }}</h1>
            <p>
              @if (c.owner) {
                Owner {{ c.owner.name }} · +{{ c.owner.phone }} ·
              }
              Customer since {{ shortDate(c.createdAt) }}
              @if (c.lead) {
                · <a [routerLink]="['/admin/leads']" [queryParams]="{ open: c.lead.id }">from lead</a>
              }
            </p>
          </div>
          <div class="o-actions">
            @if (c.owner) {
              <a class="o-btn" [href]="'https://wa.me/' + c.owner.phone" target="_blank" rel="noopener"
                ><octo-icon name="whatsapp" [size]="16" /> WhatsApp owner</a
              >
            }
            <button class="o-btn primary" (click)="openCompanyView(c.id)"><octo-icon name="eye" [size]="16" /> Ledger, UPI & materials</button>
          </div>
        </div>

        <div class="o-grid kpi">
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="sprout" [size]="16" /> Sites</span><span class="value">{{ c.kpis.sites }}</span
            ><span class="foot">{{ peopleCount(c, 'Supervisor') }} supervisors · {{ peopleCount(c, 'Dealer') }} dealers</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="rupee" [size]="16" /> Spend this month</span><span class="value">{{ compactInr(c.kpis.spendMonth) }}</span
            ><span class="foot">{{ compactInr(c.kpis.spendAll) }} all time</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="wallet" [size]="16" /> Cash with engineers</span
            ><span class="value">{{ compactInr(c.kpis.cashWithEngineers) }}</span
            ><span class="foot">{{ c.engineers.length }} wallet{{ c.engineers.length === 1 ? '' : 's' }}</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="activity" [size]="16" /> Last active</span
            ><span class="value sm" [class.warn]="daysSince(c.usage.lastActive) > 3">{{ ago(c.usage.lastActive) }}</span
            ><span class="foot">{{ c.usage.inbound7d }} messages in 7 days</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="bell" [size]="16" /> Needs attention</span
            ><span class="value">{{ c.kpis.openAlerts }}<small> alerts</small></span
            ><span class="foot">{{ c.kpis.pendingUpi }} UPI untagged · {{ c.kpis.toVerify }} work to verify</span>
          </div>
        </div>

        <div class="o-grid main-side">
          <div class="o-grid">
            <section class="o-card">
              <div class="o-card-head">
                <octo-icon name="building" [size]="17" />
                <h3>Sites</h3>
              </div>
              <div class="sites">
                @for (s of c.sites; track s.id) {
                  <div class="site" [class.inactive]="!s.active">
                    <div class="top">
                      <b>{{ s.name }}</b><span class="amt">{{ inr(s.spendMonth) }}<small> this month</small></span>
                    </div>
                    <div class="o-muted small">{{ s.supervisors.join(', ') || 'No supervisor' }}</div>
                    <div class="facts">
                      <span><octo-icon name="wallet" [size]="13" /> Cash {{ inr(s.cashWithEngineers) }}</span>
                      <span
                        ><octo-icon name="truck" [size]="13" /> {{ s.deliveries }} deliveries
                        @if (s.disputed) {
                          , <b class="bad">{{ s.disputed }} disputed</b>
                        }
                        @if (s.pendingDealer) {
                          , {{ s.pendingDealer }} pending
                        }
                      </span>
                      <span><octo-icon name="users" [size]="13" /> Labour today {{ s.labourToday ?? '–' }}</span>
                      <span [class.bad]="s.progressDays14 === 0"><octo-icon name="calendar" [size]="13" /> Progress {{ s.progressDays14 }}/14 days</span>
                    </div>
                    @if (s.topCategories.length) {
                      <div class="cats">
                        @for (t of s.topCategories; track t.label) {
                          <span class="o-badge">{{ t.label }} {{ compactInr(t.amount) }}</span>
                        }
                      </div>
                    }
                    <div class="o-muted small">
                      Last spend {{ ago(s.lastSpend) }} · progress {{ s.lastProgress ? shortDate(s.lastProgress) : 'never' }} · haazri
                      {{ s.lastHaazri ? shortDate(s.lastHaazri) : 'never' }}
                    </div>
                  </div>
                } @empty {
                  <div class="o-empty"><p>No sites yet.</p></div>
                }
              </div>
            </section>

            <section class="o-card">
              <div class="o-card-head">
                <octo-icon name="users" [size]="17" />
                <h3>Team</h3>
                <span class="o-sub">{{ c.people.length }} people</span>
              </div>
              <div class="o-table-wrap">
                <table class="o-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Role</th>
                      <th>Phone</th>
                      <th>Sites</th>
                      <th>Last message</th>
                      <th class="num">Messages</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of c.people; track $index) {
                      <tr>
                        <td>
                          <b>{{ p.name }}</b>
                        </td>
                        <td>
                          <span class="o-badge" [class.primary]="p.role === 'Owner'">{{ p.role }}</span>
                        </td>
                        <td class="nowrap">{{ p.phone ? '+' + p.phone : '–' }}</td>
                        <td class="muted">{{ p.sites?.join(', ') || '–' }}</td>
                        <td class="nowrap" [class.quiet]="daysSince(p.lastActive) > 3">{{ ago(p.lastActive) }}</td>
                        <td class="num">{{ p.messages }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <div class="o-grid side">
            <section class="o-card">
              <div class="o-card-head">
                <octo-icon name="whatsapp" [size]="17" />
                <h3>WhatsApp usage</h3>
              </div>
              <div class="o-card-body">
                <octo-bars [labels]="dayLabels()" [series]="[{ name: 'Messages', color: '#25d366', values: dayValues() }]" [height]="110" />
                <dl class="usage">
                  <dt>Received, 30 days</dt>
                  <dd>{{ c.usage.inbound30d }}</dd>
                  <dt>Sent by OCTO, 30 days</dt>
                  <dd>{{ c.usage.outbound30d }}</dd>
                  <dt>Template messages, 30 days</dt>
                  <dd>{{ c.usage.templates30d }}</dd>
                  <dt>Daily prompts</dt>
                  <dd>Progress {{ c.settings.progressPromptAt }} · summary {{ c.settings.summaryAt }}</dd>
                  @if (c.groups.length) {
                    <dt>WhatsApp groups</dt>
                    <dd>{{ groupText(c) }}</dd>
                  }
                </dl>
              </div>
            </section>

            <section class="o-card">
              <div class="o-card-head">
                <octo-icon name="wallet" [size]="17" />
                <h3>Cash with engineers</h3>
              </div>
              <div class="o-list">
                @for (w of c.engineers; track $index) {
                  <div class="row">
                    <div>
                      <b>{{ w.engineer }}</b><span class="o-muted small">{{ w.site }} · given {{ inr(w.given) }}</span>
                    </div>
                    <span class="amt" [class.bad]="w.balance < 0">{{ inr(w.balance) }}</span>
                  </div>
                } @empty {
                  <div class="o-empty sm"><p>No cash handed out.</p></div>
                }
              </div>
            </section>

            <section class="o-card">
              <div class="o-card-head">
                <octo-icon name="bell" [size]="17" />
                <h3>Alerts</h3>
              </div>
              <div class="o-list">
                @for (a of c.alerts; track a.id) {
                  <div class="alert">
                    <b>{{ alertLabel[a.kind] ?? a.kind }}</b><span class="o-muted small">{{ ago(a.at) }} · {{ a.status }}</span>
                    <p>{{ a.message }}</p>
                  </div>
                } @empty {
                  <div class="o-empty sm">
                    <octo-icon name="check" [size]="22" />
                    <p>No alerts.</p>
                  </div>
                }
              </div>
            </section>
          </div>
        </div>
      } @else if (missing()) {
        <div class="o-card">
          <div class="o-empty">
            <b>Customer not found</b>
            <p><a routerLink="/admin/customers">Back to customers</a></p>
          </div>
        </div>
      } @else {
        <div class="o-card"><div class="o-skel" style="height:300px;margin:16px"></div></div>
      }
    </div>
  `,
  styles: `
    .back {
      font-size: 13px;
      color: var(--o-text-3);
      text-decoration: none;
    }
    .o-page-head p a {
      color: var(--o-primary-ink);
    }
    .value.sm {
      font-size: 22px;
    }
    .value.warn {
      color: var(--o-warn-ink);
    }
    .value small {
      font-size: 14px;
      color: var(--o-text-3);
      font-weight: 500;
    }
    .sites {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
      gap: 14px;
      padding: 16px;
    }
    .site {
      border: 1px solid var(--o-border);
      border-radius: 14px;
      padding: 14px 16px;
      display: grid;
      gap: 8px;
      background: var(--o-surface-2);
    }
    .site.inactive {
      opacity: 0.6;
    }
    .site .top {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      align-items: baseline;
    }
    .amt {
      font-weight: 650;
      font-variant-numeric: tabular-nums;
    }
    .amt small {
      font-weight: 450;
      color: var(--o-text-3);
      font-size: 11.5px;
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 6px 12px;
      font-size: 12.5px;
      color: var(--o-text-2);
    }
    .facts span {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .cats {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .bad {
      color: var(--o-danger-ink);
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    td.quiet {
      color: var(--o-warn-ink);
    }
    .o-sub {
      margin-left: auto;
      font-size: 11.5px;
      color: var(--o-text-3);
    }
    .usage {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 6px 12px;
      margin: 14px 0 0;
      font-size: 13px;
    }
    .usage dt {
      color: var(--o-text-3);
    }
    .usage dd {
      margin: 0;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }
    .row > div {
      display: grid;
      gap: 2px;
    }
    .alert {
      display: grid;
      gap: 3px;
    }
    .alert p {
      margin: 0;
      font-size: 13px;
      color: var(--o-text-2);
      white-space: pre-line;
    }
    .o-empty.sm {
      padding: 18px;
    }
  `,
})
export class CustomerPage implements OnInit {
  readonly id = input.required<string>();
  private readonly api = inject(AdminApi);
  private readonly store = inject(Store);
  private readonly router = inject(Router);
  readonly c = signal<Customer | null>(null);
  readonly missing = signal(false);
  readonly ago = ago;
  readonly shortDate = shortDate;
  readonly daysSince = daysSince;
  readonly inr = inr;
  readonly compactInr = compactInr;
  readonly alertLabel = ALERT_LABEL;
  readonly dayLabels = computed(() => (this.c()?.usage.days ?? []).map((d) => String(Number(d.day.slice(8)))));
  readonly dayValues = computed(() => (this.c()?.usage.days ?? []).map((d) => d.messages));

  async ngOnInit() {
    try {
      this.c.set(await this.api.get<Customer>(`/customers/${this.id()}`));
    } catch {
      this.missing.set(true);
    }
  }

  peopleCount(c: Customer, role: string) {
    return c.people.filter((p) => p.role === role).length;
  }

  groupText(c: Customer) {
    return c.groups.map((g) => `${g.name} (${g.members})`).join(', ');
  }

  /** Switch the company views (ledger, UPI, materials …) to this customer. */
  openCompanyView(id: string) {
    this.store.setCompany(id);
    this.router.navigate(['/admin/overview']);
  }
}
