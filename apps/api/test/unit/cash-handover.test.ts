// Real chats, 31 Dec 2026 – 1 Jan 2027: cash that was not spending was saved as spending.
// "5000 navdeep supervisor ko diya" (Navdeep not on the team), "aaj 5000 construction site me le ke aaya"
// (the owner's own cash), and a Rs. 7,500 UPI screenshot paid to the supervisor's own name.
// OCTO now asks before saving any of these. Gemini decides what the message is; the keyword
// fallback (when Gemini is down) must survive the usual typos.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ExpenseFlow } from '../../src/flows/expense.flow';
import { cashAnswerOf, cashKindOf } from '../../src/flows/expense.helpers';
import { sameName, UpiFlow } from '../../src/flows/upi.flow';
import { HeuristicEngine } from '../../src/ai/heuristic.engine';
import { AiContext } from '../../src/ai/ai.types';

const SITE = { id: 's1', name: 'Jhatikara' };

function setup(role = 'OWNER', engineers: any[] = []) {
  const sent: any[] = [];
  const recorded: any[] = [];
  const credited: any[] = [];
  const state: { awaiting: any } = { awaiting: null };
  const dir = {
    setAwaiting: async (_p: string, type: string | null, data?: any) => void (state.awaiting = type ? { type, data } : null),
    setLastAction: async () => undefined,
    companySupervisors: async () => engineers,
    companyTrades: async () => [{ id: 't1', name: 'Raju Plumber' }],
    companyDealers: async () => [],
  };
  const ledger = {
    recentGroups: async () => [],
    recordExpenses: async (p: any) => (recorded.push(p), `g${recorded.length}`),
    creditImprest: async (p: any) => (credited.push(p), `i${credited.length}`),
    walletBalance: async () => ({ given: 5000, spent: 0, balance: 5000 }),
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
      user: { id: 'u1', phone: '918700000000', role, name: 'Harshit' },
      company: { id: 'c1' },
      sites: [SITE],
      state,
      reply: async (m: unknown) => void sent.push(m),
    }) as any;
  const imprest = (personName: string | null, self = false) =>
    ({ intent: 'IMPREST_CREDIT', engine: 'gemini', imprest: { personName, amount: 5000, self } }) as any;
  return { flow, turn, imprest, sent, recorded, credited, state };
}

describe('cash given to someone not on the team', () => {
  test('"5000 navdeep supervisor ko diya" asks and saves nothing', async () => {
    const s = setup();
    await s.flow.imprest(s.turn('m1'), s.imprest('Navdeep'));
    assert.equal(s.recorded.length + s.credited.length, 0);
    assert.match(s.sent[0].text, /Navdeep aapki OCTO team mein nahi hain/);
    assert.deepEqual(
      s.sent[0].buttons.map((b: any) => b.id),
      ['cash_kind:exp:m1', 'cash_kind:cash:m1'],
    );
    assert.equal(s.state.awaiting.type, 'CASH_KIND');
  });

  test('"Kharcha tha" saves it as an expense paid to Navdeep, from the original message', async () => {
    const s = setup();
    await s.flow.imprest(s.turn('m1'), s.imprest('Navdeep'));
    await s.flow.onCash(s.turn('tap'), 'exp', 'm1');
    assert.equal(s.recorded.length, 1);
    assert.equal(s.recorded[0].paidTo, 'Navdeep');
    assert.equal(s.recorded[0].items[0].amount, 5000);
    assert.equal(s.recorded[0].sourceMessageId, 'm1');
  });

  test('"Advance tha" saves nothing and says how to add Navdeep', async () => {
    const s = setup();
    await s.flow.imprest(s.turn('m1'), s.imprest('Navdeep'));
    await s.flow.onCash(s.turn('tap'), 'cash', 'm1');
    assert.equal(s.recorded.length + s.credited.length, 0);
    assert.match(s.sent.at(-1), /Navdeep supervisor 98XXXXXXXX/);
  });

  test('an engineer on the team gets the imprest at once, no question', async () => {
    const s = setup('OWNER', [{ id: 'e1', name: 'Navdeep', phone: '919000000000', siteIds: ['s1'] }]);
    (s.flow as any).messaging = { sendProactive: async () => undefined };
    await s.flow.imprest(s.turn(), s.imprest('Navdeep'));
    assert.equal(s.credited.length, 1);
    assert.equal(s.credited[0].holderId, 'e1');
  });

  test('a supervisor paying a worker not on the team still saves an expense', async () => {
    const s = setup('SUPERVISOR');
    await s.flow.imprest(s.turn(), s.imprest('Shyam'));
    assert.equal(s.recorded.length, 1);
    assert.equal(s.recorded[0].paidTo, 'Shyam');
  });

  test('an advance to a subcontractor already in OCTO is saved as before, no question', async () => {
    const s = setup();
    await s.flow.imprest(s.turn(), s.imprest('Raju Plumber'));
    assert.equal(s.recorded.length, 1);
    assert.equal(s.recorded[0].paidTo, 'Raju Plumber');
    assert.equal(s.state.awaiting, null);
  });

  test("an older question's button saves nothing", async () => {
    const s = setup();
    await s.flow.imprest(s.turn('m2'), s.imprest('Navdeep'));
    await s.flow.onCash(s.turn('tap'), 'exp', 'm1');
    assert.equal(s.recorded.length, 0);
  });
});

