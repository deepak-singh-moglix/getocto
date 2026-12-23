import { Injectable, Logger } from '@nestjs/common';
import { maskPhones } from '../common/instrument';
import { Types } from 'mongoose';
import { Lang } from '../common/i18n';
import { fuzzyPick, normalizePhone, titleCase } from '../common/util';
import { AwaitingType, ConversationState, Site, User } from '../schemas';
import { CompanyRepository, ConversationStateRepository, DealerRepository, SiteRepository, TradeRepository, UserRepository } from '../repositories';
import { DirectoryService, Actor } from './directory.service';

/** Who is who: companies, sites, owners, supervisors, dealers. */
@Injectable()
export class DirectoryServiceImpl implements DirectoryService {
  private readonly log = new Logger(DirectoryService.name);
  constructor(
    private readonly companies: CompanyRepository,
    private readonly sites: SiteRepository,
    private readonly users: UserRepository,
    private readonly dealers: DealerRepository,
    private readonly trades: TradeRepository,
    private readonly states: ConversationStateRepository,
  ) {}

  /** Who is messaging: looked up by phone across all companies (a phone belongs to one). */
  async resolve(phone: string): Promise<Actor> {
    const user = await this.users.activeByPhone(phone);
    if (user) {
      const company = await this.companies.byId(user.companyId);
      const sites = await this.sitesFor(user);
      return { kind: 'user', user, company: company!, sites };
    }
    const trade = await this.trades.activeByPhone(phone);
    if (trade) {
      const company = await this.companies.byId(trade.companyId);
      const sites = await this.sites.byIds(trade.companyId, trade.siteIds, true);
      return { kind: 'trade', phone, trade, company: company!, sites };
    }
    const dealers = await this.dealers.byPhoneAnyCompany(phone);
    if (dealers.length) return { kind: 'dealer', phone, dealers };
    return { kind: 'unknown', phone };
  }

  /** Sites this user can post to: all company sites for the owner, mapped sites for a supervisor. */
  async sitesFor(user: User): Promise<Site[]> {
    return user.role === 'OWNER' ? this.sites.activeOf(user.companyId) : this.sites.byIds(user.companyId, user.siteIds, true);
  }

  matchSite(name: string | null | undefined, sites: Site[]): Site | undefined {
    return fuzzyPick(name, sites, (s) => [s.name, ...(s.aliases ?? [])]);
  }

  async state(phone: string) {
    return (
      (await this.states.byPhone(phone)) ?? ({ phone, channel: 'web', awaiting: null, activeSiteId: null, lastAction: null } as unknown as ConversationState)
    );
  }

  async setState(phone: string, patch: Partial<ConversationState>) {
    await this.states.patch(phone, patch);
  }

  async setAwaiting(phone: string, type: AwaitingType | null, data?: any, ttlMinutes = 180) {
    await this.setState(phone, {
      awaiting: type ? { type, data, expiresAt: new Date(Date.now() + ttlMinutes * 60_000) } : null,
    });
  }

  async setActiveSite(phone: string, siteId: Types.ObjectId) {
    await this.setState(phone, { activeSiteId: siteId });
  }

  async setLastAction(phone: string, kind: string, id: string) {
    await this.setState(phone, { lastAction: { kind, id, at: new Date() } });
  }

  async createCompany(ownerPhone: string, ownerName: string, companyName: string) {
    const companyId = new Types.ObjectId();
    const owner = await this.users.create({
      phone: normalizePhone(ownerPhone),
      name: titleCase(ownerName),
      companyId,
      role: 'OWNER',
      siteIds: [],
    });
    const company = await this.companies.create({ _id: companyId, name: companyName.trim(), ownerId: owner._id });
    return { company: company.toObject(), owner: owner.toObject() };
  }

  async addSite(companyId: Types.ObjectId, name: string) {
    const clean = titleCase(name.trim());
    const existing = await this.sites.byName(companyId, clean);
    if (existing) return { site: existing, created: false };
    const site = await this.sites.create({ companyId, name: clean });
    return { site: site.toObject(), created: true };
  }

