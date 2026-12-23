import { catalogue } from '../../common/i18n';

export const LANGUAGE = catalogue({
  hinglish: {
    ask: (now: string) => `🌐 Main kis bhasha mein jawab doon? Abhi: *${now}*.\nAap kisi bhi bhasha mein likh sakte hain.`,
    done: '✅ Theek hai, ab se Hinglish mein jawab dunga. English ke liye "English" likhein.\n\nKya karna hai? 📋 Menu se chunein.',
    setInGroup: (name: string) => `✅ ${name} ji, aapki personal chat ab Hinglish mein. Group ki bhasha Malik portal se badal sakte hain.`,
  },
  en: {
    ask: (now: string) => `🌐 Which language should I reply in? Now: *${now}*.\nYou can type in either language.`,
    done: '✅ Done, I will reply in English from now on. For Hinglish, type "Hinglish".\n\nWhat would you like to do? 📋 Pick from the menu.',
    setInGroup: (name: string) => `✅ ${name}, your personal chat is now in English. The owner can change the group's language from the portal.`,
  },
});
