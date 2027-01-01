import { catalogue } from '../../common/i18n';

export const SUPPORT = catalogue({
  hinglish: {
    told: (name: string) =>
      `📞 ${name} ji, OCTO team ko bata diya hai. Woh jaldi aapko isi number par call karenge.\n\nTab tak bot se kuch bhi poochh sakte hain.`,
    noTeam: '📞 OCTO team se baat karne ke liye getocto.in/contact par apna number chhodein, team call karegi.',
  },
  en: {
    told: (name: string) => `📞 ${name}, I've told the OCTO team. They'll call you on this number soon.\n\nMeanwhile you can ask the bot anything.`,
    noTeam: '📞 To talk to the OCTO team, leave your number at getocto.in/contact and they will call you.',
  },
});
