import { catalogue } from '../common/i18n';

/* What the dashboard login sends on WhatsApp: the magic link and the OTP fallback text. */
export const DASH = catalogue({
  hinglish: {
    link: (url: string, owner: boolean) =>
      `📊 *OCTO Dashboard*\n${url}\n\nYe link 15 minute tak valid hai aur sirf aapke liye hai — forward na karein.` +
      (owner ? '\nSites ka kharcha, dealer baaki, photos aur CSV export.' : '\nAapki sites, wallet passbook aur bills.'),
    otp: (code: string) => `🔐 OCTO dashboard login code: *${code}*\n10 minute valid. Kisi ke saath share na karein.`,
  },
  en: {
    link: (url: string, owner: boolean) =>
      `📊 *OCTO Dashboard*\n${url}\n\nThis link is valid for 15 minutes and is only for you — please don't forward it.` +
      (owner ? '\nSite spending, dealer dues, photos and CSV export.' : '\nYour sites, wallet passbook and bills.'),
    otp: (code: string) => `🔐 OCTO dashboard login code: *${code}*\nValid for 10 minutes. Don't share it with anyone.`,
  },
});
