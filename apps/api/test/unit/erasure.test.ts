// Admin "Delete a number": what the number is, what the screen lists, and when a code still fits.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fingerprintOf, Footprint, itemsOf, keptOf, phoneOf, rolesOf, scopeOf } from '../../src/platform/erasure.service.impl';
import { Company, Dealer, Trade, User } from '../../src/schemas';

const user = (role: User['role'], over: Partial<User> = {}) =>
  ({ id: 'u1', phone: '919999000077', name: 'Ramesh', companyId: 'c1', role, siteIds: [], active: true, createdAt: new Date(), ...over }) as User;
const dealer = (companyId: string, id = 'd1') => ({ id, companyId, name: 'Rakesh Traders', phone: '919999000004', createdAt: new Date() }) as Dealer;
const trade = (companyId: string) =>
  ({ id: 't1', companyId, name: 'Raju', phone: '919999000005', trade: 'Plumber', siteIds: [], active: true, createdAt: new Date() }) as Trade;
const company = { id: 'c1', name: 'Gupta Builders' } as unknown as Company;
const fp = (over: Partial<Footprint> = {}): Footprint => ({ phone: '919999000077', user: null, dealers: [], trades: [], company: null, ...over });
const names = new Map([
  ['c1', 'Gupta Builders'],
  ['c2', 'Marbella Infra'],
]);

describe('delete a number: scope', () => {
  test('an owner takes the company; anyone else only themselves', () => {
    assert.equal(scopeOf(fp({ user: user('OWNER'), company }), 0), 'company');
    assert.equal(scopeOf(fp({ user: user('SUPERVISOR') }), 0), 'person');
    assert.equal(scopeOf(fp({ dealers: [dealer('c2')] }), 0), 'person');
    assert.equal(scopeOf(fp({ trades: [trade('c2')] }), 0), 'person');
  });
  test('no account: chats if there are any, else nothing', () => {
    assert.equal(scopeOf(fp(), 3), 'chats');
    assert.equal(scopeOf(fp(), 0), 'none');
  });
});

describe('delete a number: what the screen shows', () => {
  test('counts are added up across sweeps, labelled, in screen order, zeros left out', () => {
    const items = itemsOf({ MessageLog: 4, Site: 2, Alert: 0 }, { MessageLog: 1, Company: 1, NewThing: 3 });
    assert.deepEqual(items, [
      { label: 'Company', count: 1 },
      { label: 'Sites', count: 2 },
      { label: 'Chat messages', count: 5 },
      { label: 'NewThing', count: 3 },
    ]);
  });
  test('roles name the company each account belongs to', () => {
    assert.deepEqual(rolesOf(fp({ user: user('OWNER') }), names), ['Owner of Gupta Builders']);
    assert.deepEqual(rolesOf(fp({ user: user('SUPERVISOR', { companyId: 'c2', active: false }), dealers: [dealer('c1')], trades: [trade('c2')] }), names), [
      'Supervisor at Marbella Infra (removed)',
      'Dealer Rakesh Traders for Gupta Builders',
      'Plumber Raju for Marbella Infra',
    ]);
  });
  test('what stays: files for a company; the books for anyone else', () => {
    assert.match(keptOf(fp({ user: user('OWNER'), company }), names)[0], /file storage/);
    const kept = keptOf(fp({ user: user('SUPERVISOR', { companyId: 'c2' }), dealers: [dealer('c2', 'd1'), dealer('c1', 'd2')] }), names);
    assert.equal(kept[0], 'What they recorded stays in Marbella Infra, Gupta Builders’s books, under their name.');
  });
});

describe('delete a number: the code and the input', () => {
  test('a code fits only while the accounts behind the number stay the same', () => {
    const a = fingerprintOf(fp({ dealers: [dealer('c1', 'd2'), dealer('c2', 'd1')] }));
    assert.equal(a, fingerprintOf(fp({ dealers: [dealer('c2', 'd1'), dealer('c1', 'd2')] })), 'order does not matter');
    assert.notEqual(a, fingerprintOf(fp({ dealers: [dealer('c1', 'd2')] })));
    assert.notEqual(fingerprintOf(fp({ user: user('SUPERVISOR') })), fingerprintOf(fp({ user: user('OWNER') })));
  });
  test('10 digits get +91; full numbers pass; anything else is refused', () => {
    assert.equal(phoneOf('98765 43210'), '919876543210');
    assert.equal(phoneOf('+91 98765-43210'), '919876543210');
    assert.equal(phoneOf('447700900123'), '447700900123');
    for (const bad of ['12345', '', 'abc']) assert.throws(() => phoneOf(bad), /10-digit/);
  });
});
