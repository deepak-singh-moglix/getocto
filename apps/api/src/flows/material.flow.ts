import { Injectable } from '@nestjs/common';
import { AiService } from '../ai/ai.service';
import { InboundMessage } from '../channels/channel.types';
import { langOf } from '../common/i18n';
import { Interpretation } from '../common/types';
import { istDateKey, itemsText, istTime, looksLikeName, normName, normalizePhone, OPTIONAL_PROMPT_MINUTES, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { Awaiting, Dealer, Media, MaterialReceipt } from '../schemas';
import { GuardService } from './guard.service';
import { SiteResolver } from './site.resolver';
import { MATERIAL } from './text/material.text';
import { Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { MaterialReceiptRepository, CompanyRepository, DealerRepository, SiteRepository, UserRepository, IndentRepository } from '../repositories';
import { isRecordId } from '../repositories';

/** A question, not an answer: "kitna", "kya", "kab", "?"… */
const QUESTION_RE = /\?|\b(kitna|kitne|kitni|kya|kab|kaise|kaun|kahan|kyu|kyun|how|what|when|which|batao|btao|bata do)\b/i;

export { itemsText } from '../common/util';

/** Flow B: material receiving and dealer verification (Confirm / Dispute). */
@Injectable()
export class MaterialFlow implements FlowHandler {
  constructor(
    private readonly userRepo: UserRepository,
    private readonly siteRepo: SiteRepository,
    private readonly dealerRepo: DealerRepository,
    private readonly companyRepo: CompanyRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly dir: DirectoryService,
    private readonly sites: SiteResolver,
    private readonly messaging: MessagingService,
    private readonly media: MediaService,
    private readonly guard: GuardService,
    private readonly indentRepo: IndentRepository,
    private readonly ai: AiService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: {
        MATERIAL_RECEIPT: (t, i, site) => this.receive(t, i, site),
      },
      buttons: {
        // Dealers tap these from their own chat (RouterService); here an owner or supervisor did.
        mat_ok: (t) => t.reply(MATERIAL(t).dealerOnly),
        mat_dispute: (t) => t.reply(MATERIAL(t).dealerOnly),
      },
      replies: {
        DEALER_PHONE: async (turn, a, ctx) => {
          if (ctx.isSkip) {
            await this.dir.setAwaiting(turn.user.phone, null);
            await turn.reply(MATERIAL(turn).verifyLater);
            return true;
          }
          if (!/\d{10}/.test(ctx.text.replace(/\D/g, ''))) return false;
          await this.onDealerPhone(turn, a.data.receiptId, ctx.text);
          return true;
        },
        // Only a short answer naming the dealer ("Rakesh Traders", "Rakesh Traders 9936056605").
        // Questions ("rakesh se kitna maal liya?") and other entries go through as new messages.
        DEALER_NAME: async (turn, a, ctx) => {
          const text = ctx.text;
          if (!text || turn.media || ctx.isSkip) {
            if (ctx.isSkip) await this.dir.setAwaiting(turn.user.phone, null);
            return ctx.isSkip;
          }
          // A question in between is answered normally; the dealer question stays open (it expires on its own).
          if (QUESTION_RE.test(text)) return false;
          const phone = (text.match(/\+?\d[\d\s-]{9,14}/)?.[0] ?? '').replace(/\D/g, '');
          const name = text
            .replace(/\+?\d[\d\s-]{9,14}/g, ' ')
            .replace(/\b(se|from|dealer|ka|ki|ke|contact|number|no|mobile|mob|phone|whatsapp|hai|he|h)\b\.?/gi, ' ')
            .replace(/[^A-Za-z .&]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          // "Payment upi se hua tha" is a sentence, not a dealer: drop the optional question and read it normally.
          if (!name || !looksLikeName(name) || (/\d/.test(text) && phone.length < 10)) {
            await this.dir.setAwaiting(turn.user.phone, null);
            return false;
          }
          await this.onDealerName(turn, a.data.receiptId, name, phone.length >= 10 ? phone : null);
          return true;
        },
        // What a challan photo was, typed after tapping "Challan (Maal)".
        CHALLAN_CLARIFY: async (turn, a, ctx) => {
          if (turn.media?.mimeType.startsWith('image/')) return false;
          const interp = await ctx.interpret('material delivered: items, quantity, dealer');
          if (interp.intent !== 'MATERIAL_RECEIPT' && !interp.material) return false;
          await this.dir.setAwaiting(turn.user.phone, null);
          const media = await this.media.get(a.data.mediaId);
          await this.receive({ ...turn, media }, { ...interp, intent: 'MATERIAL_RECEIPT' });
          return true;
        },
      },
    };
  }

  async receive(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const t = MATERIAL(turn);
    const m = interp.material;
    if (!m?.items?.length) {
      await turn.reply(t.askWhat);
      return;
    }
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    if (turn.media) await this.media.setMeta(turn.media.id, { kind: 'CHALLAN' });

    let dealer: Dealer | null = null;
    if (m.dealerName) dealer = (await this.dir.upsertDealer(turn.company.id, m.dealerName)).dealer;
    const receipt = await this.receipts.create({
      companyId: turn.company.id,
      siteId: res.site.id,
      dealerId: dealer?.id ?? null,
      dealerName: dealer?.name ?? m.dealerName ?? 'Unknown dealer',
      items: m.items,
      challanNumber: m.challanNumber ?? null,
      vehicleNumber: m.vehicleNumber ?? null,
      amount: m.amount ?? null,
      mediaIds: turn.media ? [turn.media.id] : [],
      loggedBy: turn.user.id,
      status: dealer?.phone ? 'PENDING_DEALER' : 'AWAITING_DEALER_PHONE',
      sourceMessageId: turn.logId,
    });
    await this.dir.setLastAction(turn.user.phone, 'MATERIAL', String(receipt.id));
    const indent = await this.linkIndent(receipt);
    if (indent) await this.receipts.update(receipt.companyId, receipt.id, { indentId: indent.id });
    const indentNo = indent?.number;
    const line = t.logged(itemsText(receipt), receipt.dealerName, res.site.name, indentNo);

    if (!dealer) {
      await turn.reply(`${line}\n${t.askDealerName}`);
      await this.dir.setAwaiting(turn.user.phone, 'DEALER_NAME', { receiptId: String(receipt.id) }, OPTIONAL_PROMPT_MINUTES);
      return;
    }
    if (!dealer.phone) {
      await this.dir.setAwaiting(turn.user.phone, 'DEALER_PHONE', { receiptId: String(receipt.id) }, 120);
      await turn.reply(`${line}\n${t.askDealerPhone(dealer.name)}`);
      return;
    }
    await turn.reply(`${line}\n${t.pendingDealer(dealer.name)}`);
    await this.pingDealer(receipt, dealer, res.site.name);
    if (turn.media) await this.guard.checkDuplicateImage({ ...turn.media, kind: 'CHALLAN' }, turn.user, undefined, { receiptId: String(receipt.id) });
  }

  /** Answer to "Dealer ka naam bhi bata dein": attach the dealer (and number, if given). */
  async onDealerName(turn: Turn, receiptId: string, name: string, phone: string | null = null) {
    await this.dir.setAwaiting(turn.user.phone, null);
    const r = await this.receipts.inCompany(turn.company.id, receiptId);
    if (!r) return;
    const { dealer } = await this.dir.upsertDealer(turn.company.id, titleCase(name.replace(/\b(se|from)\b/gi, '').trim()), phone ?? undefined);
    r.dealerId = dealer.id;
    r.dealerName = dealer.name;
    const what = `📦 ${itemsText(r)} → *${dealer.name}*`;
    if (dealer.phone) {
      r.status = 'PENDING_DEALER';
      await this.receipts.update(r.companyId, r.id, { dealerId: r.dealerId, dealerName: r.dealerName, status: r.status });
      const site = await this.siteRepo.inCompany(r.companyId, r.siteId);
      await turn.reply(`${what}\n${MATERIAL(turn).sentToDealer(dealer.name)}`);
      return this.pingDealer(r, dealer, site?.name ?? '');
    }
    await this.receipts.update(r.companyId, r.id, { dealerId: r.dealerId, dealerName: r.dealerName });
    await this.dir.setAwaiting(turn.user.phone, 'DEALER_PHONE', { receiptId }, 120);
    const t = MATERIAL(turn);
    await turn.reply(`${what}\n${t.askDealerPhone(dealer.name)}${t.orSkip}`);
  }

  async onDealerPhone(turn: Turn, receiptId: string, text: string) {
    const digits = (text.match(/\+?\d[\d\s-]{9,14}/)?.[0] ?? '').replace(/\D/g, '');
    if (digits.length < 10) {
      await turn.reply(MATERIAL(turn).tenDigits);
      return;
    }
    await this.dir.setAwaiting(turn.user.phone, null);
    const r = await this.receipts.inCompany(turn.company.id, receiptId);
    if (!r) return;
    const phone = normalizePhone(digits);
    if (r.dealerId) await this.dealerRepo.setPhone(r.companyId, r.dealerId, phone);
    const dealer = r.dealerId
      ? await this.dealerRepo.inCompany(r.companyId, r.dealerId)
      : (await this.dir.upsertDealer(turn.company.id, r.dealerName, phone)).dealer;
    r.status = 'PENDING_DEALER';
    r.dealerId = dealer!.id;
    await this.receipts.update(r.companyId, r.id, { status: r.status, dealerId: r.dealerId });
    const site = await this.siteRepo.inCompany(r.companyId, r.siteId);
    await turn.reply(MATERIAL(turn).numberSaved(dealer!.name));
    await this.pingDealer(r, dealer!, site?.name ?? '');
  }

  /** Dealer gets the challan + Confirm / Dispute. Business-initiated → template outside 24h. */
  async pingDealer(r: MaterialReceipt, dealer: Dealer, siteName: string) {
    const company = await this.companyRepo.byId(r.companyId);
    const logger = await this.userRepo.inCompany(r.companyId, r.loggedBy);
    const t = MATERIAL('hinglish'); // dealers are outside the firm: always Hinglish
    const text =
      t.pingDealer(company?.name, siteName, itemsText(r)) +
      (r.challanNumber ? t.challan(r.challanNumber) : '') +
      (r.vehicleNumber ? t.vehicle(r.vehicleNumber) : '') +
      t.receivedBy(logger?.name ?? t.receivedBySite, istTime(r.createdAt ?? new Date()));
    const buttons = [
      { id: `mat_ok:${r.id}`, title: t.btnConfirm },
      { id: `mat_dispute:${r.id}`, title: t.btnDispute },
    ];
    const header = r.mediaIds[0] ? String(r.mediaIds[0]) : undefined;
    await this.messaging.sendProactive(
      dealer.phone!,
      { kind: 'buttons', text, buttons, headerMediaId: header, footer: t.footer },
      {
        kind: 'template',
        name: 'octo_delivery_confirm',
        language: 'hi',
        params: [company?.name ?? '', siteName, itemsText(r), r.challanNumber ?? '-'],
        preview: text,
        buttons,
        headerMediaId: header,
        headerType: header ? 'image' : undefined,
      },
      { receiptId: String(r.id) },
    );
    await this.receipts.update(r.companyId, r.id, { dealerNotifiedAt: new Date() });
  }

  private async receiptForDealer(phone: string, receiptId: string) {
    // A dealer can supply several companies: find the receipt first, then check it is theirs.
    const r = isRecordId(receiptId) ? await this.receipts.byIdAnyCompany(receiptId) : null;
    if (!r || !r.dealerId) return null;
    const dealer = await this.dealerRepo.withPhone(r.companyId, r.dealerId, phone);
    return dealer ? { r, dealer } : null;
  }

  /**
   * A dealer's own message: Confirm / Dispute taps, and the note after a dispute (typed or a
   * voice note). Returns false when it is none of these, for the router's general dealer reply.
   */
  async onDealerMessage(dealers: Dealer[], msg: InboundMessage, media: Media | null, awaiting: Awaiting | null | undefined, transcriptHint?: string) {
    const phone = msg.from;
    const iid = msg.interactive?.id;
    if (iid?.startsWith('mat_ok:')) return this.dealerConfirm(phone, iid.split(':')[1]).then(() => true);
    if (iid?.startsWith('mat_dispute:')) return this.dealerDispute(phone, iid.split(':')[1]).then(() => true);
    if (awaiting?.type !== 'DISPUTE_NOTE') return false;
    let note = msg.text?.trim();
    if (!note && media?.mimeType.startsWith('audio/')) {
      const i = await this.ai.interpret(
        { audio: { buffer: await this.media.read(media), mimeType: media.mimeType }, transcriptHint },
        {
          role: 'DEALER',
          sites: [],
          engineers: [],
          dealers: [],
          today: istDateKey(),
          audit: { companyId: dealers[0]?.companyId, phone, channel: msg.channel, mediaId: media.id, purpose: 'dealer_note' },
        },
      );
      note = i.transcript ?? transcriptHint ?? '(voice note)';
    }
    await this.dealerNote(phone, awaiting.data.receiptId, note || '(photo)');
    return true;
  }

  async dealerConfirm(phone: string, receiptId: string) {
    const d = MATERIAL('hinglish');
    const found = await this.receiptForDealer(phone, receiptId);
    if (!found) return this.messaging.send(phone, { kind: 'text', text: d.notYours });
    const { r, dealer } = found;
    if (r.status === 'VERIFIED') return this.messaging.send(phone, { kind: 'text', text: d.alreadyConfirmed });
    await this.receipts.update(r.companyId, r.id, { status: 'VERIFIED', verifiedAt: new Date() });
    await this.messaging.send(phone, { kind: 'text', text: d.thanks(itemsText(r)) });
    const site = await this.siteRepo.inCompany(r.companyId, r.siteId);
    const supervisor = await this.userRepo.inCompany(r.companyId, r.loggedBy);
    if (supervisor) {
      const t = MATERIAL(langOf(supervisor, await this.companyRepo.byId(r.companyId)));
      const msg = t.verified(dealer.name, itemsText(r), site?.name);
      // Khata needs the bill value: ask whoever logged it, if the challan didn't say.
      const ask = r.amount == null ? t.askAmount(dealer.name) : '';
      await this.messaging.sendProactive(
        supervisor.phone,
        { kind: 'text', text: msg + ask },
        {
          kind: 'template',
          name: 'octo_delivery_confirmed',
          language: 'hi',
          params: [dealer.name, itemsText(r), site?.name ?? 'aapki'],
          preview: msg,
        },
      );
      if (ask) await this.dir.setAwaiting(supervisor.phone, 'RECEIPT_AMOUNT', { receiptId: String(r.id) }, 24 * 60);
    }
  }

  async dealerDispute(phone: string, receiptId: string) {
    const found = await this.receiptForDealer(phone, receiptId);
    if (!found) return this.messaging.send(phone, { kind: 'text', text: MATERIAL('hinglish').notYours });
    const { r, dealer } = found;
    await this.receipts.update(r.companyId, r.id, { status: 'DISPUTED', disputedAt: new Date() });
    await this.dir.setAwaiting(phone, 'DISPUTE_NOTE', { receiptId }, 240);
    await this.messaging.send(phone, { kind: 'text', text: MATERIAL('hinglish').whatWrong });
    const site = await this.siteRepo.inCompany(r.companyId, r.siteId);
    const t = MATERIAL(await this.ownerLang(r.companyId));
    await this.guard.alertOwner(r.companyId, 'DISPUTE', t.disputeAlert(dealer.name, site?.name, itemsText(r)), { receiptId });
  }

  async dealerNote(phone: string, receiptId: string, note: string) {
    await this.dir.setAwaiting(phone, null);
    const found = await this.receiptForDealer(phone, receiptId);
    if (!found) return;
    const { r, dealer } = found;
    await this.receipts.update(r.companyId, r.id, { disputeNote: note });
    await this.messaging.send(phone, { kind: 'text', text: MATERIAL('hinglish').noteSent });
    const t = MATERIAL(await this.ownerLang(r.companyId));
    await this.guard.alertOwner(r.companyId, 'DISPUTE', t.disputeNote(dealer.name, note, itemsText(r)), { receiptId });
  }

  /** The language of the owner GuardService.alertOwner writes to. */
  private async ownerLang(companyId: string) {
    const [owner, company] = await Promise.all([this.userRepo.ownerOf(companyId), this.companyRepo.byId(companyId)]);
    return langOf(owner, company);
  }

  /**
   * Flow 4 link: a delivery at the site from the ordered dealer with a matching material
   * fulfils the open indent. Returns the indent number for the receipt message.
   */
  private async linkIndent(r: MaterialReceipt): Promise<{ id: string; number: number } | null> {
    const open = await this.indentRepo.orderedOnSite(r.companyId, r.siteId);
    const words = r.items.map((x) => normName(x.material).split(' ').pop() ?? '');
    const hit = open.find(
      (i) =>
        (!i.dealerId || !r.dealerId || String(i.dealerId) === String(r.dealerId)) &&
        i.items.some((x) => words.some((w) => w && normName(x.material).includes(w))),
    );
    if (!hit) return null;
    await this.indentRepo.markDelivered(hit.companyId, hit.id, r.id);
    return { id: hit.id, number: hit.number };
  }
}
