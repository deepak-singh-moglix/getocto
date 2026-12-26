// Billing end to end on its own server and database, with a local stand-in for Razorpay (no real
// Razorpay call is made): trial → auto-pay link → trial runs out → read-only chat → signed webhook
// → active, a bad or repeated webhook, a 100% coupon (free, Razorpay cancelled), a 50% coupon for
// 2 months, the owner portal billing view, and invoices: the PDF, sending one to a person on
// WhatsApp, and counting opens of their link (link previews not counted).
// Needs a build (npm run build -w @octo/api) and MongoDB.  Usage: node apps/api/test/billing.mjs
import { spawn } from 'child_process';
import { createHmac, randomBytes } from 'crypto';
import { createServer } from 'http';
import { join } from 'path';
import mongoose from 'mongoose';

const API_DIR = join(import.meta.dirname, '..');
const MONGO = process.env.BILLING_TEST_MONGO || 'mongodb://127.0.0.1:27017/octo_billingtest';
const PORT = 3108;
const RZ_PORT = 3109;
const API = `http://127.0.0.1:${PORT}/api`;
const OWNER = '919999000001';
const SUPERVISOR = '919999000002';
// Values made for this run only.
const ADMIN_PASSWORD = randomBytes(12).toString('hex');
const WEBHOOK_SECRET = randomBytes(12).toString('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
const expect = (ok, what) => {
  console.log(`${ok ? '  ✔' : '  ✘'} ${what}`);
  if (!ok) failures++;
};

// ── Razorpay stand-in ──
const rz = { calls: [], n: 0 };
const stub = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const json = body ? JSON.parse(body) : {};
    rz.calls.push({ method: req.method, url: req.url, body: json, auth: req.headers.authorization ?? '' });
    const n = ++rz.n;
    let out = {};
    if (req.url === '/plans') out = { id: `plan_${n}`, item: json.item };
    else if (req.url === '/subscriptions') out = { id: `sub_${n}`, status: 'created', short_url: `https://rzp.test/i/${n}` };
    else if (/^\/subscriptions\/[^/]+\/cancel$/.test(req.url)) out = { id: req.url.split('/')[2], status: 'cancelled' };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
  });
});
await new Promise((r) => stub.listen(RZ_PORT, '127.0.0.1', r));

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
    WA_PHONE_NUMBER_ID: '',
    WA_ACCESS_TOKEN: '',
    DEFAULT_CHANNEL: 'web',
    SCHEDULER_ENABLED: 'false',
    LOG_DIR: 'off',
    RAZORPAY_KEY_ID: 'rzp_test_billingtest',
    RAZORPAY_KEY_SECRET: 'stub-secret',
    RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    RAZORPAY_API_URL: `http://127.0.0.1:${RZ_PORT}`,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

