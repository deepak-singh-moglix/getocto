// Tracker O6, O8, O12, O15: messages customers sent that the bot got wrong.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { HeuristicEngine, SUMMARY_ASK_RE, TALK_RE } from '../../src/ai/heuristic.engine';
import { config } from '../../src/config';
import { teamPhones } from '../../src/common/team';
import { ExpenseFlow } from '../../src/flows/expense.flow';
import { SupportFlow } from '../../src/flows/support.flow';
import { materialKey } from '../../src/flows/stock';

const engine = new HeuristicEngine();
const ctx = { role: 'SUPERVISOR', sites: ['Aakar Site'], engineers: [], dealers: [], today: '2027-01-02' } as any;
const read = (text: string) => engine.interpret({ text }, ctx);

describe('O12: asking for the summary', () => {
  for (const t of ['Malik summary dedo', 'malik sumary de do', 'summary bhejo', 'report dedo', 'pdf chahiye', 'owner summary please'])
    test(`"${t}" is REPORT`, async () => assert.equal((await read(t)).intent, 'REPORT'));
  for (const t of ['Raju ka hisaab do', 'report btao kisko kitna de diye'])
    test(`not the summary: "${t}"`, () => assert.ok(!SUMMARY_ASK_RE.test(t.toLowerCase())));
});

describe('O6: diesel issued in litres is stock used', () => {
  test('"10 Ltr Diesel issue"', async () => {
    const i = await read('10 Ltr Diesel issue');
    assert.equal(i.intent, 'STOCK_USED');
    assert.deepEqual(i.material?.items, [{ material: 'Diesel', qty: 10, unit: 'ltr' }]);
  });
  test('"20 litre diesel use hua JCB mein"', async () => assert.equal((await read('20 litre diesel use hua JCB mein')).intent, 'STOCK_USED'));
  test('"500 diesel kharch hua" is rupees, not 500 litres', async () => assert.notEqual((await read('500 diesel kharch hua')).intent, 'STOCK_USED'));
  test('"diesel 500" is an expense', async () => assert.equal((await read('diesel 500')).intent, 'EXPENSE'));
  test('diesel is kept in litres', () => assert.deepEqual(materialKey('disel'), { key: 'diesel', label: 'Diesel', unit: 'ltr' }));
});

describe('O15: wants a person', () => {
  for (const t of ['can we talk ?', 'baat karni hai', 'mujhe call karo', 'aapse baat ho sakti hai?', 'customer care number'])
    test(`"${t}"`, async () => assert.equal((await read(t)).intent, 'TALK_TO_TEAM'));
  for (const t of ['raju ko call karo', 'supervisor se baat ki', 'call kiya tha dealer ko']) test(`not: "${t}"`, () => assert.ok(!TALK_RE.test(t)));

  const saved = config.leadsNotifyPhone;
  afterEach(() => ((config as any).leadsNotifyPhone = saved));
  const turn = (replies: any[]) =>
    ({
      user: { name: 'Bijay', role: 'OWNER', phone: '919800000001' },
      company: { name: 'RR Realty' },
      msg: { text: 'can we talk ?' },
      lang: 'hinglish',
      reply: async (m: any) => replies.push(m),
    }) as any;

  test('the team is told who asked, and the customer expects a call (no team number shown)', async () => {
    (config as any).leadsNotifyPhone = '98100 11111, +91 98100 22222';
    const sent: any[] = [];
    const replies: any[] = [];
    const flow = new SupportFlow({ sendProactive: async (p: string, f: any, tpl: any) => (sent.push({ p, f, tpl }), 'template') } as any);
    await flow.talk(turn(replies));
    assert.deepEqual(
      sent.map((s) => s.p),
      ['919810011111', '919810022222'],
    );
    assert.match(sent[0].f.text, /Bijay \(Owner, RR Realty\)[\s\S]*\+919800000001[\s\S]*can we talk/);
    assert.equal(sent[0].tpl.name, 'octo_new_lead');
    assert.match(replies[0], /call karenge/);
    assert.doesNotMatch(replies[0], /98100/);
  });
  test('no team phone set: points to the contact page', async () => {
    (config as any).leadsNotifyPhone = null;
    const replies: any[] = [];
    await new SupportFlow({} as any).talk(turn(replies));
    assert.match(replies[0], /getocto\.in\/contact/);
  });
  test('team phones: 10 digits get 91', () => assert.deepEqual(teamPhones('9810011111,x, 447700900123'), ['919810011111', '447700900123']));
});

describe('O8: "Amount badlo" never books the same amount', () => {
  function setup() {
    const replies: any[] = [];
    const reissued: any[] = [];
    const state: any = { lastAction: { kind: 'LEDGER', id: 'g1' }, awaiting: null };
    const line = { id: 'e1', item: 'Ply unloading', amount: 3100, status: 'ACTIVE', createdBy: 'u1', kind: 'EXPENSE', siteId: 's1' };
    const dir = {
      setAwaiting: async (_p: string, type: string | null, data?: any) => void (state.awaiting = type ? { type, data } : null),
      setLastAction: async () => undefined,
    };
    const ledger = { group: async () => [line], reissue: async (...a: any[]) => (reissued.push(a), 'g2'), walletBalance: async () => ({ balance: 0 }) };
    const flow = new ExpenseFlow(dir as any, ledger as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    const turn = {
      user: { id: 'u1', phone: '91', role: 'SUPERVISOR' },
      company: { id: 'c1' },
      state,
      lang: 'hinglish',
      group: null,
      reply: async (m: any) => replies.push(m),
    } as any;
    return { flow, turn, replies, reissued, state };
  }
  test('the same amount again asks for the new one', async () => {
    const s = setup();
    await s.flow.correct(s.turn, { intent: 'CORRECTION', correction: { oldAmount: null, newAmount: 3100 } } as any);
    assert.equal(s.reissued.length, 0);
    assert.equal(s.state.awaiting?.type, 'FIX_AMOUNT');
    assert.match(s.replies[0], /Ply unloading abhi Rs\. 3,100/);
  });
  test('no new amount asks for it', async () => {
    const s = setup();
    await s.flow.correct(s.turn, { intent: 'CORRECTION', correction: null } as any);
    assert.equal(s.state.awaiting?.type, 'FIX_AMOUNT');
  });
  test('typing the same amount after the question asks again', async () => {
    const s = setup();
    await s.flow.applyFix(s.turn, 'g1', 'e1', 3100);
    assert.equal(s.reissued.length, 0);
    assert.match(s.replies[0], /wahi amount/);
    assert.equal(s.state.awaiting?.type, 'FIX_AMOUNT');
  });
  test('a real new amount is booked', async () => {
    const s = setup();
    await s.flow.correct(s.turn, { intent: 'CORRECTION', correction: { oldAmount: 3100, newAmount: 3500 } } as any);
    assert.equal(s.reissued.length, 1);
  });
});
