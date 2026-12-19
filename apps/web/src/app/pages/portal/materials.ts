import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { inr, lakh, Portal, when } from './portal';
import type { DealerAccount as Dealer } from '@octo/shared';

/** Dealer khata: billed, paid, due, with each dealer's statement and share link. */
@Component({
  selector: 'pt-materials',
  imports: [RouterLink],
  template: `
    <div class="head">
      <div>
        <h1>Material & dealers</h1>
        <p>What each dealer billed, what you paid and what is due (all dates).</p>
      </div>
      <div class="actions">
        <a class="btn" [href]="p.reportUrl('dealers', 'csv')">⬇ Dealers (CSV)</a><a class="btn" [href]="p.reportUrl('materials', 'csv')">⬇ Deliveries (CSV)</a>
      </div>
    </div>
    @if (dealers(); as ds) {
      <div class="kpis">
        <div class="kpi hl">
          <span class="k">Due to dealers</span><span class="v">{{ lakh(sum(ds, 'due')) }}</span
          ><span class="f">{{ ds.length }} dealers</span>
        </div>
        <div class="kpi">
          <span class="k">Billed</span><span class="v">{{ lakh(sum(ds, 'billed')) }}</span>
        </div>
        <div class="kpi">
          <span class="k">Paid</span><span class="v">{{ lakh(sum(ds, 'paid')) }}</span>
        </div>
        <div class="kpi">
          <span class="k">Deliveries without a bill amount</span><span class="v">{{ sum(ds, 'unpriced') }}</span
          ><span class="f">{{ sum(ds, 'pending') }} not confirmed yet</span>
        </div>
      </div>
      <section class="card">
        <div class="tw">
          <table>
            <thead>
              <tr>
                <th>Dealer</th>
                <th class="num">Billed</th>
                <th class="num">Paid</th>
                <th class="num">Due</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (d of ds; track d.id) {
                <tr class="click" (click)="open.set(open() === d.id ? null : d.id)">
                  <td>
                    <b>{{ d.name }}</b>
                    @if (d.phone) {
                      <span class="sub">+{{ d.phone }}</span>
                    }
                    @if (d.unpriced || d.pending) {
                      <span class="sub">{{ d.unpriced }} without amount · {{ d.pending }} not confirmed</span>
                    }
                  </td>
                  <td class="num">{{ inr(d.billed) }}</td>
                  <td class="num">{{ inr(d.paid) }}</td>
                  <td class="num">
                    <b [class.neg]="d.due > 0">{{ inr(d.due) }}</b>
                  </td>
                  <td class="nowrap">{{ open() === d.id ? 'Hide ▲' : 'Statement ▼' }}</td>
                </tr>
                @if (open() === d.id) {
                  <tr>
                    <td colspan="5" style="background:var(--p-bg)">
                      @if (d.link) {
                        <p style="margin:0 0 10px">
                          <button class="btn sm" (click)="copy(d.link, $event)">{{ copied() === d.id ? 'Copied ✓' : 'Copy share link for dealer' }}</button>
                          <span class="small muted">Dealer can open it without logging in (30 days).</span>
                        </p>
                      }
                      <table>
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>What</th>
                            <th>Site</th>
                            <th class="num">Bill</th>
                            <th class="num">Paid</th>
                            <th class="num">Balance</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (r of d.rows; track $index) {
                            <tr>
                              <td class="nowrap">{{ when(r.at) }}</td>
                              <td>{{ r.what }}</td>
                              <td>{{ r.site || '–' }}</td>
                              <td class="num">{{ r.bill != null ? inr(r.bill) : '–' }}</td>
                              <td class="num">{{ r.paid ? inr(r.paid) : '–' }}</td>
                              <td class="num">{{ inr(r.balance) }}</td>
                            </tr>
                          } @empty {
                            <tr>
                              <td colspan="6" class="empty">No entries yet.</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </td>
                  </tr>
                }
              } @empty {
                <tr>
                  <td colspan="5" class="empty">No dealers yet. Share a dealer's contact card with OCTO on WhatsApp.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
      <p class="small muted">
        Deliveries and material received per site are on each site's <b>Material</b> tab:
        @for (s of p.me()?.sites ?? []; track s.id; let last = $last) {
          <a [routerLink]="['/dash/site', s.id]">{{ s.name }}</a>{{ last ? '' : ', ' }}
        }
      </p>
    } @else {
      <div class="card empty">Loading dealers…</div>
    }
  `,
})
export class PortalMaterials implements OnInit {
  readonly p = inject(Portal);
  readonly dealers = signal<Dealer[] | null>(null);
  readonly open = signal<string | null>(null);
  readonly copied = signal<string | null>(null);
  readonly inr = inr;
  readonly lakh = lakh;
  readonly when = when;

  async ngOnInit() {
    this.dealers.set(await this.p.get<Dealer[]>('/dealers', false));
  }

  sum(ds: Dealer[], k: 'due' | 'billed' | 'paid' | 'unpriced' | 'pending') {
    return ds.reduce((a, d) => a + (k === 'due' ? Math.max(0, d.due) : d[k]), 0);
  }

  async copy(link: string, e: Event) {
    e.stopPropagation();
    await navigator.clipboard?.writeText(link);
    this.copied.set(this.open());
    setTimeout(() => this.copied.set(null), 2000);
  }
}
