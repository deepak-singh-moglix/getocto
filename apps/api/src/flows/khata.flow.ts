import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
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
      if (!all.length) return turn.reply('Abhi koi dealer nahi. Dealer ka contact share karein (📎 → Contact), phir 🚚 Dealer chunein.');
      return turn.reply(
        choose(
          '📒 Kaunse dealer ka khata?',
          all.map((d) => ({ id: `khata:${d._id}`, title: d.name })),
          'Dealer chunein',
          'Dealers',
        ),
      );
    }
    const k = await this.khata.build(dealer);
    const buttons = [{ id: `khata_link:${dealer._id}`, title: '🔗 Balance link bhejo' }];
    if (k.due > 0) buttons.unshift({ id: `khata_pay:${dealer._id}`, title: '💸 Payment likho' });
    return turn.reply({ kind: 'buttons', text: this.text(k), buttons });
  }

  async showById(turn: Turn, dealerId: string) {
    const dealer = await this.dealerRepo.inCompany(turn.company._id, dealerId);
    if (!dealer) return turn.reply('Dealer nahi mila.');
    return this.show(turn, { intent: 'DEALER_KHATA', confidence: 1 }, dealer);
  }

  /** [Payment likho]: the whole due in one tap, or any other amount typed / spoken. */
  async askPayment(turn: Turn, dealerId: string) {
    const dealer = await this.dealerRepo.inCompany(turn.company._id, dealerId);
    if (!dealer) return turn.reply('Dealer nahi mila.');
    const k = await this.khata.build(dealer);
    if (k.due <= 0) return turn.reply(`✅ ${dealer.name} ka kuch baaki nahi.`);
    await this.dir.setAwaiting(turn.user.phone, 'DEALER_PAY', { dealerId }, 30);
    const buttons = [{ id: `khata_paid:${dealer._id}:${Math.round(k.due)}`, title: `Poora ${inr(Math.round(k.due))}` }];
    return turn.reply({
      kind: 'buttons',
      text: `💸 *${dealer.name}* ko kitna diya? Baaki ${inr(k.due)}.\nPoora diya to dabayein, warna amount bolein ya likhein (jaise "50000").`,
      buttons,
    });
  }

  /** Books the payment as an expense naming the dealer (how the khata counts payments). */
  async pay(turn: Turn, dealerId: string, amount: number) {
    await this.dir.setAwaiting(turn.user.phone, null);
    const dealer = await this.dealerRepo.inCompany(turn.company._id, dealerId);
    if (!dealer || !(amount > 0)) return turn.reply('Dealer nahi mila.');
    const items = [{ category: 'MATERIAL' as const, item: `Payment · ${dealer.name}`, amount }];
    return turn.run({ intent: 'EXPENSE', confidence: 1, engine: 'tap', expense: { items, total: amount, paidTo: dealer.name } });
  }

  async shareLink(turn: Turn, dealerId: string) {
    const dealer = await this.dealerRepo.inCompany(turn.company._id, dealerId);
    if (!dealer) return turn.reply('Dealer nahi mila.');
    const k = await this.khata.build(dealer);
    await turn.reply(
      `🔗 *${dealer.name}* ka khata link (30 din valid):\n${this.khata.link(String(dealer._id))}\n\nBalance Due: *${inr(k.due)}*. Ye message dealer ko forward kar dein — bina login khul jayega.`,
    );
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
      await turn.reply(`${dealer.name} ka koi challan bina amount ke nahi mila.`);
      return true;
    }
    r.amount = amount;
    await r.save();
    const k = await this.khata.build(dealer);
    await turn.reply(`🧾 ${itemsText(r)} ka bill ${inr(amount)} likh diya. ${dealer.name} Balance Due: *${inr(k.due)}*`);
    return true;
  }

  /** Answer to "bill amount kitna hai?" after a dealer confirmed. */
  async onReceiptAmount(turn: Turn, receiptId: string, amount: number) {
    await this.dir.setAwaiting(turn.user.phone, null);
    const r = await this.receipts.setAmount(turn.company._id, receiptId, amount);
    if (!r) return;
    const dealer = r.dealerId ? await this.dealerRepo.inCompany(r.companyId, r.dealerId) : null;
    const k = dealer ? await this.khata.build(dealer) : null;
    await turn.reply(`🧾 Bill ${inr(amount)} save · ${itemsText(r)}${k ? `\n📒 ${k.dealer.name} Balance Due: *${inr(k.due)}*` : ''}`);
  }
}
