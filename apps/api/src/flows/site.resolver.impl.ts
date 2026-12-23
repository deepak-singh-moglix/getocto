import { Injectable } from '@nestjs/common';
import { Interpretation } from '../common/types';
import { DirectoryService } from '../core/directory.service';
import { Site } from '../schemas';
import { PendingIntent, siteList, Turn } from './turn';
import { SiteResolver, SiteResolution } from './site.resolver';
import { SITE_RESOLVER } from './text/site-resolver.text';

/**
 * Which site does this message belong to?
 *  1. a site named in the message, 2. the user's only site, 3. the last active site
 *  (the reply then offers "Switch Site"), else 4. ask with a site picker and park the intent.
 */
@Injectable()
export class SiteResolverImpl implements SiteResolver {
  constructor(private readonly dir: DirectoryService) {}

  async resolve(turn: Turn, interp: Interpretation, forcedSiteId?: string): Promise<SiteResolution> {
    const { sites } = turn;
    const t = SITE_RESOLVER(turn);
    if (forcedSiteId) {
      const s = sites.find((x) => String(x._id) === forcedSiteId);
      if (s) return this.remember(turn, s, 'explicit');
    }
    if (!sites.length) {
      await turn.reply(turn.user.role === 'OWNER' ? t.ownerNoSite : t.supervisorNoSite);
      return null;
    }
    const named = this.dir.matchSite(interp.siteName, sites);
    if (named) return this.remember(turn, named, 'explicit');
    if (sites.length === 1) return this.remember(turn, sites[0], 'only');
    const active = sites.find((s) => turn.state.activeSiteId && String(s._id) === String(turn.state.activeSiteId));
    if (active) return { site: active, how: 'active' };

    const pending: PendingIntent = { interp, mediaId: turn.media ? String(turn.media._id) : null, logId: String(turn.logId) };
    await this.dir.setAwaiting(turn.user.phone, 'PICK_SITE', pending, 60);
    await turn.reply(siteList(t.whichSite, sites, 'pick_site', turn.lang));
    return null;
  }

  private async remember(turn: Turn, site: Site, how: 'explicit' | 'only') {
    if (String(turn.state.activeSiteId) !== String(site._id)) {
      await this.dir.setActiveSite(turn.user.phone, site._id);
      turn.state.activeSiteId = site._id;
    }
    return { site, how };
  }
}
