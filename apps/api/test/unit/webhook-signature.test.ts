// The WhatsApp webhook in production: without WA_APP_SECRET a call cannot be checked, so anyone
// could pose as any number (stop an owner's auto-pay, approve a payout). Refuse it.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { config } from '../../src/config';
import { WhatsAppWebhookServiceImpl } from '../../src/channels/whatsapp/whatsapp-webhook.service.impl';

const adapter = { enabled: true, parseStatuses: () => [], parseGroupEvents: () => [], parseWebhook: async () => [] };
const service = () => new WhatsAppWebhookServiceImpl({} as any, adapter as any, { accept: async () => undefined } as any, {} as any, {} as any);

function withConfig(isProd: boolean, appSecret: string | null, fn: () => void) {
  const saved = { isProd: config.isProd, appSecret: config.whatsapp.appSecret };
  (config as any).isProd = isProd;
  (config.whatsapp as any).appSecret = appSecret;
  try {
    fn();
  } finally {
    (config as any).isProd = saved.isProd;
    (config.whatsapp as any).appSecret = saved.appSecret;
  }
}

describe('WhatsApp webhook signature', () => {
  test('production without WA_APP_SECRET refuses the call', () =>
    withConfig(true, null, () => assert.throws(() => service().receive(Buffer.from('{}'), '', {}), /cannot be checked/)));

  test('production with WA_APP_SECRET refuses a wrong signature', () =>
    withConfig(true, 's3cret', () => assert.throws(() => service().receive(Buffer.from('{}'), 'sha256=00', {}), /bad signature/)));

  test('locally, without a secret, calls are accepted (tests and the simulator)', () =>
    withConfig(false, null, () => assert.deepEqual(service().receive(Buffer.from('{}'), '', {}), { ok: true })));
});
