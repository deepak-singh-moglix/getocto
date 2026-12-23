import { catalogue } from '../../common/i18n';

/* "Which site is this for?" and the no-site replies. */
export const SITE_RESOLVER = catalogue({
  hinglish: {
    ownerNoSite: 'Abhi koi site nahi hai. Pehle site add karein: "add site Jhatikara"',
    supervisorNoSite: 'Aap kisi site se jude nahi hain. Malik se kahein aapko site par add karein.',
    whichSite: 'Ye entry kis site ki hai?',
  },
  en: {
    ownerNoSite: 'There are no sites yet. Add one first: "add site Jhatikara"',
    supervisorNoSite: "You aren't linked to any site. Ask the owner to add you to a site.",
    whichSite: 'Which site is this entry for?',
  },
});
