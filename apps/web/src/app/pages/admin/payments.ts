import { Component, computed, inject, signal } from '@angular/core';
import { Store } from '../../store';
import { Icon } from '../../ui/icon';
import { dateTime, downloadCsv, inr } from '../../ui/ui.service';
import { EmptyCompany, STATUS_LABEL, statusTone } from './shared';

@Component({
  selector: 'octo-payments',
  imports: [Icon, EmptyCompany],
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>UPI payments</h1>
          <p>Screenshots read by OCTO, matched to a remembered payee or tagged by the owner. Duplicate UTRs are blocked automatically.</p>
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
            <span class="label"><octo-icon name="card" [size]="16" /> Payments</span><span class="value">{{ d.payments.length }}</span
            ><span class="foot">{{ inr(total()) }} total</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="clock" [size]="16" /> Need a tag</span><span class="value">{{ count('PENDING_TAG') }}</span
            ><span class="foot">Asked at 7 PM</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="check" [size]="16" /> Auto-tagged</span><span class="value">{{ count('AUTO_TAGGED') }}</span
            ><span class="foot">From remembered payees</span>
          </div>
          <div class="o-card o-kpi">
            <span class="label"><octo-icon name="shield" [size]="16" /> Duplicates blocked</span><span class="value">{{ count('DUPLICATE') }}</span
            ><span class="foot">Same UTR sent twice</span>
          </div>
        </div>

        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="card" [size]="17" />
            <h3>Payments</h3>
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
                  <th>Paid</th>
                  <th>Payee</th>
                  <th>UTR</th>
                  <th>Site · category</th>
                  <th>Status</th>
                  <th class="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                @for (p of filtered(); track p._id) {
                  <tr>
                    <td class="muted nowrap">{{ dt(p.paidAt ?? p.createdAt) }}</td>
                    <td>
                      <b>{{ p.payeeName ?? 'Unknown payee' }}</b>
                      @if (p.upiId) {
                        <span class="sub mono">{{ p.upiId }}</span>
                      }
                    </td>
                    <td class="mono">{{ p.utr ?? '–' }}</td>
                    <td>
                      {{ p.site ?? '–' }}
                      @if (p.category) {
                        <span class="sub">{{ p.category }}</span>
                      }
                    </td>
                    <td>
                      <span class="o-badge {{ tone(p.status) }}">{{ label(p.status) }}</span>
                    </td>
                    <td class="num">
                      <b>{{ inr(p.amount) }}</b>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="6">
                      <div class="o-empty">
                        <octo-icon name="card" [size]="26" /><b>No payments</b>
                        <p>Owners forward UPI screenshots on WhatsApp; they appear here.</p>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="users" [size]="17" />
            <h3>Remembered payees</h3>
            <span class="o-sub">Future payments to these are tagged automatically</span>
          </div>
          <div class="o-table-wrap">
            <table class="o-table">
              <thead>
                <tr>
                  <th>Payee</th>
                  <th>UPI ID</th>
                  <th>Default tag</th>
                </tr>
              </thead>
              <tbody>
                @for (p of d.payees; track p._id) {
                  <tr>
                    <td>
                      <b>{{ p.name }}</b>
                      @if (p.label) {
                        <span class="sub">{{ p.label }}</span>
                      }
                    </td>
                    <td class="mono">{{ p.upiId ?? '–' }}</td>
                    <td>
                      @if (p.ignore) {
                        <span class="o-badge">Ignored (personal)</span>
                      } @else {
                        {{ p.site ?? '–' }} <span class="o-muted">· {{ p.category ?? '–' }}</span>
                      }
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="3">
                      <div class="o-empty"><p>No payees learned yet.</p></div>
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
  `,
})
export class PaymentsPage {
  readonly store = inject(Store);
  readonly d = computed(() => this.store.dashboard());
  readonly inr = inr;
  readonly dt = dateTime;
  readonly label = (s: string) => STATUS_LABEL[s] ?? s;
  readonly tone = statusTone;
  readonly status = signal<string>('all');
  readonly filters = [
    { id: 'all', label: 'All' },
    { id: 'PENDING_TAG', label: 'Needs tag' },
    { id: 'tagged', label: 'Tagged' },
    { id: 'DUPLICATE', label: 'Duplicates' },
  ];

  readonly filtered = computed(() => {
    const s = this.status();
    return (this.d()?.payments ?? []).filter((p: any) =>
      s === 'all' ? true : s === 'tagged' ? p.status === 'TAGGED' || p.status === 'AUTO_TAGGED' : p.status === s,
    );
  });
  readonly total = computed(() => (this.d()?.payments ?? []).filter((p: any) => p.status !== 'DUPLICATE').reduce((a: number, p: any) => a + p.amount, 0));

  count(status: string) {
    return (this.d()?.payments ?? []).filter((p: any) => p.status === status).length;
  }

  exportCsv() {
    downloadCsv(
      `octo-upi-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Paid at', 'Payee', 'UPI ID', 'UTR', 'Site', 'Category', 'Status', 'Amount'],
      this.filtered().map((p: any) => [new Date(p.paidAt ?? p.createdAt).toISOString(), p.payeeName, p.upiId, p.utr, p.site, p.category, p.status, p.amount]),
    );
  }
}
