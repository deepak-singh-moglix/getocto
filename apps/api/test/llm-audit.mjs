// LLM spend audit: every model call lands in llm_calls with tokens, cost and who it was for.
// Starts a fake Gemini + fake OpenAI-style gateway and its own API server (port 3101, local
// Mongo DB "octo_llmtest", dropped first). Needs a build: npm run build -w @octo/api.
// Usage: node apps/api/test/llm-audit.mjs
import { spawn } from 'child_process';
import { createServer } from 'http';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const API_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(API_DIR, 'package.json'));
const mongoose = require('mongoose');
const MONGO = process.env.LLM_TEST_MONGO || 'mongodb://127.0.0.1:27017/octo_llmtest';
const PORT = 3101;
const API = `http://127.0.0.1:${PORT}/api`;
const ADMIN = { username: 'llmqa', password: 'llm-audit-test-only' };
const OWNER = '919999000001';

let failures = 0;
const expect = (cond, label) => {
  if (cond) console.log(`   ✔ ${label}`);
  else {
    failures++;
    console.log(`   ✘ FAIL: ${label}`);
  }
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── Fake model servers ── */
const seen = { gateway: 0, gemini: 0 };
const answer = JSON.stringify({ intent: 'HELP', confidence: 0.9 });
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const send = (code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if (req.url.startsWith('/v1/chat/completions')) {
      seen.gateway++;
      if (body.includes('FAILME')) return send(500, { error: { message: 'gateway exploded' } });
      return send(200, {
        choices: [{ message: { role: 'assistant', content: answer }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 3200, completion_tokens: 150, total_tokens: 3350 },
      });
    }
    if (req.url.includes(':generateContent')) {
      seen.gemini++;
      return send(200, {
        candidates: [{ content: { parts: [{ text: answer }] }, finishReason: 'STOP' }],
        usageMetadata: {
          promptTokenCount: 4118,
          candidatesTokenCount: 186,
          thoughtsTokenCount: 512,
          totalTokenCount: 4816,
          promptTokensDetails: [
            { modality: 'TEXT', tokenCount: 3350 },
            { modality: 'AUDIO', tokenCount: 768 },
          ],
        },
      });
    }
    send(404, {});
  });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
const MOCK = `http://127.0.0.1:${mock.address().port}`;

/* ── Fresh DB and API server ── */
await mongoose.connect(MONGO);
await mongoose.connection.dropDatabase();
await mongoose.disconnect();

const media = mkdtempSync(join(tmpdir(), 'octo-llm-'));
const server = spawn(process.execPath, ['dist/main.js'], {
  cwd: API_DIR,
  env: {
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(PORT),
    MONGO_URI: MONGO,
    ADMIN_USERNAME: ADMIN.username,
    ADMIN_PASSWORD: ADMIN.password,
    LLM_API_KEY: 'test',
    LLM_BASE_URL: `${MOCK}/v1`,
    LLM_MODEL: 'fake-qwen',
    GEMINI_API_KEY: 'test',
    GEMINI_BASE_URL: `${MOCK}/gemini`,
    GEMINI_MODEL: 'gemini-2.5-flash',
    LLM_PRICE_GATEWAY_INPUT_PER_M: '0.1',
    LLM_PRICE_GATEWAY_OUTPUT_PER_M: '0.4',
    LLM_PRICE_GEMINI_INPUT_PER_M: '0.3',
    LLM_PRICE_GEMINI_AUDIO_PER_M: '1',
    LLM_PRICE_GEMINI_OUTPUT_PER_M: '2.5',
    USD_INR: '85',
    WA_PHONE_NUMBER_ID: '',
    WA_ACCESS_TOKEN: '',
    DEFAULT_CHANNEL: 'web',
    MEDIA_DIR: media,
    SCHEDULER_ENABLED: 'false',
    LOG_DIR: 'off',
    LOG_LEVEL: 'warn',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

const done = async (code) => {
  server.kill();
  mock.close();
  rmSync(media, { recursive: true, force: true });
  if (code) console.log('\n--- server log (tail) ---\n' + serverLog.split('\n').slice(-30).join('\n'));
  process.exit(code);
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
  const j = async (path, init = {}, token) => {
    const r = await fetch(API + path, { ...init, headers: { ...(init.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`);
    return r.json();
  };
  const post = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const admin = (await j('/auth/admin/login', post(ADMIN))).token;
  const { companyId } = await j('/admin/seed', { method: 'POST' }, admin);
  const owner = (await j('/auth/phone/login', post({ phone: OWNER }))).token;
  const say = async (fields) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    await j('/web/messages', { method: 'POST', body: fd }, owner);
    await sleep(800);
  };

  console.log('Sending a text, a voice note, and a text the gateway fails on…');
  await say({ text: 'bhai aaj kya karna hai' });
  await say({ transcriptHint: 'cement ke 4 bag 1680 diye', file: new Blob([Buffer.from('RIFF....WAVEfmt ')], { type: 'audio/wav' }) });
  await say({ text: 'FAILME kuch bhi' });
  await sleep(1000);

  expect(seen.gateway === 2 && seen.gemini === 2, `models called: gateway ${seen.gateway}/2, gemini ${seen.gemini}/2`);
  const list = await j('/admin/ai-calls', {}, admin);
  expect(list.total === 4, `4 calls recorded (got ${list.total})`);
  const items = [...list.items].reverse(); // oldest first
  const [text, voice, failed, fallback] = items;

  console.log('Text message → gateway');
  expect(text?.provider === 'gateway' && text.model === 'fake-qwen' && text.inputKind === 'text' && text.status === 'ok', 'provider, model, kind, status');
  expect(text?.usage?.inputTokens === 3200 && text.usage.outputTokens === 150 && text.usage.totalTokens === 3350, 'tokens 3200 in / 150 out / 3350 total');
  expect(near(text?.cost?.total, (3200 * 0.1 + 150 * 0.4) / 1e6), `cost $${text?.cost?.total} = 3200×0.1 + 150×0.4 per M`);
  expect(
    String(text?.who?.companyId) === String(companyId) && text.who.phone === OWNER && text.who.role === 'OWNER' && !!text.who.messageLogId && !!text.who.userId,
    'who: company, phone, role, user, message',
  );
  expect(text?.company && text.company.length > 0, `company name shown (${text?.company})`);

  console.log('Voice note → Gemini');
  expect(voice?.provider === 'gemini' && voice.inputKind === 'voice' && voice.status === 'ok', 'gemini, voice, ok');
  expect(
    voice?.usage?.inputByType?.audio === 768 && voice.usage.inputByType.text === 3350 && voice.usage.thinkingTokens === 512,
    'audio 768, text 3350, thinking 512',
  );
  expect(near(voice?.cost?.total, 0.003518), `cost $${voice?.cost?.total} (expected 0.003518)`);
  expect(near(voice?.cost?.totalInr, 0.299, 0.0001), `cost ₹${voice?.cost?.totalInr} (expected 0.299)`);
  expect(voice?.input?.media?.[0]?.kind === 'audio' && !!voice.input.media[0].mediaId, 'voice note media id kept');

  console.log('Gateway failure → fallback to Gemini');
  expect(
    failed?.status === 'error' && failed.provider === 'gateway' && failed.attempt === 1 && failed.httpStatus === 500 && /exploded/.test(failed.error),
    'failed call saved with error and HTTP 500',
  );
  expect(fallback?.provider === 'gemini' && fallback.attempt === 2 && fallback.status === 'ok', 'fallback call saved as attempt 2');

  console.log('Detail and storage size');
  const d = await j(`/admin/ai-calls/${voice._id}`, {}, admin);
  expect((d.systemPrompt ?? '').length > 5000, `system prompt available by version (${(d.systemPrompt ?? '').length} chars)`);
  expect(d.input?.userPrompt?.includes('voice note'), 'user prompt stored');
  expect(JSON.parse(d.output?.text ?? '{}').intent === 'HELP' && d.output.parsed?.intent === 'HELP', 'output text and parsed answer stored');
  const rawSize = JSON.stringify(d.raw).length;
  expect(
    rawSize < 6000 && JSON.stringify(d.raw).includes('base64 omitted') && JSON.stringify(d.raw).includes('see llm_prompts'),
    `raw request has no media or system prompt (${rawSize} bytes)`,
  );
  expect(d.raw?.response?.usageMetadata?.totalTokenCount === 4816, 'raw response kept');

  console.log('Summary');
  const s = await j('/admin/ai-usage?days=30', {}, admin);
  expect(s.period.calls === 4 && s.period.errors === 1, `period: ${s.period.calls} calls, ${s.period.errors} error`);
  expect(near(s.today.costUsd, text.cost.total + voice.cost.total + fallback.cost.total), `today $${s.today.costUsd.toFixed(6)} = sum of calls`);
  expect(s.byKind.some((k) => k.kind === 'voice' && k.calls === 1) && s.byModel.length === 2, 'by kind and by model');
  expect(s.byCompany.length === 1 && String(s.byCompany[0].companyId) === String(companyId), 'by company');
  expect(s.byDay.length === 1 && s.top[0]?.provider === 'gemini', 'by day; most expensive call first');
  expect((await fetch(`${API}/admin/ai-usage`)).status === 401, 'AI usage needs the admin login');
} catch (e) {
  failures++;
  console.log(`   ✘ ERROR: ${e.stack ?? e}`);
}
console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
await done(failures ? 1 : 0);
