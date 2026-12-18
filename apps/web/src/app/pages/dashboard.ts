import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Auth } from '../auth';
import type { CategoryAmount as Cat, DashSummary as Summary } from '@octo/shared';

/** Flow 7: owner / supervisor web dashboard, opened from WhatsApp. */
@Component({
  selector: 'octo-dashboard',
  imports: [DatePipe, DecimalPipe],
  template: `
    @if (d(); as d) {
      <header>
        <div>
          <div class="brand">OCTO · {{ d.company }}</div>
          <h1>{{ d.role === 'OWNER' ? 'Malik dashboard' : 'Mera dashboard' }}</h1>
          <p class="sub">{{ d.name }} · updated {{ d.generatedAt | date: 'd MMM, h:mm a' }}</p>
        </div>
        <div class="actions">
          <button class="ghost" (click)="load()">↻ Refresh</button>
          <a class="btn" [href]="csvUrl()" download>⬇ CSV export</a>
          <button class="ghost" (click)="logout()">Logout</button>
        </div>
      </header>

      <section class="kpis">
        <div>
          <span>Total spend</span><b>₹{{ d.kpis.spendAll | number: '1.0-0' }}</b>
        </div>
        <div>
          <span>This month</span><b>₹{{ d.kpis.spendMonth | number: '1.0-0' }}</b>
        </div>
        <div>
          <span>Today</span><b>₹{{ d.kpis.spendToday | number: '1.0-0' }}</b>
        </div>
        <div>
          <span>{{ d.role === 'OWNER' ? 'Cash with engineers' : 'Cash in hand' }}</span><b>₹{{ d.kpis.cashWithEngineers | number: '1.0-0' }}</b>
        </div>
        @if (d.role === 'OWNER') {
          <div class="warn">
            <span>Dealer balance due</span><b>₹{{ d.kpis.dealerDue ?? 0 | number: '1.0-0' }}</b>
          </div>
          <div>
            <span>Rent accrued</span><b>₹{{ d.kpis.rentAccrued ?? 0 | number: '1.0-0' }}</b>
          </div>
        }
      </section>

      <div class="grid">
        <section class="card wide">
          <h2>Cumulative spend by site</h2>
          @for (s of d.sites; track s.id) {
            <div class="site">
              <div class="row">
                <b>{{ s.name }}</b><span
                  >₹{{ s.spendAll | number: '1.0-0' }} <small>· month ₹{{ s.spendMonth | number: '1.0-0' }}</small></span
                >
              </div>
              <div class="bar"><i [style.width.%]="pct(s.spendAll, maxSite())"></i></div>
              <div class="chips">
                @for (c of s.byCategory; track c.category) {
                  <span class="chip">{{ c.label }} ₹{{ c.amount | number: '1.0-0' }}</span>
                }
              </div>
            </div>
          } @empty {
            <p class="muted">No sites yet.</p>
          }
        </section>

        <section class="card">
          <h2>Category breakdown</h2>
          @for (c of d.categories; track c.category) {
            <div class="row">
              <span>{{ c.label }}</span><b>₹{{ c.amount | number: '1.0-0' }}</b>
            </div>
            <div class="bar thin"><i [style.width.%]="pct(c.amount, d.categories[0]?.amount ?? 0)"></i></div>
          } @empty {
            <p class="muted">No spend recorded.</p>
          }
        </section>

        @if (d.role === 'OWNER') {
          <section class="card">
            <h2>Dealer pending balances</h2>
            <table>
              <tr>
                <th>Dealer</th>
                <th class="n">Bill</th>
                <th class="n">Paid</th>
                <th class="n">Due</th>
              </tr>
              @for (x of d.dealers ?? []; track x.name) {
                <tr>
                  <td>
                    {{ x.name }}
                    @if (x.unpriced || x.pending) {
                      <small class="muted"> · {{ x.unpriced ? x.unpriced + ' unpriced' : '' }} {{ x.pending ? x.pending + ' pending' : '' }}</small>
                    }
                  </td>
                  <td class="n">₹{{ x.billed | number: '1.0-0' }}</td>
                  <td class="n">₹{{ x.paid | number: '1.0-0' }}</td>
                  <td class="n due">₹{{ x.due | number: '1.0-0' }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="4" class="muted">No dealer khata yet.</td>
                </tr>
              }
            </table>
          </section>
        }

        <section class="card">
          <h2>{{ d.role === 'OWNER' ? 'Engineers ke paas cash' : 'Wallet' }}</h2>
          <table>
            <tr>
              <th>Engineer</th>
              <th>Site</th>
              <th class="n">Given</th>
              <th class="n">Spent</th>
              <th class="n">Balance</th>
            </tr>
            @for (w of d.wallets; track $index) {
              <tr>
                <td>{{ w.engineer }}</td>
                <td>{{ w.site }}</td>
                <td class="n">₹{{ w.given | number: '1.0-0' }}</td>
                <td class="n">₹{{ w.spent | number: '1.0-0' }}</td>
                <td class="n">
                  <b>₹{{ w.balance | number: '1.0-0' }}</b>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="5" class="muted">No imprest given yet.</td>
              </tr>
            }
          </table>
        </section>

        @if (d.passbook) {
          <section class="card wide">
            <h2>Wallet passbook</h2>
            <table>
              <tr>
                <th>Date</th>
                <th>Site</th>
                <th>Entry</th>
                <th class="n">In</th>
                <th class="n">Out</th>
                <th class="n">Balance</th>
              </tr>
              @for (p of d.passbook; track $index) {
                <tr>
                  <td>{{ p.at | date: 'd MMM' }}</td>
                  <td>{{ p.site }}</td>
                  <td>{{ p.what }}</td>
                  <td class="n in">{{ p.credit ? '₹' + (p.credit | number: '1.0-0') : '' }}</td>
                  <td class="n">{{ p.debit ? '₹' + (p.debit | number: '1.0-0') : '' }}</td>
                  <td class="n">
                    <b>₹{{ p.balance | number: '1.0-0' }}</b>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="6" class="muted">No cash entries yet.</td>
                </tr>
              }
            </table>
          </section>
          <section class="card wide">
            <h2>My bills</h2>
            <table>
              <tr>
                <th>Date</th>
                <th>Site</th>
                <th>Head</th>
                <th>Item</th>
                <th class="n">Amount</th>
                <th></th>
              </tr>
              @for (b of d.bills ?? []; track $index) {
                <tr>
                  <td>{{ b.at | date: 'd MMM' }}</td>
                  <td>{{ b.site }}</td>
                  <td>{{ b.category }}</td>
                  <td>
                    {{ b.item }}
                    @if (b.paidTo) {
                      <small class="muted"> → {{ b.paidTo }}</small>
                    }
                  </td>
                  <td class="n">₹{{ b.amount | number: '1.0-0' }}</td>
                  <td>
                    @if (b.mediaId) {
                      <a [href]="img(b.mediaId)" target="_blank">photo</a>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="6" class="muted">No bills yet.</td>
                </tr>
              }
            </table>
          </section>
        }

        @if (d.role === 'OWNER') {
          @if ((d.rentals ?? []).length) {
            <section class="card">
              <h2>Equipment on hire</h2>
              @for (r of d.rentals; track $index) {
                <div class="row">
                  <span
                    >{{ r.qty }} {{ r.item }} <small class="muted">· {{ r.site }}{{ r.vendor ? ' · ' + r.vendor : '' }}</small></span
                  ><b>₹{{ r.accrued | number: '1.0-0' }}</b>
                </div>
                <p class="muted tiny">{{ r.days }} days · ₹{{ r.perDay | number: '1.0-0' }}/day</p>
              }
            </section>
          }
          @if ((d.indents ?? []).length) {
            <section class="card">
              <h2>Open indents</h2>
              @for (i of d.indents; track i.number) {
                <div class="row">
                  <span
                    >#{{ i.number }} {{ i.items }} <small class="muted">· {{ i.site }}{{ i.dealer ? ' · ' + i.dealer : '' }}</small></span
                  ><span class="tag">{{ i.status }}</span>
                </div>
              }
            </section>
          }
          @if ((d.trades ?? []).length) {
            <section class="card">
              <h2>Trades / subcontractors</h2>
              @for (t of d.trades; track t.name) {
                <div class="row">
                  <span
                    >{{ t.name }} <small class="muted">· {{ t.trade }}</small></span
                  ><span>{{ t.toVerify ? t.toVerify + ' to verify' : '' }} {{ t.toPay ? '· ₹' + (t.toPay | number: '1.0-0') + ' to pay' : '' }}</span>
                </div>
              }
            </section>
          }
        }

        <section class="card wide">
          <h2>Photo gallery</h2>
          <div class="gallery">
            @for (g of d.gallery; track g.mediaId) {
              <a class="ph" [href]="img(g.mediaId)" target="_blank">
                <img [src]="img(g.mediaId)" [alt]="g.caption" loading="lazy" />
                <span
                  ><b>{{ g.kind }}</b> · {{ g.site }} · {{ g.date }}<br />{{ g.caption }}</span
                >
              </a>
            } @empty {
              <p class="muted">No photos yet.</p>
            }
          </div>
        </section>
      </div>
      <footer>Prepared with OCTO · WhatsApp-first site ledger</footer>
    } @else {
      <p class="loading">{{ error() || 'Loading…' }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
      min-height: 100vh;
      background: #f6f7f9;
      color: #1f2a37;
      font:
        14px/1.45 system-ui,
        -apple-system,
        'Segoe UI',
        sans-serif;
      padding: 18px clamp(12px, 3vw, 32px) 40px;
      box-sizing: border-box;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      justify-content: space-between;
      align-items: flex-end;
      background: #0f766e;
      color: #fff;
      padding: 18px 22px;
      border-radius: 16px;
    }
    .brand {
      font-size: 12px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      opacity: 0.85;
    }
    h1 {
      margin: 4px 0 0;
      font-size: 24px;
    }
    .sub {
      margin: 2px 0 0;
      opacity: 0.85;
    }
    .actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .btn,
    .ghost {
      border-radius: 10px;
      padding: 8px 14px;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
    }
    .btn {
      background: #fff;
      color: #0f766e;
      border: 0;
    }
    .ghost {
      background: transparent;
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.5);
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px;
      margin: 14px 0;
    }
    .kpis div {
      background: #fff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 12px 14px;
    }
    .kpis span {
      display: block;
      font-size: 11px;
      color: #6b7280;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .kpis b {
      font-size: 20px;
    }
    .kpis .warn b {
      color: #b45309;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
      gap: 14px;
    }
    .card {
      background: #fff;
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      padding: 16px 18px;
      min-width: 0;
    }
    .card.wide {
      grid-column: 1 / -1;
    }
    h2 {
      margin: 0 0 12px;
      font-size: 15px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      align-items: baseline;
      margin: 6px 0 4px;
    }
    .bar {
      height: 10px;
      background: #f1f5f9;
      border-radius: 6px;
      overflow: hidden;
    }
    .bar.thin {
      height: 6px;
      margin-bottom: 8px;
    }
    .bar i {
      display: block;
      height: 100%;
      background: linear-gradient(90deg, #0f766e, #14b8a6);
      border-radius: 6px;
    }
    .site {
      margin-bottom: 14px;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 6px;
    }
    .chip {
      background: #f1f5f9;
      border-radius: 999px;
      padding: 2px 10px;
      font-size: 12px;
      color: #374151;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th,
    td {
      text-align: left;
      padding: 7px 6px;
      border-bottom: 1px solid #f0f1f3;
      vertical-align: top;
    }
    th {
      font-size: 11px;
      color: #6b7280;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .n {
      text-align: right;
      white-space: nowrap;
    }
    .due {
      color: #b45309;
      font-weight: 600;
    }
    .in {
      color: #047857;
    }
    .muted {
      color: #6b7280;
    }
    .tiny {
      font-size: 12px;
      margin: 0 0 8px;
    }
    .tag {
      font-size: 11px;
      background: #ecfeff;
      color: #0e7490;
      padding: 2px 8px;
      border-radius: 6px;
    }
    .gallery {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
      gap: 10px;
    }
    .ph {
      display: block;
      border: 1px solid #e5e7eb;
      border-radius: 10px;
      overflow: hidden;
      color: inherit;
      text-decoration: none;
      background: #fafafa;
    }
    .ph img {
      width: 100%;
      aspect-ratio: 4 / 3;
      object-fit: cover;
      display: block;
      background: #e5e7eb;
    }
    .ph span {
      display: block;
      padding: 6px 8px;
      font-size: 12px;
      color: #4b5563;
      overflow: hidden;
      text-overflow: ellipsis;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
    }
    .loading {
      text-align: center;
      margin-top: 30vh;
      color: #6b7280;
    }
    footer {
      margin-top: 20px;
      text-align: center;
      color: #9ca3af;
      font-size: 12px;
    }
  `,
})
export class Dashboard implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  readonly d = signal<Summary | null>(null);
  readonly error = signal('');
  readonly maxSite = computed(() => Math.max(0, ...(this.d()?.sites ?? []).map((s) => s.spendAll)));

  ngOnInit() {
    this.load();
  }

  async load() {
    try {
      this.d.set(await firstValueFrom(this.http.get<Summary>('/api/dash/summary')));
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not load the dashboard');
    }
  }

  pct(v: number, max: number) {
    return max > 0 ? Math.max(2, Math.round((v / max) * 100)) : 0;
  }

  img(id: string) {
    return `/api/media/${id}?token=${encodeURIComponent(this.auth.dashToken ?? '')}`;
  }

  csvUrl() {
    return `/api/dash/export.csv?token=${encodeURIComponent(this.auth.dashToken ?? '')}`;
  }

  logout() {
    this.auth.dashToken = null;
    this.router.navigateByUrl('/dash/login');
  }
}
