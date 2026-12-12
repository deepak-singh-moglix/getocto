import { Injectable } from '@nestjs/common';
import { Interpretation } from '../common/types';
import { extractName, titleCase } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { Turn } from './turn';

export const OWNER_HELP = `🤖 *OCTO — aapka site munshi*
Bas WhatsApp par bolo ya bhejo:
• 💰 "Sunil ko 20000 diye Jhatikara ke liye" — imprest
• 🧾 UPI screenshot forward karo — auto capture
• 📊 "Report" / "Hisaab" — aaj ka summary PDF
• 💼 "Balance" — engineers ke paas kitna cash
• 🔎 "Ab tak Ramu ko kitne diye?" — kisi ko kul kitna gaya
• 🧷 "Pending" — untagged UPI payments
• 🏗️ "add site Sector 57"
• 👷 "add supervisor Sunil 9876543210 Jhatikara"
• 🚚 "add dealer Rakesh Traders 9811122233"
• ↩️ "Undo" · ✏️ "3000 nahi 3500 tha"`;

export const SUPERVISOR_HELP = `🤖 *OCTO — site ka hisaab WhatsApp par*
• 🎙️ Voice note: "Aaj 5 beldar aaye 3000, aur 800 ka JCB diesel"
• 📄 Parchi ki photo bhejo
• 🧾 UPI screenshot forward karo
• 📦 "200 bori UltraTech cement aaya Rakesh Traders se" + challan photo
• 🏗️ "Plaster 400 sqft complete, 8 mistri 12 beldar" + 2 photos
• 🔎 "Ab tak Ramu ko kitne diye?"
• 💼 "Balance" · ↩️ "Undo" · ✏️ "3000 nahi 3500 tha" · 📍 "Switch site"`;

export const GROUP_HELP = `🤖 *OCTO is group mein hai*
Site ka kharcha, UPI screenshot, maal (challan) aur kaam ki update yahin bhejein — OCTO chupchaap hisaab mein daal dega ✅
Sawal ho to *@octo* likh ke poochein:
• "@octo ab tak Ramu ko kitne bheje?"
• "@octo is mahine Rakesh Traders ko kitna diya?"
🔒 Balance aur report sirf personal chat mein aate hain.`;

/** Owner self-onboarding and admin commands (sites, supervisors, dealers). */
@Injectable()
export class AdminFlow {
  constructor(
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
  ) {}

  /* ───────── Unknown number → owner onboarding ───────── */
  async onboarding(phone: string, text: string | undefined, awaiting: { type: string; data?: any } | null | undefined) {
    const say = (t: string) => this.messaging.send(phone, { kind: 'text', text: t });
    const clean = (text ?? '').trim();
    switch (awaiting?.type) {
      case 'ONBOARD_COMPANY':
        if (clean.length < 2) return say('Company / firm ka naam bhejein.');
        const companyName = extractName(clean);
        await this.dir.setAwaiting(phone, 'ONBOARD_NAME', { company: companyName }, 60);
        return say(`👍 *${companyName}*. Aapka naam?`);
      case 'ONBOARD_NAME': {
        if (clean.length < 2) return say('Apna naam bhejein.');
        const { company, owner } = await this.dir.createCompany(phone, extractName(clean), awaiting.data.company);
        await this.dir.setAwaiting(phone, 'ONBOARD_SITE', { companyId: String(company._id) }, 60);
        return say(`🎉 Account ban gaya, ${owner.name} ji! 14 din free trial shuru.\nAb pehli site ka naam bhejein (jaise "Jhatikara").`);
      }
      default:
        await this.dir.setAwaiting(phone, 'ONBOARD_COMPANY', {}, 60);
        return say('🙏 Namaste! *OCTO* mein swagat hai — site ka hisaab, bina app, sirf WhatsApp par.\n\nShuru karne ke liye apni company / firm ka naam bhejein.\n(Agar aap supervisor/dealer hain, Malik se kahein aapka number add karein.)');
    }
  }

