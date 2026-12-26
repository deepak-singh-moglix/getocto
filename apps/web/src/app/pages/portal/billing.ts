import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { BillingView, InvoicePartyView } from '@octo/shared';
import { Auth } from '../../auth';
import { InvoiceShare } from '../../ui/invoice-share';
import { inr } from '../../ui/ui.service';
import { Portal } from './portal';

const STATUS: Record<string, { label: string; tone: string }> = {
  trialing: { label: 'Free trial', tone: 'ok' },
  active: { label: 'Active', tone: 'ok' },
  past_due: { label: 'Payment due', tone: 'warn' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
  free: { label: 'Free', tone: 'ok' },
};
export const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '–';

/** OCTO's own subscription: status, auto-pay on Razorpay, coupon, payment history. */
@Component({
  selector: 'pt-billing',
  imports: [FormsModule, InvoiceShare],
  templateUrl: './billing.html',
  styleUrl: './billing.scss',
})
export class PortalBilling implements OnInit {
  readonly p = inject(Portal);
  readonly b = signal<BillingView | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly note = signal('');
  readonly confirming = signal(false);
  readonly cancelNote = signal('');
  readonly status = computed(() => STATUS[this.b()?.status ?? ''] ?? { label: '', tone: '' });
  readonly paid = computed(() => (this.b()?.payments ?? []).filter((p) => p.status === 'captured'));
  readonly savedNote = signal('');
  private readonly auth = inject(Auth);
  det: InvoicePartyView = { name: '', gstin: null, address: null };
  readonly inr = inr;
  readonly day = day;
  code = '';

  async ngOnInit() {
    try {
      const b = await this.p.get<BillingView>('/billing', false);
      this.b.set(b);
      this.det = { ...b.details };
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not load your subscription.');
    }
  }

  /** Opens in a new tab; the token rides in the URL as a link cannot send a header. */
  pdfUrl(id: string) {
    return `/api/dash/billing/invoices/${id}.pdf?token=${encodeURIComponent(this.auth.dashToken ?? '')}`;
  }

  async saveDetails() {
    this.busy.set(true);
    this.error.set('');
    this.savedNote.set('');
    try {
      this.det = { ...(await this.p.post<InvoicePartyView>('/billing/details', this.det)) };
      this.savedNote.set('Saved.');
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not save. Try again.');
    } finally {
      this.busy.set(false);
    }
  }

  async subscribe() {
    const b = await this.run(() => this.p.post<BillingView>('/billing/subscribe', {}));
    if (b?.payUrl) window.open(b.payUrl, '_blank', 'noopener');
  }

  /** Stops auto-pay after the owner confirms; the paid month (or trial) still runs out. */
  async cancel() {
    const b = await this.run(() => this.p.post<BillingView>('/billing/cancel', {}));
    if (b) {
      this.confirming.set(false);
      this.cancelNote.set(`Auto-pay stopped. OCTO works till ${day(b.currentPeriodEnd)}.`);
    }
  }

  async redeem() {
    const b = await this.run(() => this.p.post<BillingView>('/billing/coupon', { code: this.code.trim() }));
    if (b) {
      this.note.set(b.coupon ? `Coupon ${b.coupon.code} applied.` : 'Coupon applied.');
      this.code = '';
    }
  }

  private async run(call: () => Promise<BillingView>) {
    this.busy.set(true);
    this.error.set('');
    this.note.set('');
    try {
      const b = await call();
      this.b.set(b);
      return b;
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'That did not work. Try again.');
      return null;
    } finally {
      this.busy.set(false);
    }
  }
}
