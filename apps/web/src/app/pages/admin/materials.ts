import { Component, computed, inject, signal } from '@angular/core';
import { Store } from '../../store';
import { Icon } from '../../ui/icon';
import { dateTime, downloadCsv } from '../../ui/ui.service';
import { EmptyCompany, STATUS_LABEL, statusTone } from './shared';

@Component({
  selector: 'octo-materials',
  imports: [Icon, EmptyCompany],
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>Materials</h1>
          <p>Challans photographed on site, confirmed or disputed by the dealer on WhatsApp.</p>
        </div>
        <div class="o-actions">
          <button class="o-btn" (click)="exportCsv()" [disabled]="!filtered().length"><octo-icon name="download" [size]="16" /> Export CSV</button>
        </div>
      </div>

      @if (!store.companyId()) {
        <octo-empty-company />
      } @else if (d(); as d) {
        <div class="o-grid kpi">
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="check" [size]="16" /> Verified</span><span class="value">{{ count('VERIFIED') }}</span
            ><span class="foot">Dealer confirmed</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="clock" [size]="16" /> Pending</span
            ><span class="value">{{ count('PENDING_DEALER') + count('AWAITING_DEALER_PHONE') }}</span
            ><span class="foot">Waiting on the dealer</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="alert" [size]="16" /> Disputed</span
            ><span class="value" [class.neg]="count('DISPUTED') > 0">{{ count('DISPUTED') }}</span
            ><span class="foot">Quantity or item mismatch</span>
          </div>
        </div>

        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="truck" [size]="17" />
            <h3>Deliveries</h3>
            <div class="o-right">
              <div class="o-seg">
                @for (f of filters; track f.id) {
                  <button [class.on]="status() === f.id" (click)="status.set(f.id)">{{ f.label }}</button>
                }
              </div>
            </div>
          </div>
          <div class="o-table-wrap">
            <table class="o-table">
              <thead>
                <tr>
                  <th>Received</th>
                  <th>Dealer</th>
                  <th>Items</th>
                  <th>Site</th>
                  <th>Logged by</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                @for (r of filtered(); track r._id) {
                  <tr>
                    <td class="muted nowrap">{{ dt(r.createdAt) }}</td>
                    <td>
                      <b>{{ r.dealerName }}</b>
                    </td>
                    <td>
                      {{ items(r) }}
                      @if (r.disputeNote) {
                        <span class="sub dispute">Dispute: {{ r.disputeNote }}</span>
                      }
                    </td>
                    <td>{{ r.site ?? '–' }}</td>
                    <td class="muted">{{ r.by ?? '–' }}</td>
                    <td>
                      <span class="o-badge {{ tone(r.status) }}">{{ label(r.status) }}</span>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="6">
                      <div class="o-empty">
                        <octo-icon name="package" [size]="26" /><b>No deliveries</b>
                        <p>Engineers send a challan photo when material arrives.</p>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      } @else {
        <div class="o-card"><div class="o-skel" style="height:320px;margin:16px"></div></div>
      }
    </div>
  `,
  styles: `
    .nowrap {
      white-space: nowrap;
    }
    .dispute {
      color: var(--o-danger-ink) !important;
    }
  `,
})
export class MaterialsPage {
  readonly store = inject(Store);
  readonly d = computed(() => this.store.dashboard());
  readonly dt = dateTime;
  readonly label = (s: string) => STATUS_LABEL[s] ?? s;
  readonly tone = statusTone;
  readonly status = signal('all');
  readonly filters = [
    { id: 'all', label: 'All' },
    { id: 'pending', label: 'Pending' },
    { id: 'VERIFIED', label: 'Verified' },
    { id: 'DISPUTED', label: 'Disputed' },
  ];

  readonly filtered = computed(() => {
    const s = this.status();
    return (this.d()?.receipts ?? []).filter((r: any) =>
      s === 'all' ? true : s === 'pending' ? r.status === 'PENDING_DEALER' || r.status === 'AWAITING_DEALER_PHONE' : r.status === s,
    );
  });

  count(status: string) {
    return (this.d()?.receipts ?? []).filter((r: any) => r.status === status).length;
  }

  items(r: any) {
    return (r.items ?? []).map((i: any) => [i.qty, i.unit, i.material].filter((x) => x != null && x !== '').join(' ')).join(', ') || '–';
  }

  exportCsv() {
    downloadCsv(
      `octo-materials-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Received', 'Dealer', 'Items', 'Site', 'Logged by', 'Status', 'Dispute note'],
      this.filtered().map((r: any) => [new Date(r.createdAt).toISOString(), r.dealerName, this.items(r), r.site, r.by, r.status, r.disputeNote]),
    );
  }
}
