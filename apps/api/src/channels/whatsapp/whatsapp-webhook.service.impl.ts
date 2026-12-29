import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { MessagingService } from '../../core/messaging.service';
import { config } from '../../config';
import { GroupService } from '../../core/group.service';
import { RouterService } from '../../flows/router.service';
import { DeliveryStatus, WhatsAppAdapter } from './whatsapp.adapter';
import { WhatsAppWebhookService } from './whatsapp-webhook.service';
import { GroupRepository } from '../../repositories';

@Injectable()
export class WhatsAppWebhookServiceImpl implements WhatsAppWebhookService {
  private readonly log = new Logger(WhatsAppWebhookServiceImpl.name);

  constructor(
    private readonly groupRepo: GroupRepository,
    private readonly adapter: WhatsAppAdapter,
    private readonly router: RouterService,
    private readonly groups: GroupService,
    private readonly messaging: MessagingService,
  ) {}

  verify(mode: string, token: string, challenge: string): string {
    if (mode === 'subscribe' && token && token === config.whatsapp.verifyToken) return challenge;
    throw new ForbiddenException();
  }

  receive(rawBody: Buffer | undefined, sig: string, body: unknown): { ok: true } {
    const secret = config.whatsapp.appSecret;
    // In production an unsigned call could be anyone posing as any number: refuse it.
    if (!secret && config.isProd && this.adapter.enabled) {
      this.log.error('webhook: REFUSED - WA_APP_SECRET is not set, so the call cannot be checked');
      throw new ForbiddenException('webhook signature cannot be checked');
    }
    if (secret) {
      const expected =
        'sha256=' +
        createHmac('sha256', secret)
          .update(rawBody ?? Buffer.alloc(0))
          .digest('hex');
      if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) throw new ForbiddenException('bad signature');
    }
    if (!this.adapter.enabled) {
      this.log.warn('WhatsApp webhook hit but WA_PHONE_NUMBER_ID / WA_ACCESS_TOKEN not set');
      return { ok: true };
    }
    const receivedAt = new Date();
    setImmediate(async () => {
      try {
        for (const st of this.adapter.parseStatuses(body)) await this.onStatus(st);
        for (const ev of this.adapter.parseGroupEvents(body)) await this.onGroupEvent(ev);
        for (const msg of await this.adapter.parseWebhook(body)) await this.router.accept(msg, { receivedAt });
      } catch (e) {
        this.log.error(`webhook: ${e.stack ?? e}`);
      }
    });
    return { ok: true };
  }

  /**
   * One line per delivery receipt; a failed send is an error with Meta's reason, so a blocked template
   * (no payment method, number not on WhatsApp, 24h window closed) shows up in error.log and on
   * the message, for the admin's Failed sends page.
   */
  private async onStatus(st: DeliveryStatus) {
    const line = `status: ${st.status.toUpperCase()} - to: ${st.to} - wamid: ${st.id}${st.category ? ` - category: ${st.category}` : ''}`;
    const why =
      st.status === 'failed' ? st.errors.map((e) => `${e.code ?? '?'} ${e.title}${e.detail ? ` (${e.detail})` : ''}`).join('; ') || 'no reason given' : null;
    if (why) this.log.error(`${line} - error: ${why}`);
    else this.log.log(line);
    await this.messaging.recordDelivery(st.id, st.status, why);
  }

  /** A group we asked Meta to create now exists: store its id and invite link. */
  private async onGroupEvent(ev: { type: string; groupId?: string; requestId?: string; inviteLink?: string; error?: string }) {
    if (ev.type !== 'group_create' || !ev.requestId) return;
    const g = await this.groupRepo.byRequest('whatsapp', ev.requestId);
    if (!g) return this.log.warn(`group_create for unknown request ${ev.requestId}`);
    if (ev.error || !ev.groupId) return this.log.error(`WhatsApp group "${g.name}" not created: ${ev.error ?? 'no group id'}`);
    await this.groups.update(g.id, { externalId: ev.groupId, inviteLink: ev.inviteLink ?? null });
    this.log.log(`WhatsApp group "${g.name}" ready: ${ev.groupId}`);
  }
}
