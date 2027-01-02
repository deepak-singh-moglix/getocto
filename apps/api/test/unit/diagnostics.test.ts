// Admin Errors page and "Copy bug report": reading the log files, grouping problems, the report text.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, test } from 'node:test';
import { cleanLine, dayFile, istDays, isNoise, maskPhones, parseLine, problemKey, readLines } from '../../src/common/log-files';
import { showArgs } from '../../src/common/instrument';
import { safeUrl } from '../../src/common/logger';
import { groupLines, messageLine, reportText } from '../../src/platform/diagnostics.service.impl';

const RID = 'octo-wa-OyIeJjNGm5_rX32x4kWV4';
const LINES = [
  `2027-01-02 15:02:31.100 [info] [${RID}]: [Turn] turn: START - from: 919953321856 - channel: whatsapp - type: text - text: "600 l diesel"`,
  `2027-01-02 15:02:32.200 [warn] [${RID}]: [GeminiEngine] gemini failed, trying next: timeout after 9001ms`,
  `2027-01-02 15:04:10.000 [warn] [octo-wa-AAAAAAAAAAAAAAAAAAAAA]: [GeminiEngine] gemini failed, trying next: timeout after 9120ms`,
  `2027-01-02 15:05:00.000 [error] [-]: [Scheduler] haazri prompt failed for 919953321856: Cannot read properties of undefined`,
  `    at Scheduler.haazri (scheduler.js:10:5)`,
  `    at async Promise.all (index 0)`,
  `2027-01-02 15:06:00.000 [warn] [octo-api-BBBBBBBBBBBBBBBBBBBBB]: [Http] method: GET /api/admin/info: COMPLETED - status: 401 - total_time: 2.66ms`,
];

describe('log lines', () => {
  test('a line splits into time, level, request, part of the app and message', () => {
    assert.deepEqual(parseLine(LINES[1]), {
      at: '2027-01-02 15:02:32.200',
      level: 'warn',
      rid: RID,
      context: 'GeminiEngine',
      message: 'gemini failed, trying next: timeout after 9001ms',
    });
    assert.equal(parseLine(LINES[3])!.rid, null);
    assert.equal(parseLine('    at Scheduler.haazri'), null);
  });
  test('the same problem with other numbers and ids is one key', () => {
    assert.equal(problemKey(parseLine(LINES[1])!), problemKey(parseLine(LINES[2])!));
    assert.notEqual(problemKey(parseLine(LINES[1])!), problemKey(parseLine(LINES[3])!));
  });
  test('a 4xx HTTP answer is noise', () => assert.ok(isNoise(parseLine(LINES[6])!)));
  test('phones keep their last 4 digits; amounts stay', () => {
    assert.equal(maskPhones('from: 919953321856 paid 20000'), 'from: …1856 paid 20000');
    assert.equal(maskPhones('+917383050192'), '…0192');
  });
  test('IST days, oldest first', () => assert.deepEqual(istDays(2, Date.parse('2027-01-02T20:00:00Z')), ['2027-01-02', '2027-01-03']));
});

describe('reading a log file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'octo-logs-'));
  writeFileSync(join(dir, 'error-2027-01-02.log'), LINES.join('\n') + '\n');
  writeFileSync(join(dir, 'error-2027-01-01.log.gz'), gzipSync(LINES[1] + '\n'));
  test('plain and gzipped days are found', () => {
    assert.match(dayFile(dir, 'error', '2027-01-02')!, /error-2027-01-02\.log$/);
    assert.match(dayFile(dir, 'error', '2027-01-01')!, /\.log\.gz$/);
    assert.equal(dayFile(dir, 'error', '2026-12-31'), null);
  });
  test('a stack stays with its line', async () => {
    const lines = await readLines(dayFile(dir, 'error', '2027-01-02')!, (l) => l.level === 'error');
    assert.equal(lines.length, 1);
    assert.deepEqual(lines[0].more, ['    at Scheduler.haazri (scheduler.js:10:5)', '    at async Promise.all (index 0)']);
  });
  test('a gzipped day reads too', async () => assert.equal((await readLines(dayFile(dir, 'error', '2027-01-01')!, () => true)).length, 1));

  test('problems are grouped: errors first, then the latest warning', async () => {
    const lines = await readLines(dayFile(dir, 'error', '2027-01-02')!, (l) => l.level !== 'info' && !isNoise(l));
    const g = groupLines(lines);
    assert.equal(g.length, 2);
    assert.equal(g[0].level, 'error');
    assert.match(g[0].message, /for …1856:/);
    assert.equal(g[1].count, 2);
    assert.equal(g[1].lastAt, '2027-01-02 15:04:10.000');
    assert.equal(g[1].firstAt, '2027-01-02 15:02:32.200');
    assert.deepEqual(g[1].rids, ['octo-wa-AAAAAAAAAAAAAAAAAAAAA', RID]);
  });
});

