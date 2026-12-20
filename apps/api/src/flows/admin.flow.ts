import { Injectable } from '@nestjs/common';
import { Interpretation } from '../common/types';
import { extractName, isGreeting, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { oid, siteList, Turn } from './turn';
import { MENU_BUTTON } from './menu';
import { Types } from 'mongoose';
import { FlowHandler, FlowRoutes, IntentRoute } from './flow-registry';
import { CompanyRepository } from '../repositories';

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

export const OWNER_HELP = `🤖 *OCTO — aapka site munshi*
Bas WhatsApp par bolo ya bhejo:
• 💰 "Sunil ko 20000 diye Jhatikara ke liye" — imprest
• 🧾 UPI screenshot forward karo — auto capture
• 📊 "Report" / "Hisaab" — aaj ka summary PDF
• 💼 "Balance" — engineers ke paas kitna cash
• 🔎 "Ab tak Ramu ko kitne diye?" — kisi ko kul kitna gaya
• 🧷 "Pending" — untagged UPI payments
• 📦 "Stock" / "Cement kitna bacha" — site ka maal
• 🏗️ "add site Sector 57"
• 📇 Supervisor / dealer / thekedar jodna: unka contact share karo (📎 → Contact)
• ↩️ "Undo" · ✏️ "3000 nahi 3500 tha"`;

/** What to do instead of typing "add supervisor <naam> <number> <site>". */
const SHARE_CONTACT = '📇 Unka contact share karein (📎 → Contact), phir ek tap mein role aur site chunein.\nYa likhein: "add supervisor Sunil 9876543210"';

/** First message after signup: just the three things to try. Everything else is under "Help". */
export const OWNER_WELCOME = `Shuru karne ke liye bas 3 cheezein:
🎙️ Voice note bolo — "Aaj 5 beldar aaye 3000, 800 ka diesel"
📸 Bill ya UPI screenshot ki photo bhejo
📊 "Hisaab" — aaj ka poora summary
Baaki sab 📋 Menu mein hai.`;

export const SUPERVISOR_HELP = `🤖 *OCTO — site ka hisaab WhatsApp par*
• 🎙️ Voice note: "Aaj 5 beldar aaye 3000, aur 800 ka JCB diesel"
• 📄 Parchi ki photo bhejo
• 🧾 UPI screenshot forward karo
• 📦 "200 bori UltraTech cement aaya Rakesh Traders se" + challan photo
• 📒 Stock register ke page ki photo · "aaj 50 bori cement laga"
• 🏗️ "Plaster 400 sqft complete, 8 mistri 12 beldar" + 2 photos
• 🔎 "Ab tak Ramu ko kitne diye?"
• 💼 "Balance" · ↩️ "Undo" · ✏️ "3000 nahi 3500 tha" · 📍 "Switch site"`;

export const TRADE_HELP = `🤖 *OCTO — aapke kaam ka hisaab*
• 📷 Kaam ki photo bhejo: "2nd floor bathroom fitting complete"
• 📏 Naap bhejo: "tile 450 sqft laga"
• 💸 Payment maango: "40000 ka bill / payment chahiye"
• 🔎 "Mera hisaab" — kitna kaam, kitna mila, kitna baaki
Supervisor site par verify karenge, phir Malik payment karenge.`;

export const TRADE_TYPES = ['Plumber', 'Electrician', 'Tile/Marble', 'POP/Paint', 'Carpenter', 'Fabricator', 'Shuttering', 'Labour Thekedar', 'Other'];

export const GROUP_HELP = `🤖 *OCTO is group mein hai*
Site ka kharcha, UPI screenshot, maal (challan) aur kaam ki update yahin bhejein — OCTO chupchaap hisaab mein daal dega ✅
Sawal ho to *@octo* likh ke poochein:
• "@octo ab tak Ramu ko kitne bheje?"
• "@octo is mahine Rakesh Traders ko kitna diya?"
🔒 Balance aur report sirf personal chat mein aate hain.`;

/** Owner self-onboarding and admin commands (sites, supervisors, dealers). */
@Injectable()
export class AdminFlow implements FlowHandler {
  constructor(
    private readonly companyRepo: CompanyRepository,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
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
        add_as: (t, [kind, name, phone]) =>
          kind === 'NONE' || !name || !phone ? t.reply('Theek hai, kisi ko add nahi kiya.') : this.onRole(t, kind, name, phone),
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
    const clean = (text ?? '').trim();
    switch (awaiting?.type) {
      case 'ONBOARD_COMPANY':
        // "Hi" again is a greeting, not the firm's name (it ended up on every summary PDF).
        if (clean.length < 2 || isGreeting(clean)) return say('Company / firm ka naam bhejein (jaise "Sharma Constructions").');
        const companyName = extractName(clean);
        await this.dir.setAwaiting(phone, 'ONBOARD_NAME', { company: companyName }, 60);
        return say(`👍 *${companyName}*. Aapka naam?`);
      case 'ONBOARD_NAME': {
        if (clean.length < 2 || isGreeting(clean)) return say('Apna naam bhejein (jaise "Harshit").');
        const { company, owner } = await this.dir.createCompany(phone, extractName(clean), awaiting.data.company);
        await this.dir.setAwaiting(phone, 'ONBOARD_SITE', { companyId: String(company._id) }, 60);
        return say(`🎉 Account ban gaya, ${owner.name} ji! 14 din free trial shuru.\nAb pehli site ka naam bhejein (jaise "Jhatikara").`);
      }
      default:
        await this.dir.setAwaiting(phone, 'ONBOARD_COMPANY', {}, 60);
        return say(
          '🙏 Namaste! *OCTO* mein swagat hai — site ka hisaab, bina app, sirf WhatsApp par.\n\nShuru karne ke liye apni company / firm ka naam bhejein.\n(Agar aap supervisor/dealer hain, Malik se kahein aapka number add karein.)',
        );
    }
  }

  async onboardSite(turn: Turn, text: string) {
    await this.dir.setAwaiting(turn.user.phone, null);
    const { site } = await this.dir.addSite(turn.company._id, extractName(text));
    await this.dir.setActiveSite(turn.user.phone, site._id);
    await turn.reply({
      kind: 'buttons',
      text: `🏗️ Site *${site.name}* add ho gayi.\n\n${OWNER_WELCOME}\n\nSite kaun dekhta hai?`,
      buttons: [{ id: 'tip:people', title: '👷 Supervisor hai' }, { id: 'owner_self', title: '🙋 Main khud' }, MENU_BUTTON],
    });
  }

  groupHelp(turn: Turn) {
    const site = turn.group?.siteId ? turn.sites.find((s) => String(s._id) === String(turn.group!.siteId)) : null;
    return turn.reply(site ? `${GROUP_HELP}\n📍 Site: *${site.name}*` : GROUP_HELP);
  }

  async listSites(turn: Turn) {
    if (!turn.sites.length) return turn.reply('Koi site nahi. "add site <naam>" bhejein.');
    const active = String(turn.state.activeSiteId ?? '');
    await turn.reply(`📍 Sites:\n${turn.sites.map((s) => `• ${s.name}${String(s._id) === active ? ' (active)' : ''}`).join('\n')}`);
  }

  async addSite(turn: Turn, interp: Interpretation) {
    if (turn.user.role !== 'OWNER') return turn.reply('Site sirf Malik add kar sakte hain.');
    const name = interp.newSiteName?.trim();
    if (!name) {
      await this.dir.setAwaiting(turn.user.phone, 'SITE_NAME', {}, 15);
      return turn.reply('🏗️ Nayi site ka naam bhejein (jaise "Sector 57").');
    }
    const { site, created } = await this.dir.addSite(turn.company._id, name);
    await turn.reply(created ? `🏗️ Site *${site.name}* add ho gayi.` : `Site *${site.name}* pehle se hai.`);
  }

  /** Small contractors watch the site themselves: the owner becomes their own supervisor. */
  async ownerIsSupervisor(turn: Turn) {
    await this.companyRepo.setOwnerOnSite(turn.company._id);
    if (turn.sites.length === 1) await this.dir.setActiveSite(turn.user.phone, turn.sites[0]._id);
    await turn.reply(
      `👍 Theek hai ${turn.user.name} ji, site aap khud dekh rahe hain — aap hi supervisor hain.\n` +
        `Kharcha, maal, kaam aur UPI screenshot seedha yahin bhejiye. Subah haazri aur shaam 6 baje kaam ka update bhi aapse hi poochenge.\n` +
        `Baad mein kisi aur ko rakhna ho: unka contact share karein (📎 → Contact).`,
    );
  }

  async addSupervisor(turn: Turn, interp: Interpretation) {
    if (turn.user.role !== 'OWNER') return turn.reply('Supervisor sirf Malik add kar sakte hain.');
    if (isSelfSupervisor(turn.msg.text ?? '') && !interp.person?.phone) return this.ownerIsSupervisor(turn);
    const p = interp.person;
    if (!p?.name || !p.phone || p.phone.replace(/\D/g, '').length < 10) return turn.reply(SHARE_CONTACT);
    const sites = interp.siteName
      ? interp.siteName
          .split(/,|\band\b|\baur\b|&/)
          .map((n) => this.dir.matchSite(n, turn.sites))
          .filter((s): s is NonNullable<typeof s> => !!s)
      : turn.sites.length === 1
        ? [turn.sites[0]]
        : [];
    if (!sites.length) {
      if (!turn.sites.length) return turn.reply('Pehle site add karein: 📋 Menu → Nayi site.');
      return this.pickSiteFor(turn, { role: 'SUPERVISOR', name: titleCase(p.name), phone: p.phone.replace(/\D/g, '') });
    }
    try {
      const { user, created } = await this.dir.addSupervisor(
        turn.company._id,
        p.name,
        p.phone,
        sites.map((s) => s._id),
      );
      await turn.reply(`👷 ${user.name} (${user.phone}) ${created ? 'add ho gaye' : 'update ho gaye'} → ${sites.map((s) => s.name).join(', ')}`);
      if (sites.length === 1) await this.dir.setActiveSite(user.phone, sites[0]._id);
      const welcome = `🙏 Namaste ${user.name}! ${turn.user.name} (${turn.company.name}) ne aapko OCTO par ${sites.map((s) => s.name).join(', ')} site ke liye add kiya hai.\n\n${SUPERVISOR_HELP}`;
      await this.messaging.sendProactive(
        user.phone,
        { kind: 'text', text: welcome },
        {
          kind: 'template',
          name: 'octo_welcome_supervisor',
          language: 'hi',
          params: [user.name, turn.user.name, turn.company.name, sites.map((s) => s.name).join(', ')],
          preview: welcome,
          buttons: [{ id: 'help', title: 'Kaise use karein' }],
        },
      );
    } catch (e) {
      await turn.reply(`❌ ${e.message}`);
    }
  }

  async addDealer(turn: Turn, interp: Interpretation) {
    if (turn.user.role !== 'OWNER') return turn.reply('Dealer sirf Malik add kar sakte hain.');
    const p = interp.person;
    if (!p?.name || !p.phone) return turn.reply(SHARE_CONTACT);
    const { dealer, created } = await this.dir.upsertDealer(turn.company._id, titleCase(p.name), p.phone);
    await turn.reply(
      `🚚 Dealer ${dealer.name} (${dealer.phone}) ${created ? 'add ho gaye' : 'update ho gaye'}. Unhe signup ki zarurat nahi — delivery aate hi confirm ka message jayega.`,
    );
    if (created && dealer.phone) {
      const welcome = `🙏 Namaste ${dealer.name}! ${turn.company.name} (${turn.user.name}) ab OCTO par maal ka hisaab rakhte hain. Delivery aane par yahan Confirm / Dispute ka message aayega — bas ek tap. Apna khata bhi yahin dekh sakte hain: "hisaab".`;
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
    return turn.reply({
      kind: 'buttons',
      text: `📇 *${n}* (${p}) kaun hain?\n👷 Supervisor: site ka kharcha, maal, kaam update\n🔧 Trade/Subcon: plumber, electrician, thekedar…\n🚚 Material Dealer: maal bhejte hain, delivery confirm karenge\n_(Kisi ko add nahi karna to ignore karein)_`,
      buttons: [
        { id: `add_as:SUPERVISOR:${n}:${p}`, title: '👷 Supervisor' },
        { id: `add_as:TRADE:${n}:${p}`, title: '🔧 Trade/Subcon' },
        { id: `add_as:DEALER:${n}:${p}`, title: '🚚 Material Dealer' },
      ],
    });
  }

  /** Role tapped. Dealers are added at once; supervisors and trades may need a site / trade. */
  async onRole(turn: Turn, role: string, name: string, phone: string) {
    if (turn.user.role !== 'OWNER') return turn.reply('Ye sirf Malik kar sakte hain.');
    const person = { name, phone };
    if (role === 'DEALER') return this.addDealer(turn, { intent: 'ADD_DEALER', confidence: 1, person });
    if (role === 'TRADE') {
      await this.dir.setAwaiting(turn.user.phone, 'ADD_PERSON', { role, name, phone }, 30);
      return turn.reply({
        kind: 'list',
        text: `🔧 ${name} ka kaam kya hai?`,
        buttonLabel: 'Trade chunein',
        sections: [{ title: 'Trade', rows: TRADE_TYPES.map((t) => ({ id: `add_trade:${t}`, title: t })) }],
      });
    }
    return this.pickSiteFor(turn, { role: 'SUPERVISOR', name, phone });
  }

  async onTradeType(turn: Turn, trade: string) {
    const a = turn.state.awaiting?.type === 'ADD_PERSON' ? turn.state.awaiting.data : null;
    if (!a) return turn.reply('Ye option ab valid nahi hai. Contact dobara bhejein.');
    return this.pickSiteFor(turn, { ...a, trade });
  }

  private async pickSiteFor(turn: Turn, a: { role: string; name: string; phone: string; trade?: string }): Promise<unknown> {
    if (turn.sites.length <= 1)
      return this.finishPerson(
        turn,
        a,
        turn.sites.map((s) => s._id),
      );
    await this.dir.setAwaiting(turn.user.phone, 'ADD_PERSON', a, 30);
    const msg = siteList(`🏗️ ${a.name} kis site par kaam karenge?`, turn.sites, 'add_site_for');
    if (msg.kind === 'buttons' && msg.buttons.length < 3) msg.buttons.push({ id: 'add_site_for:ALL', title: 'Sab sites' });
    if (msg.kind === 'list') msg.sections[0].rows.unshift({ id: 'add_site_for:ALL', title: 'Sab sites' });
    return turn.reply(msg);
  }

  async onPersonSite(turn: Turn, siteId: string) {
    const a = turn.state.awaiting?.type === 'ADD_PERSON' ? turn.state.awaiting.data : null;
    if (!a) return turn.reply('Ye option ab valid nahi hai. Contact dobara bhejein.');
    const ids = siteId === 'ALL' ? turn.sites.map((s) => s._id) : [oid(siteId)];
    return this.finishPerson(turn, a, ids);
  }

  private async finishPerson(turn: Turn, a: { role: string; name: string; phone: string; trade?: string }, siteIds: Types.ObjectId[]): Promise<unknown> {
    await this.dir.setAwaiting(turn.user.phone, null);
    const siteNames = turn.sites.filter((s) => siteIds.some((id) => String(id) === String(s._id))).map((s) => s.name);
    if (a.role === 'SUPERVISOR') {
      if (!siteIds.length) return turn.reply('Pehle site add karein: "add site <naam>"');
      return this.addSupervisor(turn, { intent: 'ADD_SUPERVISOR', confidence: 1, person: { name: a.name, phone: a.phone }, siteName: siteNames.join(', ') });
    }
    try {
      const { trade, created } = await this.dir.addTrade(turn.company._id, a.name, a.phone, a.trade ?? 'Subcon', siteIds);
      await turn.reply(
        `🔧 ${trade.name} (${trade.trade}) ${created ? 'add ho gaye' : 'update ho gaye'}${siteNames.length ? ` → ${siteNames.join(', ')}` : ''}. Kaam ki photo / payment request unki chat se aayegi, supervisor verify karenge.`,
      );
      const welcome = `🙏 Namaste ${trade.name}! ${turn.user.name} (${turn.company.name}) ne aapko OCTO par ${trade.trade} ke roop mein add kiya hai.\n\n${TRADE_HELP}`;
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
