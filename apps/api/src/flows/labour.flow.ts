import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Interpretation, QueryPeriod } from '../common/types';
import { fuzzyPick, inr, istDateKey, istDayRange, normName, titleCase } from '../common/util';
import { DirectoryService, escapeRe } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { Attendance, LedgerEntry, Site, User, Worker } from '../schemas';
import { PERIOD_LABEL, periodRange } from './query.flow';
import { SiteResolver } from './site.resolver';
import { oid, Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { previousWeek, wageWeek } from './wages';

/** Hafta settlements are written with this item label, so they are not counted as kharchi. */
export const HAFTA_ITEM = 'Hafta settlement';

/**
 * Flow 10: 9 AM haazri and weekly wages.
 *  - Workers with a daily rate: "Raju mistri 900 roz".
 *  - Haazri: labour group photo (+ live location); the AI counts heads; names or "sab aaye"
 *    mark who came.
 *  - Hafta: "Raju mistri hafta" → Days × Rate − Kharchi (cash advances to him) = Net Payable.
 */
@Injectable()
export class LabourFlow implements FlowHandler {
  constructor(
    @InjectModel('Worker') readonly workers: Model<Worker>,
    @InjectModel('Attendance') readonly attendance: Model<Attendance>,
    @InjectModel('LedgerEntry') private readonly entries: Model<LedgerEntry>,
    private readonly dir: DirectoryService,
    private readonly sites: SiteResolver,
    private readonly ledger: LedgerService,
    private readonly messaging: MessagingService,
    private readonly media: MediaService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: {
        ADD_WORKER: (t, i, site) => this.addWorker(t, i, site),
        ATTENDANCE: (t, i, site) => this.record(t, i, site),
      },
      buttons: {
        haazri_start: (t, [site]) => this.start(t, site),
        haazri_all: (t, [site]) => this.markAll(t, site),
        hafta_pay: (t, [worker, amount]) => this.pay(t, worker, Number(amount)),
      },
    };
  }

  /* ───────── Workers ───────── */

  async workerNames(companyId: Types.ObjectId) {
    return (await this.workers.find({ companyId, active: { $ne: false } }, { name: 1 }).lean()).map((w) => w.name);
  }

  async addWorker(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const w = interp.worker;
    if (!w?.name || !(Number(w.dailyRate) > 0)) return turn.reply('Format: "Raju mistri 900 roz" (naam, kaam, roz ki dihadi)');
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const kind = titleCase(w.kind || 'Labour');
    const all = await this.workers.find({ companyId: turn.company._id, active: true }).lean();
    const existing = fuzzyPick(w.name, all, (x) => [x.name]);
    const same = existing && normName(existing.name) === normName(w.name) ? existing : null;
    if (same) {
      await this.workers.updateOne({ _id: same._id, companyId: same.companyId }, { $set: { dailyRate: Number(w.dailyRate), kind, siteId: res.site._id } });
    } else {
      await this.workers.create({ companyId: turn.company._id, siteId: res.site._id, name: titleCase(w.name), kind, dailyRate: Number(w.dailyRate) });
    }
    await turn.reply(
      `👷 ${titleCase(w.name)} (${kind}) · ${inr(Number(w.dailyRate))}/din · ${res.site.name} ${same ? 'update ho gaya' : 'add ho gaya'}.\nHaazri mein naam aayega, hafte par "${titleCase(w.name)} hafta" likhein.`,
    );
  }

  siteWorkers(site: Pick<Site, '_id' | 'companyId'>) {
    return this.workers.find({ companyId: site.companyId, siteId: site._id, active: true }).sort({ name: 1 }).lean();
  }

  /* ───────── 9 AM haazri ───────── */

  async promptSupervisor(sup: User, site: Site) {
    const text = `🌅 ${site.name}: Aaj ki haazri — labour ki group photo aur 📍 live location bhejein.`;
    const buttons = [{ id: `haazri_start:${site._id}`, title: 'Photo bhejta hoon' }];
    await this.messaging.sendProactive(
      sup.phone,
      { kind: 'buttons', text, buttons },
      { kind: 'template', name: 'octo_haazri', language: 'hi', params: [site.name], preview: text, buttons },
      { job: 'haazri_prompt' },
    );
    await this.dir.setActiveSite(sup.phone, site._id);
    await this.dir.setState(sup.phone, {
      awaiting: { type: 'HAAZRI', data: { siteId: String(site._id), dateKey: istDateKey() }, expiresAt: new Date(Date.now() + 4 * 3600_000) },
    });
  }

  async start(turn: Turn, siteId: string) {
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site) return turn.reply('Site nahi mili.');
    await this.dir.setActiveSite(turn.user.phone, site._id);
    await this.dir.setAwaiting(turn.user.phone, 'HAAZRI', { siteId, dateKey: istDateKey() }, 240);
    await turn.reply(`📷 ${site.name}: sab labour ko ek photo mein le kar bhejein, phir 📎 → Location → live location.`);
  }

  /** Haazri photo / count / names for today. */
  async record(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const awaitingSite = turn.state.awaiting?.type === 'HAAZRI' ? turn.state.awaiting.data?.siteId : undefined;
    const res = await this.sites.resolve(turn, interp, forcedSiteId ?? awaitingSite);
    if (!res) return;
    const site = res.site;
    const dateKey = istDateKey();
    const a = interp.attendance ?? {};
    const workers = await this.siteWorkers(site);
    const named = (a.names ?? []).map((n) => fuzzyPick(n, workers, (w) => [w.name])).filter(<T>(w: T | undefined): w is T => !!w);
    const present = a.all ? workers.map((w) => w._id) : named.map((w) => w._id);
    const isPhoto = !!turn.media?.mimeType.startsWith('image/');
    if (isPhoto) await this.media.setMeta(turn.media!._id, { kind: 'HAAZRI' });

    const update: any = {
      $set: { reportedBy: turn.user._id },
    };
    const head = a.headCount ?? (present.length || null);
    if (head) update.$set.headCount = head;
    if (present.length) update.$addToSet = { present: { $each: present } };
    if (isPhoto) update.$push = { mediaIds: turn.media!._id };
    if (turn.msg.location) update.$set.location = turn.msg.location;
    const doc = await this.attendance.findOneAndUpdate({ companyId: turn.company._id, siteId: site._id, dateKey }, update, { upsert: true, new: true }).lean();
    if (turn.state.awaiting?.type === 'HAAZRI') await this.dir.setAwaiting(turn.user.phone, null);

    const names = workers.filter((w) => doc.present.some((p) => String(p) === String(w._id))).map((w) => w.name);
    const lines = [
      `🧑‍🏭 *Haazri* · ${site.name} · ${doc.headCount ?? '?'} log${isPhoto && a.headCount ? ' (photo se gine)' : ''}`,
      names.length ? `Present: ${names.join(', ')}` : '',
      doc.location ? '📍 Location mil gayi' : '📍 Live location bhi bhejein (📎 → Location)',
    ].filter(Boolean);
    const unknown = (a.names ?? []).filter((n) => !named.some((w) => normName(w.name) === normName(n)));
    if (unknown.length) lines.push(`ℹ️ Ye naam list mein nahi: ${unknown.join(', ')} — rate ke saath add karein: "${titleCase(unknown[0])} beldar 600 roz"`);
    if (workers.length && !names.length) {
      return turn.reply({
        kind: 'buttons',
        text: `${lines.join('\n')}\n\nKaun kaun aaya? Naam likhein ("haazri: Raju, Shyam") ya:`,
        buttons: [{ id: `haazri_all:${site._id}`, title: `Sab aaye (${workers.length})` }],
      });
    }
    return turn.reply(lines.join('\n'));
  }

  async markAll(turn: Turn, siteId: string) {
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site) return turn.reply('Site nahi mili.');
    return this.record(turn, { intent: 'ATTENDANCE', confidence: 1, attendance: { all: true } }, siteId);
  }

  /** A live-location pin: attach to today's haazri of the active site. */
  async onLocation(turn: Turn) {
    const siteId = turn.state.awaiting?.type === 'HAAZRI' ? turn.state.awaiting.data?.siteId : turn.state.activeSiteId;
    const site = turn.sites.find((s) => String(s._id) === String(siteId)) ?? (turn.sites.length === 1 ? turn.sites[0] : undefined);
    if (!site || !turn.msg.location) return turn.reply('📍 Location mili. Haazri ke liye pehle labour ki photo bhejein.');
    await this.attendance.updateOne(
      { companyId: turn.company._id, siteId: site._id, dateKey: istDateKey() },
      { $set: { location: turn.msg.location, reportedBy: turn.user._id } },
      { upsert: true },
    );
    return turn.reply(`📍 ${site.name} ki aaj ki haazri ke saath location save ho gayi.`);
  }

  /* ───────── Hafta ───────── */

  async calc(companyId: Types.ObjectId, worker: Worker, period: QueryPeriod) {
    const { from, to } = periodRange(period);
    return this.tally(companyId, worker, from, to);
  }

  /** Haazri days, kharchi (advances) and hafta already paid for one worker between two instants (to exclusive). */
  async tally(companyId: Types.ObjectId, worker: Pick<Worker, '_id' | 'name' | 'dailyRate'>, from: Date | null, to: Date | null) {
    const keys = (d: Date | null) => (d ? istDateKey(d) : null);
    const fromKey = keys(from);
    const toKey = to ? istDateKey(new Date(to.getTime() - 1)) : istDateKey();
    const days = await this.attendance.countDocuments({
      companyId,
      present: worker._id,
      ...(fromKey ? { dateKey: { $gte: fromKey, $lte: toKey } } : { dateKey: { $lte: toKey } }),
    });
    const first = normName(worker.name).split(' ')[0];
    const re = new RegExp(`(^|[^a-z])${escapeRe(first)}`, 'i');
    const when = from || to ? { occurredAt: { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } } : {};
    const all = await this.entries.find({ companyId, kind: 'EXPENSE', status: 'ACTIVE', paidTo: re, ...when }).lean();
    // "Raju Plumber" (a trade) or "Raju Kumar" (another worker) are not this Raju.
    const others = [
      ...(await this.dir.companyTrades(companyId)).map((t) => t.name),
      ...(await this.workers.find({ companyId, _id: { $ne: worker._id } }).lean()).map((w) => w.name),
    ]
      .map(normName)
      .filter((n) => n !== normName(worker.name));
    const paidRows = all.filter((e) => !others.includes(normName(e.paidTo ?? '')) && !/^Trade payout/.test(e.item ?? ''));
    const kharchi = paidRows.filter((e) => e.item !== HAFTA_ITEM);
    const settled = paidRows.filter((e) => e.item === HAFTA_ITEM);
    const gross = days * worker.dailyRate;
    const kharchiSum = kharchi.reduce((a, b) => a + b.amount, 0);
    const settledSum = settled.reduce((a, b) => a + b.amount, 0);
    return {
      days,
      gross,
      kharchi: kharchiSum,
      kharchiCount: new Set(kharchi.map((k) => k.groupId)).size,
      settled: settledSum,
      net: gross - kharchiSum - settledSum,
      from,
      to,
    };
  }

  async hafta(turn: Turn, interp: Interpretation) {
    const asked = interp.query?.name ?? interp.worker?.name ?? interp.person?.name;
    const all = await this.workers.find({ companyId: turn.company._id, active: true }).lean();
    const worker = asked ? fuzzyPick(asked, all, (w) => [w.name]) : null;
    if (!worker) {
      return turn.reply(
        all.length
          ? `Kiska hafta? Workers: ${all.map((w) => w.name).join(', ')}\nJaise: "${all[0].name} hafta"`
          : 'Pehle worker add karein rate ke saath: "Raju mistri 900 roz"',
      );
    }
    const period: QueryPeriod = !interp.query?.period || interp.query.period === 'ALL' ? 'WEEK' : interp.query.period;
    // "This week" / "last week" are wage weeks ending on the pay day, the same as the hafta sheet.
    let c: Awaited<ReturnType<LabourFlow['tally']>>;
    if (period === 'WEEK' || period === 'LAST_WEEK') {
      let wk = wageWeek(turn.company.settings?.wageDay ?? 6);
      if (period === 'LAST_WEEK') wk = previousWeek(wk);
      c = await this.tally(turn.company._id, worker, istDayRange(wk.from).start, istDayRange(wk.to).end);
    } else c = await this.calc(turn.company._id, worker, period);
    const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
    const range = c.from ? `${day(c.from)} – ${day(c.to ? new Date(c.to.getTime() - 1) : new Date())}` : PERIOD_LABEL[period];
    const text =
      `🧾 *${worker.name}* (${worker.kind}) — hafta · ${range}\n` +
      `Haazri: ${c.days} din × ${inr(worker.dailyRate)} = ${inr(c.gross)}\n` +
      `Kharchi (advance): −${inr(c.kharchi)}${c.kharchiCount ? ` (${c.kharchiCount})` : ''}\n` +
      (c.settled ? `Pehle diya (hafta): −${inr(c.settled)}\n` : '') +
      `*Net Payable: ${inr(c.net)}*`;
    if (c.net <= 0) return turn.reply(text);
    return turn.reply({ kind: 'buttons', text, buttons: [{ id: `hafta_pay:${worker._id}:${Math.round(c.net)}`, title: `💸 ${inr(Math.round(c.net))} diye` }] });
  }

  /** [₹X diye]: the hafta was paid in cash; book it so the next hafta starts clean. */
  async pay(turn: Turn, workerId: string, amount: number) {
    const worker = await this.workers.findOne({ _id: oid(workerId), companyId: turn.company._id }).lean();
    if (!worker || !(amount > 0)) return turn.reply('Worker nahi mila.');
    const siteId = worker.siteId ?? turn.sites[0]?._id;
    if (!siteId) return turn.reply('Site nahi mili.');
    const groupId = await this.ledger.recordExpenses({
      companyId: turn.company._id,
      siteId,
      items: [{ category: 'LABOUR', item: HAFTA_ITEM, amount }],
      mode: 'CASH',
      holderId: turn.user.role === 'SUPERVISOR' ? turn.user._id : null,
      createdBy: turn.user._id,
      paidTo: worker.name,
      sourceMessageId: turn.logId,
    });
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);
    return turn.reply({
      kind: 'buttons',
      text: `✅ ${worker.name} ka hafta ${inr(amount)} diya — Labour mein save.`,
      buttons: [{ id: `undo:${groupId}`, title: 'Undo' }],
    });
  }

  /** For the summary/dashboard: today's head count per site. */
  today(companyId: Types.ObjectId, dateKey = istDateKey()) {
    return this.attendance.find({ companyId, dateKey }).lean();
  }

  dayRange(dateKey: string) {
    return istDayRange(dateKey);
  }
}
