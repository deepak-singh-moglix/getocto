// First-week setup: which steps a company has done, and when the daily nudge is due.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { nudgeDue, runAtOrAfter, runAtOrBefore, SetupFacts, setupDetail, setupProgress } from '../../src/flows/onboarding.service.impl';
import { Company } from '../../src/schemas';

const none = { sites: 0, supervisors: 0, ownerOnSite: false, expenses: 0, deliveries: 0 };

describe('setupProgress', () => {
  test('a new company starts at the site step', () => assert.deepEqual(setupProgress(none), { done: [], next: 'site' }));
  test('the owner running the site counts as a team', () =>
    assert.deepEqual(setupProgress({ ...none, sites: 1, ownerOnSite: true }), { done: ['site', 'team'], next: 'expense' }));
  test('a supervisor counts as a team', () => assert.equal(setupProgress({ ...none, sites: 1, supervisors: 1 }).next, 'expense'));
  test('steps done out of order still count; next is the first left', () =>
    assert.deepEqual(setupProgress({ ...none, expenses: 3, deliveries: 1 }), { done: ['expense', 'material'], next: 'site' }));
  test('all four done: no next step', () =>
    assert.equal(setupProgress({ sites: 2, supervisors: 1, ownerOnSite: false, expenses: 1, deliveries: 1 }).next, null));
});

describe('nudgeDue', () => {
  const now = new Date('2026-12-27T05:30:00Z'); // 11 AM IST
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
  test('not in the first hours after signing up', () => assert.equal(nudgeDue({ createdAt: ago(5) }, now), false));
  test('the next day, yes', () => assert.equal(nudgeDue({ createdAt: ago(24) }, now), true));
  test('not twice on one IST day', () => assert.equal(nudgeDue({ createdAt: ago(48), onboarding: { nudgedOn: '2026-12-27' } }, now), false));
  test('again the day after', () => assert.equal(nudgeDue({ createdAt: ago(48), onboarding: { nudgedOn: '2026-12-26' } }, now), true));
  test('not after the first week', () => assert.equal(nudgeDue({ createdAt: ago(9 * 24) }, now), false));
  test('not once setup is done', () => assert.equal(nudgeDue({ createdAt: ago(48), onboarding: { doneAt: ago(2) } }, now), false));
});

describe('setupDetail', () => {
  const signup = new Date('2026-12-20T05:00:00Z');
  const empty: SetupFacts = { sites: [], supervisors: [], expense: null, delivery: null };
  const company = (o: Partial<Company> = {}) => ({ createdAt: signup, ownerOnSite: false, onboarding: null, ...o }) as Company;
  const at = (h: number) => new Date(signup.getTime() + h * 3_600_000);

  test('nothing done: every step open, site next', () => {
    const d = setupDetail(company(), empty, at(30));
    assert.equal(d.next, 'site');
    assert.equal(d.total, 4);
    assert.deepEqual(
      d.steps.map((s) => [s.step, s.done, s.at, s.detail]),
      [
        ['site', false, null, null],
        ['team', false, null, null],
        ['expense', false, null, null],
        ['material', false, null, null],
      ],
    );
  });

  test('each step says what did it and when', () => {
    const f: SetupFacts = {
      sites: [
        { name: 'Dwarka', createdAt: at(5) },
        { name: 'Sector 21', createdAt: at(1) },
      ],
      supervisors: [
        { name: 'Mohit', createdAt: at(9) },
        { name: 'Sunil', createdAt: at(2) },
      ],
      expense: { occurredAt: at(3), amount: 3800, item: 'Beldar (5)' },
      delivery: { createdAt: at(4), dealerName: 'Rakesh Traders', items: [{ material: 'Cement', qty: 200, unit: 'bori' }] },
    };
    const d = setupDetail(company(), f, at(30));
    assert.equal(d.next, null);
    const by = Object.fromEntries(d.steps.map((s) => [s.step, s]));
    assert.deepEqual([by.site.detail, by.site.at], ['Sector 21', at(1)]);
    assert.deepEqual([by.team.detail, by.team.at], ['Sunil +1 more', at(2)]);
    assert.equal(by.expense.detail, 'Rs. 3,800 · Beldar (5)');
    assert.equal(by.material.detail, '200 bori Cement · Rakesh Traders');
    assert.equal(d.nudge.state, 'done');
  });

  test('owner running the site counts as the team, with no date', () => {
    const d = setupDetail(company({ ownerOnSite: true }), { ...empty, sites: [{ name: 'S', createdAt: at(1) }] }, at(30));
    const team = d.steps.find((s) => s.step === 'team')!;
    assert.deepEqual([team.done, team.at, team.detail], [true, null, 'Owner runs the site']);
    assert.equal(d.next, 'expense');
  });

  test('nudge state follows the first week', () => {
    assert.equal(setupDetail(company(), empty, at(10)).nudge.state, 'upcoming');
    assert.equal(setupDetail(company(), empty, at(30)).nudge.state, 'active');
    assert.equal(setupDetail(company(), empty, at(24 * 9)).nudge.state, 'ended');
    const done = new Date('2026-12-22T06:00:00Z');
    const d = setupDetail(company({ onboarding: { nudgedOn: '2026-12-22', doneAt: done } }), empty, at(30));
    assert.deepEqual([d.nudge.state, d.nudge.lastOn, d.nudge.doneAt], ['done', '2026-12-22', done]);
    // Signed up 10:30 IST on 20 Dec: nudges may go from 06:30 IST on 21 Dec to 10:30 IST on 28 Dec.
    assert.deepEqual([d.nudge.from.toISOString(), d.nudge.until.toISOString()], ['2026-12-21T05:30:00.000Z', '2026-12-27T05:30:00.000Z']);
  });
});

test('setupDetail: a delivery with no items or dealer name has no detail line', () => {
  const d = setupDetail(
    { createdAt: new Date(), ownerOnSite: false, onboarding: null } as unknown as Company,
    { sites: [], supervisors: [], expense: null, delivery: { createdAt: new Date(), dealerName: '', items: [] } },
    new Date(),
  );
  assert.equal(d.steps.find((s) => s.step === 'material')!.detail, null);
});

describe('11 AM runs', () => {
  test('at or after', () => {
    assert.equal(runAtOrAfter(new Date('2026-12-21T05:00:00Z')).toISOString(), '2026-12-21T05:30:00.000Z');
    assert.equal(runAtOrAfter(new Date('2026-12-21T05:30:00Z')).toISOString(), '2026-12-21T05:30:00.000Z');
    assert.equal(runAtOrAfter(new Date('2026-12-21T10:00:00Z')).toISOString(), '2026-12-22T05:30:00.000Z');
  });
  test('at or before', () => {
    assert.equal(runAtOrBefore(new Date('2026-12-28T05:00:00Z')).toISOString(), '2026-12-27T05:30:00.000Z');
    assert.equal(runAtOrBefore(new Date('2026-12-28T05:30:00Z')).toISOString(), '2026-12-28T05:30:00.000Z');
    assert.equal(runAtOrBefore(new Date('2026-12-28T20:00:00Z')).toISOString(), '2026-12-28T05:30:00.000Z');
  });
});
