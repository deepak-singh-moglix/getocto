import { Injectable } from '@nestjs/common';
import { Interpretation } from '../common/types';
import { OWNER_HELP, SUPERVISOR_HELP } from './admin.flow';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { menuMessage, SITE_ACTIONS, TIPS } from './menu';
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
        help_all: (t) => t.reply(t.user.role === 'OWNER' ? OWNER_HELP : SUPERVISOR_HELP),
        tip: (t, [key]) => t.reply(TIPS[key] ?? 'Ye option ab valid nahi hai.'),
        at_site: (t, [action]) => this.atSite(t, action),
      },
    };
  }

  /** The role's menu. The model's own greeting ("Namaste Sunil ji!") goes on top when it wrote one. */
  menu(turn: Turn, interp?: Interpretation) {
    const lead = interp?.reply && interp.engine !== 'heuristic' && interp.engine !== 'tap' ? `${interp.reply}\n\n` : '';
    return turn.reply(menuMessage(turn.user.role, `${lead}Kya karna hai? 📋 Menu se chunein.\nYa seedha bolein, ya photo bhejein.`));
  }

  /** A row for one site's step (haazri, kaam update): the active site, the only site, or a pick. */
  async atSite(turn: Turn, action: string) {
    if (!SITE_ACTIONS.has(action)) return turn.reply('Ye option ab valid nahi hai.');
    if (!turn.sites.length) return turn.reply('Aap abhi kisi site par nahi hain. Malik se kahein aapko site par add karein.');
    const active = turn.sites.find((s) => String(s._id) === String(turn.state.activeSiteId ?? ''));
    const site = active ?? (turn.sites.length === 1 ? turn.sites[0] : null);
    if (site) return turn.press(`${action}:${site._id}`);
    return turn.reply(siteList('Kaunsi site?', turn.sites, action));
  }
}
