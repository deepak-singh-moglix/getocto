import { Group } from '../schemas';

export const GROUP_PREFIX = 'g:';

export const groupKey = (g: { id: string }) => `${GROUP_PREFIX}${String(g.id)}`;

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
  abstract forCompany(companyId: string): Promise<Group[]>;
  abstract create(p: {
    companyId: string;
    name: string;
    siteId?: string | null;
    channel: string;
    members: string[];
    createdBy: string;
    externalId?: string | null;
    requestId?: string | null;
    inviteLink?: string | null;
  }): Promise<Group>;
  abstract addMembers(id: string, phones: string[]): Promise<Group | null>;
  abstract removeMember(id: string, phone: string): Promise<Group | null>;
  abstract update(id: string, patch: Partial<Pick<Group, 'name' | 'siteId' | 'externalId' | 'inviteLink'>>): Promise<Group | null>;
}
