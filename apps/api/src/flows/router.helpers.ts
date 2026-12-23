import { InboundMessage } from '../channels/channel.types';
import { DEFAULT_LANG, Lang } from '../common/i18n';
import { ROUTER } from './text/router.text';
import { Intent, Interpretation } from '../common/types';
import type { Actor } from '../core/directory.service';
import { TracePatch, TraceStart } from '../core/trace.service';
import { MessageLog } from '../schemas';

/** In a group, these are acted on even without "@octo": they are the site's bookkeeping. */
export const GROUP_ENTRY_INTENTS: Intent[] = [
  'EXPENSE',
  'UPI_PAYMENT',
  'MATERIAL_RECEIPT',
  'PROGRESS_UPDATE',
  'IMPREST_CREDIT',
  'UNDO',
  'CORRECTION',
  'ATTENDANCE',
  'INDENT',
  'TRANSFER',
  'RENTAL_START',
  'RENTAL_RETURN',
  'STOCK_REGISTER',
  'STOCK_USED',
];

/** Answered in the sender's private chat when asked in a group (cash positions, admin). */
export const PRIVATE_INTENTS: Intent[] = [
  'BALANCE',
  'REPORT',
  'PENDING_TAGS',
  'LIST_SITES',
  'ADD_SITE',
  'ADD_SUPERVISOR',
  'ADD_DEALER',
  'SWITCH_SITE',
  'DEALER_KHATA',
  'HAFTA',
  'ADD_WORKER',
  'RA_BILL',
  'DASHBOARD',
];

/** Photos that are an entry of their own, never a haazri photo even while haazri is being asked. */
export const PHOTO_ENTRY_INTENTS: Intent[] = ['UPI_PAYMENT', 'MATERIAL_RECEIPT', 'STOCK_REGISTER'];

/** A bill or challan the model saw: never a site photo, even while photos are awaited. */
export const isPaperPhoto = (interp: Pick<Interpretation, 'imageKind'>) => interp.imageKind === 'PARCHI' || interp.imageKind === 'CHALLAN';

export const MENTION_RE = /@\s?octo\b/i;

/** Head count from whatever the photo reading gave (attendance, or progress labour counts). */
export function headsOf(i: Interpretation): number | null {
  if (i.attendance?.headCount) return i.attendance.headCount;
  const p = i.progress;
  const n = (p?.mistriCount ?? 0) + (p?.beldarCount ?? 0) + (p?.otherLabourCount ?? 0);
  return n || null;
}

/** What to say about a message OCTO could not open (instead of "Message khali hai"). */
export function unsupportedReply(kind: string, lang: Lang = DEFAULT_LANG): string {
  const t = ROUTER(lang);
  if (kind === 'download_failed') return t.downloadFailed;
  if (kind === 'video') return t.video;
  if (kind === 'sticker') return '🙂';
  return t.partial;
}

/** What an inbound log stores besides its text: the tap, the contact cards or the pin. */
export function inboundPayload(msg: InboundMessage) {
  if (msg.interactive) return { interactive: msg.interactive };
  if (msg.contacts) return { contacts: msg.contacts };
  if (msg.location) return { location: msg.location };
  return null;
}

const CHAT_MEDIA: Record<string, string> = { image: '[photo]', audio: '[voice note]', document: '[PDF document]', location: '[location]' };

/** One line of recent chat for the model: "User: [photo] ye bill hai", "OCTO: …". */
export function chatLine(r: Pick<MessageLog, 'direction' | 'type' | 'text'>): string {
  const who = r.direction === 'in' ? 'User' : 'OCTO';
  const text = (r.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 220);
  return `${who}: ${[CHAT_MEDIA[r.type] ?? '', text].filter(Boolean).join(' ') || '[message]'}`;
}

/** The start of a message's trace: what arrived, from whom, and (WhatsApp) when it was sent. */
export function traceStart(msg: InboundMessage, receivedAt?: Date): TraceStart {
  const tap = msg.interactive ? `[tap] ${msg.interactive.title} (${msg.interactive.id})` : null;
  return {
    phone: msg.from,
    channel: msg.channel,
    kind: msg.interactive ? 'interactive' : msg.type,
    text: tap ?? msg.text ?? (msg.location ? '[location]' : msg.contacts ? '[contact card]' : null),
    sentAt: msg.channel === 'whatsapp' ? msg.timestamp : null,
    receivedAt,
  };
}

const ROLE_NAME: Record<string, string> = { OWNER: 'Owner', SUPERVISOR: 'Supervisor' };

/** Who is speaking, for the trace: the patch to store and a readable line. */
export function traceWho(actor: Actor): { patch: TracePatch['who']; label: string } {
  switch (actor.kind) {
    case 'user':
      return {
        patch: { companyId: actor.company._id, userId: actor.user._id, role: actor.user.role, name: actor.user.name },
        label: `${ROLE_NAME[actor.user.role] ?? actor.user.role} ${actor.user.name} · ${actor.company.name}`,
      };
    case 'dealer':
      return {
        patch: { companyId: actor.dealers[0]?.companyId, role: 'DEALER', name: actor.dealers[0]?.name },
        label: `Dealer ${actor.dealers.map((d) => d.name).join(', ')}`,
      };
    case 'trade':
      return {
        patch: { companyId: actor.company._id, role: 'TRADE', name: actor.trade.name },
        label: `Subcontractor ${actor.trade.name} · ${actor.company.name}`,
      };
    default:
      return { patch: { role: 'UNKNOWN' }, label: 'Unknown number → onboarding' };
  }
}
