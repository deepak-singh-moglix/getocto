// WhatsApp delivery receipts: counts for the admin Delivery page, and a live update so the
// admin conversation view's ticks move without a reload.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MessagingServiceImpl } from '../../src/core/messaging.service.impl';
import { deliveryTally } from '../../src/platform/platform.service.impl';

describe('delivery tally', () => {
  test('each stage counts every message that got at least that far', () => {
    const s = deliveryTally(7, [
      { status: 'sent', n: 3 },
      { status: 'delivered', n: 5 },
      { status: 'read', n: 2 },
      { status: 'failed', n: 1 },
      { status: 'queued', n: 1 },
    ]);
    assert.deepEqual(s, { days: 7, total: 12, sent: 10, delivered: 7, read: 2, failed: 1, queued: 1 });
  });

  test('nothing sent is all zeros', () => {
    assert.deepEqual(deliveryTally(1, []), { days: 1, total: 0, sent: 0, delivered: 0, read: 0, failed: 0, queued: 0 });
  });
});

describe('delivery receipt', () => {
  const setup = (updated: unknown) => {
    const emitted: any[] = [];
    const logs = { markDelivery: async () => updated };
    const m = new MessagingServiceImpl(logs as any, {} as any, { emit: (e: any) => emitted.push(e) } as any, {} as any);
    return { m, emitted };
  };

  test('a receipt that moves the status sends the updated message to the live view', async () => {
    const { m, emitted } = setup({ id: 'log1', phone: '919000000001', status: 'delivered' });
    await m.recordDelivery('wamid.1', 'delivered', null);
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].message.status, 'delivered');
    assert.equal(emitted[0].receipt, true, 'marked as a receipt so the admin unread count does not go up');
  });

  test('a late or unknown receipt changes nothing and sends nothing', async () => {
    const { m, emitted } = setup(null);
    await m.recordDelivery('wamid.1', 'sent', null);
    assert.equal(emitted.length, 0);
  });
});
