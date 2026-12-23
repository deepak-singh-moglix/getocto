import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { Lang } from '../common/i18n';
import { Interpretation } from '../common/types';
import { inr, itemsText } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { Dealer } from '../schemas';
import { DealerRepository, MaterialReceiptRepository } from '../repositories';
import { choose, Turn } from './turn';
import { parseAmount } from './tap';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { Khata, KhataService } from './khata.service';
import { dealerLink, KHATA } from './text/khata.text';

/**
 * Flow 11: dealer khata. Verified challans credit the dealer (bill value), money paid to
 * them (cash entries naming them, UPI to them) debits it. "Rakesh Traders hisaab" shows the
 * statement; [Share Balance Link] gives a page the dealer can open without logging in.
 */
@Injectable()
export class KhataFlow implements FlowHandler {
  constructor(
    private readonly khata: KhataService,
    private readonly dealerRepo: DealerRepository,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
    private readonly receipts: MaterialReceiptRepository,
  ) {}

  /** The company's dealer whose name is closest to `name` (cross-flow routes use it too). */
  findDealer(companyId: Types.ObjectId, name: string | null | undefined) {
    return this.khata.findDealer(companyId, name);
  }

  routes(): FlowRoutes {
    return {
      buttons: {
        khata_link: (t, [dealer]) => this.shareLink(t, dealer),
        khata: (t, [dealer]) => this.showById(t, dealer),
        khata_pay: (t, [dealer]) => this.askPayment(t, dealer),
        khata_paid: (t, [dealer, amount]) => this.pay(t, dealer, Number(amount)),
      },
      replies: {
        // After [Doosra amount]: "50000", "50k", "₹50,000".
        DEALER_PAY: async (turn, a, ctx) => {
          const amount = parseAmount(ctx.text);
          if (!amount || turn.media) {
            await this.dir.setAwaiting(turn.user.phone, null);
            return ctx.isSkip;
          }
          await this.pay(turn, a.data.dealerId, amount);
          return true;
        },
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

  /** The statement: for the owner/supervisor in `lang`; for the dealer always Hinglish. */
  text(k: Khata, forDealer = false, lang: Lang = 'hinglish'): string {
    const t = KHATA(forDealer ? 'hinglish' : lang);
    const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
    const head = forDealer ? t.headDealer(k.company) : t.head(k.dealer.name);
    if (!k.rows.length) return `${head}\n${t.empty}${k.pending ? t.emptyPending(k.pending) : ''}`;
    const lines = k.rows
      .slice(-12)
      .map((r) =>
        r.kind === 'BILL'
          ? t.billRow(day(r.at), r.what, r.bill != null ? inr(r.bill) : t.amountMissing, inr(r.balance))
          : t.payRow(day(r.at), r.what, inr(r.paid), inr(r.balance)),
      );
    const notes = [k.unpriced ? t.unpriced(k.unpriced, k.dealer.name) : '', k.pending ? t.pending(k.pending) : ''].filter(Boolean);
    return (
      `${head}\n${t.columns}\n${k.rows.length > 12 ? t.earlier(k.rows.length - 12) : ''}${lines.join('\n')}\n\n` +
      t.totals(inr(k.billed), inr(k.paid), inr(k.due)) +
      (notes.length ? `\n\n${notes.join('\n')}` : '')
    );
  }

  /** Owner/supervisor: "Rakesh Traders hisaab". */
  async show(turn: Turn, interp: Interpretation, dealerOverride?: Dealer) {
    const dealer = dealerOverride ?? (await this.findDealer(turn.company._id, interp.query?.name ?? interp.material?.dealerName ?? interp.person?.name));
    const t = KHATA(turn);
    if (!dealer) {
      const all = await this.dir.companyDealers(turn.company._id);
      if (!all.length) return turn.reply(t.noDealers);
      const rows = all.map((d) => ({ id: `khata:${d._id}`, title: d.name }));
      return turn.reply(choose(t.whichDealer, rows, t.pickDealer, 'Dealers'));
    }
    const k = await this.khata.build(dealer);
    const buttons = [{ id: `khata_link:${dealer._id}`, title: t.linkButton }];
    if (k.due > 0) buttons.unshift({ id: `khata_pay:${dealer._id}`, title: t.payButton });
    return turn.reply({ kind: 'buttons', text: this.text(k, false, turn.lang), buttons });
  }

  async showById(turn: Turn, dealerId: string) {
    const dealer = await this.dealerRepo.inCompany(turn.company._id, dealerId);
    if (!dealer) return turn.reply(KHATA(turn).noDealer);
    return this.show(turn, { intent: 'DEALER_KHATA', confidence: 1 }, dealer);
  }

  /** [Payment likho]: the whole due in one tap, or any other amount typed / spoken. */
  async askPayment(turn: Turn, dealerId: string) {
    const dealer = await this.dealerRepo.inCompany(turn.company._id, dealerId);
    const t = KHATA(turn);
    if (!dealer) return turn.reply(t.noDealer);
    const k = await this.khata.build(dealer);
    if (k.due <= 0) return turn.reply(t.nothingDue(dealer.name));
    await this.dir.setAwaiting(turn.user.phone, 'DEALER_PAY', { dealerId }, 30);
    const buttons = [{ id: `khata_paid:${dealer._id}:${Math.round(k.due)}`, title: t.payFull(inr(Math.round(k.due))) }];
    return turn.reply({ kind: 'buttons', text: t.howMuch(dealer.name, inr(k.due)), buttons });
  }

  /** Books the payment as an expense naming the dealer (how the khata counts payments). */
  async pay(turn: Turn, dealerId: string, amount: number) {
    await this.dir.setAwaiting(turn.user.phone, null);
    const dealer = await this.dealerRepo.inCompany(turn.company._id, dealerId);
    if (!dealer || !(amount > 0)) return turn.reply(KHATA(turn).noDealer);
    const items = [{ category: 'MATERIAL' as const, item: `Payment · ${dealer.name}`, amount }];
    return turn.run({ intent: 'EXPENSE', confidence: 1, engine: 'tap', expense: { items, total: amount, paidTo: dealer.name } });
  }

  async shareLink(turn: Turn, dealerId: string) {
    const dealer = await this.dealerRepo.inCompany(turn.company._id, dealerId);
    if (!dealer) return turn.reply(KHATA(turn).noDealer);
    const k = await this.khata.build(dealer);
    await turn.reply(dealerLink(dealer.name, this.khata.link(String(dealer._id)), inr(k.due)));
  }

  /** Dealer in their own chat: "hisaab" → their khata with each company they supply. */
  async dealerSelf(phone: string, dealers: Dealer[]) {
    for (const dealer of dealers) {
      const k = await this.khata.build(dealer);
      await this.messaging.send(phone, { kind: 'text', text: `${this.text(k, true)}\n\n🔗 ${this.khata.link(String(dealer._id))}` });
    }
  }

  /** "Rakesh Traders bill 76000": price the latest verified challan that has no bill amount. */
  async setBill(turn: Turn, dealerName: string, amount: number) {
    const dealer = await this.findDealer(turn.company._id, dealerName);
    if (!dealer) return false;
    const r = await this.receipts.latestUnpricedOfDealer(turn.company._id, dealer._id);
    if (!r) {
      await turn.reply(KHATA(turn).noUnpriced(dealer.name));
      return true;
    }
    r.amount = amount;
    await r.save();
    const k = await this.khata.build(dealer);
    await turn.reply(KHATA(turn).billSet(itemsText(r), inr(amount), dealer.name, inr(k.due)));
    return true;
  }

  /** Answer to "bill amount kitna hai?" after a dealer confirmed. */
  async onReceiptAmount(turn: Turn, receiptId: string, amount: number) {
    await this.dir.setAwaiting(turn.user.phone, null);
    const r = await this.receipts.setAmount(turn.company._id, receiptId, amount);
    if (!r) return;
    const dealer = r.dealerId ? await this.dealerRepo.inCompany(r.companyId, r.dealerId) : null;
    const k = dealer ? await this.khata.build(dealer) : null;
    const t = KHATA(turn);
    await turn.reply(t.billSaved(inr(amount), itemsText(r)) + (k ? t.dueLine(k.dealer.name, inr(k.due)) : ''));
  }
}
