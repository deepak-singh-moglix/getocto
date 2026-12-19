// Site budgets: lines, alert thresholds, run-out projection, and reading budget messages.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { HeuristicEngine } from '../../src/ai/heuristic.engine';
import { normalizeInterpretation } from '../../src/ai/openai-compat.engine';
import { budgetLines, crossings, isEmpty, project, withLine } from '../../src/flows/budget';
import { alertText } from '../../src/flows/budget.service.impl';
import { statusText } from '../../src/flows/budget.flow';
import type { SiteBudget } from '../../src/schemas';

const budget = (b: Partial<SiteBudget>): SiteBudget => ({ total: null, categories: [], alerted: [], updatedAt: null, ...b });

describe('budget lines', () => {
  const b = budget({ total: 5_000_000, categories: [{ category: 'MATERIAL', amount: 2_500_000 }] });
  const lines = budgetLines(b, { MATERIAL: 2_100_000, LABOUR: 1_600_000, PERSONAL: 900_000 });
  test('total first, then heads', () =>
    assert.deepEqual(
      lines.map((l) => l.key),
      ['TOTAL', 'MATERIAL'],
    ));
  test("the total counts every head except the engineer's personal spend", () => assert.equal(lines[0].spent, 3_700_000));
  test('left and whole percent used', () => assert.deepEqual([lines[0].left, lines[0].pct, lines[1].pct], [1_300_000, 74, 84]));
  test('over budget: negative left, percent past 100', () => {
    const [l] = budgetLines(budget({ total: 100_000 }), { LABOUR: 125_000 });
    assert.deepEqual([l.left, l.pct], [-25_000, 125]);
  });
  test('no budget, no lines', () => assert.deepEqual(budgetLines(null, { LABOUR: 5 }), []));
});

describe('alert thresholds', () => {
  const at = (pct: number, alerted: string[] = []) => crossings([{ key: 'TOTAL', label: 'Total', budget: 100, spent: pct, left: 100 - pct, pct }], alerted);
  test('below 80%: nothing', () => assert.deepEqual(at(79).fresh, []));
  test('80% alerts once', () => {
    assert.deepEqual(
      at(80).fresh.map((f) => f.level),
      [80],
    );
    assert.deepEqual(at(85, ['TOTAL:80']).fresh, []);
  });
  test('jumping straight past 100% sends one alert, not two', () =>
    assert.deepEqual(
      at(130).fresh.map((f) => f.level),
      [100],
    ));
  test('100% after the 80% alert', () =>
    assert.deepEqual(
      at(101, ['TOTAL:80']).fresh.map((f) => f.level),
      [100],
    ));
  test('crossed keys let an undo re-arm the alert', () => assert.deepEqual(at(50, ['TOTAL:80']).crossed, []));
});

describe('run-out projection', () => {
  const now = new Date('2026-12-13T06:00:00Z');
  test('₹1,00,000 left at ₹10,000/day lasts 10 days', () =>
    assert.deepEqual(project(100_000, 300_000, 30, now), { perDay: 10_000, daysLeft: 10, runsOutOn: '2026-12-23' }));
  test('a part day counts as a day', () => assert.equal(project(100_001, 300_000, 30, now).daysLeft, 11));
  test('no recent spend: no run-out date', () => assert.deepEqual(project(100_000, 0, 30, now), { perDay: 0, daysLeft: null, runsOutOn: null }));
  test('already used up', () => assert.equal(project(-5, 300_000, 30, now).daysLeft, 0));
  test('a new site averages over its own days', () => assert.equal(project(100_000, 70_000, 7, now).perDay, 10_000));
  test('under 7 days of spend: speed shown, no run-out guess', () =>
    assert.deepEqual(project(100_000, 50_000, 5, now), { perDay: 10_000, daysLeft: null, runsOutOn: null }));
});

