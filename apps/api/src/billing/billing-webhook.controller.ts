import { Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { BillingWebhookService, WebhookResult } from './billing-webhook.service';

/** Razorpay → OCTO. No login: every call must carry a valid X-Razorpay-Signature. */
@Controller('billing')
export class BillingWebhookController {
  constructor(private readonly webhook: BillingWebhookService) {}

  @Post('razorpay/webhook')
  @HttpCode(200)
  receive(@Req() req: RawBodyRequest<Request>): Promise<WebhookResult> {
    const h = (name: string) => String(req.headers[name] ?? '');
    return this.webhook.receive(req.rawBody, h('x-razorpay-signature'), h('x-razorpay-event-id'), req.body);
  }
}