describe('bug report text', () => {
  const at = new Date('2027-01-02T09:32:31Z');
  const msg = { id: 'm1', phone: '919953321856', direction: 'in', channel: 'whatsapp', type: 'text', text: '600 l diesel', createdAt: at } as any;
  const reply = {
    direction: 'out',
    type: 'buttons',
    text: '📉 *Kharch likha* · Techzone 4',
    payload: { buttons: [{ title: '↩️ Undo' }, { title: '📦 Stock dekhein' }] },
    createdAt: new Date(at.getTime() + 2000),
  } as any;
  test('a reply shows its buttons', () =>
    assert.equal(messageLine(reply), '15:02:33 OCTO: 📉 *Kharch likha* · Techzone 4\n      [↩️ Undo | 📦 Stock dekhein]'));
  test('the report has the message, replies, trace, chat before and log lines', () => {
    const trace = {
      status: 'ok',
      totalMs: 2300,
      replies: 1,
      who: { name: 'Deepak', role: 'OWNER' },
      steps: [{ at: 900, name: 'AI: gemini', detail: 'intent STOCK_USED', ms: 880, ok: true }],
    } as any;
    const text = maskPhones(
      reportText({
        msg,
        trace,
        before: [{ direction: 'out', type: 'text', text: 'Menu', createdAt: new Date(at.getTime() - 60_000) } as any],
        after: [reply],
        rid: RID,
        lines: [{ ...parseLine(LINES[1])!, more: [] }],
        company: 'Moglix',
      }),
    );
    assert.match(text, /^OCTO bug report · 2027-01-02 15:02:31 IST/);
    assert.match(text, /Chat: …1856 · whatsapp · Deepak \(OWNER\) · Moglix/);
    assert.match(text, /15:02:31 USER: 600 l diesel/);
    assert.match(text, /\+900ms AI: gemini \(880ms\) · intent STOCK_USED/);
    assert.match(text, /15:01:31 OCTO: Menu/);
    assert.match(text, /\[warn\] \[GeminiEngine\] gemini failed/);
    assert.doesNotMatch(text, /9953321856/);
  });
  test('no trace and no log lines say so', () => {
    const text = reportText({ msg, trace: null, before: [], after: [], rid: null, lines: [] });
    assert.match(text, /Trace: none/);
    assert.match(text, /OCTO replied\n\(nothing\)/);
    assert.match(text, /none found/);
  });
});

describe('what the logs and pages never show', () => {
  const TOKEN = 'eyJrIjoiZGFzaCIsInAiOiI5MTk2NDM1NzE1OTEiLCJleHAiOjE3OTg3MDgyNDYxMDV9.9mJqw0ck75by7bbsPI8XR_nHE0LTp8MYpRIPNAY1RUg';
  test('a dashboard link token is not logged as an argument', () => {
    assert.equal(showArgs('DashboardService.magic', [TOKEN]), '[redacted]');
    assert.doesNotMatch(showArgs('Anything.else', [{ note: `link ${TOKEN}` }]), /eyJ/);
  });
  test('share and khata links are not logged', () => {
    assert.equal(showArgs('SharingService.open', ['AbCdEfGhIjKlMnOpQrStUvWx', 'ua', 'GET']), '[redacted], "ua", "GET"');
    assert.equal(safeUrl('/api/s/AbCdEfGhIjKlMnOpQrStUvWx'), '/api/s/[redacted]');
  });
  test('lines already in the log are cleaned on the page', () => {
    const s = cleanLine(`method: DashboardService.magic: FAILED - args: ("${TOKEN}") - from 919643571591 GET /api/s/AbCdEfGhIjKlMnOpQrStUvWx`);
    assert.doesNotMatch(s, /eyJ|AbCdEf|9643571591/);
    assert.match(s, /\[redacted\].*…1591.*\/api\/s\/\[redacted\]/);
  });
  test('the same webhook warning for two messages is one problem', () => {
    const a = parseLine(
      '2027-01-02 13:33:00.000 [warn] [-]: [WhatsAppAdapter] webhook message wamid.HBgMOTE3MzgzMDUwMTkyFQIAEhggQTUyQ0ZCNzE3NjE5RjA2Mzc4REFFQ0Y3ODEyMkZGQ0YA: type unsupported',
    )!;
    const b = parseLine(
      '2027-01-01 18:05:00.000 [warn] [-]: [WhatsAppAdapter] webhook message wamid.HBgMOTE4NzA4MTk5MTEyFQIAEhggQUNBMkZEQThBQ0RFNUE4NDY5QkVGNjRDOEI4RDU0QUYA: type unsupported',
    )!;
    const c = parseLine(
      '2027-01-01 18:05:00.000 [warn] [-]: [WhatsAppAdapter] webhook message wamid.HBgMOTE4NzA4MTk5MTEyFQIAEhggQUM4MTNBMjM2NTNBQzIzMzFBNkFGRjQxRjU5QTZGNzUA: type video',
    )!;
    assert.equal(problemKey(a), problemKey(b));
    assert.notEqual(problemKey(a), problemKey(c));
  });
});
