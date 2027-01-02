// Real chat, 2 Jan: "600 l diesel" was saved as 600 ltr used, and the stock read -600 / -1000.
// A bare quantity now asks [Aaya] / [Laga]; "aaya" is a delivery; use past what arrived shows "?".
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { StockFlow, stockMessage } from '../../src/flows/stock.flow';

function setup(level: number | null) {
  const replies: any[] = [];
  const used: any[] = [];
  const received: any[] = [];
  const awaiting: any[] = [];
  const site = { id: 's1', name: 'Techzone 4' };
  const flow = new StockFlow(
    {
      recordUse: async (_c: string, siteId: string, _u: string, items: any[]) => (
        used.push({ siteId, items }),
        { batchId: 'b1', lines: [{ key: 'diesel', material: 'Diesel', qty: items[0].qty, unit: 'ltr' }] }
      ),
      levels: async () => (level == null ? [] : [{ key: 'diesel', material: 'Diesel', unit: 'ltr', qty: level, perDay: null, daysLeft: null }]),
    } as any,
    {} as any,
    {} as any,
    { resolve: async () => ({ site }) } as any,
    { setAwaiting: async (_p: string, type: any, data: any) => awaiting.push({ type, data }) } as any,
    {} as any,
    { receive: async (_t: any, interp: any, siteId: string) => received.push({ interp, siteId }) } as any,
  );
  const turn = (text: string, state: any = {}) =>
    ({
      msg: { text },
      user: { id: 'u1', phone: '91' },
      company: { id: 'c1' },
      sites: [site],
      lang: 'hinglish',
      state,
      reply: async (m: any) => replies.push(m),
    }) as any;
  const diesel = (qty: number) => ({ intent: 'STOCK_USED', confidence: 0.9, material: { items: [{ material: 'Diesel', qty, unit: 'ltr' }] } }) as any;
  return { flow, turn, diesel, replies, used, received, awaiting };
}

describe('"600 l diesel": arrived or used?', () => {
  test('a bare quantity saves nothing and asks', async () => {
    const s = setup(null);
    await s.flow.used(s.turn('600 l diesel'), s.diesel(600));
    assert.equal(s.used.length, 0);
    assert.match(s.replies[0].text, /aaya\* ya \*laga/);
    assert.deepEqual(
      s.replies[0].buttons.map((b: any) => b.id),
      ['stock_dir:in', 'stock_dir:out'],
    );
    assert.equal(s.awaiting[0].type, 'STOCK_DIR');
  });
  test('[Laga] saves the use on the asked site', async () => {
    const s = setup(400);
    const a = { type: 'STOCK_DIR', data: { siteId: 's1', items: [{ material: 'Diesel', qty: 600, unit: 'ltr' }] } };
    await s.flow.routes().buttons!.stock_dir(s.turn('', { awaiting: a }), ['out'], {} as any);
    assert.equal(s.used[0].siteId, 's1');
    assert.match(s.replies[0].text, /Diesel 600 ltr → bacha 400 ltr/);
  });
  test('[Aaya] makes it a delivery', async () => {
    const s = setup(null);
    const a = { type: 'STOCK_DIR', data: { siteId: 's1', items: [{ material: 'Diesel', qty: 600, unit: 'ltr' }] } };
    await s.flow.routes().buttons!.stock_dir(s.turn('', { awaiting: a }), ['in'], {} as any);
    assert.equal(s.used.length, 0);
    assert.equal(s.received[0].interp.intent, 'MATERIAL_RECEIPT');
    assert.equal(s.received[0].interp.material.items[0].qty, 600);
    assert.equal(s.received[0].siteId, 's1');
  });
  test('typing "laga" instead of tapping works', async () => {
    const s = setup(400);
    const a = { type: 'STOCK_DIR', data: { siteId: 's1', items: [{ material: 'Diesel', qty: 600, unit: 'ltr' }] } };
    assert.equal(await s.flow.routes().replies!.STOCK_DIR!(s.turn('laga', { awaiting: a }), a as any, { text: 'laga' } as any), true);
    assert.equal(s.used.length, 1);
  });
  test('a tap after the question expired says so', async () => {
    const s = setup(null);
    await s.flow.routes().buttons!.stock_dir(s.turn(''), ['out'], {} as any);
    assert.equal(s.used.length, 0);
    assert.match(s.replies[0], /purana ho gaya/);
  });
  test('"1000 ltr diesel aaya" is a delivery even if read as use', async () => {
    const s = setup(null);
    await s.flow.used(s.turn('1000 ltr diesel aaya'), s.diesel(1000));
    assert.equal(s.used.length, 0);
    assert.equal(s.received[0].interp.intent, 'MATERIAL_RECEIPT');
  });
  for (const text of ['aaj 400 litre diesel khrch hua', 'JCB mein 20 litre diesel dala', '10 Ltr Diesel issue'])
    test(`"${text}" is saved as used`, async () => {
      const s = setup(100);
      await s.flow.used(s.turn(text), s.diesel(20));
      assert.equal(s.used.length, 1);
    });
});

describe('no minus numbers', () => {
  test('use past what arrived: "bacha: pata nahi" and how to add it', async () => {
    const s = setup(-1000);
    await s.flow.used(s.turn('aaj 400 litre diesel khrch hua'), s.diesel(400));
    const text = s.replies[0].text;
    assert.doesNotMatch(text, /-\d/);
    assert.match(text, /Diesel 400 ltr likha · bacha: pata nahi/);
    assert.match(text, /"100 ltr diesel aaya"/);
  });
  test('the stock list shows ? instead of -600', () => {
    const m: any = stockMessage('Techzone 4', [{ key: 'diesel', material: 'Diesel', unit: 'ltr', qty: -600, perDay: 600, daysLeft: null }] as any);
    assert.doesNotMatch(m.text, /-600/);
    assert.match(m.text, /\? ltr/);
    assert.match(m.text, /aaya hua maal likha nahi/);
  });
});
