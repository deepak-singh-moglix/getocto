import { ChannelAdapter, OutboundMessage } from '../channels/channel.types';
import { MessageLog } from '../schemas';

export type TemplateSpec = Extract<OutboundMessage, { kind: 'template' }>;

/**
 * Outbound gateway. Logs every message, picks the user's channel, and enforces the
 * WhatsApp 24-hour customer-service window: outside it only pre-approved templates go out.
 */
export abstract class MessagingService {
  abstract register(adapter: ChannelAdapter): void;
  abstract isWindowOpen(phone: string): Promise<boolean>;
  /** The person sent STOP: business-initiated messages are skipped until they send START. */
  abstract isOptedOut(phone: string): Promise<boolean>;
  abstract setOptedOut(phone: string, out: boolean): Promise<void>;
  /** Reply inside an open conversation (the user just messaged us). */
  abstract send(phone: string, msg: OutboundMessage, meta?: any): Promise<MessageLog>;
  /** A channel's delivery receipt for a message we sent (delivered, read, or failed with why). */
  abstract recordDelivery(externalId: string, status: string, error: string | null): Promise<void>;
  /**
   * Business-initiated message (scheduler, dealer ping, alerts). Sends the free-form version
   * when the 24h window is open, otherwise the approved template; nothing to a person who opted out.
   */
  abstract sendProactive(
    phone: string,
    freeform: OutboundMessage | OutboundMessage[],
    template: TemplateSpec,
    meta?: any,
  ): Promise<'template' | 'freeform' | 'skipped'>;
}
