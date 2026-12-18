// Media in S3: chat photos and voice notes are written to S3, served back through the API,
// files left on disk from before the switch still open, and the copy script moves them up.
// Uses a fake S3 server and its own API server (port 3102, local Mongo DB "octo_s3test", dropped first).
// Needs a build: npm run build -w @octo/api.   Usage: node apps/api/test/media-s3.mjs
import { spawn } from 'child_process';
import { createServer } from 'http';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const API_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(API_DIR, 'package.json'));
const mongoose = require('mongoose');
const sharp = require('sharp');
const MONGO = process.env.S3_TEST_MONGO || 'mongodb://127.0.0.1:27017/octo_s3test';
const PORT = 3102;
const API = `http://127.0.0.1:${PORT}/api`;
const ADMIN = { username: 's3qa', password: 'media-s3-test-only' };
const OWNER = '919999000001';
const BUCKET = 'octo-test-bucket';

let failures = 0;
const expect = (cond, label) => {
  if (cond) console.log(`   ✔ ${label}`);
  else {
    failures++;
    console.log(`   ✘ FAIL: ${label}`);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── Fake S3: PUT / GET / HEAD on /<bucket>/<key> ── */
const objects = new Map();
const fake = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const key = path.startsWith(`/${BUCKET}/`) ? path.slice(BUCKET.length + 2) : null;
    if (!key) {
      res.writeHead(400);
      return res.end();
    }
    if (req.method === 'PUT') {
      objects.set(key, { body: Buffer.concat(chunks), type: req.headers['content-type'] ?? 'application/octet-stream' });
      res.writeHead(200, { ETag: '"x"' });
      return res.end();
    }
    const o = objects.get(key);
    if (!o) {
      res.writeHead(404, { 'content-type': 'application/xml' });
      return res.end(req.method === 'HEAD' ? undefined : '<?xml version="1.0"?><Error><Code>NoSuchKey</Code><Message>missing</Message></Error>');
    }
    res.writeHead(200, { 'content-type': o.type, 'content-length': o.body.length, ETag: '"x"' });
    res.end(req.method === 'HEAD' ? undefined : o.body);
  });
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const S3_URL = `http://127.0.0.1:${fake.address().port}`;

const mediaDir = mkdtempSync(join(tmpdir(), 'octo-s3-'));
const s3env = {
  MEDIA_STORAGE: 's3',
  MEDIA_S3_BUCKET: BUCKET,
  MEDIA_S3_PREFIX: 'media/',
  MEDIA_S3_REGION: 'ap-south-1',
  MEDIA_S3_ENDPOINT: S3_URL,
  MEDIA_DIR: mediaDir,
  AWS_ACCESS_KEY_ID: 'test',
  AWS_SECRET_ACCESS_KEY: 'test',
  AWS_EC2_METADATA_DISABLED: 'true',
};

await mongoose.connect(MONGO);
await mongoose.connection.dropDatabase();

