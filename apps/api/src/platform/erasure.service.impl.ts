import { BadRequestException, ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHash, randomInt } from 'crypto';
import type { ErasureCodeSent, ErasureItem, ErasurePreview, ErasureResult, ErasureScope } from '@octo/shared';
import { normalizePhone } from '../common/util';
import { MessagingService } from '../core/messaging.service';
import {
  CollectionCounts,
  CompanyRepository,
  DealerRepository,
  ErasureRepository,
  SubscriptionRepository,
  TradeRepository,
  UserRepository,
} from '../repositories';
import { Company, Dealer, Trade, User } from '../schemas';
import { ERASE_CODE_MINUTES, ERASE_MAX_TRIES, ERASE_RESEND_SECONDS, ErasureService } from './erasure.service';

/** What each collection is called on the admin screen, in the order shown. */
export const ERASE_LABELS: [string, string][] = [
  ['Company', 'Company'],
  ['Site', 'Sites'],
  ['User', 'Team logins (owner and supervisors)'],
  ['Dealer', 'Dealers'],
  ['Trade', 'Trades (plumber, electrician…)'],
  ['Group', 'Group chats'],
  ['LedgerEntry', 'Ledger entries'],
  ['Payee', 'Payees'],
  ['UpiPayment', 'UPI payments'],
  ['MaterialReceipt', 'Material deliveries'],
  ['Indent', 'Material indents'],
  ['StockEntry', 'Stock entries'],
  ['StockRegister', 'Stock registers'],
  ['DailyProgress', 'Daily progress reports'],
  ['Worker', 'Workers'],
  ['Attendance', 'Attendance (haazri)'],
  ['WageSheet', 'Wage sheets'],
  ['TradeJob', 'Trade jobs and payouts'],
  ['Transfer', 'Transfers between sites'],
  ['Rental', 'Rentals'],
  ['RaBill', 'RA bills'],
  ['Alert', 'Alerts'],
  ['Subscription', 'Subscription'],
  ['BillingPayment', 'Billing payments'],
  ['CouponRedemption', 'Coupon uses'],
  ['PdfShare', 'Shared PDFs'],
  ['Media', 'Photos, voice notes and files (records)'],
  ['ConversationState', 'Chat state'],
  ['MessageLog', 'Chat messages'],
  ['MessageTrace', 'Message traces'],
  ['LlmCall', 'AI reading log'],
  ['Lead', 'Website demo requests'],
];

/** Razorpay states in which the customer can still be charged. */
const CHARGEABLE = ['authenticated', 'active', 'pending', 'halted'];

/** Counts from several sweeps, added up and labelled; zeros left out. */
export function itemsOf(...parts: CollectionCounts[]): ErasureItem[] {
  const sum: CollectionCounts = {};
  for (const p of parts) for (const [k, n] of Object.entries(p)) sum[k] = (sum[k] ?? 0) + n;
  const order = ERASE_LABELS.map(([k]) => k);
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length);
  return Object.keys(sum)
    .filter((k) => sum[k] > 0)
    .sort((a, b) => rank(a) - rank(b))
    .map((k) => ({ label: ERASE_LABELS.find(([m]) => m === k)?.[1] ?? k, count: sum[k] }));
}

/** What the number is in OCTO, found from its records. */
export interface Footprint {
  phone: string;
  user: User | null;
  dealers: Dealer[];
  trades: Trade[];
  /** The company, when the number is its owner. */
  company: Company | null;
}

export function scopeOf(f: Footprint, chats: number): ErasureScope {
  if (f.company) return 'company';
  if (f.user || f.dealers.length || f.trades.length) return 'person';
  return chats > 0 ? 'chats' : 'none';
}

/** Identifies what a code was sent for: if the number's accounts change, the code no longer fits. */
export function fingerprintOf(f: Footprint): string {
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();
  return JSON.stringify({ u: f.user?.id ?? null, r: f.user?.role ?? null, c: f.company?.id ?? null, d: ids(f.dealers), t: ids(f.trades) });
}

