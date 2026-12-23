import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { normalizePhone } from '../common/util';
import { config } from '../config';
import type { Me } from '@octo/shared';
import { AiService } from '../ai/ai.service';
import { Wire } from '../common/wire';
import { DirectoryService } from '../core/directory.service';
import { AuthService, Session } from './auth.service';

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/**
 * Stateless signed tokens (HMAC-SHA256, JWT-like `payload.signature`).
 * Admin: username + password from env. User (simulator): phone number only, no OTP yet.
 */
@Injectable()
export class AuthServiceImpl implements AuthService {
  private readonly log = new Logger(AuthServiceImpl.name);
  private readonly secret: string;
  private readonly adminUser = config.auth.adminUsername;
  private readonly adminPass: string;

  constructor(
    private readonly dir: DirectoryService,
    private readonly ai: AiService,
  ) {
    // Missing AUTH_SECRET / ADMIN_PASSWORD are reported once at startup (config.ts).
    this.secret = config.auth.secret || randomBytes(32).toString('hex');
    this.adminPass = config.auth.adminPassword;
  }

  sign(s: { kind: 'admin'; sub: string } | { kind: 'user'; sub: string; phone: string; via?: string }, ttlHours: number): string {
    const payload = b64(JSON.stringify({ ...s, exp: Date.now() + ttlHours * 3600_000 }));
    return `${payload}.${this.mac(payload)}`;
  }

  verify(token: string | undefined | null): Session | null {
    if (!token) return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    const expected = this.mac(payload);
    if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    try {
      const s = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Session;
      return s.exp > Date.now() ? s : null;
    } catch {
      return null;
    }
  }

  /**
   * Signed link for a page opened from WhatsApp without a login (dealer khata share,
   * dashboard magic link). Uses its own key, so a link can never act as a session.
   */
  signLink(data: Record<string, any>, ttlHours: number): string {
    const payload = b64(JSON.stringify({ ...data, exp: Date.now() + ttlHours * 3600_000 }));
    return `${payload}.${this.mac(payload, 'link')}`;
  }

  verifyLink<T = Record<string, any>>(token: string | undefined | null): (T & { exp: number }) | null {
    if (!token) return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    const expected = this.mac(payload, 'link');
    if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    try {
      const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
      return d.exp > Date.now() ? d : null;
    } catch {
      return null;
    }
  }

  private mac(payload: string, purpose = 'session') {
    if (purpose !== 'session') return createHmac('sha256', `${this.secret}:${purpose}`).update(payload).digest('base64url');
    return createHmac('sha256', this.secret).update(payload).digest('base64url');
  }

  adminLogin(username: string, password: string) {
    const ok = !!this.adminPass && this.safeEq(username ?? '', this.adminUser) && this.safeEq(password ?? '', this.adminPass);
    if (!ok) {
      this.log.warn(`admin: LOGIN_FAILED - user: ${String(username ?? '').slice(0, 40)}`);
      throw new UnauthorizedException('Invalid username or password');
    }
    this.log.log(`admin: LOGIN - user: ${username}`);
    return { token: this.sign({ kind: 'admin', sub: username }, 12), username };
  }

  phoneLogin(rawPhone: string, via = 'phone') {
    const phone = normalizePhone(rawPhone ?? '');
    if (!/^91[6-9]\d{9}$/.test(phone)) throw new UnauthorizedException('Enter a valid 10-digit Indian mobile number');
    return { token: this.sign({ kind: 'user', sub: phone, phone, via }, 24 * 7), phone };
  }

  private safeEq(a: string, b: string) {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    return ab.length === bb.length && timingSafeEqual(ab, bb);
  }

  async me(s: Session): Promise<Wire<Me>> {
    if (s.kind === 'admin') return { kind: 'admin' as const, username: s.sub };
    const actor = await this.dir.resolve(s.phone);
    const base = { kind: 'user' as const, phone: s.phone, via: s.via ?? 'phone', aiEngine: this.ai.engineName, aiReadsImages: this.ai.readsImages };
    if (actor.kind === 'user')
      return { ...base, name: actor.user.name, role: actor.user.role, company: actor.company.name, sites: actor.sites.map((x) => x.name) };
    if (actor.kind === 'trade') return { ...base, name: actor.trade.name, role: 'TRADE', company: actor.company.name, sites: actor.sites.map((x) => x.name) };
    if (actor.kind === 'dealer') return { ...base, name: actor.dealers[0].name, role: 'DEALER', company: '', sites: [] };
    return { ...base, name: null, role: 'UNKNOWN', company: '', sites: [] };
  }
}
