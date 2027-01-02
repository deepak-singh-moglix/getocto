import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Chats: per-phone conversation state, groups, the message log and stored media. */

/** Questions the bot can be waiting on an answer to (see FlowRoutes.replies). */
export type AwaitingType =
  | 'ONBOARD_NAME'
  | 'ONBOARD_COMPANY'
  | 'ONBOARD_SITE'
  | 'ONBOARD_SIGNUP'
  | 'ADD_PERSON'
  | 'PICK_SITE'
  | 'PAYEE_LABEL'
  | 'DEALER_PHONE'
  | 'DEALER_NAME'
  | 'DISPUTE_NOTE'
  | 'EXPENSE_CLARIFY'
  | 'UPI_CLARIFY'
  | 'CHALLAN_CLARIFY'
  | 'PROGRESS'
  | 'HAAZRI'
  | 'TRANSFER_NOTE'
  | 'INDENT_QTY'
  | 'RECEIPT_AMOUNT'
  | 'SITE_NAME'
  | 'DEALER_PAY'
  | 'FIX_AMOUNT'
  | 'EXPENSE_REPEAT'
  | 'CASH_KIND'
  | 'STOCK_FIX'
  | 'STOCK_DIR'
  | 'SHARE_PDF';

export interface Awaiting {
  type: AwaitingType;
  data?: any;
  expiresAt?: Date | null;
  /** Conversation the question was asked in, when not the 1:1 chat (a group key). */
  conv?: string | null;
}
export interface ConversationState {
  id: string;
  phone: string;
  channel: string;
  lastInboundAt?: Date | null;
  activeSiteId?: Id | null;
  awaiting?: Awaiting | null;
  lastAction?: { kind: string; id: string; at: Date } | null;
  /** Set when the person sent STOP: no business-initiated messages until START. */
  optedOutAt?: Date | null;
}
export const ConversationStateSchema = new Schema<ConversationState>(
  {
    phone: { type: String, required: true, unique: true },
    // Set by the first inbound message; empty until then, so sends fall back to DEFAULT_CHANNEL.
    channel: { type: String, default: null },
    lastInboundAt: { type: Date, default: null },
    activeSiteId: { type: ObjectId, default: null },
    awaiting: { type: Schema.Types.Mixed, default: null },
    lastAction: { type: Schema.Types.Mixed, default: null },
    optedOutAt: { type: Date, default: null },
  },
  ts,
);

/**
 * A group chat OCTO is part of (site group: owner + engineers + munshi …). Messages in it are
 * logged under the conversation key `g:<_id>`; the sender is kept in meta.from.
 * On WhatsApp the group is created by the business (Groups API) and `externalId` is its id.
 */
export interface Group {
  id: string;
  companyId: Id;
  name: string;
  siteId?: Id | null;
  channel: string;
  externalId?: string | null;
  /** WhatsApp: request id of the create call, matched when the group_create webhook arrives. */
  requestId?: string | null;
  inviteLink?: string | null;
  members: string[];
  createdBy: Id;
  active: boolean;
  createdAt: Date;
}
export const GroupSchema = new Schema<Group>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    name: { type: String, required: true },
    siteId: { type: ObjectId, default: null },
    channel: { type: String, default: 'web' },
    externalId: { type: String, default: null },
    requestId: { type: String, default: null },
    inviteLink: { type: String, default: null },
    members: { type: [String], default: [], index: true },
    createdBy: { type: ObjectId, required: true },
    active: { type: Boolean, default: true },
  },
  ts,
);
GroupSchema.index({ channel: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } });

/** Every message in or out, on any channel. The web simulator renders straight from this. */
export interface MessageLog {
  id: string;
  /** Conversation key: the user's phone for a 1:1 chat, `g:<groupId>` for a group. */
  phone: string;
  direction: 'in' | 'out';
  channel: string;
  externalId?: string | null;
  type: string;
  text?: string | null;
  mediaId?: Id | null;
  payload?: any;
  /** queued → sent → delivered → read, or failed (outbound). */
  status: string;
  /** Why an outbound message failed: our send, or Meta's delivery receipt. */
  error?: string | null;
  meta?: any;
  createdAt: Date;
}
export const MessageLogSchema = new Schema<MessageLog>(
  {
    phone: { type: String, required: true, index: true },
    direction: { type: String, enum: ['in', 'out'], required: true },
    channel: { type: String, required: true },
    externalId: { type: String, default: null },
    type: { type: String, required: true },
    text: { type: String, default: null },
    mediaId: { type: ObjectId, default: null },
    payload: { type: Schema.Types.Mixed, default: null },
    status: { type: String, default: 'sent' },
    error: { type: String, default: null },
    meta: { type: Schema.Types.Mixed, default: null },
  },
  ts,
);
MessageLogSchema.index({ channel: 1, externalId: 1 }, { unique: true, partialFilterExpression: { direction: 'in', externalId: { $type: 'string' } } });
MessageLogSchema.index({ externalId: 1 }, { partialFilterExpression: { direction: 'out', externalId: { $type: 'string' } } });
MessageLogSchema.index({ createdAt: -1 }, { partialFilterExpression: { status: 'failed' } });

export interface Media {
  id: string;
  companyId?: Id | null;
  phone: string;
  mimeType: string;
  filename?: string | null;
  size: number;
  storageKey: string;
  /** Where the file was written: local disk or S3. Older records have none (disk). */
  storage?: 'disk' | 's3' | null;
  sha256: string;
  dhash?: string | null;
  kind?: string | null;
  createdAt: Date;
}
export const MediaSchema = new Schema<Media>(
  {
    companyId: { type: ObjectId, default: null, index: true },
    phone: { type: String, required: true },
    mimeType: { type: String, required: true },
    filename: { type: String, default: null },
    size: Number,
    storageKey: { type: String, required: true },
    storage: { type: String, default: null },
    sha256: { type: String, index: true },
    dhash: { type: String, default: null },
    kind: { type: String, default: null },
  },
  ts,
);
