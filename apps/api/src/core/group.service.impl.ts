import { Injectable, OnModuleInit } from '@nestjs/common';
import { normalizePhone } from '../common/util';
import { Group } from '../schemas';
import { GroupRepository } from '../repositories';
import { GroupService, GROUP_PREFIX, groupKey, isGroupKey } from './group.service';
import { isRecordId } from '../repositories';

/**
 * Group chats. Keeps an in-memory member index so the live stream can decide, synchronously,
 * which sessions may see a group message.
 */
@Injectable()
export class GroupServiceImpl implements GroupService, OnModuleInit {
  private readonly members = new Map<string, Set<string>>();

  constructor(private readonly groups: GroupRepository) {}

  async onModuleInit() {
    const all = await this.groups.allActiveMembers();
    for (const g of all) this.index(g);
  }

  private index(g: Pick<Group, 'id' | 'members'>) {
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
    if (!isRecordId(id)) return null;
    return this.groups.activeById(id);
  }

  async byExternal(channel: string, externalId: string) {
    return this.groups.activeByExternal(channel, externalId);
  }

  async forPhone(phone: string) {
    return this.groups.activeForPhone(phone);
  }

  async forCompany(companyId: string) {
    return this.groups.activeOf(companyId);
  }

  async create(p: {
    companyId: string;
    name: string;
    siteId?: string | null;
    channel: string;
    members: string[];
    createdBy: string;
    externalId?: string | null;
    requestId?: string | null;
    inviteLink?: string | null;
  }) {
    const members = [...new Set(p.members.map(normalizePhone).filter(Boolean))];
    const g = await this.groups.create({ ...p, name: p.name.trim().slice(0, 60), members });
    const doc = g;
    this.index(doc);
    return doc;
  }

  // Group changes by id: callers check the phone is a member first (web.controller).
  async addMembers(id: string, phones: string[]) {
    const clean = phones.map(normalizePhone).filter(Boolean);
    const g = await this.groups.addMembers(id, clean);
    if (g) this.index(g);
    return g;
  }

  async removeMember(id: string, phone: string) {
    const g = await this.groups.removeMember(id, normalizePhone(phone));
    if (g) this.index(g);
    return g;
  }

  async update(id: string, patch: Partial<Pick<Group, 'name' | 'siteId' | 'externalId' | 'inviteLink'>>) {
    const g = await this.groups.update(id, patch);
    if (g) this.index(g);
    return g;
  }
}
