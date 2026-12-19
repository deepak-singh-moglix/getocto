import { Types } from 'mongoose';
import { Response } from 'express';
import { Media } from '../schemas';

/**
 * Stores media (photos, voice notes, PDFs) on local disk (MEDIA_DIR) or in S3
 * (MEDIA_STORAGE=s3). Everything else only knows media ids.
 */
export abstract class MediaService {
  abstract save(input: {
    buffer: Buffer;
    mimeType: string;
    filename?: string;
    phone: string;
    companyId?: Types.ObjectId | null;
    kind?: string;
  }): Promise<Media>;
  /**
   * By id across companies: media from an unknown number has no company yet. Callers that
   * show a file check access themselves (web.controller GET media/:id).
   */
  abstract get(id: string | Types.ObjectId): Promise<Media | null>;
  abstract read(m: Pick<Media, 'storageKey'>): Promise<Buffer>;
  /** Streams the file to an HTTP response (headers set by the caller). */
  abstract send(m: Pick<Media, 'storageKey'>, res: Response): Promise<void>;
  abstract setMeta(id: Types.ObjectId, patch: Partial<Pick<Media, 'kind' | 'companyId'>>): Promise<void>;
  /** Finds an earlier image from the same company that looks like this one. */
  abstract findLookalike(m: Media, kinds: string[], withinDays?: number): Promise<Media | null>;
}
