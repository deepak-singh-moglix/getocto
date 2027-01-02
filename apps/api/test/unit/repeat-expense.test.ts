// Real chats, 31 Dec 2026: a supervisor sent one Rs. 3,100 expense five times ("abhi tak ka total 3100"),
// the AI replied "sara kharcha zero kar diya" without clearing anything, and Gemini 503s made voice
// notes go unheard. These tests pin the three fixes.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { ExpenseFlow } from '../../src/flows/expense.flow';
import { groupTotals } from '../../src/core/ledger.service.impl';
import { CANT_DO, claimsAction } from '../../src/ai/ai.service.impl';
import { GeminiEngine } from '../../src/ai/gemini.engine';
import { istTime } from '../../src/common/util';

const SITE = { id: 's1', name: 'Baily Square Patna' };
const ITEMS = [
  { category: 'LABOUR', item: 'Ply unloading', qty: null, unit: null, amount: 3000 },
  { category: 'MATERIAL', item: 'Lock', qty: 1, unit: 'nos', amount: 100 },
];

function setup(earlier: { groupId: string; total: number; items: string[]; at: Date }[] = []) {
  const sent: any[] = [];
  const recorded: any[] = [];
  const state: { awaiting: any } = { awaiting: null };
  const dir = {
    setAwaiting: async (_p: string, type: string | null, data?: any) => void (state.awaiting = type ? { type, data } : null),
    setLastAction: async () => undefined,
  };
  const ledger = {
    recentGroups: async (_c: string, _u: string, _s: string, since: Date) => earlier.filter((g) => g.at >= since),
    recordExpenses: async (p: any) => (recorded.push(p), `g${recorded.length}`),
    walletBalance: async () => ({ given: 0, spent: 3100, balance: -3100 }),
  };
  const sites = { resolve: async () => ({ site: SITE, how: 'only' }) };
  const guard = { checkRateSpike: async () => undefined, checkDuplicateImage: async () => undefined };
  const flow = new ExpenseFlow(dir as any, ledger as any, sites as any, guard as any, {} as any, {} as any, { readsImages: true } as any);
  const turn = (logId = 'm1') =>
    ({
      logId,
      lang: 'hinglish',
      msg: { text: '' },
      media: null,
      group: null,
      user: { id: 'u1', phone: '918700000000', role: 'SUPERVISOR' },
      company: { id: 'c1' },
      sites: [SITE],
      state,
      reply: async (m: unknown) => void sent.push(m),
    }) as any;
  const interp = (engine = 'gemini') => ({ intent: 'EXPENSE', engine, expense: { items: ITEMS, total: 3100, paidTo: null } }) as any;
  return { flow, turn, interp, sent, recorded, state };
}

