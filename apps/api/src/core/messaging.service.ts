import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ChannelAdapter, ChannelName, OutboundMessage } from '../channels/channel.types';
import { ConversationState, MessageLog } from '../schemas';
import { EventsService } from './events.service';
import { config } from '../config';

const WINDOW_MS = 24 * 3600 * 1000;

export type TemplateSpec = Extract<OutboundMessage, { kind: 'template' }>;

/**
 * Outbound gateway. Logs every message, picks the user's channel, and enforces the
 * WhatsApp 24-hour customer-service window: outside it only pre-approved templates go out.
 */
@Injectable()
export class MessagingService {
  private readonly log = new Logger(MessagingService.name);
  private readonly adapters = new Map<ChannelName, ChannelAdapter>();

  constructor(
    @InjectModel('MessageLog') private readonly logs: Model<MessageLog>,
    @InjectModel('ConversationState') private readonly states: Model<ConversationState>,
    private readonly events: EventsService,
  ) {}

  register(adapter: ChannelAdapter) {
    this.adapters.set(adapter.name, adapter);
  }

  private async channelFor(phone: string): Promise<ChannelName> {
    const st = await this.states.findOne({ phone }, { channel: 1 }).lean();
    return (st?.channel as ChannelName) || config.defaultChannel;
  }

  async isWindowOpen(phone: string): Promise<boolean> {
    const st = await this.states.findOne({ phone }, { lastInboundAt: 1 }).lean();
    return !!st?.lastInboundAt && Date.now() - new Date(st.lastInboundAt).getTime() < WINDOW_MS;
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
    try {
      const res = await adapter!.send(phone, msg, { logId: doc._id.toHexString() });
      doc.status = 'sent';
      doc.externalId = res.externalId ?? null;
    } catch (e) {
      this.log.error(`send to ${phone} via ${channel} failed: ${e.message}`);
      doc.status = 'failed';
      doc.meta = { ...(doc.meta ?? {}), error: e.message };
    }
    await doc.save();
    this.events.emit({ type: 'message', message: doc.toObject() });
    return doc;
  }

  /**
   * Business-initiated message (scheduler, dealer ping, alerts). Sends the free-form version
   * when the 24h window is open, otherwise the approved template.
   */
  async sendProactive(phone: string, freeform: OutboundMessage | OutboundMessage[], template: TemplateSpec, meta?: any) {
    if (await this.isWindowOpen(phone)) {
      const list = Array.isArray(freeform) ? freeform : [freeform];
      for (const m of list) await this.send(phone, m, meta);
      return 'freeform' as const;
    }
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
