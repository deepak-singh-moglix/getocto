import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { fmtDay, INDENT, inr, JOB, lakh, Portal, RECEIPT, Shares, Trend, when } from './portal';
import type { BudgetView, SiteDetail as SiteData } from '@octo/shared';
import { PtBudget } from './budget';
import { PtWages } from './wages';

type Tab = 'summary' | 'money' | 'material' | 'labour' | 'progress' | 'bills';

/** One site in full: money, material, labour, subcontractors, daily progress and client bills. */
@Component({
  selector: 'pt-site',
  imports: [Trend, Shares, FormsModule, PtBudget, PtWages],
  templateUrl: './site.html',
})
export class PortalSite {
  readonly id = input.required<string>();
  readonly p = inject(Portal);
  readonly d = signal<SiteData | null>(null);
  readonly error = signal('');
  readonly tab = signal<Tab>('summary');
  readonly q = signal('');
  readonly tabs: { id: Tab; label: string }[] = [
    { id: 'summary', label: 'Summary' },
    { id: 'money', label: 'Money' },
    { id: 'material', label: 'Material' },
    { id: 'labour', label: 'Labour' },
    { id: 'progress', label: 'Progress & photos' },
    { id: 'bills', label: 'Client bills' },
  ];
  readonly inr = inr;
  readonly lakh = lakh;
  readonly when = when;
  readonly fmtDay = fmtDay;
  readonly receipt = RECEIPT;
  readonly job = JOB;
  readonly indent = INDENT;
  readonly entries = computed(() => {
    const q = this.q().trim().toLowerCase();
    const rows = this.d()?.entries ?? [];
    return q ? rows.filter((e) => [e.item, e.paidTo, e.by, e.category].some((x) => x?.toLowerCase().includes(q))) : rows;
  });

  constructor() {
    let last = '';
    effect(() => {
      const id = this.id();
      this.p.from();
      this.p.to();
      if (id !== last) {
        this.d.set(null);
        this.tab.set('summary');
        last = id;
      }
      this.load(id);
    });
  }

  onBudget(v: BudgetView | null) {
    const d = this.d();
    if (d) this.d.set({ ...d, budget: v });
  }

  async load(id: string) {
    try {
      this.d.set(await this.p.get<SiteData>(`/site/${id}`));
      this.error.set('');
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not load this site.');
    }
  }
}
