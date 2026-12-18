import { Component, computed, inject, signal } from '@angular/core';
import { Store } from '../../store';
import { Icon } from '../../ui/icon';
import { dateTime } from '../../ui/ui.service';
import { ALERT_LABEL, EmptyCompany } from './shared';

@Component({
  selector: 'octo-alerts',
  imports: [Icon, EmptyCompany],
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>Alerts</h1>
          <p>Private signals sent only to the owner: duplicate bills, reused UTRs, unusual rates and dealer disputes.</p>
        </div>
      </div>

      @if (!store.companyId()) {
        <octo-empty-company />
      } @else if (d(); as d) {
        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="bell" [size]="17" />
            <h3>Latest alerts</h3>
            <div class="o-right">
              <div class="o-seg">
                <button [class.on]="kind() === ''" (click)="kind.set('')">All</button>
                @for (k of kinds; track k) {
                  <button [class.on]="kind() === k" (click)="kind.set(k)">{{ labels[k] }}</button>
                }
              </div>
            </div>
          </div>
          <div class="o-list">
            @for (a of filtered(); track a._id) {
              <div class="row">
                <span class="ic" [class.warn]="a.kind === 'RATE_SPIKE'"><octo-icon [name]="icon(a.kind)" [size]="18" /></span>
                <div class="body">
                  <div class="top">
                    <b>{{ labels[a.kind] ?? a.kind }}</b>
                    <span class="o-muted small">{{ dt(a.createdAt) }}</span>
                  </div>
                  <div class="msg">{{ a.message.replace(stars, '') }}</div>
                </div>
              </div>
            } @empty {
              <div class="o-empty">
                <octo-icon name="check" [size]="28" /><b>All clear</b>
                <p>Nothing suspicious detected.</p>
              </div>
            }
          </div>
        </section>
      } @else {
        <div class="o-card"><div class="o-skel" style="height:240px;margin:16px"></div></div>
      }
    </div>
  `,
  styles: `
    .row {
      display: flex;
      gap: 14px;
      align-items: flex-start;
    }
    .ic {
      width: 36px;
      height: 36px;
      border-radius: 9px;
      display: grid;
      place-items: center;
      background: var(--o-danger-soft);
      color: var(--o-danger-ink);
      flex: none;
    }
    .ic.warn {
      background: var(--o-warn-soft);
      color: var(--o-warn-ink);
    }
    .body {
      flex: 1;
      min-width: 0;
      display: grid;
      gap: 3px;
    }
    .top {
      display: flex;
      gap: 10px;
      align-items: baseline;
      justify-content: space-between;
    }
    .msg {
      color: var(--o-text-2);
      font-size: 13.5px;
      white-space: pre-line;
    }
    .small {
      font-size: 12px;
      white-space: nowrap;
    }
  `,
})
export class AlertsPage {
  readonly store = inject(Store);
  readonly d = computed(() => this.store.dashboard());
  readonly dt = dateTime;
  readonly labels = ALERT_LABEL;
  readonly kinds = Object.keys(ALERT_LABEL);
  readonly kind = signal('');
  readonly stars = /\*/g;
  readonly filtered = computed(() => (this.d()?.alerts ?? []).filter((a: any) => !this.kind() || a.kind === this.kind()));

  icon(kind: string) {
    return kind === 'RATE_SPIKE' ? 'activity' : kind === 'DISPUTE' ? 'truck' : 'alert';
  }
}
