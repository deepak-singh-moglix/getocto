import { Injectable } from '@nestjs/common';
import type { BudgetView } from '@octo/shared';
import { DEFAULT_LANG, Lang } from '../common/i18n';
import { CATEGORY_LABEL, Interpretation } from '../common/types';
import { inr, istDateLabel } from '../common/util';
import { Wire } from '../common/wire';
import { Site } from '../schemas';
import { BudgetKey } from './budget';
import { BudgetService } from './budget.service';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { SiteResolver } from './site.resolver';
import { BUDGET } from './text/budget.text';
import { Turn } from './turn';

/**
 * Site budgets on WhatsApp (owner only):
 *  - "Jhatikara ka budget 50 lakh" / "Jhatikara cement budget 8 lakh" sets a line;
 *    "material budget hatao" removes it;
 *  - "budget kitna bacha" / "Jhatikara budget" shows budget vs spend and when it runs out.
 * Alerts at 80% and 100% come from BudgetService on every ledger change.
 */
@Injectable()
export class BudgetFlow implements FlowHandler {
  constructor(
    private readonly budgets: BudgetService,
    private readonly sites: SiteResolver,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: {
        BUDGET_SET: (t, i, site) => this.set(t, i, site),
        BUDGET_STATUS: (t, i, site) => this.status(t, i, site),
      },
      buttons: { budget_view: (t, [siteId]) => this.status(t, { intent: 'BUDGET_STATUS', confidence: 1, engine: 'button' }, siteId) },
    };
  }

  async set(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const t = BUDGET(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerSets);
    const b = interp.budget;
    const remove = !!b?.remove || b?.amount === 0;
    if (!remove && !(b?.amount && b.amount > 0)) return turn.reply(t.askAmount);
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const key: BudgetKey = b?.category && b.category !== 'PERSONAL' ? b.category : 'TOTAL';
    const name = key === 'TOTAL' ? 'budget' : `${CATEGORY_LABEL[key]} budget`;
    const view = await this.budgets.setLine(res.site, key, remove ? null : b!.amount!);
    const head = remove ? t.removed(res.site.name, name) : t.set(res.site.name, name, inr(b!.amount!));
    await turn.reply(view ? `${head}\n\n${statusText(res.site.name, view, turn.lang)}` : `${head}${t.noneLeft}`);
  }

  async status(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const t = BUDGET(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerViews);
    const named = forcedSiteId || interp.siteName || turn.sites.length === 1;
    if (!named) return this.everySite(turn);
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const view = await this.budgets.view(res.site);
    await turn.reply(view ? statusText(res.site.name, view, turn.lang) : t.noneForSite(res.site.name));
  }

  /** "budget kitna bacha" with several sites: one line per site. */
  private async everySite(turn: Turn) {
    const rows: string[] = [];
    const none: Site[] = [];
    for (const s of turn.sites) {
      const v = await this.budgets.view(s);
      const l = v?.lines[0];
      if (!l) none.push(s);
      else rows.push(`${mark(l.pct)}${s.name}: ${inr(l.spent)} / ${inr(l.budget)} (${l.pct}%)${l.key === 'TOTAL' ? '' : ` · ${l.label}`}`);
    }
    const t = BUDGET(turn);
    if (!rows.length) return turn.reply(t.noneAnySite);
    const rest = none.length ? t.withoutBudget(none.map((s) => s.name).join(', ')) : '';
    await turn.reply(t.everySite(rows.join('\n'), rest, turn.sites[0].name));
  }
}

const mark = (pct: number) => (pct >= 100 ? '🚨 ' : pct >= 80 ? '⚠️ ' : '• ');

/** Budget vs spend, line by line, and when the total (or first line) runs out. */
export function statusText(site: string, v: Wire<BudgetView>, lang: Lang = DEFAULT_LANG): string {
  const t = BUDGET(lang);
  const lines = v.lines.map(
    (l) => `${mark(l.pct)}${l.label}: ${inr(l.spent)} / ${inr(l.budget)} (${l.pct}%) · ${l.left >= 0 ? t.left(inr(l.left)) : t.over(inr(-l.left))}`,
  );
  const head = v.lines[0];
  const p = head?.projection;
  let speed = '';
  if (p && head.left > 0 && p.daysLeft)
    speed = t.speed(
      inr(p.perDay),
      v.recentDays,
      head.key === 'TOTAL' ? 'budget' : `${head.label} budget`,
      p.daysLeft,
      p.runsOutOn ? istDateLabel(String(p.runsOutOn)) : '',
    );
  else if (p && head.left > 0 && p.perDay === 0) speed = t.noSpend(v.recentDays);
  return `${t.statusHead(site)}\n${lines.join('\n')}${speed}`;
}
