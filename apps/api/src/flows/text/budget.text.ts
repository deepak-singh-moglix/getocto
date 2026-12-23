import { catalogue } from '../../common/i18n';

/* Site budgets: setting and viewing them (owner only), and the 80% / 100% alerts. */
export const BUDGET = catalogue({
  hinglish: {
    ownerSets: 'Budget sirf Malik set kar sakte hain.',
    askAmount: 'Budget kitna rakhein? Jaise: "Jhatikara budget 50 lakh" ya "Jhatikara cement budget 8 lakh".',
    removed: (site: string, name: string) => `🗑️ ${site} ka ${name} hata diya.`,
    set: (site: string, name: string, amount: string) => `✅ ${site} ka ${name} ${amount} set.`,
    noneLeft: ' Ab is site par koi budget nahi hai.',
    ownerViews: 'Budget sirf Malik dekh sakte hain.',
    noneForSite: (site: string) => `${site} ka koi budget set nahi hai. Set karein: "${site} budget 50 lakh".`,
    noneAnySite: 'Abhi kisi site ka budget set nahi hai. Set karein: "Jhatikara budget 50 lakh" ya "Jhatikara cement budget 8 lakh".',
    withoutBudget: (sites: string) => `\n\nBina budget: ${sites}`,
    everySite: (rows: string, rest: string, first: string) => `💰 *Site budgets*\n${rows}${rest}\n\nEk site ki detail: "${first} budget"`,
    left: (amount: string) => `${amount} bacha`,
    over: (amount: string) => `${amount} zyada`,
    speed: (perDay: string, days: number, what: string, daysLeft: number, on: string) =>
      `\n\nSpeed: ${perDay}/din (pichhle ${days} din). Is hisaab se ${what} ~${daysLeft} din mein khatam${on ? ` (${on})` : ''}.`,
    noSpend: (days: number) => `\n\nPichhle ${days} din mein koi kharcha nahi.`,
    statusHead: (site: string) => `💰 *${site} budget*`,
    alertOver: (site: string, what: string, budget: string, spent: string, over: string) =>
      `🚨 *Budget paar:* ${site} ka ${what} ${budget} paar ho gaya. Kharcha ${spent}, yaani ${over} zyada.`,
    alertSpeed: (perDay: string, daysLeft: number, on: string) =>
      `\nIs speed (${perDay}/din) se baaki budget ~${daysLeft} din mein khatam${on ? ` (${on})` : ''}.`,
    alertPct: (pct: number, site: string, what: string, spent: string, budget: string, left: string, speed: string) =>
      `⚠️ *Budget ${pct}%:* ${site} ka ${what} ${pct}% use ho gaya: ${spent} / ${budget}, ${left} bacha.${speed}`,
    viewBtn: '📊 Budget dekho',
  },
  en: {
    ownerSets: 'Only the owner can set a budget.',
    askAmount: 'What budget should I set? E.g.: "Jhatikara budget 50 lakh" or "Jhatikara cement budget 8 lakh".',
    removed: (site: string, name: string) => `🗑️ ${site} ${name} removed.`,
    set: (site: string, name: string, amount: string) => `✅ ${site} ${name} set to ${amount}.`,
    noneLeft: ' This site has no budget now.',
    ownerViews: 'Only the owner can see budgets.',
    noneForSite: (site: string) => `${site} has no budget set. To set one: "${site} budget 50 lakh".`,
    noneAnySite: 'No site has a budget yet. To set one: "Jhatikara budget 50 lakh" or "Jhatikara cement budget 8 lakh".',
    withoutBudget: (sites: string) => `\n\nNo budget: ${sites}`,
    everySite: (rows: string, rest: string, first: string) => `💰 *Site budgets*\n${rows}${rest}\n\nFor one site's detail: "${first} budget"`,
    left: (amount: string) => `${amount} left`,
    over: (amount: string) => `${amount} over`,
    speed: (perDay: string, days: number, what: string, daysLeft: number, on: string) =>
      `\n\nSpeed: ${perDay}/day (last ${days} days). At this rate the ${what} runs out in ~${daysLeft} days${on ? ` (${on})` : ''}.`,
    noSpend: (days: number) => `\n\nNo spend in the last ${days} days.`,
    statusHead: (site: string) => `💰 *${site} budget*`,
    alertOver: (site: string, what: string, budget: string, spent: string, over: string) =>
      `🚨 *Budget exceeded:* ${site} ${what} of ${budget} has been exceeded. Spent ${spent}, i.e. ${over} over.`,
    alertSpeed: (perDay: string, daysLeft: number, on: string) =>
      `\nAt this speed (${perDay}/day) the rest of the budget runs out in ~${daysLeft} days${on ? ` (${on})` : ''}.`,
    alertPct: (pct: number, site: string, what: string, spent: string, budget: string, left: string, speed: string) =>
      `⚠️ *Budget ${pct}%:* ${site} ${what} is ${pct}% used: ${spent} / ${budget}, ${left} left.${speed}`,
    viewBtn: '📊 View budget',
  },
});
