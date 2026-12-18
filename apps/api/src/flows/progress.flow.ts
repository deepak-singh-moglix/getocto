import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Crew, Interpretation } from '../common/types';
import { fuzzyPick, istDateKey, istDateLabel, istDayRange, titleCase } from '../common/util';
import { PERIOD_LABEL, periodRange } from './query.flow';
import { DirectoryService } from '../core/directory.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { DailyProgress, Site, User } from '../schemas';
import { SiteResolver } from './site.resolver';
import { Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';

/** Flow C: 6 PM progress & labour prompt (utility template), replies and site photos. */
@Injectable()
export class ProgressFlow implements FlowHandler {
  constructor(
    @InjectModel('DailyProgress') private readonly progress: Model<DailyProgress>,
    private readonly dir: DirectoryService,
    private readonly sites: SiteResolver,
    private readonly messaging: MessagingService,
    private readonly media: MediaService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: { PROGRESS_UPDATE: (t, i, site) => this.update(t, i, site), LABOUR_COUNT: (t, i) => this.labourCount(t, i) },
      buttons: { prog_start: (t, [site]) => this.start(t, site) },
    };
  }

  /** 6 PM: one pre-approved utility template per supervisor × site. Their reply reopens the 24h window. */
  async promptSupervisor(sup: User, site: Site) {
    const dateKey = istDateKey();
    await this.progress.updateOne(
      { companyId: site.companyId, siteId: site._id, dateKey },
      { $set: { promptedAt: new Date() } },
      { upsert: true },
    );
    const text = `🏗️ ${site.name} Site: Aaj ka kaam, labour count aur 2 site photos bhejein.`;
    const buttons = [{ id: `prog_start:${site._id}`, title: 'Abhi bhejta hoon' }];
    // Free inside the 24h window; otherwise the ~14 paise utility template.
    await this.messaging.sendProactive(
      sup.phone,
      { kind: 'buttons', text, buttons },
      { kind: 'template', name: 'octo_daily_progress', language: 'hi', params: [site.name], preview: text, buttons },
      { job: 'progress_prompt' },
    );
    await this.dir.setActiveSite(sup.phone, site._id);
    const { end } = istDayRange(dateKey);
    await this.dir.setState(sup.phone, { awaiting: { type: 'PROGRESS', data: { siteId: String(site._id), dateKey }, expiresAt: end } });
  }

  async start(turn: Turn, siteId: string) {
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site) return turn.reply('Site nahi mili.');
    await this.dir.setActiveSite(turn.user.phone, site._id);
    await turn.reply(`👍 Bhejiye — ${site.name} ka aaj ka kaam (voice/text), mistri-beldar count, aur 2 photos.\nJaise: "Boundary wall plaster 400 sqft complete, 8 mistri 12 beldar"`);
  }

  private awaitingSite(turn: Turn): string | undefined {
    const a = turn.state.awaiting;
    return a?.type === 'PROGRESS' ? a.data?.siteId : undefined;
  }

  async update(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const res = await this.sites.resolve(turn, interp, forcedSiteId ?? this.awaitingSite(turn));
    if (!res) return;
    const p = interp.progress ?? { work: [] };
    const work = realWork(p.work);
    const crews = cleanCrews(p.crews);
    const dateKey = istDateKey();
    const set: any = {};
    if (crews.length) set.crews = crews;
    if (p.mistriCount != null) set.mistriCount = p.mistriCount;
    if (p.beldarCount != null) set.beldarCount = p.beldarCount;
    if (p.otherLabourCount != null) set.otherLabourCount = p.otherLabourCount;
    const isPhoto = !!turn.media && turn.media.mimeType.startsWith('image/');
    if (isPhoto) await this.media.setMeta(turn.media!._id, { kind: 'SITE_PHOTO' });
    const doc = await this.progress
      .findOneAndUpdate(
        { companyId: turn.company._id, siteId: res.site._id, dateKey },
        {
          $set: set,
          $push: {
            work: { $each: work },
            notes: { $each: p.notes ? [p.notes] : [] },
            photoIds: { $each: isPhoto ? [turn.media!._id] : [] },
          },
          $addToSet: { reportedBy: turn.user._id },
        },
        { upsert: true, returnDocument: 'after' },
      )
      .lean();

    const labour = labourText(doc!);
    const parts: string[] = [];
    if (work.length) parts.push(`Kaam: ${work.join('; ')}`);
    if (labour) parts.push(`Labour: ${labour}`);
    if (isPhoto) parts.push(`📷 Photo ${doc!.photoIds.length} saved`);
    const need = doc!.photoIds.length < 2 ? `\n${2 - doc!.photoIds.length} site photo aur bhejein.` : '';
    await turn.reply(`✅ ${res.site.name} progress saved${parts.length ? '\n' + parts.join('\n') : ''}${need}`);
  }

  /** "manoj ke kitne labour aaye", "aaj kitne log aaye": headcount per day from progress reports. */
  async labourCount(turn: Turn, interp: Interpretation) {
    const period = interp.query?.period ?? 'ALL';
    const { from, to } = periodRange(period);
    const named = interp.siteName ? this.dir.matchSite(interp.siteName, turn.sites) : undefined;
    const scope = named ? [named] : turn.sites;
    if (!scope.length) return turn.reply('Aapki koi site nahi hai.');
    const keyOf = (d: Date) => istDateKey(d);
    const rows = await this.progress
      .find({
        companyId: turn.company._id,
        siteId: { $in: scope.map((s) => s._id) },
        ...(from || to ? { dateKey: { ...(from ? { $gte: keyOf(from) } : {}), ...(to ? { $lt: keyOf(to) } : {}) } } : {}),
      })
      .sort({ dateKey: -1 })
      .lean();
    const who = interp.query?.name?.trim() || null;
    const siteName = (id: any) => scope.find((s) => String(s._id) === String(id))?.name ?? '';
    const when$ = PERIOD_LABEL[period];
    const days = rows
      .map((r) => {
        const crews = (r.crews ?? []).filter((c) => !who || (c.contractor && fuzzyPick(who, [c.contractor], (x) => [x])));
        const heads = who ? crews.reduce((a, c) => a + (c.count ?? 0), 0) : headsOf(r);
        return { r, crews, heads };
      })
      .filter((d) => d.heads > 0);
    if (!days.length) {
      return turn.reply(
        who
          ? `🔎 ${titleCase(who)} ki team ka ${when$} koi labour count nahi mila. Progress report mein likhein, jaise "Contractor: ${titleCase(who)}, Manpower: 7, Team: Steel Fixing".`
          : `🔎 ${when$} koi labour count nahi aaya. Kaam ke update mein likhein, jaise "8 mistri 12 beldar".`,
      );
    }
    const total = days.reduce((a, d) => a + d.heads, 0);
    const lines = days.slice(0, 7).map(({ r, crews, heads }) => {
      const detail = crews.length ? ` (${crews.map((c) => [c.trade, c.location, c.count].filter((x) => x != null && x !== '').join(' ')).join(', ')})` : '';
      return `${istDateLabel(r.dateKey)} · ${scope.length > 1 ? `${siteName(r.siteId)} · ` : ''}*${heads}*${detail}`;
    });
    const head = who ? `👷 *${titleCase(who)}* ke labour — ${when$}` : `👷 Labour — ${when$}`;
    await turn.reply(
      `${head}${named ? ` · ${named.name}` : ''}\nKul *${total}* man-days, ${days.length} din (avg ${Math.round(total / days.length)}/din)\n\n${lines.join('\n')}${days.length > 7 ? `\n…aur ${days.length - 7} din` : ''}`,
    );
  }

  forDay(companyId: any, dateKey: string) {
    return this.progress.find({ companyId, dateKey }).lean();
  }
}

