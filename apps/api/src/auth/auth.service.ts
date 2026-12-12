import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { normalizePhone } from '../common/util';

export type Session = { kind: 'admin'; sub: string; exp: number } | { kind: 'user'; sub: string; phone: string; exp: number; via?: string };

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/**
 * Stateless signed tokens (HMAC-SHA256, JWT-like `payload.signature`).
 * Admin: username + password from env. User (simulator): phone number only, no OTP yet.
 */
@Injectable()
export class AuthService {
  private readonly log = new Logger(AuthService.name);
  private readonly secret: string;
  private readonly adminUser = process.env.ADMIN_USERNAME || 'admin';
  private readonly adminPass: string;

  constructor() {
    this.secret = process.env.AUTH_SECRET || randomBytes(32).toString('hex');
    if (!process.env.AUTH_SECRET) this.log.warn('AUTH_SECRET not set: using a random one, sessions end on restart');
    this.adminPass = process.env.ADMIN_PASSWORD || '';
    if (!this.adminPass) this.log.warn('ADMIN_PASSWORD not set: admin login is disabled');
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
    const ok =
      !!this.adminPass &&
      this.safeEq(username ?? '', this.adminUser) &&
      this.safeEq(password ?? '', this.adminPass);
    if (!ok) throw new UnauthorizedException('Invalid username or password');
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
}
