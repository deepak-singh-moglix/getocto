import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { Model, Types } from 'mongoose';
import { join, resolve } from 'path';
import sharp from 'sharp';
import { findRepoRoot } from '../common/util';
import { Media } from '../schemas';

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
 * Stores media on local disk (MEDIA_DIR). Swap `write`/`read` for S3/R2 later; everything
 * else only knows media ids.
 */
@Injectable()
export class MediaService {
  private readonly log = new Logger(MediaService.name);
  private readonly dir: string;

  constructor(@InjectModel('Media') private readonly media: Model<Media>) {
    this.dir = resolve(findRepoRoot(), process.env.MEDIA_DIR || 'data/media');
    mkdirSync(this.dir, { recursive: true });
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
    writeFileSync(join(this.dir, key), input.buffer);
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
      sha256,
      dhash,
      kind: input.kind ?? null,
    });
  }

  async get(id: string | Types.ObjectId) {
    return this.media.findById(id).lean();
  }

  read(m: Pick<Media, 'storageKey'>): Buffer {
    return readFileSync(join(this.dir, m.storageKey));
  }

  path(m: Pick<Media, 'storageKey'>): string {
    return join(this.dir, m.storageKey);
  }

  async setMeta(id: Types.ObjectId, patch: Partial<Pick<Media, 'kind' | 'companyId'>>) {
    await this.media.updateOne({ _id: id }, { $set: patch });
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
