import { Injectable, OnModuleInit } from '@nestjs/common';
import { Types } from 'mongoose';
import { normalizePhone } from '../common/util';
import { Group } from '../schemas';
import { GroupRepository } from '../repositories';

export const GROUP_PREFIX = 'g:';
export const groupKey = (g: { _id: Types.ObjectId | string }) => `${GROUP_PREFIX}${String(g._id)}`;
export const isGroupKey = (k: string | null | undefined) => !!k && k.startsWith(GROUP_PREFIX);

/**
 * Group chats. Keeps an in-memory member index so the live stream can decide, synchronously,
 * which sessions may see a group message.
 */
@Injectable()
export class GroupService implements OnModuleInit {
  private readonly members = new Map<string, Set<string>>();

  constructor(private readonly groups: GroupRepository) {}

  async onModuleInit() {
    const all = await this.groups.allActiveMembers();
    for (const g of all) this.index(g);
  }

  private index(g: Pick<Group, '_id' | 'members'>) {
    this.members.set(groupKey(g), new Set(g.members));
  }

  /** Is `phone` a member of the conversation `key` (a group key)? */
  isMember(key: string, phone: string) {
    return this.members.get(key)?.has(phone) ?? false;
  }

  memberPhones(key: string) {
    return [...(this.members.get(key) ?? [])];
  }

  async byKey(key: string) {
    if (!isGroupKey(key)) return null;
    const id = key.slice(GROUP_PREFIX.length);
    if (!Types.ObjectId.isValid(id)) return null;
    return this.groups.activeById(id);
  }

  async byExternal(channel: string, externalId: string) {
    return this.groups.activeByExternal(channel, externalId);
  }

  async forPhone(phone: string) {
    return this.groups.activeForPhone(phone);
  }

  async forCompany(companyId: Types.ObjectId) {
    return this.groups.activeOf(companyId);
  }

  async create(p: {
    companyId: Types.ObjectId;
    name: string;
    siteId?: Types.ObjectId | null;
    channel: string;
    members: string[];
    createdBy: Types.ObjectId;
    externalId?: string | null;
    requestId?: string | null;
    inviteLink?: string | null;
  }) {
    const members = [...new Set(p.members.map(normalizePhone).filter(Boolean))];
    const g = await this.groups.create({ ...p, name: p.name.trim().slice(0, 60), members });
    const doc = g.toObject();
    this.index(doc);
    return doc;
  }

  // Group changes by id: callers check the phone is a member first (web.controller).
  async addMembers(id: Types.ObjectId, phones: string[]) {
    const clean = phones.map(normalizePhone).filter(Boolean);
    const g = await this.groups.addMembers(id, clean);
    if (g) this.index(g);
    return g;
  }

  async removeMember(id: Types.ObjectId, phone: string) {
    const g = await this.groups.removeMember(id, normalizePhone(phone));
    if (g) this.index(g);
    return g;
  }

  async update(id: Types.ObjectId, patch: Partial<Pick<Group, 'name' | 'siteId' | 'externalId' | 'inviteLink'>>) {
    const g = await this.groups.update(id, patch);
    if (g) this.index(g);
    return g;
  }
}
