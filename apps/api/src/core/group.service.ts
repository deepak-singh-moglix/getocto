import { Types } from 'mongoose';
import { Group } from '../schemas';

export const GROUP_PREFIX = 'g:';

export const groupKey = (g: { _id: Types.ObjectId | string }) => `${GROUP_PREFIX}${String(g._id)}`;

export const isGroupKey = (k: string | null | undefined) => !!k && k.startsWith(GROUP_PREFIX);

/**
 * Group chats. Keeps an in-memory member index so the live stream can decide, synchronously,
 * which sessions may see a group message.
 */
export abstract class GroupService {
  /** Is `phone` a member of the conversation `key` (a group key)? */
  abstract isMember(key: string, phone: string): boolean;
  abstract memberPhones(key: string): string[];
  abstract byKey(key: string): Promise<Group | null>;
  abstract byExternal(channel: string, externalId: string): Promise<Group | null>;
  abstract forPhone(phone: string): Promise<Group[]>;
  abstract forCompany(companyId: Types.ObjectId): Promise<Group[]>;
  abstract create(p: {
    companyId: Types.ObjectId;
    name: string;
    siteId?: Types.ObjectId | null;
    channel: string;
    members: string[];
    createdBy: Types.ObjectId;
    externalId?: string | null;
    requestId?: string | null;
    inviteLink?: string | null;
  }): Promise<Group>;
  abstract addMembers(id: Types.ObjectId, phones: string[]): Promise<Group | null>;
  abstract removeMember(id: Types.ObjectId, phone: string): Promise<Group | null>;
  abstract update(id: Types.ObjectId, patch: Partial<Pick<Group, 'name' | 'siteId' | 'externalId' | 'inviteLink'>>): Promise<Group | null>;
}
