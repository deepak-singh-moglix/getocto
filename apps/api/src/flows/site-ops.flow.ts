import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Interpretation } from '../common/types';
import { fuzzyPick, inr, itemsText, normName, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { Rental, Site, Transfer } from '../schemas';
import { SiteResolver } from './site.resolver';
import { oid, Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';

const DAY = 86_400_000;

/** Rent days so far: a started day counts as a day (minimum 1). */
export function rentDays(r: Pick<Rental, 'startedAt' | 'returnedAt'>, now = new Date()) {
  const end = r.returnedAt ?? now;
  return Math.max(1, Math.ceil((end.getTime() - new Date(r.startedAt).getTime()) / DAY));
}
export function rentAccrued(r: Pick<Rental, 'startedAt' | 'returnedAt' | 'qty' | 'ratePerDay'>, now = new Date()) {
  return rentDays(r, now) * (r.qty || 1) * (r.ratePerDay || 0);
}

/**
 * Flow 14: material moved between sites, and equipment on hire.
 *  - "40 bori cement Jhatikara se Sector 57 bheja" → the receiving site's supervisor taps
 *    [Received] (or [Kam aaya]).
 *  - "120 shuttering plate kiraye pe aayi 5 rupaye roz" starts a rent clock; a weekly nudge
 *    says what has accrued ("120 plates = 24 days, Rs 14,400 accrued") until it is returned.
 */
@Injectable()
export class SiteOpsFlow implements FlowHandler {
  constructor(
    @InjectModel('Transfer') readonly transfers: Model<Transfer>,
    @InjectModel('Rental') readonly rentals: Model<Rental>,
    private readonly dir: DirectoryService,
    private readonly sites: SiteResolver,
    private readonly messaging: MessagingService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: {
        TRANSFER: (t, i) => this.transfer(t, i),
        RENTAL_START: (t, i, site) => this.rentalStart(t, i, site),
        RENTAL_RETURN: (t, i) => this.rentalReturn(t, i),
      },
      buttons: {
        tr_ok: (t, [transfer]) => this.received(t, transfer),
        tr_short: (t, [transfer]) => this.short(t, transfer),
        rent_ret: (t, [rental]) => this.rentalReturn(t, { intent: 'RENTAL_RETURN', confidence: 1 }, rental),
      },
      replies: {
        TRANSFER_NOTE: async (turn, a, ctx) => {
          if (!ctx.text || turn.media) return false;
          await this.dir.setAwaiting(turn.user.phone, null);
          if (!ctx.isSkip) await this.received(turn, a.data.transferId, ctx.text);
          return true;
        },
      },
    };
  }

  /* ───────── Transfers ───────── */

  async transfer(turn: Turn, interp: Interpretation) {
    const items = interp.material?.items ?? [];
    if (!items.length) return turn.reply('Kya bheja? Jaise: "40 bori cement Jhatikara se Sector 57 bheja"');
    // The receiving site may be one the sender doesn't work on: match against every company site.
    const all = await this.dir.sites.find({ companyId: turn.company._id, active: true }).lean();
    const from = this.dir.matchSite(interp.transfer?.fromSite ?? interp.siteName, turn.sites) ?? (turn.sites.length === 1 ? turn.sites[0] : undefined);
    const to = this.dir.matchSite(interp.transfer?.toSite, all);
    if (!from || !to || String(from._id) === String(to._id)) {
      return turn.reply(
        `Kis site se kis site? Sites: ${all.map((s) => s.name).join(', ')}\nJaise: "40 bori cement ${all[0]?.name ?? 'Jhatikara'} se ${all[1]?.name ?? 'Sector 57'} bheja"`,
      );
    }
    const t = await this.transfers.create({
      companyId: turn.company._id,
      fromSiteId: from._id,
      toSiteId: to._id,
      items,
      sentBy: turn.user._id,
      mediaIds: turn.media ? [turn.media._id] : [],
    });
    await turn.reply(`🚚 *Transfer:* ${itemsText(t)} · ${from.name} → ${to.name}\n⏳ ${to.name} se "Received" ka intezaar.`);
    const sups = (await this.dir.companySupervisors(turn.company._id)).filter(
      (u) => u.siteIds.some((id) => String(id) === String(to._id)) && u.phone !== turn.user.phone,
    );
    const owner = await this.dir.owner(turn.company._id);
    const to$ = sups.length ? sups : owner && owner.phone !== turn.user.phone ? [owner] : [];
    const text = `🚚 *${from.name} se maal aa raha hai*\n${itemsText(t)} → ${to.name}\nBheja: ${turn.user.name}. Pahunchne par batayein:`;
    const buttons = [
      { id: `tr_ok:${t._id}`, title: '✅ Received' },
      { id: `tr_short:${t._id}`, title: '⚠️ Kam aaya' },
    ];
    for (const u of to$) {
      await this.messaging.sendProactive(
        u.phone,
        { kind: 'buttons', text, buttons },
        {
          kind: 'template',
          name: 'octo_transfer_incoming',
          language: 'hi',
          params: [from.name, itemsText(t), to.name, turn.user.name],
          preview: text,
          buttons,
        },
        { transferId: String(t._id) },
      );
    }
    if (!to$.length) await turn.reply(`ℹ️ ${to.name} par koi supervisor nahi hai — pahunchne par khud "Received" dabayein.`);
  }

  private async load(turn: Turn, id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.transfers.findOne({ _id: oid(id), companyId: turn.company._id }).lean();
  }

  async received(turn: Turn, id: string, note: string | null = null) {
    const t = await this.load(turn, id);
    if (!t) return turn.reply('Transfer nahi mila.');
    if (t.status === 'RECEIVED' && !note) return turn.reply('Ye transfer pehle hi receive ho chuka hai.');
    await this.transfers.updateOne(
      { _id: t._id, companyId: t.companyId },
      { $set: { status: 'RECEIVED', receivedBy: turn.user._id, receivedAt: new Date(), ...(note ? { note } : {}) } },
    );
    const [from, to] = await Promise.all([
      this.dir.sites.findOne({ _id: t.fromSiteId, companyId: t.companyId }).lean(),
      this.dir.sites.findOne({ _id: t.toSiteId, companyId: t.companyId }).lean(),
    ]);
    const msg = note
      ? `⚠️ *Transfer mein kami:* ${itemsText(t)} (${from?.name} → ${to?.name})\n${turn.user.name}: "${note}"`
      : `✅ *Received:* ${itemsText(t)} · ${from?.name} → ${to?.name} (${turn.user.name})`;
    await turn.reply(note ? `📝 Note bhej diya: "${note}"` : `✅ ${itemsText(t)} ${to?.name} par receive ho gaya.`);
    const sender = await this.dir.users.findOne({ _id: t.sentBy, companyId: t.companyId }).lean();
    const owner = await this.dir.owner(t.companyId);
    for (const u of [sender, note ? owner : null]) {
      if (!u || u.phone === turn.user.phone) continue;
      await this.messaging.sendProactive(
        u.phone,
        { kind: 'text', text: msg },
        { kind: 'template', name: 'octo_transfer_status', language: 'hi', params: [msg], preview: msg },
      );
    }
  }

  async short(turn: Turn, id: string) {
    const t = await this.load(turn, id);
    if (!t) return turn.reply('Transfer nahi mila.');
    await this.dir.setAwaiting(turn.user.phone, 'TRANSFER_NOTE', { transferId: id }, 120);
    return turn.reply(`Kitna aaya / kya kam hai? Likh ke bhejein (jaise "sirf 35 bori aaye").`);
  }

  /** Net transfers for a site and material (for "Jhatikara mein cement kitna laga"). */
  async netFor(site: Pick<Site, '_id' | 'companyId'>, matRe: RegExp | null) {
    const siteId = site._id;
    const rows = await this.transfers.find({ companyId: site.companyId, $or: [{ fromSiteId: siteId }, { toSiteId: siteId }] }).lean();
    const out: string[] = [];
    for (const r of rows) {
      const items = r.items.filter((i) => !matRe || matRe.test(i.material ?? ''));
      if (!items.length) continue;
      const outgoing = String(r.fromSiteId) === String(siteId);
      out.push(`${outgoing ? '↗️ Bheja' : '↘️ Aaya'} ${itemsText({ items })}${r.status === 'IN_TRANSIT' ? ' (raste mein)' : ''}`);
    }
    return out;
  }

  /* ───────── Rentals ───────── */

  async rentalStart(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const r = interp.rental;
    if (!r?.item) return turn.reply('Kya kiraye pe aaya? Jaise: "120 shuttering plate kiraye pe aayi 5 rupaye roz Sharma Shuttering se"');
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const doc = await this.rentals.create({
      companyId: turn.company._id,
      siteId: res.site._id,
      item: titleCase(r.item),
      qty: Number(r.qty) || 1,
      unit: r.unit ?? null,
      ratePerDay: Number(r.ratePerDay) || 0,
      vendor: r.vendor ? titleCase(r.vendor) : null,
      loggedBy: turn.user._id,
    });
    const perDay = doc.qty * doc.ratePerDay;
    await turn.reply(
      `⏱️ *Rent clock shuru:* ${doc.qty} ${doc.item}${doc.vendor ? ` (${doc.vendor})` : ''} · ${res.site.name}\n` +
        (doc.ratePerDay
          ? `${inr(doc.ratePerDay)}/din × ${doc.qty} = *${inr(perDay)}/din*`
          : '⚠️ Rate nahi mila — "5 rupaye roz" jaisa bhejein, tab tak ₹0 gin rahe hain.') +
        `\nHar hafte yaad dilayenge. Wapas karne par likhein: "${doc.item.toLowerCase()} wapas kar di".`,
    );
  }

  async rentalReturn(turn: Turn, interp: Interpretation, id?: string) {
    let r: Rental | null = null;
    if (id && Types.ObjectId.isValid(id)) r = await this.rentals.findOne({ _id: oid(id), companyId: turn.company._id, returnedAt: null }).lean();
    if (!r) {
      const open = await this.rentals.find({ companyId: turn.company._id, returnedAt: null, siteId: { $in: turn.sites.map((s) => s._id) } }).lean();
      const named = this.dir.matchSite(interp.siteName, turn.sites);
      const pool = named ? open.filter((x) => String(x.siteId) === String(named._id)) : open;
      r =
        fuzzyPick(interp.rental?.item, pool, (x) => [x.item]) ??
        pool.find((x) => normName(x.item).includes(normName(interp.rental?.item ?? '').split(' ')[0] || '~')) ??
        (pool.length === 1 ? pool[0] : null);
      if (!r)
        return turn.reply(
          open.length ? `Kaunsa saman wapas hua? Kiraye pe: ${open.map((x) => `${x.qty} ${x.item}`).join(', ')}` : 'Koi saman kiraye pe nahi chal raha.',
        );
    }
    const now = new Date();
    await this.rentals.updateOne({ _id: r._id, companyId: r.companyId }, { $set: { returnedAt: now } });
    const days = rentDays({ ...r, returnedAt: now });
    const total = rentAccrued({ ...r, returnedAt: now });
    const site = await this.dir.sites.findOne({ _id: r.siteId, companyId: r.companyId }).lean();
    await turn.reply(
      `✅ *Return:* ${r.qty} ${r.item} · ${site?.name}\n${days} din × ${r.qty} × ${inr(r.ratePerDay)} = *${inr(total)}* kiraya bana${r.vendor ? ` (${r.vendor})` : ''}.`,
    );
  }

  /** Weekly (Monday) nudge to the owner: what each open rental has accrued. */
  async nudge(companyId: Types.ObjectId) {
    const open = await this.rentals.find({ companyId, returnedAt: null }).lean();
    if (!open.length) return 0;
    const owner = await this.dir.owner(companyId);
    if (!owner) return 0;
    const sites = await this.dir.sites.find({ companyId }).lean();
    const siteName = (id: any) => sites.find((s: Site) => String(s._id) === String(id))?.name ?? '';
    for (const r of open) {
      const text = `⏱️ *Kiraya chal raha hai:* ${r.qty} ${r.item} = ${rentDays(r)} days, ${inr(rentAccrued(r))} accrued · ${siteName(r.siteId)}${r.vendor ? ` (${r.vendor})` : ''}\nKaam khatam ho to wapas karein — har din ${inr(r.qty * r.ratePerDay)} lag raha hai.`;
      const buttons = [{ id: `rent_ret:${r._id}`, title: '✅ Return ho gaya' }];
      await this.messaging.sendProactive(
        owner.phone,
        { kind: 'buttons', text, buttons },
        {
          kind: 'template',
          name: 'octo_rental_nudge',
          language: 'hi',
          params: [`${r.qty} ${r.item}`, String(rentDays(r)), inr(rentAccrued(r)), siteName(r.siteId)],
          preview: text,
          buttons,
        },
        { rentalId: String(r._id) },
      );
      await this.rentals.updateOne({ _id: r._id, companyId: r.companyId }, { $set: { lastNudgedAt: new Date() } });
    }
    return open.length;
  }

  openRentals(companyId: Types.ObjectId) {
    return this.rentals.find({ companyId, returnedAt: null }).lean();
  }
}
