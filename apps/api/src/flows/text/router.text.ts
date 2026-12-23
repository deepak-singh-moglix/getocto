import { OutboundMessage } from '../../channels/channel.types';
import { catalogue } from '../../common/i18n';

/* What the router itself says: errors, a photo it can't place, a message it didn't understand. */
export const ROUTER = catalogue({
  hinglish: {
    error: '⚠️ Kuch gadbad ho gayi, dobara bhejein. (Error logged)',
    notRegistered: (name: string) => `🙏 ${name}, ye number OCTO par registered nahi hai. Malik se kahein aapko supervisor add karein.`,
    sentPrivately: (name: string) => `🔒 ${name} ji, jawab aapki personal chat mein bhej diya.`,
    contactOwnerOnly: '📇 Contact mila. Naye log sirf Malik add kar sakte hain.',
    noTranscript: '🎙️ Voice note mila, par sun nahi paaye. Text mein likh dein.',
    photoWhat: '📷 Photo mili. Ye kya hai?',
    photoUnseen: '📷 Photo mili. Photo abhi khud padh nahi sakte. Ye kya hai?',
    kindParchi: 'Parchi / Bill',
    kindChallan: 'Challan (Maal)',
    kindSite: 'Site Photo',
    notUnderstood: '🤔 Samajh nahi aaya. Bolein, photo bhejein, ya menu se chunein.',
    help: 'Help',
    invalidOption: 'Ye option ab valid nahi hai.',
    downloadFailed: '📷 Photo / file WhatsApp se download nahi ho payi. Kripya dobara bhejein.',
    video: '🎥 Video abhi save nahi hota. Kaam dikhana hai to 2-3 photo bhejein.',
    partial: '📷 Ye message WhatsApp se poora nahi aaya (album ya forward ho sakta hai). Photos ek-ek karke bhejein, ya caption ke saath.',
  },
  en: {
    error: '⚠️ Something went wrong, please send it again. (Error logged)',
    notRegistered: (name: string) => `🙏 ${name}, this number is not registered on OCTO. Ask the owner to add you as a supervisor.`,
    sentPrivately: (name: string) => `🔒 ${name}, I've sent the answer to your personal chat.`,
    contactOwnerOnly: '📇 Contact received. Only the owner can add new people.',
    noTranscript: "🎙️ Got the voice note but couldn't hear it. Please type it instead.",
    photoWhat: '📷 Photo received. What is it?',
    photoUnseen: "📷 Photo received. I can't read photos myself right now. What is it?",
    kindParchi: 'Bill / Receipt',
    kindChallan: 'Challan (Material)',
    kindSite: 'Site Photo',
    notUnderstood: "🤔 Sorry, I didn't understand. Type it, send a photo, or pick from the menu.",
    help: 'Help',
    invalidOption: 'This option is no longer valid.',
    downloadFailed: "📷 The photo / file couldn't be downloaded from WhatsApp. Please send it again.",
    video: "🎥 Videos aren't saved yet. To show the work, send 2-3 photos.",
    partial: "📷 This message didn't arrive in full from WhatsApp (it may be an album or a forward). Send the photos one at a time, or with a caption.",
  },
});

/** "📷 Photo mili. Ye kya hai?" with the three kinds a photo can be. */
export function photoKindQuestion(t: ReturnType<typeof ROUTER>, mediaId: unknown, readsImages: boolean): OutboundMessage {
  return {
    kind: 'buttons',
    text: readsImages ? t.photoWhat : t.photoUnseen,
    buttons: [
      { id: `img_kind:${mediaId}:PARCHI`, title: t.kindParchi },
      { id: `img_kind:${mediaId}:CHALLAN`, title: t.kindChallan },
      { id: `img_kind:${mediaId}:SITE_PHOTO`, title: t.kindSite },
    ],
  };
}
