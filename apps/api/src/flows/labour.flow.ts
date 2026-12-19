import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { Interpretation, QueryPeriod } from '../common/types';
import { fuzzyPick, inr, istDateKey, istDayRange, normName, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { Site, User, Worker } from '../schemas';
import { PERIOD_LABEL, periodRange } from './query.flow';
import { SiteResolver } from './site.resolver';
import { oid, Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { previousWeek, wageWeek } from './wages';
import { AttendanceRepository, WorkerRepository } from '../repositories';
import { HAFTA_ITEM, LabourService, WorkerTally } from './labour.service';

export { HAFTA_ITEM } from './labour.service';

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
    private readonly labour: LabourService,
    private readonly workers: WorkerRepository,
    private readonly attendance: AttendanceRepository,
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

  async addWorker(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const w = interp.worker;
    if (!w?.name || !(Number(w.dailyRate) > 0)) return turn.reply('Format: "Raju mistri 900 roz" (naam, kaam, roz ki dihadi)');
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const kind = titleCase(w.kind || 'Labour');
    const all = await this.workers.activeOf(turn.company._id);
    const existing = fuzzyPick(w.name, all, (x) => [x.name]);
    const same = existing && normName(existing.name) === normName(w.name) ? existing : null;
    if (same) {
      await this.workers.update(same.companyId, same._id, { dailyRate: Number(w.dailyRate), kind, siteId: res.site._id });
    } else {
      await this.workers.create({ companyId: turn.company._id, siteId: res.site._id, name: titleCase(w.name), kind, dailyRate: Number(w.dailyRate) });
    }
    await turn.reply(
      `👷 ${titleCase(w.name)} (${kind}) · ${inr(Number(w.dailyRate))}/din · ${res.site.name} ${same ? 'update ho gaya' : 'add ho gaya'}.\nHaazri mein naam aayega, hafte par "${titleCase(w.name)} hafta" likhein.`,
    );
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
    const a = { ...(interp.attendance ?? {}) };
    // A photo cannot show names: the vision model sometimes copies them from the worker list.
    // Keep only names the caption or text actually says.
    const said = normName(turn.msg.text ?? interp.transcript ?? '');
    a.names = (a.names ?? []).filter((n) => said && ` ${said} `.includes(` ${normName(n).split(' ')[0]} `));
    const workers = await this.labour.siteWorkers(site);
    const named = (a.names ?? []).map((n) => fuzzyPick(n, workers, (w) => [w.name])).filter(<T>(w: T | undefined): w is T => !!w);
    const present = a.all ? workers.map((w) => w._id) : named.map((w) => w._id);
    const isPhoto = !!turn.media?.mimeType.startsWith('image/');
    if (isPhoto) await this.media.setMeta(turn.media!._id, { kind: 'HAAZRI' });

    const doc = await this.attendance.mark(turn.company._id, site._id, dateKey, {
      reportedBy: turn.user._id,
      headCount: a.headCount ?? (present.length || null),
      present,
      mediaId: isPhoto ? turn.media!._id : null,
      location: turn.msg.location,
    });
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
    await this.attendance.setLocation(turn.company._id, site._id, istDateKey(), turn.msg.location, turn.user._id);
    return turn.reply(`📍 ${site.name} ki aaj ki haazri ke saath location save ho gayi.`);
  }

  /* ───────── Hafta ───────── */

  async calc(companyId: Types.ObjectId, worker: Worker, period: QueryPeriod) {
    const { from, to } = periodRange(period);
    return this.labour.tally(companyId, worker, from, to);
  }

  async hafta(turn: Turn, interp: Interpretation) {
    const asked = interp.query?.name ?? interp.worker?.name ?? interp.person?.name;
    const all = await this.workers.activeOf(turn.company._id);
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
    let c: WorkerTally;
    if (period === 'WEEK' || period === 'LAST_WEEK') {
      let wk = wageWeek(turn.company.settings?.wageDay ?? 6);
      if (period === 'LAST_WEEK') wk = previousWeek(wk);
      c = await this.labour.tally(turn.company._id, worker, istDayRange(wk.from).start, istDayRange(wk.to).end);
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
    const worker = await this.workers.inCompany(turn.company._id, oid(workerId));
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
    return this.attendance.onDay(companyId, dateKey);
  }

  dayRange(dateKey: string) {
    return istDayRange(dateKey);
  }
}
