import { Component, computed, effect, inject, signal } from '@angular/core';
import { fmtDay, inr, JOB, Portal, when } from './portal';
import type { LabourGrid as Labour } from '@octo/shared';

/** Haazri across sites (heads per day) and subcontractor work. */
@Component({
  selector: 'pt-labour',
  template: `
    <div class="head">
      <div>
        <h1>Labour</h1>
        <p>Morning haazri head count per site · {{ p.rangeLabel() }}</p>
      </div>
      <div class="actions"><a class="btn" [href]="p.reportUrl('labour', 'csv')">⬇ Labour sheet (CSV)</a></div>
    </div>
    @if (d(); as d) {
      <section class="card">
        <div class="tw">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                @for (s of d.sites; track s.id) {
                  <th class="num">{{ s.name }}</th>
                }
                <th class="num">Total</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.day) {
                <tr>
                  <td class="nowrap">{{ fmtDay(r.day) }}</td>
                  @for (s of d.sites; track s.id) {
                    <td class="num" [class.muted]="r.bySite[s.id] == null">{{ r.bySite[s.id] ?? '–' }}</td>
                  }
                  <td class="num">
                    <b>{{ total(r) }}</b>
                  </td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <td>Man-days</td>
                @for (s of d.sites; track s.id) {
                  <td class="num">{{ siteTotal(s.id) }}</td>
                }
                <td class="num">{{ grand() }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
      <section class="card">
        <h2>Subcontractor work and payment requests</h2>
        <div class="tw">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Site</th>
                <th>Who</th>
                <th>Work / request</th>
                <th class="num">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              @for (t of d.trades; track $index) {
                <tr>
                  <td class="nowrap">{{ when(t.at) }}</td>
                  <td>{{ t.site }}</td>
                  <td>
                    <b>{{ t.trade }}</b><span class="sub">{{ t.type }}</span>
                  </td>
                  <td>{{ t.kind === 'PAYOUT' ? 'Payment request' : 'Work' }}: {{ t.work || '–' }}</td>
                  <td class="num">
                    {{ t.amount ? inr(t.amount) : '–' }}
                    @if (t.paid) {
                      <span class="sub">paid {{ inr(t.paid) }}</span>
                    }
                  </td>
                  <td>
                    <span class="tag {{ job[t.status]?.tone }}">{{ job[t.status]?.label ?? t.status }}</span>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="6" class="empty">No subcontractor work in these dates.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    } @else {
      <div class="card empty">Loading…</div>
    }
  `,
})
export class PortalLabour {
  readonly p = inject(Portal);
  readonly d = signal<Labour | null>(null);
  readonly inr = inr;
  readonly when = when;
  readonly fmtDay = fmtDay;
  readonly job = JOB;
  /** Newest first, and skip days with no haazri anywhere when the range is long. */
  readonly rows = computed(() => {
    const g = [...(this.d()?.grid ?? [])].reverse();
    return g.length > 14 ? g.filter((r) => Object.values(r.bySite).some((v) => v != null)) : g;
  });

  constructor() {
    effect(() => {
      this.p.from();
      this.p.to();
      this.p.get<Labour>('/labour').then((d) => this.d.set(d));
    });
  }

  total(r: { bySite: Record<string, number | null> }) {
    return Object.values(r.bySite).reduce<number>((a, v) => a + (v ?? 0), 0);
  }
  siteTotal(id: string) {
    return (this.d()?.grid ?? []).reduce((a, r) => a + (r.bySite[id] ?? 0), 0);
  }
  grand() {
    return (this.d()?.grid ?? []).reduce((a, r) => a + this.total(r), 0);
  }
}
