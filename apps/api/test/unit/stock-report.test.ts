// Real chat, 2 Jan 2027: "Diesel issue report" and "Diesel consumption report" got the rupees spent on
// fuel (Rs. 2,99,730, 6 entries). The site wanted litres: 500 arrived, 20 + 20 used, 460 left.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AiServiceImpl } from '../../src/ai/ai.service.impl';
import { HeuristicEngine } from '../../src/ai/heuristic.engine';
import { stockReportAsk } from '../../src/ai/heuristic.stock';
import { TraceServiceImpl } from '../../src/core/trace.service.impl';
import { historyMessage } from '../../src/flows/stock.report';
import { moveHistory } from '../../src/flows/stock.service.impl';

const ctx = { role: 'SUPERVISOR' as const, sites: ['Endura Sec 6'], engineers: [], dealers: [], today: '2027-01-02' };
const diesel = (dateKey: string, qty: number, kind: 'IN' | 'USED' | 'OPENING') =>
  ({ key: 'diesel', material: 'Diesel', unit: 'ltr', dateKey, qty, kind }) as any;

describe('which messages ask for a use report', () => {
  for (const t of ['Diesel issue report', 'Diesel consumption report', 'kitne litre diesel use hua', 'cement usage', 'diesel issue'])
    test(`"${t}" asks for the material's use`, () => assert.equal(stockReportAsk(t)?.intent, 'STOCK'));
  for (const t of ['diesel ka kharcha is hafte', '10 ltr diesel issue', 'diesel pe kitna paisa gaya', 'diesel cost report', 'JCB issue hai'])
    test(`"${t}" does not`, () => assert.equal(stockReportAsk(t), null));
});

describe('the model reads it as rupees', () => {
  const ai = (intent: string) => {
    const a = new AiServiceImpl({ record() {} } as any, new TraceServiceImpl({ create: async () => {} } as any));
    (a as any).gemini = { name: 'fake', interpret: async () => ({ intent, confidence: 0.85, query: { name: null, category: 'FUEL', item: 'Diesel' } }) };
    return a;
  };
  test('"Diesel issue report" as EXPENSE_TOTAL becomes a diesel stock report', async () => {
    const r = await ai('EXPENSE_TOTAL').interpret({ text: 'Diesel issue report' }, ctx);
    assert.equal(r.intent, 'STOCK');
    assert.equal(r.query?.material, 'Diesel');
  });
  test('"diesel ka kharcha is hafte" stays rupees', async () => {
    assert.equal((await ai('EXPENSE_TOTAL').interpret({ text: 'diesel ka kharcha is hafte' }, ctx)).intent, 'EXPENSE_TOTAL');
  });
  test('the rules alone read it as stock too', async () => {
    const r = await new HeuristicEngine().interpret({ text: 'Diesel consumption report' }, ctx as any);
    assert.equal(r.intent, 'STOCK');
  });
});

describe('the litres report', () => {
  test('arrived and used per day, totals and left', () => {
    const h = moveHistory([diesel('2027-01-02', 500, 'IN'), diesel('2027-01-02', 20, 'USED'), diesel('2027-01-02', 20, 'USED')], 'diesel')!;
    assert.deepEqual(h.days, [{ dateKey: '2027-01-02', in: 500, used: 40 }]);
    assert.equal(h.left, 460);
    const text = (historyMessage('Endura Sec 6', h) as any).text;
    assert.match(text, /Diesel hisaab\* · Endura Sec 6/);
    assert.match(text, /02 Jan +500 +40/);
    assert.match(text, /Kul aaya \*500 ltr\* · kul laga \*40 ltr\*/);
    assert.match(text, /Bacha: \*460 ltr\*/);
    assert.doesNotMatch(text, /Rs\./);
  });
  test('the count starts at the latest opening', () => {
    const h = moveHistory([diesel('2026-12-20', 300, 'IN'), diesel('2026-12-28', 100, 'OPENING'), diesel('2026-12-30', 30, 'USED')], 'diesel')!;
    assert.deepEqual(h.days, [{ dateKey: '2026-12-30', in: 0, used: 30 }]);
    assert.equal(h.left, 70);
    assert.match((historyMessage('S', h) as any).text, /Opening 100 ltr \(28 Dec\)/);
  });
  test('use with no arrival logged says "pata nahi", not a minus', () => {
    const text = (historyMessage('S', moveHistory([diesel('2027-01-02', 10, 'USED')], 'diesel')!) as any).text;
    assert.match(text, /Bacha: pata nahi/);
    assert.doesNotMatch(text, /-10/);
  });
  test('a material the site never had gives null (the plain "no stock" reply)', () => {
    assert.equal(moveHistory([diesel('2027-01-02', 10, 'USED')], 'cement'), null);
  });
  test('English', () => {
    const h = moveHistory([diesel('2027-01-02', 500, 'IN'), diesel('2027-01-02', 40, 'USED')], 'diesel')!;
    assert.match((historyMessage('S', h, 'en') as any).text, /Total in \*500 ltr\* · total used \*40 ltr\*\nLeft: \*460 ltr\*/);
  });
});
