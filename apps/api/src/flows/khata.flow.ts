import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthService } from '../auth/auth.service';
import { Interpretation } from '../common/types';
import { fuzzyPick, inr, normName, publicUrl } from '../common/util';
import { itemsText } from '../common/util';
import { DirectoryService, escapeRe } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { Dealer, LedgerEntry, MaterialReceipt, Payee, UpiPayment } from '../schemas';
import { Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import {
  LedgerEntryRepository,
  MaterialReceiptRepository,
  PayeeRepository,
  UpiPaymentRepository,
  CompanyRepository,
  DealerRepository,
  SiteRepository,
} from '../repositories';

export interface KhataRow {
  at: Date;
  kind: 'BILL' | 'PAYMENT';
  what: string;
  site?: string;
  bill: number | null;
  paid: number;
  balance: number;
}

export interface Khata {
  dealer: { id: string; name: string; phone?: string | null };
  company: string;
  rows: KhataRow[];
  billed: number;
  paid: number;
  due: number;
  /** Verified deliveries with no bill amount yet. */
  unpriced: number;
  /** Deliveries the dealer has not confirmed yet (not in the khata). */
  pending: number;
}

/**
 * Flow 11: dealer khata. Verified challans credit the dealer (bill value), money paid to
 * them (cash entries naming them, UPI to them) debits it. "Rakesh Traders hisaab" shows the
 * statement; [Share Balance Link] gives a page the dealer can open without logging in.
 */
@Injectable()
export class KhataFlow implements FlowHandler {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly dealerRepo: DealerRepository,
    private readonly companyRepo: CompanyRepository,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
    private readonly auth: AuthService,
    private readonly receipts: MaterialReceiptRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly payments: UpiPaymentRepository,
    private readonly payees: PayeeRepository,
  ) {}

  routes(): FlowRoutes {
    return {
      buttons: { khata_link: (t, [dealer]) => this.shareLink(t, dealer) },
      replies: {
        // The bill amount for a delivery: "76000", "₹76,000", "76000 ka bill".
        RECEIPT_AMOUNT: async (turn, a, ctx) => {
          if (!ctx.text || turn.media) return false;
          const amt = ctx.text.match(/^(?:rs\.?|₹)?\s*(\d[\d,]*)\s*(?:rs|rupaye|\/-|ka bill|bill)?\s*$/i);
          if (ctx.isSkip || !amt) {
            await this.dir.setAwaiting(turn.user.phone, null);
            return ctx.isSkip;
          }
          await this.onReceiptAmount(turn, a.data.receiptId, Number(amt[1].replace(/,/g, '')));
          return true;
        },
      },
    };
  }

  async findDealer(companyId: Types.ObjectId, name: string | null | undefined) {
    if (!name) return null;
    const dealers = await this.dir.companyDealers(companyId);
    return fuzzyPick(name, dealers, (d) => [d.name]) ?? null;
  }

  async build(dealer: Dealer): Promise<Khata> {
    const companyId = dealer.companyId;
    const company = await this.companyRepo.byId(companyId);
    const sites = await this.siteRepo.ofCompany(companyId);
    const siteName = (id: any) => sites.find((s) => String(s._id) === String(id))?.name;
    const first =
      normName(dealer.name)
        .split(' ')
        .filter((w) => w.length >= 3)[0] ?? normName(dealer.name);
    const re = new RegExp(`(^|[^a-z])${escapeRe(first)}`, 'i');

    const receipts = await this.receipts.find({ companyId, $or: [{ dealerId: dealer._id }, { dealerId: null, dealerName: re }] }).lean();
    const verified = receipts.filter((r) => r.status === 'VERIFIED');

    const labelled = await this.payees.find({ companyId, $or: [{ label: re }, { name: re }] }, { _id: 1 }).lean();
    const upi = await this.payments
      .find({ companyId, $or: [{ payeeName: re }, ...(labelled.length ? [{ payeeId: { $in: labelled.map((p) => p._id) } }] : [])] }, { _id: 1 })
      .lean();
    const money = await this.entries
      .find({
        companyId,
        kind: 'EXPENSE',
        status: 'ACTIVE',
        $or: [{ paidTo: re }, { item: re }, ...(upi.length ? [{ upiPaymentId: { $in: upi.map((u) => u._id) } }] : [])],
      })
      .lean();
    const byGroup = new Map<string, { at: Date; amount: number; mode: string; site?: string }>();
    for (const e of money) {
      const g = byGroup.get(e.groupId);
      if (g) g.amount += e.amount;
      else byGroup.set(e.groupId, { at: e.occurredAt, amount: e.amount, mode: e.mode, site: siteName(e.siteId) });
    }

    const raw: Omit<KhataRow, 'balance'>[] = [
      ...verified.map((r) => ({
        at: r.verifiedAt ?? r.createdAt,
        kind: 'BILL' as const,
        what: itemsText(r) + (r.challanNumber ? ` (Ch ${r.challanNumber})` : ''),
        site: siteName(r.siteId),
        bill: r.amount ?? null,
        paid: 0,
      })),
      ...[...byGroup.values()].map((p) => ({
        at: p.at,
        kind: 'PAYMENT' as const,
        what: p.mode === 'UPI' ? 'UPI payment' : 'Cash payment',
        site: p.site,
        bill: null,
        paid: p.amount,
      })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());

    let bal = 0;
    const rows = raw.map((r) => {
      bal += (r.bill ?? 0) - r.paid;
      return { ...r, balance: bal };
    });
    const billed = rows.reduce((a, r) => a + (r.bill ?? 0), 0);
    const paid = rows.reduce((a, r) => a + r.paid, 0);
    return {
      dealer: { id: String(dealer._id), name: dealer.name, phone: dealer.phone },
      company: company?.name ?? '',
      rows,
      billed,
      paid,
      due: billed - paid,
      unpriced: verified.filter((r) => r.amount == null).length,
      pending: receipts.filter((r) => r.status === 'PENDING_DEALER' || r.status === 'AWAITING_DEALER_PHONE').length,
    };
  }

  text(k: Khata, forDealer = false): string {
    const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
    const head = forDealer ? `📒 *${k.company}* ke saath aapka khata` : `📒 *${k.dealer.name}* — khata`;
    if (!k.rows.length) return `${head}\nAbhi koi confirmed challan ya payment nahi.${k.pending ? `\n⏳ ${k.pending} delivery confirm baaki.` : ''}`;
    const lines = k.rows
      .slice(-12)
      .map((r) =>
        r.kind === 'BILL'
          ? `${day(r.at)} · 📦 ${r.what} · Bill ${r.bill != null ? inr(r.bill) : '_amount baaki_'} → Baaki ${inr(r.balance)}`
          : `${day(r.at)} · 💸 ${r.what} ${inr(r.paid)} → Baaki ${inr(r.balance)}`,
      );
    const notes = [
      k.unpriced ? `ℹ️ ${k.unpriced} challan ka bill amount nahi likha — bhejein: "${k.dealer.name} bill 45000"` : '',
      k.pending ? `⏳ ${k.pending} delivery dealer confirm baaki (khata mein nahi)` : '',
    ].filter(Boolean);
    return (
      `${head}\n_Date · Maal/Payment · Bill · Baaki_\n${k.rows.length > 12 ? `…pehle ki ${k.rows.length - 12} entries\n` : ''}${lines.join('\n')}\n\n` +
      `Total bill: ${inr(k.billed)} · Paid: ${inr(k.paid)}\n*Balance Due: ${inr(k.due)}*` +
      (notes.length ? `\n\n${notes.join('\n')}` : '')
    );
  }

  /** Owner/supervisor: "Rakesh Traders hisaab". */
  async show(turn: Turn, interp: Interpretation, dealerOverride?: Dealer) {
    const dealer = dealerOverride ?? (await this.findDealer(turn.company._id, interp.query?.name ?? interp.material?.dealerName ?? interp.person?.name));
    if (!dealer) {
      const all = await this.dir.companyDealers(turn.company._id);
      return turn.reply(`Kaunse dealer ka khata? Dealers: ${all.map((d) => d.name).join(', ') || 'koi nahi'}\nJaise: "Rakesh Traders hisaab"`);
    }
    const k = await this.build(dealer);
    return turn.reply({
      kind: 'buttons',
      text: this.text(k),
      buttons: [{ id: `khata_link:${dealer._id}`, title: '🔗 Share Balance Link' }],
    });
  }

  /** A link the owner forwards to the dealer: opens the khata page, no login. 30 days. */
  link(dealerId: string) {
    return `${publicUrl()}/k/${this.auth.signLink({ k: 'khata', d: dealerId }, 24 * 30)}`;
  }

  async shareLink(turn: Turn, dealerId: string) {
    const dealer = await this.dealerRepo.inCompany(turn.company._id, dealerId);
    if (!dealer) return turn.reply('Dealer nahi mila.');
    const k = await this.build(dealer);
    await turn.reply(
      `🔗 *${dealer.name}* ka khata link (30 din valid):\n${this.link(String(dealer._id))}\n\nBalance Due: *${inr(k.due)}*. Ye message dealer ko forward kar dein — bina login khul jayega.`,
    );
  }

  /** Public page data for a signed khata link. */
  async forLink(token: string): Promise<Khata | null> {
    const d = this.auth.verifyLink<{ k: string; d: string }>(token);
    if (!d || d.k !== 'khata' || !Types.ObjectId.isValid(d.d)) return null;
    // The signed link names the dealer; whose company it is comes from the dealer itself.
    const dealer = await this.dealerRepo.byIdAnyCompany(d.d);
    return dealer ? this.build(dealer) : null;
  }

  /** Dealer in their own chat: "hisaab" → their khata with each company they supply. */
  async dealerSelf(phone: string, dealers: Dealer[]) {
    for (const dealer of dealers) {
      const k = await this.build(dealer);
      await this.messaging.send(phone, { kind: 'text', text: `${this.text(k, true)}\n\n🔗 ${this.link(String(dealer._id))}` });
    }
  }

  /** "Rakesh Traders bill 76000": price the latest verified challan that has no bill amount. */
  async setBill(turn: Turn, dealerName: string, amount: number) {
    const dealer = await this.findDealer(turn.company._id, dealerName);
    if (!dealer) return false;
    const r = await this.receipts
      .findOne({ companyId: turn.company._id, dealerId: dealer._id, amount: null, status: { $in: ['VERIFIED', 'PENDING_DEALER'] } })
      .sort({ createdAt: -1 });
    if (!r) {
      await turn.reply(`${dealer.name} ka koi challan bina amount ke nahi mila.`);
      return true;
    }
    r.amount = amount;
    await r.save();
    const k = await this.build(dealer);
    await turn.reply(`🧾 ${itemsText(r)} ka bill ${inr(amount)} likh diya. ${dealer.name} Balance Due: *${inr(k.due)}*`);
    return true;
  }

  /** Answer to "bill amount kitna hai?" after a dealer confirmed. */
  async onReceiptAmount(turn: Turn, receiptId: string, amount: number) {
    await this.dir.setAwaiting(turn.user.phone, null);
    const r = await this.receipts.findOneAndUpdate({ _id: receiptId, companyId: turn.company._id }, { $set: { amount } }, { new: true }).lean();
    if (!r) return;
    const dealer = r.dealerId ? await this.dealerRepo.inCompany(r.companyId, r.dealerId) : null;
    const k = dealer ? await this.build(dealer) : null;
    await turn.reply(`🧾 Bill ${inr(amount)} save · ${itemsText(r)}${k ? `\n📒 ${k.dealer.name} Balance Due: *${inr(k.due)}*` : ''}`);
  }
}
