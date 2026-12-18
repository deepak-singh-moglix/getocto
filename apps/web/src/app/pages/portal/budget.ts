import { Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { BudgetLineView, BudgetView } from '@octo/shared';
import { fmtDay, inr, lakh, Portal } from './portal';

/** Expense heads a budget can be set for (the API's categories, minus personal spend). */
export const BUDGET_HEADS: { id: string; label: string }[] = [
  { id: 'MATERIAL', label: 'Material' },
  { id: 'LABOUR', label: 'Labour' },
  { id: 'EQUIPMENT', label: 'Equipment/Machine' },
  { id: 'FUEL', label: 'Fuel' },
  { id: 'TRANSPORT', label: 'Transport' },
  { id: 'FOOD', label: 'Food/Chai' },
  { id: 'PETTY', label: 'Petty' },
  { id: 'OTHER', label: 'Other' },
];

interface Row {
  category: string;
  amount: number | null;
}

/**
 * A site's budget for the whole project: each line against what is spent, and when the money
 * runs out at the current speed. The owner edits it here (or on WhatsApp).
 */
@Component({
  selector: 'pt-budget',
  imports: [FormsModule],
  styles: `
    .bl {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 4px 10px;
      margin-bottom: 14px;
      font-size: 13.5px;
      align-items: baseline;
    }
    .bl .bv {
      font-weight: 650;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    .bl .bar {
      grid-column: 1 / -1;
      height: 8px;
      background: var(--p-bg);
      border-radius: 5px;
      overflow: hidden;
    }
    .bl .bar span {
      display: block;
      height: 100%;
      border-radius: 5px;
      background: var(--p-ok);
    }
    .bl .bar span.warn {
      background: var(--p-warn);
    }
    .bl .bar span.bad {
      background: var(--p-bad);
    }
    .bl .sub {
      grid-column: 1 / -1;
      font-size: 12.5px;
      color: var(--p-ink-2);
    }
    .speed {
      margin: 2px 0 0;
      font-size: 13px;
      color: var(--p-ink-2);
    }
    form {
      display: grid;
      gap: 12px;
    }
    .fr {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
      gap: 8px;
      align-items: center;
    }
    .fr.total {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
    .fr label,
    .fr .lbl {
      font-size: 13px;
      font-weight: 600;
      color: var(--p-ink-2);
    }
    .fr select,
    .fr input {
      width: 100%;
      min-width: 0;
      height: 38px;
      border: 1px solid var(--p-line);
      border-radius: 10px;
      padding: 0 10px;
      font: inherit;
      background: #fff;
    }
    .hint {
      grid-column: 1 / -1;
      font-size: 12px;
      color: var(--p-ink-3);
      margin-top: -4px;
    }
    .x {
      width: 38px;
      height: 38px;
      border: 1px solid var(--p-line);
      background: #fff;
      border-radius: 10px;
      cursor: pointer;
      font: inherit;
      color: var(--p-ink-2);
    }
    .acts {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .err {
      color: var(--p-bad);
      font-size: 13px;
      margin: 0;
    }
    @media (max-width: 480px) {
      .fr {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .fr select {
        grid-column: 1 / -1;
      }
    }
  `,
  template: `
    <section class="card">
      <div class="ch">
        <h2>Budget</h2>
        <span class="r small muted">whole project</span>
        @if (owner() && !editing()) {
          <button class="btn sm" type="button" (click)="edit()">{{ view() ? 'Edit' : 'Set budget' }}</button>
        }
      </div>
      @if (editing()) {
        <form (ngSubmit)="save()">
          <div class="fr total">
            <label for="bt-total">Total for the site (₹)</label>
            <input id="bt-total" type="number" inputmode="numeric" min="0" step="1000" placeholder="e.g. 5000000" [(ngModel)]="total" name="total" />
            <span class="hint">{{ total ? lakh(total) : 'Leave empty for no total' }}</span>
          </div>
          @for (r of rows(); track $index; let i = $index) {
            <div class="fr">
              <select [(ngModel)]="r.category" [name]="'c' + i" aria-label="Expense head">
                @for (h of heads; track h.id) {
                  <option [value]="h.id">{{ h.label }}</option>
                }
              </select>
              <input
                type="number"
                inputmode="numeric"
                min="0"
                step="1000"
                placeholder="₹"
                [(ngModel)]="r.amount"
                [name]="'a' + i"
                aria-label="Budget for this head (₹)"
              />
              <button class="x" type="button" (click)="remove(i)" aria-label="Remove this head">✕</button>
              @if (r.amount) {
                <span class="hint">{{ lakh(r.amount) }}</span>
              }
            </div>
          }
          <div class="acts">
            <button class="btn sm" type="button" (click)="add()">+ Budget for a head</button>
          </div>
          @if (error()) {
            <p class="err">{{ error() }}</p>
          }
          <div class="acts">
            <button class="btn primary" type="submit" [disabled]="saving()">{{ saving() ? 'Saving…' : 'Save budget' }}</button>
            <button class="btn" type="button" (click)="editing.set(false)">Cancel</button>
          </div>
        </form>
      } @else if (view(); as v) {
        @for (l of v.lines; track l.key) {
          <div class="bl">
            <span
              ><b>{{ l.label }}</b></span
            >
            <span class="bv"
              >{{ inr(l.spent) }} <span class="muted">/ {{ inr(l.budget) }}</span></span
            >
            <div class="bar" role="img" [attr.aria-label]="l.label + ': ' + l.pct + '% used'">
              <span [class.warn]="l.pct >= 80 && l.pct < 100" [class.bad]="l.pct >= 100" [style.width.%]="l.pct > 100 ? 100 : l.pct"></span>
            </div>
            <span class="sub">
              <span class="tag" [class.ok]="l.pct < 80" [class.warn]="l.pct >= 80 && l.pct < 100" [class.bad]="l.pct >= 100">{{ l.pct }}% used</span>
              {{ l.left >= 0 ? lakh(l.left) + ' left' : lakh(-l.left) + ' over budget' }}
            </span>
          </div>
        }
        @if (speed(v.lines[0], v.recentDays); as s) {
          <p class="speed">{{ s }}</p>
        }
      } @else {
        <p class="empty">
          No budget for this site yet.
          @if (owner()) {
            Set one here, or on WhatsApp: “{{ siteName() }} budget 50 lakh”.
          }
        </p>
      }
    </section>
  `,
})
export class PtBudget {
  readonly p = inject(Portal);
  readonly siteId = input.required<string>();
  readonly siteName = input.required<string>();
  readonly view = input<BudgetView | null>(null);
  readonly owner = input(false);
  readonly saved = output<BudgetView | null>();
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly rows = signal<Row[]>([]);
  readonly heads = BUDGET_HEADS;
  readonly inr = inr;
  readonly lakh = lakh;
  total: number | null = null;

  edit() {
    const v = this.view();
    this.total = v?.lines.find((l) => l.key === 'TOTAL')?.budget ?? null;
    this.rows.set((v?.lines ?? []).filter((l) => l.key !== 'TOTAL').map((l) => ({ category: l.key, amount: l.budget })));
    this.error.set('');
    this.editing.set(true);
  }

  add() {
    const used = new Set(this.rows().map((r) => r.category));
    this.rows.update((r) => [...r, { category: this.heads.find((h) => !used.has(h.id))?.id ?? 'OTHER', amount: null }]);
  }

  remove(i: number) {
    this.rows.update((r) => r.filter((_, j) => j !== i));
  }

  async save() {
    const cats = this.rows().filter((r) => r.amount && r.amount > 0);
    if (new Set(cats.map((c) => c.category)).size !== cats.length) return this.error.set('Each head only once.');
    this.saving.set(true);
    this.error.set('');
    try {
      const v = await this.p.post<BudgetView | null>(`/site/${this.siteId()}/budget`, {
        total: this.total || null,
        categories: cats.map((c) => ({ category: c.category, amount: Number(c.amount) })),
      });
      this.saved.emit(v);
      this.editing.set(false);
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not save the budget.');
    } finally {
      this.saving.set(false);
    }
  }

  /** "At ₹85,000 a day (last 30 days), the budget lasts about 14 more days, to 27 Dec." */
  speed(l: BudgetLineView | undefined, days: number) {
    if (!l || l.left <= 0) return '';
    const p = l.projection;
    const what = l.key === 'TOTAL' ? 'the budget' : `the ${l.label} budget`;
    const span = days === 1 ? 'today' : `the last ${days} days`;
    if (p.perDay === 0) return `No spend in ${span}.`;
    if (!p.daysLeft) return `Spending ${inr(p.perDay)} a day so far. A run-out date shows after a week of spend.`;
    return `At ${inr(p.perDay)} a day (${span}), ${what} lasts about ${p.daysLeft} more day${p.daysLeft === 1 ? '' : 's'}${p.runsOutOn ? `, to ${fmtDay(p.runsOutOn)}` : ''}.`;
  }
}
