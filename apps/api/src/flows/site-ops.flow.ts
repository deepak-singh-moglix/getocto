import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { langOf } from '../common/i18n';
import { Interpretation } from '../common/types';
import { fuzzyPick, inr, itemsText, normName, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { Rental, Site } from '../schemas';
import { SiteResolver } from './site.resolver';
import { oid, Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { CompanyRepository, RentalRepository, TransferRepository, SiteRepository, UserRepository } from '../repositories';
import { SITE_OPS } from './text/site-ops.text';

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
    private readonly userRepo: UserRepository,
    private readonly siteRepo: SiteRepository,
    private readonly transfers: TransferRepository,
    private readonly rentals: RentalRepository,
    private readonly dir: DirectoryService,
    private readonly sites: SiteResolver,
    private readonly messaging: MessagingService,
    private readonly companyRepo: CompanyRepository,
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
    const tx = SITE_OPS(turn);
    if (!items.length) return turn.reply(tx.askWhat);
    // The receiving site may be one the sender doesn't work on: match against every company site.
    const all = await this.siteRepo.activeOf(turn.company._id);
    const from = this.dir.matchSite(interp.transfer?.fromSite ?? interp.siteName, turn.sites) ?? (turn.sites.length === 1 ? turn.sites[0] : undefined);
    const to = this.dir.matchSite(interp.transfer?.toSite, all);
    if (!from || !to || String(from._id) === String(to._id)) {
      return turn.reply(tx.whichSites(all.map((s) => s.name).join(', '), all[0]?.name ?? 'Jhatikara', all[1]?.name ?? 'Sector 57'));
    }
    const t = await this.transfers.create({
      companyId: turn.company._id,
      fromSiteId: from._id,
      toSiteId: to._id,
      items,
      sentBy: turn.user._id,
      mediaIds: turn.media ? [turn.media._id] : [],
    });
    await turn.reply(tx.transferSent(itemsText(t), from.name, to.name));
    const sups = (await this.dir.companySupervisors(turn.company._id)).filter(
      (u) => u.siteIds.some((id) => String(id) === String(to._id)) && u.phone !== turn.user.phone,
    );
    const owner = await this.dir.owner(turn.company._id);
    const to$ = sups.length ? sups : owner && owner.phone !== turn.user.phone ? [owner] : [];
    const buttonsIn = (x: ReturnType<typeof SITE_OPS>) => [
      { id: `tr_ok:${t._id}`, title: x.receivedBtn },
      { id: `tr_short:${t._id}`, title: x.shortBtn },
    ];
    // The approved template's buttons are Hinglish whatever the reader's language.
    const buttons = buttonsIn(SITE_OPS('hinglish'));
    for (const u of to$) {
      const x = SITE_OPS(langOf(u, turn.company));
      const text = x.incoming(from.name, itemsText(t), to.name, turn.user.name);
      await this.messaging.sendProactive(
        u.phone,
        { kind: 'buttons', text, buttons: buttonsIn(x) },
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
    if (!to$.length) await turn.reply(tx.noSupervisor(to.name));
  }

  private async load(turn: Turn, id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.transfers.inCompany(turn.company._id, oid(id));
  }

  async received(turn: Turn, id: string, note: string | null = null) {
    const t = await this.load(turn, id);
    const tx = SITE_OPS(turn);
    if (!t) return turn.reply(tx.notFound);
    if (t.status === 'RECEIVED' && !note) return turn.reply(tx.alreadyReceived);
    await this.transfers.update(t.companyId, t._id, { status: 'RECEIVED', receivedBy: turn.user._id, receivedAt: new Date(), ...(note ? { note } : {}) });
    const [from, to] = await Promise.all([this.siteRepo.inCompany(t.companyId, t.fromSiteId), this.siteRepo.inCompany(t.companyId, t.toSiteId)]);
    const status = (x: ReturnType<typeof SITE_OPS>) =>
      note
        ? x.shortStatus(itemsText(t), `${from?.name}`, `${to?.name}`, turn.user.name, note)
        : x.receivedStatus(itemsText(t), `${from?.name}`, `${to?.name}`, turn.user.name);
    await turn.reply(note ? tx.noteSent(note) : tx.receivedReply(itemsText(t), `${to?.name}`));
    const sender = await this.userRepo.inCompany(t.companyId, t.sentBy);
    const owner = await this.dir.owner(t.companyId);
    for (const u of [sender, note ? owner : null]) {
      if (!u || u.phone === turn.user.phone) continue;
      const msg = status(SITE_OPS(langOf(u, turn.company)));
      await this.messaging.sendProactive(
        u.phone,
        { kind: 'text', text: msg },
        { kind: 'template', name: 'octo_transfer_status', language: 'hi', params: [msg], preview: msg },
      );
    }
  }

  async short(turn: Turn, id: string) {
    const t = await this.load(turn, id);
    if (!t) return turn.reply(SITE_OPS(turn).notFound);
    await this.dir.setAwaiting(turn.user.phone, 'TRANSFER_NOTE', { transferId: id }, 120);
    return turn.reply(SITE_OPS(turn).askShort);
  }

  /* ───────── Rentals ───────── */

  async rentalStart(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const r = interp.rental;
    const tx = SITE_OPS(turn);
    if (!r?.item) return turn.reply(tx.askRental);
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
      tx.rentStarted(`${doc.qty} ${doc.item}${doc.vendor ? ` (${doc.vendor})` : ''}`, res.site.name) +
        (doc.ratePerDay ? tx.perDay(inr(doc.ratePerDay), doc.qty, inr(perDay)) : tx.noRate) +
        tx.rentReminder(doc.item.toLowerCase()),
    );
  }

  async rentalReturn(turn: Turn, interp: Interpretation, id?: string) {
    let r: Rental | null = null;
    if (id && Types.ObjectId.isValid(id)) r = await this.rentals.outInCompany(turn.company._id, oid(id));
    if (!r) {
      const open = await this.rentals.out(
        turn.company._id,
        turn.sites.map((s) => s._id),
      );
      const named = this.dir.matchSite(interp.siteName, turn.sites);
      const pool = named ? open.filter((x) => String(x.siteId) === String(named._id)) : open;
      r =
        fuzzyPick(interp.rental?.item, pool, (x) => [x.item]) ??
        pool.find((x) => normName(x.item).includes(normName(interp.rental?.item ?? '').split(' ')[0] || '~')) ??
        (pool.length === 1 ? pool[0] : null);
      if (!r) return turn.reply(open.length ? SITE_OPS(turn).whichReturn(open.map((x) => `${x.qty} ${x.item}`).join(', ')) : SITE_OPS(turn).noneOnRent);
    }
    const now = new Date();
    await this.rentals.update(r.companyId, r._id, { returnedAt: now });
    const days = rentDays({ ...r, returnedAt: now });
    const total = rentAccrued({ ...r, returnedAt: now });
    const site = await this.siteRepo.inCompany(r.companyId, r.siteId);
    await turn.reply(
      SITE_OPS(turn).returned(`${r.qty} ${r.item}`, `${site?.name}`, days, r.qty, inr(r.ratePerDay), inr(total), r.vendor ? ` (${r.vendor})` : ''),
    );
  }

  /** Weekly (Monday) nudge to the owner: what each open rental has accrued. */
  async nudge(companyId: Types.ObjectId) {
    const open = await this.rentals.out(companyId);
    if (!open.length) return 0;
    const owner = await this.dir.owner(companyId);
    if (!owner) return 0;
    const sites = await this.siteRepo.ofCompany(companyId);
    const x = SITE_OPS(langOf(owner, await this.companyRepo.byId(companyId)));
    const siteName = (id: any) => sites.find((s: Site) => String(s._id) === String(id))?.name ?? '';
    for (const r of open) {
      const text = x.nudge(
        `${r.qty} ${r.item}`,
        rentDays(r),
        inr(rentAccrued(r)),
        siteName(r.siteId),
        r.vendor ? ` (${r.vendor})` : '',
        inr(r.qty * r.ratePerDay),
      );
      // The approved template's button stays Hinglish.
      const buttons = [{ id: `rent_ret:${r._id}`, title: SITE_OPS('hinglish').returnBtn }];
      await this.messaging.sendProactive(
        owner.phone,
        { kind: 'buttons', text, buttons: [{ ...buttons[0], title: x.returnBtn }] },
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
      await this.rentals.update(r.companyId, r._id, { lastNudgedAt: new Date() });
    }
    return open.length;
  }
}
