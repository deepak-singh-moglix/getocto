import { catalogue } from '../../common/i18n';

/* First-week setup: one nudge a day to the owner with the next step to try. */
export const ONBOARDING = catalogue({
  hinglish: {
    progress: (done: number, total: number) => `OCTO setup ${done}/${total} ✅`,
    site: '🏗️ *Agla step: pehli site add karein*\nSite ka naam bhejein, jaise: "add site Jhatikara"',
    team: '👷 *Agla step: site kaun dekhta hai?*\nSupervisor ka contact share karein (📎 → Contact), ya khud dekhte hain to "Main khud" dabayein.',
    expense:
      '🎙️ *Agla step: pehla kharcha likhein*\nVoice note bolo ya likho: "Aaj 5 beldar aaye 3000, 800 ka diesel". Bill ya UPI screenshot ki photo bhi chalegi.',
    material: '📦 *Agla step: pehla maal likhein*\nLikho: "200 bori cement aaya Rakesh Traders se" aur challan ki photo bhejo. Dealer se confirm OCTO le lega.',
    done: '🎉 *Setup poora!* Ab har shaam 7 baje Malik Summary aayegi. Kuch bhi poochna ho to "Menu" likhein.',
    hasSupervisor: '👷 Supervisor hai',
    myself: '🙋 Main khud',
  },
  en: {
    progress: (done: number, total: number) => `OCTO setup ${done}/${total} ✅`,
    site: '🏗️ *Next step: add your first site*\nSend its name, like: "add site Jhatikara"',
    team: '👷 *Next step: who looks after the site?*\nShare your supervisor’s contact (📎 → Contact), or tap "Myself" if you run it yourself.',
    expense:
      '🎙️ *Next step: log your first expense*\nSend a voice note or type: "5 labourers today 3000, diesel 800". A bill photo or UPI screenshot works too.',
    material:
      '📦 *Next step: log your first delivery*\nType: "200 bags cement from Rakesh Traders" and send the challan photo. OCTO gets the dealer to confirm it.',
    done: '🎉 *Setup complete!* Your Malik Summary comes every evening at 7. Type "Menu" any time.',
    hasSupervisor: '👷 Has a supervisor',
    myself: '🙋 Myself',
  },
});
