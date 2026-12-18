import { Controller, ForbiddenException, Get, HttpCode, Logger, Post, Query, Req } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { GroupService } from '../../core/group.service';
import { RouterService } from '../../flows/router.service';
import { WhatsAppAdapter } from './whatsapp.adapter';
import { ANY_COMPANY } from '../../core/tenancy';
import { config } from '../../config';

/** Meta webhook: GET for verification, POST for messages. Feeds the same RouterService as the web channel. */
@Controller('whatsapp/webhook')
export class WhatsAppController {
  private readonly log = new Logger(WhatsAppController.name);

  constructor(
    private readonly adapter: WhatsAppAdapter,
    private readonly router: RouterService,
    private readonly groups: GroupService,
  ) {}

  @Get()
  verify(@Query('hub.mode') mode: string, @Query('hub.verify_token') token: string, @Query('hub.challenge') challenge: string) {
    if (mode === 'subscribe' && token && token === config.whatsapp.verifyToken) return challenge;
    throw new ForbiddenException();
  }

  @Post()
  @HttpCode(200)
  async receive(@Req() req: RawBodyRequest<Request>) {
    const secret = config.whatsapp.appSecret;
    if (secret) {
      const sig = String(req.headers['x-hub-signature-256'] ?? '');
      const expected =
        'sha256=' +
        createHmac('sha256', secret)
          .update(req.rawBody ?? Buffer.alloc(0))
          .digest('hex');
      if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) throw new ForbiddenException('bad signature');
    }
    if (!this.adapter.enabled) {
      this.log.warn('WhatsApp webhook hit but WA_PHONE_NUMBER_ID / WA_ACCESS_TOKEN not set');
      return { ok: true };
    }
    // Ack fast; Meta retries slow webhooks. RouterService dedupes on message id.
    const body = req.body;
    setImmediate(async () => {
      try {
        for (const ev of this.adapter.parseGroupEvents(body)) await this.onGroupEvent(ev);
        for (const msg of await this.adapter.parseWebhook(body)) await this.router.accept(msg);
      } catch (e) {
        this.log.error(`webhook: ${e.stack ?? e}`);
      }
    });
    return { ok: true };
  }

  /** A group we asked Meta to create now exists: store its id and invite link. */
  private async onGroupEvent(ev: { type: string; groupId?: string; requestId?: string; inviteLink?: string; error?: string }) {
    if (ev.type !== 'group_create' || !ev.requestId) return;
    const g = await this.groups.groups.findOne({ channel: 'whatsapp', requestId: ev.requestId }).setOptions(ANY_COMPANY).lean();
    if (!g) return this.log.warn(`group_create for unknown request ${ev.requestId}`);
    if (ev.error || !ev.groupId) return this.log.error(`WhatsApp group "${g.name}" not created: ${ev.error ?? 'no group id'}`);
    await this.groups.update(g._id, { externalId: ev.groupId, inviteLink: ev.inviteLink ?? null });
    this.log.log(`WhatsApp group "${g.name}" ready: ${ev.groupId}`);
  }
}
