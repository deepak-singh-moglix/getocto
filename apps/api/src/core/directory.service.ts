import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { fuzzyPick, normalizePhone, titleCase } from '../common/util';
import { AwaitingType, Company, ConversationState, Dealer, Site, Trade, User } from '../schemas';
import { ANY_COMPANY } from './tenancy';

export type Actor =
  | { kind: 'user'; user: User; company: Company; sites: Site[] }
  | { kind: 'dealer'; phone: string; dealers: Dealer[] }
  | { kind: 'trade'; phone: string; trade: Trade; company: Company; sites: Site[] }
  | { kind: 'unknown'; phone: string };

/** Who is who: companies, sites, owners, supervisors, dealers. */
@Injectable()
export class DirectoryService {
  constructor(
    @InjectModel('Company') readonly companies: Model<Company>,
    @InjectModel('Site') readonly sites: Model<Site>,
    @InjectModel('User') readonly users: Model<User>,
    @InjectModel('Dealer') readonly dealers: Model<Dealer>,
    @InjectModel('Trade') readonly trades: Model<Trade>,
    @InjectModel('ConversationState') readonly states: Model<ConversationState>,
  ) {}

  /** Who is messaging: looked up by phone across all companies (a phone belongs to one). */
  async resolve(phone: string): Promise<Actor> {
    const user = await this.users.findOne({ phone, active: true }).setOptions(ANY_COMPANY).lean();
    if (user) {
      const company = await this.companies.findById(user.companyId).lean();
      const sites = await this.sitesFor(user);
      return { kind: 'user', user, company: company!, sites };
    }
    const trade = await this.trades.findOne({ phone, active: true }).setOptions(ANY_COMPANY).lean();
    if (trade) {
      const company = await this.companies.findById(trade.companyId).lean();
      const sites = await this.sites.find({ companyId: trade.companyId, _id: { $in: trade.siteIds }, active: true }).lean();
      return { kind: 'trade', phone, trade, company: company!, sites };
    }
    const dealers = await this.dealers.find({ phone }).setOptions(ANY_COMPANY).lean();
    if (dealers.length) return { kind: 'dealer', phone, dealers };
    return { kind: 'unknown', phone };
  }

  /** Sites this user can post to: all company sites for the owner, mapped sites for a supervisor. */
  async sitesFor(user: User): Promise<Site[]> {
    const q: any = { companyId: user.companyId, active: true };
    if (user.role !== 'OWNER') q._id = { $in: user.siteIds };
    return this.sites.find(q).sort({ createdAt: 1 }).lean();
  }

  matchSite(name: string | null | undefined, sites: Site[]): Site | undefined {
    return fuzzyPick(name, sites, (s) => [s.name, ...(s.aliases ?? [])]);
  }

  async state(phone: string) {
    return (
      (await this.states.findOne({ phone }).lean()) ??
      ({ phone, channel: 'web', awaiting: null, activeSiteId: null, lastAction: null } as unknown as ConversationState)
    );
  }

  async setState(phone: string, patch: Partial<ConversationState>) {
    await this.states.updateOne({ phone }, { $set: patch }, { upsert: true });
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
    const existing = await this.sites.findOne({ companyId, name: new RegExp(`^${escapeRe(clean)}$`, 'i') }).lean();
    if (existing) return { site: existing, created: false };
    const site = await this.sites.create({ companyId, name: clean });
    return { site: site.toObject(), created: true };
  }

  async addSupervisor(companyId: Types.ObjectId, name: string, phone: string, siteIds: Types.ObjectId[]) {
    const p = normalizePhone(phone);
    const existing = await this.users.findOne({ phone: p }).setOptions(ANY_COMPANY);
    if (existing) {
      if (!existing.companyId.equals(companyId)) throw new Error('Ye number kisi aur company se juda hai.');
      if (existing.role === 'SUPERVISOR') {
        const ids = new Set(existing.siteIds.map(String));
        siteIds.forEach((s) => ids.add(String(s)));
        existing.siteIds = [...ids].map((s) => new Types.ObjectId(s));
        existing.active = true;
        await existing.save();
      }
      return { user: existing.toObject(), created: false };
    }
    const user = await this.users.create({ phone: p, name: titleCase(name), companyId, role: 'SUPERVISOR', siteIds });
    return { user: user.toObject(), created: true };
  }

  async upsertDealer(companyId: Types.ObjectId, name: string, phone?: string | null) {
    const all = await this.dealers.find({ companyId }).lean();
    const found = fuzzyPick(name, all, (d) => [d.name]);
    if (found) {
      if (phone && !found.phone) {
        await this.dealers.updateOne({ _id: found._id, companyId }, { $set: { phone: normalizePhone(phone) } });
        found.phone = normalizePhone(phone);
      }
      return { dealer: found, created: false };
    }
    const d = await this.dealers.create({ companyId, name: titleCase(name), phone: phone ? normalizePhone(phone) : null });
    return { dealer: d.toObject(), created: true };
  }

  async addTrade(companyId: Types.ObjectId, name: string, phone: string, trade: string, siteIds: Types.ObjectId[]) {
    const p = normalizePhone(phone);
    if (await this.users.exists({ phone: p, active: true }).setOptions(ANY_COMPANY)) throw new Error('Ye number pehle se Malik/Supervisor ke roop mein hai.');
    const existing = await this.trades.findOne({ phone: p }).setOptions(ANY_COMPANY);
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
    return { trade: t.toObject(), created: true };
  }

  async companyTrades(companyId: Types.ObjectId) {
    return this.trades.find({ companyId, active: true }).lean();
  }

  async companyDealers(companyId: Types.ObjectId) {
    return this.dealers.find({ companyId }).lean();
  }

  async companySupervisors(companyId: Types.ObjectId) {
    return this.users.find({ companyId, role: 'SUPERVISOR', active: true }).lean();
  }

  async owner(companyId: Types.ObjectId) {
    return this.users.findOne({ companyId, role: 'OWNER' }).lean();
  }
}

export function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
