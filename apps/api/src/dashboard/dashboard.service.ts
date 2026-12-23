import type { DashSummary, LanguageSettings } from '@octo/shared';
import type { Role } from '../common/types';
import { Wire } from '../common/wire';
import type { Actor } from '../core/directory.service';
import type { Turn } from '../flows/turn';

/** A signed-in owner or supervisor, with their company and the sites they can see. */
export type PortalUser = Extract<Actor, { kind: 'user' }>;

/** A dashboard session: the token plus who it is for. */
export interface DashSession {
  token: string;
  phone: string;
  role: Role;
  name: string;
}

/**
 * Dashboard sign-in (WhatsApp magic link or a code sent on WhatsApp) and the one-page summary.
 * Implemented by DashboardServiceImpl.
 */
export abstract class DashboardService {
  /** Replies in chat with a 15-minute sign-in link. */
  abstract sendLink(turn: Turn): Promise<void>;
  abstract magic(token: string): Promise<DashSession>;
  /** Sends a 6-digit code on WhatsApp to a registered owner / supervisor. */
  abstract requestOtp(phone: string): Promise<{ sent: boolean }>;
  abstract verifyOtp(phone: string, code: string): Promise<DashSession>;
  /** The owner or supervisor behind a phone, or 401. */
  abstract user(phone: string): Promise<PortalUser>;
  abstract summary(phone: string): Promise<Wire<DashSummary>>;
  /** CSV of the ledger (owner: every site; supervisor: entries on their sites they made or hold). */
  abstract csv(phone: string): Promise<{ filename: string; body: string }>;
  /** The signed-in person's reply language and the company default. */
  abstract language(phone: string): Promise<LanguageSettings>;
  /** Sets the person's own language (`mine`, null = company default) and, for the owner, the company default (`team`). */
  abstract setLanguage(phone: string, body: { mine?: unknown; team?: unknown }): Promise<LanguageSettings>;
}