  async onboardSite(turn: Turn, text: string) {
    await this.dir.setAwaiting(turn.user.phone, null);
    const { site } = await this.dir.addSite(turn.company._id, extractName(text));
    await this.dir.setActiveSite(turn.user.phone, site._id);
    await turn.reply(`🏗️ Site *${site.name}* add ho gayi.\n\nAb supervisor add karein: "add supervisor Sunil 9876543210 ${site.name}"\n\n${OWNER_HELP}`);
  }

  help(turn: Turn, interp?: Interpretation) {
    const base = turn.user.role === 'OWNER' ? OWNER_HELP : SUPERVISOR_HELP;
    return turn.reply(interp?.reply && interp.intent === 'HELP' && interp.engine !== 'heuristic' ? `${interp.reply}\n\n${base}` : base);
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
    if (!name) return turn.reply('Site ka naam? Jaise: "add site Sector 57"');
    const { site, created } = await this.dir.addSite(turn.company._id, name);
    await turn.reply(created ? `🏗️ Site *${site.name}* add ho gayi.` : `Site *${site.name}* pehle se hai.`);
  }

  async addSupervisor(turn: Turn, interp: Interpretation) {
    if (turn.user.role !== 'OWNER') return turn.reply('Supervisor sirf Malik add kar sakte hain.');
    const p = interp.person;
    if (!p?.name || !p.phone || p.phone.replace(/\D/g, '').length < 10)
      return turn.reply('Format: "add supervisor <naam> <10 digit number> <site>"');
    const sites = interp.siteName
      ? interp.siteName
          .split(/,|\band\b|\baur\b|&/)
          .map((n) => this.dir.matchSite(n, turn.sites))
          .filter((s): s is NonNullable<typeof s> => !!s)
      : turn.sites.length === 1
        ? [turn.sites[0]]
        : [];
    if (!sites.length)
      return turn.reply(`Kaunsi site? Sites: ${turn.sites.map((s) => s.name).join(', ') || 'none'}\nFormat: "add supervisor ${p.name} ${p.phone} <site>"`);
    try {
      const { user, created } = await this.dir.addSupervisor(turn.company._id, p.name, p.phone, sites.map((s) => s._id));
      await turn.reply(`👷 ${user.name} (${user.phone}) ${created ? 'add ho gaye' : 'update ho gaye'} → ${sites.map((s) => s.name).join(', ')}`);
      if (sites.length === 1) await this.dir.setActiveSite(user.phone, sites[0]._id);
      const welcome = `🙏 Namaste ${user.name}! ${turn.user.name} (${turn.company.name}) ne aapko OCTO par ${sites.map((s) => s.name).join(', ')} site ke liye add kiya hai.\n\n${SUPERVISOR_HELP}`;
      await this.messaging.sendProactive(user.phone, { kind: 'text', text: welcome }, {
        kind: 'template',
        name: 'octo_welcome_supervisor',
        language: 'hi',
        params: [user.name, turn.user.name, turn.company.name, sites.map((s) => s.name).join(', ')],
        preview: welcome,
        buttons: [{ id: 'help', title: 'Kaise use karein' }],
      });
    } catch (e) {
      await turn.reply(`❌ ${e.message}`);
    }
  }

  async addDealer(turn: Turn, interp: Interpretation) {
    if (turn.user.role !== 'OWNER') return turn.reply('Dealer sirf Malik add kar sakte hain.');
    const p = interp.person;
    if (!p?.name || !p.phone) return turn.reply('Format: "add dealer <naam> <10 digit number>"');
    const { dealer, created } = await this.dir.upsertDealer(turn.company._id, titleCase(p.name), p.phone);
    await turn.reply(`🚚 Dealer ${dealer.name} (${dealer.phone}) ${created ? 'add ho gaye' : 'update ho gaye'}. Unhe signup ki zarurat nahi — delivery aate hi confirm ka message jayega.`);
  }
}
