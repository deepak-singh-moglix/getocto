import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AdminBilling, CouponInput, CouponRow, CustomerBilling, CustomerBillingAction, PlanInput, PlanView } from '@octo/shared';
import { Types } from 'mongoose';
import { Wire } from '../common/wire';
import { SharingService } from '../core/sharing.service';
import { BillingPaymentRepository, CompanyRepository, CouponRepository, SubscriptionRepository } from '../repositories';
import { Coupon, COUPON_DURATIONS, COUPON_KINDS, Plan } from '../schemas';
import { accessOf, couponInputProblem, couponLabel, current } from './billing.rules';
import { BillingAdminService } from './billing-admin.service';
import { BillingService } from './billing.service';
import { RazorpayGateway } from './razorpay.gateway';

const planView = (p: Plan): Wire<PlanView> => ({
  id: p._id,
  name: p.name,
  amount: p.amount,
  gstPercent: p.gstPercent,
  trialDays: p.trialDays,
  graceDays: p.graceDays,
  seller: { name: p.seller?.name ?? '', gstin: p.seller?.gstin ?? null, address: p.seller?.address ?? null },
  updatedAt: p.updatedAt ?? null,
});

const couponRow = (c: Coupon, names: Map<string, string>): Wire<CouponRow> => ({
  id: c._id,
  code: c.code,
  kind: c.kind,
  value: c.value,
  duration: c.duration,
  durationMonths: c.durationMonths ?? null,
  expiresAt: c.expiresAt ?? null,
  maxRedemptions: c.maxRedemptions ?? null,
  redeemed: c.redeemed,
  companies: c.companyIds.map((id) => ({ id, name: names.get(String(id)) ?? '—' })),
  active: c.active,
  note: c.note,
  label: couponLabel(c),
  createdAt: c.createdAt,
});

const intOrNull = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));

@Injectable()
export class BillingAdminServiceImpl implements BillingAdminService {
  constructor(
    private readonly billing: BillingService,
    private readonly subs: SubscriptionRepository,
    private readonly coupons: CouponRepository,
    private readonly payments: BillingPaymentRepository,
    private readonly companies: CompanyRepository,
    private readonly razorpay: RazorpayGateway,
    private readonly sharing: SharingService,
  ) {}

  async overview(): Promise<Wire<AdminBilling>> {
    const [plan, companies, coupons, subs, totals, shareCounts] = await Promise.all([
      this.billing.plan(),
      this.companies.all(),
      this.coupons.all(),
      this.subs.allAnyCompany(),
      this.payments.totalsByCompanyAnyCompany(),
      this.sharing.countsByCompanyAnyCompany(),
    ]);
    const sharedBy = new Map(shareCounts.map((c) => [String(c._id), c]));
    const names = new Map(companies.map((c) => [String(c._id), c.name]));
    const byCompany = new Map(subs.map((s) => [String(s.companyId), s]));
    const paid = new Map(totals.map((t) => [String(t._id), t]));
    const codes = new Map(coupons.map((c) => [String(c._id), c.code]));
    const now = new Date();
    const rows = [];
    for (const company of companies) {
      // A company that never had its subscription read gets it now, so every row is real.
      const s = current(byCompany.get(String(company._id)) ?? (await this.billing.subscription(company._id)), now, plan.graceDays);
      const t = paid.get(String(company._id));
      rows.push({
        companyId: company._id,
        name: company.name,
        status: s.status,
        access: this.razorpay.enabled() ? accessOf(s, now, plan.graceDays) : ('full' as const),
        amount: s.status === 'free' ? 0 : s.amount,
        couponCode: s.couponId ? (codes.get(String(s.couponId)) ?? null) : null,
        until: (s.status === 'trialing' ? s.trialEndsAt : s.status === 'past_due' ? s.graceEndsAt : s.currentPeriodEnd) ?? null,
        lastPaymentAt: t?.last ?? null,
        paidTotal: t?.total ?? 0,
        sharesSent: sharedBy.get(String(company._id))?.sent ?? 0,
        sharesOpened: sharedBy.get(String(company._id))?.opened ?? 0,
      });
    }
    return { plan: planView(plan), paymentsEnabled: this.razorpay.enabled(), coupons: coupons.map((c) => couponRow(c, names)), companies: rows };
  }

  async setPlan(patch: PlanInput): Promise<Wire<PlanView>> {
    return planView(await this.billing.updatePlan(patch ?? {}));
  }

  async createCoupon(input: CouponInput): Promise<Wire<CouponRow>> {
    const c = {
      code: String(input?.code ?? '')
        .trim()
        .toUpperCase(),
      kind: input?.kind,
      value: Number(input?.value),
      duration: input?.duration,
      durationMonths: input?.duration === 'months' ? intOrNull(input?.durationMonths) : null,
      maxRedemptions: intOrNull(input?.maxRedemptions),
    };
    if (!COUPON_KINDS.includes(c.kind) || !COUPON_DURATIONS.includes(c.duration)) throw new BadRequestException('Pick a kind and a duration.');
    const problem = couponInputProblem(c);
    if (problem) throw new BadRequestException(problem);
    const expiresAt = input?.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) throw new BadRequestException('Expiry is not a date.');
    const companyIds = (input?.companyIds ?? []).filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
    if (await this.coupons.byCode(c.code)) throw new BadRequestException(`A coupon ${c.code} already exists.`);
    const saved = await this.coupons.create({ ...c, expiresAt, companyIds, note: String(input?.note ?? '').slice(0, 200), active: true, redeemed: 0 });
    return couponRow(saved.toObject(), await this.names(companyIds));
  }

  async setCouponActive(id: string, active: boolean): Promise<Wire<CouponRow>> {
    const c = await this.coupons.setActive(id, !!active);
    if (!c) throw new NotFoundException('Coupon not found');
    return couponRow(c, await this.names(c.companyIds));
  }

  async customer(companyId: string): Promise<Wire<CustomerBilling>> {
    const [billing, sub] = await Promise.all([this.billing.view(companyId), this.billing.subscription(companyId)]);
    return {
      billing,
      freeReason: sub.freeReason ?? null,
      razorpaySubscriptionId: sub.razorpaySubscriptionId ?? null,
      razorpayStatus: sub.razorpayStatus ?? null,
    };
  }

  async act(companyId: string, body: CustomerBillingAction): Promise<Wire<CustomerBilling>> {
    if (!(await this.companies.byId(companyId))) throw new NotFoundException('Company not found');
    if (body?.action === 'coupon') await this.billing.redeem(companyId, body.code);
    else if (body?.action === 'free') await this.billing.markFree(companyId, intOrNull(body.months), body.reason ?? '');
    else if (body?.action === 'require_payment') await this.billing.requirePayment(companyId);
    else if (body?.action === 'cancel') await this.billing.cancel(companyId);
    else throw new BadRequestException('action must be coupon, free, require_payment or cancel');
    return this.customer(companyId);
  }

  private async names(ids: Types.ObjectId[]) {
    return new Map((ids.length ? await this.companies.names(ids) : []).map((c) => [String(c._id), c.name]));
  }
}
