import { Injectable } from '@nestjs/common';
import { ChannelAdapter, OutboundMessage, SendContext } from '../channel.types';

/**
 * Web simulator adapter. Delivery is the MessageLog row itself: MessagingService emits it on
 * the SSE stream after send() returns, so there is nothing else to do here.
 */
@Injectable()
export class WebChannelAdapter implements ChannelAdapter {
  readonly name = 'web' as const;

  async send(_to: string, _msg: OutboundMessage, ctx: SendContext) {
    return { externalId: `web-out-${ctx.logId}` };
  }
}
