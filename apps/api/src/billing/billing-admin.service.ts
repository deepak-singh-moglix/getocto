import type { AdminBilling, CouponInput, CouponRow, CustomerBilling, CustomerBillingAction, PlanInput, PlanView } from '@octo/shared';
import { Wire } from '../common/wire';

/** The OCTO team's billing console: price, coupons, every company's subscription. Implemented by BillingAdminServiceImpl. */
export abstract class BillingAdminService {
  abstract overview(): Promise<Wire<AdminBilling>>;
  abstract setPlan(patch: PlanInput): Promise<Wire<PlanView>>;
  abstract createCoupon(input: CouponInput): Promise<Wire<CouponRow>>;
  abstract setCouponActive(id: string, active: boolean): Promise<Wire<CouponRow>>;
  abstract customer(companyId: string): Promise<Wire<CustomerBilling>>;
  /** Assign a coupon, make free, switch to paid, or cancel. */
  abstract act(companyId: string, body: CustomerBillingAction): Promise<Wire<CustomerBilling>>;
}
