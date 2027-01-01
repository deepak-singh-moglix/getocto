import { Injectable } from '@nestjs/common';
import { Lang, langOf } from '../common/i18n';
import { Crew, Interpretation } from '../common/types';
import { fuzzyPick, istDateKey, istDateLabel, istDayRange, titleCase } from '../common/util';
import { periodRange } from './query.flow';
import { DirectoryService } from '../core/directory.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { DailyProgress, Site, User } from '../schemas';
import { SiteResolver } from './site.resolver';
import { Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { DailyProgressRepository } from '../repositories';
import { PROGRESS } from './text/progress.text';
import { QUERY } from './text/query.text';

/** Flow C: 6 PM progress & labour prompt (utility template), replies and site photos. */
@Injectable()
export class ProgressFlow implements FlowHandler {
  /** Photos closer than this are one album; the album's reply goes after QUIET_MS without another. */
  static BURST_MS = 60_000;
  static QUIET_MS = 8_000;
  private readonly bursts = new Map<string, { last: number; more: number; total: number; timer: NodeJS.Timeout | null }>();

  constructor(
    private readonly progress: DailyProgressRepository,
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

  /**
   * 6 PM: one pre-approved utility template per supervisor × site. Their reply reopens the 24h window.
   * `lang` is the supervisor's reply language; pass `langOf(sup, company)` to honour the company default.
   */
  async promptSupervisor(sup: User, site: Site, lang: Lang = langOf(sup)) {
    const dateKey = istDateKey();
    await this.progress.markPrompted(site.companyId, site.id, dateKey);
    const t = PROGRESS(lang);
    const h = PROGRESS('hinglish');
    const text = t.prompt(site.name);
    const id = `prog_start:${site.id}`;
    // Free inside the 24h window; otherwise the ~14 paise utility template (approved in Hindi, sent as it is).
    await this.messaging.sendProactive(
      sup.phone,
      { kind: 'buttons', text, buttons: [{ id, title: t.sendNow }] },
      {
        kind: 'template',
        name: 'octo_daily_progress',
        language: 'hi',
        params: [site.name],
        preview: h.prompt(site.name),
        buttons: [{ id, title: h.sendNow }],
      },
      { job: 'progress_prompt' },
    );
    await this.dir.setActiveSite(sup.phone, site.id);
    const { end } = istDayRange(dateKey);
    await this.dir.setState(sup.phone, { awaiting: { type: 'PROGRESS', data: { siteId: String(site.id), dateKey }, expiresAt: end } });
  }

  async start(turn: Turn, siteId: string) {
    const site = turn.sites.find((s) => String(s.id) === siteId);
    const t = PROGRESS(turn);
    if (!site) return turn.reply(t.siteNotFound);
    await this.dir.setActiveSite(turn.user.phone, site.id);
    await turn.reply(t.start(site.name));
  }

  private awaitingSite(turn: Turn): string | undefined {
    const a = turn.state.awaiting;
    return a?.type === 'PROGRESS' ? a.data?.siteId : undefined;
  }

  async update(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    // A site the message names beats the one a pending prompt was about.
    const named = interp.siteName ? this.dir.matchSite(interp.siteName, turn.sites) : undefined;
    const res = await this.sites.resolve(turn, interp, forcedSiteId ?? (named ? undefined : this.awaitingSite(turn)));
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
    // "aaj ka progress batao": nothing to add, so it's a question about the day, not a report.
    if (!isPhoto && !work.length && !Object.keys(set).length && !p.notes) return this.today(turn, res.site, dateKey);
    if (isPhoto) await this.media.setMeta(turn.media!.id, { kind: 'SITE_PHOTO' });
    const doc = await this.progress.add(turn.company.id, res.site.id, dateKey, {
      $set: set,
      work,
      notes: p.notes ? [p.notes] : [],
      photoIds: isPhoto ? [turn.media!.id] : [],
      reportedBy: turn.user.id,
    });

    const t = PROGRESS(turn);
    // An album: the 2 photos asked for get the usual reply, the rest one "N more saved" when they stop coming.
    if (isPhoto && !work.length && !Object.keys(set).length && this.inBurst(turn, String(res.site.id), res.site.name, doc!.photoIds.length)) return;
    const labour = labourText(doc!);
    const parts: string[] = [];
    if (work.length) parts.push(t.work(work.join('; ')));
    if (labour) parts.push(t.labour(labour));
    if (isPhoto) parts.push(t.photoSaved(doc!.photoIds.length));
    // "kal wali hi photo hai": they answered about photos; don't ask again.
    const aboutPhotos = !isPhoto && PHOTO_WORD_RE.test(turn.msg.text ?? '');
    const need = doc!.photoIds.length < 2 && !aboutPhotos ? t.needPhotos(2 - doc!.photoIds.length) : '';
    // Photos asked for: the next ones without a caption belong to this report, not "ye kya hai?".
    if (need && (!turn.state.awaiting || turn.state.awaiting.type === 'PROGRESS') && !turn.group) {
      await this.dir.setAwaiting(turn.user.phone, 'PROGRESS', { siteId: String(res.site.id), dateKey }, PHOTO_WAIT_MINUTES);
    }
    await turn.reply(`${t.saved(res.site.name)}${parts.length ? '\n' + parts.join('\n') : ''}${need}`);
  }

  /**
   * Photos of one album arrive a second or two apart. True when this photo follows another for the
   * same site within BURST_MS: it is counted, and one reply goes when the burst ends.
   */
  private inBurst(turn: Turn, siteId: string, siteName: string, total: number): boolean {
    const key = `${turn.user.phone}:${siteId}`;
    const now = Date.now();
    const b = this.bursts.get(key);
    if (!b || now - b.last > ProgressFlow.BURST_MS) {
      if (b?.timer) clearTimeout(b.timer);
      this.bursts.set(key, { last: now, more: 0, total, timer: null });
      return false;
    }
    b.last = now;
    b.total = total;
    // The 2 photos asked for keep their own "Photo 2 saved".
    if (total <= 2) return false;
    if (b.timer) clearTimeout(b.timer);
    b.more++;
    b.timer = setTimeout(() => {
      this.bursts.delete(key);
      turn.reply(PROGRESS(turn).morePhotos(b.more, siteName, b.total)).catch(() => undefined);
    }, ProgressFlow.QUIET_MS);
    return true;
  }

  /** The site's progress so far today, read-only. */
  private async today(turn: Turn, site: Site, dateKey: string) {
    const t = PROGRESS(turn);
    const doc = (await this.progress.onDay(turn.company.id, dateKey)).find((d) => String(d.siteId) === String(site.id));
    const work = realWork(doc?.work);
    const labour = doc ? labourText(doc) : '';
    const photos = doc?.photoIds?.length ?? 0;
    if (!work.length && !labour && !photos) return turn.reply(t.todayNone(site.name));
    const lines = [t.todayHead(site.name), work.length ? t.work(work.join('; ')) : t.noWork, labour ? t.labour(labour) : t.noLabour, t.photos(photos)];
    await turn.reply(lines.join('\n'));
  }

  /** "manoj ke kitne labour aaye", "aaj kitne log aaye": headcount per day from progress reports. */
  async labourCount(turn: Turn, interp: Interpretation) {
    const period = interp.query?.period ?? 'ALL';
    const { from, to } = periodRange(period);
    const named = interp.siteName ? this.dir.matchSite(interp.siteName, turn.sites) : undefined;
    const scope = named ? [named] : turn.sites;
    const t = PROGRESS(turn);
    if (!scope.length) return turn.reply(t.noSites);
    const rows = await this.progress.search(turn.company.id, {
      siteIds: scope.map((s) => s.id),
      fromKey: from ? istDateKey(from) : null,
      beforeKey: to ? istDateKey(to) : null,
    });
    const who = interp.query?.name?.trim() || null;
    const siteName = (id: any) => scope.find((s) => String(s.id) === String(id))?.name ?? '';
    const when$ = QUERY(turn).period[period];
    const days = rows
      .map((r) => {
        const crews = (r.crews ?? []).filter((c) => !who || (c.contractor && fuzzyPick(who, [c.contractor], (x) => [x])));
        const heads = who ? crews.reduce((a, c) => a + (c.count ?? 0), 0) : headsOf(r);
        return { r, crews, heads };
      })
      .filter((d) => d.heads > 0);
    if (!days.length) {
      return turn.reply(who ? t.noTeamCount(titleCase(who), when$) : t.noCount(when$));
    }
    const total = days.reduce((a, d) => a + d.heads, 0);
    const lines = days.slice(0, 7).map(({ r, crews, heads }) => {
      const detail = crews.length ? ` (${crews.map((c) => [c.trade, c.location, c.count].filter((x) => x != null && x !== '').join(' ')).join(', ')})` : '';
      return `${istDateLabel(r.dateKey)} · ${scope.length > 1 ? `${siteName(r.siteId)} · ` : ''}*${heads}*${detail}`;
    });
    const head = who ? t.teamHead(titleCase(who), when$) : t.head(when$);
    await turn.reply(
      `${head}${named ? ` · ${named.name}` : ''}\n${t.total(total, days.length, Math.round(total / days.length))}\n\n${lines.join('\n')}${days.length > 7 ? t.moreDays(days.length - 7) : ''}`,
    );
  }

  forDay(companyId: any, dateKey: string) {
    return this.progress.onDay(companyId, dateKey);
  }
}

/** A message that talks about photos ("kal wali hi photo hai", "pic bheji thi"). */
const PHOTO_WORD_RE = /\b(photo|photos|foto|fotu|pic|pics|picture|tasveer|image)\b/i;

/** How long caption-less photos count as site photos after a report that asked for them. */
const PHOTO_WAIT_MINUTES = 30;

/** Words a model writes when a photo shows no particular work; not worth saving as "kaam". */
const PLACEHOLDER_WORK =
  /^(site\s*(work|photo|photos|pic|visit|update)?|photo(s)?(\s*(captured|received|sent|attached|bheja|bheji))?|image(s)?|work( in progress| progress| ongoing)?|progress|kaam|kaam chal raha( hai)?|construction( work)?( in progress)?|ongoing( work)?|general work|n\/?a|none|-)$/i;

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
