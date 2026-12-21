import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { AiService } from '../ai/ai.service';
import { InboundMessage } from '../channels/channel.types';
import { Interpretation } from '../common/types';
import { istDateKey, itemsText, istTime, looksLikeName, normName, normalizePhone, OPTIONAL_PROMPT_MINUTES, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { Awaiting, Dealer, Media, MaterialReceipt } from '../schemas';
import { GuardService } from './guard.service';
import { SiteResolver } from './site.resolver';
import { Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { MaterialReceiptRepository, CompanyRepository, DealerRepository, SiteRepository, UserRepository, IndentRepository } from '../repositories';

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
        mat_ok: (t) => t.reply('Ye button dealer ke liye hai.'),
        mat_dispute: (t) => t.reply('Ye button dealer ke liye hai.'),
      },
      replies: {
        DEALER_PHONE: async (turn, a, ctx) => {
          if (ctx.isSkip) {
            await this.dir.setAwaiting(turn.user.phone, null);
            await turn.reply('Theek hai, dealer verification baad mein. Entry PENDING rahegi.');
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
    const m = interp.material;
    if (!m?.items?.length) {
      await turn.reply('Kya material aaya? Jaise: "200 bori UltraTech cement aaya Rakesh Traders se" + challan photo');
      return;
    }
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    if (turn.media) await this.media.setMeta(turn.media._id, { kind: 'CHALLAN' });

    let dealer: Dealer | null = null;
    if (m.dealerName) dealer = (await this.dir.upsertDealer(turn.company._id, m.dealerName)).dealer;
    const receipt = await this.receipts.create({
      companyId: turn.company._id,
      siteId: res.site._id,
      dealerId: dealer?._id ?? null,
      dealerName: dealer?.name ?? m.dealerName ?? 'Unknown dealer',
      items: m.items,
      challanNumber: m.challanNumber ?? null,
      vehicleNumber: m.vehicleNumber ?? null,
      amount: m.amount ?? null,
      mediaIds: turn.media ? [turn.media._id] : [],
      loggedBy: turn.user._id,
      status: dealer?.phone ? 'PENDING_DEALER' : 'AWAITING_DEALER_PHONE',
      sourceMessageId: turn.logId,
    });
    await this.dir.setLastAction(turn.user.phone, 'MATERIAL', String(receipt._id));
    const indent = await this.linkIndent(receipt.toObject());
    if (indent) await this.receipts.update(receipt.companyId, receipt._id, { indentId: indent._id });
    const indentNo = indent?.number;
    const line = `📦 *Logged:* ${itemsText(receipt)} from ${receipt.dealerName} · ${res.site.name}${indentNo ? `\n🔗 Indent #${indentNo} ka maal — indent DELIVERED` : ''}`;

    if (!dealer) {
      await turn.reply(`${line}\nDealer ka naam bhi bata dein (jaise "Rakesh Traders se").`);
      await this.dir.setAwaiting(turn.user.phone, 'DEALER_NAME', { receiptId: String(receipt._id) }, OPTIONAL_PROMPT_MINUTES);
      return;
    }
    if (!dealer.phone) {
      await this.dir.setAwaiting(turn.user.phone, 'DEALER_PHONE', { receiptId: String(receipt._id) }, 120);
      await turn.reply(`${line}\n${dealer.name} ka WhatsApp number bhejein — unse delivery confirm karwayenge.`);
      return;
    }
    await turn.reply(`${line}\nStatus: ⏳ PENDING_DEALER — ${dealer.name} ko confirm ke liye bheja.`);
    await this.pingDealer(receipt.toObject(), dealer, res.site.name);
    if (turn.media) await this.guard.checkDuplicateImage({ ...turn.media, kind: 'CHALLAN' }, turn.user, undefined, { receiptId: String(receipt._id) });
  }

  /** Answer to "Dealer ka naam bhi bata dein": attach the dealer (and number, if given). */
  async onDealerName(turn: Turn, receiptId: string, name: string, phone: string | null = null) {
    await this.dir.setAwaiting(turn.user.phone, null);
    const r = await this.receipts.docInCompany(turn.company._id, receiptId);
    if (!r) return;
    const { dealer } = await this.dir.upsertDealer(turn.company._id, titleCase(name.replace(/\b(se|from)\b/gi, '').trim()), phone ?? undefined);
    r.dealerId = dealer._id;
    r.dealerName = dealer.name;
    const what = `📦 ${itemsText(r)} → *${dealer.name}*`;
    if (dealer.phone) {
      r.status = 'PENDING_DEALER';
      await r.save();
      const site = await this.siteRepo.inCompany(r.companyId, r.siteId);
      await turn.reply(`${what}\n✅ ${dealer.name} ko delivery confirm ke liye bheja.`);
      return this.pingDealer(r.toObject(), dealer, site?.name ?? '');
    }
    await r.save();
    await this.dir.setAwaiting(turn.user.phone, 'DEALER_PHONE', { receiptId }, 120);
    await turn.reply(`${what}\n${dealer.name} ka WhatsApp number bhejein — unse delivery confirm karwayenge. (ya "skip")`);
  }

  async onDealerPhone(turn: Turn, receiptId: string, text: string) {
    const digits = (text.match(/\+?\d[\d\s-]{9,14}/)?.[0] ?? '').replace(/\D/g, '');
    if (digits.length < 10) {
      await turn.reply('10 digit mobile number bhejein, ya "skip".');
      return;
    }
    await this.dir.setAwaiting(turn.user.phone, null);
    const r = await this.receipts.docInCompany(turn.company._id, receiptId);
    if (!r) return;
    const phone = normalizePhone(digits);
    if (r.dealerId) await this.dealerRepo.setPhone(r.companyId, r.dealerId, phone);
    const dealer = r.dealerId
      ? await this.dealerRepo.inCompany(r.companyId, r.dealerId)
      : (await this.dir.upsertDealer(turn.company._id, r.dealerName, phone)).dealer;
    r.status = 'PENDING_DEALER';
    r.dealerId = dealer!._id;
    await r.save();
    const site = await this.siteRepo.inCompany(r.companyId, r.siteId);
    await turn.reply(`✅ Number save. ${dealer!.name} ko delivery confirm ke liye bheja.`);
    await this.pingDealer(r.toObject(), dealer!, site?.name ?? '');
  }

  /** Dealer gets the challan + Confirm / Dispute. Business-initiated → template outside 24h. */
  async pingDealer(r: MaterialReceipt, dealer: Dealer, siteName: string) {
    const company = await this.companyRepo.byId(r.companyId);
    const logger = await this.userRepo.inCompany(r.companyId, r.loggedBy);
    const text =
      `🚚 *Delivery confirm karein*\n${company?.name}: ${siteName} site par aapka maal receive hua:\n` +
      `*${itemsText(r)}*` +
      (r.challanNumber ? `\nChallan: ${r.challanNumber}` : '') +
      (r.vehicleNumber ? `\nGaadi: ${r.vehicleNumber}` : '') +
      `\nReceived by ${logger?.name ?? 'site'} at ${istTime(r.createdAt ?? new Date())}`;
    const buttons = [
      { id: `mat_ok:${r._id}`, title: 'Confirm Delivery' },
      { id: `mat_dispute:${r._id}`, title: 'Dispute / Wrong Qty' },
    ];
    const header = r.mediaIds[0] ? String(r.mediaIds[0]) : undefined;
    await this.messaging.sendProactive(
      dealer.phone!,
      { kind: 'buttons', text, buttons, headerMediaId: header, footer: 'OCTO · zero signup verification' },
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
      { receiptId: String(r._id) },
    );
    await this.receipts.update(r.companyId, r._id, { dealerNotifiedAt: new Date() });
  }

  private async receiptForDealer(phone: string, receiptId: string) {
    // A dealer can supply several companies: find the receipt first, then check it is theirs.
    const r = Types.ObjectId.isValid(receiptId) ? await this.receipts.byIdAnyCompany(receiptId) : null;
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
          audit: { companyId: dealers[0]?.companyId, phone, channel: msg.channel, mediaId: media._id, purpose: 'dealer_note' },
        },
      );
      note = i.transcript ?? transcriptHint ?? '(voice note)';
    }
    await this.dealerNote(phone, awaiting.data.receiptId, note || '(photo)');
    return true;
  }

  async dealerConfirm(phone: string, receiptId: string) {
    const found = await this.receiptForDealer(phone, receiptId);
    if (!found) return this.messaging.send(phone, { kind: 'text', text: 'Ye delivery aapke naam par nahi mili.' });
    const { r, dealer } = found;
    if (r.status === 'VERIFIED') return this.messaging.send(phone, { kind: 'text', text: '✅ Ye delivery pehle hi confirm ho chuki hai.' });
    await this.receipts.update(r.companyId, r._id, { status: 'VERIFIED', verifiedAt: new Date() });
    await this.messaging.send(phone, { kind: 'text', text: `🙏 Dhanyavaad! Delivery confirm ho gayi (${itemsText(r)}).` });
    const site = await this.siteRepo.inCompany(r.companyId, r.siteId);
    const msg = `✅ *VERIFIED* — ${dealer.name} ne confirm kiya: ${itemsText(r)} · ${site?.name}`;
    const supervisor = await this.userRepo.inCompany(r.companyId, r.loggedBy);
    if (supervisor) {
      // Khata needs the bill value: ask whoever logged it, if the challan didn't say.
      const ask = r.amount == null ? `\n💰 Is challan ka bill amount kitna hai? (${dealer.name} ke khate ke liye — ya "skip")` : '';
      await this.messaging.sendProactive(
        supervisor.phone,
        { kind: 'text', text: msg + ask },
        {
          kind: 'template',
          name: 'octo_delivery_status',
          language: 'hi',
          params: [dealer.name, itemsText(r), 'VERIFIED'],
          preview: msg,
        },
      );
      if (ask) await this.dir.setAwaiting(supervisor.phone, 'RECEIPT_AMOUNT', { receiptId: String(r._id) }, 24 * 60);
    }
  }

  async dealerDispute(phone: string, receiptId: string) {
    const found = await this.receiptForDealer(phone, receiptId);
    if (!found) return this.messaging.send(phone, { kind: 'text', text: 'Ye delivery aapke naam par nahi mili.' });
    const { r, dealer } = found;
    await this.receipts.update(r.companyId, r._id, { status: 'DISPUTED', disputedAt: new Date() });
    await this.dir.setAwaiting(phone, 'DISPUTE_NOTE', { receiptId }, 240);
    await this.messaging.send(phone, { kind: 'text', text: 'Kya galat hai? Sahi quantity ya note likh ke / bol ke bhejein.' });
    const site = await this.siteRepo.inCompany(r.companyId, r.siteId);
    await this.guard.alertOwner(
      r.companyId,
      'DISPUTE',
      `⚠️ *Delivery dispute* — ${dealer.name} ne ${site?.name} ki entry "${itemsText(r)}" ko galat bataya. Unka note aate hi bhejenge.`,
      { receiptId },
    );
  }

  async dealerNote(phone: string, receiptId: string, note: string) {
    await this.dir.setAwaiting(phone, null);
    const found = await this.receiptForDealer(phone, receiptId);
    if (!found) return;
    const { r, dealer } = found;
    await this.receipts.update(r.companyId, r._id, { disputeNote: note });
    await this.messaging.send(phone, { kind: 'text', text: '📝 Note Malik tak pahuncha diya. Dhanyavaad.' });
    await this.guard.alertOwner(r.companyId, 'DISPUTE', `📝 *${dealer.name} ka dispute note:* "${note}"\nEntry: ${itemsText(r)}`, { receiptId });
  }

  /**
   * Flow 4 link: a delivery at the site from the ordered dealer with a matching material
   * fulfils the open indent. Returns the indent number for the receipt message.
   */
  private async linkIndent(r: MaterialReceipt): Promise<{ _id: Types.ObjectId; number: number } | null> {
    const open = await this.indentRepo.orderedOnSite(r.companyId, r.siteId);
    const words = r.items.map((x) => normName(x.material).split(' ').pop() ?? '');
    const hit = open.find(
      (i) =>
        (!i.dealerId || !r.dealerId || String(i.dealerId) === String(r.dealerId)) &&
        i.items.some((x) => words.some((w) => w && normName(x.material).includes(w))),
    );
    if (!hit) return null;
    await this.indentRepo.markDelivered(hit.companyId, hit._id, r._id);
    return { _id: hit._id, number: hit.number };
  }
}
