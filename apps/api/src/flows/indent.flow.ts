import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { Button } from '../channels/channel.types';
import { Interpretation } from '../common/types';
import { normName } from '../common/util';
import { itemsText } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { Dealer, Indent, MaterialReceipt } from '../schemas';
import { SiteResolver } from './site.resolver';
import { oid, Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { IndentRepository, DealerRepository, SiteRepository, UserRepository } from '../repositories';

/**
 * Flow 12: material indent. Supervisor asks ("50 bori cement chahiye Rakesh se") → owner
 * gets [Approve & Send] [Edit Qty] [Hold] → the order goes to the dealer → the delivery
 * logged later (Flow 4) is linked back to the indent.
 */
@Injectable()
export class IndentFlow implements FlowHandler {
  constructor(
    private readonly userRepo: UserRepository,
    private readonly siteRepo: SiteRepository,
    private readonly dealerRepo: DealerRepository,
    readonly indents: IndentRepository,
    private readonly dir: DirectoryService,
    private readonly sites: SiteResolver,
    private readonly messaging: MessagingService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: { INDENT: (t, i, site) => this.create(t, i, site) },
      buttons: {
        indent_ok: (t, [indent]) => this.approve(t, indent),
        indent_dealer: (t, [indent, dealer]) => this.approve(t, indent, dealer),
        indent_edit: (t, [indent]) => this.editQty(t, indent),
        indent_hold: (t, [indent]) => this.hold(t, indent),
      },
      replies: {
        INDENT_QTY: async (turn, a, ctx) => {
          if (!ctx.text || turn.media) return false;
          if (ctx.isSkip) {
            await this.dir.setAwaiting(turn.user.phone, null);
            return true;
          }
          return this.onQty(turn, a.data.indentId, ctx.text);
        },
      },
    };
  }

  async create(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const m = interp.material;
    if (!m?.items?.length) return turn.reply('Kya maal chahiye? Jaise: "50 bori cement chahiye Rakesh Traders se"');
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    // The model sometimes drops the dealer; a known dealer named in full in the message still counts.
    const said = normName(turn.msg.text ?? interp.transcript ?? '');
    const dealerName =
      m.dealerName ??
      (said ? (await this.dir.companyDealers(turn.company._id)).find((d) => ` ${said} `.includes(` ${normName(d.name)} `))?.name : null) ??
      null;
    const dealer = dealerName ? (await this.dir.upsertDealer(turn.company._id, dealerName)).dealer : null;
    const number = (await this.indents.countDocuments({ companyId: turn.company._id })) + 1;
    const indent = await this.indents.create({
      companyId: turn.company._id,
      siteId: res.site._id,
      number,
      items: m.items,
      dealerId: dealer?._id ?? null,
      dealerName: dealer?.name ?? null,
      requestedBy: turn.user._id,
      status: 'PENDING_APPROVAL',
    });
    if (turn.user.role !== 'OWNER') {
      await turn.reply(
        `📝 *Indent #${number}* · ${itemsText(indent)}${dealer ? ` · ${dealer.name}` : ''} · ${res.site.name}\nMalik ko approval ke liye bheja ✅`,
      );
    }
    await this.askOwner(indent.toObject(), turn.user.name, res.site.name);
  }

  private buttons(id: string): Button[] {
    return [
      { id: `indent_ok:${id}`, title: '✅ Approve & Send' },
      { id: `indent_edit:${id}`, title: '✏️ Edit Qty' },
      { id: `indent_hold:${id}`, title: '⏸️ Hold' },
    ];
  }

  private async askOwner(i: Indent, byName: string, siteName: string) {
    const owner = await this.dir.owner(i.companyId);
    if (!owner) return;
    const text = `🛒 *Indent #${i.number}* · ${siteName}\n${byName} ko chahiye: *${itemsText(i)}*${i.dealerName ? `\nDealer: ${i.dealerName}` : ''}`;
    await this.messaging.sendProactive(
      owner.phone,
      { kind: 'buttons', text, buttons: this.buttons(String(i._id)) },
      {
        kind: 'template',
        name: 'octo_indent_approval',
        language: 'hi',
        params: [String(i.number), siteName, byName, itemsText(i)],
        preview: text,
        buttons: this.buttons(String(i._id)),
      },
      { indentId: String(i._id) },
    );
  }

  private async load(turn: Turn, id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.indents.findOne({ _id: oid(id), companyId: turn.company._id }).lean();
  }

  async approve(turn: Turn, id: string, dealerId?: string) {
    if (turn.user.role !== 'OWNER') return turn.reply('Indent sirf Malik approve kar sakte hain.');
    const i = await this.load(turn, id);
    if (!i) return turn.reply('Indent nahi mila.');
    if (i.status === 'ORDERED' || i.status === 'DELIVERED')
      return turn.reply(`Indent #${i.number} pehle hi ${i.status === 'ORDERED' ? 'order' : 'deliver'} ho chuka hai.`);
    let dealer: Dealer | null = dealerId
      ? await this.dealerRepo.inCompany(turn.company._id, oid(dealerId))
      : i.dealerId
        ? await this.dealerRepo.inCompany(i.companyId, i.dealerId)
        : null;
    if (!dealer?.phone) {
      // Pick a dealer who can receive the order.
      const dealers = (await this.dir.companyDealers(turn.company._id)).filter((d) => d.phone);
      if (!dealers.length)
        return turn.reply(`${dealer ? `${dealer.name} ka number nahi hai.` : 'Koi dealer nahi hai.'} Pehle add karein: "add dealer Rakesh Traders 98xxxxxxxx"`);
      return turn.reply({
        kind: 'list',
        text: `Indent #${i.number} kis dealer ko bhejein?${dealer ? `\n(${dealer.name} ka WhatsApp number nahi hai)` : ''}`,
        buttonLabel: 'Dealer chunein',
        sections: [{ title: 'Dealers', rows: dealers.slice(0, 10).map((d) => ({ id: `indent_dealer:${i._id}:${d._id}`, title: d.name.slice(0, 24) })) }],
      });
    }
    await this.indents.updateOne(
      { _id: i._id, companyId: i.companyId },
      { $set: { status: 'ORDERED', approvedAt: new Date(), orderedAt: new Date(), dealerId: dealer._id, dealerName: dealer.name } },
    );
    const site = await this.siteRepo.inCompany(i.companyId, i.siteId);
    const order = `🛒 *Order — ${turn.company.name}*\nSite: ${site?.name}\nMaal: *${itemsText(i)}*\nIndent #${i.number}. Kripya jaldi bhejein; challan site par OCTO mein log hoga.`;
    await this.messaging.sendProactive(
      dealer.phone,
      { kind: 'text', text: order },
      {
        kind: 'template',
        name: 'octo_material_order',
        language: 'hi',
        params: [turn.company.name, site?.name ?? '', itemsText(i), String(i.number)],
        preview: order,
      },
      { indentId: String(i._id) },
    );
    await turn.reply(`✅ Indent #${i.number} approve · order ${dealer.name} ko bhej diya.`);
    await this.tellRequester(i, `✅ Indent #${i.number} (${itemsText(i)}) approve ho gaya — ${dealer.name} ko order gaya. Maal aaye to challan photo bhejein.`);
  }

  async editQty(turn: Turn, id: string) {
    const i = await this.load(turn, id);
    if (!i) return turn.reply('Indent nahi mila.');
    await this.dir.setAwaiting(turn.user.phone, 'INDENT_QTY', { indentId: String(i._id) }, 30);
    return turn.reply(
      `✏️ Indent #${i.number}: ${itemsText(i)}\nNayi quantity bhejein, jaise "40"${i.items.length > 1 ? ` (pehli item ke liye) ya "${i.items[0].material} 40, ${i.items[1].material} 2"` : ''}`,
    );
  }

  /** Answer to Edit Qty: "40" or "cement 40, sariya 2". Returns false if it is not a quantity. */
  async onQty(turn: Turn, id: string, text: string) {
    const i = await this.indents.findOne({ _id: oid(id), companyId: turn.company._id });
    if (!i) return false;
    const pairs = [...text.matchAll(/([a-z][a-z ]*?)\s*[:=-]?\s*(\d+(?:\.\d+)?)/gi)];
    const single = text.trim().match(/^(\d+(?:\.\d+)?)\s*[a-z]*$/i);
    if (single) i.items[0].qty = Number(single[1]);
    else if (pairs.length) {
      for (const [, name, qty] of pairs) {
        const it = i.items.find((x) => normName(x.material).includes(normName(name).split(' ')[0]));
        if (it) it.qty = Number(qty);
      }
    } else return false;
    i.markModified('items');
    await i.save();
    await this.dir.setAwaiting(turn.user.phone, null);
    const site = await this.siteRepo.inCompany(i.companyId, i.siteId);
    await turn.reply({ kind: 'buttons', text: `✏️ Indent #${i.number} update: *${itemsText(i)}* · ${site?.name}`, buttons: this.buttons(String(i._id)) });
    return true;
  }

  async hold(turn: Turn, id: string) {
    if (turn.user.role !== 'OWNER') return turn.reply('Ye sirf Malik ke liye hai.');
    const i = await this.load(turn, id);
    if (!i) return turn.reply('Indent nahi mila.');
    await this.indents.updateOne({ _id: i._id, companyId: i.companyId }, { $set: { status: 'HOLD' } });
    await turn.reply(`⏸️ Indent #${i.number} hold par.`);
    await this.tellRequester(i, `⏸️ Indent #${i.number} (${itemsText(i)}) abhi hold par hai — Malik se baat karein.`);
  }

  private async tellRequester(i: Indent, text: string) {
    const u = await this.userRepo.inCompany(i.companyId, i.requestedBy);
    if (!u || u.role === 'OWNER') return;
    await this.messaging.sendProactive(
      u.phone,
      { kind: 'text', text },
      { kind: 'template', name: 'octo_indent_status', language: 'hi', params: [String(i.number), text], preview: text },
    );
  }

  /**
   * Flow 4 link: a delivery at the site from the ordered dealer with a matching material
   * fulfils the open indent. Returns the indent number for the receipt message.
   */
  async linkReceipt(r: MaterialReceipt): Promise<number | null> {
    const open = await this.indents.find({ companyId: r.companyId, siteId: r.siteId, status: 'ORDERED' }).sort({ createdAt: 1 }).lean();
    const words = r.items.map((x) => normName(x.material).split(' ').pop() ?? '');
    const hit = open.find(
      (i) =>
        (!i.dealerId || !r.dealerId || String(i.dealerId) === String(r.dealerId)) &&
        i.items.some((x) => words.some((w) => w && normName(x.material).includes(w))),
    );
    if (!hit) return null;
    await this.indents.updateOne(
      { _id: hit._id, companyId: hit.companyId },
      { $set: { status: 'DELIVERED', deliveredAt: new Date() }, $push: { receiptIds: r._id } },
    );
    return hit.number;
  }
}
