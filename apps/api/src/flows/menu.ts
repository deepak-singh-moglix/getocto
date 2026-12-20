import { OutboundMessage } from '../channels/channel.types';
import { Role } from '../common/types';
import { goId } from './tap';

/*
 * The tap menu, as data. A row is a title, a one-line description and a button id; pressing
 * the row is exactly pressing that button, so a row can point at any registered route:
 *
 *   go:<INTENT>          start an intent with no words (see TAP_INTENTS in tap.ts)
 *   at_site:<action>     press `<action>:<siteId>` for the active site, or pick one first
 *   tip:<key>            how to do something that needs a photo or a voice note (TIPS)
 *   help_all / menu      the full help text / this menu again
 *
 * test/flow-routes.cjs checks that every row's id has a handler, so a row can't point at nothing.
 * WhatsApp shows at most 10 rows (titles ≤ 24 characters, descriptions ≤ 72).
 */

export interface MenuRow {
  title: string;
  description: string;
  id: string;
}

export const MENUS: Record<Role, MenuRow[]> = {
  OWNER: [
    { title: 'Aaj ka hisaab', description: 'Kharcha summary aur PDF', id: goId('REPORT') },
    { title: 'Cash kiske paas', description: 'Engineers ka balance', id: goId('BALANCE') },
    { title: 'UPI tag karein', description: 'Pending payments ka head chunein', id: goId('PENDING_TAGS') },
    { title: 'Dealer khata', description: 'Bill, payment aur baaki', id: goId('DEALER_KHATA') },
    { title: 'Worker hafta', description: 'Haazri × rate − kharchi', id: goId('HAFTA') },
    { title: 'Budget', description: 'Har site ka kharcha vs budget', id: goId('BUDGET_STATUS') },
    { title: 'Maal stock', description: 'Site par kitna bacha, kitne din ka', id: goId('STOCK') },
    { title: 'Aadmi jodein', description: 'Supervisor, dealer, thekedar: contact share karein', id: 'tip:people' },
    { title: 'Nayi site', description: 'Site ka naam bhejein', id: goId('ADD_SITE') },
    { title: 'Aur kya kar sakte hain', description: 'Saari baatein ek jagah', id: 'help_all' },
  ],
  SUPERVISOR: [
    { title: 'Kharcha likhein', description: 'Voice note bolein ya parchi ki photo', id: 'tip:kharcha' },
    { title: 'Haazri lagao', description: 'Sab aaye, ya absent chunein', id: 'at_site:haazri_now' },
    { title: 'Maal aaya', description: 'Challan photo aur kya aaya', id: 'tip:maal' },
    { title: 'Kaam update', description: 'Aaj ka kaam, labour aur photos', id: 'at_site:prog_start' },
    { title: 'UPI screenshot', description: 'Forward karein, khud save hoga', id: 'tip:upi' },
    { title: 'Mera cash', description: 'Mila, kharcha, bacha', id: goId('BALANCE') },
    { title: 'Worker hafta', description: 'Haazri × rate − kharchi', id: goId('HAFTA') },
    { title: 'Site badlo', description: 'Active site chunein', id: goId('SWITCH_SITE') },
    { title: 'Stock register', description: 'Register page ki photo, ya kitna bacha', id: 'tip:register' },
    { title: 'Aur kya kar sakte hain', description: 'Saari baatein ek jagah', id: 'help_all' },
  ],
};

/** Steps that need a photo or voice note: the menu can only say how. */
export const TIPS: Record<string, string> = {
  kharcha: '🎙️ Voice note bolein: "Aaj 5 beldar aaye 3000, 800 ka diesel"\n📄 Ya parchi ki photo bhejein. Amount khud padh lenge.',
  maal: '📦 Challan ki photo bhejein aur bolein kya aaya: "200 bori cement Rakesh Traders se". Dealer se confirm karwa lenge.',
  register:
    '📒 Stock register ke page ki photo bhejein. Har line padh ke hisaab check karenge, aapke [Save] dabane par hi judega.\n📉 Ya likhein: "aaj 50 bori cement laga"\n📦 Bacha kitna: "cement kitna bacha"',
  upi: '🧾 UPI screenshot yahan forward karein. Amount, kisko aur UTR khud padh lenge.',
  people: '📇 Jise jodna hai unka contact share karein: 📎 → Contact.\nPhir ek tap mein chunein: Supervisor, Thekedar ya Dealer.',
};

/** Actions an `at_site:` row may press; each takes a site id as its only argument. */
export const SITE_ACTIONS: ReadonlySet<string> = new Set(['haazri_now', 'prog_start']);

export const MENU_BUTTON = { id: 'menu', title: '📋 Menu' };

/** The role's menu as a WhatsApp list, under `text`. */
export function menuMessage(role: Role, text: string): OutboundMessage {
  return {
    kind: 'list',
    text,
    buttonLabel: 'Menu kholein',
    sections: [{ title: 'OCTO', rows: MENUS[role].map((r) => ({ id: r.id, title: r.title, description: r.description })) }],
  };
}
