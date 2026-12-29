import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { ErasurePreview, ErasureResult } from '@octo/shared';
import { Icon } from '../../ui/icon';
import { Ui } from '../../ui/ui.service';
import { AdminApi } from './biz';

const SCOPE: Record<ErasurePreview['scope'], { title: string; tone: string }> = {
  company: { title: 'Owner: the whole company is deleted', tone: 'danger' },
  person: { title: 'Their login and chats are deleted; the company’s books stay', tone: 'warn' },
  chats: { title: 'No account: only chats and logs', tone: 'warn' },
  none: { title: 'Nothing stored', tone: '' },
};

/**
 * Admin "Delete a number": look the number up, see what goes, then delete after one confirmation
 * that lists every collection and its count. Opened from a customer page with ?phone=.
 */
@Component({
  selector: 'octo-erase',
  imports: [Icon, FormsModule, RouterLink],
  templateUrl: './erase.html',
  styleUrl: './erase.scss',
})
export class ErasePage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly ui = inject(Ui);
  private readonly route = inject(ActivatedRoute);
  readonly scopes = SCOPE;

  phone = '';
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly preview = signal<ErasurePreview | null>(null);
  readonly result = signal<ErasureResult | null>(null);

  readonly total = computed(() => this.preview()?.items.reduce((a, i) => a + i.count, 0) ?? 0);
  readonly canDelete = computed(() => {
    const p = this.preview();
    return !!p && p.scope !== 'none' && !p.blockers.length;
  });

  ngOnInit() {
    const q = this.route.snapshot.queryParamMap.get('phone');
    if (q) {
      this.phone = q;
      void this.lookUp();
    }
  }

  async lookUp() {
    this.reset();
    await this.call(async () => this.preview.set(await this.api.post<ErasurePreview>('/erase/preview', { phone: this.phone })));
  }

  async erase() {
    const p = this.preview();
    if (!p || !this.canDelete()) return;
    const what = p.company ? `${p.company.name} and everything in it` : `the OCTO account and chats of ${p.phone}`;
    const ok = await this.ui.confirm({
      title: `Delete ${p.phone}?`,
      message: `Are you sure? This deletes ${what}: ${this.total()} records from these collections. It cannot be undone.`,
      items: p.items,
      confirmLabel: 'Yes, delete',
      danger: true,
    });
    if (!ok) return;
    await this.call(async () => {
      const r = await this.api.post<ErasureResult>('/erase/confirm', { phone: this.phone, fingerprint: p.fingerprint });
      this.result.set(r);
      this.preview.set(null);
      this.ui.notify(`Deleted ${r.total} records for ${r.phone}`);
    });
  }

  /** Back to an empty form, for the next number. */
  startOver() {
    this.phone = '';
    this.reset();
  }

  private reset() {
    this.preview.set(null);
    this.result.set(null);
    this.error.set(null);
  }

  private async call(fn: () => Promise<void>) {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
    } catch (e: any) {
      this.error.set(e?.error?.message ?? e?.message ?? 'Something went wrong');
    } finally {
      this.busy.set(false);
    }
  }
}
