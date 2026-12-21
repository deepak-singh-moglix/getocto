// Message traces: the trace follows the work through queued async calls, and saves once.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { draftOf, TraceServiceImpl } from '../../src/core/trace.service.impl';
import { FlowRegistry } from '../../src/flows/flow-registry';
import { chatLine, traceStart } from '../../src/flows/router.helpers';

function service() {
  const saved: any[] = [];
  const repo = { create: async (d: any) => saved.push(structuredClone(d)) };
  return { trace: new TraceServiceImpl(repo as any), saved };
}

const start = { phone: '919800000001', channel: 'whatsapp', kind: 'text', text: 'cement 50 bag aaya' };

describe('TraceService', () => {
  test('steps outside a trace do nothing', async () => {
    const { trace, saved } = service();
    trace.step('stray');
    await trace.end();
    assert.equal(saved.length, 0);
  });

  test('work queued inside begin() records into the same trace', async () => {
    const { trace, saved } = service();
    let queued!: Promise<void>;
    await trace.begin(start, async () => {
      trace.step('Logged');
      // Like the router's per-phone queue: processing runs after accept() has returned.
      queued = Promise.resolve().then(async () => {
        await new Promise((r) => setTimeout(r, 5));
        trace.step('Sent text via whatsapp', 'ok', { reply: true });
        await trace.end();
      });
    });
    await queued;
    assert.equal(saved.length, 1);
    const names = saved[0].steps.map((s: any) => s.name);
    assert.deepEqual(names, ['Webhook from Meta', 'Logged', 'Sent text via whatsapp', 'Done']);
    assert.equal(saved[0].replies, 1);
    assert.equal(saved[0].status, 'ok');
  });

  test('two traces at once stay apart', async () => {
    const { trace, saved } = service();
    const run = (phone: string, wait: number) =>
      trace.begin({ ...start, phone }, async () => {
        await new Promise((r) => setTimeout(r, wait));
        trace.step(`step of ${phone}`);
        await trace.end();
      });
    await Promise.all([run('a', 10), run('b', 1)]);
    for (const t of saved) assert.ok(t.steps.some((s: any) => s.name === `step of ${t.phone}`));
    assert.ok(saved.every((t) => t.steps.filter((s: any) => s.name.startsWith('step of')).length === 1));
  });

  test('end() saves once; later steps are dropped', async () => {
    const { trace, saved } = service();
    await trace.begin(start, async () => {
      await trace.end();
      trace.step('late');
      await trace.end();
    });
    assert.equal(saved.length, 1);
    assert.ok(!saved[0].steps.some((s: any) => s.name === 'late'));
  });

  test('fail() marks the trace as an error', async () => {
    const { trace, saved } = service();
    await trace.begin(start, async () => {
      trace.fail(new Error('boom'));
      await trace.end();
    });
    assert.equal(saved[0].status, 'error');
    assert.equal(saved[0].error, 'boom');
  });

  test('timed() records the duration and a thrown error', async () => {
    const { trace, saved } = service();
    await trace.begin(start, async () => {
      assert.equal(
        await trace.timed(
          'Lookup',
          async () => 7,
          (n) => `got ${n}`,
        ),
        7,
      );
      await assert.rejects(trace.timed('Broken', async () => Promise.reject(new Error('nope'))));
      await trace.end();
    });
    const [ok, bad] = saved[0].steps.filter((s: any) => ['Lookup', 'Broken'].includes(s.name));
    assert.equal(ok.detail, 'got 7');
    assert.equal(typeof ok.ms, 'number');
    assert.equal(bad.ok, false);
    assert.equal(bad.detail, 'nope');
  });

  test('a message to someone else names them', async () => {
    const { trace, saved } = service();
    await trace.begin(start, async () => {
      trace.step('Sent buttons via whatsapp', 'confirm?', { to: '919811111111', reply: true });
      trace.step('Sent text via whatsapp', 'saved', { to: start.phone, reply: true });
      await trace.end();
    });
    const sends = saved[0].steps.filter((s: any) => s.name.startsWith('Sent'));
    assert.equal(sends[0].detail, 'to 919811111111 · confirm?');
    assert.equal(sends[1].detail, 'saved');
  });

  test('skipped traces say so', async () => {
    const { trace, saved } = service();
    await trace.begin(start, () => trace.end('skipped'));
    assert.equal(saved[0].status, 'skipped');
  });
});

describe('draftOf', () => {
  test('the user send time comes before arrival, download time after', () => {
    const received = new Date(1_000_000);
    const d = draftOf({ ...start, kind: 'image', sentAt: new Date(998_000), receivedAt: received }, 1_000_400);
    assert.deepEqual(
      d.doc.steps.map((s) => [s.name, s.at]),
      [
        ['Sent by user', -2000],
        ['Webhook from Meta', 0],
        ['Parsed', 400],
      ],
    );
    assert.equal(d.doc.steps[2].detail, 'image downloaded');
  });
});

describe('router helpers', () => {
  test('traceStart describes a tap', () => {
    const t = traceStart({
      channel: 'web',
      externalId: 'x',
      from: '91',
      timestamp: new Date(),
      type: 'interactive',
      interactive: { id: 'stock_save:1', title: 'Save' },
    });
    assert.equal(t.kind, 'interactive');
    assert.equal(t.text, '[tap] Save (stock_save:1)');
    assert.equal(t.sentAt, null);
  });

  test('chatLine labels media', () => {
    assert.equal(chatLine({ direction: 'in', type: 'image', text: 'ye  bill' } as any), 'User: [photo] ye bill');
    assert.equal(chatLine({ direction: 'out', type: 'text', text: '' } as any), 'OCTO: [message]');
  });
});

describe('FlowRegistry with a trace', () => {
  test('notes the flow, and a pending question that was not answered', async () => {
    const { trace, saved } = service();
    const reg = new FlowRegistry([{ routes: () => ({ intents: { HELP: async () => {} }, replies: { STOCK_FIX: async () => false } }) }] as any, trace);
    await trace.begin(start, async () => {
      reg.intent('HELP');
      await reg.reply('STOCK_FIX')!({} as any, {} as any, {} as any);
      await trace.end();
    });
    const names = saved[0].steps.map((s: any) => s.name);
    assert.ok(names.includes('Flow Object'));
    assert.ok(names.includes('Pending question → Object'));
    assert.ok(names.includes('Not an answer to it'));
  });
});
