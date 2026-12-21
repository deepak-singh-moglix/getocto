/**
 * Channel contract. The core never knows whether a message came from the web simulator
 * or WhatsApp Cloud API: adapters translate to/from these shapes.
 */
export type ChannelName = 'web' | 'whatsapp';

export interface InboundMessage {
  channel: ChannelName;
  /** Provider message id (wamid on WhatsApp, client uuid on web). Used for idempotency. */
  externalId: string;
  from: string;
  profileName?: string;
  timestamp: Date;
  type: 'text' | 'audio' | 'image' | 'document' | 'interactive' | 'location' | 'contacts' | 'unsupported';
  /** Text body, or the caption of a media message. */
  text?: string;
  /** Media already downloaded by the adapter (WhatsApp media URLs expire within minutes). */
  media?: { buffer: Buffer; mimeType: string; filename?: string };
  /** Reply to a button or list message. */
  interactive?: { id: string; title: string };
  location?: { latitude: number; longitude: number };
  /** Shared WhatsApp contact card(s). */
  contacts?: { name: string; phone: string }[];
  forwarded?: boolean;
  /** Set when the message was posted in a group: our Group id (web) or the provider's group id. */
  group?: { id?: string; externalId?: string; name?: string };
  /** type 'unsupported': what WhatsApp sent ("video", "sticker", "unsupported") or "download_failed". */
  unsupportedKind?: string;
  /** The message @-mentions OCTO (group chats only answer chatter when mentioned). */
  mentionsBot?: boolean;
}

export interface Button {
  id: string;
  title: string; // WhatsApp: max 20 chars, max 3 buttons
}

export interface ListRow {
  id: string;
  title: string; // WhatsApp: max 24 chars
  description?: string;
}

export type OutboundMessage =
  | { kind: 'text'; text: string }
  | { kind: 'buttons'; text: string; buttons: Button[]; footer?: string; headerMediaId?: string }
  | { kind: 'list'; text: string; buttonLabel: string; sections: { title: string; rows: ListRow[] }[]; footer?: string }
  | { kind: 'image'; mediaId: string; caption?: string }
  | { kind: 'document'; mediaId: string; filename: string; caption?: string }
  | {
      /** Pre-approved Meta template. Needed for business-initiated messages outside the 24h window. */
      kind: 'template';
      name: string;
      language: string;
      params: string[];
      /** Rendered body, for logs and the web simulator. */
      preview: string;
      buttons?: Button[];
      headerMediaId?: string;
      headerType?: 'image' | 'document';
      headerFilename?: string;
      /** Authentication template: the one-time code for its Copy code button. */
      copyCode?: string;
    };

export interface SendContext {
  /** MessageLog id of this outbound message. */
  logId: string;
}

export interface ChannelAdapter {
  readonly name: ChannelName;
  send(to: string, msg: OutboundMessage, ctx: SendContext): Promise<{ externalId?: string }>;
}
