import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { ExpenseCategory, Interpretation } from '../common/types';
import { inr, istDateKey, istDateLabel, istTime, looksLikeName, maskUtr, normName, OPTIONAL_PROMPT_MINUTES } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { MaterialReceipt, Payee, Site, UpiPayment, User } from '../schemas';
import { itemsText } from '../common/util';
import { GuardService } from './guard.service';
import { oid, siteList, Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { MaterialReceiptRepository, PayeeRepository, UpiPaymentRepository, SiteRepository } from '../repositories';

/** A UPI screenshot this soon after a delivery entry is asked about ("is it for that material?"). */
const MATERIAL_LINK_MINUTES = 5;

const TAG_OPTIONS: { cat: ExpenseCategory; title: string }[] = [
  { cat: 'MATERIAL', title: '1) Material' },
  { cat: 'LABOUR', title: '2) Labour' },
  { cat: 'PETTY', title: '3) Diesel/Petty' },
  { cat: 'PERSONAL', title: '4) Personal/Ignore' },
];

/** Flow A.3: UPI / online payment screenshot capture, payee memory, and the 7 PM tag prompt. */
@Injectable()
export class UpiFlow implements FlowHandler {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly payments: UpiPaymentRepository,
    private readonly payees: PayeeRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly dir: DirectoryService,
    private readonly ledger: LedgerService,
    private readonly messaging: MessagingService,
    private readonly media: MediaService,
    private readonly guard: GuardService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: {
        UPI_PAYMENT: (t, i) => this.capture(t, i),
        PENDING_TAGS: async (t) => {
          if (t.user.role !== 'OWNER') return t.reply('Ye sirf Malik ke liye hai.');
          await this.promptNext(t.user);
        },
      },
      buttons: {
        upi_next: (t) => this.promptNext(t.user),
        upi_ask: (t, [payment]) => this.askOne(t, payment),
        upi_cat: (t, [payment, cat]) => this.onCategory(t, payment, cat as ExpenseCategory),
        upi_site: (t, [payment, cat, site]) => this.onSite(t, payment, cat as ExpenseCategory, site),
        payee_skip: (t, [payee]) => this.setPayeeLabel(t, payee, null),
        upi_mat: (t, [payment, receipt]) => this.linkToMaterial(t, payment, receipt),
        upi_mat_no: (t, [payment]) => this.notForMaterial(t, payment),
      },
      replies: {
        // Optional: only a short name is saved. A question or a new entry skips the question.
        PAYEE_LABEL: async (turn, a, ctx) => {
          if (ctx.isSkip) {
            await this.setPayeeLabel(turn, a.data.payeeId, null);
            return true;
          }
          if (!ctx.text || turn.media || !looksLikeName(ctx.text)) {
            await this.dir.setAwaiting(turn.user.phone, null);
            return false;
          }
          await this.setPayeeLabel(turn, a.data.payeeId, ctx.text);
          return true;
        },
        // Amount / payee / UTR typed after a screenshot that could not be read.
        UPI_CLARIFY: async (turn, a, ctx) => {
          if (turn.media?.mimeType.startsWith('image/')) return false;
          const interp = await ctx.interpret('UPI payment details: amount, payee name, UTR');
          const upi =
            interp.upi ?? (interp.expense ? { amount: interp.expense.total, payeeName: interp.expense.paidTo ?? interp.expense.items[0]?.item } : null);
          if (!upi?.amount) {
            if (ctx.isSkip) {
              await this.dir.setAwaiting(turn.user.phone, null);
              await turn.reply('Theek hai, screenshot skip kiya.');
            } else await turn.reply('Amount nahi mila. Jaise: "4500 Ramesh Kumar UTR 434112345678" — ya "skip"');
            return true;
          }
          await this.dir.setAwaiting(turn.user.phone, null);
          await this.capture({ ...turn, media: null }, { ...interp, intent: 'UPI_PAYMENT', upi, ocrConfidence: 1 }, a.data.mediaId);
          return true;
        },
      },
    };
  }

  async capture(turn: Turn, interp: Interpretation, mediaIdOverride?: string) {
    const upi = interp.upi;
    const mediaId = mediaIdOverride ? oid(mediaIdOverride) : (turn.media?._id ?? null);
    if (!upi?.amount || (turn.media && (interp.ocrConfidence ?? 1) < 0.75)) {
      if (mediaId) {
        await this.media.setMeta(mediaId, { kind: 'UPI_SCREENSHOT' });
        await this.dir.setAwaiting(turn.user.phone, 'UPI_CLARIFY', { mediaId: String(mediaId) }, 120);
      }
      await turn.reply('📸 Screenshot saaf nahi padh paaye. Amount, kisko diya aur UTR likh dein.\nJaise: "4500 Ramesh Kumar UTR 434112345678"');
      return;
    }
    if (mediaId) await this.media.setMeta(mediaId, { kind: 'UPI_SCREENSHOT' });
    const companyId = turn.company._id;
    const paidAt = upi.paidAt && !isNaN(Date.parse(upi.paidAt)) ? new Date(upi.paidAt) : new Date();

    // UTR dedupe — the same payment forwarded twice (or recycled) is never counted twice.
    if (upi.utr) {
      const dup = await this.payments.findOne({ companyId, utr: upi.utr, status: { $ne: 'DUPLICATE' } }).lean();
      if (dup) {
        await this.payments.create({
          companyId,
          submittedBy: turn.user._id,
          amount: upi.amount,
          payeeName: upi.payeeName,
          upiId: upi.upiId,
          utr: upi.utr,
          app: upi.app,
          paidAt,
          mediaId,
          status: 'DUPLICATE',
        });
        await turn.reply(
          `ℹ️ Ye payment (UTR ${maskUtr(upi.utr)}) ${istDateLabel(istDateKey(dup.createdAt))} ko pehle hi record ho chuka hai. Dobara nahi joda.`,
        );
        if (String(dup.submittedBy) !== String(turn.user._id) || turn.user.role !== 'OWNER') {
          await this.guard.alertOwner(
            companyId,
            'DUPLICATE_UTR',
            `🕵️ *Same UTR dobara aaya:* ${turn.user.name} ne ${inr(upi.amount)} ka screenshot bheja (UTR ${maskUtr(upi.utr)}), jo ${istDateLabel(istDateKey(dup.createdAt))} ko already save tha. Dobara count nahi kiya.`,
            { utr: upi.utr, mediaIds: [dup.mediaId, mediaId].filter(Boolean), paymentId: String(dup._id) },
          );
        }
        return;
      }
    }

    const payee = await this.findPayee(companyId, upi.upiId, upi.payeeName);
    const base = {
      companyId,
      submittedBy: turn.user._id,
      amount: upi.amount,
      payeeName: upi.payeeName ?? payee?.name ?? null,
      upiId: upi.upiId?.toLowerCase() ?? null,
      utr: upi.utr ?? null,
      app: upi.app ?? null,
      paidAt,
      mediaId,
      payeeId: payee?._id ?? null,
    };
    const who = `${base.payeeName ?? 'Unknown payee'}${payee?.label ? ` (${payee.label})` : ''}`;

    if (payee?.ignore) {
      await this.payments.create({ ...base, status: 'IGNORED', category: 'PERSONAL' });
      await turn.reply(`✅ ${inr(upi.amount)} → ${who} — personal/ignore list mein hai, site kharche mein nahi joda.`);
      return;
    }
    // Material logged a moment ago with no amount: this payment is most likely for it.
    const fresh = await this.freshMaterial(turn);
    if (payee?.siteId && payee.category) {
      const p = await this.payments.create({ ...base, status: 'AUTO_TAGGED', siteId: payee.siteId, category: payee.category });
      const groupId = await this.postToLedger(p.toObject(), payee, turn.user._id, turn.logId);
      await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);
      const site = await this.siteRepo.inCompany(payee.companyId, payee.siteId);
      const linked =
        fresh && payee.category === 'MATERIAL' && String(fresh.siteId) === String(payee.siteId) ? await this.attachToReceipt(fresh, p.toObject()) : null;
      await turn.reply({
        kind: 'buttons',
        text: `✅ *Auto-tagged* ${inr(upi.amount)} → ${who}\n${site?.name ?? ''} · ${payee.category}${upi.utr ? ` · UTR ${maskUtr(upi.utr)}` : ''}${linked ? `\n🔗 ${linked} ka payment — delivery ke saath joda.` : ''}`,
        buttons: [{ id: `undo:${groupId}`, title: 'Undo' }],
      });
      return;
    }

    // Unknown payee: park quietly, ask the owner once at 7 PM.
    const siteHint = turn.user.role === 'SUPERVISOR' && turn.state.activeSiteId ? turn.state.activeSiteId : turn.sites.length === 1 ? turn.sites[0]._id : null;
    const p = await this.payments.create({ ...base, status: 'PENDING_TAG', siteId: fresh?.siteId ?? siteHint });
    await this.dir.setLastAction(turn.user.phone, 'UPI', String(p._id));
    if (fresh) {
      const site = turn.sites.find((s) => String(s._id) === String(fresh.siteId));
      await turn.reply({
        kind: 'buttons',
        text: `📥 Saved: ${inr(upi.amount)} → ${who}${upi.utr ? ` (UTR ${maskUtr(upi.utr)})` : ''}.\nKya ye ${inr(upi.amount)} abhi wale *${itemsText(fresh)}*${site ? ` (${site.name})` : ''} ke liye hai?`,
        buttons: [
          { id: `upi_mat:${p._id}:${fresh._id}`, title: 'Haan, isi ka' },
          { id: `upi_mat_no:${p._id}`, title: 'Nahi' },
        ],
      });
      return;
    }
    const msg = `📥 Saved: ${inr(upi.amount)} → ${who}${upi.utr ? ` (UTR ${maskUtr(upi.utr)})` : ''}.\nNaya payee hai — 7 PM ko ek baar poochenge kis site/head ka tha.`;
    if (turn.user.role === 'OWNER') await turn.reply({ kind: 'buttons', text: msg, buttons: [{ id: `upi_ask:${p._id}`, title: 'Abhi tag karein' }] });
    else await turn.reply(msg);
  }

  /** The sender's latest delivery, logged in the last few minutes and still without an amount. */
  private async freshMaterial(turn: Turn) {
    const since = new Date(Date.now() - MATERIAL_LINK_MINUTES * 60_000);
    const r = await this.receipts
      .findOne({ companyId: turn.company._id, loggedBy: turn.user._id, createdAt: { $gte: since }, amount: null })
      .sort({ createdAt: -1 })
      .lean();
    return r && turn.sites.some((s) => String(s._id) === String(r.siteId)) ? r : null;
  }

  /** Puts the payment's amount on the delivery and names the dealer if it had none. Returns the items text. */
  private async attachToReceipt(r: MaterialReceipt, p: UpiPayment) {
    const set: any = { amount: p.amount };
    if (!r.dealerId && p.payeeName) {
      const { dealer } = await this.dir.upsertDealer(r.companyId, p.payeeName);
      Object.assign(set, { dealerId: dealer._id, dealerName: dealer.name });
    }
    await this.receipts.updateOne({ _id: r._id, companyId: r.companyId, amount: null }, { $set: set });
    return itemsText(r);
  }

  /** "Haan, isi ka": the payment is for the material just logged → Material at that site. */
  async linkToMaterial(turn: Turn, paymentId: string, receiptId: string) {
    const p = await this.payments.findOne({ _id: paymentId, companyId: turn.company._id }).lean();
    if (!p || p.status !== 'PENDING_TAG') return turn.reply('Ye payment already tag ho chuka hai.');
    const r = await this.receipts.findOne({ _id: receiptId, companyId: turn.company._id }).lean();
    const site = r ? turn.sites.find((s) => String(s._id) === String(r.siteId)) : undefined;
    if (!r || !site) return turn.reply('Ye delivery ab nahi mili. Payment 7 PM ko tag ke liye aayega.');
    // Only the owner's choice teaches OCTO to auto-tag this payee from now on.
    const payee = turn.user.role === 'OWNER' ? await this.upsertPayee(p, { siteId: site._id, category: 'MATERIAL', ignore: false }) : null;
    const tagged = { ...p, siteId: site._id, category: 'MATERIAL' as ExpenseCategory, payeeId: payee?._id ?? p.payeeId ?? null };
    await this.payments.updateOne(
      { _id: p._id, companyId: p.companyId },
      { $set: { status: 'TAGGED', siteId: site._id, category: 'MATERIAL', ...(payee ? { payeeId: payee._id } : {}) } },
    );
    const groupId = await this.postToLedger(tagged as UpiPayment, payee, turn.user._id, turn.logId);
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);
    const items = await this.attachToReceipt(r, p);
    await turn.reply({
      kind: 'buttons',
      text: `✅ ${inr(p.amount)} → ${p.payeeName ?? 'Payee'} · ${site.name} · Material\n🔗 ${items} ka payment — delivery aur payment jud gaye.`,
      buttons: [{ id: `undo:${groupId}`, title: 'Undo' }],
    });
  }

  async notForMaterial(turn: Turn, paymentId: string) {
    const p = await this.payments.findOne({ _id: paymentId, companyId: turn.company._id }).lean();
    if (!p || p.status !== 'PENDING_TAG') return turn.reply('Theek hai.');
    const msg = `👍 Theek hai, alag rakha. ${inr(p.amount)} → ${p.payeeName ?? 'payee'} — 7 PM ko poochenge kis site/head ka tha.`;
    if (turn.user.role === 'OWNER') return turn.reply({ kind: 'buttons', text: msg, buttons: [{ id: `upi_ask:${p._id}`, title: 'Abhi tag karein' }] });
    return turn.reply(msg);
  }

  private async findPayee(companyId: Types.ObjectId, upiId?: string | null, name?: string | null) {
    if (upiId) {
      const byId = await this.payees.findOne({ companyId, upiId: upiId.toLowerCase() }).lean();
      if (byId) return byId;
    }
    const key = normName(name ?? '');
    if (key) return this.payees.findOne({ companyId, nameKey: key, upiId: upiId ? { $in: [null, upiId.toLowerCase()] } : { $exists: true } }).lean();
    return null;
  }

  private async postToLedger(p: UpiPayment, payee: Payee | null, createdBy: Types.ObjectId, sourceMessageId?: Types.ObjectId | null) {
    const groupId = await this.ledger.recordExpenses({
      companyId: p.companyId,
      siteId: p.siteId!,
      mode: 'UPI',
      items: [{ category: p.category as ExpenseCategory, item: payee?.label || p.payeeName || 'UPI payment', amount: p.amount }],
      createdBy,
      paidTo: p.payeeName ?? null,
      sourceMessageId: sourceMessageId ?? null,
      mediaIds: p.mediaId ? [p.mediaId] : [],
      upiPaymentId: p._id,
      occurredAt: p.paidAt,
    });
    await this.payments.updateOne({ _id: p._id, companyId: p.companyId }, { $set: { ledgerGroupId: groupId } });
    return groupId;
  }

  pendingCount(companyId: Types.ObjectId) {
    return this.payments.countDocuments({ companyId, status: 'PENDING_TAG' });
  }

  pending(companyId: Types.ObjectId) {
    return this.payments.find({ companyId, status: 'PENDING_TAG' }).sort({ paidAt: 1 }).lean();
  }

  /** Builds the "which site/head was this for?" question for one payment. */
  private async question(p: UpiPayment, remaining: number) {
    const day = istDateKey(p.paidAt) === istDateKey() ? 'Aaj' : istDateLabel(istDateKey(p.paidAt));
    return {
      kind: 'list' as const,
      text:
        `${day} ${istTime(p.paidAt)} ${inr(p.amount)} *${p.payeeName ?? 'Unknown'}* ko pay hua` +
        `${p.upiId ? ` (${p.upiId})` : ''}${p.utr ? ` UTR ${maskUtr(p.utr)}` : ''}.\nYe kis site/head ke liye tha?` +
        (remaining > 1 ? `\n_(${remaining} pending)_` : ''),
      buttonLabel: 'Head chunein',
      sections: [{ title: 'Head', rows: TAG_OPTIONS.map((o) => ({ id: `upi_cat:${p._id}:${o.cat}`, title: o.title })) }],
    };
  }

  /** Owner asked (or 7 PM): ask about the oldest pending payment. */
  async promptNext(owner: User, opts: { proactive?: boolean } = {}) {
    const list = await this.pending(owner.companyId);
    if (!list.length) {
      if (!opts.proactive) await this.messaging.send(owner.phone, { kind: 'text', text: '✅ Koi UPI payment tag karna baaki nahi hai.' });
      return 0;
    }
    const first = list[0];
    await this.payments.updateOne({ _id: first._id, companyId: first.companyId }, { $set: { promptedAt: new Date() } });
    const q = await this.question(first, list.length);
    if (opts.proactive) {
      const total = list.reduce((a, b) => a + b.amount, 0);
      await this.messaging.sendProactive(owner.phone, q, {
        kind: 'template',
        name: 'octo_pending_upi',
        language: 'hi',
        params: [String(list.length), inr(total)],
        preview: `🧾 Aaj ${list.length} UPI payment (${inr(total)}) ka site/head batana baaki hai.`,
        buttons: [{ id: 'upi_next', title: 'Tag karein' }],
      });
    } else {
      await this.messaging.send(owner.phone, q);
    }
    return list.length;
  }

  async askOne(turn: Turn, paymentId: string) {
    const p = await this.payments.findOne({ _id: paymentId, companyId: turn.company._id }).lean();
    if (!p || p.status !== 'PENDING_TAG') return turn.reply('Ye payment already tag ho chuka hai.');
    await turn.reply(await this.question(p, await this.pendingCount(turn.company._id)));
  }

  /** Owner picked a head. */
  async onCategory(turn: Turn, paymentId: string, cat: ExpenseCategory) {
    if (turn.user.role !== 'OWNER') return turn.reply('UPI tag sirf Malik kar sakte hain.');
    const p = await this.payments.findOne({ _id: paymentId, companyId: turn.company._id }).lean();
    if (!p || p.status !== 'PENDING_TAG') {
      await turn.reply('Ye payment already tag ho chuka hai.');
      return this.promptNext(turn.user, { proactive: false });
    }
    if (cat === 'PERSONAL') {
      const payee = await this.upsertPayee(p, { ignore: true, category: 'PERSONAL', siteId: null });
      await this.payments.updateOne({ _id: p._id, companyId: p.companyId }, { $set: { status: 'IGNORED', category: 'PERSONAL', payeeId: payee._id } });
      await this.payments.updateMany(
        { companyId: p.companyId, status: 'PENDING_TAG', $or: this.payeeMatch(p) },
        { $set: { status: 'IGNORED', category: 'PERSONAL', payeeId: payee._id } },
      );
      await turn.reply(`🙈 ${p.payeeName ?? 'Payee'} ko personal/ignore mark kiya. Aage ke payments bhi ignore honge.`);
      return this.promptNext(turn.user);
    }
    const sites = turn.sites;
    if (sites.length === 1) return this.onSite(turn, paymentId, cat, String(sites[0]._id));
    const hinted = p.siteId ? sites.find((s) => String(s._id) === String(p.siteId)) : undefined;
    const ordered: Site[] = hinted ? [hinted, ...sites.filter((s) => s !== hinted)] : sites;
    await turn.reply(siteList(`${p.payeeName ?? 'Payee'} · ${cat} — kis site ka?`, ordered, `upi_site:${paymentId}:${cat}`));
  }

  /** Owner picked the site: post to ledger, remember the payee, auto-tag its other pending payments. */
  async onSite(turn: Turn, paymentId: string, cat: ExpenseCategory, siteId: string) {
    const p = await this.payments.findOne({ _id: paymentId, companyId: turn.company._id }).lean();
    if (!p || p.status !== 'PENDING_TAG') return turn.reply('Ye payment already tag ho chuka hai.');
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site) return turn.reply('Site nahi mili.');
    const payee = await this.upsertPayee(p, { siteId: site._id, category: cat, ignore: false });
    const tagged = { ...p, siteId: site._id, category: cat, payeeId: payee._id };
    await this.payments.updateOne({ _id: p._id, companyId: p.companyId }, { $set: { status: 'TAGGED', siteId: site._id, category: cat, payeeId: payee._id } });
    await this.postToLedger(tagged as UpiPayment, payee, turn.user._id, turn.logId);

    // Same payee, still pending → tag them too.
    const others = await this.payments.find({ companyId: p.companyId, status: 'PENDING_TAG', $or: this.payeeMatch(p) }).lean();
    for (const o of others) {
      const t = { ...o, siteId: site._id, category: cat, payeeId: payee._id };
      await this.payments.updateOne(
        { _id: o._id, companyId: o.companyId },
        { $set: { status: 'AUTO_TAGGED', siteId: site._id, category: cat, payeeId: payee._id } },
      );
      await this.postToLedger(t as UpiPayment, payee, turn.user._id);
    }

    await this.dir.setAwaiting(turn.user.phone, 'PAYEE_LABEL', { payeeId: String(payee._id) }, OPTIONAL_PROMPT_MINUTES);
    await turn.reply({
      kind: 'buttons',
      text:
        `✅ ${inr(p.amount)} → ${p.payeeName ?? 'Payee'} · ${site.name} · ${cat}` +
        (others.length ? `\n+${others.length} aur payment isi payee ke auto-tag kiye.` : '') +
        `\nAage se ${p.payeeName ?? 'is payee'} ke payments apne aap tag honge.\n\nInhe kya naam dein? (jaise "Sariya Dealer") — ya Skip.`,
      buttons: [{ id: `payee_skip:${payee._id}`, title: 'Skip' }],
    });
  }

  async setPayeeLabel(turn: Turn, payeeId: string, label: string | null) {
    await this.dir.setAwaiting(turn.user.phone, null);
    if (label) {
      const clean = label.trim().slice(0, 40);
      await this.payees.updateOne({ _id: payeeId, companyId: turn.company._id }, { $set: { label: clean } });
      await turn.reply(`🏷️ Saved: ${clean}`);
    }
    await this.promptNext(turn.user);
  }

  private payeeMatch(p: UpiPayment) {
    const or: any[] = [];
    if (p.upiId) or.push({ upiId: p.upiId });
    if (p.payeeName) or.push({ upiId: null, payeeName: p.payeeName });
    return or.length ? or : [{ _id: null }];
  }

  private async upsertPayee(p: UpiPayment, patch: Partial<Payee>) {
    const nameKey = normName(p.payeeName ?? p.upiId ?? 'unknown') || 'unknown';
    const filter = p.upiId ? { companyId: p.companyId, upiId: p.upiId } : { companyId: p.companyId, nameKey, upiId: null };
    return (await this.payees
      .findOneAndUpdate(
        filter,
        { $set: patch, $setOnInsert: { name: p.payeeName ?? p.upiId ?? 'Unknown', nameKey } },
        { upsert: true, returnDocument: 'after' },
      )
      .lean())!;
  }
}
