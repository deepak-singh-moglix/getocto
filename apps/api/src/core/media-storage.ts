import { GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { Readable } from 'stream';

/** The file is in neither S3 nor the local disk. */
export class MediaMissingError extends Error {
  constructor(key: string) {
    super(`media file ${key} not found`);
    this.name = 'MediaMissingError';
  }
}

/** Where media bytes live. Everything else only knows media ids and storage keys. */
export interface MediaStorage {
  readonly kind: 'disk' | 's3';
  readonly where: string;
  put(key: string, body: Buffer, mimeType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  /** For downloads: a stream and its length, without loading the whole file. */
  open(key: string): Promise<{ stream: Readable; length?: number }>;
}

export class DiskStorage implements MediaStorage {
  readonly kind = 'disk' as const;
  constructor(readonly where: string) {
    mkdirSync(where, { recursive: true });
  }

  async put(key: string, body: Buffer) {
    writeFileSync(join(this.where, key), body);
  }

  async get(key: string) {
    if (!this.has(key)) throw new MediaMissingError(key);
    return readFileSync(join(this.where, key));
  }

  async open(key: string) {
    const buf = await this.get(key);
    return { stream: Readable.from(buf), length: buf.length };
  }

  has(key: string) {
    return existsSync(join(this.where, key));
  }
}

export interface S3Config {
  bucket: string;
  region: string;
  /** Folder inside the bucket, e.g. "media/". */
  prefix: string;
  /** Only for S3-compatible services and tests; AWS needs none. */
  endpoint?: string;
}

/**
 * Amazon S3. Credentials come from the default AWS chain: on EC2 the instance's IAM role,
 * so no keys are stored in .env. Files written to disk before the switch are still read
 * from disk until they are copied up (scripts/media-to-s3.mjs).
 */
export class S3Storage implements MediaStorage {
  readonly kind = 's3' as const;
  readonly where: string;
  private readonly client: S3Client;

  constructor(
    private readonly cfg: S3Config,
    private readonly legacy: DiskStorage,
  ) {
    this.where = `s3://${cfg.bucket}/${cfg.prefix}`;
    this.client = new S3Client({
      region: cfg.region,
      ...(cfg.endpoint ? { endpoint: cfg.endpoint, forcePathStyle: true } : {}),
    });
  }

  private key(k: string) {
    return this.cfg.prefix + k;
  }

  async put(key: string, body: Buffer, mimeType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.cfg.bucket, Key: this.key(key), Body: body, ContentType: mimeType }));
  }

  async get(key: string) {
    try {
      const r = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: this.key(key) }));
      return Buffer.from(await r.Body!.transformToByteArray());
    } catch (e) {
      if (!this.notFound(e)) throw e;
      return this.legacy.get(key);
    }
  }

  async open(key: string) {
    try {
      const r = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: this.key(key) }));
      return { stream: r.Body as Readable, length: r.ContentLength };
    } catch (e) {
      if (!this.notFound(e)) throw e;
      return this.legacy.open(key);
    }
  }

  private notFound(e: any) {
    return e instanceof NoSuchKey || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;
  }
}

/** MEDIA_STORAGE=s3 with MEDIA_S3_BUCKET → S3; otherwise local disk (MEDIA_DIR). */
export function storageFromEnv(diskDir: string): MediaStorage {
  const disk = new DiskStorage(diskDir);
  const bucket = process.env.MEDIA_S3_BUCKET?.trim();
  if (process.env.MEDIA_STORAGE?.trim() !== 's3') return disk;
  if (!bucket) throw new Error('MEDIA_STORAGE=s3 needs MEDIA_S3_BUCKET');
  let prefix = process.env.MEDIA_S3_PREFIX?.trim() ?? 'media/';
  if (prefix && !prefix.endsWith('/')) prefix += '/';
  return new S3Storage(
    {
      bucket,
      region: process.env.MEDIA_S3_REGION?.trim() || process.env.AWS_REGION?.trim() || 'ap-south-1',
      prefix,
      endpoint: process.env.MEDIA_S3_ENDPOINT?.trim() || undefined,
    },
    disk,
  );
}
