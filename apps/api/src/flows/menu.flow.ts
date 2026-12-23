import { Injectable } from '@nestjs/common';
import { Interpretation } from '../common/types';
import { helpText } from './admin.flow';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { menuMessage, SITE_ACTIONS, tipText } from './menu';
import { MENU } from './text/menu.text';
import { siteList, Turn } from './turn';

/**
 * The tap menu: "hi", "help", "menu" and the [Menu] / [Help] buttons all open it. Its rows are
 * button ids (menu.ts), so opening a flow from the menu is the same as tapping that flow's button.
 */
@Injectable()
export class MenuFlow implements FlowHandler {
  routes(): FlowRoutes {
    return {
      intents: { HELP: (t, i) => this.menu(t, i) },
      buttons: {
        menu: (t) => this.menu(t),
        help: (t) => this.menu(t),
        help_all: (t) => t.reply(helpText(t.user.role, t.lang)),
        tip: (t, [key]) => t.reply(tipText(key, t.lang) ?? MENU(t).invalidOption),
        at_site: (t, [action]) => this.atSite(t, action),
      },
    };
  }

  /** The role's menu. The model's own greeting ("Namaste Sunil ji!") goes on top when it wrote one. */
  menu(turn: Turn, interp?: Interpretation) {
    const lead = interp?.reply && interp.engine !== 'heuristic' && interp.engine !== 'tap' ? `${interp.reply}\n\n` : '';
    return turn.reply(menuMessage(turn.user.role, `${lead}${MENU(turn).lead}`, turn.lang));
  }

  /** A row for one site's step (haazri, kaam update): the active site, the only site, or a pick. */
  async atSite(turn: Turn, action: string) {
    const t = MENU(turn);
    if (!SITE_ACTIONS.has(action)) return turn.reply(t.invalidOption);
    if (!turn.sites.length) return turn.reply(t.noSite);
    const active = turn.sites.find((s) => String(s._id) === String(turn.state.activeSiteId ?? ''));
    const site = active ?? (turn.sites.length === 1 ? turn.sites[0] : null);
    if (site) return turn.press(`${action}:${site._id}`);
    return turn.reply(siteList(t.whichSite, turn.sites, action, turn.lang));
  }
}
