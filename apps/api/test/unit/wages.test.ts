// Weekly hafta sheets: the wage week, each worker's line, what is payable, and reading sheet requests.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { newId } from '../../src/repositories';
import { HeuristicEngine } from '../../src/ai/heuristic.engine';
import { lineText, payable, previousWeek, sheetText, total, wageLine, wageWeek, weekLabel } from '../../src/flows/wages';

const SAT = 6,
  SUN = 0;
const w = (name: string, rate: number) => ({ workerId: newId(), name, kind: 'Beldar', rate });

describe('wage week', () => {
  test('pay day Saturday: a Sunday starts a new week', () => assert.deepEqual(wageWeek(SAT, '2026-12-13'), { from: '2026-12-13', to: '2026-12-19' }));
  test('pay day itself is the last day of its week', () => assert.deepEqual(wageWeek(SAT, '2026-12-12'), { from: '2026-12-06', to: '2026-12-12' }));
  test('pay day Sunday: Monday to Sunday', () => assert.deepEqual(wageWeek(SUN, '2026-12-09'), { from: '2026-12-07', to: '2026-12-13' }));
  test('across a month end', () => assert.deepEqual(wageWeek(SAT, '2026-12-31'), { from: '2026-12-27', to: '2027-01-02' }));
  test('previous week', () => assert.deepEqual(previousWeek({ from: '2026-12-13', to: '2026-12-19' }), { from: '2026-12-06', to: '2026-12-12' }));
  test('labels', () => {
    assert.equal(weekLabel({ from: '2026-12-13', to: '2026-12-19' }), '13 – 19 Dec');
    assert.equal(weekLabel({ from: '2026-11-29', to: '2026-12-05' }), '29 Nov – 5 Dec');
  });
});

describe('a worker line', () => {
  test('days × rate − advance', () => assert.equal(wageLine(w('Raju', 900), { days: 6, advance: 500, paid: 0, carry: 0 }).net, 4900));
  test('hafta already paid this week is taken off', () => assert.equal(wageLine(w('Raju', 900), { days: 1, advance: 500, paid: 400, carry: 0 }).net, 0));
  test('an advance left from last week is recovered', () => assert.equal(wageLine(w('Shyam', 600), { days: 5, advance: 0, paid: 0, carry: -700 }).net, 2300));
  test('more advance than wages: negative, nothing paid, carried on', () => {
    const l = wageLine(w('Shyam', 600), { days: 1, advance: 1000, paid: 0, carry: 0 });
    assert.equal(l.net, -400);
    assert.deepEqual(payable([l]), []);
    assert.match(lineText(l), /Rs\. 400 advance agle hafte katega/);
  });
  test('rupees are whole', () => assert.equal(wageLine(w('Half', 650.5), { days: 3, advance: 0.4, paid: 0, carry: 0 }).net, 1952));
});

describe('the sheet', () => {
  const lines = [
    wageLine(w('Raju', 900), { days: 6, advance: 500, paid: 0, carry: 0 }),
    wageLine(w('Shyam', 600), { days: 5, advance: 0, paid: 0, carry: -700 }),
    wageLine(w('Mohan', 600), { days: 1, advance: 1000, paid: 0, carry: 0 }),
    wageLine(w('Absent', 700), { days: 0, advance: 0, paid: 0, carry: 0 }),
  ];
  test('total is what is owed, ignoring negative lines', () => assert.equal(total(lines), 4900 + 2300));
  const t = sheetText('Jhatikara', { from: '2026-12-13', to: '2026-12-19' }, lines, 'OPEN', { running: true });
  test('head, one line per worker who worked, total and status', () => {
    assert.match(t, /^👷 \*Hafta sheet\* · Jhatikara · 13 – 19 Dec \(abhi tak\)/);
    assert.match(t, /Raju \(Beldar\): 6 din × Rs\. 900 = Rs\. 5,400 − advance Rs\. 500 = \*Rs\. 4,900\*/);
    assert.match(t, /Shyam \(Beldar\): .* − pichla advance Rs\. 700 = \*Rs\. 2,300\*/);
    assert.ok(!t.includes('Absent'));
    assert.match(t, /\*Kul dena: Rs\. 7,200\* \(2 workers\)\n⏳ Approve baaki$/);
  });
  test('nobody worked', () => assert.match(sheetText('X', { from: '2026-12-13', to: '2026-12-19' }, [lines[3]], 'OPEN'), /kisi worker ki haazri nahi/));
});

describe('reading hafta sheet requests (offline reader)', () => {
  const read = (text: string) =>
    new HeuristicEngine().interpret({ text }, { role: 'OWNER', sites: ['Jhatikara', 'Sector 57'], engineers: ['Sunil'], dealers: [], today: '2026-12-13' });
  for (const [text, name, site, period] of [
    ['hafta sheet', null, null, 'WEEK'],
    ['sabka hafta', null, null, 'WEEK'],
    ['Jhatikara hafta', null, 'Jhatikara', 'WEEK'],
    ['Sector 57 ka hafta sheet', null, 'Sector 57', 'WEEK'],
    ['pichle hafte ka hafta sheet', null, null, 'LAST_WEEK'],
    ['Raju mistri hafta', 'Raju', null, 'WEEK'],
  ] as const) {
    test(`"${text}"`, async () => {
      const r = await read(text);
      assert.equal(r.intent, 'HAFTA');
      assert.equal(r.query?.name ?? null, name);
      assert.equal(r.siteName ?? null, site);
      assert.equal(r.query?.period, period);
    });
  }
  test('"is hafte kitna kharcha hua" is still a spend question', async () => assert.notEqual((await read('is hafte kitna kharcha hua')).intent, 'HAFTA'));
});
