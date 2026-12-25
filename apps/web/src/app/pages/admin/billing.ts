import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { AdminBilling, CouponDuration, CouponInput, CouponKind, PlanView } from '@octo/shared';
import { Icon } from '../../ui/icon';
import { inr } from '../../ui/ui.service';
import { AdminApi, shortDate } from './biz';

export const SUB_STATUS: Record<string, { label: string; tone: string }> = {
  trialing: { label: 'Trial', tone: 'info' },
  active: { label: 'Paying', tone: 'success' },
  past_due: { label: 'Payment due', tone: 'warn' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  free: { label: 'Free', tone: 'primary' },
};

const blankCoupon = () => ({
  code: '',
  kind: 'percent' as CouponKind,
  value: 100,
  duration: 'forever' as CouponDuration,
  durationMonths: 3,
  expiresAt: '',
  maxRedemptions: null as number | null,
  companyIds: [] as string[],
  note: '',
});

/** OCTO team: the plan price, coupons, and every company's subscription. */
@Component({
  selector: 'octo-billing',
  imports: [Icon, FormsModule, RouterLink],
  templateUrl: './billing.html',
  styleUrl: './billing.scss',
})
export class BillingPage implements OnInit {
  private readonly api = inject(AdminApi);
  readonly d = signal<AdminBilling | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly inr = inr;
  readonly shortDate = shortDate;
  plan: Omit<PlanView, 'id' | 'updatedAt'> = {
    name: '',
    amount: 999,
    gstPercent: 18,
    trialDays: 21,
    graceDays: 7,
    seller: { name: '', gstin: null, address: null },
  };
  cp = blankCoupon();

  ngOnInit() {
    return this.load();
  }

  async load() {
    try {
      const d = await this.api.get<AdminBilling>('/billing');
      this.d.set(d);
      const { name, amount, gstPercent, trialDays, graceDays, seller } = d.plan;
      this.plan = { name, amount, gstPercent, trialDays, graceDays, seller: { ...seller } };
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not load billing.');
    }
  }

  /** What a customer pays a month at this price, GST added. */
  withGst() {
    const a = +this.plan.amount || 0;
    return Math.round(a * (100 + (+this.plan.gstPercent || 0))) / 100;
  }

  savePlan() {
    const p = this.plan;
    return this.run(() =>
      this.api.post('/billing/plan', { ...p, amount: +p.amount, gstPercent: +p.gstPercent, trialDays: +p.trialDays, graceDays: +p.graceDays }),
    );
  }

  async createCoupon() {
    const c = this.cp;
    const body: CouponInput = {
      code: c.code.trim().toUpperCase(),
      kind: c.kind,
      value: +c.value,
      duration: c.duration,
      durationMonths: c.duration === 'months' ? +c.durationMonths : null,
      expiresAt: c.expiresAt ? new Date(`${c.expiresAt}T23:59:59+05:30`).toISOString() : null,
      maxRedemptions: c.maxRedemptions ? +c.maxRedemptions : null,
      companyIds: c.companyIds,
      note: c.note,
    };
    if (await this.run(() => this.api.post('/billing/coupons', body))) this.cp = blankCoupon();
  }

  toggle(id: string, active: boolean) {
    return this.run(() => this.api.post(`/billing/coupons/${id}/active`, { active }));
  }

  label(s: string) {
    return SUB_STATUS[s]?.label ?? s;
  }
  tone(s: string) {
    return `o-badge ${SUB_STATUS[s]?.tone ?? ''}`;
  }
  names(list: { name: string }[]) {
    return list.map((c) => c.name).join(', ');
  }

  private async run(call: () => Promise<unknown>) {
    this.busy.set(true);
    this.error.set('');
    try {
      await call();
      await this.load();
      return true;
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'That did not work. Try again.');
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