describe('changing a budget', () => {
  test('setting a head adds it and keeps the total', () => {
    const b = withLine(budget({ total: 5_000_000 }), 'MATERIAL', 800_000);
    assert.deepEqual([b.total, b.categories], [5_000_000, [{ category: 'MATERIAL', amount: 800_000 }]]);
  });
  test('changing a line forgets its earlier alerts only', () => {
    const b = withLine(budget({ total: 100, alerted: ['TOTAL:80', 'MATERIAL:80'] }), 'TOTAL', 200);
    assert.deepEqual(b.alerted, ['MATERIAL:80']);
  });
  test('0 removes a line; nothing left = no budget', () => assert.equal(isEmpty(withLine(budget({ total: 100 }), 'TOTAL', 0)), true));
});

describe('messages', () => {
  const line = { key: 'TOTAL' as const, label: 'Total', budget: 5_000_000, spent: 4_000_000, left: 1_000_000, pct: 80 };
  test('80% alert says what is left and when it runs out', () => {
    const t = alertText('Jhatikara', line, 80, { perDay: 100_000, daysLeft: 10, runsOutOn: '2026-12-23' });
    assert.match(t, /Budget 80%.*Jhatikara.*total budget 80% use ho gaya: Rs\. 40,00,000 \/ Rs\. 50,00,000, Rs\. 10,00,000 bacha/);
    assert.match(t, /Rs\. 1,00,000\/din.*~10 din.*23 Dec 2026/);
  });
  test('100% alert says how much over', () =>
    assert.match(
      alertText('Jhatikara', { ...line, label: 'Material', key: 'MATERIAL' as never, spent: 5_200_000, left: -200_000, pct: 104 }, 100, project(-1, 0, 30)),
      /Material budget Rs\. 50,00,000 paar.*Rs\. 2,00,000 zyada/,
    ));
  test('status lists each line with a warning mark', () => {
    const t = statusText('Jhatikara', {
      lines: [{ ...line, pct: 84, projection: { perDay: 50_000, daysLeft: 20, runsOutOn: '2027-01-02' } }],
      recentDays: 30,
      updatedAt: null,
    });
    assert.match(t, /⚠️ Total: Rs\. 40,00,000 \/ Rs\. 50,00,000 \(84%\) · Rs\. 10,00,000 bacha/);
    assert.match(t, /~20 din mein khatam/);
  });
});

describe('reading budget messages (offline reader)', () => {
  const read = (text: string) =>
    new HeuristicEngine().interpret({ text }, { role: 'OWNER', sites: ['Jhatikara', 'Sector 57'], engineers: ['Ramesh'], dealers: [], today: '2026-12-13' });
  for (const [text, intent, budget, site] of [
    ['Jhatikara ka budget 50 lakh', 'BUDGET_SET', { amount: 5_000_000, category: null, remove: false }, 'Jhatikara'],
    ['Sector 57 cement budget 8 lakh', 'BUDGET_SET', { amount: 800_000, category: 'MATERIAL', remove: false }, 'Sector 57'],
    ['labour budget 12 lakh kar do', 'BUDGET_SET', { amount: 1_200_000, category: 'LABOUR', remove: false }, null],
    ['material budget hatao', 'BUDGET_SET', { amount: null, category: 'MATERIAL', remove: true }, null],
    ['budget kitna bacha', 'BUDGET_STATUS', undefined, null],
    ['Jhatikara budget', 'BUDGET_STATUS', undefined, 'Jhatikara'],
    ['50 lakh budget me kitna bacha?', 'BUDGET_STATUS', undefined, null],
  ] as const) {
    test(`"${text}" → ${intent}`, async () => {
      const r = await read(text);
      assert.equal(r.intent, intent);
      if (budget) assert.deepEqual(r.budget, budget);
      assert.equal(r.siteName ?? null, site);
    });
  }
  test('model output is cleaned: bad head → null, amount to a whole number', () =>
    assert.deepEqual(normalizeInterpretation({ intent: 'BUDGET_SET', budget: { amount: '800000.4', category: 'CEMENT' } }, 'x').budget, {
      amount: 800_000,
      category: null,
      remove: false,
    }));
});
