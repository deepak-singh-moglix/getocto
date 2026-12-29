// Request-scoped log lines: the id, the line format, method timing and what arguments may show.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { formatLine, stamp } from '../../src/common/logger';
import { instrument, show } from '../../src/common/instrument';
import { newRequestId, requestId, withRequest } from '../../src/common/request-context';
import { parseStatuses } from '../../src/channels/whatsapp/whatsapp.adapter';

describe('request id', () => {
  test('is octo-<kind>-<21 url-safe chars>', () => {
    for (const kind of ['api', 'wa', 'job'] as const) assert.match(newRequestId(kind), new RegExp(`^octo-${kind}-[\\w-]{21}$`));
    assert.notEqual(newRequestId('api'), newRequestId('api'));
  });

  test('follows the work through awaits, and nests', async () => {
    assert.equal(requestId(), null);
    await withRequest('octo-api-outer', async () => {
      await new Promise((r) => setTimeout(r, 1));
      assert.equal(requestId(), 'octo-api-outer');
      await withRequest('octo-wa-inner', async () => {
        await Promise.resolve();
        assert.equal(requestId(), 'octo-wa-inner');
      });
      assert.equal(requestId(), 'octo-api-outer');
    });
  });
});

describe('log line', () => {
  test('IST time with milliseconds', () => assert.equal(stamp(new Date('2026-12-23T11:30:18.722Z')), '2026-12-23 17:00:18.722'));

  test('time, level, request id, context, message', () => {
    const line = formatLine({ timestamp: '2026-12-23 17:00:18.722', level: 'info', rid: 'octo-wa-abc', context: 'Turn', message: 'turn: START' });
    assert.equal(line, '2026-12-23 17:00:18.722 [info] [octo-wa-abc]: [Turn] turn: START');
    assert.equal(formatLine({ timestamp: 't', level: 'warn', message: 'boot' }), 't [warn] [-]: boot');
  });
});

describe('method timing', () => {
  const lines: string[] = [];
  const logger = Logger as any;
  const capture = () => {
    lines.length = 0;
    const orig = { log: Logger.prototype.log, warn: Logger.prototype.warn };
    logger.prototype.log = (m: string) => void lines.push(`log ${m}`);
    logger.prototype.warn = (m: string) => void lines.push(`warn ${m}`);
    return () => Object.assign(Logger.prototype, orig);
  };

  class DemoImpl {
    factor = 2;
    async twice(n: number) {
      return n * this.factor;
    }
    async fail() {
      throw new Error('boom');
    }
    sync(n: number) {
      return n + 1;
    }
  }
  Reflect.defineMetadata('SCHEDULE_CRON', '0 9 * * *', DemoImpl.prototype.twice);
  instrument(DemoImpl);
  instrument(DemoImpl); // twice is a no-op

  test('async methods log COMPLETED with args and time, keeping `this`', async () => {
    const restore = capture();
    try {
      assert.equal(await new DemoImpl().twice(21), 42);
      assert.equal(lines.length, 1);
      assert.match(lines[0], /^log method: Demo\.twice: COMPLETED - args: \(21\) - result: 42 - total_time: [\d.]+ms$/);
    } finally {
      restore();
    }
  });

  test('a failure logs FAILED and still throws', async () => {
    const restore = capture();
    try {
      await assert.rejects(new DemoImpl().fail(), /boom/);
      assert.match(lines[0], /^warn method: Demo\.fail: FAILED .* - error: boom$/);
    } finally {
      restore();
    }
  });

  test('sync methods are left quiet', () => {
    const restore = capture();
    try {
      assert.equal(new DemoImpl().sync(1), 2);
      assert.equal(lines.length, 0);
    } finally {
      restore();
    }
  });

  test('decorator metadata (@Cron) survives the wrapper', () => {
    assert.equal(Reflect.getMetadata('SCHEDULE_CRON', DemoImpl.prototype.twice), '0 9 * * *');
  });
});

