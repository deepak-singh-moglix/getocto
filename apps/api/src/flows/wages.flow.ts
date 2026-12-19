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
    if (!sheet.lines.length) {
      const any = (await this.labourService.siteWorkers(res.site)).length;
      return turn.reply(
        any
          ? sheetText(res.site.name, week, [], 'OPEN', { running: sheet.running })
          : `${res.site.name} par koi worker nahi hai. Rate ke saath add karein: "Raju mistri 900 roz", phir haazri lagegi.`,
      );
    }
    return turn.reply(sheetMessage(sheet, turn.user.role, sheetText(res.site.name, week, sheet.lines, sheet.status, { running: sheet.running })));
  }

  private async act(turn: Turn, siteId: string, weekTo: string, what: 'approve' | 'pay' | 'ask') {
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site || !/^\d{4}-\d{2}-\d{2}$/.test(weekTo ?? '')) return turn.reply('Ye hafta sheet ab nahi mili.');
    const week = this.wages.week(turn.company, weekTo);
    try {
      if (what === 'approve') {
        const r = await this.wages.approve(turn.user, site, week);
        if (r.status === 'PAID') return turn.reply('Ye hafta pehle hi de diya gaya hai.');
        const told =
          'told' in r && r.told.length
            ? ` ${r.told.join(', ')} ko bhej diya, wo dekar batayenge.`
            : ' Is site par koi supervisor nahi, aap khud de kar "Maine de diya" dabayein.';
        return turn.reply(sheetMessage(r, turn.user.role, `✅ ${site.name} ka hafta approve: ${inr(total(r.lines))}.${told}`));
      }
      if (what === 'ask') {
        const sheet = await this.wages.load(site, week);
        if (sheet.status !== 'OPEN') return turn.reply(sheetMessage(sheet, turn.user.role, sheetText(site.name, week, sheet.lines, sheet.status)));
        const owner = await this.dir.owner(turn.company._id);
        if (!owner) return turn.reply('Malik ka number nahi mila.');
        await this.wages.send(owner, sheet, `${turn.user.name} ne approve ke liye bheja, kul ${inr(total(sheet.lines))}`);
        return turn.reply('📤 Malik ko approve ke liye bhej diya. Approve hote hi yahan batayenge.');
      }
      const r = await this.wages.pay(turn.user, site, week);
      if (!r.groupId) return turn.reply('Ye hafta pehle hi de diya gaya hai.');
      await this.dir.setLastAction(turn.user.phone, 'LEDGER', r.groupId);
      const from = turn.user.role === 'SUPERVISOR' ? ' aapke site cash se' : '';
      const names = r.sheet.lines
        .filter((l) => l.net > 0)
        .map((l) => `${l.name} ${inr(l.net)}`)
        .join(', ');
      return turn.reply({
        kind: 'buttons',
        text: `✅ ${site.name} ka hafta ${inr(r.amount)}${from} diya, Labour mein save: ${names}.`,
        buttons: [{ id: `undo:${r.groupId}`, title: 'Undo' }],
      });
    } catch (e) {
      if (e instanceof HttpException) return turn.reply(`⚠️ ${e.message}`);
      throw e;
    }
  }
}
