// The offline rule-based reader: what OCTO understands when the AI model is down.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { HeuristicEngine } from '../../src/ai/heuristic.engine';
import { bareContact, paidToOf, preNormalize } from '../../src/ai/heuristic.parse';
import type { AiContext } from '../../src/ai/ai.types';

const ctx = (role: AiContext['role'] = 'SUPERVISOR'): AiContext => ({
  role,
  sites: ['Jhatikara', 'Sector 57'],
  engineers: ['Ramesh'],
  dealers: ['Rakesh Traders'],
  today: '2026-12-13',
});
const read = (text: string, role?: AiContext['role']) => new HeuristicEngine().interpret({ text }, ctx(role));

describe('amounts', () => {
  test('₹ and Indian commas', () => assert.equal(preNormalize('₹1,200 khana').trim(), 'rs 1200 khana'));
  test('lakh', () => assert.match(preNormalize('2.5 lakh sariya'), /\b250000\b/));
  test('k and hazar', () => assert.match(preNormalize('5k tempo, 3 hazar chai'), /\b5000\b.*\b3000\b/));
});

describe('expenses', () => {
  test('"cement 5000" is a material expense', async () => {
    const r = await read('cement 5000');
    assert.equal(r.intent, 'EXPENSE');
    assert.deepEqual(
      r.expense?.items.map((i) => [i.category, i.item, i.amount]),
      [['MATERIAL', 'Cement', 5000]],
    );
  });
  test('two items in one message, with a total', async () => {
    const r = await read('chai 200 aur diesel 1500');
    assert.deepEqual(
      r.expense?.items.map((i) => [i.category, i.amount]),
      [
        ['FOOD', 200],
        ['FUEL', 1500],
      ],
    );
    assert.equal(r.expense?.total, 1700);
  });
  test('"5k tempo bhada" is ₹5,000 transport', async () => {
    const r = await read('5k tempo bhada');
    assert.deepEqual(
      r.expense?.items.map((i) => [i.category, i.amount]),
      [['TRANSPORT', 5000]],
    );
  });
  test('a quantity is not the amount: "200 bori cement 70000"', async () => {
    const r = await read('200 bori cement 70000');
    assert.equal(r.expense?.items[0].amount, 70000);
    assert.equal(r.expense?.items[0].qty, 200);
  });
  test('"Ramu ko 2000 diye" records who was paid', async () => assert.equal((await read('Ramu ko 2000 diye')).expense?.paidTo, 'Ramu'));
});

describe('owner messages', () => {
  test('"Ramesh ko 10000 diye" from the owner is cash given to the engineer', async () => {
    const r = await read('Ramesh ko 10000 diye', 'OWNER');
    assert.equal(r.intent, 'IMPREST_CREDIT');
    assert.deepEqual(r.imprest && [r.imprest.personName, r.imprest.amount], ['Ramesh', 10000]);
  });
  test('"Ramesh ke paas kitna cash bacha hai" asks a balance', async () => {
    const r = await read('Ramesh ke paas kitna cash bacha hai', 'OWNER');
    assert.equal(r.intent, 'BALANCE');
    assert.equal(r.query?.name, 'Ramesh');
  });
});

describe('spend questions are answered, never saved as a work note', () => {
  for (const [text, intent, period] of [
    ['aaj ka kharcha', 'REPORT', undefined],
    ['kharcha kitna hua', 'REPORT', undefined],
    ['kitna kharcha hua is mahine', 'PAYEE_TOTAL', 'MONTH'],
    ['is mahine ka kharcha', 'PAYEE_TOTAL', 'MONTH'],
    ['pichle hafte kitna kharcha hua', 'PAYEE_TOTAL', 'LAST_WEEK'],
    ['total kharcha kitna hai ab tak', 'PAYEE_TOTAL', 'ALL'],
  ] as const) {
    test(`"${text}" → ${intent}${period ? ` (${period})` : ''}`, async () => {
      const r = await read(text, 'OWNER');
      assert.equal(r.intent, intent);
      if (period) assert.deepEqual(r.query, { name: null, period });
    });
  }
  test('"kharcha 500 chai" with an amount is still an expense', async () => assert.equal((await read('kharcha 500 chai')).intent, 'EXPENSE'));
});

describe('progress', () => {
  test('"aaj 12 mistri 20 beldar" counts the labour', async () => {
    const r = await read('aaj 12 mistri 20 beldar');
    assert.equal(r.intent, 'PROGRESS_UPDATE');
    assert.deepEqual([r.progress?.mistriCount, r.progress?.beldarCount], [12, 20]);
  });
  for (const q of ['aaj ka progress aur haazri batao', 'Octo Test mein kitne mistri aaye?', 'plaster ka kya status hai'])
    test(`"${q}" is a question, not a report`, async () => assert.notEqual((await read(q, 'OWNER')).intent, 'PROGRESS_UPDATE'));
});

describe('names and contacts', () => {
  test('paidToOf finds the payee before "ko"', () => assert.equal(paidToOf('ramu ko 2000 diye'), 'Ramu'));
  test('a material before "ko" is not a payee', () => assert.equal(paidToOf('cement ko 2000'), null));
  test('"Raj 87378 36035" is a contact', () => assert.deepEqual(bareContact('Raj 87378 36035'), { name: 'Raj', phone: '8737836035' }));
  test('plain text is not a contact', () => assert.equal(bareContact('cement aaya'), null));
});

describe('weekly wages (hafta)', () => {
  test('"Shyam ka hafta kitna bana" asks a worker\'s week', async () => {
    const r = await read('Shyam ka hafta kitna bana', 'OWNER');
    assert.equal(r.intent, 'HAFTA');
    assert.equal(r.query?.name, 'Shyam');
  });
  test('"is hafte kitna kharcha hua" is not a worker called "Kharcha Hua"', async () => {
    const r = await read('is hafte kitna kharcha hua', 'OWNER');
    assert.deepEqual([r.intent, r.query], ['PAYEE_TOTAL', { name: null, period: 'WEEK' }]);
  });
});
