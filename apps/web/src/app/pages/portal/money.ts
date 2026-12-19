import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { inr, lakh, Portal, when } from './portal';
import type { LedgerRow as Row } from '@octo/shared';

/** The full ledger across sites with filters and totals. */
@Component({
  selector: 'pt-money',
  imports: [FormsModule],
  template: `
    <div class="head">
      <div>
        <h1>Money</h1>
        <p>Every rupee recorded · {{ p.rangeLabel() }}</p>
      </div>
      <div class="actions"><a class="btn" [href]="p.reportUrl('ledger', 'csv', site() || null)">⬇ Excel (CSV)</a></div>
    </div>
    <div class="head">
      <select [ngModel]="site()" (ngModelChange)="site.set($event)" aria-label="Site">
        <option value="">All sites</option>
        @for (s of p.me()?.sites ?? []; track s.id) {
          <option [value]="s.id">{{ s.name }}</option>
        }
      </select>
      <div class="seg">
        @for (k of kinds; track k.id) {
          <button [class.on]="kind() === k.id" (click)="kind.set(k.id)">{{ k.label }}</button>
        }
      </div>
      <input type="search" placeholder="Search item, paid to, person" [ngModel]="q()" (ngModelChange)="q.set($event)" style="flex:1;min-width:200px" />
    </div>
    <div class="kpis">
      <div class="kpi hl">
        <span class="k">Spent</span><span class="v">{{ lakh(totals().spent) }}</span
        ><span class="f">{{ totals().count }} entries</span>
      </div>
      <div class="kpi">
        <span class="k">Cash</span><span class="v">{{ lakh(totals().cash) }}</span>
      </div>
      <div class="kpi">
        <span class="k">UPI</span><span class="v">{{ lakh(totals().upi) }}</span>
      </div>
      <div class="kpi">
        <span class="k">Cash given to engineers</span><span class="v">{{ lakh(totals().given) }}</span>
      </div>
    </div>
    <section class="card">
      <div class="tw">
        <table class="ledger">
          <thead>
            <tr>
              <th>When</th>
              <th>Site</th>
              <th>Head</th>
              <th>Item</th>
              <th>Paid to</th>
              <th>Mode</th>
              <th class="hide-sm">By</th>
              <th class="num">Amount</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (e of shown(); track e.id) {
              <tr>
                <td class="nowrap c-when">{{ when(e.at) }}</td>
                <td class="c-site">{{ e.site }}</td>
                <td class="c-head">
                  @if (e.kind === 'IMPREST') {
                    <span class="tag ok">Cash given</span>
                  } @else if (e.personal) {
                    <span class="tag">Personal</span>
                  } @else {
                    {{ e.category }}
                  }
                </td>
                <td class="c-item">
                  {{ e.item }}
                  @if (e.qty) {
                    <span class="sub">{{ e.qty }} {{ e.unit }}</span>
                  }
                </td>
                <td class="c-to">{{ e.paidTo || '–' }}</td>
                <td class="c-mode">{{ e.mode === 'UPI' ? 'UPI' : 'Cash' }}</td>
                <td class="hide-sm c-by">{{ e.by }}</td>
                <td class="num c-amt">
                  <b>{{ inr(e.amount) }}</b>
                </td>
                <td class="c-bill">
                  @if (e.mediaId) {
                    <a [href]="p.media(e.mediaId)" target="_blank">Bill</a>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="9" class="empty">{{ rows() ? 'No entries match.' : 'Loading…' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (filtered().length > shown().length) {
        <p class="center">
          <button class="btn" (click)="limit.set(limit() + 200)">Show more ({{ filtered().length - shown().length }} left)</button>
        </p>
      }
    </section>
  `,
})
export class PortalMoney {
  readonly p = inject(Portal);
  readonly rows = signal<Row[] | null>(null);
  readonly site = signal('');
  readonly kind = signal<'' | 'EXPENSE' | 'IMPREST'>('');
  readonly q = signal('');
  readonly limit = signal(200);
  readonly kinds = [
    { id: '' as const, label: 'All' },
    { id: 'EXPENSE' as const, label: 'Spends' },
    { id: 'IMPREST' as const, label: 'Cash given' },
  ];
  readonly inr = inr;
  readonly lakh = lakh;
  readonly when = when;
  readonly filtered = computed(() => {
    const q = this.q().trim().toLowerCase();
    return (this.rows() ?? []).filter(
      (e) => (!this.kind() || e.kind === this.kind()) && (!q || [e.item, e.paidTo, e.by, e.holder, e.category].some((x) => x?.toLowerCase().includes(q))),
    );
  });
  readonly shown = computed(() => this.filtered().slice(0, this.limit()));
  readonly totals = computed(() => {
    const f = this.filtered();
    const exp = f.filter((e) => e.kind === 'EXPENSE' && !e.personal);
    const sum = (xs: Row[]) => xs.reduce((a, b) => a + b.amount, 0);
    return {
      spent: sum(exp),
      cash: sum(exp.filter((e) => e.mode !== 'UPI')),
      upi: sum(exp.filter((e) => e.mode === 'UPI')),
      given: sum(f.filter((e) => e.kind === 'IMPREST')),
      count: f.length,
    };
  });

  constructor() {
    effect(() => {
      const extra: Record<string, string> = this.site() ? { site: this.site() } : {};
      this.p.from();
      this.p.to();
      this.rows.set(null);
      this.limit.set(200);
      this.p.get<Row[]>('/ledger', true, extra).then((r) => this.rows.set(r));
    });
  }
}
