import { catalogue } from '../../common/i18n';

/* The client RA bill chat replies. The PDF itself is a client document and is always in English. */
export const RA_BILL = catalogue({
  hinglish: {
    ownerOnly: 'Client bill sirf Malik bana sakte hain.',
    making: (site: string, days: number) => `🧾 ${site} ka client RA bill bana rahe hain (pichhle ${days} din)…`,
    claims: (number: number, site: string, previous: string, current: string, total: string) =>
      `🧾 *RA Bill #${number}* · ${site}\nPichhla claim: ${previous} · Is baar: *${current}* · Kul: ${total}`,
    costBasis: (site: string) => `\n_Claim = is period ka kharcha. Apna amount dena ho to: "${site} client bill 250000"_`,
    footer: (days: number, photos: number) => `\n${days} din ka kaam · ${photos} photos. Client ko forward kar dein.`,
  },
  en: {
    ownerOnly: 'Only the owner can make a client bill.',
    making: (site: string, days: number) => `🧾 Making the client RA bill for ${site} (last ${days} days)…`,
    claims: (number: number, site: string, previous: string, current: string, total: string) =>
      `🧾 *RA Bill #${number}* · ${site}\nPrevious claim: ${previous} · This claim: *${current}* · Total: ${total}`,
    costBasis: (site: string) => `\n_Claim = this period's expense. To give your own amount: "${site} client bill 250000"_`,
    footer: (days: number, photos: number) => `\n${days} days of work · ${photos} photos. Forward it to the client.`,
  },
});
