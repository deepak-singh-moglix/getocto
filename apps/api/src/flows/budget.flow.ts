import { Injectable } from '@nestjs/common';
import type { BudgetView } from '@octo/shared';
import { CATEGORY_LABEL, Interpretation } from '../common/types';
import { inr, istDateLabel } from '../common/util';
import { Wire } from '../common/wire';
import { Site } from '../schemas';
import { BudgetKey } from './budget';
import { BudgetService } from './budget.service';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { SiteResolver } from './site.resolver';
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
    if (turn.user.role !== 'OWNER') return turn.reply('Budget sirf Malik set kar sakte hain.');
    const b = interp.budget;
    const remove = !!b?.remove || b?.amount === 0;
    if (!remove && !(b?.amount && b.amount > 0))
      return turn.reply('Budget kitna rakhein? Jaise: "Jhatikara budget 50 lakh" ya "Jhatikara cement budget 8 lakh".');
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const key: BudgetKey = b?.category && b.category !== 'PERSONAL' ? b.category : 'TOTAL';
    const name = key === 'TOTAL' ? 'budget' : `${CATEGORY_LABEL[key]} budget`;
    const view = await this.budgets.setLine(res.site, key, remove ? null : b!.amount!);
    const head = remove ? `🗑️ ${res.site.name} ka ${name} hata diya.` : `✅ ${res.site.name} ka ${name} ${inr(b!.amount!)} set.`;
    await turn.reply(view ? `${head}\n\n${statusText(res.site.name, view)}` : `${head} Ab is site par koi budget nahi hai.`);
  }

  async status(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    if (turn.user.role !== 'OWNER') return turn.reply('Budget sirf Malik dekh sakte hain.');
    const named = forcedSiteId || interp.siteName || turn.sites.length === 1;
    if (!named) return this.everySite(turn);
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const view = await this.budgets.view(res.site);
    await turn.reply(view ? statusText(res.site.name, view) : `${res.site.name} ka koi budget set nahi hai. Set karein: "${res.site.name} budget 50 lakh".`);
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
    if (!rows.length) return turn.reply('Abhi kisi site ka budget set nahi hai. Set karein: "Jhatikara budget 50 lakh" ya "Jhatikara cement budget 8 lakh".');
    const rest = none.length ? `\n\nBina budget: ${none.map((s) => s.name).join(', ')}` : '';
    await turn.reply(`💰 *Site budgets*\n${rows.join('\n')}${rest}\n\nEk site ki detail: "${turn.sites[0].name} budget"`);
  }
}

const mark = (pct: number) => (pct >= 100 ? '🚨 ' : pct >= 80 ? '⚠️ ' : '• ');

/** Budget vs spend, line by line, and when the total (or first line) runs out. */
export function statusText(site: string, v: Wire<BudgetView>): string {
  const lines = v.lines.map(
    (l) => `${mark(l.pct)}${l.label}: ${inr(l.spent)} / ${inr(l.budget)} (${l.pct}%) · ${l.left >= 0 ? `${inr(l.left)} bacha` : `${inr(-l.left)} zyada`}`,
  );
  const head = v.lines[0];
  const p = head?.projection;
  let speed = '';
  if (p && head.left > 0 && p.daysLeft)
    speed = `\n\nSpeed: ${inr(p.perDay)}/din (pichhle ${v.recentDays} din). Is hisaab se ${head.key === 'TOTAL' ? 'budget' : `${head.label} budget`} ~${p.daysLeft} din mein khatam${p.runsOutOn ? ` (${istDateLabel(String(p.runsOutOn))})` : ''}.`;
  else if (p && head.left > 0 && p.perDay === 0) speed = `\n\nPichhle ${v.recentDays} din mein koi kharcha nahi.`;
  return `💰 *${site} budget*\n${lines.join('\n')}${speed}`;
}
