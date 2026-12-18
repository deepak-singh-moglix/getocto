import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { Khata } from '@octo/shared';

/** Dealer khata opened from a shared WhatsApp link. No login: the link is signed. */
@Component({
  selector: 'octo-khata-page',
  imports: [DatePipe, DecimalPipe],
  template: `
    <main>
      @if (k(); as k) {
        <header>
          <div class="brand">OCTO · Khata</div>
          <h1>{{ k.dealer.name }}</h1>
          <p class="sub">with {{ k.company }}</p>
        </header>
        <section class="kpis">
          <div>
            <span>Total bill</span><b>₹{{ k.billed | number: '1.0-0' }}</b>
          </div>
          <div>
            <span>Paid</span><b>₹{{ k.paid | number: '1.0-0' }}</b>
          </div>
          <div class="due">
            <span>Balance due</span><b>₹{{ k.due | number: '1.0-0' }}</b>
          </div>
        </section>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Qty / Payment</th>
              <th class="n">Bill value</th>
              <th class="n">Paid</th>
              <th class="n">Balance due</th>
            </tr>
          </thead>
          <tbody>
            @for (r of k.rows; track $index) {
              <tr [class.pay]="r.kind === 'PAYMENT'">
                <td>{{ r.at | date: 'd MMM' }}</td>
                <td>
                  {{ r.what }}
                  @if (r.site) {
                    <small> · {{ r.site }}</small>
                  }
                </td>
                <td class="n">{{ r.kind === 'BILL' ? (r.bill != null ? '₹' + (r.bill | number: '1.0-0') : '—') : '' }}</td>
                <td class="n">{{ r.paid ? '₹' + (r.paid | number: '1.0-0') : '' }}</td>
                <td class="n">₹{{ r.balance | number: '1.0-0' }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="5" class="empty">No confirmed deliveries or payments yet.</td>
              </tr>
            }
          </tbody>
        </table>
        @if (k.unpriced || k.pending) {
          <p class="note">
            @if (k.unpriced) {
              {{ k.unpriced }} confirmed challan(s) have no bill amount yet.
            }
            @if (k.pending) {
              {{ k.pending }} delivery(ies) waiting for confirmation are not included.
            }
          </p>
        }
        <footer>Prepared with OCTO · WhatsApp-first site ledger</footer>
      } @else if (error()) {
        <div class="err">{{ error() }}</div>
      } @else {
        <div class="loading">Loading…</div>
      }
    </main>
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
    }
    main {
      max-width: 760px;
      margin: 0 auto;
      padding: 20px 14px 40px;
    }
    header {
      background: #0f766e;
      color: #fff;
      border-radius: 14px;
      padding: 18px 20px;
    }
    .brand {
      font-size: 12px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      opacity: 0.85;
    }
    h1 {
      margin: 6px 0 0;
      font-size: 22px;
    }
    .sub {
      margin: 2px 0 0;
      opacity: 0.85;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin: 12px 0;
    }
    .kpis div {
      background: #fff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 10px 12px;
    }
    .kpis span {
      display: block;
      font-size: 11px;
      color: #6b7280;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .kpis b {
      font-size: 17px;
    }
    .kpis .due b {
      color: #b45309;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      background: #fff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      overflow: hidden;
    }
    th,
    td {
      padding: 9px 10px;
      border-bottom: 1px solid #f0f1f3;
      text-align: left;
      vertical-align: top;
    }
    th {
      font-size: 11px;
      color: #6b7280;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      background: #fafafa;
    }
    .n {
      text-align: right;
      white-space: nowrap;
    }
    tr.pay td {
      color: #047857;
    }
    small {
      color: #6b7280;
    }
    .empty,
    .loading {
      color: #6b7280;
      text-align: center;
      padding: 30px;
    }
    .note {
      color: #6b7280;
      font-size: 12.5px;
    }
    .err {
      margin-top: 30vh;
      text-align: center;
      color: #b91c1c;
    }
    footer {
      margin-top: 18px;
      text-align: center;
      color: #9ca3af;
      font-size: 12px;
    }
    @media (max-width: 520px) {
      th:nth-child(4),
      td:nth-child(4) {
        display: none;
      }
    }
  `,
})
export class KhataPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  readonly k = signal<Khata | null>(null);
  readonly error = signal('');

  async ngOnInit() {
    try {
      this.k.set(await firstValueFrom(this.http.get<Khata>(`/api/public/khata/${this.route.snapshot.paramMap.get('token')}`)));
    } catch {
      this.error.set('This khata link has expired or is invalid. Ask for a new link on WhatsApp.');
    }
  }
}