export function rolesOf(f: Footprint, names: Map<string, string>): string[] {
  const of = (id: string) => names.get(String(id)) ?? 'a deleted company';
  const out: string[] = [];
  if (f.user)
    out.push(f.user.role === 'OWNER' ? `Owner of ${of(f.user.companyId)}` : `Supervisor at ${of(f.user.companyId)}${f.user.active ? '' : ' (removed)'}`);
  for (const d of f.dealers) out.push(`Dealer ${d.name} for ${of(d.companyId)}`);
  for (const t of f.trades) out.push(`${t.trade} ${t.name} for ${of(t.companyId)}`);
  return out;
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

interface PendingCode {
  hash: string;
  exp: number;
  sentAt: number;
  tries: number;
  fingerprint: string;
}

/** Everything one delete needs: who the number is, what goes, and which phones' chats go with it. */
interface Plan {
  f: Footprint;
  scope: ErasureScope;
  phones: string[];
  convs: string[];
  preview: ErasurePreview;
}

@Injectable()
export class ErasureServiceImpl implements ErasureService {
  private readonly log = new Logger(ErasureService.name);
  private readonly codes = new Map<string, PendingCode>();

  constructor(
    private readonly erasure: ErasureRepository,
    private readonly users: UserRepository,
    private readonly dealers: DealerRepository,
    private readonly trades: TradeRepository,
    private readonly companies: CompanyRepository,
    private readonly subs: SubscriptionRepository,
    private readonly messaging: MessagingService,
  ) {}

  async preview(raw: string): Promise<ErasurePreview> {
    return (await this.plan(phoneOf(raw))).preview;
  }

  async sendCode(raw: string): Promise<ErasureCodeSent> {
    const phone = phoneOf(raw);
    const p = await this.plan(phone);
    if (p.scope === 'none') throw new BadRequestException('OCTO has nothing stored for this number.');
    if (p.preview.blockers.length) throw new ConflictException(p.preview.blockers[0]);
    const prev = this.codes.get(phone);
    const wait = prev ? Math.ceil((prev.sentAt + ERASE_RESEND_SECONDS * 1000 - Date.now()) / 1000) : 0;
    if (wait > 0) throw new BadRequestException(`Wait ${wait} s before sending another code.`);
    const code = String(randomInt(100000, 1000000));
    const now = Date.now();
    this.codes.set(phone, { hash: sha(code), exp: now + ERASE_CODE_MINUTES * 60_000, sentAt: now, tries: 0, fingerprint: fingerprintOf(p.f) });
    const what = p.f.company ? `aapki company *${p.f.company.name}* ka sab data (sites, hisaab, team, chats)` : 'is number ka OCTO account aur chats';
    const text =
      `⚠️ *OCTO: data delete karne ka code*\n\n*${code}*\n\nIs code se ${what} hamesha ke liye delete ho jayega. ` +
      `Code ${ERASE_CODE_MINUTES} minute chalega.\n\nAgar aapne delete nahi maanga, ye code kisi ko na batayein.`;
    await this.messaging.sendProactive(
      phone,
      { kind: 'text', text },
      { kind: 'template', name: 'octo_login_otp', language: 'en', params: [code], copyCode: code, preview: text },
    );
    this.log.log(`erase: CODE_SENT - to: ${phone} - scope: ${p.scope} - valid: ${ERASE_CODE_MINUTES} min`);
    return { sentTo: `+${phone}`, validMinutes: ERASE_CODE_MINUTES, resendInSeconds: ERASE_RESEND_SECONDS };
  }

  async erase(raw: string, code: string): Promise<ErasureResult> {
    const phone = phoneOf(raw);
    const pending = this.checkCode(phone, code);
    const p = await this.plan(phone);
    if (fingerprintOf(p.f) !== pending.fingerprint) {
      this.codes.delete(phone);
      throw new ConflictException('This number’s accounts changed after the code was sent. Review it again and send a new code.');
    }
    if (p.preview.blockers.length) throw new ConflictException(p.preview.blockers[0]);
    this.codes.delete(phone);
    const deleted = await this.run(p);
    const total = deleted.reduce((a, i) => a + i.count, 0);
    this.log.warn(`erase: DONE - phone: ${phone} - scope: ${p.scope} - company: ${p.f.company?.name ?? '-'} - records: ${total}`);
    return { phone: `+${phone}`, scope: p.scope, deleted, total };
  }

  /** The pending code for this number, if `code` matches it (counts a wrong try). */
  private checkCode(phone: string, code: string): PendingCode {
    const c = this.codes.get(phone);
    if (!c || c.exp < Date.now() || c.tries >= ERASE_MAX_TRIES) {
      this.codes.delete(phone);
      this.log.warn(`erase: CODE_EXPIRED - ${phone}${c ? ` - tries: ${c.tries}` : ' - none sent'}`);
      throw new UnauthorizedException('The code has expired. Send a new one.');
    }
    c.tries++;
    if (sha(String(code ?? '').trim()) !== c.hash) {
      this.log.warn(`erase: WRONG_CODE - ${phone} - tries: ${c.tries}`);
      throw new UnauthorizedException(`Wrong code. ${ERASE_MAX_TRIES - c.tries} tries left.`);
    }
    return c;
  }

  /** Deletes in an order that can simply be run again if it stops half way: the company (owner login last), then the chats. */
  private async run(p: Plan): Promise<ErasureItem[]> {
    const { f } = p;
    const company = f.company ? await this.erasure.eraseCompany(f.company.id) : {};
    const person: CollectionCounts = {};
    if (f.user && f.user.role !== 'OWNER') person.User = (await this.users.closeLogin(f.user.companyId, f.user.id)).modifiedCount;
    person.Dealer = await this.dealers.forgetPhoneAnyCompany(f.phone);
    person.Trade = await this.trades.closeLoginsAnyCompany(f.phone);
    person.Group = await this.erasure.leaveAllGroups(f.phone);
    const chats = await this.erasure.eraseChats(p.phones, p.convs);
    return [...itemsOf(company, chats), ...personItems(person)];
  }

  private async plan(phone: string): Promise<Plan> {
    const [user, dealers, trades] = await Promise.all([
      this.users.byPhoneAnyCompany(phone),
      this.dealers.byPhoneAnyCompany(phone),
      this.trades.allByPhoneAnyCompany(phone),
    ]);
    const company = user?.role === 'OWNER' ? await this.companies.byId(user.companyId) : null;
    const f: Footprint = { phone, user, dealers, trades, company };
    const cid = company?.id;
    const { phones, convs } = cid ? await this.companyChats(cid, phone) : { phones: [phone], convs: [] };
    const [companyCounts, chats, groups] = await Promise.all([
      cid ? this.erasure.countCompany(cid) : Promise.resolve({} as CollectionCounts),
      this.erasure.countChats(phones, convs, cid),
      this.erasure.countGroupsWith(phone, cid),
    ]);
    const chatTotal = Object.values(chats).reduce((a, n) => a + n, 0);
    const scope = scopeOf(f, chatTotal);
    const preview = await this.previewOf(f, scope, companyCounts, chats, groups);
    return { f, scope, phones, convs, preview };
  }

  /** The owner's company: chats of its people (and of dealers and trades no other company knows), and its group chats. */
  private async companyChats(cid: string, phone: string) {
    const [team, dealers, trades, convs] = await Promise.all([
      this.users.ofCompany(cid),
      this.dealers.ofCompany(cid),
      this.trades.ofCompany(cid),
      this.erasure.groupKeysOf(cid),
    ]);
    const outside = [...dealers.map((d) => d.phone), ...trades.map((t) => t.phone)].filter((p): p is string => !!p);
    const phones = new Set([phone, ...team.map((u) => u.phone), ...(await this.erasure.onlyIn(cid, outside))]);
    return { phones: [...phones], convs };
  }

  private async previewOf(f: Footprint, scope: ErasureScope, company: CollectionCounts, chats: CollectionCounts, groups: number): Promise<ErasurePreview> {
    const ids = [f.user?.companyId, ...f.dealers.map((d) => d.companyId), ...f.trades.map((t) => t.companyId)].filter((x): x is string => !!x);
    const names = new Map((await this.companies.names([...new Set(ids.map(String))])).map((c) => [String(c.id), c.name]));
    const person: CollectionCounts = {
      User: f.user && f.user.role !== 'OWNER' ? 1 : 0,
      Dealer: f.dealers.length,
      Trade: f.trades.length,
      Group: groups,
    };
    return {
      phone: `+${f.phone}`,
      scope,
      roles: rolesOf(f, names),
      company: f.company ? { id: f.company.id, name: f.company.name, people: company.User ?? 0, sites: company.Site ?? 0 } : null,
      items: [...itemsOf(company, chats), ...personItems(person)],
      kept: keptOf(f, names),
      blockers: f.company ? await this.blockers(f.company.id) : [],
    };
  }

  private async blockers(companyId: string): Promise<string[]> {
    const sub = await this.subs.ofCompany(companyId);
    if (sub?.razorpaySubscriptionId && CHARGEABLE.includes(sub.razorpayStatus ?? ''))
      return [
        `Razorpay subscription ${sub.razorpaySubscriptionId} is ${sub.razorpayStatus}. Cancel it on the customer page first, or Razorpay keeps charging.`,
      ];
    return [];
  }
}

/** A 10-digit Indian number or a full number with country code, as digits. */
export function phoneOf(raw: string): string {
  const phone = normalizePhone(String(raw ?? ''));
  if (!/^\d{11,15}$/.test(phone)) throw new BadRequestException('Enter a 10-digit mobile number, or the full number with country code.');
  return phone;
}

/** A supervisor, dealer or trade: what changes on their records (they stay, without the phone). */
function personItems(c: CollectionCounts): ErasureItem[] {
  const out: ErasureItem[] = [];
  if (c.User) out.push({ label: 'Supervisor login closed (name stays in the books)', count: c.User });
  if (c.Dealer) out.push({ label: 'Dealer phone removed (dealer name stays in the books)', count: c.Dealer });
  if (c.Trade) out.push({ label: 'Trade login closed (name stays in the books)', count: c.Trade });
  if (c.Group) out.push({ label: 'Group chats left', count: c.Group });
  return out;
}

export function keptOf(f: Footprint, names: Map<string, string>): string[] {
  const out: string[] = [];
  if (f.company) {
    out.push('Photos, voice notes and bills stay in file storage, but nothing links to them any more (OCTO has no permission to delete files).');
    out.push('Plans, coupons and the Razorpay webhook log are shared by all customers and stay.');
  }
  const others = [
    ...(f.user && f.user.role !== 'OWNER' ? [f.user.companyId] : []),
    ...f.dealers.map((d) => d.companyId),
    ...f.trades.map((t) => t.companyId),
  ].map((id) => names.get(String(id)) ?? 'the company');
  if (others.length) {
    out.push(`What they recorded stays in ${[...new Set(others)].join(', ')}’s books, under their name.`);
    out.push('Messages they sent in group chats stay in those groups.');
  }
  return out;
}
