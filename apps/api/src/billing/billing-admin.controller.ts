import { Body, Controller, Get, HttpCode, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type {
  AdminBilling,
  CouponInput,
  CouponRow,
  CustomerBilling,
  CustomerBillingAction,
  InvoiceShareInput,
  InvoiceShareRow,
  PlanInput,
  PlanView,
} from '@octo/shared';
import type { Response } from 'express';
import { AdminGuard, Sess } from '../auth/auth.guards';
import type { Session } from '../auth/auth.service';
import { Wire } from '../common/wire';
import { BillingAdminService } from './billing-admin.service';
import { sendPdf } from './billing.controller';
import { InvoiceService } from './invoice.service';

/** OCTO team: the plan price, coupons and each company's subscription (admin login). */
@Controller('admin')
@UseGuards(AdminGuard)
export class BillingAdminController {
  constructor(
    private readonly admin: BillingAdminService,
    private readonly invoices: InvoiceService,
  ) {}

  @Get('billing')
  async overview(): Promise<Wire<AdminBilling>> {
    return this.admin.overview();
  }

  @Post('billing/plan')
  @HttpCode(200)
  async setPlan(@Body() body: PlanInput): Promise<Wire<PlanView>> {
    return this.admin.setPlan(body);
  }

  @Post('billing/coupons')
  @HttpCode(200)
  async createCoupon(@Body() body: CouponInput): Promise<Wire<CouponRow>> {
    return this.admin.createCoupon(body);
  }

  @Post('billing/coupons/:id/active')
  @HttpCode(200)
  async setCouponActive(@Param('id') id: string, @Body() body: { active?: boolean }): Promise<Wire<CouponRow>> {
    return this.admin.setCouponActive(id, !!body?.active);
  }

  @Get('customers/:id/billing')
  async customer(@Param('id') id: string): Promise<Wire<CustomerBilling>> {
    return this.admin.customer(id);
  }

  @Post('customers/:id/billing')
  @HttpCode(200)
  async act(@Param('id') id: string, @Body() body: CustomerBillingAction): Promise<Wire<CustomerBilling>> {
    return this.admin.act(id, body);
  }

  @Get('customers/:id/invoices/:payment.pdf')
  async invoice(@Param('id') id: string, @Param('payment') payment: string, @Query('download') download: string | undefined, @Res() res: Response) {
    sendPdf(res, await this.invoices.pdf(id, payment), download ? 'attachment' : 'inline');
  }

  @Post('customers/:id/invoices/:payment/share')
  @HttpCode(200)
  async share(@Sess() s: Session, @Param('id') id: string, @Param('payment') payment: string, @Body() body: InvoiceShareInput): Promise<Wire<InvoiceShareRow>> {
    return this.invoices.share(id, payment, body, `admin:${s.sub}`);
  }
}
