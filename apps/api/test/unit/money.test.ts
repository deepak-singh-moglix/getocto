// AI cost, equipment rent and report periods: numbers that end up in front of the owner.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { costOf, ratesFor } from '../../src/ai/llm-audit.service.impl';
import { periodRange } from '../../src/flows/query.flow';
import { rentAccrued, rentDays } from '../../src/flows/site-ops.flow';
import type { LlmUsage } from '../../src/schemas';

const usage = (u: Partial<LlmUsage> & { text?: number; audio?: number; image?: number }): LlmUsage => ({
  inputTokens: (u.text ?? 0) + (u.audio ?? 0) + (u.image ?? 0),
  inputByType: { text: u.text ?? 0, audio: u.audio ?? 0, image: u.image ?? 0 },
  cachedTokens: u.cachedTokens ?? 0,
  outputTokens: u.outputTokens ?? 0,
  thinkingTokens: u.thinkingTokens ?? 0,
  totalTokens: 0,
});

describe('AI call cost (default Gemini rates: $0.30 in, $1.00 audio, $0.03 cached, $2.50 out per million; ₹85/$)', () => {
  const gemini = ratesFor('gemini');
  test('1M text in + 1M out = $2.80 = ₹238', () => {
    const c = costOf(usage({ text: 1e6, outputTokens: 1e6 }), gemini);
    assert.equal(c.total, 2.8);
    assert.equal(c.totalInr, 238);
    assert.equal(c.priced, true);
  });
  test('cached input is billed at the cached rate', () => assert.equal(costOf(usage({ text: 1e6, cachedTokens: 5e5 }), gemini).input, 0.165));
  test('voice notes are billed at the audio rate', () => assert.equal(costOf(usage({ audio: 1e6 }), gemini).input, 1));
  test('thinking is billed as output', () => assert.equal(costOf(usage({ thinkingTokens: 1e6 }), gemini).output, 2.5));
  test('the gateway has no price until one is set: ₹0 and marked unpriced', () => {
    const c = costOf(usage({ text: 1e6, outputTokens: 1e6 }), ratesFor('gateway'));
    assert.equal(c.total, 0);
    assert.equal(c.priced, false);
  });
});

describe('equipment rent', () => {
  const r = { startedAt: new Date('2026-12-01T10:00:00Z'), returnedAt: null, qty: 120, ratePerDay: 5 };
  test('a started day counts as a full day', () => assert.equal(rentDays(r, new Date('2026-12-03T09:00:00Z')), 2));
  test('at least one day, even if returned at once', () => assert.equal(rentDays({ ...r, returnedAt: new Date('2026-12-01T10:05:00Z') }), 1));
  test('rent stops when returned', () => assert.equal(rentDays({ ...r, returnedAt: new Date('2026-12-05T10:00:00Z') }, new Date('2027-01-01')), 4));
  test('"120 plates × 24 days × ₹5" = ₹14,400', () => assert.equal(rentAccrued(r, new Date('2026-12-25T10:00:00Z')), 14_400));
  test('no quantity counts as one item', () => assert.equal(rentAccrued({ ...r, qty: 0 }, new Date('2026-12-02T10:00:00Z')), 5));
});

describe('report periods (IST)', () => {
  const sunday = new Date('2026-12-13T12:00:00Z'); // Sunday 13 Dec, 5:30 PM IST
  const iso = (p: Parameters<typeof periodRange>[0], now = sunday) => {
    const r = periodRange(p, now);
    return [r.from?.toISOString() ?? null, r.to?.toISOString() ?? null];
  };
  test('today', () => assert.deepEqual(iso('TODAY'), ['2026-12-12T18:30:00.000Z', '2026-12-13T18:30:00.000Z']));
  test('yesterday', () => assert.deepEqual(iso('YESTERDAY'), ['2026-12-11T18:30:00.000Z', '2026-12-12T18:30:00.000Z']));
  test('this week starts Monday', () => assert.deepEqual(iso('WEEK'), ['2026-12-06T18:30:00.000Z', null]));
  test('last week is Monday to Monday', () => assert.deepEqual(iso('LAST_WEEK'), ['2026-11-29T18:30:00.000Z', '2026-12-06T18:30:00.000Z']));
  test('this month', () => assert.deepEqual(iso('MONTH'), ['2026-11-30T18:30:00.000Z', null]));
  test('last month', () => assert.deepEqual(iso('LAST_MONTH'), ['2026-10-31T18:30:00.000Z', '2026-11-30T18:30:00.000Z']));
  test('in January, last month is December of the year before', () =>
    assert.deepEqual(iso('LAST_MONTH', new Date('2027-01-05T06:00:00Z')), ['2026-11-30T18:30:00.000Z', '2026-12-31T18:30:00.000Z']));
  test('Sunday 8 PM UTC is already Monday in India: a new week', () =>
    assert.deepEqual(iso('WEEK', new Date('2026-12-13T20:00:00Z')), ['2026-12-13T18:30:00.000Z', null]));
  test('all time has no bounds', () => assert.deepEqual(iso('ALL'), [null, null]));
});
