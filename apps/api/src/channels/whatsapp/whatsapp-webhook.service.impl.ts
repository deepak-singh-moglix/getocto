import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { config } from '../../config';
import { GroupService } from '../../core/group.service';
import { RouterService } from '../../flows/router.service';
import { DeliveryStatus, WhatsAppAdapter } from './whatsapp.adapter';
import { maskPhones } from '../../common/instrument';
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
  ) {}

  verify(mode: string, token: string, challenge: string): string {
    if (mode === 'subscribe' && token && token === config.whatsapp.verifyToken) return challenge;
    throw new ForbiddenException();
  }

  receive(rawBody: Buffer | undefined, sig: string, body: unknown): { ok: true } {
    const secret = config.whatsapp.appSecret;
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
        for (const st of this.adapter.parseStatuses(body)) this.logStatus(st);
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
   * (no payment method, number not on WhatsApp, 24h window closed) shows up in error.log.
   */
  private logStatus(st: DeliveryStatus) {
    const line = `status: ${st.status.toUpperCase()} - to: ${maskPhones(st.to)} - wamid: …${st.id.slice(-12)}${st.category ? ` - category: ${st.category}` : ''}`;
    if (st.status === 'failed') {
      const why = st.errors.map((e) => `${e.code ?? '?'} ${e.title}${e.detail ? ` (${e.detail})` : ''}`).join('; ') || 'no reason given';
      this.log.error(`${line} - error: ${why}`);
    } else this.log.log(line);
  }

  /** A group we asked Meta to create now exists: store its id and invite link. */
  private async onGroupEvent(ev: { type: string; groupId?: string; requestId?: string; inviteLink?: string; error?: string }) {
    if (ev.type !== 'group_create' || !ev.requestId) return;
    const g = await this.groupRepo.byRequest('whatsapp', ev.requestId);
    if (!g) return this.log.warn(`group_create for unknown request ${ev.requestId}`);
    if (ev.error || !ev.groupId) return this.log.error(`WhatsApp group "${g.name}" not created: ${ev.error ?? 'no group id'}`);
    await this.groups.update(g._id, { externalId: ev.groupId, inviteLink: ev.inviteLink ?? null });
    this.log.log(`WhatsApp group "${g.name}" ready: ${ev.groupId}`);
  }
}
