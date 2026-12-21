import { InboundMessage, OutboundMessage } from '../channels/channel.types';
import { MessageLog } from '../schemas';

type Extras = { transcriptHint?: string; receivedAt?: Date };

/**
 * The single entry point for every inbound message from every channel.
 *   1. idempotency (provider message id)   2. store media   3. log + 24h window
 *   4. resolve who is speaking             5. button/list replies → deterministic handlers
 *   6. pending question (awaiting)         7. AI interpretation → flow by intent
 * Messages from one phone are processed strictly in order.
 *
 * Groups: the conversation key (MessageLog.phone) is `g:<groupId>` and the sender is kept in
 * meta.from. Entries posted in a group are recorded silently-confirmed in the group; other
 * chatter is ignored unless it mentions @octo. Cash balances and admin answers go private.
 */
export abstract class RouterService {
  /**
   * Accepts a message: dedupes, stores media, logs it, and queues processing.
   * Returns the inbound log (or null for a duplicate delivery).
   */
  abstract accept(msg: InboundMessage, extras?: Extras): Promise<MessageLog | null>;
  /**
     * A message posted in a group. Only registered people of the group's company are read;
    /** Test helper used by scheduler/dev tools to push a message as the bot. */
  abstract send(phone: string, m: OutboundMessage): Promise<MessageLog>;
}
