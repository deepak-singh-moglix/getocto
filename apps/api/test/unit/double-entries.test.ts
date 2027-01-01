// Tracker O3, O4, O7: the same money or the same person counted twice, and a photo album
// answered 25 times. Cases from real chats (31 Dec / 1 Jan).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LedgerServiceImpl } from '../../src/core/ledger.service.impl';
import { DirectoryServiceImpl } from '../../src/core/directory.service.impl';
import { UpiFlow } from '../../src/flows/upi.flow';
import { AdminFlow } from '../../src/flows/admin.flow';
import { ProgressFlow } from '../../src/flows/progress.flow';

describe('O4: a UPI payment that is also in as cash', () => {
  const day = new Date('2026-12-31T06:00:00Z');
  const rows = [
    { groupId: 'g-fuel', amount: 500, item: 'Fuel', createdAt: day },
    { groupId: 'g-parchi', amount: 3000, item: 'Ply unloading', createdAt: day },
    { groupId: 'g-parchi', amount: 100, item: 'Lock', createdAt: day },
  ];
  const ledger = new LedgerServiceImpl({ search: async (_c: any, q: any) => (q.mode === 'CASH' && q.kind === 'EXPENSE' ? rows : []) } as any, {} as any);
  test('the cash "Fuel 500" matches a Rs. 500 UPI', async () => assert.equal((await ledger.cashTwin('c1', 's1', 500, day))?.groupId, 'g-fuel'));
  test('a whole parchi total matches too', async () => assert.equal((await ledger.cashTwin('c1', 's1', 3100, day))?.groupId, 'g-parchi'));
  test('a different amount does not', async () => assert.equal(await ledger.cashTwin('c1', 's1', 750, day), null));

  function upi(twin: any) {
    const replies: any[] = [];
    const reversed: any[] = [];
    const p = { id: 'p1', companyId: 'c1', amount: 500, payeeName: 'Baghel Filling Station', status: 'PENDING_TAG', paidAt: day };
    const flow = new UpiFlow(
      {} as any,
      { inCompany: async () => p, update: async () => undefined, pendingToSamePayee: async () => [] } as any,
      { upsert: async () => ({ id: 'py1' }) } as any,
      {} as any,
      { setAwaiting: async () => undefined } as any,
      { recordExpenses: async () => 'g-upi', cashTwin: async () => twin, reverseGroup: async (...a: any[]) => (reversed.push(a), 1) } as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const turn = {
      user: { id: 'u0', role: 'OWNER', phone: '91' },
      company: { id: 'c1' },
      sites: [{ id: 's1', name: 'Aakar Site' }],
      lang: 'hinglish',
      reply: async (m: any) => replies.push(m),
    } as any;
    return { flow, turn, replies, reversed };
  }
  test('tagging says so and offers to remove the cash copy', async () => {
    const s = upi({ groupId: 'g-fuel', total: 500, items: ['Fuel'], at: day });
    await s.flow.onSite(s.turn, 'p1', 'FUEL', 's1');
    assert.match(s.replies[0].text, /Rs\. 500 cash mein bhi likha hai \(Fuel\)/);
    assert.equal(s.replies[0].buttons[0].id, 'upi_twin:g-fuel');
    await s.flow.dropTwin(s.turn, 'g-fuel');
    assert.deepEqual(s.reversed[0], ['c1', 'g-fuel', 'SAME_AS_UPI']);
    assert.match(s.replies[1], /Cash wali entry hata di/);
  });
  test('no cash copy: the usual reply', async () => {
    const s = upi(null);
    await s.flow.onSite(s.turn, 'p1', 'FUEL', 's1');
    assert.doesNotMatch(s.replies[0].text, /cash mein bhi/);
    assert.equal(s.replies[0].buttons[0].id, 'payee_skip:py1');
  });
  test('a supervisor cannot remove entries', async () => {
    const s = upi(null);
    s.turn.user.role = 'SUPERVISOR';
    await s.flow.dropTwin(s.turn, 'g-fuel');
    assert.equal(s.reversed.length, 0);
  });
});

describe('O7: one number, one role', () => {
  function admin(opts: { actor?: any; dealers?: any[]; existing?: any } = {}) {
    const replies: any[] = [];
    const proactive: any[] = [];
    const dir = {
      resolve: async () => opts.actor ?? { kind: 'unknown' },
      companyDealers: async () => opts.dealers ?? [],
      upsertDealer: async (_c: string, name: string, phone: string) => ({ dealer: { name, phone }, created: true }),
      addSupervisor: async (_c: string, name: string, phone: string) => ({
        user: { name: opts.existing?.name ?? name, phone: `91${phone}` },
        created: !opts.existing,
      }),
      setActiveSite: async () => undefined,
    };
    const flow = new AdminFlow({} as any, dir as any, { sendProactive: async (...a: any[]) => proactive.push(a) } as any, {} as any, {} as any);
    const turn = {
      user: { role: 'OWNER', name: 'Bijay' },
      company: { id: 'c1', name: 'RR Realty' },
      sites: [{ id: 's1', name: 'Patia' }],
      msg: { text: '' },
      lang: 'hinglish',
      reply: async (m: any) => replies.push(m),
    } as any;
    return { flow, turn, replies, proactive };
  }
  const person = (name: string) => ({ intent: 'ADD_DEALER', confidence: 1, person: { name, phone: '7504137305' } }) as any;

  test('a team member is not added as a dealer too', async () => {
    const s = admin({ actor: { kind: 'user', user: { name: 'Supervisor' }, company: { id: 'c1' } } });
    await s.flow.addDealer(s.turn, person('Supervisor'));
    assert.match(s.replies[0], /pehle se aapki team mein Supervisor/);
    assert.equal(s.proactive.length, 0);
  });
  test("a dealer's number is not added as a supervisor", async () => {
    const s = admin({ dealers: [{ phone: '917504137305' }] });
    await s.flow.addSupervisor(s.turn, { ...person('Ramesh'), intent: 'ADD_SUPERVISOR' });
    assert.match(s.replies[0], /dealer ka number/);
  });
  test('"Supervisor" as a name gets a hint for the real one', async () => {
    const s = admin();
    await s.flow.addSupervisor(s.turn, { ...person('Supervisor'), intent: 'ADD_SUPERVISOR' });
    assert.match(s.replies[0], /asli naam/);
    assert.equal(s.proactive.length, 1);
  });
  test('adding the same supervisor again sends no second welcome', async () => {
    const s = admin({ existing: { name: 'Ramesh' } });
    await s.flow.addSupervisor(s.turn, { ...person('Ramesh'), intent: 'ADD_SUPERVISOR' });
    assert.match(s.replies[0], /update ho gaye/);
    assert.equal(s.proactive.length, 0);
  });
  test('the real name replaces "Supervisor" when they are added again', async () => {
    const renamed: any[] = [];
    const existing = { id: 'u7', name: 'Supervisor', role: 'SUPERVISOR', companyId: 'c1', siteIds: ['s1'] };
    const users = { byPhoneAnyCompany: async () => existing, rename: async (...a: any[]) => renamed.push(a), activateSupervisor: async () => undefined };
    const dir = new DirectoryServiceImpl({} as any, {} as any, users as any, {} as any, {} as any, {} as any);
    const r = await dir.addSupervisor('c1', 'ramesh kumar', '7504137305', ['s1']);
    assert.equal(r.user.name, 'Ramesh Kumar');
    assert.deepEqual(renamed[0], ['c1', 'u7', 'Ramesh Kumar']);
  });
});

describe('O3: an album of photos', () => {
  function setup() {
    const replies: string[] = [];
    let photos = 0;
    const progress = { add: async () => ({ work: [], photoIds: Array.from({ length: ++photos }, (_, i) => `m${i}`), crews: [] }) };
    const dir = { setAwaiting: async () => undefined, matchSite: () => undefined };
    const flow = new ProgressFlow(
      progress as any,
      dir as any,
      { resolve: async () => ({ site: { id: 's1', name: 'Baily Square Patna' } }) } as any,
      {} as any,
      { setMeta: async () => undefined } as any,
    );
    const turn = (text?: string, photo = true) =>
      ({
        company: { id: 'c1' },
        user: { id: 'u1', phone: '919' },
        state: { awaiting: null },
        sites: [],
        lang: 'hinglish',
        group: null,
        media: photo ? { id: 'x', mimeType: 'image/jpeg' } : null,
        msg: { text },
        reply: async (t: string) => void replies.push(t),
      }) as any;
    return { flow, turn, replies };
  }
  const photo = { intent: 'PROGRESS_UPDATE', progress: { work: [] } } as any;

  test('25 photos in a row get three replies, not 25', async () => {
    ProgressFlow.QUIET_MS = 20;
    const s = setup();
    for (let i = 0; i < 25; i++) await s.flow.update(s.turn(), photo);
    assert.equal(s.replies.length, 2);
    assert.match(s.replies[0], /Photo 1 saved/);
    assert.match(s.replies[1], /Photo 2 saved/);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(s.replies.length, 3);
    assert.match(s.replies[2], /23 aur photo saved · Baily Square Patna · aaj kul 25 photo/);
  });
  test('two photos get "Photo 1" and "Photo 2" as before', async () => {
    const s = setup();
    await s.flow.update(s.turn(), photo);
    await s.flow.update(s.turn(), photo);
    assert.match(s.replies[1], /Photo 2 saved/);
  });
  test('"kal wali hi photo hai" is not asked for more photos', async () => {
    const s = setup();
    await s.flow.update(s.turn('kal wali hi photo hai', false), { intent: 'PROGRESS_UPDATE', progress: { work: [], notes: 'same as yesterday' } } as any);
    assert.doesNotMatch(s.replies[0], /aur bhejein/);
  });
});
