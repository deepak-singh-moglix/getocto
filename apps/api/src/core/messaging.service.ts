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
  /** Reply inside an open conversation (the user just messaged us). */
  abstract send(phone: string, msg: OutboundMessage, meta?: any): Promise<MessageLog>;
  /**
   * Business-initiated message (scheduler, dealer ping, alerts). Sends the free-form version
   * when the 24h window is open, otherwise the approved template.
   */
  /** A channel's delivery receipt for a message we sent (delivered, read, or failed with why). */
  abstract recordDelivery(externalId: string, status: string, error: string | null): Promise<void>;
  abstract sendProactive(phone: string, freeform: OutboundMessage | OutboundMessage[], template: TemplateSpec, meta?: any): Promise<'template' | 'freeform'>;
}
