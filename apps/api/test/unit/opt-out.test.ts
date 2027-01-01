// STOP / START for OCTO's own messages (tracker O10). Phrases come from real chats
// ("Age se massage mat karna") plus typos; billing and "message didn't arrive" must not match.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { optWish } from '../../src/flows/consent';
import { ConsentFlow } from '../../src/flows/consent.flow';
import { MessagingServiceImpl } from '../../src/core/messaging.service.impl';

describe('opt-out phrases', () => {
  const stops = [
    'STOP',
    'stop.',
    'Age se massage mat karna',
    'mujhe message mat bhejo',
    'msg mt bhejo',
    'message band karo',
    'reminder band kar do',
    'roz ke message nahi chahiye',
    'messages nhi chaiye',
    'notification bnd karo',
    'stop sending me messages',
    "don't message me",
    'no more messages',
    'mujhe kuch mat bhejo',
    'opt out',
  ];
  for (const t of stops) test(`stop: "${t}"`, () => assert.equal(optWish(t), 'stop'));
  const starts = ['START', 'start', 'message chalu karo', 'messages phir se chalu karo', 'resume'];
  for (const t of starts) test(`start: "${t}"`, () => assert.equal(optWish(t), 'start'));
  const others = [
    'auto-pay band karo',
    'octo subscription band karo',
    'message nahi aaya',
    'supervisor ne message nahi kiya',
    'kaam band tha',
    'band karo',
    'Rakesh ko message bhejo',
    '500 chai',
    'stop karna hai rental JCB',
    '',
  ];
  for (const t of others) test(`not: "${t}"`, () => assert.equal(optWish(t), null));
});

function messaging(state: Record<string, unknown> | null) {
  const sent: any[] = [];
  const patched: any[] = [];
  const logs = { create: async (d: any) => ({ id: 'log1', ...d }), update: async () => undefined };
  const states = { byPhone: async () => state, patch: async (phone: string, p: any) => patched.push({ phone, ...p }) };
  const m = new MessagingServiceImpl(logs as any, states as any, { emit: () => undefined } as any, { step: () => undefined } as any);
  m.register({ name: 'web', send: async (_p: string, msg: any) => (sent.push(msg), { externalId: 'x' }) } as any);
  return { m, sent, patched };
}
const template = { kind: 'template', name: 'octo_progress_prompt', language: 'hi', params: [], preview: 'hi' } as any;

describe('proactive messages after STOP', () => {
  test('nothing goes to a person who opted out', async () => {
    const { m, sent } = messaging({ phone: '91', channel: 'web', lastInboundAt: new Date(), optedOutAt: new Date() });
    assert.equal(await m.sendProactive('91', { kind: 'text', text: 'Aaj ka kaam?' }, template), 'skipped');
    assert.equal(sent.length, 0);
  });
  test('replies to their own message still go', async () => {
    const { m, sent } = messaging({ phone: '91', channel: 'web', lastInboundAt: new Date(), optedOutAt: new Date() });
    await m.send('91', { kind: 'text', text: '✅ Saved' });
    assert.equal(sent.length, 1);
  });
  test('everyone else still gets them', async () => {
    const { m, sent } = messaging({ phone: '92', channel: 'web', lastInboundAt: null });
    assert.equal(await m.sendProactive('92', { kind: 'text', text: 'x' }, template), 'template');
    assert.equal(sent.length, 1);
  });
});

describe('consent flow', () => {
  function flow(out: boolean) {
    const calls: any[] = [];
    const msgs = {
      isOptedOut: async () => out,
      setOptedOut: async (phone: string, v: boolean) => calls.push({ set: v, phone }),
      send: async (phone: string, m: any) => calls.push({ send: m.text, phone }),
    };
    const dir = { resolve: async () => ({ kind: 'dealer' }) };
    return { f: new ConsentFlow(dir as any, msgs as any), calls };
  }
  const msg = (text: string) => ({ from: '919', text, channel: 'whatsapp' }) as any;

  test('"Age se massage mat karna" stops messages and says how to restart', async () => {
    const { f, calls } = flow(false);
    assert.equal(await f.onDirect(msg('Age se massage mat karna')), true);
    assert.deepEqual(calls[0], { set: true, phone: '919' });
    assert.match(calls[1].send, /START/);
  });
  test('START turns them back on', async () => {
    const { f, calls } = flow(true);
    assert.equal(await f.onDirect(msg('START')), true);
    assert.deepEqual(calls[0], { set: false, phone: '919' });
  });
  test('START when messages are on is a normal message (the greeting)', async () => {
    const { f, calls } = flow(false);
    assert.equal(await f.onDirect(msg('start')), false);
    assert.equal(calls.length, 0);
  });
  test('an ordinary message is not handled', async () => {
    const { f } = flow(false);
    assert.equal(await f.onDirect(msg('500 chai')), false);
  });
  test('a button press is never read as STOP', async () => {
    const { f } = flow(false);
    assert.equal(await f.onDirect({ ...msg('stop'), interactive: { id: 'rental_stop:1' } }), false);
  });
  test('Gemini STOP_MESSAGES asks first; Yes stops, No keeps', async () => {
    const { f, calls } = flow(false);
    const replies: any[] = [];
    const turn = { user: { phone: '919' }, lang: 'hinglish', reply: async (m: any) => replies.push(m) } as any;
    const r = f.routes();
    await r.intents!.STOP_MESSAGES!(turn, {} as any);
    assert.deepEqual(
      replies[0].buttons.map((b: any) => b.id),
      ['optout:yes', 'optout:no'],
    );
    await r.buttons!.optout(turn, ['no'], 'optout:no');
    assert.equal(calls.length, 0);
    await r.buttons!.optout(turn, ['yes'], 'optout:yes');
    assert.deepEqual(calls[0], { set: true, phone: '919' });
  });
});
