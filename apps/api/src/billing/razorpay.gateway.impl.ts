import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { config } from '../config';
import { NewRazorpaySubscription, RazorpayGateway, RazorpaySubscription } from './razorpay.gateway';

const TIMEOUT_MS = 20_000;

/** HMAC-SHA256 of the raw body with the webhook secret, compared in constant time. */
export function verifySignature(rawBody: Buffer | string, signature: string, secret: string | null | undefined): boolean {
  if (!secret || !signature || rawBody == null) return false;
  const want = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('hex'), 'utf8');
  const got = Buffer.from(signature.trim(), 'utf8');
  return want.length === got.length && timingSafeEqual(want, got);
}

/** A Razorpay subscription entity → ours (Razorpay sends unix seconds). */
export function subscriptionOf(e: any): RazorpaySubscription {
  const at = (s: unknown) => (typeof s === 'number' && s > 0 ? new Date(s * 1000) : null);
  return {
    id: String(e?.id ?? ''),
    status: String(e?.status ?? ''),
    shortUrl: e?.short_url ?? null,
    currentStart: at(e?.current_start),
    currentEnd: at(e?.current_end),
    chargeAt: at(e?.charge_at) ?? at(e?.start_at),
  };
}

@Injectable()
export class RazorpayGatewayImpl implements RazorpayGateway {
  enabled() {
    return config.razorpay.enabled;
  }

  publicKey() {
    return config.razorpay.enabled ? config.razorpay.keyId : null;
  }

  async createPlan(name: string, amountRupees: number) {
    const p = await this.call('POST', '/plans', { period: 'monthly', interval: 1, item: { name, amount: Math.round(amountRupees * 100), currency: 'INR' } });
    return String(p.id);
  }

  async createSubscription(s: NewRazorpaySubscription) {
    const body: Record<string, unknown> = { plan_id: s.planId, total_count: s.totalCount, quantity: 1, customer_notify: 1, notes: s.notes };
    if (s.startAt && s.startAt.getTime() > Date.now() + 60_000) body.start_at = Math.floor(s.startAt.getTime() / 1000);
    return subscriptionOf(await this.call('POST', '/subscriptions', body));
  }

  async cancelSubscription(id: string, atCycleEnd: boolean) {
    return subscriptionOf(await this.call('POST', `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd ? 1 : 0 }));
  }

  verifyWebhook(rawBody: Buffer | string, signature: string) {
    return verifySignature(rawBody, signature, config.razorpay.webhookSecret);
  }

  private async call(method: string, path: string, body?: unknown): Promise<any> {
    const { keyId, keySecret } = config.razorpay;
    if (!keyId || !keySecret) throw new ServiceUnavailableException('Online payment is not set up yet. Please contact OCTO.');
    const res = await fetch(config.razorpay.apiUrl + path, {
      method,
      headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new ServiceUnavailableException(`Razorpay ${method} ${path.split('/')[1]}: ${res.status} ${json?.error?.description ?? 'error'}`);
    return json;
  }
}
