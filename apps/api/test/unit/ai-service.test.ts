// AiService: commands the rules answer before any model, and material names made consistent.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AiServiceImpl, tidyItems } from '../../src/ai/ai.service.impl';
import { GREETING_RE } from '../../src/ai/heuristic.engine';
import { TraceServiceImpl } from '../../src/core/trace.service.impl';

const ctx = { role: 'SUPERVISOR' as const, sites: ['Jhatikara'], engineers: [], dealers: [], today: '2026-12-21' };

describe('GREETING_RE', () => {
  for (const t of ['menu', 'Menu', ' hi ', 'Hello!', 'help', 'namaste', '?']) test(`"${t}" is a greeting`, () => assert.ok(GREETING_RE.test(t)));
  for (const t of ['menu dikhao dashboard', 'hi 500 chai', 'dashboard']) test(`"${t}" is not`, () => assert.ok(!GREETING_RE.test(t)));
});

describe('AiService.interpret', () => {
  test('"menu" is answered by the rules and noted in the trace', async () => {
    const saved: any[] = [];
    const trace = new TraceServiceImpl({ create: async (d: any) => saved.push(d) } as any);
    const ai = new AiServiceImpl({ record() {} } as any, trace);
    const r = await trace.begin({ phone: '91', channel: 'web', kind: 'text', text: 'menu' }, async () => {
      const out = await ai.interpret({ text: 'menu' }, ctx);
      await trace.end();
      return out;
    });
    assert.equal(r.intent, 'HELP');
    assert.ok(saved[0].steps.some((s: any) => s.name === 'Rules: menu / greeting'));
  });
});

describe('tidyItems', () => {
  test('capitalises the first letter only', () => {
    const r = tidyItems({ intent: 'TRANSFER', confidence: 1, material: { items: [{ material: 'cement', qty: 40 }, { material: 'TMT sariya' }] } } as any);
    assert.deepEqual(
      r.material!.items.map((i) => i.material),
      ['Cement', 'TMT sariya'],
    );
  });
  test('leaves other answers alone', () => {
    const r = { intent: 'HELP', confidence: 1 } as any;
    assert.equal(tidyItems(r), r);
  });
});

describe('AiService guard', () => {
  test('a model reading "cement kitna laga?" as usage gets the material total instead', async () => {
    const ai = new AiServiceImpl({ record() {} } as any, new TraceServiceImpl({ create: async () => {} } as any));
    (ai as any).gemini = { name: 'fake', interpret: async () => ({ intent: 'STOCK_USED', confidence: 0.9, material: { items: [{ material: 'cement' }] } }) };
    const r = await ai.interpret({ text: 'Jhatikara mein ab tak cement kitna laga?' }, { ...ctx, role: 'OWNER', sites: ['Jhatikara', 'Sector 57'] });
    assert.equal(r.intent, 'MATERIAL_TOTAL');
  });

  test('"aaj 20 bori cement laga" stays a usage report', async () => {
    const ai = new AiServiceImpl({ record() {} } as any, new TraceServiceImpl({ create: async () => {} } as any));
    (ai as any).gemini = {
      name: 'fake',
      interpret: async () => ({ intent: 'STOCK_USED', confidence: 0.9, material: { items: [{ material: 'cement', qty: 20 }] } }),
    };
    assert.equal((await ai.interpret({ text: 'aaj 20 bori cement laga' }, ctx)).intent, 'STOCK_USED');
  });
});

describe('a model that only chats about a plain ask', () => {
  const chatty = (reply: string) => {
    const ai = new AiServiceImpl({ record() {} } as any, new TraceServiceImpl({ create: async () => {} } as any));
    (ai as any).gemini = { name: 'fake', interpret: async () => ({ intent: 'HELP', confidence: 0.8, reply }) };
    return ai;
  };
  // Real chat, 2 Jan: "Stock Register" got "Sir, stock register ki photo bhejiye, main usko save kar lunga."
  test('"Stock Register" shows the stock', async () => {
    const r = await chatty('Sir, stock register ki photo bhejiye, main usko save kar lunga.').interpret({ text: 'Stock Register' }, ctx);
    assert.equal(r.intent, 'STOCK');
  });
  test('"Malik summary dedo" sends the report', async () => {
    assert.equal((await chatty('Ji').interpret({ text: 'Malik summary dedo' }, ctx)).intent, 'REPORT');
  });
  test('a real chat reply stays ("thank you")', async () => {
    assert.equal((await chatty('Welcome!').interpret({ text: 'thank you' }, ctx)).intent, 'HELP');
  });
  test('a write is never taken from the rules ("500 chai" stays with the model)', async () => {
    assert.equal((await chatty('Kya?').interpret({ text: '500 chai' }, ctx)).intent, 'HELP');
  });
});
