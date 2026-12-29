// Stopping OCTO's auto-pay from the chat: which messages ask for it, one question, then the cancel.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CANCEL_SUBSCRIPTION_RE, STOP_WISH_RE } from '../../src/ai/heuristic.engine';
import { BillingFlow } from '../../src/flows/billing.flow';

describe('cancel subscription phrases', () => {
  for (const t of ['cancel subscription', 'subscription cancel karo', 'auto-pay band karo', 'autopay stop', 'octo band karo', 'unsubscribe'])
    test(`"${t}"`, () => assert.ok(CANCEL_SUBSCRIPTION_RE.test(t)));
  for (const t of ['cancel last', 'kaam band tha', 'stop', 'octo pe entry karo', 'rakesh ka bill cancel'])
    test(`not "${t}"`, () => assert.ok(!CANCEL_SUBSCRIPTION_RE.test(t)));
  for (const t of ['cancel subscription', 'i wants to cancel', 'band karna hai', 'nahi chahiye'])
    test(`a stop wish: "${t}"`, () => assert.ok(STOP_WISH_RE.test(t)));
  test('"subscription" alone is not a stop wish', () => assert.ok(!STOP_WISH_RE.test('subscription')));
});

function setup(view: Record<string, unknown>, role = 'OWNER', cancelFails = false) {
  const sent: any[] = [];
  const cancelled: string[] = [];
  const billing = {
    view: async () => ({
      status: 'active',
      headline: 'Paid till 26 Jan 2027 · auto-pay is on',
      amount: 999,
      total: 1178.82,
      canSubscribe: false,
      paymentsEnabled: true,
      canCancel: true,
      ...view,
    }),
    cancel: async (id: string) => {
      if (cancelFails) throw new Error('razorpay down');
      cancelled.push(id);
    },
  };
  const flow = new BillingFlow(billing as any, {} as any, {} as any, {} as any);
  const turn = (text: string) => ({ msg: { text }, lang: 'en', user: { role }, company: { id: 'c1' }, reply: async (m: unknown) => void sent.push(m) }) as any;
  return { flow, turn, sent, cancelled };
}

describe('stop auto-pay in the chat', () => {
  test('"cancel subscription" asks once, with Yes / No', async () => {
    const s = setup({});
    await s.flow.status(s.turn('cancel subscription'));
    assert.equal(s.sent[0].kind, 'buttons');
    assert.match(s.sent[0].text, /Stop OCTO auto-pay\?/);
    assert.deepEqual(
      s.sent[0].buttons.map((b: any) => b.id),
      ['bill_stop_yes', 'bill_stop_no'],
    );
    assert.equal(s.cancelled.length, 0, 'nothing cancelled before Yes');
  });
  test('"subscription" shows the status with a Stop auto-pay button', async () => {
    const s = setup({});
    await s.flow.status(s.turn('subscription'));
    assert.equal(s.sent[0].buttons[0].id, 'bill_stop');
  });
  test('Yes cancels', async () => {
    const s = setup({});
    await s.flow.stop(s.turn(''));
    assert.deepEqual(s.cancelled, ['c1']);
  });
  test('No changes nothing', async () => {
    const s = setup({});
    await s.flow.routes().buttons!.bill_stop_no!(s.turn(''), [], 'bill_stop_no');
    assert.equal(s.cancelled.length, 0);
    assert.match(s.sent[0], /stays on/);
  });
  test('auto-pay not on: says so, cancels nothing', async () => {
    const s = setup({ canCancel: false, headline: 'Trial ends 8 Jan' });
    await s.flow.status(s.turn('cancel subscription'));
    await s.flow.stop(s.turn(''));
    assert.equal(s.cancelled.length, 0);
    assert.match(s.sent[0], /not on/);
  });
  test('a supervisor cannot stop it', async () => {
    const s = setup({}, 'SUPERVISOR');
    await s.flow.stop(s.turn(''));
    assert.equal(s.cancelled.length, 0);
  });
  test('Razorpay failing: the owner gets the dashboard link', async () => {
    const s = setup({}, 'OWNER', true);
    await s.flow.stop(s.turn(''));
    assert.match(s.sent[0], /dash\/billing/);
  });
});
