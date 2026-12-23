import { catalogue } from '../../common/i18n';

/* The tap menu's own replies (its rows and tips are in menu.ts). */
export const MENU = catalogue({
  hinglish: {
    lead: 'Kya karna hai? 📋 Menu se chunein.\nYa seedha bolein, ya photo bhejein.',
    invalidOption: 'Ye option ab valid nahi hai.',
    noSite: 'Aap abhi kisi site par nahi hain. Malik se kahein aapko site par add karein.',
    whichSite: 'Kaunsi site?',
  },
  en: {
    lead: 'What would you like to do? 📋 Pick from the menu.\nOr just type it, or send a photo.',
    invalidOption: 'This option is no longer valid.',
    noSite: "You aren't on any site yet. Ask the owner to add you to a site.",
    whichSite: 'Which site?',
  },
});