describe('arguments in logs', () => {
  test('phone numbers and text are logged as they are', () => {
    assert.equal(show('919026922007'), '"919026922007"');
    assert.equal(show('a'.repeat(60)), JSON.stringify('a'.repeat(60)));
  });
  test('objects are logged in full', () => {
    assert.equal(show({ a: 1, b: { c: [1, 2] }, d: 'x' }), '{"a":1,"b":{"c":[1,2]},"d":"x"}');
    assert.equal(show({ _id: { toHexString: () => '65f0aa11bb22cc33dd44ee55' }, name: 'Octo Test' }), '{"_id":"65f0aa11bb22cc33dd44ee55","name":"Octo Test"}');
  });
  test('a chat turn shows the sender and the whole message', () => {
    const turn = {
      msg: { from: '919026922007', text: 'aaj 450 ki chai' },
      user: { name: 'Ramesh', phone: '919026922007', role: 'SUPERVISOR' },
      company: { name: 'Moglix' },
      sites: [{ name: 'Jhatikara' }],
      lang: 'hinglish',
      state: { big: 1 },
      reply: () => {},
    };
    const j = JSON.parse(show(turn));
    assert.deepEqual(j, {
      user: { name: 'Ramesh', phone: '919026922007', role: 'SUPERVISOR' },
      company: 'Moglix',
      sites: ['Jhatikara'],
      lang: 'hinglish',
      msg: { from: '919026922007', text: 'aaj 450 ki chai' },
    });
  });
  test('an Express request shows its body; binary only its size; loops do not hang', () => {
    assert.equal(
      show({ method: 'POST', url: '/api/whatsapp/webhook', headers: {}, body: { object: 'whatsapp_business_account', entry: [{ id: '1' }] } }),
      '{"method":"POST","url":"/api/whatsapp/webhook","body":{"object":"whatsapp_business_account","entry":[{"id":"1"}]}}',
    );
    assert.equal(show(Buffer.alloc(2048)), '"<buffer 2KB>"');
    const loop: any = { a: 1 };
    loop.self = loop;
    assert.equal(show(loop), '{"a":1,"self":"[circular]"}');
  });
  test('large values are logged whole', () => assert.equal(show('x'.repeat(5000)), JSON.stringify('x'.repeat(5000))));
});

describe('entry points and secrets', () => {
  const lines: string[] = [];
  class EntryImpl {
    async summary(phone: string) {
      return phone;
    }
    async verifyOtp(_phone: string, _code: string) {
      return true;
    }
    async adminLogin(_user: string, _password: string) {
      return true;
    }
  }
  instrument(EntryImpl, { start: true });
  const run = async (fn: () => Promise<unknown>) => {
    lines.length = 0;
    const orig = Logger.prototype.log;
    (Logger as any).prototype.log = (m: string) => void lines.push(m);
    try {
      await fn();
    } finally {
      Logger.prototype.log = orig;
    }
    return lines;
  };

  test('START with inputs, then COMPLETED', async () => {
    const out = await run(() => new EntryImpl().summary('919026922007'));
    assert.equal(out[0], 'method: Entry.summary: START - args: ("919026922007")');
    assert.match(out[1], /^method: Entry\.summary: COMPLETED - args: \("919026922007"\) - result: "919026922007" - total_time/);
  });

  test('arguments are logged as they are; only secret keys (token, password…) are hidden', async () => {
    const out = [
      ...(await run(() => new EntryImpl().verifyOtp('919026922007', '482913'))),
      ...(await run(() => new EntryImpl().adminLogin('admin', 'hunter2'))),
    ];
    assert.equal(out[0], 'method: Entry.verifyOtp: START - args: ("919026922007", "482913")');
    assert.equal(out[2], 'method: Entry.adminLogin: START - args: ("admin", "hunter2")');
    assert.equal(
      show({ phone: '919026922007', code: '482913', token: 'eyJrIjoiZGFzaCJ9.c2ln' }),
      '{"phone":"919026922007","code":"482913","token":"[redacted]"}',
    );
    assert.equal(show({ setHeader() {} }), '"res"');
  });
});

describe('Meta delivery receipts', () => {
  test('failed sends carry Meta’s code and reason', () => {
    const body = {
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  { id: 'wamid.ABC123456789XYZ', status: 'delivered', recipient_id: '919026922007', pricing: { category: 'utility' } },
                  {
                    id: 'wamid.DEF',
                    status: 'failed',
                    recipient_id: '919026922007',
                    errors: [{ code: 131042, title: 'Business eligibility payment issue', error_data: { details: 'payment method missing' } }],
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const st = parseStatuses(body);
    assert.equal(st.length, 2);
    assert.deepEqual([st[0].status, st[0].category, st[0].to], ['delivered', 'utility', '919026922007']);
    assert.deepEqual(st[1].errors, [{ code: 131042, title: 'Business eligibility payment issue', detail: 'payment method missing' }]);
    assert.deepEqual(parseStatuses({ entry: [{ changes: [{ value: { messages: [{}] } }] }] }), []);
  });
});
