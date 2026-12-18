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
    return { kind: 'buttons', text, buttons: sites.map((s) => ({ id: `${idPrefix}:${s._id}`, title: shortLabel(s.name, 20) })) };
  }
  return {
    kind: 'list',
    text,
    buttonLabel: 'Site chunein',
    sections: [
      {
        title: 'Sites',
        rows: sites
          .slice(0, 10)
          .map((s) => ({ id: `${idPrefix}:${s._id}`, title: shortLabel(s.name, 24), ...(s.name.length > 24 ? { description: s.name.slice(0, 72) } : {}) })),
      },
    ],
  };
}

/**
 * Fits a name into a WhatsApp button (20) or list row (24). The end of a site name is what
 * people say ("Powergrid Substation Jhatikara" → "Substation Jhatikara"), so it keeps the last words.
 */
export function shortLabel(name: string, max: number): string {
  const n = name.trim();
  if (n.length <= max) return n;
  const words = n.split(/\s+/);
  let out = words.pop()!;
  while (words.length && out.length + 1 + words[words.length - 1].length <= max) out = `${words.pop()} ${out}`;
  return out.slice(0, max);
}

export function oid(s: string | Types.ObjectId): Types.ObjectId {
  return typeof s === 'string' ? new Types.ObjectId(s) : s;
}
