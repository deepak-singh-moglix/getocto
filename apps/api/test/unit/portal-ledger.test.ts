// Owner portal "Remove entry": a wrong entry (the 2 Jan diesel bill saved 6 times) is removed from the web, not by script.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PortalLedgerServiceImpl } from '../../src/dashboard/portal-ledger.service.impl';

function setup(role: 'OWNER' | 'SUPERVISOR', group: any[]) {
  const reversed: any[] = [];
  const svc = new PortalLedgerServiceImpl(
    { user: async () => ({ user: { id: 'u1', role, name: 'Vedprakash' }, company: { id: 'c1' }, sites: [{ id: 's1', name: 'Endura Sec 6' }] }) } as any,
    {} as any,
    {} as any,
    { group: async () => group, reverseGroup: async (...a: any[]) => (reversed.push(a), group.filter((e) => e.status === 'ACTIVE').length) } as any,
  );
  return { svc, reversed };
}
const fuel = { id: 'e1', groupId: 'g6', siteId: 's1', amount: 49955, status: 'ACTIVE' };

describe('Remove entry (owner portal)', () => {
  test('the owner removes the whole group, with the reason kept', async () => {
    const s = setup('OWNER', [fuel]);
    const r = await s.svc.remove('91', 'g6', 'Same diesel bill sent 6 times');
    assert.deepEqual(r, { groupId: 'g6', lines: 1, amount: 49955 });
    assert.deepEqual(s.reversed[0], ['c1', 'g6', 'Owner portal: Same diesel bill sent 6 times']);
  });
  test('a supervisor cannot', async () => {
    const s = setup('SUPERVISOR', [fuel]);
    await assert.rejects(s.svc.remove('91', 'g6', 'wrong'), /Only the owner/);
    assert.equal(s.reversed.length, 0);
  });
  test('a reason is required', async () => {
    const s = setup('OWNER', [fuel]);
    await assert.rejects(s.svc.remove('91', 'g6', '  '), /Say why/);
  });
  test('an entry already removed says so', async () => {
    const s = setup('OWNER', [{ ...fuel, status: 'REVERSED' }]);
    await assert.rejects(s.svc.remove('91', 'g6', 'again'), /already removed/);
  });
  test("an entry on a site that is not the owner's is not found", async () => {
    const s = setup('OWNER', [{ ...fuel, siteId: 's9' }]);
    await assert.rejects(s.svc.remove('91', 'g6', 'not mine'), /not found/i);
    assert.equal(s.reversed.length, 0);
  });
});
