import { HttpException, Injectable } from '@nestjs/common';
import { Interpretation } from '../common/types';
import { fuzzyPick, inr, normName } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { LabourFlow } from './labour.flow';
import { LabourService } from './labour.service';
import { SiteResolver } from './site.resolver';
import { Turn } from './turn';
import { previousWeek, sheetText, total } from './wages';
import { WagesService } from './wages.service';
import { sheetMessage } from './wages.service.impl';
import { WorkerRepository } from '../repositories';
import { WAGES } from './text/wages.text';

/** Words that ask for the whole site's sheet, not one worker. */
const SHEET_WORDS = new Set(['sheet', 'sab', 'sabka', 'sabki', 'sabhi', 'saare', 'sare', 'list', 'site', 'all', 'puri', 'poori']);

/**
 * Flow 10b: the weekly hafta sheet. "hafta sheet" / "Jhatikara hafta" / the pay-day message:
 * every worker's days × rate − advances. Owner approves, the supervisor pays everyone in one tap.
 * "Raju mistri hafta" (one worker) stays with the labour flow.
 */
@Injectable()
export class WagesFlow implements FlowHandler {
  constructor(
    private readonly workers: WorkerRepository,
    private readonly wages: WagesService,
    private readonly labour: LabourFlow,
    private readonly labourService: LabourService,
    private readonly sites: SiteResolver,
    private readonly dir: DirectoryService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: {
        HAFTA: (t, i, site) => this.hafta(t, i, site),
      },
      buttons: {
        wage_ok: (t, [site, week]) => this.act(t, site, week, 'approve'),
        wage_pay: (t, [site, week]) => this.act(t, site, week, 'pay'),
        wage_ask: (t, [site, week]) => this.act(t, site, week, 'ask'),
      },
    };
  }

  async hafta(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const asked = interp.query?.name ?? interp.worker?.name ?? interp.person?.name ?? null;
    const words = asked
      ? normName(asked)
          .split(' ')
          .filter((w) => !SHEET_WORDS.has(w))
      : [];
    const isSite = !!asked && turn.sites.some((s) => normName(s.name) === normName(asked));
    if (words.length && !isSite) {
      const workers = await this.workers.activeOf(turn.company._id);
      if (fuzzyPick(words.join(' '), workers, (w) => [w.name])) return this.labour.hafta(turn, interp);
    }
    const res = await this.sites.resolve(turn, isSite ? { ...interp, siteName: asked } : interp, forcedSiteId);
    if (!res) return;
    let week = this.wages.week(turn.company);
    if (interp.query?.period === 'LAST_WEEK') week = previousWeek(week);
    const sheet = await this.wages.load(res.site, week);
    const opts = { running: sheet.running, lang: turn.lang };
    if (!sheet.lines.length) {
      const any = (await this.labourService.siteWorkers(res.site)).length;
      return turn.reply(any ? sheetText(res.site.name, week, [], 'OPEN', opts) : WAGES(turn).noWorkers(res.site.name));
    }
    return turn.reply(sheetMessage(sheet, turn.user.role, sheetText(res.site.name, week, sheet.lines, sheet.status, opts), turn.lang));
  }

  private async act(turn: Turn, siteId: string, weekTo: string, what: 'approve' | 'pay' | 'ask') {
    const t = WAGES(turn);
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site || !/^\d{4}-\d{2}-\d{2}$/.test(weekTo ?? '')) return turn.reply(t.sheetGone);
    const week = this.wages.week(turn.company, weekTo);
    try {
      if (what === 'approve') {
        const r = await this.wages.approve(turn.user, site, week);
        if (r.status === 'PAID') return turn.reply(t.alreadyPaid);
        const told = 'told' in r && r.told.length ? t.toldSups(r.told.join(', ')) : t.noSup;
        return turn.reply(sheetMessage(r, turn.user.role, t.approved(site.name, inr(total(r.lines)), told), turn.lang));
      }
      if (what === 'ask') {
        const sheet = await this.wages.load(site, week);
        if (sheet.status !== 'OPEN') {
          return turn.reply(sheetMessage(sheet, turn.user.role, sheetText(site.name, week, sheet.lines, sheet.status, { lang: turn.lang }), turn.lang));
        }
        const owner = await this.dir.owner(turn.company._id);
        if (!owner) return turn.reply(t.noOwner);
        await this.wages.send(owner, sheet, (lang) => WAGES(lang).sentForApproval(turn.user.name, inr(total(sheet.lines))));
        return turn.reply(t.sentToOwner);
      }
      const r = await this.wages.pay(turn.user, site, week, turn.lang);
      if (!r.groupId) return turn.reply(t.alreadyPaid);
      await this.dir.setLastAction(turn.user.phone, 'LEDGER', r.groupId);
      const from = turn.user.role === 'SUPERVISOR' ? t.fromSiteCash : '';
      const names = r.sheet.lines
        .filter((l) => l.net > 0)
        .map((l) => `${l.name} ${inr(l.net)}`)
        .join(', ');
      return turn.reply({
        kind: 'buttons',
        text: t.paid(site.name, inr(r.amount), from, names),
        buttons: [{ id: `undo:${r.groupId}`, title: t.undo }],
      });
    } catch (e) {
      if (e instanceof HttpException) return turn.reply(`⚠️ ${e.message}`);
      throw e;
    }
  }
}
