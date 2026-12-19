import { FEATURES } from '../site-data';

export const featureById = (id: string) => FEATURES.find((f) => f.id === id)!;

/** "2026-12-12" → "12 Dec 2026" (fixed format, so the server-built page and the browser agree). */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dateText = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
