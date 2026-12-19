import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Icon } from '../../ui/icon';
import { downloadCsv, inr } from '../../ui/ui.service';
import { AdminApi, ago, CustomerRow, daysSince, shortDate } from './biz';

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
