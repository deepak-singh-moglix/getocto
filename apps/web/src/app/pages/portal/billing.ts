import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { BillingView, InvoicePartyView } from '@octo/shared';
import { Auth } from '../../auth';
import { InvoiceShare } from '../../ui/invoice-share';
import { openCheckout } from '../../ui/razorpay-checkout';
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
  readonly stateNote = signal('');
  readonly status = computed(() => STATUS[this.b()?.status ?? ''] ?? { label: '', tone: '' });
  readonly paid = computed(() => (this.b()?.payments ?? []).filter((p) => p.status === 'captured'));
  readonly savedNote = signal('');
  private readonly auth = inject(Auth);
  private readonly destroy = inject(DestroyRef);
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
    // Back from Razorpay's own page in another tab: show what changed.
    const back = () => document.visibilityState === 'visible' && this.b() && !this.busy() && this.reload();
    document.addEventListener('visibilitychange', back);
    this.destroy.onDestroy(() => document.removeEventListener('visibilitychange', back));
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
    const b = this.b()?.checkout || this.b()?.payUrl ? this.b() : await this.run(() => this.p.post<BillingView>('/billing/subscribe', {}));
    if (b) await this.pay(b);
  }

  /** Razorpay Checkout on this page (the owner stays here); Razorpay's own page in a new tab if Checkout cannot load. */
  private async pay(b: BillingView) {
    if (!b.checkout) {
      if (b.payUrl) window.open(b.payUrl, '_blank', 'noopener');
      return;
    }
    try {
      if ((await openCheckout({ ...b.checkout, description: `${b.planName} · auto-pay` })) === 'paid') await this.afterPay();
    } catch {
      if (b.payUrl) window.open(b.payUrl, '_blank', 'noopener');
    }
  }

  /** Razorpay's webhook may land a moment after Checkout closes: ask again for a few seconds. */
  private async afterPay() {
    this.stateNote.set('Payment done. Switching auto-pay on…');
    for (let i = 0; i < 8; i++) {
      const b = await this.reload();
      if (b && !b.checkout && !b.payUrl) return this.stateNote.set('✅ Auto-pay is on. You will get a WhatsApp from OCTO.');
      await new Promise((r) => setTimeout(r, 2000));
    }
    this.stateNote.set('Payment done. It can take a minute to show here; refresh the page if it does not.');
  }

  private async reload() {
    try {
      const b = await this.p.get<BillingView>('/billing', false);
      this.b.set(b);
      return b;
    } catch {
      return null;
    }
  }

  /** Stops auto-pay after the owner confirms; the paid month (or trial) still runs out. */
  async cancel() {
    const b = await this.run(() => this.p.post<BillingView>('/billing/cancel', {}));
    if (b) {
      this.confirming.set(false);
      this.stateNote.set(`Auto-pay stopped. OCTO works till ${day(b.currentPeriodEnd)}.`);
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
