// End-to-end smoke test: drives every flow through the web channel exactly like the simulator.
// Usage: API=http://localhost:3000 node apps/api/test/e2e-flows.mjs   (WARNING: resets the DB via /admin/seed)
// Admin credentials come from ADMIN_USERNAME / ADMIN_PASSWORD (env, or the repo's .env).
import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { createRequire } from 'module';

const envFile = join(dirname(fileURLToPath(import.meta.url)), '../../../.env');
const dotenv = existsSync(envFile)
  ? Object.fromEntries(
      readFileSync(envFile, 'utf8')
        .split('\n')
        .filter((l) => /^\w+=/.test(l))
        .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
    )
  : {};
const ADMIN_USER = process.env.ADMIN_USERNAME || dotenv.ADMIN_USERNAME || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASSWORD || dotenv.ADMIN_PASSWORD;

const API = (process.env.API || 'http://localhost:3000') + '/api';
const OWNER = '919999000001',
  SUNIL = '919999000002',
  VIKAS = '919999000003',
  RAKESH = '919999000004',
  GUPTA = '919999000006';
const RAJU = '919999000011',
  MOHIT = '919999000012';
const NAMES = {
  [OWNER]: 'Harshit (Owner)',
  [SUNIL]: 'Sunil (Sup)',
  [VIKAS]: 'Vikas (Sup)',
  [RAKESH]: 'Rakesh Traders',
  [GUPTA]: 'Gupta Hardware',
  [RAJU]: 'Raju (Plumber)',
  [MOHIT]: 'Mohit (Sup)',
};
let failures = 0;
const seen = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let adminToken = '';
const userTokens = new Map();
const j = async (path, init = {}, token = adminToken) => {
  const r = await fetch(API + path, { ...init, headers: { ...(init.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`);
  return r.json();
};
const json = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
async function userToken(phone) {
  if (!userTokens.has(phone)) userTokens.set(phone, (await j('/auth/phone/login', json({ phone }), '')).token);
  return userTokens.get(phone);
}
const history = (phone) => j(`/web/messages?phone=${phone}`);

async function newMessages(phone) {
  const all = await history(phone);
  const before = seen.get(phone) ?? 0;
  seen.set(phone, all.length);
  return all.slice(before);
}

async function settle() {
  // wait until no message count changes for 600ms
  let last = '';
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const counts = (await Promise.all(Object.keys(NAMES).map(history))).map((h) => h.length).join(',');
    if (counts === last) return;
    last = counts;
  }
}

function show(m) {
  const who = m.direction === 'in' ? '  ▶' : '  ◀ OCTO';
  const extra = m.payload?.buttons
    ? `  [${m.payload.buttons.map((b) => b.title).join(' | ')}]`
    : m.payload?.sections
      ? `  [${m.payload.sections.flatMap((s) => s.rows.map((r) => r.title)).join(' | ')}]`
      : '';
  const tpl = m.type === 'template' ? ` (TEMPLATE ${m.payload.name})` : '';
  const doc = m.type === 'document' ? ` 📎 ${m.payload.filename}` : '';
  console.log(`${who}${tpl}${doc}: ${(m.text ?? '').replace(/\n/g, '\n        ')}${extra}`);
}

async function flush() {
  await settle();
  for (const p of Object.keys(NAMES)) {
    const msgs = (await newMessages(p)).filter((m) => m.direction === 'out');
    if (!msgs.length) continue;
    console.log(` ── ${NAMES[p]} received:`);
    msgs.forEach(show);
  }
}

async function send(phone, { text, interactive, file, transcriptHint, group, contact, location } = {}) {
  const fd = new FormData();
  if (contact) {
    fd.set('contactName', contact.name);
    fd.set('contactPhone', contact.phone);
  }
  if (location) {
    fd.set('latitude', String(location.latitude));
    fd.set('longitude', String(location.longitude));
  }
  if (group) fd.set('groupId', group.slice(2));
  if (text) fd.set('text', text);
  if (transcriptHint) fd.set('transcriptHint', transcriptHint);
  if (interactive) {
    fd.set('interactiveId', interactive.id);
    fd.set('interactiveTitle', interactive.title);
  }
  if (file) fd.set('file', new Blob([file.buf], { type: file.type }), file.name);
  console.log(
    `\n${group ? '[group] ' : ''}${NAMES[phone] ?? phone} ▶ ${interactive ? `[tap: ${interactive.title}]` : ''}${file ? `[${file.type}] ` : ''}${contact ? `[contact card: ${contact.name} ${contact.phone}] ` : ''}${text ?? transcriptHint ?? ''}`,
  );
  const outs = async () => (await history(group ?? phone)).filter((m) => m.direction === 'out').length;
  const before = await outs();
  await j('/web/messages', { method: 'POST', body: fd }, await userToken(phone));
  // A real AI model can take several seconds: wait for the first reply (up to 45 s), then settle.
  for (let t = Date.now(); Date.now() - t < 45_000 && (await outs()) === before;) await sleep(400);
  await flush();
}

async function lastOut(phone) {
  const h = await history(phone);
  return [...h].reverse().find((m) => m.direction === 'out');
}

function expect(cond, label) {
  if (cond) console.log(`   ✔ ${label}`);
  else {
    failures++;
    console.log(`   ✘ FAIL: ${label}`);
  }
}

async function png(label, seed) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#${seed}"/><text x="20" y="100" font-size="22">${label}</text><circle cx="${(parseInt(seed, 16) % 280) + 20}" cy="150" r="30" fill="#222"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function dashboard(companyId) {
  return j(`/admin/dashboard?companyId=${companyId}`);
}

(async () => {
  console.log('Auth checks…');
  expect((await fetch(`${API}/admin/info`)).status === 401, 'admin API rejects anonymous');
  expect((await fetch(`${API}/auth/admin/login`, json({ username: ADMIN_USER, password: 'wrong' }))).status === 401, 'wrong admin password rejected');
  adminToken = (await j('/auth/admin/login', json({ username: ADMIN_USER, password: ADMIN_PASS }), '')).token;
  expect(!!adminToken, 'admin login works');
  const sunilTok = await userToken(SUNIL);
  expect((await fetch(`${API}/admin/info`, { headers: { authorization: `Bearer ${sunilTok}` } })).status === 401, 'user token cannot use admin API');

  console.log('Seeding demo company…');
  const { companyId } = await j('/admin/seed', { method: 'POST' });
  for (const p of Object.keys(NAMES)) seen.set(p, 0);

  console.log('\n═══ FLOW A: imprest + expenses ═══');
  await send(OWNER, { text: 'Sunil ko 20000 diye Jhatikara ke liye' });
  expect((await lastOut(OWNER)).text.includes('Imprest credited'), 'owner sees imprest confirmation');
  expect((await lastOut(SUNIL))?.text?.includes('20,000'), 'Sunil notified of imprest');

  await send(SUNIL, { text: 'Aaj 5 beldar aaye 3000 rupaye, aur 800 ka JCB diesel laga' });
  let r = await lastOut(SUNIL);
  expect(r.text.includes('3,800') && r.text.includes('16,200'), 'expense 3800 saved, balance 16,200');

  await send(SUNIL, { text: '3000 nahi 3500 tha' });
  expect((await lastOut(SUNIL)).text.includes('15,700'), 'correction → balance 15,700');

  await send(SUNIL, { text: 'undo' });
  expect((await lastOut(SUNIL)).text.includes('20,000'), 'undo → balance back to 20,000');

  await send(SUNIL, {
    transcriptHint: 'Aaj 5 beldar aaye 3000 rupaye aur 800 ka JCB diesel laga',
    file: { buf: Buffer.from('RIFF....WAVEfmt '), type: 'audio/wav', name: 'voice.wav' },
  });
  expect((await lastOut(SUNIL)).text.includes('16,200'), 'voice note (browser transcript) saved');

  console.log('\n── Multi-site supervisor without active site ──');
  await send(VIKAS, { text: '300 ka chai nashta' });
  r = await lastOut(VIKAS);
  expect(r.type === 'buttons' && r.payload.buttons.length === 2, 'asked which site');
  await send(VIKAS, { interactive: r.payload.buttons.find((b) => b.title === 'Sector 57') });
  expect((await lastOut(VIKAS)).text.includes('Sector 57'), 'saved to Sector 57 after pick');
  await send(VIKAS, { text: '1200 ka tempo bhada' });
  r = await lastOut(VIKAS);
  expect(
    r.payload?.buttons?.some((b) => b.title === 'Switch Site'),
    'defaulted to active site with Switch Site button',
  );
  await send(VIKAS, { interactive: r.payload.buttons.find((b) => b.title === 'Switch Site') });
  r = await lastOut(VIKAS);
  await send(VIKAS, { interactive: r.payload.buttons.find((b) => b.title === 'Jhatikara') });
  expect((await lastOut(VIKAS)).text.includes('Jhatikara par shift'), 'entry moved to Jhatikara');

  console.log('\n── Blurry parchi (photo without caption, heuristic engine) ──');
  await send(SUNIL, { file: { buf: await png('parchi', 'f5deb3'), type: 'image/png', name: 'parchi.png' }, text: 'parchi' });
  expect(/Parchi blur|padh nahi sakte/.test((await lastOut(SUNIL)).text), 'asked for total when parchi unreadable');
  await send(SUNIL, { text: '450 ka cement bori 1' });
  expect((await lastOut(SUNIL)).text.includes('450'), 'clarified amount saved with photo');

  console.log('\n═══ FLOW A.3: UPI screenshots ═══');
  const upiImg = await png('GPay 4500', 'c7f0d8');
  await send(OWNER, { file: { buf: upiImg, type: 'image/png', name: 'gpay.png' }, text: 'GPay paid to Ramesh Kumar ramesh.k@okaxis Rs 4500 UTR 434112345678' });
  expect((await lastOut(OWNER)).text.includes('Naya payee'), 'unknown payee parked as PENDING_TAG');
  await send(SUNIL, {
    file: { buf: upiImg, type: 'image/png', name: 'gpay-fwd.png' },
    text: 'GPay paid to Ramesh Kumar ramesh.k@okaxis Rs 4500 UTR 434112345678',
  });
  expect((await lastOut(SUNIL)).text.includes('pehle hi record'), 'duplicate UTR rejected');
  expect(
    (await history(OWNER)).some((m) => m.text?.includes('Same UTR dobara')),
    'owner privately alerted of duplicate UTR',
  );

  console.log('\n── 7 PM unknown-payee prompt (owner window open) ──');
  await j('/admin/run/pending-upi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  await flush();
  r = await lastOut(OWNER);
  expect(r.type === 'list', 'owner got the 4-option list');
  await send(OWNER, { interactive: r.payload.sections[0].rows[0] }); // Material
  r = await lastOut(OWNER);
  await send(OWNER, { interactive: r.payload.buttons.find((b) => b.title === 'Jhatikara') });
  expect((await lastOut(OWNER)).text.includes('kya naam'), 'asked for payee label');
  await send(OWNER, { text: 'Sariya Dealer' });
  await send(OWNER, { text: 'UPI paid to Ramesh Kumar ramesh.k@okaxis Rs 2000 UTR 434199999999' });
  expect((await lastOut(OWNER)).text.includes('Auto-tagged'), 'repeat payee auto-tagged');

  console.log('\n═══ FLOW B: material + dealer verification ═══');
  await j(`/admin/expire-window/${RAKESH}`, { method: 'POST' });
  await send(SUNIL, {
    file: { buf: await png('challan 200 bags', 'dde7f7'), type: 'image/png', name: 'challan.png' },
    text: '200 bags UltraTech cement aaya Rakesh Traders se',
  });
  r = await lastOut(RAKESH);
  expect(r?.type === 'template' && r.payload.buttons.length === 2, 'dealer got template with Confirm/Dispute (window closed)');
  await send(RAKESH, { interactive: r.payload.buttons[0] });
  expect((await lastOut(SUNIL)).text.includes('VERIFIED'), 'supervisor told VERIFIED');

  await send(SUNIL, { text: '50 bori ACC cement aaya Gupta Hardware se' });
  expect((await lastOut(SUNIL)).text.includes('WhatsApp number'), 'asked for unknown dealer number');
  await send(SUNIL, { text: '9999000006' });
  r = await lastOut(GUPTA);
  expect(!!r, 'new dealer pinged');
  await send(GUPTA, { interactive: r.payload.buttons[1] });
  await send(GUPTA, { text: 'sirf 45 bori aaye, 5 kam' });
  expect(
    (await history(OWNER)).some((m) => m.text?.includes('sirf 45 bori')),
    'owner got dispute note',
  );

  console.log('\n═══ FLOW C: 6 PM progress ═══');
  await j('/admin/run/progress-prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  await flush();
  await send(SUNIL, { text: 'Boundary wall plaster 400 sqft complete, total 8 mistri 12 beldar' });
  expect((await lastOut(SUNIL)).text.includes('8 mistri'), 'progress saved with labour');
  await send(SUNIL, { file: { buf: await png('site 1', 'aaaaaa'), type: 'image/png', name: 's1.png' } });
  await send(SUNIL, { file: { buf: await png('site 2', '999999'), type: 'image/png', name: 's2.png' } });
  expect((await lastOut(SUNIL)).text.includes('Photo 2'), 'two site photos attached');

  console.log('\n═══ FLOW E: site group + "how much paid to X" ═══');
  const chats = await j('/web/chats', {}, await userToken(SUNIL));
  const jhId = chats.sites.find((x) => x.name === 'Jhatikara').id;
  const g = await j('/web/groups', json({ name: 'Jhatikara Team', siteId: jhId, members: ['9999000001', '9999000003'] }), await userToken(SUNIL));
  const GK = g.key;
  NAMES[GK] = 'Jhatikara Team (group)';
  seen.set(GK, 0);
  await flush();
  expect(
    (await history(GK)).some((m) => m.text?.includes('@octo')),
    'group created with OCTO intro',
  );
  expect(
    (await j('/web/chats', {}, await userToken(OWNER))).chats.some((c) => c.key === GK),
    'owner sees the group in chat list',
  );
  expect(
    (await fetch(`${API}/web/messages?conv=${GK}`, { headers: { authorization: `Bearer ${await userToken(RAKESH)}` } })).status === 403,
    'non-member cannot read group',
  );
  const fdX = new FormData();
  fdX.set('text', 'hi');
  fdX.set('groupId', GK.slice(2));
  expect(
    (await fetch(`${API}/web/messages`, { method: 'POST', body: fdX, headers: { authorization: `Bearer ${await userToken(RAKESH)}` } })).status === 403,
    'non-member cannot post to group',
  );

  await send(SUNIL, { group: GK, text: 'Ramu ko 2000 diye hafta' });
  r = await lastOut(GK);
  expect(r.text.includes('Saved') && r.text.includes('Jhatikara'), 'entry in group recorded to group site');
  expect(!r.text.includes('Site Cash'), 'wallet balance not shown in group');
  let before = (await history(GK)).length;
  await send(OWNER, { group: GK, text: 'Kal subah 8 baje slab casting hai, sab time pe aana' });
  await send(VIKAS, { group: GK, text: 'kal 100 log aayenge' });
  expect(
    (await history(GK)).slice(before).every((m) => m.direction === 'in'),
    'OCTO stays quiet on group chatter',
  );
  await send(OWNER, { group: GK, text: '@octo ab tk ramu ko kitne bhej diye?' });
  r = await lastOut(GK);
  expect(r.text.includes('Ramu') && r.text.includes('2,000'), 'group @octo payee total = 2000');
  await send(OWNER, { group: GK, text: '@octo balance' });
  expect((await lastOut(GK)).text.includes('personal chat'), 'balance in group redirected to private chat');
  expect((await lastOut(OWNER)).text.includes('Engineers ke paas'), 'owner got balance privately');
  await send(OWNER, { text: 'ab tak Ramu ko kitna diya' });
  expect((await lastOut(OWNER)).text.includes('2,000'), '1:1 payee total works');
  await send(OWNER, { text: 'is mahine Rakesh Traders ko kitna diya' });
  expect((await lastOut(OWNER)).text.includes('Rakesh'), 'payee total for a dealer answers');
  await send(OWNER, { text: 'Shyam ko 1500 bhej diye Jhatikara' });
  r = await lastOut(OWNER);
  expect(r.text.includes('Saved') && r.text.includes('1,500'), 'money "sent" to a non-engineer is saved as an expense');
  await send(OWNER, { text: 'kis kis ko kitna diya aur kab diya' });
  r = await lastOut(OWNER);
  expect(
    r.text.includes('Kisko kitna diya') && r.text.includes('Ramu') && r.text.includes('Shyam') && r.text.includes('Sunil'),
    'everyone breakdown lists each payee',
  );
  await send(OWNER, { text: 'Raj 9876501234' });
  r = await lastOut(OWNER);
  expect(
    r.type === 'buttons' &&
      r.text.includes('kaun hain') &&
      r.payload.buttons.map((b) => b.title).join('|') === '👷 Supervisor|🔧 Trade/Subcon|🚚 Material Dealer',
    'bare name + number asks Supervisor / Trade / Dealer',
  );
  // A model that misreads it (no question) would crash the run here; the FAIL above already says so.
  const dealerBtn = r.payload?.buttons?.find((b) => b.title.includes('Dealer'));
  if (dealerBtn) {
    await send(OWNER, { interactive: dealerBtn });
    expect((await lastOut(OWNER)).text.includes('Dealer Raj'), 'tapping Dealer adds Raj as a dealer');
  } else await send(OWNER, { text: 'add dealer Raj 9876501234' });
  await send(OWNER, { text: 'add dealer Mohan Traders 9876501235' });
  expect((await lastOut(OWNER)).text.includes('Dealer Mohan Traders'), '"add dealer …" still adds directly');
  await send(OWNER, { text: 'rakesh se ab tak kitna maal liya?' });
  r = await lastOut(OWNER);
  expect(r.text.includes('Rakesh Traders') && r.text.includes('Cement') && r.text.includes('200'), 'material total for a dealer');
  await send(OWNER, { text: '2 trolley ret aa gayi Jhatikara' });
  expect((await lastOut(OWNER)).text.includes('Dealer ka naam'), 'material without dealer asks for the dealer');
  await send(OWNER, { text: 'gupta se kitna maal aaya?' });
  r = await lastOut(OWNER);
  expect(
    r.text.includes('📦') && r.text.includes('Gupta') && !r.text.includes('confirm ke liye bheja'),
    'a question while OCTO waits for a dealer name is answered, not taken as the name',
  );
  await send(OWNER, { text: 'Bajrang Ret contact number 9876501237' });
  r = await lastOut(OWNER);
  expect(r.text.includes('2 trolley Ret → *Bajrang Ret*') && r.text.includes('confirm ke liye bheja'), 'dealer name + number attaches the waiting delivery');
  await send(OWNER, { text: 'report btao kisko kitna de diye' });
  expect((await lastOut(OWNER)).text.includes('Kisko kitna diya'), '"report … kisko kitna" is the payee breakdown, not the summary');

  console.log('\n═══ FLOW D: report ═══');
  await send(OWNER, { text: 'hisaab' });
  r = await lastOut(OWNER);
  expect(r.type === 'document' && r.payload.filename.endsWith('.pdf'), 'owner got PDF');
  const pdf = await fetch(`${API}/media/${r.payload.mediaId}?token=${await userToken(OWNER)}`);
  expect(pdf.ok && pdf.headers.get('content-type') === 'application/pdf', 'owner can download own PDF');
  expect((await fetch(`${API}/media/${r.payload.mediaId}?token=${await userToken(SUNIL)}`)).status === 404, "supervisor cannot fetch owner's PDF");
  // [📤 Share PDF] → name + number → that person gets their own link; opens are counted.
  const shareBtn = [...(await history(OWNER))]
    .reverse()
    .flatMap((m) => m.payload?.buttons ?? [])
    .find((b) => b.id?.startsWith('share_pdf:'));
  expect(!!shareBtn, 'the summary has a Share PDF button');
  await send(OWNER, { interactive: shareBtn });
  expect(/kisko bhejna hai|Who should get/.test((await lastOut(OWNER)).text), 'Share PDF asks for a name and number');
  await send(OWNER, { text: '98100 33333' });
  expect(/Naam aur 10 digit|Type both a name/.test((await lastOut(OWNER)).text), 'a number with no name is asked again');
  await send(OWNER, { text: 'Gupta CA 98100 33333' });
  expect(/bhej diya|Sent to/.test((await lastOut(OWNER)).text), 'owner is told it was sent');
  const toCa = (await history('919810033333')).map((m) => m.text ?? '').join(' ');
  const shareTok = toCa.match(/\/api\/s\/([A-Za-z0-9_-]+)/)?.[1];
  expect(!!shareTok, 'Gupta CA got their own link on WhatsApp');
  const sharedPdf = await fetch(`${API}/s/${shareTok}`, { headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile' } });
  expect(sharedPdf.ok && sharedPdf.headers.get('content-type') === 'application/pdf', 'the link opens the summary PDF');
  const sunilView = await j(`/web/messages?phone=${OWNER}`, {}, await userToken(SUNIL));
  expect(
    sunilView.every((m) => m.phone === SUNIL),
    'user history is scoped to own phone (phone param ignored)',
  );
  await j(`/admin/expire-window/${OWNER}`, { method: 'POST' });
  await j('/admin/run/daily-summary', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  await flush();
  expect((await lastOut(OWNER)).type === 'template', '7 PM summary uses template when window closed');

  const d = await dashboard(companyId);
  const jh = d.summary.sites.find((s) => s.name === 'Jhatikara');
  console.log('\nJhatikara summary:', JSON.stringify({ cash: jh.cash, upi: jh.upi, wallets: jh.wallets, mats: d.summary.materialCounts }));
  expect(jh.upi === 6500, 'Jhatikara UPI spend = 4500 + 2000');
  expect(d.summary.materialCounts.VERIFIED === 1 && d.summary.materialCounts.DISPUTED === 1, 'material: 1 verified, 1 disputed');

  await phaseA();
  await phaseB();
  await phaseC();
  await website();
  await platform();
  await tapJourneys();
  await stockRegister();

  console.log(failures ? `\n${failures} FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

/* ═══════════════ Phase A: contact cards, trades, fraud shield, site questions ═══════════════ */
async function phaseA() {
  console.log('\n═══ FLOW 1: contact card → 1-tap role ═══');
  await send(OWNER, { contact: { name: 'Raju Plumber', phone: '9999000011' } });
  let r = await lastOut(OWNER);
  expect(
    r.type === 'buttons' && r.payload.buttons.length === 3 && r.text.includes('Raju Plumber'),
    'contact card → [Supervisor] [Trade/Subcon] [Material Dealer]',
  );
  await send(OWNER, { interactive: r.payload.buttons.find((b) => b.title.includes('Trade')) });
  r = await lastOut(OWNER);
  expect(r.type === 'list' && r.payload.sections[0].rows.some((x) => x.title === 'Plumber'), 'Trade → trade type list');
  await send(OWNER, { interactive: r.payload.sections[0].rows.find((x) => x.title === 'Plumber') });
  r = await lastOut(OWNER);
  expect(
    r.type === 'buttons' && r.payload.buttons.some((b) => b.title === 'Jhatikara') && r.payload.buttons.some((b) => b.title === 'Sab sites'),
    'asks which site',
  );
  await send(OWNER, { interactive: r.payload.buttons.find((b) => b.title === 'Jhatikara') });
  expect((await lastOut(OWNER)).text.includes('Raju Plumber (Plumber) add ho gaye → Jhatikara'), 'trade added to Jhatikara');
  expect((await lastOut(RAJU))?.text?.includes('Plumber ke roop mein'), 'trade got the welcome note');
  await send(RAJU, { text: 'hi' });
  expect((await lastOut(RAJU)).text.includes('Raju Plumber'), 'trade is recognised in their own chat');

  await send(OWNER, { contact: { name: 'Mohit', phone: '9999000012' } });
  r = await lastOut(OWNER);
  await send(OWNER, { interactive: r.payload.buttons.find((b) => b.title.includes('Supervisor')) });
  r = await lastOut(OWNER);
  await send(OWNER, { interactive: r.payload.buttons.find((b) => b.title === 'Sab sites') });
  expect(/Mohit .*add ho gaye → Jhatikara, Sector 57/.test((await lastOut(OWNER)).text), 'supervisor added to all sites');
  expect((await lastOut(MOHIT))?.text?.includes('Namaste Mohit'), 'supervisor got the welcome note');

  console.log('\n═══ FLOW 8: fraud shield buttons ═══');
  const bill = await png('Cement 2 bori 900', 'ffe4b5');
  await send(SUNIL, { file: { buf: bill, type: 'image/png', name: 'bill1.png' }, text: 'Cement 2 bori 900' });
  expect((await lastOut(SUNIL)).text.includes('900'), 'first parchi saved');
  await send(SUNIL, { file: { buf: bill, type: 'image/png', name: 'bill2.png' }, text: 'Cement 2 bori 900' });
  // 2 Jan: one diesel bill sent 6 times in a minute was saved 6 times. Now the same total minutes later asks first.
  r = await lastOut(SUNIL);
  expect(r.text.includes('naya') && r.payload.buttons.some((b) => b.id.startsWith('repeat_exp:add')), 'the same bill again minutes later asks before saving');
  await send(SUNIL, { file: { buf: bill, type: 'image/png', name: 'bill3.png' }, text: 'Cement 2 bori 900' });
  expect((await lastOut(SUNIL)).text.includes('dobara save nahi kiya'), 'a third copy gets one line, not a second question');
  await send(SUNIL, { interactive: r.payload.buttons.find((b) => b.id.startsWith('repeat_exp:add')) });
  r = await lastOut(OWNER);
  expect(
    r.text.includes('Duplicate parchi') && r.payload.buttons.some((b) => b.title.includes('View Both')),
    'owner alert has [View Both Photos] [Approve Anyway] [Entry Hatao]',
  );
  const alertMsg = r;
  await send(OWNER, { interactive: alertMsg.payload.buttons.find((b) => b.title.includes('View Both')) });
  const imgs = (await history(OWNER)).filter((m) => m.type === 'image').slice(-2);
  expect(imgs.length === 2 && imgs[0].text.includes('Pehle') && imgs[1].text.includes('Abhi'), 'both photos sent side by side');
  await send(OWNER, { interactive: alertMsg.payload.buttons.find((b) => b.title.includes('Hatao')) });
  expect((await lastOut(OWNER)).text.includes('Entry hata di'), 'Entry Hatao reverses the duplicate');

  console.log('\n═══ FLOW 6: site-scoped Hinglish questions ═══');
  await send(OWNER, { text: 'Jhatikara mein ab tak cement kitna laga?' });
  r = await lastOut(OWNER);
  expect(r.text.includes('Jhatikara') && r.text.includes('Cement') && r.text.includes('200'), 'cement used at one site');
  await send(OWNER, { text: 'Sunil ke paas kitna cash bacha hai aur aaj total kharcha?' });
  r = await lastOut(OWNER);
  expect(r.text.includes('*Sunil*') && r.text.includes('Aaj total kharcha'), 'engineer cash in hand + today total');
  await send(OWNER, { text: 'Sector 57 mein kis kis ko kitna diya' });
  r = await lastOut(OWNER);
  expect(r.text.includes('Sector 57') && !r.text.includes('Ramu'), 'payee breakdown scoped to one site');
}

/* ═══════════════ Phase B: dealer khata, haazri + hafta, indent ═══════════════ */
async function phaseB() {
  console.log('\n═══ FLOW 11: dealer khata ═══');
  await send(OWNER, { text: 'Rakesh Traders bill 76000' });
  expect((await lastOut(OWNER)).text.includes('Rs. 76,000 likh diya'), 'bill value set on the verified challan');
  await send(OWNER, { text: 'Rakesh Traders ko 40000 diye Jhatikara' });
  expect((await lastOut(OWNER)).text.includes('40,000'), 'payment to dealer saved');
  await send(OWNER, { text: 'Rakesh Traders hisaab' });
  let r = await lastOut(OWNER);
  expect(
    r.text.includes('khata') && r.text.includes('Balance Due: Rs. 36,000') && r.payload.buttons?.some((b) => b.id.startsWith('khata_link:')),
    'khata: bill − paid = balance due, with share button',
  );
  await send(OWNER, { interactive: r.payload.buttons.find((b) => b.id.startsWith('khata_link:')) });
  r = await lastOut(OWNER);
  const token = r.text.match(/\/k\/([A-Za-z0-9_.-]+)/)?.[1];
  expect(!!token, 'share link generated');
  const page = await fetch(`${API}/public/khata/${token}`);
  const pj = page.ok ? await page.json() : null;
  expect(pj?.due === 36000 && pj.rows.length === 2, 'public khata page shows the statement without login');
  expect((await fetch(`${API}/public/khata/${token}x`)).status === 404, 'tampered khata link rejected');
  await send(RAKESH, { text: 'hisaab' });
  expect((await lastOut(RAKESH)).text.includes('Balance Due: Rs. 36,000'), 'dealer sees own khata by typing "hisaab"');

  console.log('\n═══ FLOW 10: haazri + hafta ═══');
  await send(SUNIL, { text: 'Raju mistri 900 roz' });
  expect((await lastOut(SUNIL)).text.includes('Raju (Mistri) · Rs. 900/din'), 'worker with daily rate added');
  await send(SUNIL, { text: 'Shyam beldar 600 roz' });
  await j('/admin/run/haazri-prompt', json({}));
  await flush();
  r = await lastOut(SUNIL);
  expect(r.text.includes('haazri') && r.payload.buttons?.[0]?.title === 'Photo bhejta hoon', '9 AM haazri prompt');
  await send(SUNIL, { file: { buf: await png('labour group', '99ccff'), type: 'image/png', name: 'haazri.png' } });
  r = await lastOut(SUNIL);
  // The test photo has no people in it: the model either asks who came or already names the
  // site's workers. Both are fine; the tap is checked only when it asks.
  const asksWho = !!r.payload.buttons?.[0]?.title?.startsWith('Sab aaye');
  expect(r.text.includes('Haazri') && (asksWho || r.text.includes('Present: Raju')), 'labour photo → haazri (asks who came, or lists them)');
  if (asksWho) {
    await send(SUNIL, { interactive: r.payload.buttons[0] });
    expect((await lastOut(SUNIL)).text.includes('Present: Raju, Shyam'), '"Sab aaye" marks the site workers present');
  }
  await send(SUNIL, { location: { latitude: 28.5, longitude: 77.0 } });
  expect((await lastOut(SUNIL)).text.includes('location save'), 'live location attached to haazri');
  await send(SUNIL, { text: 'Raju ko 500 kharchi diye' });
  await send(OWNER, { text: 'Raju mistri hafta' });
  r = await lastOut(OWNER);
  expect(r.text.includes('1 din × Rs. 900') && r.text.includes('−Rs. 500') && r.text.includes('Net Payable: Rs. 400'), 'hafta = days × rate − kharchi');
  await send(OWNER, { interactive: r.payload.buttons[0] });
  expect((await lastOut(OWNER)).text.includes('hafta Rs. 400 diya'), 'hafta paid and booked');
  await send(OWNER, { text: 'Raju mistri hafta' });
  expect((await lastOut(OWNER)).text.includes('Net Payable: Rs. 0'), 'paid hafta is not owed again');

  console.log('\n═══ FLOW 10b: weekly hafta sheet ═══');
  await send(SUNIL, { text: 'Mohan beldar 700 roz' });
  await send(SUNIL, { text: 'haazri: Mohan' });
  await j('/admin/run/wage-sheet', json({}));
  await flush();
  r = await lastOut(OWNER);
  expect(
    r.text.startsWith('👷 *Hafta sheet* · Jhatikara') && r.payload?.buttons?.map((b) => b.title).join('|') === '✅ Approve|💸 Maine de diya',
    'pay-day job sends the owner the sheet with Approve / Paid',
  );
  await send(SUNIL, { text: 'hafta sheet' });
  r = await lastOut(SUNIL);
  expect(
    r.text.includes('Raju (Mistri): 1 din × Rs. 900 = Rs. 900 − advance Rs. 500 − pehle diya Rs. 400 = kuch baaki nahi'),
    'sheet: Raju already settled one by one',
  );
  expect(
    r.text.includes('Shyam (Beldar): 1 din × Rs. 600 = Rs. 600 − advance Rs. 1,500 = Rs. 900 advance agle hafte katega'),
    'sheet: an advance bigger than the wages carries to next week',
  );
  expect(
    r.text.includes('Mohan (Beldar): 1 din × Rs. 700 = Rs. 700 = *Rs. 700*') && r.text.includes('*Kul dena: Rs. 700* (1 worker)'),
    'sheet: Mohan owed Rs. 700, total',
  );
  const wid = r.payload?.buttons?.[0]?.id ?? '';
  expect(wid.startsWith('wage_ask:'), 'supervisor can send it to the owner for approval');
  await send(SUNIL, { interactive: { id: wid.replace('wage_ask', 'wage_pay'), title: '💸 Sab ko diye' } });
  expect((await lastOut(SUNIL)).text.includes('Pehle Malik hafta approve karein'), 'supervisor cannot pay before approval');
  await send(SUNIL, { interactive: r.payload.buttons[0] });
  expect((await lastOut(SUNIL)).text.includes('Malik ko approve ke liye bhej diya'), 'sent for approval');
  r = await lastOut(OWNER);
  expect(r.text.includes('Hafta sheet') && r.payload?.buttons?.[0]?.id === wid.replace('wage_ask', 'wage_ok'), 'owner receives it with Approve');
  await send(OWNER, { interactive: r.payload.buttons[0] });
  expect(
    (await lastOut(OWNER)).text.includes('ka hafta approve: Rs. 700') && (await lastOut(OWNER)).text.includes('Sunil'),
    'owner approves; told who will pay',
  );
  r = await lastOut(SUNIL);
  expect(
    r.text.includes('✅ Malik ne approve kiya') && r.payload?.buttons?.[0]?.title === '💸 Sab ko diye',
    'supervisor gets the approved sheet with one pay button',
  );
  await send(SUNIL, { interactive: r.payload.buttons[0] });
  r = await lastOut(SUNIL);
  expect(
    r.text.includes('hafta Rs. 700 aapke site cash se diya') &&
      r.text.includes('Mohan Rs. 700') &&
      !r.text.includes('Shyam') &&
      r.payload?.buttons?.[0]?.title === 'Undo',
    'supervisor pays everyone in one tap, from site cash, with Undo',
  );
  expect((await lastOut(OWNER)).text.includes('Sunil') && (await lastOut(OWNER)).text.includes('💸 Paid'), 'owner told it was paid');
  await send(SUNIL, { interactive: { id: wid.replace('wage_ask', 'wage_pay'), title: '💸 Sab ko diye' } });
  expect((await lastOut(SUNIL)).text.includes('pehle hi de diya'), 'a second tap does not pay twice');
  await send(OWNER, { text: 'Mohan beldar hafta' });
  expect((await lastOut(OWNER)).text.includes('Net Payable: Rs. 0'), "the worker's own hafta shows it paid");
  await send(SUNIL, { text: 'undo' });
  await send(SUNIL, { text: 'hafta sheet' });
  r = await lastOut(SUNIL);
  expect(
    r.text.includes('✅ Malik ne approve kiya') && r.payload?.buttons?.[0]?.title === '💸 Sab ko diye',
    'undo puts the sheet back to approved, payable again',
  );

  console.log('\n═══ FLOW 12: material indent ═══');
  await send(SUNIL, { text: '50 bori cement chahiye Rakesh Traders se' });
  expect((await lastOut(SUNIL)).text.includes('Indent #1'), 'supervisor indent logged');
  r = await lastOut(OWNER);
  expect(
    r.text.includes('Indent #1') && r.payload.buttons.map((b) => b.title).join('|') === '✅ Approve & Send|✏️ Edit Qty|⏸️ Hold',
    'owner gets [Approve & Send] [Edit Qty] [Hold]',
  );
  await send(OWNER, { interactive: r.payload.buttons[1] });
  await send(OWNER, { text: '40' });
  r = await lastOut(OWNER);
  expect(r.text.includes('40 bori Cement'), 'quantity edited');
  await send(OWNER, { interactive: r.payload.buttons[0] });
  expect((await lastOut(RAKESH)).text.includes('Order') && (await lastOut(RAKESH)).text.includes('40 bori Cement'), 'order sent to the dealer');
  expect((await lastOut(SUNIL)).text.includes('approve ho gaya'), 'supervisor told the indent is approved');
  await send(SUNIL, { text: '40 bori cement aaya Rakesh Traders se' });
  expect(
    (await history(SUNIL)).some((m) => m.text?.includes('Indent #1 ka maal')),
    'delivery linked to the indent',
  );
  await send(SUNIL, { text: '3 trolley ret bhejo' });
  r = await lastOut(OWNER);
  await send(OWNER, { interactive: r.payload.buttons.find((b) => b.title.includes('Hold')) });
  expect((await lastOut(SUNIL)).text.includes('hold par'), 'held indent tells the supervisor');
}

/* ═══════════════ Phase C: trades, transfers, rentals, RA bill, dashboard ═══════════════ */
async function phaseC() {
  console.log('\n═══ FLOW 13: trade subcontractor ═══');
  await send(RAJU, { file: { buf: await png('bathroom done', 'c0ffee'), type: 'image/png', name: 'bath.png' }, text: '2nd floor bathroom fitting complete' });
  expect((await lastOut(RAJU)).text.includes('Kaam ki update mili'), 'trade work update received');
  let r = await lastOut(SUNIL);
  expect(r.payload?.buttons?.[0]?.title === '✅ Verified on Site' && r.text.includes('Raju Plumber'), 'site supervisor asked [Verified on Site]');
  await send(SUNIL, { interactive: r.payload.buttons[0] });
  expect((await lastOut(RAJU)).text.includes('verify kar diya'), 'trade told work is verified');
  await send(OWNER, { text: 'Raju Plumber ko 5000 advance diye Jhatikara' });
  expect((await lastOut(OWNER)).text.includes('5,000'), 'advance to trade saved');
  await send(RAJU, { text: '40000 payment chahiye bathroom fitting ka' });
  expect((await lastOut(RAJU)).text.includes('payment request mili'), 'payout request received');
  r = await lastOut(SUNIL);
  await send(SUNIL, { interactive: r.payload.buttons[0] });
  r = await lastOut(OWNER);
  expect(r.text.includes('Advance pehle diya: −Rs. 5,000') && r.text.includes('Net Payable: Rs. 35,000'), 'owner sees request minus advance');
  await send(OWNER, { interactive: r.payload.buttons[0] });
  expect((await lastOut(RAJU)).text.includes('Rs. 35,000'), 'trade told payment approved');
  await send(RAJU, { text: 'mera hisaab' });
  expect((await lastOut(RAJU)).text.includes('Mili: Rs. 35,000'), 'trade statement');
  await send(OWNER, { text: 'Raju mistri hafta' });
  expect((await lastOut(OWNER)).text.includes('Net Payable: Rs. 0'), "trade's advance is not the mistri's kharchi");

  console.log('\n═══ FLOW 14: inter-site transfer + rentals ═══');
  await send(SUNIL, { text: '40 bori cement Jhatikara se Sector 57 bheja' });
  expect((await lastOut(SUNIL)).text.includes('Jhatikara → Sector 57'), 'transfer logged');
  r = await lastOut(VIKAS);
  expect(r.payload?.buttons?.[0]?.title === '✅ Received', 'receiving supervisor gets [Received]');
  await send(VIKAS, { interactive: r.payload.buttons[0] });
  expect((await lastOut(SUNIL)).text.includes('Received'), 'sender told it was received');
  await send(OWNER, { text: 'Jhatikara mein ab tak cement kitna laga?' });
  expect((await lastOut(OWNER)).text.includes('Bheja 40 bori Cement'), 'site material answer shows the transfer');
  await send(SUNIL, { text: '120 shuttering plate kiraye pe aayi 5 rupaye roz Sharma Shuttering se' });
  expect((await lastOut(SUNIL)).text.includes('Rs. 600/din'), 'rent clock started at 120 × Rs 5');
  await j('/admin/run/rental-nudge', json({}));
  await flush();
  r = await lastOut(OWNER);
  expect(r.text.includes('120 Shuttering Plate = 1 days, Rs. 600 accrued'), 'weekly rental nudge to owner');
  const ops = createRequire(import.meta.url)('../dist/flows/site-ops.flow.js');
  const start = new Date(Date.now() - 24 * 86400000 + 60000);
  expect(ops.rentAccrued({ startedAt: start, returnedAt: null, qty: 120, ratePerDay: 5 }) === 14400, '120 plates × 24 days × Rs 5 = Rs 14,400');
  await send(OWNER, { interactive: r.payload.buttons[0] });
  expect((await lastOut(OWNER)).text.includes('Rs. 600') && (await lastOut(OWNER)).text.includes('Return'), 'rental returned with total rent');

  console.log('\n═══ Regression: a question while OCTO waits for a dealer name (9 Dec chat) ═══');
  await send(SUNIL, { text: '4 ton sariya leke aaya' });
  expect((await lastOut(SUNIL)).text.includes('Dealer ka naam'), 'delivery without dealer asks for the name');
  await send(SUNIL, { text: 'rakesh se ab kitna maal le chuke?' });
  r = await lastOut(SUNIL);
  expect(
    r.text.includes('📦') && r.text.includes('Rakesh') && !r.text.includes('confirm ke liye'),
    'question is answered with the material total, not taken as the dealer name',
  );
  await send(SUNIL, { text: 'rakesh se ab tk kitna saman le chuke?' });
  r = await lastOut(SUNIL);
  expect(!/payment nahi mila/.test(r.text) && r.text.includes('Rakesh'), 'saman question is not a payment question');
  await send(SUNIL, { text: 'skip' });

  console.log('\n═══ FLOW 9: client RA bill ═══');
  await send(OWNER, { text: 'Jhatikara client bill bana de' });
  r = await lastOut(OWNER);
  expect(r.type === 'document' && r.payload.filename.startsWith('RA-1_Jhatikara') && r.text.includes('RA Bill #1'), 'RA bill PDF sent');
  const pdf = await fetch(`${API}/media/${r.payload.mediaId}?token=${await userToken(OWNER)}`);
  const pdfBuf = Buffer.from(await pdf.arrayBuffer());
  expect(pdf.ok && pdfBuf.subarray(0, 4).toString() === '%PDF' && pdfBuf.length > 3000, 'RA bill is a real PDF');
  const firstClaim = Number(r.text.match(/Is baar: \*Rs\. ([\d,]+)\*/)?.[1].replace(/,/g, ''));
  await send(OWNER, { text: 'Jhatikara client bill 250000' });
  r = await lastOut(OWNER);
  expect(
    r.text.includes('RA Bill #2') && r.text.includes(`Pichhla claim: Rs. ${firstClaim.toLocaleString('en-IN')}`) && r.text.includes('Is baar: *Rs. 2,50,000*'),
    'second RA bill: previous vs current claim',
  );

  console.log('\n═══ FLOW 7: web dashboard ═══');
  await send(OWNER, { text: 'dashboard' });
  r = await lastOut(OWNER);
  const magic = r.text.match(/\/d\/([A-Za-z0-9_.-]+)/)?.[1];
  expect(!!magic && r.text.includes('15 minute'), 'magic link sent on WhatsApp');
  const sess = await j('/dash/magic', json({ token: magic }), '');
  expect(sess.role === 'OWNER' && !!sess.token, 'magic link logs the owner in');
  const sum = await j('/dash/summary', {}, sess.token);
  expect(
    sum.sites.length === 2 && sum.categories.length > 0 && sum.dealers.some((x) => x.name === 'Rakesh Traders'),
    'owner: spend by site, categories, dealer balances',
  );
  expect(
    sum.gallery.length > 0 &&
      (await fetch(`${API}/media/${sum.gallery.find((g) => g.kind === 'Bill')?.mediaId ?? sum.gallery[0].mediaId}?token=${sess.token}`)).ok,
    "owner gallery can open supervisors' photos",
  );
  const csv = await fetch(`${API}/dash/export.csv?token=${sess.token}`);
  const csvText = await csv.text();
  expect(csv.ok && csv.headers.get('content-type').startsWith('text/csv') && csvText.includes('Date,Site,Type') && csvText.includes('Jhatikara'), 'CSV export');
  expect(
    (await fetch(`${API}/dash/summary`, { headers: { authorization: `Bearer ${await userToken(OWNER)}` } })).status === 403,
    'simulator phone login cannot open the dashboard',
  );
  expect((await fetch(`${API}/dash/magic`, json({ token: magic + 'x' }))).status === 401, 'tampered magic link rejected');
  await j('/dash/otp/request', json({ phone: '9999000002' }), '');
  await flush();
  const code = (await lastOut(SUNIL)).text.match(/\*(\d{6})\*/)?.[1];
  expect(!!code, 'OTP sent on WhatsApp');
  expect((await fetch(`${API}/dash/otp/verify`, json({ phone: '9999000002', code: '000000' }))).status === 401, 'wrong OTP rejected');
  const sup = await j('/dash/otp/verify', json({ phone: '9999000002', code }), '');
  const ss = await j('/dash/summary', {}, sup.token);
  expect(
    ss.role === 'SUPERVISOR' && ss.sites.length === 1 && ss.sites[0].name === 'Jhatikara' && Array.isArray(ss.passbook) && !ss.dealers,
    'supervisor: own site, passbook, no dealer khata',
  );
  expect(ss.passbook[0]?.balance === ss.wallets[0]?.balance, 'passbook balance matches wallet');
  expect((await fetch(`${API}/dash/otp/verify`, json({ phone: '9999000002', code }))).status === 401, 'OTP works only once');

  await ownerPortal(sess.token, sup.token);
  await budgets(sess.token, sup.token);
  await wageSheets(sess.token, sup.token);
}

/* ───────────────────────── Hafta sheet in the portal ───────────────────────── */
async function wageSheets(owner, sup) {
  console.log('\n═══ FLOW: hafta sheet in the portal ═══');
  const me = await j('/dash/me', {}, owner);
  const jh = me.sites.find((s) => s.name === 'Jhatikara');
  let w = await j(`/dash/wages?site=${jh.id}`, {}, owner);
  const sheetOk =
    w.status === 'APPROVED' &&
    w.total === 700 &&
    w.lines.some((l) => l.name === 'Mohan' && l.net === 700) &&
    w.lines.some((l) => l.name === 'Shyam' && l.net === -900) &&
    // On pay day itself the week is over (not running); any other day it is still running.
    w.running === new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10) < w.week.to &&
    w.nextWeek === null;
  expect(sheetOk, 'portal: this week approved, Rs. 700 owed');
  if (!sheetOk)
    console.log(
      '   portal sheet:',
      JSON.stringify({ status: w.status, total: w.total, running: w.running, week: w.week, nextWeek: w.nextWeek, lines: w.lines?.map((l) => [l.name, l.net]) }),
    );
  const ws = await j(`/dash/wages?site=${jh.id}`, {}, sup);
  expect(ws.total === 700, 'supervisor can see their site sheet');
  const post = (path, token, body) =>
    fetch(`${API}/dash${path}`, { ...json(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` } });
  expect((await post('/wages/pay', sup, { site: jh.id, week: w.week.to })).status === 403, 'supervisor cannot pay from the portal');
  w = await (await post('/wages/pay', owner, { site: jh.id, week: w.week.to })).json();
  expect(w.status === 'PAID' && !!w.paidAt, 'owner marks it paid from the portal');
  const prev = await j(`/dash/wages?site=${jh.id}&week=${w.prevWeek}`, {}, owner);
  expect(prev.week.to === w.prevWeek && prev.nextWeek === w.week.to && prev.status === 'OPEN', 'previous week opens, links forward');
  expect((await post('/settings/wage-day', sup, { day: 0 })).status === 403, 'supervisor cannot change the pay day');
  expect((await (await post('/settings/wage-day', owner, { day: 0 })).json()).day === 'Sunday', 'owner sets pay day to Sunday');
  const sun = await j(`/dash/wages?site=${jh.id}`, {}, owner);
  expect(
    sun.wageDay === 0 &&
      (sun.week.to === new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)) === (new Date(Date.now() + 5.5 * 3600_000).getUTCDay() === 0),
    'week now ends on Sunday',
  );
  await post('/settings/wage-day', owner, { day: 6 });
}

/* ───────────────────────── Site budgets: set, alerts at 80% / 100%, portal ───────────────────────── */
async function budgets(owner, sup) {
  console.log('\n═══ FLOW: site budgets ═══');
  const outs = async (phone, re) => (await history(phone)).filter((m) => m.direction === 'out' && re.test(m.text ?? ''));
  await send(SUNIL, { text: 'Jhatikara budget 10 lakh' });
  expect((await lastOut(SUNIL)).text.includes('sirf Malik'), 'supervisor cannot set a budget');
  await send(OWNER, { text: 'Jhatikara ka budget 50 lakh' });
  let r = await lastOut(OWNER);
  expect(
    r.text.includes('Jhatikara ka budget Rs. 50,00,000 set') && r.text.includes('💰 *Jhatikara budget*'),
    'owner sets a budget on WhatsApp and sees budget vs spend',
  );
  const me = await j('/dash/me', {}, owner);
  const jh = me.sites.find((s) => s.name === 'Jhatikara');
  let site = await j(`/dash/site/${jh.id}`, {}, owner);
  const spent = site.budget?.lines[0]?.spent;
  expect(site.budget?.lines[0]?.budget === 5_000_000 && spent > 0, `portal site view shows the budget (spent so far ${spent})`);
  expect((await j(`/dash/site/${jh.id}`, {}, sup)).budget === null, 'supervisor does not see the budget');

  // A budget where the site is at ~70%, so the next expenses cross 80% and then 100%.
  const B = Math.ceil(spent / 0.7);
  const saved = await j(`/dash/site/${jh.id}/budget`, json({ total: B, categories: [] }), owner);
  expect(saved.lines[0].budget === B && [69, 70].includes(saved.lines[0].pct), `portal form sets the total (Rs ${B}, 70% used)`);
  const before = (await outs(OWNER, /Budget/)).length;
  const e80 = Math.ceil(0.85 * B - spent);
  await send(SUNIL, { text: `${e80} ka diesel` });
  let alerts = await outs(OWNER, /^⚠️ \*Budget \d+%:\* Jhatikara/);
  expect(
    alerts.length === 1 && /bacha/.test(alerts[0].text) && alerts[0].payload?.buttons?.[0]?.id === `budget_view:${jh.id}`,
    'crossing 80% alerts the owner once, with a Budget dekho button',
  );
  await send(SUNIL, { text: '100 ki chai' });
  expect((await outs(OWNER, /^⚠️ \*Budget/)).length === 1, 'more spend under 100% does not alert again');
  const e100 = Math.ceil(1.05 * B - (spent + e80 + 100));
  await send(SUNIL, { text: `${e100} ka diesel` });
  expect((await outs(OWNER, /^🚨 \*Budget paar:\* Jhatikara/)).length === 1, 'crossing 100% alerts the owner');
  await send(SUNIL, { text: 'undo' });
  await send(SUNIL, { text: `${e100} ka diesel` });
  expect((await outs(OWNER, /^🚨 \*Budget paar:\* Jhatikara/)).length === 2, 'after an undo brings spend back under, crossing again alerts again');
  expect((await outs(OWNER, /Budget/)).length - before >= 3, 'alerts arrived as WhatsApp messages');

  await send(OWNER, { text: 'budget kitna bacha' });
  r = await lastOut(OWNER);
  expect(
    r.text.includes('*Site budgets*') && /🚨 Jhatikara: .*\(10\d%\)/.test(r.text) && r.text.includes('Bina budget: Sector 57'),
    'owner with two sites gets one line per site',
  );
  await send(OWNER, { interactive: { id: `budget_view:${jh.id}`, title: '📊 Budget dekho' } });
  r = await lastOut(OWNER);
  expect(r.text.startsWith('💰 *Jhatikara budget*') && r.text.includes('zyada'), 'Budget dekho button shows the site detail');
  await send(OWNER, { text: 'Jhatikara cement budget 8 lakh' });
  expect((await lastOut(OWNER)).text.includes('Material budget Rs. 8,00,000 set'), 'a budget per head (cement → Material)');
  await send(OWNER, { text: 'Jhatikara material budget hatao' });
  expect((await lastOut(OWNER)).text.includes('Material budget hata diya'), 'a head budget can be removed');

  const ov = await j('/dash/overview', {}, owner);
  const row = ov.sites.find((s) => s.id === jh.id);
  expect(
    row.budget?.pct >= 100 && ov.attention.some((a) => a.kind === 'budget' && /Jhatikara: over the budget by ₹/.test(a.text)),
    'overview: budget per site and "over budget" in needs attention',
  );
  const list = await j('/dash/alerts', {}, owner);
  expect(list.filter((a) => a.kind === 'BUDGET' && a.status === 'INFO').length >= 3, 'budget alerts are listed (as info, not open items)');
  const post = (token, body) =>
    fetch(`${API}/dash/site/${jh.id}/budget`, { ...json(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` } });
  expect((await post(sup, { total: 1 })).status === 403, 'supervisor cannot save the budget form');
  expect((await post(owner, { total: 100, categories: [{ category: 'CEMENT', amount: 5 }] })).status === 400, 'unknown head rejected');
  site = await (await post(owner, { total: B * 2, categories: [{ category: 'LABOUR', amount: 1_000_000 }] })).json();
  expect(site.lines.length === 2 && site.lines[1].label === 'Labour' && site.lines[0].pct < 80, 'form saves a total and a head');
  expect(
    (await (await post(owner, { total: null, categories: [] })).text()) === '' && (await j(`/dash/site/${jh.id}`, {}, owner)).budget === null,
    'clearing the form removes the budget',
  );
}

/* ───────────────────────── Owner portal: overview, site 360°, reports ───────────────────────── */
async function ownerPortal(owner, sup) {
  console.log('\n═══ FLOW: owner portal ═══');
  const at = (path, token) => fetch(`${API}/dash${path}`, { headers: { authorization: `Bearer ${token}` } });
  const me = await j('/dash/me', {}, owner);
  expect(me.role === 'OWNER' && me.sites.length === 2, 'portal: owner sees both sites');
  const ov = await j('/dash/overview', {}, owner);
  const jh = ov.sites.find((x) => x.name === 'Jhatikara');
  expect(ov.kpis.spend > 0 && ov.kpis.spend === ov.sites.reduce((a, x) => a + x.spend, 0), 'overview: total spend = sum of sites');
  expect(jh?.upi === 6500 && jh.disputed === 1, 'overview: Jhatikara UPI and disputed delivery');
  expect(
    ov.attention.some((a) => a.link === `/dash/site/${jh.id}`),
    'overview: attention links to the site',
  );
  expect(ov.trend.length === ov.range.days, 'overview: one trend point per day');
  const site = await j(`/dash/site/${jh.id}`, {}, owner);
  expect(
    site.site.name === 'Jhatikara' && site.entries.length > 0 && site.materials.deliveries.length > 0 && site.progress.length > 0,
    'site 360: money, material, progress',
  );
  expect(site.kpis.spend === jh.spend, 'site 360: spend matches overview');
  const ledger = await j(`/dash/ledger?site=${jh.id}`, {}, owner);
  expect(ledger.length > 0 && ledger.every((r) => r.site === 'Jhatikara'), 'ledger: filtered to one site');
  const lab = await j('/dash/labour', {}, owner);
  expect(lab.sites.length === 2 && lab.grid.length > 0, 'labour: day × site grid');
  const dealers = await j('/dash/dealers', {}, owner);
  expect(
    dealers.some((d) => d.name === 'Rakesh Traders' && d.rows.length > 0),
    'dealers: khata with statement',
  );
  expect(Array.isArray(await j('/dash/alerts', {}, owner)), 'alerts: list');
  expect((await at('/overview?from=2026-13-01', owner)).status === 400, 'bad date rejected');
  expect((await at('/overview?from=2026-12-10&to=2026-12-01', owner)).status === 400, 'start after end rejected');
  const shares = await j('/dash/shares', {}, owner);
  const caShare = shares.find((x) => x.name === 'Gupta CA' && x.kind === 'report');
  expect(caShare?.opens === 1 && /Summary/.test(caShare.title), 'dashboard: the summary shared with Gupta CA, opened once');
  const pdf = await fetch(`${API}/dash/report?type=summary&format=pdf&token=${owner}`);
  expect(pdf.ok && pdf.headers.get('content-type') === 'application/pdf' && (await pdf.arrayBuffer()).byteLength > 2000, 'PDF report (all sites)');
  const spdf = await fetch(`${API}/dash/report?type=summary&format=pdf&site=${jh.id}&token=${owner}`);
  expect(spdf.ok && spdf.headers.get('content-disposition')?.includes('.pdf'), 'PDF report (one site)');
  for (const type of ['ledger', 'materials', 'labour', 'dealers']) {
    const r = await fetch(`${API}/dash/report?type=${type}&format=csv&token=${owner}`);
    expect(r.ok && r.headers.get('content-type').startsWith('text/csv') && (await r.text()).split('\n').length > 1, `CSV report: ${type}`);
  }
  expect((await fetch(`${API}/dash/report?type=nope&format=csv&token=${owner}`)).status === 400, 'unknown report rejected');
  // Supervisors: own site only, no dealer khata or alerts.
  const sme = await j('/dash/me', {}, sup);
  const other = me.sites.find((x) => x.id !== jh.id);
  expect(sme.role === 'SUPERVISOR' && sme.sites.length === 1, 'supervisor: one site');
  expect((await at(`/site/${other.id}`, sup)).status === 404, 'supervisor cannot open another site');
  expect((await at('/dealers', sup)).status === 403 && (await at('/alerts', sup)).status === 403, 'supervisor: no dealers or alerts');
  expect((await at('/overview', '')).status === 401, 'portal needs login');
}

/* ───────────────────────── Public website + demo requests ───────────────────────── */
async function website() {
  console.log('\n— Website —');
  const ORIGIN = API.replace(/\/api$/, '');
  const page = async (path) => {
    const r = await fetch(ORIGIN + path, { redirect: 'manual' });
    return { status: r.status, headers: r.headers, html: r.status < 300 || r.status === 404 ? await r.text() : '' };
  };
  const pages = [
    '/',
    '/features',
    '/how-it-works',
    '/pricing',
    '/faq',
    '/about',
    '/contact',
    '/privacy',
    '/terms',
    '/blog',
    '/blog/ra-bill-format-for-contractors',
    '/for/site-engineers',
  ];
  const titles = new Set();
  for (const path of pages) {
    const { status, html } = await page(path);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    const canon = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    titles.add(title);
    expect(
      status === 200 &&
        !!title &&
        /<meta name="description" content="[^"]{50,}"/.test(html) &&
        canon === ORIGIN + path.replace(/^\/$/, '/') &&
        (html.match(/<h1/g) || []).length === 1 &&
        !html.includes('__SITE_'),
      `website ${path}: 200, pre-rendered title/description/canonical, one h1`,
    );
  }
  expect(titles.size === pages.length, 'every website page has its own title');
  const faq = (await page('/faq')).html.match(/<script id="octo-ld" type="application\/ld\+json">(.*?)<\/script>/s)?.[1];
  expect(!!faq && JSON.parse(faq)['@graph'].some((x) => x['@type'] === 'FAQPage'), 'FAQ page has FAQPage structured data');
  const nf = await page('/no-such-page');
  expect(nf.status === 404 && /noindex/.test(nf.html), 'unknown page: 404 + noindex');
  const app = await page('/admin/overview');
  expect(app.status === 200 && /noindex/.test(app.headers.get('x-robots-tag') ?? ''), 'app routes served but noindex');
  expect((await page('/pricing/')).headers.get('location') === '/pricing', 'trailing slash redirects');
  const sm = (await page('/sitemap.xml')).html;
  expect(sm.includes(`<loc>${ORIGIN}/features</loc>`) && !sm.includes('/404') && !sm.includes('/admin'), 'sitemap lists site pages only');
  expect((await page('/robots.txt')).html.includes(`Sitemap: ${ORIGIN}/sitemap.xml`), 'robots.txt points to sitemap');

  const lead = {
    name: 'E2E Lead',
    phone: '+91 98765 00001',
    company: 'Test Infra',
    city: 'Gurgaon',
    sites: '3–5',
    role: 'Contractor',
    utm: { utm_source: 'e2e' },
  };
  expect((await fetch(`${API}/leads`, json({ ...lead, phone: '12345' }))).status === 400, 'demo form: bad phone rejected');
  expect((await fetch(`${API}/leads`, json(lead))).status === 201, 'demo form: lead saved');
  expect((await fetch(`${API}/leads`, json({ ...lead, name: 'Bot', website: 'http://spam' }))).status === 201, 'demo form: honeypot accepted silently');
  expect((await fetch(`${API}/admin/leads`)).status === 401, 'leads list needs admin login');
  const leads = await j('/admin/leads');
  const mine = leads.find((l) => l.name === 'E2E Lead');
  expect(
    !!mine && mine.phone === '919876500001' && mine.status === 'NEW' && mine.utm?.utm_source === 'e2e' && !leads.some((l) => l.name === 'Bot'),
    'admin sees the lead (normalised phone, utm), not the bot',
  );
  const upd = await j(`/admin/leads/${mine.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'CONTACTED' }),
  });
  expect(upd.status === 'CONTACTED', 'lead marked contacted');
  let limited = false;
  for (let i = 0; i < 6 && !limited; i++) limited = (await fetch(`${API}/leads`, json({ ...lead, name: `Flood ${i}` }))).status === 429;
  expect(limited, 'demo form is rate limited per IP');
}

/* ───────────────────────── OCTO admin portal: pipeline + customers ───────────────────────── */
async function platform() {
  console.log('\n— Admin portal —');
  const patch = (path, body) => j(path, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  // A lead the team adds by hand, from the owner's own number.
  const lead = await j('/admin/leads', json({ name: 'Harshit', phone: '9999000001', company: 'Marbella Infra', source: 'Referral' }));
  expect(lead.status === 'NEW' && lead.activity?.[0]?.kind === 'CREATED' && lead.source === 'Referral', 'team can add a lead (timeline starts)');
  let l = await j(`/admin/leads/${lead.id}/activity`, json({ kind: 'CALL', text: 'Called, demo Monday' }));
  expect(
    l.status === 'CONTACTED' && l.activity.some((a) => a.kind === 'CALL') && l.activity.some((a) => a.kind === 'STATUS'),
    'logging a call moves a new lead to Contacted',
  );
  expect(
    (
      await fetch(`${API}/admin/leads/${lead.id}/activity`, {
        ...json({ kind: 'NOTE', text: '  ' }),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` },
      })
    ).status === 400,
    'empty note rejected',
  );
  l = await patch(`/admin/leads/${lead.id}`, { followUpAt: new Date(Date.now() - 3600_000).toISOString(), status: 'DEMO' });
  expect(l.status === 'DEMO' && !!l.followUpAt && l.activity.some((a) => a.kind === 'FOLLOW_UP'), 'status + follow-up saved on the timeline');
  let stats = await j('/admin/platform/stats');
  expect(stats.leads.due.some((d) => d.id === lead.id) && stats.leads.dueToday >= 1 && stats.leads.byStatus.DEMO >= 1, 'home: follow-up due shows up');
  l = await j(`/admin/leads/${lead.id}/convert`, json({}));
  expect(
    l.status === 'WON' && !!l.companyId && !l.followUpAt && l.activity.some((a) => a.kind === 'CONVERTED'),
    'convert matches the owner by phone and links the customer',
  );
  const nobody = await j('/admin/leads', json({ name: 'Nobody', phone: '9811100000' }));
  expect(
    (
      await fetch(`${API}/admin/leads/${nobody.id}/convert`, {
        ...json({}),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` },
      })
    ).status === 404,
    'convert without a matching owner asks to pick one',
  );

  stats = await j('/admin/platform/stats');
  expect(
    stats.customers.companies >= 1 && stats.customers.owners >= 1 && stats.customers.sites >= 2 && stats.customers.active7d >= 1,
    'home: customers, owners, sites, active',
  );
  expect(
    stats.usage.spendMonth > 0 && stats.leads.conversion != null && stats.series.length === 12 && stats.series.at(-1).messages > 0,
    'home: money tracked, conversion, weekly series',
  );
  expect(stats.feed.some((f) => f.kind === 'lead:CONVERTED') && stats.feed.some((f) => f.kind === 'signup'), 'home: recent updates feed');
  const customers = await j('/admin/customers');
  const me = customers.find((c) => c.id === l.companyId);
  expect(
    !!me && me.owner?.phone === '919999000001' && me.sites === 2 && me.messages7d > 0 && me.spendMonth > 0 && me.fromLead,
    'customers list: owner, sites, activity, spend, from lead',
  );
  const c = await j(`/admin/customers/${me.id}`);
  const jh = c.sites.find((s) => s.name === 'Jhatikara');
  expect(
    c.lead?.id === lead.id && c.people.some((p) => p.role === 'Owner' && p.messages > 0) && c.people.some((p) => p.role === 'Dealer'),
    'customer: lead link and team with activity',
  );
  expect(
    !!jh &&
      jh.spendMonth > 0 &&
      jh.deliveries > 0 &&
      jh.disputed >= 1 &&
      jh.supervisors.includes('Sunil') &&
      c.usage.days.length === 14 &&
      c.usage.inbound7d > 0,
    'customer: per-site spend, deliveries, disputes, 14-day usage',
  );
  expect(
    (await fetch(`${API}/admin/customers/${me.id}`)).status === 401 && (await fetch(`${API}/admin/platform/stats`)).status === 401,
    'admin portal needs admin login',
  );
}

/* ═══════════════ Tap journeys: menus and pickers instead of typed formats (runs last: it books money) ═══════════════ */
async function tapJourneys() {
  const rows = (m) => m?.payload?.sections?.flatMap((x) => x.rows) ?? [];
  const options = (m) => [...(m?.payload?.buttons ?? []), ...rows(m)];
  const tap = (phone, b) => send(phone, { interactive: { id: b.id, title: b.title } });
  const recent = async (phone, pred) => [...(await history(phone))].reverse().find((m) => m.direction === 'out' && pred(m));

  console.log('\n═══ TAP 1: menu ═══');
  await send(OWNER, { text: 'hi' });
  let r = await lastOut(OWNER);
  expect(r.type === 'list' && rows(r).length === 10 && rows(r)[0].id === 'go:REPORT', '"hi" opens the owner menu');
  await tap(OWNER, rows(r)[0]);
  r = await recent(OWNER, (m) => m.payload?.buttons?.some((b) => b.id === 'go:DASHBOARD'));
  expect(!!r && r.payload.buttons.some((b) => b.id === 'menu'), 'summary ends with [Dashboard] [Menu] taps');
  await tap(
    OWNER,
    r.payload.buttons.find((b) => b.id === 'go:DASHBOARD'),
  );
  expect((await lastOut(OWNER)).text.includes('/d/'), '[Dashboard] sends the login link');
  await send(SUNIL, { text: 'menu' });
  r = await lastOut(SUNIL);
  expect(
    r.type === 'list' && rows(r).some((x) => x.id === 'at_site:haazri_now') && !rows(r).some((x) => x.id === 'go:REPORT'),
    'supervisor gets their own menu',
  );
  await tap(
    SUNIL,
    rows(r).find((x) => x.id === 'tip:kharcha'),
  );
  expect((await lastOut(SUNIL)).text.includes('Voice note'), 'a tip row says how (voice note / photo)');
  await send(OWNER, { text: 'xq zzv blorp' });
  expect((await lastOut(OWNER)).type === 'list', 'not understood → the menu, not a dead end');

  console.log('\n═══ TAP 2: dealer khata ═══');
  await tap(OWNER, { id: 'go:DEALER_KHATA', title: 'Dealer khata' });
  r = await lastOut(OWNER);
  const rakesh = options(r).find((b) => b.title.includes('Rakesh'));
  expect(!!rakesh && rakesh.id.startsWith('khata:'), 'khata asks which dealer with a picker');
  await tap(OWNER, rakesh);
  r = await lastOut(OWNER);
  const due = Number(r.text.match(/Balance Due: Rs\. ([\d,]+)/)?.[1].replace(/,/g, ''));
  expect(due > 5000 && r.payload.buttons[0].title === '💸 Payment likho', 'khata offers [Payment likho]');
  await tap(OWNER, r.payload.buttons[0]);
  r = await lastOut(OWNER);
  expect(r.payload.buttons?.[0]?.title.startsWith('Poora'), 'payment: whole due in one tap, or an amount');
  await send(OWNER, { text: '5000' });
  r = await lastOut(OWNER);
  if (!r.text.includes('5,000') && options(r).length) {
    await tap(OWNER, options(r)[0]); // which site
    r = await lastOut(OWNER);
  }
  expect(r.text.includes('5,000'), 'a typed number books the dealer payment');
  await send(OWNER, { text: 'Rakesh Traders hisaab' });
  expect((await lastOut(OWNER)).text.includes(`Balance Due: Rs. ${(due - 5000).toLocaleString('en-IN')}`), 'khata due goes down by the payment');

  console.log('\n═══ TAP 4: haazri by absentees ═══');
  await tap(SUNIL, { id: 'at_site:haazri_now', title: 'Haazri lagao' });
  r = await lastOut(SUNIL);
  expect(
    options(r).some((b) => b.title === 'Kuch nahi aaye'),
    'menu → haazri offers [Sab aaye] [Kuch nahi aaye]',
  );
  await tap(
    SUNIL,
    options(r).find((b) => b.title === 'Kuch nahi aaye'),
  );
  r = await lastOut(SUNIL);
  const shyam = options(r).find((b) => b.title === 'Shyam');
  expect(!!shyam, 'absent picker lists the site workers');
  await tap(SUNIL, shyam);
  r = await lastOut(SUNIL);
  expect(r.text.includes('Absent: Shyam'), 'one tap marks Shyam absent');
  await tap(
    SUNIL,
    r.payload.buttons.find((b) => b.id.startsWith('haazri_done:')),
  );
  r = await lastOut(SUNIL);
  expect(/Present: .*Raju/.test(r.text) && !/Present: .*Shyam/.test(r.text) && r.text.includes('Absent: Shyam'), '[Ho gaya] saves everyone except the absent');

  console.log('\n═══ TAP 5: amount badlo ═══');
  await send(SUNIL, { text: '300 ka diesel' });
  r = await lastOut(SUNIL);
  const fix = r.payload?.buttons?.find((b) => b.id.startsWith('fix_amt:'));
  expect(!!fix, 'saved entry offers [Amount badlo]');
  await tap(SUNIL, fix);
  expect((await lastOut(SUNIL)).text.includes('Sahi amount'), 'asks only for the number');
  await send(SUNIL, { text: '350' });
  r = await lastOut(SUNIL);
  expect(r.text.includes('Rs. 300') && r.text.includes('Rs. 350'), 'the typed number fixes the entry');

  console.log('\n═══ TAP 3: people and sites without formats ═══');
  await send(OWNER, { text: 'add supervisor Ramesh 9811100099' });
  r = await lastOut(OWNER);
  const jh = options(r).find((b) => b.id.startsWith('add_site_for:') && b.title.includes('Jhatikara'));
  expect(!!jh, 'no site said → site picker, not a format to retype');
  await tap(OWNER, jh);
  r = await lastOut(OWNER);
  expect(r.text.includes('Ramesh') && r.text.includes('Jhatikara'), 'tapped site adds the supervisor');
  await tap(OWNER, { id: 'go:ADD_SITE', title: 'Nayi site' });
  expect((await lastOut(OWNER)).text.includes('naam bhejein'), '[Nayi site] asks just for the name');
  await send(OWNER, { text: 'Sector 99' });
  expect((await lastOut(OWNER)).text.includes('Sector 99* add ho gayi'), 'the next text is the site name');
}

async function stockRegister() {
  const rows = (m) => m?.payload?.sections?.flatMap((x) => x.rows) ?? [];
  const options = (m) => [...(m?.payload?.buttons ?? []), ...rows(m)];
  const tap = (phone, b) => send(phone, { interactive: { id: b.id, title: b.title } });
  const recent = async (phone, pred) => [...(await history(phone))].reverse().find((m) => m.direction === 'out' && pred(m));
  const find = (m, prefix) => options(m).find((b) => b.id.startsWith(prefix));

  console.log('\n═══ STOCK: register photo → check → confirm ═══');
  // 3 Oct says 40 left, but 40 + 20 − 15 = 45: one line doesn't add up.
  const caption = 'register gitti\nOB 50 1/10\n1/10 kharch 10 bacha 40\n3/10 aaya 20 kharch 15 bacha 40';
  await send(SUNIL, { file: { buf: await png('register page', 'fdf6e3'), type: 'image/png', name: 'register.png' }, text: caption });
  let r = await lastOut(SUNIL);
  if (!find(r, 'stock_save:') && options(r).length) {
    await tap(SUNIL, options(r)[0]); // which site
    r = await lastOut(SUNIL);
  }
  expect(r.text.includes('Rodi register padha') && r.text.includes('```'), 'the page comes back as a table');
  expect(r.text.includes('register mein 40 trolley, hisaab se 45 trolley'), 'the line that does not add up is pointed out');
  expect(!!find(r, 'stock_save:') && options(r).some((b) => b.id.endsWith(':match')), 'mismatch: [Save] or [Register wala] or [Line badlo]');
  const regId = find(r, 'stock_save:').id.split(':')[1];

  await tap(SUNIL, find(r, 'stock_edit:'));
  r = await lastOut(SUNIL);
  expect(options(r).some((b) => b.id === `stock_row:${regId}:2`) && options(r).some((b) => b.id.startsWith('stock_cancel:')), '[Line badlo] lists the lines');
  await tap(SUNIL, { id: `stock_row:${regId}:2`, title: '03 Oct' });
  r = await lastOut(SUNIL);
  const kharch = options(r).find((b) => b.title.startsWith('Kharch'));
  expect(kharch?.title === 'Kharch (15)', 'a line offers [Aaya] [Kharch] [Bacha]');
  await tap(SUNIL, kharch);
  expect((await lastOut(SUNIL)).text.includes('bas number'), 'one number is all it asks');
  await send(SUNIL, { text: '20' });
  r = await lastOut(SUNIL);
  expect(
    r.text.includes('15 → 20') && r.text.includes('Hisaab sahi') && find(r, 'stock_save:')?.title === '✅ Sahi hai, save',
    'fixed: the page adds up, [Sahi hai, save]',
  );
  expect(r.text.includes('stock: 0 trolley → *40 trolley*'), 'it says what the stock will be before saving');

  await send(SUNIL, { interactive: { id: `stock_save:${regId}`, title: '✅ Sahi hai, save' } });
  const saved = await recent(SUNIL, (m) => m.text?.includes('Register save ho gaya'));
  expect(!!saved && saved.text.includes('Rodi stock abhi: 40 trolley'), 'saved only on the tap, stock 40');
  r = await lastOut(SUNIL);
  const rakesh = options(r).find((b) => b.title.includes('Rakesh'));
  expect(r.text.includes('Kis dealer se?') && !!rakesh, 'the delivery on the page asks for its dealer');
  await tap(SUNIL, rakesh);
  expect((await recent(SUNIL, (m) => m.text?.includes('Rakesh Traders'))) != null, 'the delivery goes to the dealer like a challan');
  await send(SUNIL, { interactive: { id: `stock_save:${regId}`, title: '✅ Sahi hai, save' } });
  expect((await lastOut(SUNIL)).text.includes('pehle hi save'), 'a second tap saves nothing twice');

  await send(SUNIL, { text: 'gitti kitna bacha' });
  r = await lastOut(SUNIL);
  expect(r.text.includes('Rodi') && r.text.includes('40 trolley'), '"gitti kitna bacha" → site stock');
  await send(SUNIL, { text: 'aaj 5 trolley gitti laga' });
  r = await lastOut(SUNIL);
  expect(r.text.includes('Kharch likha') && r.text.includes('bacha 35 trolley'), 'use typed in chat comes off the stock');
  await tap(SUNIL, find(r, 'stock_undo:'));
  await send(SUNIL, { text: 'gitti kitna bacha' });
  expect((await lastOut(SUNIL)).text.includes('40 trolley'), '[Undo] puts it back');
  // 2 Jan: "600 l diesel" was saved as used and the stock went to -600.
  await send(SUNIL, { text: '600 ltr diesel' });
  r = await lastOut(SUNIL);
  expect(!!find(r, 'stock_dir:in') && !!find(r, 'stock_dir:out'), 'a bare "600 ltr diesel" asks arrived or used');
  await tap(SUNIL, find(r, 'stock_dir:out'));
  r = await lastOut(SUNIL);
  expect(r.text.includes('Kharch likha') && r.text.includes('pata nahi') && !/-\d/.test(r.text), '[Laga] with no diesel in: no minus stock');
  const laga = r;
  // 2 Jan: "Diesel issue report" got the rupees spent on fuel; it asks for litres.
  await send(SUNIL, { text: 'Diesel issue report' });
  r = await lastOut(SUNIL);
  expect(r.text.includes('Diesel hisaab') && r.text.includes('600') && !r.text.includes('Rs.'), '"Diesel issue report" shows litres, not rupees');
  r = laga;
  await tap(SUNIL, find(r, 'stock_undo:'));
  await send(SUNIL, { interactive: { id: `stock_undo:${regId}`, title: '↩️ Undo' } });
  await send(SUNIL, { text: 'gitti kitna bacha' });
  expect((await lastOut(SUNIL)).text.includes('koi stock record nahi'), 'undoing the page takes all of it back');

  console.log('\n═══ A blurry-photo question never traps the chat ═══');
  await send(SUNIL, { file: { buf: await png('blur', 'eeeeee'), type: 'image/png', name: 'blur.png' }, text: 'parchi' });
  expect((await lastOut(SUNIL)).text.includes('Parchi blur'), 'blurry parchi asks for the amount');
  await send(SUNIL, { text: 'Hi' });
  expect((await lastOut(SUNIL)).type === 'list', '"Hi" after it opens the menu, not "Amount nahi mila" again');
}