describe('the same expense sent again', () => {
  // Half an hour ago: inside the 2-hour window for typed entries, outside the 15 minutes for a bill photo.
  const twoPm = new Date(Date.now() - 30 * 60_000);

  test('a first expense is saved at once', async () => {
    const s = setup();
    await s.flow.expense(s.turn(), s.interp());
    assert.equal(s.recorded.length, 1);
    assert.match(s.sent[0].text, /Saved Rs\. 3,100/);
  });

  test('the same total on the same site asks first and saves nothing', async () => {
    const s = setup([{ groupId: 'g0', total: 3100, items: ['Ply unloading', 'Lock'], at: twoPm }]);
    await s.flow.expense(s.turn('m2'), s.interp());
    assert.equal(s.recorded.length, 0);
    assert.ok(s.sent[0].text.includes(`Rs. 3,100 abhi ${istTime(twoPm)} par bhi save hua tha (Ply unloading, Lock)`));
    assert.deepEqual(
      s.sent[0].buttons.map((b: any) => b.id),
      ['repeat_exp:add:m2', 'repeat_exp:skip:m2'],
    );
    assert.equal(s.state.awaiting.type, 'EXPENSE_REPEAT');
  });

  test('"Naya kharcha" saves it, from the original message', async () => {
    const s = setup([{ groupId: 'g0', total: 3100, items: [], at: twoPm }]);
    await s.flow.expense(s.turn('m2'), s.interp());
    await s.flow.onRepeat(s.turn('tap'), 'add', 'm2');
    assert.equal(s.recorded.length, 1);
    assert.equal(s.recorded[0].sourceMessageId, 'm2');
    assert.equal(s.recorded[0].siteId, 's1');
    assert.equal(s.state.awaiting, null);
  });

  test('"Wahi hai" drops it', async () => {
    const s = setup([{ groupId: 'g0', total: 3100, items: [], at: twoPm }]);
    await s.flow.expense(s.turn('m2'), s.interp());
    await s.flow.onRepeat(s.turn('tap'), 'skip', 'm2');
    assert.equal(s.recorded.length, 0);
    assert.match(s.sent.at(-1), /dobara save nahi kiya/);
  });

  test("an older question's button saves nothing", async () => {
    const s = setup([{ groupId: 'g0', total: 3100, items: [], at: twoPm }]);
    await s.flow.expense(s.turn('m3'), s.interp());
    await s.flow.onRepeat(s.turn('tap'), 'add', 'm2');
    assert.equal(s.recorded.length, 0);
    assert.match(s.sent.at(-1), /purana/);
  });

  test('a different total is saved without asking', async () => {
    const s = setup([{ groupId: 'g0', total: 700, items: [], at: twoPm }]);
    await s.flow.expense(s.turn(), s.interp());
    assert.equal(s.recorded.length, 1);
  });

  test('a bill photo an hour later is saved, so the reused-photo check can alert the owner', async () => {
    const s = setup([{ groupId: 'g0', total: 3100, items: [], at: new Date(Date.now() - 60 * 60_000) }]);
    const t = { ...s.turn(), media: { id: 'img1', mimeType: 'image/jpeg' } };
    const flow = s.flow as any;
    flow.media = { setMeta: async () => undefined };
    await s.flow.expense(t, { ...s.interp(), ocrConfidence: 0.95 });
    assert.equal(s.recorded.length, 1);
  });

  test('a tap (khata payment) is never asked about', async () => {
    const s = setup([{ groupId: 'g0', total: 3100, items: [], at: twoPm }]);
    await s.flow.expense(s.turn(), s.interp('tap'));
    assert.equal(s.recorded.length, 1);
  });
});

describe('ledger groups summed', () => {
  test('lines of one group add up; newest group first', () => {
    const at = (m: number) => new Date(Date.UTC(2026, 11, 31, 8, m));
    const rows = [
      { groupId: 'b', amount: 700, item: 'Housekeeping', createdAt: at(30) },
      { groupId: 'a', amount: 3000, item: 'Ply unloading', createdAt: at(0) },
      { groupId: 'a', amount: 100, item: 'Lock', createdAt: at(0) },
    ];
    assert.deepEqual(
      groupTotals(rows as any).map((g) => [g.groupId, g.total, g.items.join('+')]),
      [
        ['b', 700, 'Housekeeping'],
        ['a', 3100, 'Ply unloading+Lock'],
      ],
    );
  });
});

describe('a model reply that claims an action', () => {
  for (const r of [
    'Theek hai, pichhla sara kharcha zero kar diya hai. Aap apna naya kharcha dobara bhej do.',
    'Theek hai bhai, aage se aapko message nahi karenge. Jab zaroorat ho toh bata dijiyega.',
    'Entry hata di hai.',
    "Done, I've deleted all entries for today.",
    "Okay, we won't message you again.",
  ])
    test(`caught: "${r.slice(0, 40)}"`, () => assert.ok(claimsAction(r)));
  for (const r of [
    'Main OCTO hoon, aapka WhatsApp bookkeeping assistant! Bataiye aaj kya entry karni hai?',
    'Koi baat nahi! Jab bhi zaroorat ho, aap yahan message kar sakte hain. 🙏',
    'Hello sir! Aap site ka kharcha, maal ki entry, ya haazri bhejiye, main sab hisaab rakh lunga.',
    "Bhai, aap 'Yes' bole. Aapko kya karna hai?",
    'Maaf kijiye, galat samjha. Aap kya poochna chahte the? Dobara likh dein.',
  ])
    test(`kept: "${r.slice(0, 40)}"`, () => assert.ok(!claimsAction(r)));
  test('the replacement itself claims nothing', () => {
    assert.ok(!claimsAction(CANT_DO.hinglish));
    assert.ok(!claimsAction(CANT_DO.en));
  });
});

