import { Body, Controller, Get, HttpCode, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { BillingView, InvoicePartyView, InvoiceShareInput, InvoiceShareRow } from '@octo/shared';
import type { Response } from 'express';
import { Sess, SessionGuard } from '../auth/auth.guards';
import type { Session } from '../auth/auth.service';
import { Wire } from '../common/wire';
import { dashUser } from '../dashboard/dashboard.controller';
import { BillingService } from './billing.service';
import { PdfFile } from '../core/sharing.service';
import { InvoiceService } from './invoice.service';

/** Sends a PDF to open in the browser (`inline`) or save (`attachment`). */
export function sendPdf(res: Response, f: PdfFile, how: 'inline' | 'attachment') {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${how}; filename="${f.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(f.body);
}

/** Owner portal: the company's subscription, auto-pay and coupons. */
@Controller('dash/billing')
@UseGuards(SessionGuard)
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly invoices: InvoiceService,
  ) {}

  @Get()
  async view(@Sess() s: Session): Promise<Wire<BillingView>> {
    return this.billing.viewFor(dashUser(s));
  }

  /** Makes (or returns) the Razorpay page where the owner sets up auto-pay: `payUrl`. */
  @Post('subscribe')
  @HttpCode(200)
  async subscribe(@Sess() s: Session): Promise<Wire<BillingView>> {
    return this.billing.subscribeFor(dashUser(s));
  }

  /** Stops auto-pay: nothing more is charged; OCTO keeps working till the paid month ends. */
  @Post('cancel')
  @HttpCode(200)
  async cancel(@Sess() s: Session): Promise<Wire<BillingView>> {
    return this.billing.cancelFor(dashUser(s));
  }

  @Post('coupon')
  @HttpCode(200)
  async coupon(@Sess() s: Session, @Body() body: { code?: string }): Promise<Wire<BillingView>> {
    return this.billing.redeemFor(dashUser(s), String(body?.code ?? ''));
  }

  /** Who invoices are made out to (business name, GSTIN, address). */
  @Post('details')
  @HttpCode(200)
  async details(@Sess() s: Session, @Body() body: Partial<InvoicePartyView>): Promise<Wire<InvoicePartyView>> {
    return this.invoices.setDetailsFor(dashUser(s), body);
  }

  /** Opens in the browser; `?download=1` saves it as a file. */
  @Get('invoices/:id.pdf')
  async invoice(@Sess() s: Session, @Param('id') id: string, @Query('download') download: string | undefined, @Res() res: Response) {
    sendPdf(res, await this.invoices.pdfFor(dashUser(s), id), download ? 'attachment' : 'inline');
  }

  /** Sends the invoice to one person on WhatsApp, with a link whose opens are counted. */
  @Post('invoices/:id/share')
  @HttpCode(200)
  async share(@Sess() s: Session, @Param('id') id: string, @Body() body: InvoiceShareInput): Promise<Wire<InvoiceShareRow>> {
    return this.invoices.shareFor(dashUser(s), id, body);
  }
}