/** Words a model writes when a photo shows no particular work; not worth saving as "kaam". */
const PLACEHOLDER_WORK = /^(site\s*(work|photo|photos|pic|visit|update)?|photo(s)?(\s*(captured|received|sent|attached|bheja|bheji))?|image(s)?|work( in progress| progress| ongoing)?|progress|kaam|kaam chal raha( hai)?|construction( work)?( in progress)?|ongoing( work)?|general work|n\/?a|none|-)$/i;

export function realWork(work: string[] | null | undefined): string[] {
  return (work ?? []).map((w) => (w ?? '').trim()).filter((w) => w && !PLACEHOLDER_WORK.test(w.replace(/[.!]+$/, '')));
}

export function cleanCrews(crews: Crew[] | null | undefined): Crew[] {
  return (crews ?? [])
    .map((c) => ({
      contractor: c.contractor?.trim() ? titleCase(c.contractor.trim()) : null,
      trade: c.trade?.trim() ? titleCase(c.trade.trim().replace(/\s+team$/i, '')) : null,
      count: typeof c.count === 'number' && c.count > 0 ? Math.round(c.count) : null,
      location: c.location?.trim() || null,
    }))
    .filter((c) => c.contractor || c.trade || c.count);
}

/** Head count of a day's report: crews plus mistri / beldar / other. */
export function headsOf(p: Pick<DailyProgress, 'mistriCount' | 'beldarCount' | 'otherLabourCount' | 'crews'>): number {
  return (p.crews ?? []).reduce((a, c) => a + (c.count ?? 0), 0) + (p.mistriCount ?? 0) + (p.beldarCount ?? 0) + (p.otherLabourCount ?? 0);
}

/** "16 — Manoj (Steel Fixing): 7 Block C, 9 Block B2 · 4 mistri" */
export function labourText(p: Pick<DailyProgress, 'mistriCount' | 'beldarCount' | 'otherLabourCount' | 'crews'>): string {
  const byTeam = new Map<string, { name: string; parts: string[] }>();
  for (const c of p.crews ?? []) {
    const name = [c.contractor, c.trade ? `(${c.trade})` : null].filter(Boolean).join(' ') || 'Team';
    const t = byTeam.get(name) ?? { name, parts: [] };
    t.parts.push([c.count, c.location].filter((x) => x != null && x !== '').join(' '));
    byTeam.set(name, t);
  }
  const crews = [...byTeam.values()].map((t) => `${t.name}: ${t.parts.filter(Boolean).join(', ') || '–'}`);
  const rest = [
    p.mistriCount != null ? `${p.mistriCount} mistri` : null,
    p.beldarCount != null ? `${p.beldarCount} beldar` : null,
    p.otherLabourCount != null ? `${p.otherLabourCount} labour` : null,
  ].filter(Boolean) as string[];
  const all = [...crews, ...rest];
  if (!all.length) return '';
  const total = headsOf(p);
  return crews.length && total ? `${total} — ${all.join(' · ')}` : all.join(', ');
}
