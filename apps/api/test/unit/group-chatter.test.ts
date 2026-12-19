// Group chats: OCTO records what happened and stays quiet on plans and chatter.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Intent, Interpretation } from '../../src/common/types';
import { isGroupEntry, isPlan } from '../../src/flows/group-chatter';

const ENTRIES: Intent[] = ['EXPENSE', 'UPI_PAYMENT', 'MATERIAL_RECEIPT', 'PROGRESS_UPDATE', 'IMPREST_CREDIT', 'ATTENDANCE', 'INDENT', 'TRANSFER'];
const as = (intent: Intent, more: Partial<Interpretation> = {}): Interpretation => ({ intent, confidence: 0.9, ...more });
const labour = as('PROGRESS_UPDATE', { progress: { work: [], otherLabourCount: 100 } });

describe('plans for later are not entries', () => {
  for (const t of [
    'kal 100 log aayenge',
    'kal 5000 denge',
    'kal cement aayega',
    'parso slab casting hogi',
    'Kal subah 8 baje sab time pe aayenge',
    'we will pour the slab tomorrow',
  ])
    test(`"${t}" is a plan`, () => assert.equal(isPlan(t), true));

  for (const t of ['kal 5000 diye', '100 log aaye', '200 bori cement aa gaya', 'slab casting ho gayi', 'kal 8 mistri aaye the', 'Raju ko 2000 diye hafta'])
    test(`"${t}" already happened`, () => assert.equal(isPlan(t), false));
});

describe('what OCTO acts on in a group without an @mention', () => {
  test('"kal 100 log aayenge" with a head count from the AI stays quiet', () =>
    assert.equal(isGroupEntry(labour, 'kal 100 log aayenge', false, ENTRIES), false));
  test('"aaj 100 log aaye" is recorded', () => assert.equal(isGroupEntry(labour, 'aaj 100 log aaye', false, ENTRIES), true));
  test('"kal 5000 denge" is not an expense', () =>
    assert.equal(
      isGroupEntry(
        as('EXPENSE', { expense: { items: [{ category: 'LABOUR', item: 'Labour', amount: 5000 }], total: 5000 } }),
        'kal 5000 denge',
        false,
        ENTRIES,
      ),
      false,
    ));
  test('"Ramu ko 2000 diye hafta" is an expense', () =>
    assert.equal(
      isGroupEntry(
        as('EXPENSE', { expense: { items: [{ category: 'LABOUR', item: 'Hafta', amount: 2000 }], total: 2000 } }),
        'Ramu ko 2000 diye hafta',
        false,
        ENTRIES,
      ),
      true,
    ));
  test('a material request for tomorrow is still an indent', () =>
    assert.equal(isGroupEntry(as('INDENT'), 'kal tak 100 bori cement chahiye, bhej denge?', false, ENTRIES), true));
  test('a photo is an entry whatever the caption says', () => assert.equal(isGroupEntry(labour, 'kal aayenge', true, ENTRIES), true));
  test('an unreadable photo stays quiet', () => assert.equal(isGroupEntry(as('UNKNOWN'), '', true, ENTRIES), false));
  test('plain chat stays quiet', () => assert.equal(isGroupEntry(as('UNKNOWN'), 'theek hai bhai', false, ENTRIES), false));
  test('"kal slab casting hai" (no work done) stays quiet', () =>
    assert.equal(isGroupEntry(as('PROGRESS_UPDATE', { progress: { work: ['slab casting'] } }), 'kal slab casting hai', false, ENTRIES), false));
});
