import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { inr, lakh, Portal, when } from './portal';
import type { LedgerRow as Row, RemovedEntry } from '@octo/shared';

/** The full ledger across sites with filters and totals. */
@Component({
  selector: 'pt-money',
  imports: [FormsModule],
  templateUrl: './money.html',
  styleUrl: './money.scss',
})
export class PortalMoney {
  readonly p = inject(Portal);
  readonly rows = signal<Row[] | null>(null);
  readonly site = signal('');
  readonly kind = signal<'' | 'EXPENSE' | 'IMPREST'>('');
  readonly q = signal('');
  readonly limit = signal(200);
  readonly kinds = [
    { id: '' as const, label: 'All' },
    { id: 'EXPENSE' as const, label: 'Spends' },
    { id: 'IMPREST' as const, label: 'Cash given' },
  ];
  readonly inr = inr;
  readonly lakh = lakh;
  readonly when = when;
  readonly filtered = computed(() => {
    const q = this.q().trim().toLowerCase();
    return (this.rows() ?? []).filter(
      (e) => (!this.kind() || e.kind === this.kind()) && (!q || [e.item, e.paidTo, e.by, e.holder, e.category].some((x) => x?.toLowerCase().includes(q))),
    );
  });
  readonly shown = computed(() => this.filtered().slice(0, this.limit()));
  /** Only the owner removes entries; a supervisor uses [Undo] in the chat. */
  readonly canRemove = computed(() => this.p.me()?.role === 'OWNER');
  /** The entry being removed: every line saved with it goes too. */
  readonly removing = signal<{ groupId: string; lines: Row[]; total: number } | null>(null);
  readonly reason = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly note = signal<string | null>(null);
  /** Bumped to load the rows again after a removal. */
  private readonly reload = signal(0);
  readonly totals = computed(() => {
    const f = this.filtered();
    const exp = f.filter((e) => e.kind === 'EXPENSE' && !e.personal);
    const sum = (xs: Row[]) => xs.reduce((a, b) => a + b.amount, 0);
    return {
      spent: sum(exp),
      cash: sum(exp.filter((e) => e.mode !== 'UPI')),
      upi: sum(exp.filter((e) => e.mode === 'UPI')),
      given: sum(f.filter((e) => e.kind === 'IMPREST')),
      count: f.length,
    };
  });

  ask(e: Row) {
    const lines = (this.rows() ?? []).filter((r) => r.groupId === e.groupId);
    this.reason.set('');
    this.error.set(null);
    this.removing.set({ groupId: e.groupId!, lines, total: lines.reduce((a, b) => a + b.amount, 0) });
  }

  close() {
    if (!this.busy()) this.removing.set(null);
  }

  async remove(groupId: string) {
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await this.p.post<RemovedEntry>(`/ledger/${encodeURIComponent(groupId)}/remove`, { reason: this.reason().trim() });
      this.removing.set(null);
      this.note.set(`Removed ${inr(r.amount)}. Site cash is updated.`);
      setTimeout(() => this.note.set(null), 4000);
      this.reload.update((n) => n + 1);
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not remove it. Try again.');
    } finally {
      this.busy.set(false);
    }
  }

  constructor() {
    effect(() => {
      this.reload();
      const extra: Record<string, string> = this.site() ? { site: this.site() } : {};
      this.p.from();
      this.p.to();
      this.rows.set(null);
      this.limit.set(200);
      this.p.get<Row[]>('/ledger', true, extra).then((r) => this.rows.set(r));
    });
  }
}
