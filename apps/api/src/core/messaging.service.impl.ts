import { Injectable, Logger } from '@nestjs/common';
import { ChannelAdapter, ChannelName, OutboundMessage } from '../channels/channel.types';
import { EventsService } from './events.service';
import { config } from '../config';
import { ConversationStateRepository, MessageLogRepository } from '../repositories';
import { MessagingService, TemplateSpec } from './messaging.service';
import { TraceService } from './trace.service';
import { clip } from '../common/util';
import { isGroupKey } from './group.service';

const WINDOW_MS = 24 * 3600 * 1000;

/**
 * Outbound gateway. Logs every message, picks the user's channel, and enforces the
 * WhatsApp 24-hour customer-service window: outside it only pre-approved templates go out.
 */
@Injectable()
export class MessagingServiceImpl implements MessagingService {
  private readonly log = new Logger(MessagingService.name);
  private readonly adapters = new Map<ChannelName, ChannelAdapter>();

  constructor(
    private readonly logs: MessageLogRepository,
    private readonly states: ConversationStateRepository,
    private readonly events: EventsService,
    private readonly trace: TraceService,
  ) {}

  register(adapter: ChannelAdapter) {
    this.adapters.set(adapter.name, adapter);
  }

  /**
   * The channel the person last wrote to us on. A number that has never written (a supervisor or
   * dealer just added, whose state exists only because OCTO set their site) gets the default.
   * A group's channel is set when the group is made, so it counts before anyone writes.
   */
  private async channelFor(phone: string): Promise<ChannelName> {
    const st = await this.states.byPhone(phone);
    return ((st?.lastInboundAt || isGroupKey(phone)) && (st?.channel as ChannelName)) || config.defaultChannel;
  }

  async isWindowOpen(phone: string): Promise<boolean> {
    const st = await this.states.byPhone(phone);
    return !!st?.lastInboundAt && Date.now() - new Date(st.lastInboundAt).getTime() < WINDOW_MS;
  }

  async isOptedOut(phone: string): Promise<boolean> {
    return !!(await this.states.byPhone(phone))?.optedOutAt;
  }

  async setOptedOut(phone: string, out: boolean) {
    await this.states.patch(phone, { optedOutAt: out ? new Date() : null });
    this.log.log(`opt-out: ${out ? 'STOP' : 'START'} - phone: ${phone}`);
  }

  /** Reply inside an open conversation (the user just messaged us). */
  async send(phone: string, msg: OutboundMessage, meta?: any) {
    const channel = await this.channelFor(phone);
    const doc = await this.logs.create({
      phone,
      direction: 'out',
      channel,
      type: msg.kind,
      text: this.previewText(msg),
      mediaId: this.mediaOf(msg),
      payload: msg,
      status: 'queued',
      meta: meta ?? null,
    });
    const adapter = this.adapters.get(channel) ?? this.adapters.get('web');
    const started = Date.now();
    try {
      const res = await adapter!.send(phone, msg, { logId: doc.id });
      doc.status = 'sent';
      doc.externalId = res.externalId ?? null;
    } catch (e) {
      doc.status = 'failed';
      doc.error = e.message;
    }
    await this.logs.update(doc.id, { status: doc.status, externalId: doc.externalId, error: doc.error ?? null });
    const what = msg.kind === 'template' ? `template:${msg.name}` : msg.kind;
    const line = `send: ${doc.status.toUpperCase()} - to: ${phone} - via: ${channel} - type: ${what} - log: ${doc.id}${doc.externalId ? ` - wamid: ${doc.externalId}` : ''} - et: ${Date.now() - started}ms`;
    if (doc.status === 'failed') this.log.error(`${line} - error: ${doc.error}`);
    else this.log.log(line);
    this.trace.step(
      `Sent ${msg.kind === 'template' ? `template ${msg.name}` : msg.kind} via ${channel}${doc.status === 'failed' ? ' (FAILED)' : ''}`,
      [clip(this.previewText(msg)), doc.status === 'failed' ? doc.error : null].filter(Boolean).join(' · ') || null,
      { ms: Date.now() - started, ok: doc.status !== 'failed', reply: true, to: phone },
    );
    this.events.emit({ type: 'message', message: doc });
    return doc;
  }

  async recordDelivery(externalId: string, status: string, error: string | null) {
    const updated = await this.logs.markDelivery(externalId, status, error);
    // Live ticks in the admin conversation view.
    if (updated) this.events.emit({ type: 'message', message: updated, receipt: true });
  }

  /**
   * Business-initiated message (scheduler, dealer ping, alerts). Sends the free-form version
   * when the 24h window is open, otherwise the approved template; nothing to a person who opted out.
   */
  async sendProactive(phone: string, freeform: OutboundMessage | OutboundMessage[], template: TemplateSpec, meta?: any) {
    if (await this.isOptedOut(phone)) {
      this.log.log(`proactive: SKIPPED - to: ${phone} - opted out - template: ${template.name}`);
      return 'skipped' as const;
    }
    if (await this.isWindowOpen(phone)) {
      const list = Array.isArray(freeform) ? freeform : [freeform];
      this.log.log(`proactive: FREEFORM - to: ${phone} - 24h window open - messages: ${list.length}`);
      for (const m of list) await this.send(phone, m, meta);
      return 'freeform' as const;
    }
    this.log.log(`proactive: TEMPLATE - to: ${phone} - 24h window closed - template: ${template.name}`);
    await this.send(phone, template, { ...(meta ?? {}), template: true });
    return 'template' as const;
  }

  private previewText(m: OutboundMessage): string | null {
    switch (m.kind) {
      case 'text':
      case 'buttons':
      case 'list':
        return m.text;
      case 'image':
      case 'document':
        return m.caption ?? null;
      case 'template':
        return m.preview;
    }
  }

  private mediaOf(m: OutboundMessage): string | null {
    if (m.kind === 'image' || m.kind === 'document') return m.mediaId;
    if ((m.kind === 'buttons' || m.kind === 'template') && m.headerMediaId) return m.headerMediaId;
    return null;
  }
}
