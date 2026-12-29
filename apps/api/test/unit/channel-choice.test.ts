// Which channel a message goes out on. A number that has never written to OCTO (a supervisor just
// added, whose state exists only because OCTO set their site) must get DEFAULT_CHANNEL, not 'web'.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { config } from '../../src/config';
import { MessagingServiceImpl } from '../../src/core/messaging.service.impl';

function setup(state: Record<string, unknown> | null) {
  const via: string[] = [];
  const adapter = (name: string) => ({
    name,
    send: async () => {
      via.push(name);
      return { externalId: `${name}-1` };
    },
  });
  const logs = { create: async (d: any) => ({ id: 'log1', ...d }), update: async () => undefined };
  const states = { byPhone: async () => state };
  const messaging = new MessagingServiceImpl(logs as any, states as any, { emit: () => undefined } as any, { step: () => undefined } as any);
  messaging.register(adapter('web') as any);
  messaging.register(adapter('whatsapp') as any);
  return { messaging, via };
}

const template = { kind: 'template', name: 'octo_supervisor_added', language: 'hi', params: [], preview: 'hi' } as any;

describe('channel choice', () => {
  const saved = config.defaultChannel;
  const withDefault = async (fn: () => Promise<void>) => {
    (config as any).defaultChannel = 'whatsapp';
    try {
      await fn();
    } finally {
      (config as any).defaultChannel = saved;
    }
  };

  test('a just-added supervisor (state from setActiveSite, channel web, never wrote) gets WhatsApp', () =>
    withDefault(async () => {
      const { messaging, via } = setup({ phone: '919415332242', channel: 'web', lastInboundAt: null, activeSiteId: 's1' });
      await messaging.sendProactive('919415332242', { kind: 'text', text: 'hi' }, template);
      assert.deepEqual(via, ['whatsapp']);
    }));

  test('a number with no state at all gets the default', () =>
    withDefault(async () => {
      const { messaging, via } = setup(null);
      await messaging.send('919415332242', { kind: 'text', text: 'hi' });
      assert.deepEqual(via, ['whatsapp']);
    }));

  test('someone who wrote from the web chat gets the web chat', () =>
    withDefault(async () => {
      const { messaging, via } = setup({ phone: '919000000001', channel: 'web', lastInboundAt: new Date() });
      await messaging.send('919000000001', { kind: 'text', text: 'hi' });
      assert.deepEqual(via, ['web']);
    }));

  test('a web group keeps its channel before anyone writes in it', () =>
    withDefault(async () => {
      const { messaging, via } = setup({ phone: 'g:g1', channel: 'web', lastInboundAt: null });
      await messaging.send('g:g1', { kind: 'text', text: 'hi' });
      assert.deepEqual(via, ['web']);
    }));
});
