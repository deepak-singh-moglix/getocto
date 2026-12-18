import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AiService } from '../ai/ai.service';
import { bareContact } from '../ai/heuristic.engine';
import { InboundMessage, OutboundMessage } from '../channels/channel.types';
import { Intent, Interpretation } from '../common/types';
import { istDateKey, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { EventsService } from '../core/events.service';
import { GroupService, groupKey } from '../core/group.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { ConversationState, Group, Media, MessageLog } from '../schemas';
import { AdminFlow, isSelfSupervisor } from './admin.flow';
import { FlowRegistry, FlowRoutes } from './flow-registry';
import { KhataFlow } from './khata.flow';
import { LabourFlow } from './labour.flow';
import { TradeFlow } from './trade.flow';
import { MaterialFlow } from './material.flow';
import { PendingIntent, Turn } from './turn';

/** In a group, these are acted on even without "@octo": they are the site's bookkeeping. */
const GROUP_ENTRY_INTENTS: Intent[] = [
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
];
/** Answered in the sender's private chat when asked in a group (cash positions, admin). */
const PRIVATE_INTENTS: Intent[] = [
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
const MENTION_RE = /@\s?octo\b/i;

type Extras = { transcriptHint?: string };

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
@Injectable()
export class RouterService {
  private readonly log = new Logger(RouterService.name);
  private readonly queues = new Map<string, Promise<void>>();

  constructor(
    @InjectModel('MessageLog') private readonly logs: Model<MessageLog>,
    private readonly dir: DirectoryService,
    private readonly media: MediaService,
    private readonly messaging: MessagingService,
    private readonly events: EventsService,
    private readonly ai: AiService,
    private readonly groups: GroupService,
    private readonly registry: FlowRegistry,
    // Not routed by intent: onboarding (unknown numbers), dealer and subcontractor chats,
    // live location, "X bill 76000", shared contact cards, group help.
    private readonly admin: AdminFlow,
    private readonly material: MaterialFlow,
    private readonly khata: KhataFlow,
    private readonly labour: LabourFlow,
    private readonly trade: TradeFlow,
  ) {
    registry.add(RouterService.name, this.ownRoutes());
  }

  /**
   * Accepts a message: dedupes, stores media, logs it, and queues processing.
   * Returns the inbound log (or null for a duplicate delivery).
   */
  async accept(msg: InboundMessage, extras: Extras = {}) {
    const existing = await this.logs.findOne({ channel: msg.channel, externalId: msg.externalId, direction: 'in' }).lean();
    if (existing) return null;

    let group: Group | null = null;
    if (msg.group) {
      group = msg.group.id
        ? await this.groups.byKey(`g:${msg.group.id}`)
        : msg.group.externalId
          ? await this.groups.byExternal(msg.channel, msg.group.externalId)
          : null;
      if (!group) {
        this.log.warn(`message for unknown group ${JSON.stringify(msg.group)} dropped`);
        return null;
      }
    }
    const conv = group ? groupKey(group) : msg.from;

    const actor = await this.dir.resolve(msg.from);
    const companyId =
      group?.companyId ??
      (actor.kind === 'user' ? actor.company._id : actor.kind === 'dealer' ? actor.dealers[0].companyId : actor.kind === 'trade' ? actor.company._id : null);
    const media = msg.media
      ? await this.media.save({ buffer: msg.media.buffer, mimeType: msg.media.mimeType, filename: msg.media.filename, phone: msg.from, companyId })
      : null;

    let log;
    try {
      log = await this.logs.create({
        phone: conv,
        direction: 'in',
        channel: msg.channel,
        externalId: msg.externalId,
        type: msg.interactive ? 'interactive' : msg.type,
        text: msg.interactive ? msg.interactive.title : (msg.text ?? null),
        mediaId: media?._id ?? null,
        payload: msg.interactive
          ? { interactive: msg.interactive }
          : msg.contacts
            ? { contacts: msg.contacts }
            : msg.location
              ? { location: msg.location }
              : null,
        status: 'received',
        meta: {
          profileName: msg.profileName,
          forwarded: msg.forwarded,
          transcriptHint: extras.transcriptHint ?? null,
          ...(group
            ? {
                from: msg.from,
                senderName: actor.kind === 'user' ? actor.user.name : actor.kind === 'dealer' ? actor.dealers[0].name : (msg.profileName ?? `+${msg.from}`),
              }
            : {}),
        },
      });
    } catch (e) {
      if (e.code === 11000) return null; // raced duplicate webhook delivery
      throw e;
    }
    await this.dir.setState(conv, { lastInboundAt: msg.timestamp ?? new Date(), channel: msg.channel });
    this.events.emit({ type: 'message', message: log.toObject() });

    const prev = this.queues.get(msg.from) ?? Promise.resolve();
    const next = prev
      .then(() => this.process(msg, log.toObject(), media ? media.toObject() : null, extras, group))
      .catch((e) => this.log.error(`process ${msg.from}: ${e.stack ?? e}`));
    this.queues.set(msg.from, next);
    next.finally(() => {
      if (this.queues.get(msg.from) === next) this.queues.delete(msg.from);
    });
    return log.toObject();
  }

  private async process(msg: InboundMessage, log: MessageLog, media: Media | null, extras: Extras, group: Group | null) {
    const conv = group ? groupKey(group) : msg.from;
    this.events.emit({ type: 'typing', phone: conv, on: true });
    try {
      await this.logs.updateOne({ _id: log._id }, { $set: { status: 'read' } });
      this.events.emit({ type: 'message', message: { ...log, status: 'read' } });
      if (group) await this.dispatchGroup(msg, log, media, extras, group);
      else await this.dispatch(msg, log, media, extras);
    } catch (e) {
      this.log.error(e.stack ?? e);
      await this.messaging.send(conv, { kind: 'text', text: '⚠️ Kuch gadbad ho gayi, dobara bhejein. (Error logged)' });
    } finally {
      this.events.emit({ type: 'typing', phone: conv, on: false });
      this.events.emit({ type: 'data-changed' });
    }
  }

  /**
   * A message posted in a group. Only registered people of the group's company are read;
   * a question the bot asks in the group is answered in the group (awaiting.conv).
   */
  private async dispatchGroup(msg: InboundMessage, log: MessageLog, media: Media | null, extras: Extras, group: Group) {
    const conv = groupKey(group);
    const sender = msg.from;
    const rawText = msg.text ?? '';
    const mentioned = !!msg.mentionsBot || MENTION_RE.test(rawText);
    const text = rawText
      .replace(/@\s?octo\b[:,]?/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    msg = { ...msg, text: text || undefined };
    const say = (t: string) => this.messaging.send(conv, { kind: 'text', text: t });

    const actor = await this.dir.resolve(sender);
    if (actor.kind !== 'user' || String(actor.company._id) !== String(group.companyId)) {
      if (mentioned) await say(`🙏 ${msg.profileName ?? 'Ji'}, ye number OCTO par registered nahi hai. Malik se kahein aapko supervisor add karein.`);
      return;
    }
    let state = await this.dir.state(sender);
    if (state.awaiting?.expiresAt && new Date(state.awaiting.expiresAt).getTime() < Date.now()) {
      await this.dir.setAwaiting(sender, null);
      state = { ...state, awaiting: null } as ConversationState;
    }
    // A site group pins entries to its site (when the sender works on it).
    const groupSite = group.siteId ? actor.sites.find((s) => String(s._id) === String(group.siteId)) : undefined;
    const turn: Turn = {
      msg,
      logId: log._id,
      media,
      user: actor.user,
      company: actor.company,
      sites: groupSite ? [groupSite] : actor.sites,
      state,
      group,
      reply: async (m) => {
        await this.messaging.send(conv, typeof m === 'string' ? { kind: 'text', text: m } : m);
      },
      replyPrivate: async (m) => {
        await this.messaging.send(sender, typeof m === 'string' ? { kind: 'text', text: m } : m);
      },
    };
    const before = state.awaiting?.expiresAt ? new Date(state.awaiting.expiresAt).getTime() : null;
    try {
      await this.handleGroupTurn(turn, log, media, extras, mentioned);
    } finally {
      // Questions asked in this group are answered in this group, not in the 1:1 chat.
      const after = await this.dir.state(sender);
      const a = after.awaiting;
      if (a && !a.conv && (a.expiresAt ? new Date(a.expiresAt).getTime() : null) !== before) {
        await this.dir.setState(sender, { awaiting: { ...a, conv } });
      }
    }
  }

  private async handleGroupTurn(turn: Turn, log: MessageLog, media: Media | null, extras: Extras, mentioned: boolean) {
    const conv = groupKey(turn.group!);
    const iid = turn.msg.interactive?.id;
    if (iid) return this.onInteractive(turn, iid);

    const awaiting = turn.state.awaiting;
    if (awaiting && awaiting.conv === conv && (await this.onAwaiting(turn, awaiting, extras))) return;
    if (turn.msg.location && !turn.msg.text && !media) return this.labour.onLocation(turn);
    if (!turn.msg.text && !media) {
      if (mentioned) return this.admin.groupHelp(turn);
      return;
    }

    const interp = await this.interpret(turn, media, extras);
    await this.logs.updateOne({ _id: log._id }, { $set: { 'meta.interpretation': interp } });
    this.events.emit({ type: 'message', message: { ...log, status: 'read', meta: { ...(log.meta ?? {}), interpretation: interp } } });

    const isImage = !!media?.mimeType.startsWith('image/');
    if (!mentioned) {
      // Plain chatter: stay quiet unless it is an entry. Unreadable photos are left alone.
      if (!GROUP_ENTRY_INTENTS.includes(interp.intent) && !(interp.intent === 'PAYEE_TOTAL' && interp.query?.name)) return;
      if (isImage && interp.intent === 'UNKNOWN') return;
      if (interp.intent === 'EXPENSE' && !isImage && !this.looksLikeMoney(turn.msg.text ?? '', interp)) return;
      if (interp.intent === 'PROGRESS_UPDATE' && !isImage && !this.looksLikeProgress(turn.msg.text ?? '', interp)) return;
    }
    if (interp.intent === 'HELP') return this.admin.groupHelp(turn);
    if (PRIVATE_INTENTS.includes(interp.intent)) {
      const priv: Turn = { ...turn, group: null, sites: turn.sites, reply: turn.replyPrivate! };
      // Admin and cash answers are not for the whole group.
      const full = await this.dir.resolve(turn.user.phone);
      if (full.kind === 'user') priv.sites = full.sites;
      await this.route(priv, interp);
      return turn.reply(`🔒 ${turn.user.name} ji, jawab aapki personal chat mein bhej diya.`);
    }
    return this.route(turn, interp);
  }

  /** Group chatter guard: "kal 100 log aayenge" is not a ₹100 expense. */
  private looksLikeMoney(text: string, interp: Interpretation) {
    const t = text.toLowerCase();
    const known = interp.expense?.items.some((i) => i.category !== 'OTHER');
    return (
      !!known ||
      /₹|\brs\.?\b|rupa?y|rupees?|\/-|\b\d+\s*(k|hazar|hazaar)\b|\b(diye|diya|dia|bheje|bheja|paid|kharch|kharcha|bill|payment)\b|\d+\s*(ka|ki|ke)\b/.test(t)
    );
  }

  /** Group chatter guard: "kal slab casting hai" is a plan, not work done. */
  private looksLikeProgress(text: string, interp: Interpretation) {
    const p = interp.progress;
    if (p?.mistriCount || p?.beldarCount || p?.otherLabourCount) return true;
    return /\b(complete|completed|ho gaya|ho gayi|ho gaye|hogaya|hogyi|ho gya|ho gyi|hua|hui|hue|done|finish|finished|khatam|poora|pura|lag gaya|lag gayi|ban gaya|ban gayi|dal gaya|dal gayi)\b/i.test(
      text,
    );
  }

  private async dispatch(msg: InboundMessage, log: MessageLog, media: Media | null, extras: Extras) {
    const phone = msg.from;
    const actor = await this.dir.resolve(phone);
    let state = await this.dir.state(phone);
    if (state.awaiting?.expiresAt && new Date(state.awaiting.expiresAt).getTime() < Date.now()) {
      await this.dir.setAwaiting(phone, null);
      state = { ...state, awaiting: null } as ConversationState;
    }
    // A question asked in a group waits for its answer there, not here.
    if (state.awaiting?.conv) state = { ...state, awaiting: null } as ConversationState;
    const awaiting = state.awaiting;
    const text = msg.text?.trim();
    const iid = msg.interactive?.id;

    /* ── Unknown number: owner onboarding ── */
    if (actor.kind === 'unknown') {
      return this.admin.onboarding(phone, text, awaiting);
    }

    /* ── Dealer: only delivery confirmations ── */
    if (actor.kind === 'dealer') {
      if (iid?.startsWith('mat_ok:')) return this.material.dealerConfirm(phone, iid.split(':')[1]);
      if (iid?.startsWith('mat_dispute:')) return this.material.dealerDispute(phone, iid.split(':')[1]);
      if (awaiting?.type === 'DISPUTE_NOTE') {
        let note = text;
        if (!note && media?.mimeType.startsWith('audio/')) {
          const i = await this.ai.interpret(
            { audio: { buffer: await this.media.read(media), mimeType: media.mimeType }, transcriptHint: extras.transcriptHint },
            {
              ...this.dealerCtx(),
              audit: { companyId: actor.dealers?.[0]?.companyId, phone, channel: msg.channel, mediaId: media._id, purpose: 'dealer_note' },
            },
          );
          note = i.transcript ?? extras.transcriptHint ?? '(voice note)';
        }
        return this.material.dealerNote(phone, awaiting.data.receiptId, note || '(photo)');
      }
      if (text && /\b(hisaab|hisab|khata|khaata|baaki|baki|balance|statement|ledger)\b/i.test(text)) return this.khata.dealerSelf(phone, actor.dealers);
      return this.messaging.send(phone, {
        kind: 'text',
        text: `🙏 Namaste! Ye OCTO hai — ${actor.dealers.map((d) => d.name).join(', ')} ke deliveries yahan confirm hote hain. Delivery message aane par Confirm / Dispute dabayein. Apna khata dekhne ke liye "hisaab" likhein.`,
      });
    }

    /* ── Trade subcontractor: work updates and payout requests ── */
    if (actor.kind === 'trade') {
      return this.trade.onMessage(actor.trade, actor.company, actor.sites, msg, media, extras.transcriptHint);
    }

    /* ── Owner / supervisor ── */
    const turn: Turn = {
      msg,
      logId: log._id,
      media,
      user: actor.user,
      company: actor.company,
      sites: actor.sites,
      state,
      reply: async (m) => {
        await this.messaging.send(phone, typeof m === 'string' ? { kind: 'text', text: m } : m);
      },
    };
    turn.replyPrivate = turn.reply;

    if (iid) return this.onInteractive(turn, iid);
    if (msg.unsupportedKind && !media) return turn.reply(unsupportedReply(msg.unsupportedKind));
    if (msg.contacts?.length) {
      if (turn.user.role !== 'OWNER') return turn.reply('📇 Contact mila. Naye log sirf Malik add kar sakte hain.');
      for (const c of msg.contacts.slice(0, 3)) await this.admin.askRole(turn, c.name, c.phone);
      return;
    }
    if (awaiting && (await this.onAwaiting(turn, awaiting, extras))) return;
    if (await this.preRoute(turn)) return;

    const interp = await this.interpret(turn, media, extras);
    await this.logs.updateOne({ _id: log._id }, { $set: { 'meta.interpretation': interp } });
    this.events.emit({ type: 'message', message: { ...log, status: 'read', meta: { ...(log.meta ?? {}), interpretation: interp } } });
    return this.route(turn, interp);
  }

  /** Deterministic messages that need no AI: a live-location pin, "Rakesh Traders bill 76000". */
  private async preRoute(turn: Turn): Promise<boolean> {
    const text = turn.msg.text?.trim() ?? '';
    if (turn.msg.location && !text && !turn.media) {
      await this.labour.onLocation(turn);
      return true;
    }
    if (!turn.media && turn.user.role === 'OWNER' && isSelfSupervisor(text)) {
      await this.admin.ownerIsSupervisor(turn);
      return true;
    }
    const bill = !turn.media && text.match(/^(.{3,40}?)\s+(?:ka\s+)?(?:bill|bill amount|challan amount)\s*(?:rs\.?|₹)?\s*(\d[\d,]*)\s*(?:rs|rupaye|\/-)?$/i);
    if (bill && (await this.khata.setBill(turn, bill[1], Number(bill[2].replace(/,/g, ''))))) return true;
    return false;
  }

  private dealerCtx() {
    return { role: 'DEALER' as const, sites: [], engineers: [], dealers: [], today: istDateKey() };
  }

  private async interpret(turn: Turn, media: Media | null, extras: Extras, awaitingHint?: string) {
    const engineers = (await this.dir.companySupervisors(turn.company._id)).map((u) => u.name);
    const dealers = (await this.dir.companyDealers(turn.company._id)).map((d) => d.name);
    const active = turn.sites.find((s) => String(s._id) === String(turn.state.activeSiteId));
    const mine = new Set(turn.sites.map((s) => String(s._id)));
    const otherSites = (await this.dir.sites.find({ companyId: turn.company._id, active: true }, { name: 1 }).lean())
      .filter((s) => !mine.has(String(s._id)))
      .map((s) => s.name);
    const progressAwait = turn.state.awaiting?.type === 'PROGRESS';
    return this.ai.interpret(
      {
        text: turn.msg.text,
        transcriptHint: extras.transcriptHint,
        audio: media?.mimeType.startsWith('audio/') ? { buffer: await this.media.read(media), mimeType: media.mimeType } : null,
        images: media?.mimeType.startsWith('image/') ? [{ buffer: await this.media.read(media), mimeType: media.mimeType }] : [],
      },
      {
        role: turn.user.role,
        userName: turn.user.name,
        sites: turn.sites.map((s) => s.name),
        otherSites,
        activeSite: active?.name ?? null,
        engineers,
        dealers,
        awaiting: awaitingHint ?? (progressAwait ? 'daily progress update: work done, labour count, site photos' : null),
        recent: await this.recentChat(turn),
        today: istDateKey(),
        audit: {
          companyId: turn.company._id,
          siteId: active?._id ?? (turn.sites.length === 1 ? turn.sites[0]._id : null),
          userId: turn.user._id,
          phone: turn.msg.from,
          channel: turn.msg.channel,
          messageLogId: turn.logId,
          mediaId: media?._id,
          purpose: awaitingHint ? 'awaiting' : turn.group ? 'group_message' : 'message',
          hint: awaitingHint ?? null,
        },
      },
    );
  }

  /**
   * The last few messages of this chat (30 min), so the model can read "ye upi tag nahi tha",
   * "abhi to bheja photo" or "ye pdf galat hai" against what was just said and sent.
   */
  private async recentChat(turn: Turn): Promise<string[]> {
    const conv = turn.group ? groupKey(turn.group) : turn.msg.from;
    const since = new Date(Date.now() - 30 * 60_000);
    const rows = await this.logs
      .find({ phone: conv, _id: { $ne: turn.logId }, createdAt: { $gte: since } }, { direction: 1, type: 1, text: 1, payload: 1, meta: 1 })
      .sort({ _id: -1 })
      .limit(6)
      .lean();
    return rows.reverse().map((r) => {
      const who = r.direction === 'in' ? 'User' : 'OCTO';
      const what =
        r.type === 'image'
          ? '[photo]'
          : r.type === 'audio'
            ? '[voice note]'
            : r.type === 'document'
              ? '[PDF document]'
              : r.type === 'location'
                ? '[location]'
                : '';
      const text = (r.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 220);
      return `${who}: ${[what, text].filter(Boolean).join(' ') || '[message]'}`;
    });
  }

  /** Intent → flow. `forcedSiteId` is set when replaying a parked intent after a site pick. */
  private async route(turn: Turn, interp: Interpretation, forcedSiteId?: string): Promise<void> {
    const media = turn.media;
    const isImage = !!media?.mimeType.startsWith('image/');

    if (interp.reply === 'NO_TRANSCRIPT') {
      return turn.reply('🎙️ Voice note mila, par sun nahi paaye. Text mein likh dein.');
    }

    // Image with no understood intent: progress window → site photo; else ask.
    if (
      isImage &&
      (turn.state.awaiting?.type === 'HAAZRI' || interp.intent === 'ATTENDANCE') &&
      interp.intent !== 'UPI_PAYMENT' &&
      interp.intent !== 'MATERIAL_RECEIPT'
    ) {
      return this.runIntent(turn, { ...interp, intent: 'ATTENDANCE', attendance: interp.attendance ?? { headCount: headsOf(interp) } }, forcedSiteId);
    }
    if (isImage && interp.intent === 'UNKNOWN') {
      if (turn.state.awaiting?.type === 'PROGRESS' || interp.imageKind === 'SITE_PHOTO') {
        return this.runIntent(turn, { ...interp, intent: 'PROGRESS_UPDATE', progress: { work: [] } }, forcedSiteId);
      }
      // A photo the model couldn't look at says nothing about what it is: ask, don't call it a blurry parchi.
      const unseen = !this.ai.readsImages && !turn.msg.text?.trim();
      if (!unseen && (interp.imageKind === 'PARCHI' || (interp.ocrConfidence ?? 1) < 0.75))
        return this.runIntent(turn, { ...interp, intent: 'EXPENSE' }, forcedSiteId);
      return turn.reply({
        kind: 'buttons',
        text: this.ai.readsImages ? '📷 Photo mili. Ye kya hai?' : '📷 Photo mili. Photo abhi khud padh nahi sakte. Ye kya hai?',
        buttons: [
          { id: `img_kind:${media!._id}:PARCHI`, title: 'Parchi / Bill' },
          { id: `img_kind:${media!._id}:CHALLAN`, title: 'Challan (Maal)' },
          { id: `img_kind:${media!._id}:SITE_PHOTO`, title: 'Site Photo' },
        ],
      });
    }

    // "Raj 8737836035" that the model didn't place: still a contact to add, so ask which kind.
    if (interp.intent === 'UNKNOWN' && turn.user.role === 'OWNER' && !media) {
      const contact = bareContact(turn.msg.text ?? '');
      if (contact) return this.admin.askRole(turn, contact.name, contact.phone);
    }

    return this.runIntent(turn, interp, forcedSiteId);
  }

  /** Hands an understood message to the flow registered for its intent. */
  private async runIntent(turn: Turn, interp: Interpretation, siteId?: string): Promise<void> {
    const handler = this.registry.intent(interp.intent);
    if (handler) {
      await handler(turn, interp, siteId);
      return;
    }
    return turn.reply({
      kind: 'buttons',
      text: interp.reply && interp.engine !== 'heuristic' ? interp.reply : '🤔 Samajh nahi aaya. Kharcha, material, kaam ya UPI screenshot bhejein.',
      buttons: [{ id: 'help', title: 'Help' }],
    });
  }

  /** Button / list replies carry their own context in the id, so they never need the AI. */
  private async onInteractive(turn: Turn, id: string): Promise<void> {
    const [action, ...args] = id.split(':');
    const handler = this.registry.button(action);
    if (!handler) return turn.reply('Ye option ab valid nahi hai.');
    await handler(turn, args, id);
  }

  /**
   * Handles a reply to a question the bot asked. Returns false to fall through to normal
   * interpretation (e.g. the user ignored the question and sent something else).
   */
  private async onAwaiting(turn: Turn, awaiting: NonNullable<ConversationState['awaiting']>, extras: Extras): Promise<boolean> {
    const handler = this.registry.reply(awaiting.type);
    if (!handler) return false; // e.g. PROGRESS / HAAZRI: read as a normal message with that context
    const text = turn.msg.text?.trim() ?? '';
    return handler(turn, awaiting, {
      text,
      isSkip: /^(skip|chhodo|rehne do|cancel|nahi)$/i.test(text),
      interpret: (hint) => this.interpret(turn, turn.media, extras, hint),
    });
  }

  /** The router's own routes: picking a site replays the message that was waiting for it. */
  private ownRoutes(): FlowRoutes {
    return {
      buttons: {
        pick_site: async (turn, [siteId]) => {
          const pending = turn.state.awaiting?.type === 'PICK_SITE' ? (turn.state.awaiting.data as PendingIntent) : null;
          await this.dir.setAwaiting(turn.user.phone, null);
          if (!pending) return this.onInteractive(turn, `set_site:${siteId}`);
          const media = pending.mediaId ? await this.media.get(pending.mediaId) : null;
          const replay: Turn = { ...turn, media, logId: new Types.ObjectId(pending.logId), state: { ...turn.state, awaiting: null } as ConversationState };
          return this.route(replay, pending.interp, siteId);
        },
      },
      replies: {
        PICK_SITE: async (turn, _a, { text }) => {
          const site = this.dir.matchSite(text, turn.sites);
          if (!site) {
            // Not a site name → treat as a new message; drop the parked one.
            if (text && turn.sites.length) await this.dir.setAwaiting(turn.user.phone, null);
            return false;
          }
          await this.onInteractive(turn, `pick_site:${site._id}`);
          return true;
        },
      },
    };
  }

  /** Test helper used by scheduler/dev tools to push a message as the bot. */
  send(phone: string, m: OutboundMessage) {
    return this.messaging.send(phone, m);
  }
}

/** Head count from whatever the photo reading gave (attendance, or progress labour counts). */
function headsOf(i: Interpretation): number | null {
  if (i.attendance?.headCount) return i.attendance.headCount;
  const p = i.progress;
  const n = (p?.mistriCount ?? 0) + (p?.beldarCount ?? 0) + (p?.otherLabourCount ?? 0);
  return n || null;
}

/** What to say about a message OCTO could not open (instead of "Message khali hai"). */
export function unsupportedReply(kind: string): string {
  if (kind === 'download_failed') return '📷 Photo / file WhatsApp se download nahi ho payi. Kripya dobara bhejein.';
  if (kind === 'video') return '🎥 Video abhi save nahi hota. Kaam dikhana hai to 2-3 photo bhejein.';
  if (kind === 'sticker') return '🙂';
  return '📷 Ye message WhatsApp se poora nahi aaya (album ya forward ho sakta hai). Photos ek-ek karke bhejein, ya caption ke saath.';
}
