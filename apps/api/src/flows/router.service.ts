import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AiService } from '../ai/ai.service';
import { bareContact } from '../ai/heuristic.engine';
import { InboundMessage, OutboundMessage } from '../channels/channel.types';
import { ExpenseCategory, Intent, Interpretation } from '../common/types';
import { istDateKey, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { EventsService } from '../core/events.service';
import { GroupService, groupKey } from '../core/group.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { ConversationState, Group, Media, MessageLog } from '../schemas';
import { AdminFlow } from './admin.flow';
import { GuardService } from './guard.service';
import { IndentFlow } from './indent.flow';
import { KhataFlow } from './khata.flow';
import { LabourFlow } from './labour.flow';
import { RaBillFlow } from './ra-bill.flow';
import { SiteOpsFlow } from './site-ops.flow';
import { TradeFlow } from './trade.flow';
import { DashboardService } from '../dashboard/dashboard.service';
import { ExpenseFlow } from './expense.flow';
import { MaterialFlow } from './material.flow';
import { ProgressFlow } from './progress.flow';
import { QueryFlow } from './query.flow';
import { ReportFlow } from './report.flow';
import { PendingIntent, Turn } from './turn';
import { UpiFlow } from './upi.flow';

/** In a group, these are acted on even without "@octo": they are the site's bookkeeping. */
const GROUP_ENTRY_INTENTS: Intent[] = ['EXPENSE', 'UPI_PAYMENT', 'MATERIAL_RECEIPT', 'PROGRESS_UPDATE', 'IMPREST_CREDIT', 'UNDO', 'CORRECTION', 'ATTENDANCE', 'INDENT', 'TRANSFER', 'RENTAL_START', 'RENTAL_RETURN'];
/** Answered in the sender's private chat when asked in a group (cash positions, admin). */
/** A question, not an answer: "kitna", "kya", "kab", "?"… */
const QUESTION_RE = /\?|\b(kitna|kitne|kitni|kya|kab|kaise|kaun|kahan|kyu|kyun|how|what|when|which|batao|btao|bata do)\b/i;
/** Words that say what a new contact is; without one, "Raj 8737836035" gets asked about. */
const ROLE_WORD = /\b(dealer|supplier|vendor|dukaan|dukan|shop|traders?|hardware|store|supervisor|engineer|munshi|incharge|in-charge|site wala)\b/i;
const PRIVATE_INTENTS: Intent[] = ['BALANCE', 'REPORT', 'PENDING_TAGS', 'LIST_SITES', 'ADD_SITE', 'ADD_SUPERVISOR', 'ADD_DEALER', 'SWITCH_SITE', 'DEALER_KHATA', 'HAFTA', 'ADD_WORKER', 'RA_BILL', 'DASHBOARD'];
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
    private readonly admin: AdminFlow,
    private readonly expense: ExpenseFlow,
    private readonly upi: UpiFlow,
    private readonly material: MaterialFlow,
    private readonly progress: ProgressFlow,
    private readonly report: ReportFlow,
    private readonly query: QueryFlow,
    private readonly groups: GroupService,
    private readonly guard: GuardService,
    private readonly khata: KhataFlow,
    private readonly labour: LabourFlow,
    private readonly indent: IndentFlow,
    private readonly trade: TradeFlow,
    private readonly siteOps: SiteOpsFlow,
    private readonly raBill: RaBillFlow,
    private readonly dash: DashboardService,
  ) {}

  /**
   * Accepts a message: dedupes, stores media, logs it, and queues processing.
   * Returns the inbound log (or null for a duplicate delivery).
   */
  async accept(msg: InboundMessage, extras: Extras = {}) {
    const existing = await this.logs.findOne({ channel: msg.channel, externalId: msg.externalId, direction: 'in' }).lean();
    if (existing) return null;

    let group: Group | null = null;
    if (msg.group) {
      group = msg.group.id ? await this.groups.byKey(`g:${msg.group.id}`) : msg.group.externalId ? await this.groups.byExternal(msg.channel, msg.group.externalId) : null;
      if (!group) {
        this.log.warn(`message for unknown group ${JSON.stringify(msg.group)} dropped`);
        return null;
      }
    }
    const conv = group ? groupKey(group) : msg.from;

    const actor = await this.dir.resolve(msg.from);
    const companyId = group?.companyId ?? (actor.kind === 'user' ? actor.company._id : actor.kind === 'dealer' ? actor.dealers[0].companyId : actor.kind === 'trade' ? actor.company._id : null);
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
        payload: msg.interactive ? { interactive: msg.interactive } : msg.contacts ? { contacts: msg.contacts } : msg.location ? { location: msg.location } : null,
        status: 'received',
        meta: {
          profileName: msg.profileName,
          forwarded: msg.forwarded,
          transcriptHint: extras.transcriptHint ?? null,
          ...(group ? { from: msg.from, senderName: actor.kind === 'user' ? actor.user.name : actor.kind === 'dealer' ? actor.dealers[0].name : (msg.profileName ?? `+${msg.from}`) } : {}),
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
    const text = rawText.replace(/@\s?octo\b[:,]?/gi, ' ').replace(/\s+/g, ' ').trim();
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
    return !!known || /₹|\brs\.?\b|rupa?y|rupees?|\/-|\b\d+\s*(k|hazar|hazaar)\b|\b(diye|diya|dia|bheje|bheja|paid|kharch|kharcha|bill|payment)\b|\d+\s*(ka|ki|ke)\b/.test(t);
  }

  /** Group chatter guard: "kal slab casting hai" is a plan, not work done. */
  private looksLikeProgress(text: string, interp: Interpretation) {
    const p = interp.progress;
    if (p?.mistriCount || p?.beldarCount || p?.otherLabourCount) return true;
    return /\b(complete|completed|ho gaya|ho gayi|ho gaye|hogaya|hogyi|ho gya|ho gyi|hua|hui|hue|done|finish|finished|khatam|poora|pura|lag gaya|lag gayi|ban gaya|ban gayi|dal gaya|dal gayi)\b/i.test(text);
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
          const i = await this.ai.interpret({ audio: { buffer: await this.media.read(media), mimeType: media.mimeType }, transcriptHint: extras.transcriptHint }, { ...this.dealerCtx(), audit: { companyId: actor.dealers?.[0]?.companyId, phone, channel: msg.channel, mediaId: media._id, purpose: 'dealer_note' } });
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
    const otherSites = (await this.dir.sites.find({ companyId: turn.company._id, active: true }, { name: 1 }).lean()).filter((s) => !mine.has(String(s._id))).map((s) => s.name);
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

  /** Intent → flow. `forcedSiteId` is set when replaying a parked intent after a site pick. */
  private async route(turn: Turn, interp: Interpretation, forcedSiteId?: string): Promise<void> {
    const media = turn.media;
    const isImage = !!media?.mimeType.startsWith('image/');

    if (interp.reply === 'NO_TRANSCRIPT') {
      return turn.reply('🎙️ Voice note mila, par sun nahi paaye. Text mein likh dein.');
    }

    // Image with no understood intent: progress window → site photo; else ask.
    if (isImage && (turn.state.awaiting?.type === 'HAAZRI' || interp.intent === 'ATTENDANCE') && interp.intent !== 'UPI_PAYMENT' && interp.intent !== 'MATERIAL_RECEIPT') {
      return this.labour.record(turn, { ...interp, intent: 'ATTENDANCE', attendance: interp.attendance ?? { headCount: headsOf(interp) } }, forcedSiteId);
    }
    if (isImage && interp.intent === 'UNKNOWN') {
      if (turn.state.awaiting?.type === 'PROGRESS' || interp.imageKind === 'SITE_PHOTO') {
        return this.progress.update(turn, { ...interp, intent: 'PROGRESS_UPDATE', progress: { work: [] } }, forcedSiteId);
      }
      // A photo the model couldn't look at says nothing about what it is: ask, don't call it a blurry parchi.
      const unseen = !this.ai.readsImages && !turn.msg.text?.trim();
      if (!unseen && (interp.imageKind === 'PARCHI' || (interp.ocrConfidence ?? 1) < 0.75)) return this.expense.expense(turn, { ...interp, intent: 'EXPENSE' }, forcedSiteId);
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
      if (contact) return this.askContactRole(turn, contact.name, contact.phone);
    }

    switch (interp.intent) {
      case 'IMPREST_CREDIT':
        return this.expense.imprest(turn, interp, forcedSiteId);
      case 'EXPENSE':
        // "Raju Plumber ko 5000 advance" — a known trade / worker is the payee.
        if (interp.expense && !interp.expense.paidTo) {
          const t = (turn.msg.text ?? '').toLowerCase();
          const names = [...(await this.dir.companyTrades(turn.company._id)).map((x) => x.name), ...(await this.labour.workerNames(turn.company._id))].sort((a, b) => b.length - a.length);
          const hit = names.find((n) => new RegExp(`(^|\\s)${n.toLowerCase().replace(/[^a-z0-9 ]/g, '.')}\\s+(ko|ku)\\b`).test(t));
          if (hit) interp.expense.paidTo = hit;
        }
        return this.expense.expense(turn, interp, forcedSiteId);
      case 'UPI_PAYMENT':
        return this.upi.capture(turn, interp);
      case 'MATERIAL_RECEIPT':
        return this.material.receive(turn, interp, forcedSiteId);
      case 'PROGRESS_UPDATE':
        return this.progress.update(turn, interp, forcedSiteId);
      case 'REPORT':
        return this.report.onDemand(turn);
      case 'BALANCE':
        return turn.user.role === 'OWNER' ? this.query.cashPosition(turn, interp) : this.expense.balance(turn);
      case 'UNDO':
        return this.expense.undo(turn);
      case 'CORRECTION':
        return this.expense.correct(turn, interp);
      case 'SWITCH_SITE':
        return this.expense.switchActive(turn, interp);
      case 'ADD_SITE':
        return this.admin.addSite(turn, interp);
      case 'ADD_SUPERVISOR':
      case 'ADD_DEALER':
        // A bare "Raj 8737836035" doesn't say who Raj is: ask instead of guessing.
        if (turn.user.role === 'OWNER' && interp.person?.name && interp.person.phone && !ROLE_WORD.test(turn.msg.text ?? '')) {
          return this.askContactRole(turn, interp.person.name, interp.person.phone);
        }
        return interp.intent === 'ADD_SUPERVISOR' ? this.admin.addSupervisor(turn, interp) : this.admin.addDealer(turn, interp);
      case 'LIST_SITES':
        return this.admin.listSites(turn);
      case 'PAYEE_TOTAL': {
        // "Rakesh Traders ka hisaab" names a dealer: that is their khata.
        const dealer = interp.query?.name ? await this.khata.findDealer(turn.company._id, interp.query.name) : null;
        if (dealer && /\b(hisaab|hisab|khata|khaata|baaki|baki|due)\b/i.test(turn.msg.text ?? '')) return this.khata.show(turn, interp, dealer);
        if (!dealer && interp.query?.name && /\b(hisaab|hisab|khata)\b/i.test(turn.msg.text ?? '') && (await this.trade.ownerStatement(turn, interp.query.name))) return;
        return this.query.payeeTotal(turn, interp);
      }
      case 'DEALER_KHATA':
        if (interp.query?.name && !(await this.khata.findDealer(turn.company._id, interp.query.name)) && (await this.trade.ownerStatement(turn, interp.query.name))) return;
        return this.khata.show(turn, interp);
      case 'TRANSFER':
        return this.siteOps.transfer(turn, interp);
      case 'RENTAL_START':
        return this.siteOps.rentalStart(turn, interp, forcedSiteId);
      case 'RENTAL_RETURN':
        return this.siteOps.rentalReturn(turn, interp);
      case 'RA_BILL':
        return this.raBill.generate(turn, interp, forcedSiteId);
      case 'DASHBOARD':
        return this.dash.sendLink(turn);
      case 'ADD_WORKER':
        return this.labour.addWorker(turn, interp, forcedSiteId);
      case 'ATTENDANCE':
        return this.labour.record(turn, interp, forcedSiteId);
      case 'HAFTA':
        return this.labour.hafta(turn, interp);
      case 'INDENT':
        return this.indent.create(turn, interp, forcedSiteId);
      case 'MATERIAL_TOTAL':
        return this.query.materialTotal(turn, interp);
      case 'PENDING_TAGS':
        if (turn.user.role !== 'OWNER') return turn.reply('Ye sirf Malik ke liye hai.');
        await this.upi.promptNext(turn.user);
        return;
      case 'HELP':
        return this.admin.help(turn, interp);
      default:
        return turn.reply({
          kind: 'buttons',
          text: interp.reply && interp.engine !== 'heuristic' ? interp.reply : '🤔 Samajh nahi aaya. Kharcha, material, kaam ya UPI screenshot bhejein.',
          buttons: [{ id: 'help', title: 'Help' }],
        });
    }
  }

  private askContactRole(turn: Turn, name: string, phone: string) {
    return this.admin.askRole(turn, name, phone);
  }

  /** Button / list replies carry their own context in the id, so they never need the AI. */
  private async onInteractive(turn: Turn, id: string): Promise<void> {
    const [action, a, b, c] = id.split(':');
    switch (action) {
      case 'undo':
        return this.expense.undo(turn, a);
      case 'switch_site':
        return this.expense.askSwitch(turn, a);
      case 'move':
        return this.expense.moveGroup(turn, a, b);
      case 'set_site':
        return this.expense.setActive(turn, a);
      case 'pick_site': {
        const pending = turn.state.awaiting?.type === 'PICK_SITE' ? (turn.state.awaiting.data as PendingIntent) : null;
        await this.dir.setAwaiting(turn.user.phone, null);
        if (!pending) return this.expense.setActive(turn, a);
        const media = pending.mediaId ? await this.media.get(pending.mediaId) : null;
        const replay: Turn = { ...turn, media, logId: new Types.ObjectId(pending.logId), state: { ...turn.state, awaiting: null } as ConversationState };
        return this.route(replay, pending.interp, a);
      }
      case 'upi_next':
        await this.upi.promptNext(turn.user);
        return;
      case 'upi_ask':
        return this.upi.askOne(turn, a);
      case 'upi_cat':
        await this.upi.onCategory(turn, a, b as ExpenseCategory);
        return;
      case 'upi_site':
        return this.upi.onSite(turn, a, b as ExpenseCategory, c);
      case 'payee_skip':
        return this.upi.setPayeeLabel(turn, a, null);
      case 'prog_start':
        return this.progress.start(turn, a);
      case 'report':
        return this.report.onDemand(turn);
      case 'help':
        return this.admin.help(turn);
      case 'img_kind': {
        const media = await this.media.get(a);
        if (!media) return turn.reply('Photo nahi mili.');
        const t: Turn = { ...turn, media };
        if (b === 'SITE_PHOTO') return this.progress.update(t, { intent: 'PROGRESS_UPDATE', confidence: 1, progress: { work: [] } });
        await this.media.setMeta(media._id, { kind: b });
        const type = b === 'PARCHI' ? 'EXPENSE_CLARIFY' : 'CHALLAN_CLARIFY';
        await this.dir.setAwaiting(turn.user.phone, type, { mediaId: a }, 120);
        return turn.reply(
          b === 'PARCHI'
            ? 'Parchi ka total amount aur item bol ya likh ke bhej dein. Jaise: "3800 - 5 beldar 3000, diesel 800"'
            : 'Kya maal aaya aur kis dealer se? Jaise: "200 bori cement Rakesh Traders se"',
        );
      }
      case 'add_as':
        if (a === 'NONE' || !b || !c) return turn.reply('Theek hai, kisi ko add nahi kiya.');
        return this.admin.onRole(turn, a, b, c);
      case 'add_trade':
        return this.admin.onTradeType(turn, id.slice('add_trade:'.length));
      case 'add_site_for':
        return this.admin.onPersonSite(turn, a);
      case 'khata_link':
        return this.khata.shareLink(turn, a);
      case 'haazri_start':
        return this.labour.start(turn, a);
      case 'haazri_all':
        return this.labour.markAll(turn, a);
      case 'hafta_pay':
        return this.labour.pay(turn, a, Number(b));
      case 'indent_ok':
        return this.indent.approve(turn, a);
      case 'indent_dealer':
        return this.indent.approve(turn, a, b);
      case 'indent_edit':
        return this.indent.editQty(turn, a);
      case 'indent_hold':
        return this.indent.hold(turn, a);
      case 'tj_ok':
        return this.trade.verify(turn, a);
      case 'tj_no':
        return this.trade.reject(turn, a);
      case 'tj_pay':
        return this.trade.pay(turn, a);
      case 'tj_later':
        return this.trade.later(turn, a);
      case 'tr_ok':
        return this.siteOps.received(turn, a);
      case 'tr_short':
        return this.siteOps.short(turn, a);
      case 'rent_ret':
        return this.siteOps.rentalReturn(turn, { intent: 'RENTAL_RETURN', confidence: 1 }, a);
      case 'fraud_view':
        return this.fraudView(turn, a);
      case 'fraud_ok': {
        if (turn.user.role !== 'OWNER') return turn.reply('Ye sirf Malik ke liye hai.');
        const al = await this.guard.approve(a, turn.user);
        return turn.reply(al ? '✅ Theek hai, entry approve kar di. Flag hata diya.' : 'Alert nahi mila.');
      }
      case 'fraud_undo': {
        if (turn.user.role !== 'OWNER') return turn.reply('Ye sirf Malik ke liye hai.');
        const al = await this.guard.reject(a, turn.user);
        return turn.reply(al ? '🗑️ Entry hata di (reversed). Hisaab se nikal gayi.' : 'Alert nahi mila.');
      }
      case 'mat_ok':
      case 'mat_dispute':
        return turn.reply('Ye button dealer ke liye hai.');
      default:
        return turn.reply('Ye option ab valid nahi hai.');
    }
  }

  /**
   * Handles a reply to a question the bot asked. Returns false to fall through to normal
   * interpretation (e.g. the user ignored the question and sent something else).
   */
  private async onAwaiting(turn: Turn, awaiting: NonNullable<ConversationState['awaiting']>, extras: Extras): Promise<boolean> {
    const text = turn.msg.text?.trim() ?? '';
    const isSkip = /^(skip|chhodo|rehne do|cancel|nahi)$/i.test(text);
    switch (awaiting.type) {
      case 'ONBOARD_SITE':
        if (!text || turn.media) return false;
        await this.admin.onboardSite(turn, text);
        return true;

      case 'PICK_SITE': {
        const site = this.dir.matchSite(text, turn.sites);
        if (!site) {
          if (text && turn.sites.length) {
            // Not a site name → treat as a new message; drop the parked one.
            await this.dir.setAwaiting(turn.user.phone, null);
          }
          return false;
        }
        await this.onInteractive(turn, `pick_site:${site._id}`);
        return true;
      }

      case 'PAYEE_LABEL':
        if (!text || turn.media) return false;
        await this.upi.setPayeeLabel(turn, awaiting.data.payeeId, isSkip ? null : text);
        return true;

      case 'DEALER_PHONE':
        if (isSkip) {
          await this.dir.setAwaiting(turn.user.phone, null);
          await turn.reply('Theek hai, dealer verification baad mein. Entry PENDING rahegi.');
          return true;
        }
        if (!/\d{10}/.test(text.replace(/\D/g, ''))) return false;
        await this.material.onDealerPhone(turn, awaiting.data.receiptId, text);
        return true;

      case 'DEALER_NAME': {
        // Only a short answer naming the dealer ("Rakesh Traders", "Rakesh Traders 9936056605").
        // Questions ("rakesh se kitna maal liya?") and other entries go through as new messages.
        if (!text || turn.media || isSkip) {
          if (isSkip) await this.dir.setAwaiting(turn.user.phone, null);
          return isSkip;
        }
        if (QUESTION_RE.test(text)) return false;
        const phone = (text.match(/\+?\d[\d\s-]{9,14}/)?.[0] ?? '').replace(/\D/g, '');
        const name = text
          .replace(/\+?\d[\d\s-]{9,14}/g, ' ')
          .replace(/\b(se|from|dealer|ka|ki|ke|contact|number|no|mobile|mob|phone|whatsapp|hai|he|h)\b\.?/gi, ' ')
          .replace(/[^A-Za-z .&]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (!name || name.split(' ').length > 5 || (/\d/.test(text) && phone.length < 10)) return false;
        await this.material.onDealerName(turn, awaiting.data.receiptId, name, phone.length >= 10 ? phone : null);
        return true;
      }

      case 'EXPENSE_CLARIFY': {
        if (turn.media?.mimeType.startsWith('image/')) return false;
        const interp = await this.interpret(turn, turn.media, extras, 'total amount and items of a blurry bill (parchi)');
        if (interp.intent === 'UNDO' || interp.intent === 'REPORT') return false;
        const items = interp.expense?.items ?? (interp.upi ? [{ category: 'OTHER' as const, item: interp.upi.payeeName ?? 'Parchi', amount: interp.upi.amount }] : []);
        if (!items.length) {
          await turn.reply('Amount nahi mila. Jaise: "3800 - beldar 3000, diesel 800" — ya "skip"');
          if (isSkip) await this.dir.setAwaiting(turn.user.phone, null);
          return true;
        }
        await this.expense.expense(turn, { ...interp, intent: 'EXPENSE', expense: { items, total: items.reduce((x, y) => x + y.amount, 0) } });
        return true;
      }

      case 'UPI_CLARIFY': {
        if (turn.media?.mimeType.startsWith('image/')) return false;
        const interp = await this.interpret(turn, turn.media, extras, 'UPI payment details: amount, payee name, UTR');
        const upi = interp.upi ?? (interp.expense ? { amount: interp.expense.total, payeeName: interp.expense.paidTo ?? interp.expense.items[0]?.item } : null);
        if (!upi?.amount) {
          if (isSkip) {
            await this.dir.setAwaiting(turn.user.phone, null);
            await turn.reply('Theek hai, screenshot skip kiya.');
          } else await turn.reply('Amount nahi mila. Jaise: "4500 Ramesh Kumar UTR 434112345678" — ya "skip"');
          return true;
        }
        await this.dir.setAwaiting(turn.user.phone, null);
        await this.upi.capture({ ...turn, media: null }, { ...interp, intent: 'UPI_PAYMENT', upi, ocrConfidence: 1 }, awaiting.data.mediaId);
        return true;
      }

      case 'CHALLAN_CLARIFY': {
        if (turn.media?.mimeType.startsWith('image/')) return false;
        const interp = await this.interpret(turn, turn.media, extras, 'material delivered: items, quantity, dealer');
        if (interp.intent !== 'MATERIAL_RECEIPT' && !interp.material) return false;
        await this.dir.setAwaiting(turn.user.phone, null);
        const media = await this.media.get(awaiting.data.mediaId);
        await this.material.receive({ ...turn, media }, { ...interp, intent: 'MATERIAL_RECEIPT' });
        return true;
      }

      case 'PROGRESS':
        return false; // handled by interpretation (awaiting hint + site default)

      case 'HAAZRI':
        return false; // a photo is routed to haazri in route(); text goes through the AI

      case 'TRANSFER_NOTE':
        if (!text || turn.media) return false;
        await this.dir.setAwaiting(turn.user.phone, null);
        if (isSkip) return true;
        await this.siteOps.received(turn, awaiting.data.transferId, text);
        return true;

      case 'INDENT_QTY':
        if (!text || turn.media) return false;
        if (isSkip) {
          await this.dir.setAwaiting(turn.user.phone, null);
          return true;
        }
        return this.indent.onQty(turn, awaiting.data.indentId, text);

      case 'RECEIPT_AMOUNT': {
        if (!text || turn.media) return false;
        const amt = text.match(/^(?:rs\.?|₹)?\s*(\d[\d,]*)\s*(?:rs|rupaye|\/-|ka bill|bill)?\s*$/i);
        if (isSkip || !amt) {
          await this.dir.setAwaiting(turn.user.phone, null);
          return isSkip;
        }
        await this.khata.onReceiptAmount(turn, awaiting.data.receiptId, Number(amt[1].replace(/,/g, '')));
        return true;
      }

      default:
        return false;
    }
  }

  /** [View Both Photos]: the old and the new photo, side by side in the chat. */
  private async fraudView(turn: Turn, alertId: string) {
    if (turn.user.role !== 'OWNER') return turn.reply('Ye sirf Malik ke liye hai.');
    const al = await this.guard.alert(alertId);
    if (!al || String(al.companyId) !== String(turn.company._id)) return turn.reply('Alert nahi mila.');
    const ids: string[] = (al.refs?.mediaIds ?? []).filter(Boolean).map(String);
    const labels = ['1️⃣ Pehle wali photo', '2️⃣ Abhi wali photo'];
    for (const [i, mid] of ids.slice(0, 2).entries()) {
      const m = await this.media.get(mid);
      if (m) await turn.reply({ kind: 'image', mediaId: String(m._id), caption: `${labels[i]} · ${istDateKey(new Date(m.createdAt))}` });
    }
    const buttons = [{ id: `fraud_ok:${alertId}`, title: '✅ Approve Anyway' }];
    if (al.refs?.groupId) buttons.push({ id: `fraud_undo:${alertId}`, title: '🗑️ Entry Hatao' });
    return turn.reply({ kind: 'buttons', text: al.status && al.status !== 'OPEN' ? `Ye alert pehle hi ${al.status === 'APPROVED' ? 'approve' : 'reject'} ho chuka hai.` : 'Dono photo dekh li? Faisla karein:', buttons });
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
