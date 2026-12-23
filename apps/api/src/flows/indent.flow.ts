import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { Button } from '../channels/channel.types';
import { HasLang, langOf } from '../common/i18n';
import { Interpretation } from '../common/types';
import { normName } from '../common/util';
import { itemsText } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { Company, Dealer, Indent } from '../schemas';
import { SiteResolver } from './site.resolver';
import { oid, Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { IndentRepository, DealerRepository, SiteRepository, UserRepository } from '../repositories';
import { INDENT } from './text/indent.text';

type IndentText = ReturnType<typeof INDENT>;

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
    private readonly indents: IndentRepository,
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
    if (!m?.items?.length) return turn.reply(INDENT(turn).whatMaterial);
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    // The model sometimes drops the dealer; a known dealer named in full in the message still counts.
    const said = normName(turn.msg.text ?? interp.transcript ?? '');
    const dealerName =
      m.dealerName ??
      (said ? (await this.dir.companyDealers(turn.company._id)).find((d) => ` ${said} `.includes(` ${normName(d.name)} `))?.name : null) ??
      null;
    const dealer = dealerName ? (await this.dir.upsertDealer(turn.company._id, dealerName)).dealer : null;
    const number = (await this.indents.countOf(turn.company._id)) + 1;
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
      await turn.reply(INDENT(turn).sentForApproval(number, itemsText(indent), dealer ? ` · ${dealer.name}` : '', res.site.name));
    }
    await this.askOwner(indent.toObject(), turn.user.name, res.site.name, turn.company);
  }

  private buttons(id: string, lang: HasLang): Button[] {
    const t = INDENT(lang);
    return [
      { id: `indent_ok:${id}`, title: t.btnApprove },
      { id: `indent_edit:${id}`, title: t.btnEdit },
      { id: `indent_hold:${id}`, title: t.btnHold },
    ];
  }

  private async askOwner(i: Indent, byName: string, siteName: string, company: Company) {
    const owner = await this.dir.owner(i.companyId);
    if (!owner) return;
    const lang = langOf(owner, company);
    const text = INDENT(lang).askOwner(i.number, siteName, byName, itemsText(i), i.dealerName ?? null);
    const buttons = this.buttons(String(i._id), lang);
    await this.messaging.sendProactive(
      owner.phone,
      { kind: 'buttons', text, buttons },
      {
        kind: 'template',
        name: 'octo_indent_approval',
        language: 'hi',
        params: [String(i.number), siteName, byName, itemsText(i)],
        preview: text,
        buttons,
      },
      { indentId: String(i._id) },
    );
  }

  private async load(turn: Turn, id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.indents.inCompany(turn.company._id, oid(id));
  }

  async approve(turn: Turn, id: string, dealerId?: string) {
    const t = INDENT(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerOnlyApprove);
    const i = await this.load(turn, id);
    if (!i) return turn.reply(t.notFound);
    if (i.status === 'ORDERED' || i.status === 'DELIVERED')
      return turn.reply(i.status === 'ORDERED' ? t.alreadyOrdered(i.number) : t.alreadyDelivered(i.number));
    let dealer: Dealer | null = dealerId
      ? await this.dealerRepo.inCompany(turn.company._id, oid(dealerId))
      : i.dealerId
        ? await this.dealerRepo.inCompany(i.companyId, i.dealerId)
        : null;
    if (!dealer?.phone) {
      // Pick a dealer who can receive the order.
      const dealers = (await this.dir.companyDealers(turn.company._id)).filter((d) => d.phone);
      if (!dealers.length) return turn.reply(t.addDealerFirst(dealer ? t.noDealerNumber(dealer.name) : t.noDealers));
      return turn.reply({
        kind: 'list',
        text: t.whichDealer(i.number, dealer?.name ?? null),
        buttonLabel: t.pickDealer,
        sections: [{ title: t.dealers, rows: dealers.slice(0, 10).map((d) => ({ id: `indent_dealer:${i._id}:${d._id}`, title: d.name.slice(0, 24) })) }],
      });
    }
    await this.indents.update(i.companyId, i._id, {
      status: 'ORDERED',
      approvedAt: new Date(),
      orderedAt: new Date(),
      dealerId: dealer._id,
      dealerName: dealer.name,
    });
    const site = await this.siteRepo.inCompany(i.companyId, i.siteId);
    // The dealer is outside the customer's firm: always Hinglish.
    const order = INDENT('hinglish').order(turn.company.name, site?.name, itemsText(i), i.number);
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
    await turn.reply(t.approved(i.number, dealer.name));
    const dealerName = dealer.name;
    await this.tellRequester(i, turn.company, (r) => r.approvedTell(i.number, itemsText(i), dealerName));
  }

  async editQty(turn: Turn, id: string) {
    const t = INDENT(turn);
    const i = await this.load(turn, id);
    if (!i) return turn.reply(t.notFound);
    await this.dir.setAwaiting(turn.user.phone, 'INDENT_QTY', { indentId: String(i._id) }, 30);
    const multi = i.items.length > 1 ? `${i.items[0].material} 40, ${i.items[1].material} 2` : null;
    return turn.reply(t.askQty(i.number, itemsText(i), multi));
  }

  /** Answer to Edit Qty: "40" or "cement 40, sariya 2". Returns false if it is not a quantity. */
  async onQty(turn: Turn, id: string, text: string) {
    const i = await this.indents.docInCompany(turn.company._id, oid(id));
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
    await turn.reply({ kind: 'buttons', text: INDENT(turn).updated(i.number, itemsText(i), site?.name), buttons: this.buttons(String(i._id), turn) });
    return true;
  }

  async hold(turn: Turn, id: string) {
    const t = INDENT(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerOnly);
    const i = await this.load(turn, id);
    if (!i) return turn.reply(t.notFound);
    await this.indents.update(i.companyId, i._id, { status: 'HOLD' });
    await turn.reply(t.held(i.number));
    await this.tellRequester(i, turn.company, (r) => r.heldTell(i.number, itemsText(i)));
  }

  /** Tells the supervisor who asked, in their own language. */
  private async tellRequester(i: Indent, company: Company, say: (t: IndentText) => string) {
    const u = await this.userRepo.inCompany(i.companyId, i.requestedBy);
    if (!u || u.role === 'OWNER') return;
    const text = say(INDENT(langOf(u, company)));
    await this.messaging.sendProactive(
      u.phone,
      { kind: 'text', text },
      { kind: 'template', name: 'octo_indent_status', language: 'hi', params: [String(i.number), text], preview: text },
    );
  }
}
