import { Types } from 'mongoose';
import { InboundMessage, OutboundMessage } from '../channels/channel.types';
import { Lang } from '../common/i18n';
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
  /** Reply language: the sender's in a 1:1 chat, the company's default in a group. */
  lang: Lang;
  /** Set when the message came from a group chat: replies go to the group. */
  group?: Group | null;
  /** Sends privately to the sender (same as reply() in a 1:1 chat). */
  replyPrivate?: (m: OutboundMessage | string) => Promise<void>;
  reply: (m: OutboundMessage | string) => Promise<void>;
  /** Runs an understood intent as if the user had said it (a tap that means "Rakesh ko 50000 diye"). */
  run: (interp: Interpretation) => Promise<void>;
  /** Presses a button id as if the user had tapped it (a menu row that opens another flow's step). */
  press: (id: string) => Promise<void>;
}

/** One option of a picker. Titles are cut to WhatsApp's limits; ids carry the context. */
export interface Choice {
  id: string;
  title: string;
  description?: string;
}

/**
 * The tap version of "which one?": up to 3 choices become reply buttons, more become a list
 * (WhatsApp shows at most 10 rows, so callers put the likeliest first).
 */
export function choose(text: string, choices: Choice[], buttonLabel = 'Chunein', section = 'Options'): OutboundMessage {
  if (choices.length <= 3) {
    return { kind: 'buttons', text, buttons: choices.map((c) => ({ id: c.id, title: shortLabel(c.title, 20) })) };
  }
  const rows = choices.slice(0, 10).map((c) => ({
    id: c.id,
    title: shortLabel(c.title, 24),
    ...(c.description ? { description: c.description.slice(0, 72) } : {}),
  }));
  return { kind: 'list', text, buttonLabel: buttonLabel.slice(0, 20), sections: [{ title: section.slice(0, 24), rows }] };
}

/** Parsed intent waiting on a site choice; replayed once the user picks one. */
export interface PendingIntent {
  interp: Interpretation;
  mediaId?: string | null;
  logId: string;
}

export function siteList(text: string, sites: Site[], idPrefix: string, lang: Lang = 'hinglish'): OutboundMessage {
  const choices = sites.map((s) => ({ id: `${idPrefix}:${s._id}`, title: s.name, ...(s.name.length > 24 ? { description: s.name } : {}) }));
  return choose(text, choices, lang === 'en' ? 'Pick a site' : 'Site chunein', 'Sites');
}

/** The list button label "Chunein" in the turn's language. */
export const pickLabel = (lang: Lang) => (lang === 'en' ? 'Choose' : 'Chunein');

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
