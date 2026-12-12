export type Role = 'OWNER' | 'SUPERVISOR' | 'TRADE' | 'DEALER' | 'UNKNOWN' | 'GROUP';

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

export interface Button {
  id: string;
  title: string;
}

export interface ChatMessage {
  _id: string;
  phone: string;
  direction: 'in' | 'out';
  channel: string;
  type: string;
  text?: string | null;
  mediaId?: string | null;
  payload?: any;
  status: string;
  meta?: any;
  createdAt: string;
}

export interface DevInfo {
  aiEngine: string;
  aiReadsImages?: boolean;
  whatsapp: boolean;
  today: string;
}

export type LiveEvent =
  | { type: 'message'; message: ChatMessage }
  | { type: 'typing'; phone: string; on: boolean }
  | { type: 'data-changed' }
  | { type: 'ping' };

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Owner (Malik)',
  SUPERVISOR: 'Site Engineer',
  TRADE: 'Trade / Subcon',
  DEALER: 'Dealer',
  UNKNOWN: 'New number',
  GROUP: 'Group',
};
