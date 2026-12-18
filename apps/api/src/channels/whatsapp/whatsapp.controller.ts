import { Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { WhatsAppWebhookService } from './whatsapp-webhook.service';

/** Meta webhook: GET for verification, POST for messages. Feeds the same RouterService as the web channel. */
@Controller('whatsapp/webhook')
export class WhatsAppController {
  constructor(private readonly webhook: WhatsAppWebhookService) {}

  @Get()
  verify(@Query('hub.mode') mode: string, @Query('hub.verify_token') token: string, @Query('hub.challenge') challenge: string) {
    return this.webhook.verify(mode, token, challenge);
  }

  @Post()
  @HttpCode(200)
  receive(@Req() req: RawBodyRequest<Request>) {
    return this.webhook.receive(req.rawBody, String(req.headers['x-hub-signature-256'] ?? ''), req.body);
  }
}
