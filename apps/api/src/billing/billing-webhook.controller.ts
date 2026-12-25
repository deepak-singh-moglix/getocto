import { Controller, Get, Head, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { sendPdf } from './billing.controller';
import { InvoiceService } from './invoice.service';
import { BillingWebhookService, WebhookResult } from './billing-webhook.service';

/**
 * Public billing routes, no login. Razorpay → OCTO: every call must carry a valid
 * X-Razorpay-Signature. A shared invoice link: the secret token in it is the key.
 */
@Controller('billing')
export class BillingWebhookController {
  constructor(
    private readonly webhook: BillingWebhookService,
    private readonly invoices: InvoiceService,
  ) {}

  @Post('razorpay/webhook')
  @HttpCode(200)
  receive(@Req() req: RawBodyRequest<Request>): Promise<WebhookResult> {
    const h = (name: string) => String(req.headers[name] ?? '');
    return this.webhook.receive(req.rawBody, h('x-razorpay-signature'), h('x-razorpay-event-id'), req.body);
  }

  /** A shared invoice opened (GET counts as an open; HEAD and link-preview bots do not). */
  @Get('i/:token')
  @Head('i/:token')
  async shared(@Param('token') token: string, @Req() req: Request, @Res() res: Response) {
    sendPdf(res, await this.invoices.openShared(token, String(req.headers['user-agent'] ?? ''), req.method), 'inline');
  }
}
