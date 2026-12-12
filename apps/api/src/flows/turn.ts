import { Types } from 'mongoose';
import { InboundMessage, OutboundMessage } from '../channels/channel.types';
import { Interpretation } from '../common/types';
import { Company, ConversationState, Group, Media, Site, User } from '../schemas';

/** Everything a flow handler needs about the message being processed. */
export interface Turn {
  msg: InboundMessage;
  logId: Types.ObjectId;
  media: Media | null;
  user: User;
  company: Company;
  sites: Site[];
  state: ConversationState;
  /** Set when the message came from a group chat: replies go to the group. */
  group?: Group | null;
  /** Sends privately to the sender (same as reply() in a 1:1 chat). */
  replyPrivate?: (m: OutboundMessage | string) => Promise<void>;
  reply: (m: OutboundMessage | string) => Promise<void>;
}

/** Parsed intent waiting on a site choice; replayed once the user picks one. */
export interface PendingIntent {
  interp: Interpretation;
  mediaId?: string | null;
  logId: string;
}

export function siteList(text: string, sites: Site[], idPrefix: string): OutboundMessage {
  if (sites.length <= 3) {
    return { kind: 'buttons', text, buttons: sites.map((s) => ({ id: `${idPrefix}:${s._id}`, title: s.name.slice(0, 20) })) };
  }
  return {
    kind: 'list',
    text,
    buttonLabel: 'Site chunein',
    sections: [{ title: 'Sites', rows: sites.slice(0, 10).map((s) => ({ id: `${idPrefix}:${s._id}`, title: s.name.slice(0, 24) })) }],
  };
}

export function oid(s: string | Types.ObjectId): Types.ObjectId {
  return typeof s === 'string' ? new Types.ObjectId(s) : s;
}
