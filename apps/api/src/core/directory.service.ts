import { Types } from 'mongoose';
import { Lang } from '../common/i18n';
import { AwaitingType, Company, ConversationState, Dealer, Site, Trade, User } from '../schemas';

export type Actor =
  | { kind: 'user'; user: User; company: Company; sites: Site[] }
  | { kind: 'dealer'; phone: string; dealers: Dealer[] }
  | { kind: 'trade'; phone: string; trade: Trade; company: Company; sites: Site[] }
  | { kind: 'unknown'; phone: string };

export { escapeRe } from '../common/util';

/** Who is who: companies, sites, owners, supervisors, dealers. */
export abstract class DirectoryService {
  /** Who is messaging: looked up by phone across all companies (a phone belongs to one). */
  abstract resolve(phone: string): Promise<Actor>;
  /** Sites this user can post to: all company sites for the owner, mapped sites for a supervisor. */
  abstract sitesFor(user: User): Promise<Site[]>;
  abstract matchSite(name: string | null | undefined, sites: Site[]): Site | undefined;
  abstract state(phone: string): Promise<ConversationState>;
  abstract setState(phone: string, patch: Partial<ConversationState>): Promise<void>;
  abstract setAwaiting(phone: string, type: AwaitingType | null, data?: any, ttlMinutes?: number): Promise<void>;
  abstract setActiveSite(phone: string, siteId: Types.ObjectId): Promise<void>;
  abstract setLastAction(phone: string, kind: string, id: string): Promise<void>;
  abstract createCompany(
    ownerPhone: string,
    ownerName: string,
    companyName: string,
  ): Promise<{
    company: Company;
    owner: User;
  }>;
  abstract addSite(
    companyId: Types.ObjectId,
    name: string,
  ): Promise<{
    site: Site;
    created: boolean;
  }>;
  abstract addSupervisor(
    companyId: Types.ObjectId,
    name: string,
    phone: string,
    siteIds: Types.ObjectId[],
  ): Promise<{
    user: User;
    created: boolean;
  }>;
  abstract upsertDealer(
    companyId: Types.ObjectId,
    name: string,
    phone?: string | null,
  ): Promise<{
    dealer: Dealer;
    created: boolean;
  }>;
  abstract addTrade(
    companyId: Types.ObjectId,
    name: string,
    phone: string,
    trade: string,
    siteIds: Types.ObjectId[],
  ): Promise<{
    trade: Trade;
    created: boolean;
  }>;
  abstract companyTrades(companyId: Types.ObjectId): Promise<Trade[]>;
  abstract companyDealers(companyId: Types.ObjectId): Promise<Dealer[]>;
  abstract companySupervisors(companyId: Types.ObjectId): Promise<User[]>;
  abstract owner(companyId: Types.ObjectId): Promise<User | null>;
  /** One person's reply language; null = follow the company's default. */
  abstract setUserLanguage(companyId: Types.ObjectId, userId: Types.ObjectId | string, language: Lang | null): Promise<void>;
  /** The company's default reply language. */
  abstract setCompanyLanguage(companyId: Types.ObjectId, language: Lang): Promise<void>;
}
