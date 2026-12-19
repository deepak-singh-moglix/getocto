// QA round 1 (18 Dec 2026): the rules behind each reported bug.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { asksForPending } from '../../src/ai/ai.service.impl';
import { fuzzyPick, isGreeting, looksLikeName, mentionsName } from '../../src/common/util';
import { isSelfSupervisor } from '../../src/flows/admin.flow';
import { cleanCrews, headsOf, labourText, realWork } from '../../src/flows/progress.flow';
import { unsupportedReply } from '../../src/flows/router.service.impl';
import { shortLabel } from '../../src/flows/turn';

describe('1-2. a free-text answer is saved as a name only when it is one', () => {
  for (const t of ['Rakesh Traders', 'Sariya Dealer', 'Harsh Yadav', 'Labour Thekedar', 'Shiv Shakti Building Material', 'Sharma Hardware'])
    test(`name: "${t}"`, () => assert.equal(looksLikeName(t), true));
  for (const t of [
    'Payment upi se hua tha',
    'Payment Upi Hua Tha',
    'manoj ke kitne labour aate hi site pe',
    'kitna diya?',
    'Hi',
    'hello ji',
    'Hisaab',
    'Undo',
    'pending',
    'ye mera ques tha',
    'abhi bhejta hu',
  ])
    test(`not a name: "${t}"`, () => assert.equal(looksLikeName(t), false));
});

describe('3. only a real ask opens the pending UPI list', () => {
  for (const t of ['pending', 'Pending', 'pending upi', 'koi payment tag karna baaki hai?', 'tag karo', 'untagged'])
    test(`asks: "${t}"`, () => assert.equal(asksForPending(t), true));
  for (const t of ['arrey ye upi tag nhi tha', 'ye upi tag nahi tha ye mera ques tha', 'upi galat tag hua', 'maine upi se diya tha'])
    test(`does not ask: "${t}"`, () => assert.equal(asksForPending(t), false));
});

describe('4. the owner can be their own supervisor', () => {
  for (const t of [
    'I am the supervisor',
    'i am supervisor',
    'Mai hu bhaii supervisor hi',
    'mai hi hu',
    'main hi supervisor hu',
    'site main khud dekhta hu',
    'koi supervisor nahi hai',
  ])
    test(`self: "${t}"`, () => assert.equal(isSelfSupervisor(t), true));
  for (const t of ['add supervisor Sunil 9876543210 Jhatikara', 'Sunil supervisor hai 9876543210', 'supervisor kaun hai?', 'Ramu ko 2000 diye'])
    test(`not self: "${t}"`, () => assert.equal(isSelfSupervisor(t), false));
});

describe('6. DPR crews keep the contractor and trade', () => {
  const crews = cleanCrews([
    { contractor: 'manoj', trade: 'Steel Fixing Team', count: 7, location: 'Block C' },
    { contractor: 'Manoj', trade: 'steel fixing', count: 9, location: 'Block B2' },
  ]);
  test('trade loses the word "team"', () => assert.equal(crews[0].trade, 'Steel Fixing'));
  test('head count is the crews total', () => assert.equal(headsOf({ crews, mistriCount: null, beldarCount: null, otherLabourCount: null }), 16));
  test('labour line names Manoj, not "16 other"', () =>
    assert.equal(labourText({ crews, mistriCount: null, beldarCount: null, otherLabourCount: null }), '16 — Manoj (Steel Fixing): 7 Block C, 9 Block B2'));
  test('plain counts still read as before', () =>
    assert.equal(labourText({ crews: [], mistriCount: 8, beldarCount: 12, otherLabourCount: null }), '8 mistri, 12 beldar'));
});

describe('8. placeholder progress text is dropped', () => {
  test('keeps real work only', () =>
    assert.deepEqual(realWork(['site work', 'Photo captured', 'Slab reinforcement mesh tying', 'work in progress', 'Site photo.']), [
      'Slab reinforcement mesh tying',
    ]));
  test('greeting is never a company name', () => {
    assert.equal(isGreeting('Hi'), true);
    assert.equal(isGreeting('hello ji'), true);
    assert.equal(isGreeting('Sharma Constructions'), false);
  });
});

describe('9. a short or misspelt site name still finds the site', () => {
  const sites = [{ name: 'Powergrid Substation Jhatikara' }, { name: 'Sector 57' }];
  for (const t of ['Jhatikara', 'jhatikara', 'Jhatikra', 'jhatikaraa', 'powergrid'])
    test(`"${t}"`, () => assert.equal(fuzzyPick(t, sites, (s) => [s.name])?.name, 'Powergrid Substation Jhatikara'));
  test('an unrelated word matches nothing', () =>
    assert.equal(
      fuzzyPick('Dwarka', sites, (s) => [s.name]),
      undefined,
    ));
});

describe('photo album that WhatsApp did not deliver', () => {
  test('asks for the photos again instead of "Message khali hai"', () => assert.match(unsupportedReply('unsupported'), /ek-ek karke/));
  test('a failed download asks to resend', () => assert.match(unsupportedReply('download_failed'), /dobara bhejein/));
});

describe('site buttons keep the part people say', () => {
  test('long name keeps its last words', () => {
    assert.equal(shortLabel('Powergrid Substation Jhatikara', 20), 'Substation Jhatikara');
    assert.equal(shortLabel('Sector 57', 20), 'Sector 57');
  });
});

describe('a site counts as named only if the message says it', () => {
  test('named', () => {
    assert.equal(mentionsName('Sector 57 mein 300 chai', 'Sector 57'), true);
    assert.equal(mentionsName('jhatikra ka 500 diesel', 'Powergrid Substation Jhatikara'), true);
    assert.equal(mentionsName('1200 ka tempo bhada', 'Sector 57'), false);
    assert.equal(mentionsName('300 ka chai nashta', 'Jhatikara'), false);
  });
});
