import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'crypto';
import { Model, Types } from 'mongoose';
import { Response } from 'express';
import { resolve } from 'path';
import sharp from 'sharp';
import { findRepoRoot } from '../common/util';
import { Media } from '../schemas';
import { MediaMissingError, MediaStorage, storageFromConfig } from './media-storage';
import { config } from '../config';
import { ANY_COMPANY } from './tenancy';

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'application/pdf': 'pdf',
};

/**
 * Stores media (photos, voice notes, PDFs) on local disk (MEDIA_DIR) or in S3
 * (MEDIA_STORAGE=s3). Everything else only knows media ids.
 */
@Injectable()
export class MediaService {
  private readonly log = new Logger(MediaService.name);
  private readonly store: MediaStorage;
  /** Files saved in the last moments, so reading one back (to show it to the AI) needs no S3 trip. */
  private readonly recent = new Map<string, Buffer>();

  constructor(@InjectModel('Media') private readonly media: Model<Media>) {
    this.store = storageFromConfig(resolve(findRepoRoot(), config.media.dir));
    this.log.log(`Media storage: ${this.store.where}`);
  }

  async save(input: {
    buffer: Buffer;
    mimeType: string;
    filename?: string;
    phone: string;
    companyId?: Types.ObjectId | null;
    kind?: string;
  }) {
    const mime = input.mimeType.split(';')[0].trim().toLowerCase();
    const id = new Types.ObjectId();
    const ext = EXT[mime] || (input.filename?.split('.').pop() ?? 'bin');
    const key = `${id.toHexString()}.${ext}`;
    await this.store.put(key, input.buffer, mime);
    this.remember(key, input.buffer);
    const sha256 = createHash('sha256').update(input.buffer).digest('hex');
    const dhash = mime.startsWith('image/') ? await this.dHash(input.buffer) : null;
    return this.media.create({
      _id: id,
      companyId: input.companyId ?? null,
      phone: input.phone,
      mimeType: mime,
      filename: input.filename ?? null,
      size: input.buffer.length,
      storageKey: key,
      storage: this.store.kind,
      sha256,
      dhash,
      kind: input.kind ?? null,
    });
  }

  /**
   * By id across companies: media from an unknown number has no company yet. Callers that
   * show a file check access themselves (web.controller GET media/:id).
   */
  async get(id: string | Types.ObjectId) {
    return this.media.findById(id).setOptions(ANY_COMPANY).lean();
  }

  async read(m: Pick<Media, 'storageKey'>): Promise<Buffer> {
    const hit = this.recent.get(m.storageKey);
    if (hit) return hit;
    return this.store.get(m.storageKey);
  }

  /** Streams the file to an HTTP response (headers set by the caller). */
  async send(m: Pick<Media, 'storageKey'>, res: Response) {
    let opened: Awaited<ReturnType<MediaStorage['open']>>;
    try {
      opened = await this.store.open(m.storageKey);
    } catch (e) {
      if (!(e instanceof MediaMissingError)) throw e;
      this.log.warn(e.message);
      throw new NotFoundException('File not found');
    }
    const { stream, length } = opened;
    if (length != null) res.setHeader('Content-Length', String(length));
    stream.on('error', (e) => {
      this.log.error(`media ${m.storageKey}: ${e.message}`);
      res.destroy(e);
    });
    stream.pipe(res);
  }

  private remember(key: string, buf: Buffer) {
    if (buf.length > 8 * 1024 * 1024) return;
    this.recent.set(key, buf);
    while (this.recent.size > 20) this.recent.delete(this.recent.keys().next().value!);
  }

  async setMeta(id: Types.ObjectId, patch: Partial<Pick<Media, 'kind' | 'companyId'>>) {
    await this.media.updateOne({ _id: id }, { $set: patch }).setOptions(ANY_COMPANY);
  }

  /**
   * Difference hash (64-bit) — survives re-compression, resizing and WhatsApp forwarding,
   * so a recycled parchi photo still matches.
   */
  private async dHash(buf: Buffer): Promise<string | null> {
    try {
      const px = await sharp(buf).rotate().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
      let bits = '';
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? '1' : '0';
      return BigInt('0b' + bits).toString(16).padStart(16, '0');
    } catch (e) {
      this.log.warn(`dHash failed: ${e.message}`);
      return null;
    }
  }

  static hamming(a: string, b: string): number {
    let x = BigInt('0x' + a) ^ BigInt('0x' + b);
    let n = 0;
    while (x) {
      n += Number(x & 1n);
      x >>= 1n;
    }
    return n;
  }

  /** Finds an earlier image from the same company that looks like this one. */
  async findLookalike(m: Media, kinds: string[], withinDays = 120): Promise<Media | null> {
    if (!m.companyId) return null;
    const since = new Date(Date.now() - withinDays * 86_400_000);
    const candidates = await this.media
      .find({
        companyId: m.companyId,
        _id: { $ne: m._id },
        kind: { $in: kinds },
        createdAt: { $gte: since },
        $or: [{ sha256: m.sha256 }, { dhash: { $ne: null } }],
      })
      .sort({ createdAt: -1 })
      .limit(2000)
      .lean();
    for (const c of candidates) {
      if (c.sha256 === m.sha256) return c;
      if (m.dhash && c.dhash && MediaService.hamming(m.dhash, c.dhash) <= 4) return c;
    }
    return null;
  }
}
