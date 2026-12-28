import { Injectable } from '@nestjs/common';
import { DEFAULT_LANG, Lang, langOf } from '../common/i18n';
import { Interpretation, Role } from '../common/types';
import { extractName, isGreeting, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { siteList, Turn } from './turn';
import { MENU_BUTTON } from './menu';
import { FlowHandler, FlowRoutes, IntentRoute } from './flow-registry';
import { CompanyRepository } from '../repositories';
import { ADMIN } from './text/admin.text';
import { ReportService } from './report.service';

/** "I am the supervisor", "mai hi hu", "site khud dekhta hu": the owner runs the site themself. */
const SELF_SUPERVISOR: RegExp[] = [
  /\b(i am|i'm|im|i will be|myself)\b.*\b(the )?(supervisor|site in-?charge|site engineer)\b/i,
  /\b(main|mai|mein|me|mi)\b.*\b(supervisor)\b.*\b(hu+|hoon|hun|hi|khud)\b/i,
  /\b(supervisor)\b.*\b(main|mai|mein|me)\s+(hi|khud)\b/i,
  /^\s*(main|mai|mein|me)\s+(hi|khud)\s+(hu+|hoon|hun)\b/i,
  /\bkhud\s+(hi\s+)?(site\s+)?(dekh|sambhal|handle)\w*/i,
  /\b(koi|no)\s+supervisor\s+(nahi|nhi|nahin|nai)\b|\bsupervisor\s+(nahi|nhi|nahin)\s+(hai|he|h)\b/i,
];
export function isSelfSupervisor(text: string): boolean {
  const t = (text ?? '').trim();
  return !!t && t.length <= 80 && !/\d{6,}/.test(t) && SELF_SUPERVISOR.some((r) => r.test(t));
}

/** Words that say what a new contact is; without one, "Raj 8737836035" gets asked about. */
const ROLE_WORD = /\b(dealer|supplier|vendor|dukaan|dukan|shop|traders?|hardware|store|supervisor|engineer|munshi|incharge|in-charge|site wala)\b/i;

/** Help texts in Hinglish (the default); helpText() gives them in either language. */
export const OWNER_HELP = ADMIN('hinglish').ownerHelp;
export const SUPERVISOR_HELP = ADMIN('hinglish').supervisorHelp;
/** Trades are outside the customer's firm: always Hinglish. */
export const TRADE_HELP = ADMIN('hinglish').tradeHelp;
export const GROUP_HELP = ADMIN('hinglish').groupHelp;
/** First message after signup: just the three things to try. Everything else is under "Help". */
export const OWNER_WELCOME = ADMIN('hinglish').ownerWelcome;

/** The role's full help text in this language. */
export function helpText(role: Role, lang: Lang = DEFAULT_LANG): string {
  const t = ADMIN(lang);
  return role === 'OWNER' ? t.ownerHelp : t.supervisorHelp;
}

export const TRADE_TYPES = ['Plumber', 'Electrician', 'Tile/Marble', 'POP/Paint', 'Carpenter', 'Fabricator', 'Shuttering', 'Labour Thekedar', 'Other'];

/** Owner self-onboarding and admin commands (sites, supervisors, dealers). */
@Injectable()
export class AdminFlow implements FlowHandler {
  constructor(
    private readonly companyRepo: CompanyRepository,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
    private readonly report: ReportService,
  ) {}

  routes(): FlowRoutes {
    const addPerson =
      (add: (t: Turn, i: Interpretation) => Promise<unknown>): IntentRoute =>
      (turn, interp) => {
        // A bare "Raj 8737836035" doesn't say who Raj is: ask instead of guessing.
        if (turn.user.role === 'OWNER' && interp.person?.name && interp.person.phone && !ROLE_WORD.test(turn.msg.text ?? '')) {
          return this.askRole(turn, interp.person.name, interp.person.phone);
        }
        return add(turn, interp);
      };
    return {
      intents: {
        ADD_SITE: (t, i) => this.addSite(t, i),
        ADD_SUPERVISOR: addPerson((t, i) => this.addSupervisor(t, i)),
        ADD_DEALER: addPerson((t, i) => this.addDealer(t, i)),
        LIST_SITES: (t) => this.listSites(t),
      },
      buttons: {
        owner_self: (t) => this.ownerIsSupervisor(t),
        add_as: (t, [kind, name, phone]) => (kind === 'NONE' || !name || !phone ? t.reply(ADMIN(t).notAdded) : this.onRole(t, kind, name, phone)),
        add_trade: (t, _args, id) => this.onTradeType(t, id.slice('add_trade:'.length)),
        add_site_for: (t, [site]) => this.onPersonSite(t, site),
      },
      replies: {
        ONBOARD_SITE: async (turn, _a, ctx) => {
          if (!ctx.text || turn.media) return false;
          await this.onboardSite(turn, ctx.text);
          return true;
        },
        // After [Nayi site]: the next short text is the name ("Sector 57").
        SITE_NAME: async (turn, _a, ctx) => {
          await this.dir.setAwaiting(turn.user.phone, null);
          if (ctx.isSkip || !ctx.text || turn.media || ctx.text.length > 60 || isGreeting(ctx.text)) return ctx.isSkip;
          await this.addSite(turn, { intent: 'ADD_SITE', confidence: 1, newSiteName: extractName(ctx.text) });
          return true;
        },
      },
    };
  }

  /* ───────── Unknown number → owner onboarding ───────── */
  async onboarding(phone: string, text: string | undefined, awaiting: { type: string; data?: any } | null | undefined) {
    const say = (t: string) => this.messaging.send(phone, { kind: 'text', text: t });
    // No user yet, so no language choice: onboarding is in Hinglish (the default).
    const t = ADMIN('hinglish');
    const clean = (text ?? '').trim();
    switch (awaiting?.type) {
      case 'ONBOARD_COMPANY':
        // "Hi" again is a greeting, not the firm's name (it ended up on every summary PDF).
        if (clean.length < 2 || isGreeting(clean)) return say(t.askCompany);
        const companyName = extractName(clean);
        await this.dir.setAwaiting(phone, 'ONBOARD_NAME', { company: companyName }, 60);
        return say(t.askName(companyName));
      case 'ONBOARD_NAME': {
        if (clean.length < 2 || isGreeting(clean)) return say(t.askOwnName);
        const { company, owner } = await this.dir.createCompany(phone, extractName(clean), awaiting.data.company);
        await this.dir.setAwaiting(phone, 'ONBOARD_SITE', { companyId: String(company.id) }, 60);
        return say(t.accountCreated(owner.name));
      }
      default:
        await this.dir.setAwaiting(phone, 'ONBOARD_COMPANY', {}, 60);
        return say(t.namaste);
    }
  }

  async onboardSite(turn: Turn, text: string) {
    await this.dir.setAwaiting(turn.user.phone, null);
    const { site } = await this.dir.addSite(turn.company.id, extractName(text));
    await this.dir.setActiveSite(turn.user.phone, site.id);
    const t = ADMIN(turn);
    await turn.reply(t.firstSiteAdded(site.name, t.ownerWelcome));
    await turn.reply(t.sampleSummary(this.report.text(this.report.sample(turn.company.name, site.name), turn.lang)));
    await turn.reply({
      kind: 'buttons',
      text: t.whoRunsSite,
      buttons: [{ id: 'tip:people', title: t.hasSupervisor }, { id: 'owner_self', title: t.myself }, MENU_BUTTON],
    });
  }

  groupHelp(turn: Turn) {
    const site = turn.group?.siteId ? turn.sites.find((s) => String(s.id) === String(turn.group!.siteId)) : null;
    const t = ADMIN(turn);
    return turn.reply(site ? `${t.groupHelp}\n${t.groupSite(site.name)}` : t.groupHelp);
  }

  async listSites(turn: Turn) {
    const t = ADMIN(turn);
    if (!turn.sites.length) return turn.reply(t.noSites);
    const active = String(turn.state.activeSiteId ?? '');
    await turn.reply(`${t.sitesHead}\n${turn.sites.map((s) => `• ${s.name}${String(s.id) === active ? t.activeTag : ''}`).join('\n')}`);
  }

  async addSite(turn: Turn, interp: Interpretation) {
    const t = ADMIN(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerAddsSite);
    const name = interp.newSiteName?.trim();
    if (!name) {
      await this.dir.setAwaiting(turn.user.phone, 'SITE_NAME', {}, 15);
      return turn.reply(t.askSiteName);
    }
    const { site, created } = await this.dir.addSite(turn.company.id, name);
    await turn.reply(created ? t.siteAdded(site.name) : t.siteExists(site.name));
  }

  /** Small contractors watch the site themselves: the owner becomes their own supervisor. */
  async ownerIsSupervisor(turn: Turn) {
    await this.companyRepo.setOwnerOnSite(turn.company.id);
    if (turn.sites.length === 1) await this.dir.setActiveSite(turn.user.phone, turn.sites[0].id);
    await turn.reply(ADMIN(turn).ownerIsSupervisor(turn.user.name));
  }

  async addSupervisor(turn: Turn, interp: Interpretation) {
    const t = ADMIN(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerAddsSupervisor);
    if (isSelfSupervisor(turn.msg.text ?? '') && !interp.person?.phone) return this.ownerIsSupervisor(turn);
    const p = interp.person;
    if (!p?.name || !p.phone || p.phone.replace(/\D/g, '').length < 10) return turn.reply(t.shareContact);
    const sites = interp.siteName
      ? interp.siteName
          .split(/,|\band\b|\baur\b|&/)
          .map((n) => this.dir.matchSite(n, turn.sites))
          .filter((s): s is NonNullable<typeof s> => !!s)
      : turn.sites.length === 1
        ? [turn.sites[0]]
        : [];
    if (!sites.length) {
      if (!turn.sites.length) return turn.reply(t.addSiteFirstMenu);
      return this.pickSiteFor(turn, { role: 'SUPERVISOR', name: titleCase(p.name), phone: p.phone.replace(/\D/g, '') });
    }
    try {
      const { user, created } = await this.dir.addSupervisor(
        turn.company.id,
        p.name,
        p.phone,
        sites.map((s) => s.id),
      );
      const siteNames = sites.map((s) => s.name).join(', ');
      await turn.reply(t.supervisorAdded(user.name, user.phone, created ? t.added : t.updated, siteNames));
      if (sites.length === 1) await this.dir.setActiveSite(user.phone, sites[0].id);
      // A new supervisor has no language of their own yet: the company's default.
      const lang = langOf(null, turn.company);
      const welcome = ADMIN(lang).supervisorWelcome(user.name, turn.user.name, turn.company.name, siteNames, helpText('SUPERVISOR', lang));
      await this.messaging.sendProactive(
        user.phone,
        { kind: 'text', text: welcome },
        {
          kind: 'template',
          name: 'octo_welcome_supervisor',
          language: 'hi',
          params: [user.name, turn.user.name, turn.company.name, siteNames],
          preview: welcome,
          buttons: [{ id: 'help', title: 'Kaise use karein' }],
        },
      );
    } catch (e) {
      await turn.reply(`❌ ${e.message}`);
    }
  }

  async addDealer(turn: Turn, interp: Interpretation) {
    const t = ADMIN(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerAddsDealer);
    const p = interp.person;
    if (!p?.name || !p.phone) return turn.reply(t.shareContact);
    const { dealer, created } = await this.dir.upsertDealer(turn.company.id, titleCase(p.name), p.phone);
    await turn.reply(t.dealerAdded(dealer.name, dealer.phone, created ? t.added : t.updated));
    if (created && dealer.phone) {
      const welcome = ADMIN('hinglish').dealerWelcome(dealer.name, turn.company.name, turn.user.name);
      await this.messaging.sendProactive(
        dealer.phone,
        { kind: 'text', text: welcome },
        {
          kind: 'template',
          name: 'octo_welcome_dealer',
          language: 'hi',
          params: [dealer.name, turn.company.name, turn.user.name],
          preview: welcome,
        },
      );
    }
  }

  /* ───────── 1-tap role mapping (contact card or "Raj 98…") ───────── */

  /** Owner shared a contact: one tap decides who they are. */
  askRole(turn: Turn, name: string, phone: string) {
    const n = titleCase(name.replace(/[:]/g, ' ').trim() || 'Contact').slice(0, 40);
    const p = phone.replace(/\D/g, '');
    const t = ADMIN(turn);
    return turn.reply({
      kind: 'buttons',
      text: t.askRole(n, p),
      buttons: [
        { id: `add_as:SUPERVISOR:${n}:${p}`, title: t.roleSupervisor },
        { id: `add_as:TRADE:${n}:${p}`, title: t.roleTrade },
        { id: `add_as:DEALER:${n}:${p}`, title: t.roleDealer },
      ],
    });
  }

  /** Role tapped. Dealers are added at once; supervisors and trades may need a site / trade. */
  async onRole(turn: Turn, role: string, name: string, phone: string) {
    const t = ADMIN(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerOnly);
    const person = { name, phone };
    if (role === 'DEALER') return this.addDealer(turn, { intent: 'ADD_DEALER', confidence: 1, person });
    if (role === 'TRADE') {
      await this.dir.setAwaiting(turn.user.phone, 'ADD_PERSON', { role, name, phone }, 30);
      return turn.reply({
        kind: 'list',
        text: t.askTrade(name),
        buttonLabel: t.pickTrade,
        sections: [{ title: 'Trade', rows: TRADE_TYPES.map((x) => ({ id: `add_trade:${x}`, title: x })) }],
      });
    }
    return this.pickSiteFor(turn, { role: 'SUPERVISOR', name, phone });
  }

  async onTradeType(turn: Turn, trade: string) {
    const a = turn.state.awaiting?.type === 'ADD_PERSON' ? turn.state.awaiting.data : null;
    if (!a) return turn.reply(ADMIN(turn).optionStale);
    return this.pickSiteFor(turn, { ...a, trade });
  }

  private async pickSiteFor(turn: Turn, a: { role: string; name: string; phone: string; trade?: string }): Promise<unknown> {
    if (turn.sites.length <= 1)
      return this.finishPerson(
        turn,
        a,
        turn.sites.map((s) => s.id),
      );
    await this.dir.setAwaiting(turn.user.phone, 'ADD_PERSON', a, 30);
    const t = ADMIN(turn);
    const msg = siteList(t.whichSite(a.name), turn.sites, 'add_site_for', turn.lang);
    if (msg.kind === 'buttons' && msg.buttons.length < 3) msg.buttons.push({ id: 'add_site_for:ALL', title: t.allSites });
    if (msg.kind === 'list') msg.sections[0].rows.unshift({ id: 'add_site_for:ALL', title: t.allSites });
    return turn.reply(msg);
  }

  async onPersonSite(turn: Turn, siteId: string) {
    const a = turn.state.awaiting?.type === 'ADD_PERSON' ? turn.state.awaiting.data : null;
    if (!a) return turn.reply(ADMIN(turn).optionStale);
    const ids = siteId === 'ALL' ? turn.sites.map((s) => s.id) : [siteId];
    return this.finishPerson(turn, a, ids);
  }

  private async finishPerson(turn: Turn, a: { role: string; name: string; phone: string; trade?: string }, siteIds: string[]): Promise<unknown> {
    await this.dir.setAwaiting(turn.user.phone, null);
    const siteNames = turn.sites.filter((s) => siteIds.some((id) => String(id) === String(s.id))).map((s) => s.name);
    if (a.role === 'SUPERVISOR') {
      if (!siteIds.length) return turn.reply(ADMIN(turn).addSiteFirst);
      return this.addSupervisor(turn, { intent: 'ADD_SUPERVISOR', confidence: 1, person: { name: a.name, phone: a.phone }, siteName: siteNames.join(', ') });
    }
    try {
      const { trade, created } = await this.dir.addTrade(turn.company.id, a.name, a.phone, a.trade ?? 'Subcon', siteIds);
      const t = ADMIN(turn);
      await turn.reply(t.tradeAdded(trade.name, trade.trade, created ? t.added : t.updated, siteNames.join(', ')));
      // Trades are outside the customer's firm: their welcome is in Hinglish.
      const welcome = ADMIN('hinglish').tradeWelcome(trade.name, turn.user.name, turn.company.name, trade.trade, TRADE_HELP);
      await this.messaging.sendProactive(
        trade.phone,
        { kind: 'text', text: welcome },
        {
          kind: 'template',
          name: 'octo_welcome_trade',
          language: 'hi',
          params: [trade.name, turn.user.name, turn.company.name, trade.trade],
          preview: welcome,
        },
      );
    } catch (e) {
      await turn.reply(`❌ ${e.message}`);
    }
  }
}
