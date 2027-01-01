import { config } from '../config';

/** The OCTO team's phones (LEADS_NOTIFY_PHONE, comma-separated), as WhatsApp numbers. Told about leads and call requests. */
export function teamPhones(raw = config.leadsNotifyPhone ?? ''): string[] {
  return raw
    .split(',')
    .map((p) => p.replace(/\D/g, ''))
    .filter((p) => p.length >= 10)
    .map((p) => (p.length === 10 ? `91${p}` : p));
}
