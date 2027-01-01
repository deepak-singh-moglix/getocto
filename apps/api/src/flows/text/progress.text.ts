import { catalogue } from '../../common/i18n';

/* What ProgressFlow says: the 6 PM prompt, progress replies and labour counts. */
export const PROGRESS = catalogue({
  hinglish: {
    prompt: (site: string) => `🏗️ ${site} Site: Aaj ka kaam, labour count aur 2 site photos bhejein.`,
    sendNow: 'Abhi bhejta hoon',
    siteNotFound: 'Site nahi mili.',
    start: (site: string) =>
      `👍 Bhejiye — ${site} ka aaj ka kaam (voice/text), mistri-beldar count, aur 2 photos.\nJaise: "Boundary wall plaster 400 sqft complete, 8 mistri 12 beldar"`,
    work: (w: string) => `Kaam: ${w}`,
    labour: (l: string) => `Labour: ${l}`,
    photoSaved: (n: number) => `📷 Photo ${n} saved`,
    morePhotos: (n: number, site: string, total: number) => `📷 ${n} aur photo saved · ${site} · aaj kul ${total} photo`,
    needPhotos: (n: number) => `\n${n} site photo aur bhejein.`,
    saved: (site: string) => `✅ ${site} progress saved`,
    todayHead: (site: string) => `🏗️ *${site}* — aaj ka progress`,
    todayNone: (site: string) => `🏗️ ${site}: aaj abhi tak koi progress update nahi aaya.`,
    noWork: 'Kaam: likhit update nahi',
    noLabour: 'Labour: count nahi aaya',
    photos: (n: number) => `📷 ${n} photo`,
    noSites: 'Aapki koi site nahi hai.',
    noTeamCount: (who: string, when: string) =>
      `🔎 ${who} ki team ka ${when} koi labour count nahi mila. Progress report mein likhein, jaise "Contractor: ${who}, Manpower: 7, Team: Steel Fixing".`,
    noCount: (when: string) => `🔎 ${when} koi labour count nahi aaya. Kaam ke update mein likhein, jaise "8 mistri 12 beldar".`,
    teamHead: (who: string, when: string) => `👷 *${who}* ke labour — ${when}`,
    head: (when: string) => `👷 Labour — ${when}`,
    total: (total: number, days: number, avg: number) => `Kul *${total}* man-days, ${days} din (avg ${avg}/din)`,
    moreDays: (n: number) => `\n…aur ${n} din`,
  },
  en: {
    prompt: (site: string) => `🏗️ ${site} Site: Please send today's work, labour count and 2 site photos.`,
    sendNow: 'Send now',
    siteNotFound: 'Site not found.',
    start: (site: string) =>
      `👍 Go ahead — send today's work at ${site} (voice/text), mistri-beldar count, and 2 photos.\nFor example: "Boundary wall plaster 400 sqft complete, 8 mistri 12 beldar"`,
    work: (w: string) => `Work: ${w}`,
    labour: (l: string) => `Labour: ${l}`,
    photoSaved: (n: number) => `📷 Photo ${n} saved`,
    morePhotos: (n: number, site: string, total: number) => `📷 ${n} more ${n === 1 ? 'photo' : 'photos'} saved · ${site} · ${total} today`,
    needPhotos: (n: number) => `\nPlease send ${n} more site ${n === 1 ? 'photo' : 'photos'}.`,
    saved: (site: string) => `✅ ${site} progress saved`,
    todayHead: (site: string) => `🏗️ *${site}* — today's progress`,
    todayNone: (site: string) => `🏗️ ${site}: no progress update yet today.`,
    noWork: 'Work: no written update',
    noLabour: 'Labour: no count yet',
    photos: (n: number) => `📷 ${n} ${n === 1 ? 'photo' : 'photos'}`,
    noSites: "You don't have any sites.",
    noTeamCount: (who: string, when: string) =>
      `🔎 No labour count found for ${who}'s team ${when}. Write it in the progress report, like "Contractor: ${who}, Manpower: 7, Team: Steel Fixing".`,
    noCount: (when: string) => `🔎 No labour count received ${when}. Add it to the work update, like "8 mistri 12 beldar".`,
    teamHead: (who: string, when: string) => `👷 *${who}*'s labour — ${when}`,
    head: (when: string) => `👷 Labour — ${when}`,
    total: (total: number, days: number, avg: number) => `Total *${total}* man-days over ${days} ${days === 1 ? 'day' : 'days'} (avg ${avg}/day)`,
    moreDays: (n: number) => `\n…and ${n} more days`,
  },
});
