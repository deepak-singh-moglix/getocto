// First-week setup: which steps a company has done, and when the daily nudge is due.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { nudgeDue, setupProgress } from '../../src/flows/onboarding.service.impl';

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
