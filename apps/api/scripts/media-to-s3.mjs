// One-time copy of media files from local disk (MEDIA_DIR) to S3 (MEDIA_S3_BUCKET / MEDIA_S3_PREFIX).
// Safe to run again: files already in S3 with the same size are skipped. Local files are kept;
// delete them yourself once OCTO is serving from S3.
// Usage (from the repo root):  node apps/api/scripts/media-to-s3.mjs [--dry-run]
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const API_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = resolve(API_DIR, '../..');
const require = createRequire(join(API_DIR, 'package.json'));
const { S3Client, HeadObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');

const envFile = join(ROOT, '.env');
const dotenv = existsSync(envFile)
  ? Object.fromEntries(
      readFileSync(envFile, 'utf8')
        .split('\n')
        .filter((l) => /^\w+=/.test(l))
        .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
    )
  : {};
const env = (k, d = '') => (process.env[k] ?? dotenv[k] ?? d).trim();

const dry = process.argv.includes('--dry-run');
const dir = resolve(ROOT, env('MEDIA_DIR', 'data/media'));
const bucket = env('MEDIA_S3_BUCKET');
let prefix = env('MEDIA_S3_PREFIX', 'media/');
if (prefix && !prefix.endsWith('/')) prefix += '/';
const region = env('MEDIA_S3_REGION') || env('AWS_REGION') || 'ap-south-1';
const endpoint = env('MEDIA_S3_ENDPOINT');
if (!bucket) {
  console.error('Set MEDIA_S3_BUCKET in .env first.');
  process.exit(1);
}
if (!existsSync(dir)) {
  console.log(`Nothing to copy: ${dir} does not exist.`);
  process.exit(0);
}

const TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  pdf: 'application/pdf',
};
const s3 = new S3Client({ region, ...(endpoint ? { endpoint, forcePathStyle: true } : {}) });

const files = readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile());
console.log(`${files.length} files in ${dir} → s3://${bucket}/${prefix}${dry ? '  (dry run)' : ''}`);
let copied = 0,
  skipped = 0,
  failed = 0,
  bytes = 0;
for (const [i, f] of files.entries()) {
  const size = statSync(join(dir, f)).size;
  const Key = prefix + f;
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key })).catch((e) => (e?.$metadata?.httpStatusCode === 404 ? null : Promise.reject(e)));
    if (head && head.ContentLength === size) {
      skipped++;
      continue;
    }
    if (!dry)
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key,
          Body: readFileSync(join(dir, f)),
          ContentType: TYPES[f.split('.').pop()?.toLowerCase()] ?? 'application/octet-stream',
        }),
      );
    copied++;
    bytes += size;
  } catch (e) {
    failed++;
    const status = e?.$metadata?.httpStatusCode;
    const otherRegion = e?.$response?.headers?.['x-amz-bucket-region'];
    const why =
      e?.name === 'CredentialsProviderError'
        ? 'no AWS credentials: attach the IAM role to the instance'
        : status === 403
          ? `access denied: the role's policy must allow s3:ListBucket on the bucket and s3:GetObject/PutObject on ${prefix}*`
          : status === 301 || otherRegion
            ? `bucket is in ${otherRegion ?? 'another region'}, not ${region}: set MEDIA_S3_REGION`
            : status === 404
              ? 'bucket not found: check MEDIA_S3_BUCKET'
              : '';
    console.error(`  ✘ ${f}: ${status ?? ''} ${e.name ?? ''} ${e.message ?? ''}${why ? ` → ${why}` : ''}`);
    if (why) break; // the same cause fails every file
  }
  if ((i + 1) % 100 === 0) console.log(`  …${i + 1}/${files.length}`);
}
console.log(`${dry ? 'Would copy' : 'Copied'} ${copied} (${(bytes / 1048576).toFixed(1)} MB), already there ${skipped}, failed ${failed}.`);
process.exit(failed ? 1 : 0);