describe('the sender carried their own cash', () => {
  test('owner: "Sirf cash tha" saves nothing', async () => {
    const s = setup();
    await s.flow.imprest(s.turn('m1'), s.imprest(null, true));
    assert.match(s.sent[0].text, /sirf cash site pe le gaye/);
    await s.flow.onCash(s.turn('tap'), 'cash', 'm1');
    assert.equal(s.recorded.length + s.credited.length, 0);
    assert.match(s.sent.at(-1), /aapka apna cash hai/);
  });

  test('owner: "Kharcha tha" saves the expense', async () => {
    const s = setup();
    await s.flow.imprest(s.turn('m1'), s.imprest(null, true));
    await s.flow.onCash(s.turn('tap'), 'exp', 'm1');
    assert.equal(s.recorded.length, 1);
    assert.equal(s.recorded[0].items[0].item, 'Site cash');
  });

  test('supervisor: "Mujhe mila" adds it to their own site cash', async () => {
    const s = setup('SUPERVISOR');
    await s.flow.imprest(s.turn('m1'), s.imprest(null, true));
    await s.flow.onCash(s.turn('tap'), 'cash', 'm1');
    assert.equal(s.recorded.length, 0);
    assert.equal(s.credited.length, 1);
    assert.equal(s.credited[0].holderId, 'u1');
    assert.equal(s.credited[0].siteId, 's1');
    assert.match(s.sent.at(-1).text, /site cash mein joda/);
  });
});

describe('which question, and typed answers', () => {
  test('cashKindOf', () => {
    assert.equal(cashKindOf('OWNER', true, null, false), 'own');
    assert.equal(cashKindOf('SUPERVISOR', true, null, false), 'got');
    assert.equal(cashKindOf('OWNER', false, 'Navdeep', false), 'team');
    assert.equal(cashKindOf('OWNER', false, 'Navdeep', true), null);
    assert.equal(cashKindOf('SUPERVISOR', false, 'Shyam', false), null);
  });

  for (const [text, want] of [
    ['kharcha tha', 'exp'],
    ['kharch hua', 'exp'],
    ['karcha', null],
    ['kharcha nahi tha', 'cash'],
    ['nahi kharch hua', 'cash'],
    ['advance', 'cash'],
    ['sirf cash', 'cash'],
    ['mila', 'cash'],
    ['Hi', null],
  ] as const) {
    test(`typed "${text}" → ${want}`, () => assert.equal(cashAnswerOf(text), want));
  }
});

describe('keyword fallback, with typos', () => {
  const engine = new HeuristicEngine();
  const ctx = (role: AiContext['role'], engineers: string[] = []): AiContext => ({ role, sites: ['Jhatikara'], engineers, dealers: [], today: '2027-01-01' });
  const read = (text: string, c: AiContext) => engine.interpret({ text } as any, c);

  for (const text of [
    '5000 navdeep supervisor ko diya',
    '5000 navdeep supervisor ko diay',
    '5000 navdeep suprvisor ko dia',
    '5000 navdeep supervisior ko de diye',
    'navdeep engineer ko 5000 bheja',
  ]) {
    test(`"${text}" → cash to Navdeep, not an expense`, async () => {
      const i = await read(text, ctx('OWNER'));
      assert.equal(i.intent, 'IMPREST_CREDIT');
      assert.equal(i.imprest?.personName, 'Navdeep');
      assert.equal(i.imprest?.amount, 5000);
    });
  }

  for (const text of ['aaj 5000 construction site me le ke aaya', 'aaj 5000 site pe leke aya', '5000 cash le aaya site ke liye', 'site ke liye 10000 nikale']) {
    test(`"${text}" → own cash`, async () => {
      const i = await read(text, ctx('OWNER'));
      assert.equal(i.intent, 'IMPREST_CREDIT');
      assert.equal(i.imprest?.self, true);
      assert.equal(i.imprest?.personName, null);
    });
  }

  test('"Sunil ko 20000 diye" with Sunil on the team → imprest to Sunil', async () => {
    const i = await read('Sunil ko 20000 diye', ctx('OWNER', ['Sunil']));
    assert.equal(i.intent, 'IMPREST_CREDIT');
    assert.equal(i.imprest?.personName, 'Sunil');
  });

  for (const text of ['site pe 500 ka diesel laya', '4 ton sariya leke aaya site pe', 'Shyam ko 1000 bhej diye']) {
    test(`"${text}" is not cash handed over`, async () => {
      const i = await read(text, ctx('OWNER'));
      assert.notEqual(i.intent, 'IMPREST_CREDIT');
    });
  }
});