  async addSupervisor(companyId: Types.ObjectId, name: string, phone: string, siteIds: Types.ObjectId[]) {
    const p = normalizePhone(phone);
    const existing = await this.users.docByPhone(p);
    if (existing) {
      if (!existing.companyId.equals(companyId)) throw new Error('Ye number kisi aur company se juda hai.');
      if (existing.role === 'SUPERVISOR') {
        const ids = new Set(existing.siteIds.map(String));
        siteIds.forEach((s) => ids.add(String(s)));
        existing.siteIds = [...ids].map((s) => new Types.ObjectId(s));
        existing.active = true;
        await existing.save();
      }
      this.log.log(`people: SUPERVISOR_UPDATED - ${existing.name} - ${maskPhones(p)} - role: ${existing.role} - sites: ${existing.siteIds.length}`);
      return { user: existing.toObject(), created: false };
    }
    const user = await this.users.create({ phone: p, name: titleCase(name), companyId, role: 'SUPERVISOR', siteIds });
    this.log.log(`people: SUPERVISOR_ADDED - ${user.name} - ${maskPhones(p)} - company: ${companyId} - sites: ${siteIds.length}`);
    return { user: user.toObject(), created: true };
  }

  async upsertDealer(companyId: Types.ObjectId, name: string, phone?: string | null) {
    const all = await this.dealers.ofCompany(companyId);
    const found = fuzzyPick(name, all, (d) => [d.name]);
    if (found) {
      if (phone && !found.phone) {
        await this.dealers.setPhone(companyId, found._id, normalizePhone(phone));
        found.phone = normalizePhone(phone);
      }
      return { dealer: found, created: false };
    }
    const d = await this.dealers.create({ companyId, name: titleCase(name), phone: phone ? normalizePhone(phone) : null });
    this.log.log(`people: DEALER_ADDED - ${d.name} - ${phone ? maskPhones(normalizePhone(phone)) : 'no phone'} - company: ${companyId}`);
    return { dealer: d.toObject(), created: true };
  }

  async addTrade(companyId: Types.ObjectId, name: string, phone: string, trade: string, siteIds: Types.ObjectId[]) {
    const p = normalizePhone(phone);
    if (await this.users.phoneInUse(p)) throw new Error('Ye number pehle se Malik/Supervisor ke roop mein hai.');
    const existing = await this.trades.docByPhone(p);
    if (existing) {
      if (!existing.companyId.equals(companyId)) throw new Error('Ye number kisi aur company se juda hai.');
      existing.trade = trade;
      existing.active = true;
      const ids = new Set([...existing.siteIds, ...siteIds].map(String));
      existing.siteIds = [...ids].map((s) => new Types.ObjectId(s));
      await existing.save();
      return { trade: existing.toObject(), created: false };
    }
    const t = await this.trades.create({ companyId, name: titleCase(name), phone: p, trade, siteIds });
    this.log.log(`people: TRADE_ADDED - ${t.name} (${trade}) - ${maskPhones(p)} - company: ${companyId} - sites: ${siteIds.length}`);
    return { trade: t.toObject(), created: true };
  }

  async companyTrades(companyId: Types.ObjectId) {
    return this.trades.activeOf(companyId);
  }

  async companyDealers(companyId: Types.ObjectId) {
    return this.dealers.ofCompany(companyId);
  }

  async companySupervisors(companyId: Types.ObjectId) {
    return this.users.activeSupervisorsOf(companyId);
  }

  async owner(companyId: Types.ObjectId) {
    return this.users.ownerOf(companyId);
  }

  async setUserLanguage(companyId: Types.ObjectId, userId: Types.ObjectId | string, language: Lang | null) {
    await this.users.setLanguage(companyId, userId, language);
    this.log.log(`language: USER_SET - user: ${userId} - language: ${language ?? 'company default'}`);
  }

  async setCompanyLanguage(companyId: Types.ObjectId, language: Lang) {
    await this.companies.setLanguage(companyId, language);
    this.log.log(`language: COMPANY_SET - company: ${companyId} - language: ${language}`);
  }
}
