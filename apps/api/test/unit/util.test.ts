// Phone numbers, IST dates, money formatting, name matching: the helpers every flow leans on.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { extractName, fuzzyPick, inr, istDateKey, istDayRange, itemsText, maskUtr, normalizePhone, round2, titleCase } from '../../src/common/util';

describe('normalizePhone', () => {
  test('10 digits get the 91 country code', () => assert.equal(normalizePhone('98765 43210'), '919876543210'));
  test('a leading 0 is replaced by 91', () => assert.equal(normalizePhone('09876543210'), '919876543210'));
  test('+91 with dashes and spaces', () => assert.equal(normalizePhone('+91 98765-43210'), '919876543210'));
  test('empty stays empty', () => assert.equal(normalizePhone(''), ''));
});

describe('IST dates', () => {
  test('a UTC evening is already the next day in India', () => assert.equal(istDateKey(new Date('2026-12-13T19:00:00Z')), '2026-12-14'));
  test('just before IST midnight is still the same day', () => assert.equal(istDateKey(new Date('2026-12-13T18:29:59Z')), '2026-12-13'));
  test('an IST day runs midnight to midnight IST', () => {
    const { start, end } = istDayRange('2026-12-13');
    assert.equal(start.toISOString(), '2026-12-12T18:30:00.000Z');
    assert.equal(end.getTime() - start.getTime(), 86_400_000);
  });
});

describe('money', () => {
  test('Indian digit grouping (lakh)', () => assert.equal(inr(123456.5), 'Rs. 1,23,456.5'));
  test('crore grouping', () => assert.equal(inr(12345678), 'Rs. 1,23,45,678'));
  test('rounds to paise', () => assert.equal(inr(10.005), 'Rs. 10.01'));
  test('round2 avoids float drift', () => assert.equal(round2(0.1 + 0.2), 0.3));
  test('UTR is masked in messages', () => assert.equal(maskUtr('412345678901'), '4123xxxx01'));
  test('a missing UTR shows a dash', () => assert.equal(maskUtr(null), '-'));
});

describe('fuzzyPick (dealer and site names)', () => {
  const dealers = [{ name: 'Rakesh Traders' }, { name: 'Sharma Building Material' }, { name: 'Gupta Hardware' }];
  const pick = (q: string) => fuzzyPick(q, dealers, (d) => [d.name])?.name;
  test('ignores words like Traders and M/s', () => assert.equal(pick('M/s rakesh'), 'Rakesh Traders'));
  test('matches on part of the name', () => assert.equal(pick('sharma'), 'Sharma Building Material'));
  test('case and spacing do not matter', () => assert.equal(pick('GUPTA  hardware'), 'Gupta Hardware'));
  test('an unknown name matches nothing', () => assert.equal(pick('Verma'), undefined));
  test('an empty query matches nothing', () => assert.equal(pick(''), undefined));
});

describe('extractName (onboarding replies)', () => {
  test('"moglix hai mere company ka naam"', () => assert.equal(extractName('moglix hai mere company ka naam'), 'Moglix'));
  test('"mera naam Deepak hai"', () => assert.equal(extractName('mera naam Deepak hai'), 'Deepak'));
  test('"my company name is Acme Builders"', () => assert.equal(extractName('my company name is Acme Builders'), 'Acme Builders'));
  test('a plain name passes through, deliberate casing kept', () => assert.equal(extractName('ABC Infra'), 'ABC Infra'));
  test('all-lowercase input gets title case', () => assert.equal(titleCase('sharma builders'), 'Sharma Builders'));
});

test('itemsText lists delivery items in a line', () =>
  assert.equal(
    itemsText({ items: [{ material: 'Cement', qty: 200, unit: 'bags' }, { material: 'Sariya', qty: 2, unit: 'ton' }, { material: 'Ret' }] }),
    '200 bags Cement, 2 ton Sariya, Ret',
  ));
