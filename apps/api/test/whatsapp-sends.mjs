// WhatsApp sends end to end on their own server and database, with a local stand-in for Meta's
// Graph API (no real Meta call is made): a delivery logged without a challan photo goes to the
// dealer as the approved octo_delivery_confirm template with the "no photo" card as its image
// header; delivery receipts move a message forward (never back) and a failed receipt records
// Meta's reason; a send Meta refuses is marked failed; the admin's Failed sends list shows both;
// a new owner's setup nudge (free message inside 24h, octo_setup_step template outside); the admin
// deleting a number after one confirmation (owner: the whole company; supervisor, dealer: their login and chats).
// Needs a build (npm run build -w @octo/api) and MongoDB.  Usage: node apps/api/test/whatsapp-sends.mjs
import { spawn } from 'child_process';
import { randomBytes } from 'crypto';
import { createServer } from 'http';
import { join } from 'path';
import mongoose from 'mongoose';

const API_DIR = join(import.meta.dirname, '..');
const MONGO = process.env.WA_TEST_MONGO || 'mongodb://127.0.0.1:27017/octo_watest';
const PORT = 3110;
const GRAPH_PORT = 3111;
const API = `http://127.0.0.1:${PORT}/api`;
const SUPERVISOR = '919999000002';
const DEALER = '919999000004';
const PHONE_ID = 'test-phone-id';
// Values made for this run only.
const ADMIN_PASSWORD = randomBytes(12).toString('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
const expect = (ok, what) => {
  console.log(`${ok ? '  ✔' : '  ✘'} ${what}`);
  if (!ok) failures++;
};

// ── Graph API stand-in: media uploads and messages; refuses one number like Meta would ──
const graph = { media: 0, messages: [] };
const REFUSED = '919999000099';
const stub = createServer((req, res) => {
  const chunks = [];
  req.on('data', (d) => chunks.push(d));
  req.on('end', () => {
    const send = (code, json) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(json));
    if (req.url.endsWith(`/${PHONE_ID}/media`)) return send(200, { id: `wa_media_${++graph.media}` });
    if (req.url.endsWith(`/${PHONE_ID}/messages`)) {
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
      graph.messages.push(body);
      if (body.to === REFUSED) return send(400, { error: { code: 131026, message: 'Message undeliverable' } });
      return send(200, { messages: [{ id: `wamid.${graph.messages.length}` }] });
    }
    send(404, { error: { message: `stub: no route ${req.url}` } });
  });
});
await new Promise((r) => stub.listen(GRAPH_PORT, '127.0.0.1', r));

