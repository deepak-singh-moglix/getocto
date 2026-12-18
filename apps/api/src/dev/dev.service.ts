import type { DevDirectory, DevInfo } from '@octo/shared';
import { Wire } from '../common/wire';

export interface WhatsAppGroupInput {
  companyId: string;
  name: string;
  siteId?: string;
  siteName?: string;
}

/**
 * Admin console tools: the simulator's directory, control-room snapshot, running scheduled jobs,
 * WhatsApp groups, and demo seed/reset (blocked in production unless DEV_TOOLS=true).
 * Implemented by DevServiceImpl.
 */
export abstract class DevService {
  abstract info(): Wire<DevInfo>;
  /** Everyone the simulator can "be": owners, supervisors, dealers, plus anyone who messaged. */
  abstract directory(): Promise<Wire<DevDirectory>>;
  /**
   * Creates a real WhatsApp group owned by the business number (Groups API). The group id and
   * invite link arrive by the group_lifecycle_update webhook; share the link with the team.
   */
  abstract createWhatsAppGroup(body: WhatsAppGroupInput): Promise<{ id: string; key: string; requestId?: string; graph: unknown }>;
  /** Fetches (and stores) the invite link of a WhatsApp group. */
  abstract inviteLink(groupId: string): Promise<{ inviteLink: string | null }>;
  /** Snapshot for the control-room panel; null without a valid company id. */
  abstract dashboard(companyId: string): Promise<Record<string, unknown> | null>;
  abstract run(job: string, companyId?: string): Promise<unknown>;
  /** Pretend the user last messaged 25h ago, to test template fallback. */
  abstract expireWindow(phone: string): Promise<{ ok: true }>;
  /** Wipes everything except website leads. */
  abstract reset(): Promise<{ ok: true }>;
  /** Demo company matching the trial: Marbella, Jhatikara + Sector 57, two engineers, two dealers. */
  abstract seed(): Promise<{ ok: true; companyId: string; owner: string }>;
}
