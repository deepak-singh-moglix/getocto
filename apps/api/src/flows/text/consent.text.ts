import { catalogue } from '../../common/i18n';

export const CONSENT = catalogue({
  hinglish: {
    stopped:
      '🔕 Theek hai, ab OCTO aapko apne aap koi message, reminder ya report nahi bhejega.\nAap jab chahein khud message karke entry kar sakte hain ya report maang sakte hain.\n\nDobara chalu karne ke liye *START* likhein.',
    started: '🔔 Message phir se chalu. Roz ke reminder aur report aate rahenge.\nBand karne ke liye *STOP* likhein.',
    ask: '🔕 Kya OCTO ke roz ke message, reminder aur report band kar doon?\nAap khud message karke kabhi bhi entry kar sakte hain.',
    yes: '🔕 Haan, band karo',
    no: 'Nahi, chalu rakho',
    kept: '👍 Theek hai, message chalu rahenge.',
  },
  en: {
    stopped:
      "🔕 Done. OCTO won't send you any more messages, reminders or reports on its own.\nYou can still message any time to add an entry or ask for a report.\n\nTo turn them back on, type *START*.",
    started: '🔔 Messages are back on. Daily reminders and reports will come again.\nTo stop them, type *STOP*.',
    ask: "🔕 Should I stop OCTO's daily messages, reminders and reports?\nYou can still message any time to add an entry.",
    yes: '🔕 Yes, stop them',
    no: 'No, keep them',
    kept: '👍 OK, messages stay on.',
  },
});
