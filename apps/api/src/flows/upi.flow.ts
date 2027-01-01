import { Injectable } from '@nestjs/common';
import { ExpenseCategory, Interpretation } from '../common/types';
import { inr, istDateKey, istDateLabel, istTime, looksLikeName, maskUtr, normName, OPTIONAL_PROMPT_MINUTES } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { MaterialReceipt, Payee, Site, UpiPayment, User } from '../schemas';
import { itemsText } from '../common/util';
import { GuardService } from './guard.service';
import { siteList, Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { MaterialReceiptRepository, PayeeRepository, UpiPaymentRepository, SiteRepository } from '../repositories';
import { DEFAULT_LANG, Lang, langOf } from '../common/i18n';
import { UPI } from './text/upi.text';

/** The owner's own language: the tag questions go to their personal chat, even from a group. */
const own = (t: Turn) => langOf(t.user, t.company);

type Upi = NonNullable<Interpretation['upi']>;

/** Where a new payment most likely belongs: a supervisor's active site, or the only site. */
const siteHint = (turn: Turn) =>
  turn.user.role === 'SUPERVISOR' && turn.state.activeSiteId ? turn.state.activeSiteId : turn.sites.length === 1 ? turn.sites[0].id : null;

/** The payee is the sender ("Yogesh Patel" paid by Yogesh): same first name of 3+ letters. */
export function sameName(payee: string | null | undefined, sender: string | null | undefined): boolean {
  const a = normName(payee ?? '').split(' ')[0];
  const b = normName(sender ?? '').split(' ')[0];
  return a.length >= 3 && a === b;
}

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
          if (t.user.role !== 'OWNER') return t.reply(UPI(t).ownerOnly);
          await this.promptNext(t.user, {}, own(t));
        },
      },
      buttons: {
        upi_next: (t) => this.promptNext(t.user, {}, own(t)),
        upi_ask: (t, [payment]) => this.askOne(t, payment),
        upi_cat: (t, [payment, cat]) => this.onCategory(t, payment, cat as ExpenseCategory),
        upi_site: (t, [payment, cat, site]) => this.onSite(t, payment, cat as ExpenseCategory, site),
        upi_twin: (t, [group]) => this.dropTwin(t, group),
        payee_skip: (t, [payee]) => this.setPayeeLabel(t, payee, null),
        upi_mat: (t, [payment, receipt]) => this.linkToMaterial(t, payment, receipt),
        upi_mat_no: (t, [payment]) => this.notForMaterial(t, payment),
        upi_self: (t, [payment, choice]) => this.onSelf(t, payment, choice),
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
          // No amount: "skip" drops it; anything else is a new message, not the same question again.
          if (!upi?.amount) {
            await this.dir.setAwaiting(turn.user.phone, null);
            if (!ctx.isSkip) return false;
            await turn.reply(UPI(turn).screenshotSkipped);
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
    const mediaId = mediaIdOverride ? mediaIdOverride : (turn.media?.id ?? null);
    const t = UPI(turn);
    if (!upi?.amount || (turn.media && (interp.ocrConfidence ?? 1) < 0.75)) {
      if (mediaId) {
        await this.media.setMeta(mediaId, { kind: 'UPI_SCREENSHOT' });
        await this.dir.setAwaiting(turn.user.phone, 'UPI_CLARIFY', { mediaId: String(mediaId) }, 120);
      }
      await turn.reply(t.unreadable);
      return;
    }
    if (mediaId) await this.media.setMeta(mediaId, { kind: 'UPI_SCREENSHOT' });
    const companyId = turn.company.id;
    const paidAt = upi.paidAt && !isNaN(Date.parse(upi.paidAt)) ? new Date(upi.paidAt) : new Date();

    // UTR dedupe — the same payment forwarded twice (or recycled) is never counted twice.
    if (await this.rejectDuplicate(turn, upi, paidAt, mediaId)) return;

    const payee = await this.findPayee(companyId, upi.upiId, upi.payeeName);
    const base = {
      companyId,
      submittedBy: turn.user.id,
      amount: upi.amount,
      payeeName: upi.payeeName ?? payee?.name ?? null,
      upiId: upi.upiId?.toLowerCase() ?? null,
      utr: upi.utr ?? null,
      app: upi.app ?? null,
      paidAt,
      mediaId,
      payeeId: payee?.id ?? null,
    };
    const who = `${base.payeeName ?? t.unknownPayee}${payee?.label ? ` (${payee.label})` : ''}`;

    // Paid to the sender's own name: usually money they received. Ask before it waits as a new payee.
    if (!payee?.category && !payee?.ignore && sameName(base.payeeName, turn.user.name)) return this.askSelf(turn, base);
    if (payee?.ignore) {
      await this.payments.create({ ...base, status: 'IGNORED', category: 'PERSONAL' });
      await turn.reply(t.ignored(inr(upi.amount), who));
      return;
    }
    // Material logged a moment ago with no amount: this payment is most likely for it.
    const fresh = await this.freshMaterial(turn);
    if (payee?.siteId && payee.category) {
      const p = await this.payments.create({ ...base, status: 'AUTO_TAGGED', siteId: payee.siteId, category: payee.category });
      const groupId = await this.postToLedger(p, payee, turn.user.id, turn.logId);
      await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);
      const site = await this.siteRepo.inCompany(payee.companyId, payee.siteId);
      const linked = fresh && payee.category === 'MATERIAL' && String(fresh.siteId) === String(payee.siteId) ? await this.attachToReceipt(fresh, p) : null;
      await turn.reply({
        kind: 'buttons',
        text:
          t.autoTagged(inr(upi.amount), who) +
          `\n${site?.name ?? ''} · ${payee.category}${upi.utr ? ` · UTR ${maskUtr(upi.utr)}` : ''}${linked ? t.linkedToDelivery(linked) : ''}`,
        buttons: [{ id: `undo:${groupId}`, title: t.undo }],
      });
      return;
    }

    // Unknown payee: park quietly, ask the owner once at 7 PM.
    const p = await this.payments.create({ ...base, status: 'PENDING_TAG', siteId: fresh?.siteId ?? siteHint(turn) });
    await this.dir.setLastAction(turn.user.phone, 'UPI', String(p.id));
    const saved = t.saved(inr(upi.amount), who, upi.utr ? t.utr(maskUtr(upi.utr)) : '');
    if (fresh) {
      const site = turn.sites.find((s) => String(s.id) === String(fresh.siteId));
      await turn.reply({
        kind: 'buttons',
        text: saved + t.forMaterial(inr(upi.amount), itemsText(fresh), site ? ` (${site.name})` : ''),
        buttons: [
          { id: `upi_mat:${p.id}:${fresh.id}`, title: t.yesThisOne },
          { id: `upi_mat_no:${p.id}`, title: t.no },
        ],
      });
      return;
    }
    const msg = saved + t.newPayee;
    if (turn.user.role === 'OWNER') await turn.reply({ kind: 'buttons', text: msg, buttons: [{ id: `upi_ask:${p.id}`, title: t.tagNow }] });
    else await turn.reply(msg);
  }

  /** "Rs. 7,500 → Yogesh Patel: that is your own name. Received, or paid someone?" It waits as pending meanwhile. */
  private async askSelf(turn: Turn, base: Partial<UpiPayment>) {
    const t = UPI(turn);
    const p = await this.payments.create({ ...base, status: 'PENDING_TAG', siteId: siteHint(turn) });
    await this.dir.setLastAction(turn.user.phone, 'UPI', String(p.id));
    await turn.reply({
      kind: 'buttons',
      text: t.selfAsk(inr(p.amount), p.payeeName ?? ''),
      buttons: [
        { id: `upi_self:${p.id}:got`, title: t.selfGot },
        { id: `upi_self:${p.id}:paid`, title: t.selfPaid },
      ],
    });
  }

  /** The answer to askSelf. Received: not an expense; for a supervisor it is site cash they now hold. */
  async onSelf(turn: Turn, paymentId: string, choice: string) {
    const t = UPI(turn);
    const p = await this.payments.inCompany(turn.company.id, paymentId);
    if (!p || p.status !== 'PENDING_TAG' || String(p.submittedBy) !== String(turn.user.id)) return turn.reply(t.selfGone);
    if (choice !== 'got') return turn.reply(t.selfKept);
    const supervisor = turn.user.role !== 'OWNER';
    if (supervisor && !p.siteId) return turn.reply(t.selfNoSite);
    await this.payments.update(turn.company.id, p.id, { status: 'IGNORED', category: 'PERSONAL' });
    if (!supervisor) return turn.reply(t.selfIgnored(inr(p.amount)));
    const siteId = p.siteId!;
    const groupId = await this.ledger.creditImprest({
      companyId: turn.company.id,
      siteId,
      holderId: turn.user.id,
      amount: p.amount,
      createdBy: turn.user.id,
      sourceMessageId: turn.logId,
    });
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);
    const bal = await this.ledger.walletBalance(turn.company.id, turn.user.id, siteId);
    const site = turn.sites.find((s) => String(s.id) === String(siteId))?.name ?? '';
    return turn.reply({ kind: 'buttons', text: t.selfCash(inr(p.amount), site, inr(bal.balance)), buttons: [{ id: `undo:${groupId}`, title: t.undo }] });
  }

  /** A UTR already on record: saves this copy as DUPLICATE, says so, and tells the owner if someone else sent it. */
  private async rejectDuplicate(turn: Turn, upi: Upi, paidAt: Date, mediaId: string | null) {
    if (!upi.utr) return false;
    const companyId = turn.company.id;
    const dup = await this.payments.byUtr(companyId, upi.utr);
    if (!dup) return false;
    const { amount, payeeName, upiId, utr, app } = upi;
    await this.payments.create({ companyId, submittedBy: turn.user.id, amount, payeeName, upiId, utr, app, paidAt, mediaId, status: 'DUPLICATE' });
    const day = istDateLabel(istDateKey(dup.createdAt));
    await turn.reply(UPI(turn).duplicate(maskUtr(utr), day));
    if (String(dup.submittedBy) !== String(turn.user.id) || turn.user.role !== 'OWNER') {
      const ownerLang = turn.user.role === 'OWNER' ? own(turn) : langOf(await this.dir.owner(companyId), turn.company);
      await this.guard.alertOwner(companyId, 'DUPLICATE_UTR', UPI(ownerLang).duplicateAlert(turn.user.name, inr(amount), maskUtr(utr), day), {
        utr,
        mediaIds: [dup.mediaId, mediaId].filter(Boolean),
        paymentId: String(dup.id),
      });
    }
    return true;
  }

  /** The sender's latest delivery, logged in the last few minutes and still without an amount. */
  private async freshMaterial(turn: Turn) {
    const since = new Date(Date.now() - MATERIAL_LINK_MINUTES * 60_000);
    const r = await this.receipts.latestUnpricedBy(turn.company.id, turn.user.id, since);
    return r && turn.sites.some((s) => String(s.id) === String(r.siteId)) ? r : null;
  }

  /** Puts the payment's amount on the delivery and names the dealer if it had none. Returns the items text. */
  private async attachToReceipt(r: MaterialReceipt, p: UpiPayment) {
    const set: any = { amount: p.amount };
    if (!r.dealerId && p.payeeName) {
      const { dealer } = await this.dir.upsertDealer(r.companyId, p.payeeName);
      Object.assign(set, { dealerId: dealer.id, dealerName: dealer.name });
    }
    await this.receipts.fillAmount(r.companyId, r.id, set);
    return itemsText(r);
  }

  /** "Haan, isi ka": the payment is for the material just logged → Material at that site. */
  async linkToMaterial(turn: Turn, paymentId: string, receiptId: string) {
    const p = await this.payments.inCompany(turn.company.id, paymentId);
    const t = UPI(turn);
    if (!p || p.status !== 'PENDING_TAG') return turn.reply(t.alreadyTagged);
    const r = await this.receipts.inCompany(turn.company.id, receiptId);
    const site = r ? turn.sites.find((s) => String(s.id) === String(r.siteId)) : undefined;
    if (!r || !site) return turn.reply(t.deliveryGone);
    // Only the owner's choice teaches OCTO to auto-tag this payee from now on.
    const payee = turn.user.role === 'OWNER' ? await this.upsertPayee(p, { siteId: site.id, category: 'MATERIAL', ignore: false }) : null;
    const tagged = { ...p, siteId: site.id, category: 'MATERIAL' as ExpenseCategory, payeeId: payee?.id ?? p.payeeId ?? null };
    await this.payments.update(p.companyId, p.id, { status: 'TAGGED', siteId: site.id, category: 'MATERIAL', ...(payee ? { payeeId: payee.id } : {}) });
    const groupId = await this.postToLedger(tagged as UpiPayment, payee, turn.user.id, turn.logId);
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);
    const items = await this.attachToReceipt(r, p);
    await turn.reply({
      kind: 'buttons',
      text: t.linked(inr(p.amount), p.payeeName ?? t.payee, site.name, items),
      buttons: [{ id: `undo:${groupId}`, title: t.undo }],
    });
  }

  async notForMaterial(turn: Turn, paymentId: string) {
    const p = await this.payments.inCompany(turn.company.id, paymentId);
    const t = UPI(turn);
    if (!p || p.status !== 'PENDING_TAG') return turn.reply(t.okay);
    const msg = t.keptApart(inr(p.amount), p.payeeName ?? t.payeeLower);
    if (turn.user.role === 'OWNER') return turn.reply({ kind: 'buttons', text: msg, buttons: [{ id: `upi_ask:${p.id}`, title: t.tagNow }] });
    return turn.reply(msg);
  }

  private async findPayee(companyId: string, upiId?: string | null, name?: string | null) {
    if (upiId) {
      const byId = await this.payees.byUpiId(companyId, upiId);
      if (byId) return byId;
    }
    const key = normName(name ?? '');
    if (key) return this.payees.byNameKey(companyId, key, upiId);
    return null;
  }

  private async postToLedger(p: UpiPayment, payee: Payee | null, createdBy: string, sourceMessageId?: string | null) {
    const groupId = await this.ledger.recordExpenses({
      companyId: p.companyId,
      siteId: p.siteId!,
      mode: 'UPI',
      items: [{ category: p.category as ExpenseCategory, item: payee?.label || p.payeeName || 'UPI payment', amount: p.amount }],
      createdBy,
      paidTo: p.payeeName ?? null,
      sourceMessageId: sourceMessageId ?? null,
      mediaIds: p.mediaId ? [p.mediaId] : [],
      upiPaymentId: p.id,
      occurredAt: p.paidAt,
    });
    await this.payments.update(p.companyId, p.id, { ledgerGroupId: groupId });
    return groupId;
  }

  pendingCount(companyId: string) {
    return this.payments.pendingCount(companyId);
  }

  pending(companyId: string) {
    return this.payments.pending(companyId);
  }

  /** Builds the "which site/head was this for?" question for one payment. */
  private async question(p: UpiPayment, remaining: number, lang: Lang) {
    const t = UPI(lang);
    const day = istDateKey(p.paidAt) === istDateKey() ? t.today : istDateLabel(istDateKey(p.paidAt));
    const ids = `${p.upiId ? ` (${p.upiId})` : ''}${p.utr ? ` UTR ${maskUtr(p.utr)}` : ''}`;
    return {
      kind: 'list' as const,
      text: t.question(day, istTime(p.paidAt), inr(p.amount), p.payeeName ?? t.unknown, ids) + (remaining > 1 ? t.pendingCount(remaining) : ''),
      buttonLabel: t.pickHead,
      sections: [{ title: 'Head', rows: TAG_OPTIONS.map((o) => ({ id: `upi_cat:${p.id}:${o.cat}`, title: o.title })) }],
    };
  }

  /** Owner asked (or 7 PM): ask about the oldest pending payment. */
  async promptNext(owner: User, opts: { proactive?: boolean } = {}, lang: Lang = DEFAULT_LANG) {
    const list = await this.pending(owner.companyId);
    if (!list.length) {
      if (!opts.proactive) await this.messaging.send(owner.phone, { kind: 'text', text: UPI(lang).nothingPending });
      return 0;
    }
    const first = list[0];
    await this.payments.update(first.companyId, first.id, { promptedAt: new Date() });
    const q = await this.question(first, list.length, lang);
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
    const p = await this.payments.inCompany(turn.company.id, paymentId);
    if (!p || p.status !== 'PENDING_TAG') return turn.reply(UPI(turn).alreadyTagged);
    await turn.reply(await this.question(p, await this.pendingCount(turn.company.id), turn.lang));
  }

  /** Owner picked a head. */
  async onCategory(turn: Turn, paymentId: string, cat: ExpenseCategory) {
    const t = UPI(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.tagOwnerOnly);
    const p = await this.payments.inCompany(turn.company.id, paymentId);
    if (!p || p.status !== 'PENDING_TAG') {
      await turn.reply(t.alreadyTagged);
      return this.promptNext(turn.user, { proactive: false }, own(turn));
    }
    if (cat === 'PERSONAL') {
      const payee = await this.upsertPayee(p, { ignore: true, category: 'PERSONAL', siteId: null });
      await this.payments.update(p.companyId, p.id, { status: 'IGNORED', category: 'PERSONAL', payeeId: payee.id });
      await this.payments.updatePendingToSamePayee(p, { status: 'IGNORED', category: 'PERSONAL', payeeId: payee.id });
      await turn.reply(t.markedPersonal(p.payeeName ?? t.payee));
      return this.promptNext(turn.user, {}, own(turn));
    }
    const sites = turn.sites;
    if (sites.length === 1) return this.onSite(turn, paymentId, cat, String(sites[0].id));
    const hinted = p.siteId ? sites.find((s) => String(s.id) === String(p.siteId)) : undefined;
    const ordered: Site[] = hinted ? [hinted, ...sites.filter((s) => s !== hinted)] : sites;
    await turn.reply(siteList(t.whichSite(p.payeeName ?? t.payee, cat), ordered, `upi_site:${paymentId}:${cat}`, turn.lang));
  }

  /** Owner picked the site: post to ledger, remember the payee, auto-tag its other pending payments. */
  async onSite(turn: Turn, paymentId: string, cat: ExpenseCategory, siteId: string) {
    const p = await this.payments.inCompany(turn.company.id, paymentId);
    const t = UPI(turn);
    if (!p || p.status !== 'PENDING_TAG') return turn.reply(t.alreadyTagged);
    const site = turn.sites.find((s) => String(s.id) === siteId);
    if (!site) return turn.reply(t.siteNotFound);
    const payee = await this.upsertPayee(p, { siteId: site.id, category: cat, ignore: false });
    const tagged = { ...p, siteId: site.id, category: cat, payeeId: payee.id };
    await this.payments.update(p.companyId, p.id, { status: 'TAGGED', siteId: site.id, category: cat, payeeId: payee.id });
    await this.postToLedger(tagged as UpiPayment, payee, turn.user.id, turn.logId);

    // Same payee, still pending → tag them too.
    const others = await this.payments.pendingToSamePayee(p);
    for (const o of others) {
      const tg = { ...o, siteId: site.id, category: cat, payeeId: payee.id };
      await this.payments.update(o.companyId, o.id, { status: 'AUTO_TAGGED', siteId: site.id, category: cat, payeeId: payee.id });
      await this.postToLedger(tg as UpiPayment, payee, turn.user.id);
    }

    // The same spend may already be in as cash (a bill photo of the fuel paid by UPI).
    const twin = await this.ledger.cashTwin(p.companyId, site.id, p.amount, p.paidAt);
    await this.dir.setAwaiting(turn.user.phone, 'PAYEE_LABEL', { payeeId: String(payee.id) }, OPTIONAL_PROMPT_MINUTES);
    await turn.reply({
      kind: 'buttons',
      text:
        t.tagged(inr(p.amount), p.payeeName ?? t.payee, site.name, cat) +
        (others.length ? t.othersTagged(others.length) : '') +
        (twin ? t.cashTwin(inr(twin.total), twin.items.join(', ') || t.payee) : '') +
        t.askLabel(p.payeeName ?? t.thisPayee),
      buttons: [...(twin ? [{ id: `upi_twin:${twin.groupId}`, title: t.twinDrop }] : []), { id: `payee_skip:${payee.id}`, title: t.skip }],
    });
  }

  /** [Cash entry hatao]: the cash copy of a UPI spend is reversed; the UPI stays. */
  async dropTwin(turn: Turn, groupId: string) {
    const t = UPI(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.tagOwnerOnly);
    const n = await this.ledger.reverseGroup(turn.company.id, groupId, 'SAME_AS_UPI');
    return turn.reply(n ? t.twinDropped : t.twinGone);
  }

  async setPayeeLabel(turn: Turn, payeeId: string, label: string | null) {
    await this.dir.setAwaiting(turn.user.phone, null);
    if (label) {
      const clean = label.trim().slice(0, 40);
      await this.payees.setLabel(turn.company.id, payeeId, clean);
      await turn.reply(UPI(turn).labelSaved(clean));
    }
    await this.promptNext(turn.user, {}, own(turn));
  }

  private async upsertPayee(p: UpiPayment, patch: Partial<Payee>) {
    const nameKey = normName(p.payeeName ?? p.upiId ?? 'unknown') || 'unknown';
    return this.payees.upsert(p.companyId, { upiId: p.upiId, nameKey }, p.payeeName ?? p.upiId ?? 'Unknown', patch);
  }
}