await mongoose.connect(MONGO);
const col = (n) => mongoose.connection.collection(n);
const http = async (method, path, { token, body } = {}) => {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const say = async (token, phone, text) => {
  const fd = new FormData();
  fd.set('text', text);
  await fetch(`${API}/web/messages`, { method: 'POST', body: fd, headers: { authorization: `Bearer ${token}` } });
  await sleep(900);
  return (await col('messagelogs').find({ phone, direction: 'out' }).sort({ _id: -1 }).limit(1).toArray())[0]?.text ?? '';
};
const webhook = (payload, eventId, secret = WEBHOOK_SECRET) => {
  const raw = JSON.stringify(payload);
  return fetch(`${API}/billing/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': createHmac('sha256', secret).update(raw).digest('hex'),
      'x-razorpay-event-id': eventId,
    },
    body: raw,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
};
const subOf = async () => col('subscriptions').findOne({});
/** Indian financial year, as on invoices: "2026-27". */
const fy = (d) => {
  const [y, m] = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};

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
  // Billing launched before this company was made, so it gets the trial (not "existing customer").
  await col('plans').insertOne({
    code: 'standard',
    name: 'OCTO Monthly',
    amount: 999,
    gstPercent: 18,
    trialDays: 21,
    graceDays: 7,
    launchedAt: new Date(Date.now() - 86_400_000),
    razorpayPlans: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const owner = (await http('POST', '/auth/phone/login', { body: { phone: OWNER } })).json.token;
  const sup = (await http('POST', '/auth/phone/login', { body: { phone: SUPERVISOR } })).json.token;

  console.log('Trial and the auto-pay link');
  let reply = await say(owner, OWNER, 'subscription');
  expect(/Free trial/.test(reply) && /rzp\.test\/i\//.test(reply), `"subscription" shows the trial and the Razorpay link (reply: "${reply.slice(0, 60)}…")`);
  const subCall = rz.calls.find((c) => c.url === '/subscriptions');
  expect(!!subCall?.body.start_at, 'the first charge waits for the trial to end (start_at set)');
  expect(rz.calls.find((c) => c.url === '/plans')?.body.item.amount === 117882, 'Razorpay plan made at ₹999 + 18% GST (117882 paise)');
  expect(
    rz.calls.every((c) => c.auth.startsWith('Basic ')),
    'every Razorpay call carries the key (Basic auth)',
  );
  let overview = (await http('GET', '/admin/billing', { token: admin })).json;
  expect(overview.companies[0]?.status === 'trialing', 'admin: the company is on trial');

  console.log('Trial over, grace over: read-only');
  await col('subscriptions').updateOne({}, { $set: { trialEndsAt: new Date(Date.now() - 86_400_000), status: 'trialing' } });
  reply = await say(owner, OWNER, 'subscription');
  expect(/Payment due/.test(reply), `the owner is told a payment is due (reply: "${reply.slice(0, 60)}…")`);
  const lapsed = await subOf();
  expect(lapsed.status === 'past_due' && lapsed.graceEndsAt > new Date(Date.now() + 6 * 86_400_000), 'trial over: past_due with 7 days of grace');
  await col('subscriptions').updateOne({}, { $set: { graceEndsAt: new Date(Date.now() - 60_000) } });
  reply = await say(sup, SUPERVISOR, 'cement 500 diye');
  expect(/payment baaki/.test(reply), `a supervisor's new entry is refused (reply: "${reply.slice(0, 60)}…")`);
  expect((await col('ledgerentries').countDocuments({})) === 0, 'no ledger entry saved');
  reply = await say(owner, OWNER, 'balance');
  expect(!/payment baaki/.test(reply), 'questions still work while read-only');
  expect((await subOf()).status === 'past_due', 'subscription saved as past_due');

  console.log('Razorpay webhooks');
  const rzId = (await subOf()).razorpaySubscriptionId;
  const now = Math.floor(Date.now() / 1000);
  const charged = {
    event: 'subscription.charged',
    payload: {
      subscription: { entity: { id: rzId, status: 'active', current_start: now, current_end: now + 30 * 86400 } },
      payment: { entity: { id: 'pay_test_1', amount: 117882, method: 'upi', invoice_id: 'inv_1' } },
    },
  };
  expect((await webhook(charged, 'evt_bad', 'wrong-secret')).status === 401, 'a webhook with a bad signature is refused (401)');
  expect((await webhook(charged, 'evt_1')).status === 200, 'a signed subscription.charged is accepted');
  expect((await webhook(charged, 'evt_1')).json?.skipped === 'duplicate', 'the same event again is skipped');
  const s = await subOf();
  expect(s.status === 'active' && !!s.currentPeriodEnd, 'subscription active with a paid period');
  const pays = await col('billingpayments').find({}).toArray();
  expect(pays.length === 1 && pays[0].amount === 1178.82 && pays[0].gst === 179.82, 'one payment of ₹1,178.82 saved (₹999 + GST ₹179.82)');
  expect(pays[0].invoice?.number === 'OCTO/' + fy(new Date()) + '/0001' && pays[0].invoice.taxable === 999, 'invoice OCTO/<year>/0001 issued, taxable ₹999');
  await sleep(500);
  const toOwner = await col('messagelogs').find({ phone: OWNER, direction: 'out' }).sort({ _id: -1 }).limit(4).toArray();
  expect(
    toOwner.some((m) => /payment mil gaya|payment received/i.test(m.text ?? '')),
    'the owner gets "✅ payment received" on WhatsApp',
  );
  expect(
    toOwner.some((m) => m.type === 'document' || /\.pdf/.test(JSON.stringify(m.payload ?? {}))),
    'with the invoice PDF attached',
  );
  await webhook(charged, 'evt_1_retry');
  await sleep(500);
  const paidMsgs = (await col('messagelogs').find({ phone: OWNER, direction: 'out' }).toArray()).filter((m) =>
    /payment mil gaya|payment received/i.test(m.text ?? ''),
  );
  expect(paidMsgs.length === 1, 'the same payment again does not message twice');
  reply = await say(sup, SUPERVISOR, 'cement 500 diye');
  expect(!/payment baaki/.test(reply), 'entries work again after payment');

  console.log('Invoices: PDF, share, opens');
  reply = await say(owner, OWNER, 'dashboard');
  const ownerDash = (await http('POST', '/dash/magic', { body: { token: reply.match(/\/d\/([A-Za-z0-9_.-]+)/)?.[1] } })).json?.token;
  const payId = String(pays[0]._id);
  const pdf = await fetch(`${API}/dash/billing/invoices/${payId}.pdf`, { headers: { authorization: `Bearer ${ownerDash}` } });
  expect(pdf.status === 200 && (await pdf.text()).startsWith('%PDF-'), 'owner opens the invoice PDF');
  expect((await fetch(`${API}/dash/billing/invoices/${payId}.pdf`)).status === 401, 'not without a login');
  const dl = await fetch(`${API}/dash/billing/invoices/${payId}.pdf?download=1`, { headers: { authorization: `Bearer ${ownerDash}` } });
  expect(dl.status === 200 && /^attachment; filename="OCTO-/.test(dl.headers.get('content-disposition') ?? ''), 'owner downloads the invoice as a file');
  const onAutopay = (await http('GET', '/dash/billing', { token: ownerDash })).json;
  expect(onAutopay.payUrl === null && onAutopay.canSubscribe === false, 'auto-pay on: no "Set up auto-pay" button');
  expect(
    (await http('POST', `/dash/billing/details`, { token: ownerDash, body: { name: 'Sharma Builders', gstin: 'bad' } })).status === 400,
    'a bad GSTIN is refused',
  );
  const details = await http('POST', `/dash/billing/details`, {
    token: ownerDash,
    body: { name: 'Sharma Builders', gstin: '07aabcs1429b1z1', address: 'Delhi' },
  });
  expect(details.json?.gstin === '07AABCS1429B1Z1', 'owner saves billing details with a GSTIN');
  expect(
    (await http('POST', `/dash/billing/invoices/${payId}/share`, { token: ownerDash, body: { name: 'CA', phone: '123' } })).status === 400,
    'a bad phone is refused',
  );
  const shared = await http('POST', `/dash/billing/invoices/${payId}/share`, { token: ownerDash, body: { name: 'Gupta CA', phone: '98100 11111' } });
  expect(shared.status === 200 && shared.json?.phone === '919810011111' && shared.json.opens === 0, 'owner sends it to Gupta CA');
  await sleep(300);
  const sentText = (await col('messagelogs').find({ phone: '919810011111', direction: 'out' }).toArray()).map((m) => m.text).join('\n');
  const token = sentText.match(/\/api\/s\/([A-Za-z0-9_-]+)/)?.[1];
  expect(!!token, 'Gupta CA got a WhatsApp message with their own link');
  const open = (ua, method = 'GET') => fetch(`${API}/s/${token}`, { method, headers: { 'user-agent': ua } });
  expect((await open('WhatsApp/2.24.1 A')).status === 200, 'the WhatsApp link preview gets the PDF');
  expect((await open('Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile', 'HEAD')).status === 200, 'a HEAD request works');
  const opened = await open('Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile');
  expect(opened.status === 200 && opened.headers.get('content-type') === 'application/pdf', 'Gupta CA opens the PDF from the link');
  await open('Mozilla/5.0 (iPhone) Safari/604.1');
  expect((await fetch(`${API}/s/not-a-real-token-xxxxx`)).status === 404, 'a wrong token is 404');
  const second = await http('POST', `/admin/customers/${s.companyId}/invoices/${payId}/share`, {
    token: admin,
    body: { name: 'Accounts', phone: '9810022222' },
  });
  expect(second.status === 200, 'admin sends it to Accounts too');
  const view = (await http('GET', '/dash/billing', { token: ownerDash })).json;
  const row = view.payments.find((p) => p.id === payId);
  const gupta = row?.shares.find((x) => x.name === 'Gupta CA');
  expect(row?.invoiceNumber?.startsWith('OCTO/') && row.shares.length === 2, 'the payment lists its invoice number and both people');
  expect(gupta?.opens === 2 && !!gupta.firstOpenedAt && !!gupta.lastOpenedAt, 'Gupta CA: opened 2 times (preview and HEAD not counted)');
  expect(row.shares.find((x) => x.name === 'Accounts')?.opens === 0, 'Accounts: not opened yet');
  const adminRow = (await http('GET', '/admin/billing', { token: admin })).json.companies[0];
  expect(adminRow.sharesSent === 2 && adminRow.sharesOpened === 1, 'admin overview: 2 sent, 1 opened');
  const viaAdmin = await fetch(`${API}/admin/customers/${s.companyId}/invoices/${payId}.pdf`, { headers: { authorization: `Bearer ${admin}` } });
  expect(viaAdmin.status === 200, 'admin opens the invoice PDF');

  console.log('Owner cancels auto-pay, then sets it up again');
  const paidTill = (await subOf()).currentPeriodEnd;
  expect((await http('GET', '/dash/billing', { token: ownerDash })).json.canCancel === true, 'auto-pay on: the owner may cancel');
  expect((await http('POST', '/dash/billing/cancel', {})).status === 401, 'not without a login');
  const cancelled = (await http('POST', '/dash/billing/cancel', { token: ownerDash })).json;
  const rzCancel = rz.calls.filter((c) => c.url.endsWith('/cancel')).at(-1);
  expect(rzCancel?.url.includes(rzId) && Number(rzCancel.body.cancel_at_cycle_end) === 1, 'Razorpay stops auto-pay at the end of the paid month');
  expect(
    cancelled.status === 'cancelled' && cancelled.access === 'full' && /Cancelled · works till/.test(cancelled.headline),
    'cancelled, works till the paid month ends',
  );
  expect(new Date(cancelled.currentPeriodEnd).getTime() === new Date(paidTill).getTime(), 'the paid month is kept');
  expect(cancelled.canCancel === false && cancelled.canSubscribe === true && cancelled.payUrl === null, 'no Cancel button; "Set up auto-pay" is back');
  await sleep(300);
  const stopMsgs = (await col('messagelogs').find({ phone: OWNER, direction: 'out' }).toArray()).filter((m) =>
    /auto-pay (band ho gaya|stopped)/i.test(m.text ?? ''),
  );
  expect(
    stopMsgs.length === 1 && /tak chalta rahega|keeps working till/.test(stopMsgs[0].text) && /\/dash\/billing/.test(stopMsgs[0].text),
    'the owner is told on WhatsApp: auto-pay stopped, works till …, link to switch it on',
  );
  const stale = {
    event: 'subscription.activated',
    payload: { subscription: { entity: { id: rzId, status: 'active', current_start: now, current_end: now + 30 * 86400 } } },
  };
  await webhook(stale, 'evt_stale');
  expect((await subOf()).status === 'cancelled', 'the old auto-pay, still "active" at Razorpay, does not undo the cancel');
  const resub = (await http('POST', '/dash/billing/subscribe', { token: ownerDash })).json;
  const created = rz.calls.filter((c) => c.url === '/subscriptions').at(-1);
  expect(
    !!resub.payUrl && created.body.start_at === Math.floor(new Date(paidTill).getTime() / 1000),
    'a new auto-pay starts when the paid month ends (no double charge)',
  );
  expect(resub.checkout?.subscriptionId === (await subOf()).razorpaySubscriptionId && !!resub.checkout?.key, 'the portal can open it in Razorpay Checkout');
  const newId = (await subOf()).razorpaySubscriptionId;
  expect(newId !== rzId, 'it is a new Razorpay subscription');
  const onMsgs = async () =>
    (await col('messagelogs').find({ phone: OWNER, direction: 'out' }).toArray()).filter((m) => /auto-pay (chalu ho gaya|is on)/i.test(m.text ?? ''));
  const chargeAt = Math.floor(new Date(paidTill).getTime() / 1000);
  const reauth = { event: 'subscription.authenticated', payload: { subscription: { entity: { id: newId, status: 'authenticated', charge_at: chargeAt } } } };
  await webhook(reauth, 'evt_reauth');
  const back = (await http('GET', '/dash/billing', { token: ownerDash })).json;
  expect(back.status === 'active' && back.canCancel === true && /auto-pay is on/.test(back.headline), 'auto-pay on again: active');
  expect(back.checkout === null && back.payUrl === null, 'nothing left to set up: no Checkout');
  await sleep(300);
  const on = await onMsgs();
  expect(
    on.length === 1 && /\/dash\/billing/.test(on[0].text) && on[0].text.includes('₹'),
    'the owner is told on WhatsApp: auto-pay is on, next charge ₹… on …',
  );
  await webhook(reauth, 'evt_reauth');
  await sleep(300);
  expect((await onMsgs()).length === 1, 'a repeated webhook does not tell them twice');
  await webhook({ event: 'subscription.cancelled', payload: { subscription: { entity: { id: newId, status: 'cancelled' } } } }, 'evt_upi_cancel');
  await sleep(300);
  const stopMsgs2 = (await col('messagelogs').find({ phone: OWNER, direction: 'out' }).toArray()).filter((m) =>
    /auto-pay (band ho gaya|stopped)/i.test(m.text ?? ''),
  );
  expect((await subOf()).status === 'cancelled' && stopMsgs2.length === 2, 'stopped from the UPI app: cancelled, and the owner is told too');
  await http('POST', '/dash/billing/subscribe', { token: ownerDash });
  await webhook(
    { event: 'subscription.authenticated', payload: { subscription: { entity: { id: (await subOf()).razorpaySubscriptionId, status: 'authenticated' } } } },
    'evt_reauth2',
  );
  expect((await subOf()).status === 'active', 'and set up again');

  console.log('Coupons');
  const forOther = await http('POST', '/admin/billing/coupons', {
    token: admin,
    body: { code: 'ONLYOTHER', kind: 'percent', value: 100, duration: 'forever', companyIds: [String(new mongoose.Types.ObjectId())] },
  });
  expect(forOther.status === 200, 'admin creates a coupon for another company');
  const notMine = await http('POST', '/admin/customers/' + s.companyId + '/billing', { token: admin, body: { action: 'coupon', code: 'ONLYOTHER' } });
  expect(notMine.status === 400, 'it cannot be used by this company');
  expect(
    (await http('POST', '/admin/billing/coupons', { token: admin, body: { code: 'BAD', kind: 'percent', value: 120, duration: 'forever' } })).status === 400,
    'a 120% coupon is refused',
  );
  await http('POST', '/admin/billing/coupons', {
    token: admin,
    body: { code: 'FREE100', kind: 'percent', value: 100, duration: 'forever', maxRedemptions: 1 },
  });
  const cancelsBefore = rz.calls.filter((c) => c.url.endsWith('/cancel')).length;
  const free = await http('POST', `/admin/customers/${s.companyId}/billing`, { token: admin, body: { action: 'coupon', code: 'FREE100' } });
  expect(free.json?.billing?.status === 'free' && free.json.billing.amount === 0, '100% coupon: free, ₹0');
  expect(rz.calls.filter((c) => c.url.endsWith('/cancel')).length === cancelsBefore + 1, 'its Razorpay auto-pay is cancelled');
  reply = await say(owner, OWNER, 'subscription');
  expect(/free/i.test(reply) && !/rzp\.test/.test(reply), 'the bot says OCTO is free, with no pay link');

  console.log('50% off for 2 months');
  await http('POST', `/admin/customers/${s.companyId}/billing`, { token: admin, body: { action: 'require_payment' } });
  await http('POST', '/admin/billing/coupons', { token: admin, body: { code: 'HALF2', kind: 'percent', value: 50, duration: 'months', durationMonths: 2 } });
  reply = await say(owner, OWNER, 'dashboard');
  const magic = reply.match(/\/d\/([A-Za-z0-9_.-]+)/)?.[1];
  const dash = (await http('POST', '/dash/magic', { body: { token: magic } })).json?.token;
  const used = await http('POST', '/dash/billing/coupon', { token: dash, body: { code: 'half2' } });
  expect(used.json?.amount === 499 && used.json.total === 588.82 && used.json?.coupon?.code === 'HALF2', 'owner applies HALF2: ₹499 + GST = ₹588.82 / month');
  const again = await http('POST', '/dash/billing/coupon', { token: dash, body: { code: 'HALF2' } });
  expect(again.status === 400, 'the same coupon twice is refused');
  const sub2 = await http('POST', '/dash/billing/subscribe', { token: dash });
  const last = rz.calls.filter((c) => c.url === '/subscriptions').at(-1);
  expect(!!sub2.json?.payUrl && last.body.total_count === 2, 'auto-pay for 2 discounted months');
  expect(
    rz.calls.some((c) => c.url === '/plans' && c.body.item.amount === 58882),
    'a ₹588.82 Razorpay plan was made (₹499 + GST)',
  );
  const supView = await http('GET', '/dash/billing', { token: (await http('POST', '/auth/phone/login', { body: { phone: SUPERVISOR } })).json.token });
  expect(supView.status === 403, 'a supervisor cannot open billing');

  console.log('Plan price');
  expect((await http('POST', '/admin/billing/plan', { token: admin, body: { amount: 1299 } })).json?.amount === 1299, 'admin sets the price to ₹1,299');
  overview = (await http('GET', '/admin/billing', { token: admin })).json;
  expect(overview.companies[0].amount === 499, 'the company keeps its own price');
  expect(!/RAZORPAY|stub-secret|rzp_test_billingtest/.test(serverLog.replace(/billing (on|off)[^\n]*/g, '')), 'no Razorpay key in the server log');
} catch (e) {
  failures++;
  console.log('  ✘ crashed:', e?.stack ?? e);
} finally {
  server.kill();
  stub.close();
  await mongoose.connection.dropDatabase().catch(() => {});
  await mongoose.disconnect();
}
if (failures) console.log(`\n${failures} CHECK(S) FAILED\n--- server log (tail) ---\n${serverLog.slice(-3000)}`);
else console.log('\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
