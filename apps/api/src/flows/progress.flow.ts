import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Interpretation } from '../common/types';
import { istDateKey, istDayRange } from '../common/util';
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
      intents: { PROGRESS_UPDATE: (t, i, site) => this.update(t, i, site) },
      buttons: { prog_start: (t, [site]) => this.start(t, site) },
    };
  }

  /** 6 PM: one pre-approved utility template per supervisor × site. Their reply reopens the 24h window. */
  async promptSupervisor(sup: User, site: Site) {
    const dateKey = istDateKey();
    await this.progress.updateOne(
      { siteId: site._id, dateKey },
      { $set: { promptedAt: new Date() }, $setOnInsert: { companyId: site.companyId } },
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
    const dateKey = istDateKey();
    const set: any = {};
    if (p.mistriCount != null) set.mistriCount = p.mistriCount;
    if (p.beldarCount != null) set.beldarCount = p.beldarCount;
    if (p.otherLabourCount != null) set.otherLabourCount = p.otherLabourCount;
    const isPhoto = !!turn.media && turn.media.mimeType.startsWith('image/');
    if (isPhoto) await this.media.setMeta(turn.media!._id, { kind: 'SITE_PHOTO' });
    const doc = await this.progress
      .findOneAndUpdate(
        { siteId: res.site._id, dateKey },
        {
          $set: set,
          $setOnInsert: { companyId: turn.company._id },
          $push: {
            work: { $each: p.work ?? [] },
            notes: { $each: p.notes ? [p.notes] : [] },
            photoIds: { $each: isPhoto ? [turn.media!._id] : [] },
          },
          $addToSet: { reportedBy: turn.user._id },
        },
        { upsert: true, returnDocument: 'after' },
      )
      .lean();

    const labour = [
      doc!.mistriCount != null ? `${doc!.mistriCount} mistri` : null,
      doc!.beldarCount != null ? `${doc!.beldarCount} beldar` : null,
      doc!.otherLabourCount != null ? `${doc!.otherLabourCount} other` : null,
    ].filter(Boolean);
    const parts: string[] = [];
    if (p.work?.length) parts.push(`Kaam: ${p.work.join('; ')}`);
    if (labour.length) parts.push(`Labour: ${labour.join(', ')}`);
    if (isPhoto) parts.push(`📷 Photo ${doc!.photoIds.length} saved`);
    const need = doc!.photoIds.length < 2 ? `\n${2 - doc!.photoIds.length} site photo aur bhejein.` : '';
    await turn.reply(`✅ ${res.site.name} progress saved${parts.length ? '\n' + parts.join('\n') : ''}${need}`);
  }

  forDay(companyId: any, dateKey: string) {
    return this.progress.find({ companyId, dateKey }).lean();
  }
}