const server = spawn(process.execPath, ['dist/main.js'], {
  cwd: API_DIR,
  env: {
    ...process.env,
    ...s3env,
    NODE_ENV: 'test',
    PORT: String(PORT),
    MONGO_URI: MONGO,
    ADMIN_USERNAME: ADMIN.username,
    ADMIN_PASSWORD: ADMIN.password,
    LLM_API_KEY: '',
    GEMINI_API_KEY: '',
    WA_PHONE_NUMBER_ID: '',
    WA_ACCESS_TOKEN: '',
    DEFAULT_CHANNEL: 'web',
    SCHEDULER_ENABLED: 'false',
    LOG_DIR: 'off',
    LOG_LEVEL: 'info',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

try {
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if (
      await fetch(`${API}/auth/me`).then(
        () => true,
        () => false,
      )
    )
      break;
  }
  expect(serverLog.includes(`Media storage: s3://${BUCKET}/media/`), 'server reports S3 storage at start');
  const j = async (path, init = {}, token) => {
    const r = await fetch(API + path, { ...init, headers: { ...(init.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`);
    return r.json();
  };
  const post = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const admin = (await j('/auth/admin/login', post(ADMIN))).token;
  await j('/admin/seed', { method: 'POST' }, admin);
  const owner = (await j('/auth/phone/login', post({ phone: OWNER }))).token;
  const say = async (fields) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    await j('/web/messages', { method: 'POST', body: fd }, owner);
    await sleep(800);
  };

  console.log('Owner sends a photo and a voice note');
  const photo = await sharp({ create: { width: 320, height: 200, channels: 3, background: '#3366aa' } })
    .png()
    .toBuffer();
  const voice = Buffer.from('RIFF....WAVEfmt fake voice note bytes');
  await say({ text: 'site photo', file: new Blob([photo], { type: 'image/png' }) });
  await say({ transcriptHint: 'aaj kaam chalu hai', file: new Blob([voice], { type: 'audio/wav' }) });

  const keys = [...objects.keys()];
  expect(keys.filter((k) => k.startsWith('media/')).length >= 2, `files written to S3 (${keys.length} objects under media/)`);
  expect(readdirSync(mediaDir).length === 0, 'nothing written to local disk');
  const photoObj = [...objects.values()].find((o) => o.type === 'image/png');
  expect(photoObj && Buffer.compare(photoObj.body, photo) === 0, 'photo stored byte for byte with its content type');

  const media = mongoose.connection.collection('media');
  const docs = await media.find({ phone: OWNER }).sort({ createdAt: 1 }).toArray();
  expect(docs.length >= 2 && docs.every((d) => d.storage === 's3'), 'media records marked storage: s3');

  console.log('Download through the API');
  const pic = docs.find((d) => d.mimeType === 'image/png');
  const r = await fetch(`${API}/media/${pic._id}`, { headers: { authorization: `Bearer ${owner}` } });
  const got = Buffer.from(await r.arrayBuffer());
  if (r.status !== 200 || Buffer.compare(got, photo))
    console.log(`     got ${r.status} ${r.headers.get('content-type')} ${got.length}B: ${got.subarray(0, 200).toString()}`);
  expect(r.status === 200 && r.headers.get('content-type') === 'image/png' && Buffer.compare(got, photo) === 0, 'photo served from S3 (same bytes, image/png)');
  expect(Number(r.headers.get('content-length')) === photo.length, 'content-length set');
  const stranger = (await j('/auth/phone/login', post({ phone: '919999000006' }))).token;
  expect((await fetch(`${API}/media/${pic._id}`, { headers: { authorization: `Bearer ${stranger}` } })).status === 404, 'another user still cannot open it');

  console.log('File saved on disk before the switch');
  const legacyKey = `${new mongoose.Types.ObjectId().toHexString()}.jpg`;
  const legacyBytes = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#aa3333' } })
    .jpeg()
    .toBuffer();
  writeFileSync(join(mediaDir, legacyKey), legacyBytes);
  const legacyId = new mongoose.Types.ObjectId();
  await media.insertOne({
    _id: legacyId,
    phone: OWNER,
    companyId: pic.companyId,
    mimeType: 'image/jpeg',
    size: legacyBytes.length,
    storageKey: legacyKey,
    sha256: 'x',
    createdAt: new Date(),
  });
  const lr = await fetch(`${API}/media/${legacyId}`, { headers: { authorization: `Bearer ${owner}` } });
  expect(lr.status === 200 && Buffer.compare(Buffer.from(await lr.arrayBuffer()), legacyBytes) === 0, 'old disk file still served while not yet in S3');
  expect(
    (await fetch(`${API}/media/${new mongoose.Types.ObjectId()}`, { headers: { authorization: `Bearer ${owner}` } })).status === 404,
    'unknown media → 404',
  );

  console.log('Copy script');
  // Async: the fake S3 lives in this process, so a blocking spawn would deadlock.
  const run = (args = []) =>
    new Promise((done) => {
      const p = spawn(process.execPath, [join(API_DIR, 'scripts/media-to-s3.mjs'), ...args], { env: { ...process.env, ...s3env } });
      let stdout = '';
      p.stdout.on('data', (d) => (stdout += d));
      p.stderr.on('data', (d) => (stdout += d));
      p.on('close', (status) => done({ status, stdout }));
    });
  const dryRun = await run(['--dry-run']);
  expect(dryRun.status === 0 && /Would copy 1 /.test(dryRun.stdout) && !objects.has(`media/${legacyKey}`), 'dry run copies nothing');
  const first = await run();
  expect(
    first.status === 0 && /Copied 1 /.test(first.stdout) && Buffer.compare(objects.get(`media/${legacyKey}`)?.body ?? Buffer.alloc(0), legacyBytes) === 0,
    'old file copied to S3 with the same bytes',
  );
  expect(objects.get(`media/${legacyKey}`)?.type === 'image/jpeg', 'content type set from the extension');
  const again = await run();
  expect(again.status === 0 && /Copied 0 .*already there 1/.test(again.stdout), 'second run skips files already copied');
  const goneId = new mongoose.Types.ObjectId();
  await media.insertOne({
    _id: goneId,
    phone: OWNER,
    companyId: pic.companyId,
    mimeType: 'image/png',
    size: 1,
    storageKey: `${goneId}.png`,
    sha256: 'y',
    createdAt: new Date(),
  });
  expect(
    (await fetch(`${API}/media/${goneId}`, { headers: { authorization: `Bearer ${owner}` } })).status === 404,
    'record whose file is nowhere → 404, not a server error',
  );
  rmSync(join(mediaDir, legacyKey));
  const lr2 = await fetch(`${API}/media/${legacyId}`, { headers: { authorization: `Bearer ${owner}` } });
  expect(lr2.status === 200 && Buffer.compare(Buffer.from(await lr2.arrayBuffer()), legacyBytes) === 0, 'after deleting the disk copy it is served from S3');
} catch (e) {
  failures++;
  console.log(`   ✘ ERROR: ${e.stack ?? e}`);
}
console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
server.kill();
fake.close();
await mongoose.disconnect();
rmSync(mediaDir, { recursive: true, force: true });
if (failures) console.log('\n--- server log (tail) ---\n' + serverLog.split('\n').slice(-25).join('\n'));
process.exit(failures ? 1 : 0);
