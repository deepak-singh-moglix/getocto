import type { ErasureCodeSent, ErasurePreview, ErasureResult } from '@octo/shared';

/** How long the WhatsApp code is valid, how soon another can be sent, and wrong tries allowed. */
export const ERASE_CODE_MINUTES = 10;
export const ERASE_RESEND_SECONDS = 30;
export const ERASE_MAX_TRIES = 5;

/**
 * Admin "Delete a number": everything OCTO has for one phone number, removed after the person
 * confirms with a code sent on WhatsApp to that number.
 *
 * - Owner: the whole company goes (sites, books, materials, labour, billing records, team, chats).
 * - Supervisor, dealer or trade: their login and chats go; what they recorded stays in the
 *   company's books, under their name, so the owner's numbers do not change.
 */
export abstract class ErasureService {
  /** What the number has and what deleting it would remove. Changes nothing. */
  abstract preview(phone: string): Promise<ErasurePreview>;
  /** Sends the confirmation code on WhatsApp to the number itself. */
  abstract sendCode(phone: string): Promise<ErasureCodeSent>;
  /** Checks the code, then deletes what the preview showed. */
  abstract erase(phone: string, code: string): Promise<ErasureResult>;
}
