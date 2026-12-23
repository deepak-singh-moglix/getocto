/*
 * The bot's reply language. Hinglish (Roman-script Hindi) is the default; English is for
 * customers who prefer it. Only what the bot writes changes: people may type either language
 * whatever their setting, and button ids never depend on it.
 *
 * WhatsApp templates (OTP, opening a closed 24h window) are approved on Meta per language and
 * are sent as they are; they do not follow this setting.
 */

export const LANGS = ['hinglish', 'en'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'hinglish';

export const LANG_LABEL: Record<Lang, string> = { hinglish: 'Hinglish', en: 'English' };

export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v);

/** A person's own choice wins; otherwise the company's default; otherwise Hinglish. */
export function langOf(user?: { language?: Lang | null } | null, company?: { settings?: { language?: Lang | null } | null } | null): Lang {
  const own = user?.language;
  if (isLang(own)) return own;
  const def = company?.settings?.language;
  return isLang(def) ? def : DEFAULT_LANG;
}

/** Anything that knows its language: a Turn, or a bare Lang. */
export type HasLang = Lang | { lang: Lang };

/**
 * A message catalogue: the same keys in both languages, side by side in one file. The English
 * half must have every key the Hinglish half has, with the same argument types.
 *
 *   const KHATA = catalogue({ hinglish: { none: 'Koi dealer nahi.' }, en: { none: 'No dealers yet.' } });
 *   turn.reply(KHATA(turn).none);
 */
export function catalogue<T>(c: { hinglish: T; en: NoInfer<T> }): (who: HasLang) => T {
  return (who) => c[typeof who === 'string' ? who : (who?.lang ?? DEFAULT_LANG)] ?? c.hinglish;
}
