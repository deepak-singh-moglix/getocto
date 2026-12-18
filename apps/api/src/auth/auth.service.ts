import type { Me } from '@octo/shared';
import { Wire } from '../common/wire';

export type Session = { kind: 'admin'; sub: string; exp: number } | { kind: 'user'; sub: string; phone: string; exp: number; via?: string };

/**
 * Logins and signed tokens: sessions for the admin and chat users, and links opened from
 * WhatsApp without a login. Implemented by AuthServiceImpl.
 */
export abstract class AuthService {
  abstract sign(s: { kind: 'admin'; sub: string } | { kind: 'user'; sub: string; phone: string; via?: string }, ttlHours: number): string;
  /** The session a token carries, or null if it is forged or expired. */
  abstract verify(token: string | undefined | null): Session | null;
  /**
   * Signed link for a page opened from WhatsApp without a login (dealer khata share, dashboard
   * magic link). Uses its own key, so a link can never act as a session.
   */
  abstract signLink(data: Record<string, any>, ttlHours: number): string;
  abstract verifyLink<T = Record<string, any>>(token: string | undefined | null): (T & { exp: number }) | null;
  abstract adminLogin(username: string, password: string): { token: string; username: string };
  /** Simulator login: any valid mobile number. Unknown numbers land in owner onboarding. */
  abstract phoneLogin(rawPhone: string, via?: string): { token: string; phone: string };
  /** Who the session belongs to, for the chat and admin apps. */
  abstract me(s: Session): Promise<Wire<Me>>;
}