const server = spawn(process.execPath, ['dist/main.js'], {
  cwd: API_DIR,
  env: {
    ...process.env,
    ENV_FILE: 'none',
    NODE_ENV: 'test',
    TENANT_GUARD: 'strict',
    PORT: String(PORT),
    MONGO_URI: MONGO,
    AUTH_SECRET: randomBytes(16).toString('hex'),
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD,
    LLM_API_KEY: '',
    GEMINI_API_KEY: '',
    WA_PHONE_NUMBER_ID: PHONE_ID,
    WA_ACCESS_TOKEN: 'stub-token',
    WA_APP_SECRET: '',
    WA_GRAPH_URL: `http://127.0.0.1:${GRAPH_PORT}`,
    DEFAULT_CHANNEL: 'whatsapp',
    SCHEDULER_ENABLED: 'false',
    LOG_DIR: 'off',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

await mongoose.connect(MONGO);
await mongoose.connection.dropDatabase();
const col = (n) => mongoose.connection.collection(n);
const http = async (method, path, { token, body } = {}) => {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const say = async (token, text) => {
  const fd = new FormData();
  fd.set('text', text);
  await fetch(`${API}/web/messages`, { method: 'POST', body: fd, headers: { authorization: `Bearer ${token}` } });
  await sleep(1200);
};
const receipt = (id, status, errors) =>
  fetch(`${API}/whatsapp/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id, status, recipient_id: DEALER, ...(errors ? { errors } : {}) }] } }] }],
    }),
  }).then(() => sleep(400));
const logOf = (externalId) => col('messagelogs').findOne({ externalId, direction: 'out' });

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
  const admin = (await http('POST', '/auth/admin/login', { body: { username: 'admin', password: ADMIN_PASSWORD } })).json.token;
  expect((await http('POST', '/admin/seed', { token: admin })).status < 300, 'demo company seeded');
  const sup = (await http('POST', '/auth/phone/login', { body: { phone: SUPERVISOR } })).json.token;

  // 1. A delivery without a photo: the dealer never wrote to OCTO, so the template goes out.
  await say(sup, '200 bori cement Rakesh Traders se aaya');
  const toDealer = graph.messages.find((m) => m.to === DEALER);
  expect(toDealer?.type === 'template' && toDealer.template?.name === 'octo_delivery_confirm', 'dealer gets the octo_delivery_confirm template');
  expect(toDealer?.template?.language?.code === 'hi', 'in the approved language (hi)');
  const comps = toDealer?.template?.components ?? [];
  const header = comps.find((c) => c.type === 'header');
  expect(
    header?.parameters?.[0]?.type === 'image' && /^wa_media_/.test(header.parameters[0].image?.id ?? ''),
    'image header filled with the uploaded no-photo card',
  );
  expect(graph.media === 1, 'the no-photo card was uploaded once');
  expect(comps.find((c) => c.type === 'body')?.parameters?.length === 4, 'body has the 4 approved params');
  expect(comps.filter((c) => c.sub_type === 'quick_reply').length === 2, 'two quick-reply payloads (Confirm / Dispute)');

  // 2. Delivery receipts: forward only; failed records why.
  const wamid = `wamid.${graph.messages.indexOf(toDealer) + 1}`;
  expect((await logOf(wamid))?.status === 'sent', 'message log is "sent" with its wamid');
  await receipt(wamid, 'delivered');
  await receipt(wamid, 'sent');
  expect((await logOf(wamid))?.status === 'delivered', 'a late "sent" receipt does not undo "delivered"');
  await receipt(wamid, 'read');
  expect((await logOf(wamid))?.status === 'read', '"read" moves it forward');
  await receipt(wamid, 'failed', [{ code: 131049, title: 'This message was not delivered to maintain healthy ecosystem engagement.' }]);
  const failed = await logOf(wamid);
  expect(failed?.status === 'failed' && /131049/.test(failed?.error ?? ''), 'a failed receipt marks it failed with Meta’s code');

  // 3. A send Meta refuses outright is failed at once.
  await col('dealers').updateOne({ phone: DEALER }, { $set: { phone: REFUSED } });
  await say(sup, '10 trolley ret Rakesh Traders se aayi');
  const refused = await col('messagelogs').findOne({ phone: REFUSED, direction: 'out' });
  expect(refused?.status === 'failed' && /131026/.test(refused?.error ?? ''), 'a refused send is failed with Graph’s error');
  await col('dealers').insertOne({ ...(await col('dealers').findOne({ phone: REFUSED })), _id: new mongoose.Types.ObjectId(), phone: DEALER });

  // 4. The admin sees both.
  const list = (await http('GET', '/admin/failed-sends?days=7', { token: admin })).json ?? [];
  const names = list.map((r) => `${r.phone}:${r.template}`);
  expect(names.includes(`${DEALER}:octo_delivery_confirm`) && names.includes(`${REFUSED}:octo_delivery_confirm`), 'Failed sends lists both failures');
  expect(
    list.every((r) => r.companies.length && r.error),
    'each row has its company and the reason',
  );
  expect((await http('GET', '/admin/failed-sends')).status === 401, 'Failed sends needs the admin');

  // 5. A new owner signs up in the web chat; the setup nudge gives the next step.
  const NEW_OWNER = '919999000077';
  const own = (await http('POST', '/auth/phone/login', { body: { phone: NEW_OWNER } })).json.token;
  for (const text of ['Hi', 'Gupta Builders', 'Ramesh', 'Sector 21']) await say(own, text);
  const [check] = await col('messagelogs').find({ phone: NEW_OWNER, direction: 'out' }).sort({ _id: -1 }).limit(1).toArray();
  expect(
    check?.type === 'buttons' && /Gupta Builders/.test(check.text) && /Ramesh/.test(check.text) && /Sector 21/.test(check.text),
    'signup: company, name and site shown to confirm',
  );
  expect(!(await col('companies').findOne({ name: 'Gupta Builders' })), 'signup: no account before the owner says yes');
  await say(own, 'haan');
  const afterSite = await col('messagelogs').find({ phone: NEW_OWNER, direction: 'out' }).sort({ _id: -1 }).limit(3).toArray();
  const [ask, sample, added] = afterSite;
  expect(/Sector 21\* add ho gayi/.test(added?.text ?? ''), 'first site: added, with the three things to try');
  expect(
    /\*sample\*/.test(sample?.text ?? '') && /Malik Summary/.test(sample.text) && /Gupta Builders/.test(sample.text),
    'then a sample Malik Summary for the firm',
  );
  expect(ask?.type === 'buttons' && /site kaun dekhta/i.test(ask.text), 'then who runs the site, with buttons');
  expect(
    (await col('ledgerentries').countDocuments({ companyId: (await col('companies').findOne({ name: 'Gupta Builders' }))?._id })) === 0,
    'the sample saves nothing',
  );
  const row = ((await http('GET', '/admin/customers', { token: admin })).json ?? []).find((c) => c.name === 'Gupta Builders');
  expect(row?.setup?.done === 1 && row.setup.next === 'team', 'Customers shows setup 1/4, next: team');
  const detail = async () => (await http('GET', `/admin/customers/${row?.id}`, { token: admin })).json?.setup;
  const d1 = await detail();
  const site1 = d1?.steps?.find((s) => s.step === 'site');
  expect(site1?.done && site1.detail === 'Sector 21' && !!site1.at && d1.next === 'team', 'customer page: site step done, "Sector 21", next: team');
  expect(d1?.nudge?.state === 'upcoming' && !d1.nudge.lastOn, 'customer page: just signed up, first nudge upcoming');
  const lastTo = async (phone) => (await col('messagelogs').find({ phone, direction: 'out' }).sort({ _id: -1 }).limit(1).toArray())[0];
  await http('POST', '/admin/run/onboarding', { token: admin, body: { companyId: row?.id } });
  const open = await lastTo(NEW_OWNER);
  expect(
    open?.type === 'buttons' && /1\/4/.test(open.text) && /site kaun dekhta/i.test(open.text),
    'inside 24h: the nudge is a free message with the team step',
  );
  await http('POST', `/admin/expire-window/${NEW_OWNER}`, { token: admin });
  await http('POST', '/admin/run/onboarding', { token: admin, body: { companyId: row?.id } });
  const closed = await lastTo(NEW_OWNER);
  expect(closed?.payload?.name === 'octo_setup_step' && closed.payload.params?.[0] === '1/4', 'outside 24h: the octo_setup_step template, "1/4"');
  // The owner runs the site, logs an expense and a delivery: setup is done, one well done, no more nudges.
  const cid = new mongoose.Types.ObjectId(row?.id);
  await col('companies').updateOne({ _id: cid }, { $set: { ownerOnSite: true } });
  await say(own, '800 ka diesel liya');
  await col('materialreceipts').insertOne({ companyId: cid, status: 'PENDING_DEALER', items: [], mediaIds: [], createdAt: new Date() });
  await http('POST', '/admin/run/onboarding', { token: admin, body: { companyId: row?.id } });
  expect(/Setup poora/.test((await lastTo(NEW_OWNER))?.text ?? ''), 'all 4 steps done: one "Setup poora" message');
  expect(!!(await col('companies').findOne({ _id: cid }))?.onboarding?.doneAt, 'setup marked done');
  const d2 = await detail();
  const by = Object.fromEntries((d2?.steps ?? []).map((s) => [s.step, s]));
  expect(
    d2?.next === null && by.team?.detail === 'Owner runs the site' && /diesel/i.test(by.expense?.detail ?? '') && by.material?.done,
    'customer page: all 4 steps with what did them',
  );
  expect(d2?.nudge?.state === 'done' && !!d2.nudge.doneAt && !!d2.nudge.lastOn, 'customer page: setup finished, last nudge day kept');

  // 6. Delete a number: preview, then delete with the preview's fingerprint (the admin confirms in a popup).
  const erase = (step, body) => http('POST', `/admin/erase/${step}`, { token: admin, body });
  const marbella = await col('companies').findOne({ name: 'Marbella Infra' });
  const booksBefore = await col('ledgerentries').countDocuments({ companyId: marbella._id });
  expect((await http('POST', '/admin/erase/preview', { body: { phone: NEW_OWNER } })).status === 401, 'delete a number: admin only');
  expect((await erase('preview', { phone: '12345' })).status === 400, 'a malformed number is refused');
  const none = (await erase('preview', { phone: '9000000001' })).json;
  expect(none?.scope === 'none' && none.items.length === 0, 'a number OCTO does not know: nothing to delete');
  expect((await erase('confirm', { phone: '9000000001', fingerprint: none?.fingerprint })).status === 400, '… and nothing is deleted');

  const pv = (await erase('preview', { phone: NEW_OWNER.slice(2) })).json;
  const n = (label) => pv?.items?.find((i) => i.label === label)?.count ?? 0;
  expect(pv?.scope === 'company' && pv.company?.name === 'Gupta Builders' && pv.roles.includes('Owner of Gupta Builders'), 'an owner: the whole company');
  expect(
    n('Company') === 1 && n('Sites') === 1 && n('Ledger entries') >= 1 && n('Chat messages') > 0,
    'the preview counts the company, sites, entries and chats',
  );
  await col('subscriptions').updateOne(
    { companyId: cid },
    { $set: { razorpaySubscriptionId: 'sub_e2e', razorpayStatus: 'active', status: 'active' } },
    { upsert: true },
  );
  const blocked = (await erase('preview', { phone: NEW_OWNER })).json;
  expect(blocked?.blockers?.length === 1 && /Cancel it on the customer page/.test(blocked.blockers[0]), 'a live Razorpay subscription blocks the delete');
  expect((await erase('confirm', { phone: NEW_OWNER, fingerprint: blocked?.fingerprint })).status === 409, '… the delete is refused while it is live');
  await col('subscriptions').updateOne({ companyId: cid }, { $set: { razorpayStatus: 'created' } });
  const unused = (await erase('preview', { phone: NEW_OWNER })).json;
  expect(unused?.blockers?.length === 1 && /auto-pay link/.test(unused.blockers[0]), 'an auto-pay link sent but not used yet also blocks the delete');
  await col('subscriptions').updateOne({ companyId: cid }, { $set: { razorpayStatus: 'cancelled', status: 'cancelled' } });

  expect((await erase('confirm', { phone: NEW_OWNER })).status === 409, 'no delete without the preview’s fingerprint');
  const stale = await erase('confirm', { phone: NEW_OWNER, fingerprint: JSON.stringify({ u: 'x' }) });
  expect(stale.status === 409 && /Look it up again/.test(stale.json?.message ?? ''), 'a stale preview is refused');
  const sentBefore = graph.messages.length;
  const done = (await erase('confirm', { phone: NEW_OWNER, fingerprint: pv.fingerprint })).json;
  expect(done?.scope === 'company' && done.total > 0 && done.deleted.some((i) => i.label === 'Company'), 'confirming the preview deletes it');
  expect(graph.messages.length === sentBefore, 'no WhatsApp message is sent for a delete');
  const left = [];
  for (const c of await mongoose.connection.db.listCollections().toArray()) {
    const k = await col(c.name).countDocuments({
      $or: [{ _id: cid }, { companyId: cid }, { 'who.companyId': cid }, { phone: NEW_OWNER }, { 'who.phone': NEW_OWNER }],
    });
    if (k) left.push(`${c.name}: ${k}`);
  }
  expect(!left.length, `nothing of Gupta Builders or its owner's number is left${left.length ? ` (${left.join(', ')})` : ''}`);
  expect((await erase('confirm', { phone: NEW_OWNER, fingerprint: pv.fingerprint })).status === 400, 'deleting again: nothing left to delete');
  const again = (await http('POST', '/auth/phone/login', { body: { phone: NEW_OWNER } })).json.token;
  await say(again, 'Hi');
  expect(/^ONBOARD/.test((await col('conversationstates').findOne({ phone: NEW_OWNER }))?.awaiting?.type ?? ''), 'the number signs up again as a new owner');

  const sp = (await erase('preview', { phone: SUPERVISOR })).json;
  expect(
    sp?.scope === 'person' && sp.roles.some((r) => r.startsWith('Supervisor at Marbella Infra')) && sp.kept.some((k) => k.includes('Marbella Infra’s books')),
    'a supervisor: their login and chats go, the books stay',
  );
  const supDone = (await erase('confirm', { phone: SUPERVISOR, fingerprint: sp.fingerprint })).json;
  const closedSup = await col('users').findOne({ companyId: marbella._id, phone: /^deleted:/ });
  expect(
    supDone?.scope === 'person' && !(await col('users').findOne({ phone: SUPERVISOR })) && closedSup?.active === false,
    'supervisor: login closed, phone freed',
  );
  expect(
    (await col('messagelogs').countDocuments({ phone: SUPERVISOR })) === 0 && (await col('groups').countDocuments({ members: SUPERVISOR })) === 0,
    'supervisor: chats gone, out of every group',
  );
  expect((await col('ledgerentries').countDocuments({ companyId: marbella._id })) === booksBefore, 'Marbella Infra’s books are unchanged');

  const dealersBefore = await col('dealers').countDocuments({ companyId: marbella._id });
  const dp = (await erase('preview', { phone: DEALER })).json;
  expect(dp?.scope === 'person' && dp.roles.some((r) => /^Dealer .+ for Marbella Infra$/.test(r)), 'a dealer: found in the company that uses them');
  await erase('confirm', { phone: DEALER, fingerprint: dp.fingerprint });
  expect(
    (await col('dealers').countDocuments({ phone: DEALER })) === 0 && (await col('dealers').countDocuments({ companyId: marbella._id })) === dealersBefore,
    'dealer: phone removed, the dealer stays by name',
  );
} catch (e) {
  failures++;
  console.error(e);
} finally {
  server.kill();
  stub.close();
  await mongoose.disconnect();
}
if (failures) {
  console.log(`\n${failures} check(s) failed. Server log tail:\n${serverLog.slice(-3000)}`);
  process.exit(1);
}
console.log('\nALL CHECKS PASSED');
