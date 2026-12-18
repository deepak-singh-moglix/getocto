import { Component, computed, inject, signal } from '@angular/core';
import { Store } from '../../store';
import { Icon } from '../../ui/icon';
import { dateTime, downloadCsv, inr } from '../../ui/ui.service';
import { EmptyCompany } from './shared';

type KindFilter = 'all' | 'IMPREST' | 'CASH' | 'UPI';

@Component({
  selector: 'octo-ledger',
  imports: [Icon, EmptyCompany],
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>Cash ledger</h1>
          <p>
            Append-only record of imprest given to engineers and every expense logged on WhatsApp. Corrections reverse and re-issue; nothing is overwritten.
          </p>
        </div>
        <div class="o-actions">
          <button class="o-btn" (click)="exportCsv()" [disabled]="!filtered().length"><octo-icon name="download" [size]="16" /> Export CSV</button>
        </div>
      </div>

      @if (!store.companyId()) {
        <octo-empty-company />
      } @else if (d(); as d) {
        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="wallet" [size]="17" />
            <h3>Imprest wallets</h3>
            <span class="o-sub">Given − spent in cash, per engineer and site</span>
          </div>
          <div class="o-table-wrap">
            <table class="o-table">
              <thead>
                <tr>
                  <th>Engineer</th>
                  <th>Site</th>
                  <th class="num">Given</th>
                  <th class="num">Spent</th>
                  <th class="num">Balance</th>
                </tr>
              </thead>
              <tbody>
                @for (w of d.wallets; track w.holderId + w.siteId) {
                  <tr>
                    <td>
                      <b>{{ w.engineer }}</b>
                    </td>
                    <td class="muted">{{ w.site }}</td>
                    <td class="num">{{ inr(w.given) }}</td>
                    <td class="num">{{ inr(w.spent) }}</td>
                    <td class="num">
                      <b [class.neg]="w.balance < 0">{{ inr(w.balance) }}</b>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="5">
                      <div class="o-empty"><p>No imprest issued yet. The owner says e.g. "Sunil ko 20000 diye".</p></div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <section class="o-card">
          <div class="o-card-head wrap">
            <octo-icon name="ledger" [size]="17" />
            <h3>Entries</h3>
            <span class="o-sub">Latest {{ d.entries.length }}</span>
            <div class="o-right">
              <div class="o-seg">
                @for (k of kinds; track k.id) {
                  <button [class.on]="kind() === k.id" (click)="kind.set(k.id)">{{ k.label }}</button>
                }
              </div>
              <select class="o-select" [value]="site()" (change)="site.set($any($event.target).value)">
                <option value="">All sites</option>
                @for (s of sites(); track s) {
                  <option [value]="s">{{ s }}</option>
                }
              </select>
              <label class="o-search">
                <octo-icon name="search" [size]="15" />
                <input class="o-input" placeholder="Search item, person…" [value]="q()" (input)="q.set($any($event.target).value)" />
              </label>
            </div>
          </div>
          <div class="o-table-wrap">
            <table class="o-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Type</th>
                  <th>Site</th>
                  <th>Description</th>
                  <th>Logged by</th>
                  <th>Status</th>
                  <th class="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                @for (e of filtered(); track e._id) {
                  <tr [class.struck]="e.status === 'REVERSED'">
                    <td class="muted nowrap">{{ dt(e.createdAt) }}</td>
                    <td>
                      @if (e.kind === 'IMPREST') {
                        <span class="o-badge info">Imprest</span>
                      } @else {
                        <span class="o-badge" [class.primary]="e.mode === 'UPI'">{{ e.mode === 'UPI' ? 'UPI expense' : 'Cash expense' }}</span>
                      }
                    </td>
                    <td>{{ e.site }}</td>
                    <td>
                      {{ e.kind === 'IMPREST' ? 'Cash to ' + e.holder : e.item }}
                      @if (e.category || e.qty) {
                        <span class="sub"
                          >{{ e.category }}
                          @if (e.qty) {
                            · {{ e.qty }} {{ e.unit }}
                          }
                        </span>
                      }
                    </td>
                    <td class="muted">{{ e.by ?? '–' }}</td>
                    <td>
                      @if (e.status === 'REVERSED') {
                        <span class="o-badge" [title]="e.reversedReason ?? ''">Reversed</span>
                      } @else {
                        <span class="o-badge success">Active</span>
                      }
                    </td>
                    <td class="num">
                      <span class="amt">{{ inr(e.amount) }}</span>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="7">
                      <div class="o-empty">
                        <octo-icon name="filter" [size]="24" /><b>No matching entries</b>
                        <p>Try a different filter.</p>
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
    .wrap {
      flex-wrap: wrap;
    }
    .o-right {
      flex-wrap: wrap;
    }
    .nowrap {
      white-space: nowrap;
    }
    .o-search .o-input {
      width: 200px;
    }
  `,
})
export class LedgerPage {
  readonly store = inject(Store);
  readonly d = computed(() => this.store.dashboard());
  readonly inr = inr;
  readonly dt = dateTime;
  readonly kind = signal<KindFilter>('all');
  readonly site = signal('');
  readonly q = signal('');
  readonly kinds: { id: KindFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'IMPREST', label: 'Imprest' },
    { id: 'CASH', label: 'Cash' },
    { id: 'UPI', label: 'UPI' },
  ];

  readonly sites = computed(() => [...new Set<string>((this.d()?.entries ?? []).map((e: any) => e.site).filter(Boolean))].sort());

  readonly filtered = computed(() => {
    const k = this.kind();
    const site = this.site();
    const q = this.q().trim().toLowerCase();
    return (this.d()?.entries ?? []).filter((e: any) => {
      if (k === 'IMPREST' && e.kind !== 'IMPREST') return false;
      if ((k === 'CASH' || k === 'UPI') && (e.kind !== 'EXPENSE' || e.mode !== k)) return false;
      if (site && e.site !== site) return false;
      if (q && !`${e.item ?? ''} ${e.holder ?? ''} ${e.by ?? ''} ${e.category ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  });

  exportCsv() {
    downloadCsv(
      `octo-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Time', 'Kind', 'Mode', 'Site', 'Item', 'Category', 'Qty', 'Unit', 'Holder', 'Logged by', 'Status', 'Amount'],
      this.filtered().map((e: any) => [
        new Date(e.createdAt).toISOString(),
        e.kind,
        e.mode,
        e.site,
        e.item,
        e.category,
        e.qty,
        e.unit,
        e.holder,
        e.by,
        e.status,
        e.amount,
      ]),
    );
  }
}
