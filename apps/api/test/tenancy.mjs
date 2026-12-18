// One company cannot touch another's data. Company B's owner sends forged button taps that
// carry company A's ids (undo, move, fraud alerts, indents, sites) and nothing of A changes.
// Also: a query without companyId is refused by the guard (TENANT_GUARD=strict).
// Own server on :3103 against local Mongo DB "octo_tenancytest" (dropped first).
// Needs a build: npm run build -w @octo/api.   Usage: node apps/api/test/tenancy.mjs
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const API_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(API_DIR, 'package.json'));
const mongoose = require('mongoose');
const MONGO = process.env.TENANCY_TEST_MONGO || 'mongodb://127.0.0.1:27017/octo_tenancytest';
const PORT = 3103;
const API = `http://127.0.0.1:${PORT}/api`;
const A_OWNER = '919777000001';
const B_OWNER = '919888000001';

let failures = 0;
const expect = (cond, label) => {
  if (cond) console.log(`   ✔ ${label}`);
  else {
    failures++;
    console.log(`   ✘ FAIL: ${label}`);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const oid = () => new mongoose.Types.ObjectId();

/* ── Guard on its own: the built schemas carry the plugin ── */
console.log('Query guard');
process.env.TENANT_GUARD = 'strict';
const { MODELS } = require(join(API_DIR, 'dist/schemas/index.js'));
const { ANY_COMPANY } = require(join(API_DIR, 'dist/core/tenancy.js'));
const conn = await mongoose.createConnection(MONGO).asPromise();
await conn.dropDatabase();
const model = (name) => conn.model(name, MODELS.find((m) => m.name === name).schema);
const Site = model('Site');
const refused = await Site.find({ name: 'x' }).then(
  () => null,
  (e) => e,
);
expect(refused?.name === 'TenancyError', 'find without companyId is refused');
expect(/^Site\.find without companyId/.test(refused?.message ?? ''), `error names the collection and the operation (${refused?.message?.slice(0, 60)}…)`);
expect(Array.isArray(await Site.find({ companyId: oid() })), 'find with companyId runs');
expect(Array.isArray(await Site.find({ name: 'x' }).setOptions(ANY_COMPANY)), 'find marked ANY_COMPANY runs');
const aggRefused = await Site.aggregate([{ $match: { active: true } }]).then(
  () => null,
  (e) => e,
);
expect(aggRefused?.name === 'TenancyError', 'aggregate whose first $match has no companyId is refused');
expect(Array.isArray(await model('Lead').find({})), 'platform collections (leads) are not scoped');

/* ── Two companies ── */
const A = { company: oid(), owner: oid(), site: oid(), group: 'grp-a-1', alert: oid(), indent: oid() };
const B = { company: oid(), owner: oid(), site: oid() };
const db = conn.db;
await db.collection('companies').insertMany([
  { _id: A.company, name: 'Alpha Builders', createdAt: new Date() },
  { _id: B.company, name: 'Beta Constructions', createdAt: new Date() },
]);
await db.collection('users').insertMany([
  { _id: A.owner, phone: A_OWNER, name: 'Asha', companyId: A.company, role: 'OWNER', active: true, siteIds: [] },
  { _id: B.owner, phone: B_OWNER, name: 'Bharat', companyId: B.company, role: 'OWNER', active: true, siteIds: [] },
]);
await db.collection('sites').insertMany([
  { _id: A.site, companyId: A.company, name: 'Alpha Tower', active: true, createdAt: new Date() },
  { _id: B.site, companyId: B.company, name: 'Beta Villa', active: true, createdAt: new Date() },
]);
await db.collection('ledgerentries').insertOne({
  companyId: A.company,
  siteId: A.site,
  groupId: A.group,
  kind: 'EXPENSE',
  mode: 'CASH',
  category: 'MATERIAL',
  item: 'Cement',
  amount: 5000,
  createdBy: B.owner,
  status: 'ACTIVE',
  flags: ['RATE_SPIKE'],
  mediaIds: [],
  occurredAt: new Date(),
});
await db.collection('alerts').insertOne({
  _id: A.alert,
  companyId: A.company,
  kind: 'RATE_SPIKE',
  message: 'rate check',
  status: 'OPEN',
  refs: { groupId: A.group },
  createdAt: new Date(),
});
await db.collection('indents').insertOne({
  _id: A.indent,
  companyId: A.company,
  siteId: A.site,
  number: 1,
  requestedBy: A.owner,
  status: 'PENDING',
  items: [{ item: 'Cement', qty: 100, unit: 'bori' }],
  createdAt: new Date(),
});
await conn.close();

const server = spawn(process.execPath, ['dist/main.js'], {
  cwd: API_DIR,
  env: {
    ...process.env,
    NODE_ENV: 'test',
    TENANT_GUARD: 'strict',
    PORT: String(PORT),
    MONGO_URI: MONGO,
    LLM_API_KEY: '',
    GEMINI_API_KEY: '',
    WA_PHONE_NUMBER_ID: '',
    WA_ACCESS_TOKEN: '',
    DEFAULT_CHANNEL: 'web',
    SCHEDULER_ENABLED: 'false',
    LOG_DIR: 'off',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

await mongoose.connect(MONGO);
const col = (n) => mongoose.connection.collection(n);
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
  const login = async (phone) => {
    const r = await fetch(`${API}/auth/phone/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) });
    return (await r.json()).token;
  };
  const bToken = await login(B_OWNER);
  const tap = async (interactiveId) => {
    const fd = new FormData();
    fd.set('interactiveId', interactiveId);
    const r = await fetch(`${API}/web/messages`, { method: 'POST', body: fd, headers: { authorization: `Bearer ${bToken}` } });
    if (!r.ok) throw new Error(`tap ${interactiveId}: ${r.status} ${await r.text()}`);
    await sleep(700);
    const last = await col('messagelogs').find({ phone: B_OWNER, direction: 'out' }).sort({ _id: -1 }).limit(1).toArray();
    return last[0]?.text ?? '';
  };
  const entryA = () => col('ledgerentries').findOne({ groupId: A.group });

  console.log("Company B taps buttons carrying company A's ids");
  let reply = await tap(`undo:${A.group}`);
  expect((await entryA()).status === 'ACTIVE', `undo: A's entry stays (reply: "${reply.slice(0, 50)}")`);
  reply = await tap(`move:${A.group}:${B.site}`);
  const moved = await entryA();
  expect(moved.status === 'ACTIVE' && String(moved.siteId) === String(A.site), `move: A's entry not moved to B's site (reply: "${reply.slice(0, 50)}")`);
  expect((await col('ledgerentries').countDocuments({ companyId: B.company })) === 0, 'move: no copy of the entry created in B');
  reply = await tap(`fraud_view:${A.alert}`);
  expect(/nahi mila/.test(reply), `fraud_view: A's alert not shown (reply: "${reply.slice(0, 50)}")`);
  await tap(`fraud_ok:${A.alert}`);
  const al = await col('alerts').findOne({ _id: A.alert });
  expect(al.status === 'OPEN', "fraud_ok: A's alert stays open");
  expect((await entryA()).flags.includes('RATE_SPIKE'), "fraud_ok: A's entry keeps its flag");
  await tap(`fraud_undo:${A.alert}`);
  expect((await entryA()).status === 'ACTIVE', "fraud_undo: A's entry not reversed");
  await tap(`indent_ok:${A.indent}`);
  expect((await col('indents').findOne({ _id: A.indent })).status === 'PENDING', "indent_ok: A's indent not approved");
  await tap(`indent_hold:${A.indent}`);
  expect((await col('indents').findOne({ _id: A.indent })).status === 'PENDING', "indent_hold: A's indent not put on hold");
  await tap(`set_site:${A.site}`);
  const st = await col('conversationstates').findOne({ phone: B_OWNER });
  expect(String(st?.activeSiteId ?? '') !== String(A.site), "set_site: B cannot make A's site their active site");

  console.log('Company B sees only its own data');
  // The dashboard needs a magic-link session: ask for it in chat like a real owner.
  const fd = new FormData();
  fd.set('text', 'dashboard');
  await fetch(`${API}/web/messages`, { method: 'POST', body: fd, headers: { authorization: `Bearer ${bToken}` } });
  await sleep(900);
  const linkMsg = (await col('messagelogs').find({ phone: B_OWNER, direction: 'out' }).sort({ _id: -1 }).limit(1).toArray())[0]?.text ?? '';
  const magic = linkMsg.match(/\/d\/([A-Za-z0-9_.-]+)/)?.[1];
  const sess = await fetch(`${API}/dash/magic`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: magic }),
  }).then((r) => r.json());
  expect(!!sess.token, 'B logs in to the dashboard');
  const auth = { headers: { authorization: `Bearer ${sess.token}` } };
  const dr = await fetch(`${API}/dash/overview`, auth);
  const dash = await dr.text();
  expect(dr.status === 200 && dash.includes('Beta Villa') && !dash.includes('Alpha'), `B's dashboard shows B's site and nothing of A (${dr.status})`);
  const other = await fetch(`${API}/dash/site/${A.site}`, auth);
  expect(other.status === 404 && !(await other.text()).includes('Alpha'), `opening A's site from B's dashboard is refused (${other.status})`);
  const cr = await fetch(`${API}/dash/export.csv`, auth);
  const csv = await cr.text();
  expect(cr.status === 200 && !csv.includes('Cement') && !csv.includes('Alpha'), `B's ledger export has none of A's entries (${cr.status})`);
  expect(!/TenancyError/.test(serverLog), 'no unscoped query reached the database during the run');
  expect(
    !/Kuch gadbad/.test((await col('messagelogs').find({ phone: B_OWNER, direction: 'out' }).toArray()).map((m) => m.text).join('\n')),
    'no error replies to B',
  );
} catch (e) {
  failures++;
  console.log(`   ✘ ERROR: ${e.stack ?? e}`);
}
console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
server.kill();
await mongoose.disconnect();
if (failures) console.log('\n--- server log (tail) ---\n' + serverLog.split('\n').slice(-30).join('\n'));
process.exit(failures ? 1 : 0);
