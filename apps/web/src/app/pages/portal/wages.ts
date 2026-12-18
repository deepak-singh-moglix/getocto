import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { WageSheetView } from '@octo/shared';
import { inr, Portal, when } from './portal';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * A site's weekly hafta sheet: each worker's days × rate − advances. The owner approves it
 * (supervisors get it on WhatsApp to pay) or marks it paid; pay day can be changed here.
 */
@Component({
  selector: 'pt-wages',
  imports: [FormsModule],
  styles: `
    .wk {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .wk b {
      font-variant-numeric: tabular-nums;
    }
    .foot {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      margin-top: 12px;
    }
    .foot .sum {
      font-size: 1.1rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      margin-right: auto;
    }
    .payday {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 13px;
      color: var(--p-ink-2);
      margin-top: 12px;
    }
    .payday select {
      height: 34px;
      border: 1px solid var(--p-line);
      border-radius: 10px;
      padding: 0 8px;
      font: inherit;
      background: #fff;
    }
    .rows {
      display: grid;
      margin-top: 10px;
      border-top: 1px solid var(--p-line);
    }
    .row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 2px 12px;
      padding: 10px 0;
      border-bottom: 1px solid var(--p-line);
    }
    .row .who .muted {
      margin-left: 6px;
      font-size: 13px;
    }
    .row .how span:first-child {
      font-weight: 400;
    }
    .row .amt {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    .row .how {
      grid-column: 1 / -1;
      display: flex;
      flex-wrap: wrap;
      gap: 2px 10px;
      font-size: 12.5px;
      color: var(--p-ink-2);
      font-variant-numeric: tabular-nums;
    }
    .row.neg .amt {
      color: var(--p-ink-3);
    }
    .row .carry {
      color: var(--p-warn);
    }
    .err {
      color: var(--p-bad);
      font-size: 13px;
      margin: 8px 0 0;
    }
  `,
  template: `
    <section class="card">
      <div class="ch">
        <h2>Hafta sheet</h2>
        @if (d(); as d) {
          <span class="r tag" [class.warn]="d.status === 'OPEN' && d.total > 0" [class.ok]="d.status !== 'OPEN'">{{ statusLabel(d) }}</span>
        }
      </div>
      @if (d(); as d) {
        <div class="wk">
          <button class="btn sm" type="button" (click)="go(d.prevWeek)" aria-label="Previous week">‹</button>
          <b>{{ d.week.label }}</b>
          @if (d.running) {
            <span class="muted small">so far</span>
          }
          @if (d.nextWeek) {
            <button class="btn sm" type="button" (click)="go(d.nextWeek)" aria-label="Next week">›</button>
          }
        </div>
        <div class="rows">
          @for (l of d.lines; track l.name) {
            <div class="row" [class.neg]="l.net <= 0">
              <div class="who">
                <b>{{ l.name }}</b> <span class="muted">{{ l.kind }}</span>
              </div>
              <div class="amt">{{ l.net > 0 ? inr(l.net) : l.net === 0 ? 'Nil' : '–' }}</div>
              <div class="how">
                <span>{{ l.days }} {{ l.days === 1 ? 'day' : 'days' }} × {{ inr(l.rate) }} = {{ inr(l.gross) }}</span>
                @if (l.advance) {
                  <span>− {{ inr(l.advance) }} advance</span>
                }
                @if (l.paid) {
                  <span>− {{ inr(l.paid) }} already paid</span>
                }
                @if (l.carry < 0) {
                  <span>− {{ inr(-l.carry) }} from last week</span>
                }
                @if (l.net < 0) {
                  <span class="carry">{{ inr(-l.net) }} advance carries to next week</span>
                }
              </div>
            </div>
          } @empty {
            <p class="empty">No haazri for any worker in this week.</p>
          }
        </div>
        <div class="foot">
          <span class="sum">Total {{ inr(d.total) }}</span>
          @if (owner() && d.status !== 'PAID' && d.total > 0) {
            @if (d.status === 'OPEN') {
              <button class="btn primary" type="button" [disabled]="busy()" (click)="act('approve')">Approve</button>
            }
            <button class="btn" type="button" [disabled]="busy()" (click)="act('pay')">I paid it</button>
          }
        </div>
        @if (note(d); as n) {
          <p class="small muted" style="margin:8px 0 0">{{ n }}</p>
        }
        @if (error()) {
          <p class="err">{{ error() }}</p>
        }
        @if (owner()) {
          <label class="payday"
            >Pay day
            <select [ngModel]="d.wageDay" (ngModelChange)="setDay($event)" name="payday" aria-label="Pay day">
              @for (n of days; track $index) {
                <option [ngValue]="$index">{{ n }}</option>
              }
            </select>
            <span>Each week ends on this day. The owner gets the sheet on WhatsApp at 5 pm.</span>
          </label>
        }
      } @else {
        <p class="empty">{{ error() || 'Loading…' }}</p>
      }
    </section>
  `,
})
export class PtWages {
  readonly p = inject(Portal);
  readonly siteId = input.required<string>();
  readonly owner = input(false);
  readonly d = signal<WageSheetView | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly days = DAYS;
  readonly inr = inr;
  private week: string | null = null;

  constructor() {
    effect(() => {
      this.siteId();
      this.week = null;
      this.load();
    });
  }

  async load() {
    try {
      this.d.set(await this.p.get<WageSheetView>('/wages', false, { site: this.siteId(), ...(this.week ? { week: this.week } : {}) }));
      this.error.set('');
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not load the hafta sheet.');
    }
  }

  go(week: string) {
    this.week = week;
    this.load();
  }

  async act(action: 'approve' | 'pay') {
    const d = this.d();
    if (!d) return;
    this.busy.set(true);
    this.error.set('');
    try {
      this.d.set(await this.p.post<WageSheetView>(`/wages/${action}`, { site: d.site.id, week: d.week.to }));
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'That did not work. Try again.');
    } finally {
      this.busy.set(false);
    }
  }

  async setDay(day: number) {
    try {
      await this.p.post('/settings/wage-day', { day });
      this.week = null;
      await this.load();
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not change the pay day.');
    }
  }

  statusLabel(d: WageSheetView) {
    if (d.status === 'PAID') return 'Paid';
    if (d.status === 'APPROVED') return 'Approved';
    return d.total > 0 ? 'Waiting for approval' : 'Nothing to pay';
  }

  note(d: WageSheetView) {
    if (d.status === 'PAID') return `Paid ${when(d.paidAt!)}. Booked under Labour.`;
    if (d.status === 'APPROVED') return `Approved ${when(d.approvedAt!)}. The site supervisor pays it from site cash on WhatsApp.`;
    return d.running ? 'The week is not over: days and advances can still change.' : '';
  }
}