describe("UPI paid to the sender's own name", () => {
  test('sameName', () => {
    assert.equal(sameName('Yogesh Patel', 'Yogesh'), true);
    assert.equal(sameName('YOGESH  PATEL', 'yogesh patel'), true);
    assert.equal(sameName('VIKAS', 'Yogesh'), false);
    assert.equal(sameName(null, 'Yogesh'), false);
    assert.equal(sameName('Om', 'Om'), false);
  });

  function upiSetup(role = 'SUPERVISOR') {
    const sent: any[] = [];
    const saved: any[] = [];
    const updates: any[] = [];
    const credited: any[] = [];
    const payments = {
      byUtr: async () => null,
      create: async (p: any) => (saved.push({ ...p, id: `p${saved.length + 1}` }), saved.at(-1)),
      inCompany: async (_c: string, id: string) => saved.find((p) => p.id === id) ?? null,
      update: async (_c: string, id: string, set: any) => void updates.push({ id, set }),
    };
    const payees = { byUpiId: async () => null, byNameKey: async () => null, findOne: async () => null };
    const ledger = { creditImprest: async (p: any) => (credited.push(p), 'i1'), walletBalance: async () => ({ given: 7500, spent: 2108, balance: 5392 }) };
    const dir = { setLastAction: async () => undefined, setAwaiting: async () => undefined };
    const receipts = { latestUnpricedBy: async () => null };
    const flow = new UpiFlow(
      {} as any,
      payments as any,
      payees as any,
      receipts as any,
      dir as any,
      ledger as any,
      {} as any,
      { setMeta: async () => undefined } as any,
      {} as any,
    );
    (flow as any).findPayee = async () => null;
    (flow as any).freshMaterial = async () => null;
    const turn = () =>
      ({
        logId: 'm1',
        lang: 'hinglish',
        media: null,
        group: null,
        user: { id: 'u1', phone: '919084219317', role, name: 'Yogesh' },
        company: { id: 'c1' },
        sites: [{ id: 's1', name: 'Mahsr C4' }],
        state: { activeSiteId: 's1' },
        reply: async (m: unknown) => void sent.push(m),
      }) as any;
    const interp = { intent: 'UPI_PAYMENT', upi: { amount: 7500, payeeName: 'Yogesh Patel', utr: '100812345688' } } as any;
    return { flow, turn, interp, sent, saved, updates, credited };
  }

  test('asks "received or paid?" and keeps it pending meanwhile', async () => {
    const s = upiSetup();
    await s.flow.capture(s.turn(), s.interp);
    assert.equal(s.saved[0].status, 'PENDING_TAG');
    assert.match(s.sent[0].text, /ye aapka apna naam hai/);
    assert.deepEqual(
      s.sent[0].buttons.map((b: any) => b.id),
      ['upi_self:p1:got', 'upi_self:p1:paid'],
    );
  });

  test('supervisor "Mujhe mila": not an expense, added to their site cash', async () => {
    const s = upiSetup();
    await s.flow.capture(s.turn(), s.interp);
    await s.flow.onSelf(s.turn(), 'p1', 'got');
    assert.deepEqual(s.updates[0].set, { status: 'IGNORED', category: 'PERSONAL' });
    assert.equal(s.credited[0].holderId, 'u1');
    assert.equal(s.credited[0].amount, 7500);
    assert.equal(s.credited[0].siteId, 's1');
  });

  test('"Maine pay kiya": stays pending for the owner\'s 7 PM question', async () => {
    const s = upiSetup();
    await s.flow.capture(s.turn(), s.interp);
    await s.flow.onSelf(s.turn(), 'p1', 'paid');
    assert.equal(s.updates.length, 0);
    assert.equal(s.credited.length, 0);
  });

  test('owner "Mujhe mila": ignored, no site cash', async () => {
    const s = upiSetup('OWNER');
    await s.flow.capture(s.turn(), s.interp);
    await s.flow.onSelf(s.turn(), 'p1', 'got');
    assert.equal(s.updates.length, 1);
    assert.equal(s.credited.length, 0);
  });

  test('a payment to someone else is not asked about', async () => {
    const s = upiSetup();
    await s.flow.capture(s.turn(), { ...s.interp, upi: { ...s.interp.upi, payeeName: 'VIKAS' } });
    assert.doesNotMatch(String(s.sent[0]?.text ?? s.sent[0]), /apna naam/);
  });
});
