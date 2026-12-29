import type { ErasurePreview, ErasureResult } from '@octo/shared';

/**
 * Admin "Delete a number": everything OCTO has for one phone number, removed after the admin
 * reviews the preview and confirms.
 *
 * - Owner: the whole company goes (sites, books, materials, labour, billing records, team, chats).
 * - Supervisor, dealer or trade: their login and chats go; what they recorded stays in the
 *   company's books, under their name, so the owner's numbers do not change.
 */
export abstract class ErasureService {
  /** What the number has and what deleting it would remove. Changes nothing. */
  abstract preview(phone: string): Promise<ErasurePreview>;
  /** Deletes what the preview showed, if the number still matches that preview's fingerprint. */
  abstract erase(phone: string, fingerprint: string): Promise<ErasureResult>;
}
