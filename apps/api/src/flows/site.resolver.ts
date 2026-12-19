import { Interpretation } from '../common/types';
import { Site } from '../schemas';
import { Turn } from './turn';

export type SiteResolution = { site: Site; how: 'explicit' | 'only' | 'active' } | null;

/**
 * Which site does this message belong to?
 *  1. a site named in the message, 2. the user's only site, 3. the last active site
 *  (the reply then offers "Switch Site"), else 4. ask with a site picker and park the intent.
 */
export abstract class SiteResolver {
  abstract resolve(turn: Turn, interp: Interpretation, forcedSiteId?: string): Promise<SiteResolution>;
}
