import { Component, inject, OnInit, signal } from '@angular/core';
import { Portal, when } from './portal';
import type { AlertRow } from '@octo/shared';

/** Private alerts: duplicate bills, reused UTRs, rate spikes, disputes. */
@Component({
  selector: 'pt-alerts',
  template: `
    <div class="head">
      <div>
        <h1>Alerts</h1>
        <p>Only you see these: duplicate bills, reused UPI references, unusual rates, dealer disputes and budget warnings.</p>
      </div>
    </div>
    @if (rows(); as rows) {
      <section class="card">
        @for (a of rows; track a.id) {
          <div style="padding:12px 0;border-bottom:1px solid var(--p-line)">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <b>{{ label(a.kind) }}</b><span class="tag" [class.warn]="a.status === 'OPEN'" [class.ok]="a.status === 'APPROVED' || a.status === 'REJECTED'">{{
                a.status === 'OPEN' ? 'Open' : a.status === 'APPROVED' ? 'Approved' : a.status === 'INFO' ? 'For your information' : 'Removed'
              }}</span
              ><span class="small muted">{{ when(a.at) }}</span>
            </div>
            <p style="margin:6px 0 0;white-space:pre-line;color:var(--p-ink-2)">{{ a.message }}</p>
          </div>
        } @empty {
          <p class="empty">All clear. Nothing suspicious found.</p>
        }
      </section>
    } @else {
      <div class="card empty">Loading…</div>
    }
  `,
})
export class PortalAlerts implements OnInit {
  readonly p = inject(Portal);
  readonly rows = signal<AlertRow[] | null>(null);
  readonly when = when;

  async ngOnInit() {
    this.rows.set(await this.p.get<AlertRow[]>('/alerts', false));
  }

  label(k: string) {
    return (
      (
        {
          DUPLICATE_BILL: '🧾 Duplicate bill',
          DUPLICATE_UTR: '🔁 UPI reference used twice',
          RATE_SPIKE: '📈 Unusual rate',
          DISPUTE: '⚠️ Delivery dispute',
          BUDGET: '💰 Budget',
        } as Record<string, string>
      )[k] ?? k
    );
  }
}
