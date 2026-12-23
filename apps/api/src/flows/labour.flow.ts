import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { Lang, langOf } from '../common/i18n';
import { Interpretation, QueryPeriod } from '../common/types';
import { fuzzyPick, inr, istDateKey, istDayRange, normName, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { Site, User, Worker } from '../schemas';
import { periodRange } from './query.flow';
import { SiteResolver } from './site.resolver';
import { choose, oid, Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { previousWeek, wageWeek } from './wages';
import { AttendanceRepository, WorkerRepository } from '../repositories';
import { HAFTA_ITEM, LabourService, WorkerTally } from './labour.service';
import { LABOUR } from './text/labour.text';
import { QUERY } from './text/query.text';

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
        haazri_now: (t, [site]) => this.tapStart(t, site),
        haazri_off: (t, [site, worker]) => this.markAbsent(t, site, worker),
        haazri_done: (t, [site]) => this.tapDone(t, site),
        hafta_of: (t, [worker]) => this.haftaOf(t, worker),
        hafta_pay: (t, [worker, amount]) => this.pay(t, worker, Number(amount)),
      },
    };
  }

  /* ───────── Workers ───────── */

  async addWorker(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const w = interp.worker;
    const t = LABOUR(turn);
    if (!w?.name || !(Number(w.dailyRate) > 0)) return turn.reply(t.workerFormat);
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
    await turn.reply(t.workerSaved(titleCase(w.name), kind, inr(Number(w.dailyRate)), res.site.name, !!same));
  }

  /* ───────── 9 AM haazri ───────── */

  /** `lang`: the supervisor's reply language; the template (window closed) is always Hinglish. */
  async promptSupervisor(sup: User, site: Site, lang: Lang = langOf(sup)) {
    const [t, hi] = [LABOUR(lang), LABOUR('hinglish')];
    const button = (title: string) => [{ id: `haazri_start:${site._id}`, title }];
    await this.messaging.sendProactive(
      sup.phone,
      { kind: 'buttons', text: t.prompt(site.name), buttons: button(t.promptButton) },
      { kind: 'template', name: 'octo_haazri', language: 'hi', params: [site.name], preview: hi.prompt(site.name), buttons: button(hi.promptButton) },
      { job: 'haazri_prompt' },
    );
    await this.dir.setActiveSite(sup.phone, site._id);
    await this.dir.setState(sup.phone, {
      awaiting: { type: 'HAAZRI', data: { siteId: String(site._id), dateKey: istDateKey() }, expiresAt: new Date(Date.now() + 4 * 3600_000) },
    });
  }

  async start(turn: Turn, siteId: string) {
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site) return turn.reply(LABOUR(turn).noSite);
    await this.dir.setActiveSite(turn.user.phone, site._id);
    await this.dir.setAwaiting(turn.user.phone, 'HAAZRI', { siteId, dateKey: istDateKey() }, 240);
    await turn.reply(LABOUR(turn).sendPhoto(site.name));
  }

  /** Haazri photo / count / names for today. */
  async record(turn: Turn, interp: Interpretation, forcedSiteId?: string, absent: string[] = []) {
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
    const present = a.all ? workers.filter((w) => !absent.includes(String(w._id))).map((w) => w._id) : named.map((w) => w._id);
    const isPhoto = !!turn.media?.mimeType.startsWith('image/');
    if (isPhoto) await this.media.setMeta(turn.media!._id, { kind: 'HAAZRI' });

    const doc = await this.attendance.mark(turn.company._id, site._id, dateKey, {
      reportedBy: turn.user._id,
      headCount: a.headCount ?? (present.length || null),
      present,
      exact: !!a.all,
      mediaId: isPhoto ? turn.media!._id : null,
      location: turn.msg.location,
    });
    if (turn.state.awaiting?.type === 'HAAZRI') await this.dir.setAwaiting(turn.user.phone, null);

    const t = LABOUR(turn);
    const names = workers.filter((w) => doc.present.some((p) => String(p) === String(w._id))).map((w) => w.name);
    const absentNames = workers.filter((w) => absent.includes(String(w._id))).map((w) => w.name);
    const lines = [
      t.haazriHead(site.name, String(doc.headCount ?? '?'), !!(isPhoto && a.headCount)),
      names.length ? t.present(names.join(', ')) : '',
      absent.length ? t.absent(absentNames.join(', ')) : '',
      doc.location ? t.locationGot : t.locationAsk,
    ].filter(Boolean);
    const unknown = (a.names ?? []).filter((n) => !named.some((w) => normName(w.name) === normName(n)));
    if (unknown.length) lines.push(t.unknownNames(unknown.join(', '), titleCase(unknown[0])));
    if (workers.length && !names.length) {
      return turn.reply({ kind: 'buttons', text: `${lines.join('\n')}\n\n${t.whoCame}`, buttons: haazriButtons(site, workers.length, turn.lang) });
    }
    return turn.reply(lines.join('\n'));
  }

  /* ───────── Tap haazri: [Sab aaye] or the absent ones, one tap each ───────── */

  /** Menu → Haazri lagao: the site's workers can be marked by tap; with none yet, ask for the photo. */
  async tapStart(turn: Turn, siteId: string) {
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site) return turn.reply(LABOUR(turn).noSite);
    const workers = await this.labour.siteWorkers(site);
    if (!workers.length) return this.start(turn, siteId);
    await this.dir.setActiveSite(turn.user.phone, site._id);
    await this.dir.setAwaiting(turn.user.phone, 'HAAZRI', { siteId, dateKey: istDateKey(), absent: [] }, 240);
    const names = workers.map((w) => w.name).join(', ');
    return turn.reply({ kind: 'buttons', text: LABOUR(turn).tapHead(site.name, names), buttons: haazriButtons(site, workers.length, turn.lang) });
  }

  /** [Kuch nahi aaye] lists who can still be marked absent; a row marks one and asks "aur koi?". */
  async markAbsent(turn: Turn, siteId: string, workerId?: string) {
    const site = turn.sites.find((s) => String(s._id) === siteId);
    const t = LABOUR(turn);
    if (!site) return turn.reply(t.noSite);
    const workers = await this.labour.siteWorkers(site);
    const absent = new Set(this.tapAbsent(turn, siteId));
    if (workerId && workers.some((w) => String(w._id) === workerId)) absent.add(workerId);
    await this.dir.setAwaiting(turn.user.phone, 'HAAZRI', { siteId, dateKey: istDateKey(), absent: [...absent] }, 240);
    const left = workers.filter((w) => !absent.has(String(w._id)));
    if (!workerId) {
      if (!left.length) return this.tapDone(turn, siteId);
      const rows = left.map((w) => ({ id: `haazri_off:${site._id}:${w._id}`, title: w.name, description: w.kind }));
      return turn.reply(choose(t.whoAbsent, rows, t.pickAbsent, 'Workers'));
    }
    const off = workers.filter((w) => absent.has(String(w._id))).map((w) => w.name);
    const buttons = [{ id: `haazri_done:${site._id}`, title: t.doneButton(left.length) }];
    if (left.length) buttons.unshift({ id: `haazri_off:${site._id}`, title: t.moreAbsentButton });
    return turn.reply({ kind: 'buttons', text: t.absentSoFar(off.join(', ')), buttons });
  }

  /** [Ho gaya]: everyone on the site's list except the ones marked absent. */
  async tapDone(turn: Turn, siteId: string) {
    if (!turn.sites.some((s) => String(s._id) === siteId)) return turn.reply(LABOUR(turn).noSite);
    return this.record(turn, { intent: 'ATTENDANCE', confidence: 1, attendance: { all: true } }, siteId, this.tapAbsent(turn, siteId));
  }

  /** Workers marked absent so far in this chat's haazri for the site. */
  private tapAbsent(turn: Turn, siteId: string): string[] {
    const a = turn.state.awaiting;
    return a?.type === 'HAAZRI' && a.data?.siteId === siteId && Array.isArray(a.data.absent) ? a.data.absent.map(String) : [];
  }

  async markAll(turn: Turn, siteId: string) {
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site) return turn.reply(LABOUR(turn).noSite);
    return this.record(turn, { intent: 'ATTENDANCE', confidence: 1, attendance: { all: true } }, siteId);
  }

  /** A live-location pin: attach to today's haazri of the active site. */
  async onLocation(turn: Turn) {
    const siteId = turn.state.awaiting?.type === 'HAAZRI' ? turn.state.awaiting.data?.siteId : turn.state.activeSiteId;
    const site = turn.sites.find((s) => String(s._id) === String(siteId)) ?? (turn.sites.length === 1 ? turn.sites[0] : undefined);
    if (!site || !turn.msg.location) return turn.reply(LABOUR(turn).locationNoHaazri);
    await this.attendance.setLocation(turn.company._id, site._id, istDateKey(), turn.msg.location, turn.user._id);
    return turn.reply(LABOUR(turn).locationSaved(site.name));
  }

  /* ───────── Hafta ───────── */

  async calc(companyId: Types.ObjectId, worker: Worker, period: QueryPeriod) {
    const { from, to } = periodRange(period);
    return this.labour.tally(companyId, worker, from, to);
  }

  async haftaOf(turn: Turn, workerId: string) {
    const worker = await this.workers.inCompany(turn.company._id, oid(workerId));
    if (!worker) return turn.reply(LABOUR(turn).noWorker);
    return this.hafta(turn, { intent: 'HAFTA', confidence: 1 }, worker);
  }

  async hafta(turn: Turn, interp: Interpretation, picked?: Worker) {
    const asked = interp.query?.name ?? interp.worker?.name ?? interp.person?.name;
    const all = picked ? [picked] : await this.workers.activeOf(turn.company._id);
    const worker = picked ?? (asked ? fuzzyPick(asked, all, (w) => [w.name]) : null);
    const t = LABOUR(turn);
    if (!worker) {
      if (!all.length) return turn.reply(t.addWorkerFirst);
      const rows = all.map((w) => ({ id: `hafta_of:${w._id}`, title: w.name, description: t.workerRow(w.kind, inr(w.dailyRate)) }));
      const more = all.length > 10 ? t.moreWorkers(all.length - 10, all[10].name) : '';
      return turn.reply(choose(t.whoseHafta(more), rows, t.pickWorker, 'Workers'));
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
    const range = c.from ? `${day(c.from)} – ${day(c.to ? new Date(c.to.getTime() - 1) : new Date())}` : QUERY(turn).period[period];
    const text =
      t.haftaHead(worker.name, worker.kind, range) +
      t.haftaDays(c.days, inr(worker.dailyRate), inr(c.gross)) +
      t.haftaKharchi(inr(c.kharchi), c.kharchiCount ? ` (${c.kharchiCount})` : '') +
      (c.settled ? t.haftaSettled(inr(c.settled)) : '') +
      t.haftaNet(inr(c.net));
    if (c.net <= 0) return turn.reply(text);
    return turn.reply({
      kind: 'buttons',
      text,
      buttons: [{ id: `hafta_pay:${worker._id}:${Math.round(c.net)}`, title: t.paidButton(inr(Math.round(c.net))) }],
    });
  }

  /** [₹X diye]: the hafta was paid in cash; book it so the next hafta starts clean. */
  async pay(turn: Turn, workerId: string, amount: number) {
    const worker = await this.workers.inCompany(turn.company._id, oid(workerId));
    const t = LABOUR(turn);
    if (!worker || !(amount > 0)) return turn.reply(t.noWorker);
    const siteId = worker.siteId ?? turn.sites[0]?._id;
    if (!siteId) return turn.reply(t.noSite);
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
      text: t.paid(worker.name, inr(amount)),
      buttons: [{ id: `undo:${groupId}`, title: t.undo }],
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

/** [Sab aaye (N)] [Kuch nahi aaye]: the two taps that replace typing names. */
function haazriButtons(site: Site, count: number, lang: Lang) {
  const t = LABOUR(lang);
  return [
    { id: `haazri_all:${site._id}`, title: t.allCame(count) },
    { id: `haazri_off:${site._id}`, title: t.someDidNot },
  ];
}
