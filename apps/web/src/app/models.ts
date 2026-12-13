import type { Role } from '@octo/shared';
export type { Button, ChatMessage, DevInfo, LiveEvent, Person, Role } from '@octo/shared';






export const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Owner (Malik)',
  SUPERVISOR: 'Site Engineer',
  TRADE: 'Trade / Subcon',
  DEALER: 'Dealer',
  UNKNOWN: 'New number',
  GROUP: 'Group',
};
