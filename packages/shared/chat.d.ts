/** Web chat (phone login), the simulator, live events. */

export type Role = 'OWNER' | 'SUPERVISOR' | 'TRADE' | 'DEALER' | 'UNKNOWN' | 'GROUP';

export interface TokenResponse {
  token: string;
}

export interface Button {
  id: string;
  title: string;
}

/** One message in a chat, as stored (MessageLog). */
export interface ChatMessage {
  id: string;
  phone: string;
  direction: 'in' | 'out';
  channel: string;
  type: string;
  text?: string | null;
  mediaId?: string | null;
  payload?: any;
  status: string;
  /** Why an outbound message failed. */
  error?: string | null;
  meta?: any;
  createdAt: string;
}

export type LiveEvent =
  /** `receipt`: only the delivery status of a message already sent changed (not a new message). */
  { type: 'message'; message: ChatMessage; receipt?: boolean } | { type: 'typing'; phone: string; on: boolean } | { type: 'data-changed' } | { type: 'ping' };

/** GET /auth/me for a phone login. */
export interface ChatMe {
  kind: 'user';
  phone: string;
  name: string | null;
  role: Role;
  company: string;
  sites: string[];
  via: string;
  aiEngine: string;
  aiReadsImages: boolean;
}

export interface GroupMember {
  phone: string;
  name: string;
  role: Role;
}

/** One row of the chat list: the 1:1 chat with OCTO or a group OCTO is in. */
export interface ChatSummary {
  key: string;
  kind: 'direct' | 'group';
  id?: string;
  name: string;
  site?: string | null;
  members?: GroupMember[];
  last: ChatMessage | null;
}

/** GET /web/chats */
export interface ChatList {
  chats: ChatSummary[];
  /** Only company people (not dealers or subcontractors) can start a group. */
  canCreateGroups: boolean;
  sites: { id: string; name: string }[];
}

/** POST /web/messages */
export interface SendResult {
  accepted: boolean;
  /** null when the message was not accepted (a duplicate retry). */
  message: ChatMessage | null;
}

/** POST /web/groups */
export interface GroupCreated {
  id: string;
  key: string;
}

/** Simulator (/admin/info, /admin/directory). */
export interface DevInfo {
  aiEngine: string;
  aiReadsImages?: boolean;
  whatsapp: boolean;
  today: string;
}

export interface Person {
  phone: string;
  name: string;
  role: Role;
  company: string;
  companyId: string;
  sites: string[];
  local?: boolean;
  /** Groups (role GROUP; phone is the conversation key g:<id>). */
  members?: { phone: string; name: string }[];
  channel?: string;
  inviteLink?: string | null;
  externalId?: string | null;
}

export interface DevDirectory {
  people: Person[];
  windows: Record<string, string | null>;
  companies: { id: string; name: string }[];
}

export interface AdminMe {
  kind: 'admin';
  username: string;
}

/** GET /auth/me: who this token belongs to. */
export type Me = ChatMe | AdminMe;

/** POST /auth/phone/login */
export interface PhoneLogin extends TokenResponse {
  phone: string;
}
