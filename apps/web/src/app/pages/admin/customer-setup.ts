import { Component, computed, input } from '@angular/core';
import type { CustomerSetup, SetupStepKey } from '@octo/shared';
import { Icon } from '../../ui/icon';
import { shortDate } from './biz';

const STEP: Record<SetupStepKey, string> = {
  site: 'Add a site',
  team: 'Add the team',
  expense: 'First expense',
  material: 'First delivery',
};

/** A customer's first-week setup: the 4 steps, when each was done, and the 11 AM nudge. */
@Component({
  selector: 'octo-customer-setup',
  imports: [Icon],
  template: `
    @let s = setup();
    <section class="o-card">
      <div class="o-card-head">
        <octo-icon name="check" [size]="17" />
        <h3>Setup</h3>
        <span class="o-badge" [class.success]="!s.next" [class.warn]="!!s.next">{{ s.next ? s.done.length + '/' + s.total : 'Done' }}</span>
      </div>
      <div class="o-card-body">
        <div
          class="bar"
          role="progressbar"
          [attr.aria-valuenow]="s.done.length"
          aria-valuemin="0"
          [attr.aria-valuemax]="s.total"
          [attr.aria-label]="s.done.length + ' of ' + s.total + ' setup steps done'"
        >
          <span [style.width.%]="(s.done.length / s.total) * 100"></span>
        </div>
        <ol class="steps">
          @for (st of s.steps; track st.step) {
            <li [class.done]="st.done" [class.next]="st.step === s.next">
              <span class="dot" aria-hidden="true">
                @if (st.done) {
                  <octo-icon name="check" [size]="13" />
                }
              </span>
              <div class="txt">
                <b>{{ label[st.step] }}</b>
                @if (st.step === s.next) {
                  <span class="o-badge warn sm">Next</span>
                }
                <span class="o-muted small">{{ stepLine(st) }}</span>
              </div>
            </li>
          }
        </ol>
        <p class="nudge" [class.ended]="s.nudge.state === 'ended'">
          <octo-icon [name]="s.nudge.state === 'done' ? 'check' : 'clock'" [size]="14" />
          <span>{{ nudgeLine() }}</span>
        </p>
      </div>
    </section>
  `,
  styles: `
    .o-card-head .o-badge {
      margin-left: auto;
    }
    .bar {
      height: 6px;
      border-radius: 99px;
      background: var(--o-surface-2);
      overflow: hidden;
      margin-bottom: 14px;
    }
    .bar span {
      display: block;
      height: 100%;
      background: var(--o-primary);
      border-radius: inherit;
      transition: width 0.3s;
    }
    .steps {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 12px;
    }
    .steps li {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      min-width: 0;
    }
    .dot {
      flex: none;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      border: 2px solid var(--o-border-strong);
      display: grid;
      place-items: center;
      margin-top: 1px;
    }
    li.done .dot {
      background: var(--o-primary);
      border-color: var(--o-primary);
      color: #fff;
    }
    li.next .dot {
      border-color: var(--o-warn-ink);
    }
    .txt {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 2px 8px;
      min-width: 0;
    }
    .txt .small {
      flex-basis: 100%;
      overflow-wrap: anywhere;
    }
    li:not(.done):not(.next) b {
      color: var(--o-text-2);
      font-weight: 500;
    }
    .o-badge.sm {
      font-size: 11px;
      padding: 1px 7px;
    }
    .nudge {
      display: flex;
      gap: 8px;
      align-items: flex-start;
      margin: 16px 0 0;
      padding-top: 12px;
      border-top: 1px solid var(--o-border);
      font-size: 13px;
      color: var(--o-text-2);
    }
    .nudge octo-icon {
      flex: none;
      margin-top: 2px;
    }
    .nudge.ended {
      color: var(--o-warn-ink);
    }
  `,
})
export class CustomerSetupCard {
  readonly setup = input.required<CustomerSetup>();
  readonly label = STEP;

  stepLine(st: CustomerSetup['steps'][number]): string {
    if (!st.done) return 'Not yet';
    const when = st.at ? shortDate(st.at) : null;
    return [st.detail, when].filter(Boolean).join(' · ') || 'Done';
  }

  readonly nudgeLine = computed(() => {
    const { nudge: n, next, total, done } = this.setup();
    const left = total - done.length;
    switch (n.state) {
      case 'done':
        return n.doneAt ? `Setup finished ${shortDate(n.doneAt)}. No more nudges.` : 'All steps done. No more nudges.';
      case 'upcoming':
        return `First setup nudge at 11 AM on ${shortDate(n.from)}.`;
      case 'ended':
        return `First week over: the last nudge was due ${shortDate(n.until)}, ${left} step${left === 1 ? '' : 's'} left. No more nudges.`;
      default:
        return `Daily 11 AM nudge for "${next ? STEP[next].toLowerCase() : ''}", last one ${shortDate(n.until)}. Last sent: ${n.lastOn ? shortDate(n.lastOn) : 'not yet'}.`;
    }
  });
}