describe('Gemini busy', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => void (globalThis.fetch = realFetch));
  const ok = { candidates: [{ content: { parts: [{ text: '{"intent":"HELP","confidence":1}' }] }, finishReason: 'STOP' }] };
  const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as any;
  const engine = () => new GeminiEngine({ apiKey: 'k', model: 'm', timeoutMs: 5000, retryDelaysMs: [0, 0] });

  test('a 503 is tried again, and the next answer is used', async () => {
    const calls: number[] = [];
    const replies = [answer(503, { error: { message: 'high demand' } }), answer(200, ok)];
    globalThis.fetch = (async () => (calls.push(1), replies.shift())) as any;
    assert.equal(await engine().ask('s', 'u'), '{"intent":"HELP","confidence":1}');
    assert.equal(calls.length, 2);
  });

  test('three busy answers give up with the error', async () => {
    let calls = 0;
    globalThis.fetch = (async () => (calls++, answer(503, { error: { message: 'high demand' } }))) as any;
    await assert.rejects(engine().ask('s', 'u'), /Gemini 503/);
    assert.equal(calls, 3);
  });

  test('a 400 is not tried again', async () => {
    let calls = 0;
    globalThis.fetch = (async () => (calls++, answer(400, { error: { message: 'bad request' } }))) as any;
    await assert.rejects(engine().ask('s', 'u'), /Gemini 400/);
    assert.equal(calls, 1);
  });
});

// Real chat, 2 Jan 2027: one Rs. 49,955 diesel bill sent 6 times within a minute was saved 6 times.
describe('the same bill photo sent again within minutes', () => {
  const photo = (s: ReturnType<typeof setup>, id: string) => {
    (s.flow as any).media = { setMeta: async () => undefined, get: async () => null };
    return { ...s.turn(`m-${id}`), media: { id, mimeType: 'image/jpeg' } };
  };
  test('asks "naya ya wahi" and saves nothing', async () => {
    const s = setup([{ groupId: 'g0', total: 3100, items: ['Ply unloading'], at: new Date(Date.now() - 60_000) }]);
    await s.flow.expense(photo(s, 'img2'), { ...s.interp(), ocrConfidence: 0.95 });
    assert.equal(s.recorded.length, 0);
    assert.match(s.sent[0].text, /naya\* kharcha hai, ya wahi/);
    assert.equal(s.state.awaiting.type, 'EXPENSE_REPEAT');
  });
  test('copy 3 of the album gets one line, not a second question', async () => {
    const s = setup([{ groupId: 'g0', total: 3100, items: ['Ply unloading'], at: new Date(Date.now() - 60_000) }]);
    await s.flow.expense(photo(s, 'img2'), { ...s.interp(), ocrConfidence: 0.95 });
    const question = s.state.awaiting;
    await s.flow.expense(photo(s, 'img3'), { ...s.interp(), ocrConfidence: 0.95 });
    assert.equal(s.recorded.length, 0);
    assert.match(s.sent[1], /usi Rs\. 3,100 bill ki photo lagti hai: dobara save nahi kiya/);
    assert.equal(s.state.awaiting, question);
  });
  test('[➕ Naya kharcha] saves it and still runs the reused-photo check on its photo', async () => {
    const s = setup([{ groupId: 'g0', total: 3100, items: ['Ply unloading'], at: new Date(Date.now() - 60_000) }]);
    const checked: any[] = [];
    await s.flow.expense(photo(s, 'img2'), { ...s.interp(), ocrConfidence: 0.95 });
    const flow = s.flow as any;
    flow.media = { setMeta: async () => undefined, get: async (id: string) => ({ id, mimeType: 'image/jpeg' }) };
    flow.guard = { checkRateSpike: async () => undefined, checkDuplicateImage: async (m: any) => void checked.push(m.id) };
    await s.flow.onRepeat(s.turn('m-tap'), 'add', s.state.awaiting.data.key);
    assert.equal(s.recorded.length, 1);
    assert.deepEqual(checked, ['img2']);
  });
});
