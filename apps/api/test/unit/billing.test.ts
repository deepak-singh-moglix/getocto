// Billing: coupon maths, GST, trial / grace / read-only, reminders, Razorpay webhook signatures and events.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, test } from 'node:test';
import { Types } from 'mongoose';
import {
  accessOf,
  addDays,
  amountOff,
  couponInputProblem,
  couponLabel,
  couponProblem,
  discountMonths,
  firstSubscription,
  gstOn,
  gstPart,
  withGst,
  priceAfter,
  reminderDue,
  settle,
} from '../../src/billing/billing.rules';
import { headline } from '../../src/billing/billing.service.impl';
import { cleanGstin, financialYear, invoiceFor, invoiceNumber, invoicePdf } from '../../src/billing/invoice.pdf';
import { PREVIEW_BOT_RE } from '../../src/core/sharing.service.impl';
import { BillingWebhookServiceImpl, paymentOf } from '../../src/billing/billing-webhook.service.impl';
import { subscriptionOf, verifySignature } from '../../src/billing/razorpay.gateway.impl';
import { SUBSCRIPTION_RE } from '../../src/ai/heuristic.engine';

const NOW = new Date('2026-12-25T06:00:00Z');
const days = (n: number) => addDays(NOW, n);

describe('coupon maths', () => {
  test('percent off, rounded to the rupee', () => assert.equal(amountOff(999, { kind: 'percent', value: 20 }), 200));
  test('100% off is free', () => assert.equal(priceAfter(999, { kind: 'percent', value: 100 }), 0));
  test('flat off never goes below zero', () => assert.equal(priceAfter(999, { kind: 'flat', value: 1500 }), 0));
  test('flat off', () => assert.equal(priceAfter(999, { kind: 'flat', value: 300 }), 699));
  test('percent over 100 counts as 100', () => assert.equal(priceAfter(999, { kind: 'percent', value: 150 }), 0));
  test('no coupon, list price', () => assert.equal(priceAfter(999, null), 999));
  test('duration in months', () => {
    assert.equal(discountMonths({ duration: 'once', durationMonths: null }), 1);
    assert.equal(discountMonths({ duration: 'months', durationMonths: 3 }), 3);
    assert.equal(discountMonths({ duration: 'forever', durationMonths: null }), null);
  });
  test('labels', () => {
    assert.equal(couponLabel({ kind: 'percent', value: 100, duration: 'months', durationMonths: 3 }), '100% off for 3 months');
    assert.equal(couponLabel({ kind: 'flat', value: 200, duration: 'forever', durationMonths: null }), '₹200 off forever');
  });
});

describe('who may use a coupon', () => {
  const companyId = new Types.ObjectId();
  const c = { active: true, expiresAt: null, maxRedemptions: null, redeemed: 0, companyIds: [] as Types.ObjectId[] };
  test('open coupon', () => assert.equal(couponProblem(c, companyId, NOW), null));
  test('disabled', () => assert.match(couponProblem({ ...c, active: false }, companyId, NOW)!, /no longer active/));
  test('expired', () => assert.match(couponProblem({ ...c, expiresAt: days(-1) }, companyId, NOW)!, /expired/));
  test('used up', () => assert.match(couponProblem({ ...c, maxRedemptions: 5, redeemed: 5 }, companyId, NOW)!, /used up/));
  test('for other companies only', () => assert.match(couponProblem({ ...c, companyIds: [new Types.ObjectId()] }, companyId, NOW)!, /not for your company/));
  test('for this company', () => assert.equal(couponProblem({ ...c, companyIds: [companyId] }, String(companyId), NOW), null));
  test('creating: bad values are refused', () => {
    const ok = { code: 'FREE100', kind: 'percent' as const, value: 100, duration: 'forever' as const, durationMonths: null };
    assert.equal(couponInputProblem(ok), null);
    assert.ok(couponInputProblem({ ...ok, code: 'a b' }));
    assert.ok(couponInputProblem({ ...ok, value: 101 }));
    assert.ok(couponInputProblem({ ...ok, kind: 'flat', value: 0 }));
    assert.ok(couponInputProblem({ ...ok, duration: 'months', durationMonths: 0 }));
    assert.ok(couponInputProblem({ ...ok, maxRedemptions: 0 }));
  });
});

describe('GST on top of the price', () => {
  test('₹999 + 18% = ₹1,178.82', () => assert.deepEqual([gstOn(999, 18), withGst(999, 18)], [179.82, 1178.82]));
  test('no GST', () => assert.deepEqual([gstOn(999, 0), withGst(999, 0)], [0, 999]));
  test('the GST inside what was paid', () => assert.equal(gstPart(1178.82, 18), 179.82));
});

describe('invoices', () => {
  const seller = { name: 'OCTO', gstin: '07AAACO1234A1Z5', address: null };
  const inv = (buyerGstin: string | null) =>
    invoiceFor({
      number: 'OCTO/2026-27/0001',
      issuedAt: NOW,
      seller,
      buyer: { name: 'Sharma Builders', gstin: buyerGstin, address: null },
      total: 1178.82,
      gstPercent: 18,
    });
  test('same state: CGST + SGST', () => {
    const i = inv('07AABCS1429B1Z1');
    assert.deepEqual([i.taxable, i.cgst, i.sgst, i.igst], [999, 89.91, 89.91, 0]);
  });
  test('another state: IGST', () => {
    const i = inv('27AABCS1429B1Z1');
    assert.deepEqual([i.taxable, i.cgst, i.sgst, i.igst], [999, 0, 0, 179.82]);
  });
  test('no buyer GSTIN: taxed as in the seller state', () => assert.equal(inv(null).igst, 0));
  test('the halves always add up', () => {
    const i = invoiceFor({ number: 'x', issuedAt: NOW, seller, buyer: { name: 'b' }, total: 1001, gstPercent: 18 });
    assert.equal(Math.round((i.taxable + i.cgst + i.sgst) * 100), 100100);
  });
  test('financial year runs April to March, IST', () => {
    assert.equal(financialYear(new Date('2027-03-31T18:00:00Z')), '2026-27'); // 31 March, 11:30 PM IST
    assert.equal(financialYear(new Date('2027-03-31T18:31:00Z')), '2027-28'); // 1 April 00:01 IST
    assert.equal(invoiceNumber('2026-27', 7), 'OCTO/2026-27/0007');
  });
  test('GSTIN check', () => {
    assert.equal(cleanGstin(' 07aaaco1234a1z5 '), '07AAACO1234A1Z5');
    assert.equal(cleanGstin(''), null);
    assert.throws(() => cleanGstin('07AAACO1234'));
    assert.throws(() => cleanGstin('99AAACO1234A1Z5'));
  });
  test('the PDF is a PDF', async () =>
    assert.equal(
      (await invoicePdf(inv(null), { razorpayPaymentId: 'pay_1', method: 'upi', periodStart: NOW, periodEnd: NOW })).subarray(0, 5).toString(),
      '%PDF-',
    ));
  for (const ua of ['WhatsApp/2.23.20.0 A', 'facebookexternalhit/1.1', 'TelegramBot (like TwitterBot)', 'Slackbot-LinkExpanding 1.0'])
    test(`a link preview is not an open: ${ua}`, () => assert.ok(PREVIEW_BOT_RE.test(ua)));
  for (const ua of [
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1',
  ])
    test(`a phone browser is an open`, () => assert.ok(!PREVIEW_BOT_RE.test(ua)));
});

describe('trial, grace and read-only', () => {
  const plan = { _id: new Types.ObjectId(), amount: 999, trialDays: 14, launchedAt: days(-30) };
  test('a company from before the launch is free', () => assert.equal(firstSubscription(days(-40), plan).status, 'free'));
  test('a new company gets 14 days of trial', () => {
    const s = firstSubscription(days(-1), plan);
    assert.equal(s.status, 'trialing');
    assert.equal(s.trialEndsAt!.getTime(), days(13).getTime());
  });
  const trial = { status: 'trialing' as const, trialEndsAt: days(-2), currentPeriodEnd: null, graceEndsAt: null };
  test('a trial that ended is past_due with grace from when it is noticed', () => {
    assert.deepEqual(settle(trial, NOW, 7), { status: 'past_due', graceEndsAt: days(7) });
    assert.equal(accessOf(trial, NOW, 7), 'full');
  });
  test('a trial long over (billing switched on late) still gets its grace', () => assert.equal(accessOf({ ...trial, trialEndsAt: days(-40) }, NOW, 7), 'full'));
  test('after grace: read-only', () =>
    assert.equal(accessOf({ status: 'past_due', trialEndsAt: days(-9), currentPeriodEnd: null, graceEndsAt: days(-1) }, NOW, 7), 'read_only'));
  test('trial running: nothing to change', () => assert.equal(settle({ ...trial, trialEndsAt: days(3) }, NOW, 7), null));
  test('free for good stays free', () =>
    assert.equal(accessOf({ status: 'free', trialEndsAt: null, currentPeriodEnd: null, graceEndsAt: null }, NOW, 7), 'full'));
  test('free for some months lapses like a trial', () =>
    assert.deepEqual(settle({ status: 'free', trialEndsAt: null, currentPeriodEnd: days(-1), graceEndsAt: null }, NOW, 7), {
      status: 'past_due',
      graceEndsAt: days(7),
    }));
  test('cancelled keeps the paid month', () => {
    assert.equal(accessOf({ status: 'cancelled', trialEndsAt: null, currentPeriodEnd: days(4), graceEndsAt: null }, NOW, 7), 'full');
    assert.equal(accessOf({ status: 'cancelled', trialEndsAt: null, currentPeriodEnd: days(-1), graceEndsAt: null }, NOW, 7), 'read_only');
  });
  test('active with a missed webhook lapses only after period + grace', () => {
    const active = { status: 'active' as const, trialEndsAt: null, graceEndsAt: null };
    assert.equal(settle({ ...active, currentPeriodEnd: days(-3) }, NOW, 7), null);
    assert.equal(accessOf({ ...active, currentPeriodEnd: days(-8) }, NOW, 7), 'read_only');
  });
  test('headline', () =>
    assert.match(
      headline({ status: 'past_due', trialEndsAt: null, currentPeriodEnd: null, graceEndsAt: days(3), razorpayStatus: null }, 'full'),
      /Payment due/,
    ));
});

describe('reminders', () => {
  const base = { trialEndsAt: null, currentPeriodEnd: null, graceEndsAt: null, razorpayStatus: null, lastReminder: null };
  test('3 days before the trial ends', () => assert.equal(reminderDue({ ...base, status: 'trialing', trialEndsAt: days(3) }, NOW, 7)?.kind, 'trial_ending'));
  test('not 2 days before', () => assert.equal(reminderDue({ ...base, status: 'trialing', trialEndsAt: days(2) }, NOW, 7), null));
  test('not when auto-pay is already on', () =>
    assert.equal(reminderDue({ ...base, status: 'trialing', trialEndsAt: days(1), razorpayStatus: 'authenticated' }, NOW, 7), null));
  test('during grace: morning and evening, once each', () => {
    const am = reminderDue({ ...base, status: 'past_due', graceEndsAt: days(4) }, new Date('2026-12-25T02:30:00Z'), 7)!;
    const pm = reminderDue({ ...base, status: 'past_due', graceEndsAt: days(4), lastReminder: am.key }, new Date('2026-12-25T13:30:00Z'), 7)!;
    assert.notEqual(pm.key, am.key);
    assert.equal(reminderDue({ ...base, status: 'past_due', graceEndsAt: days(4), lastReminder: pm.key }, new Date('2026-12-25T13:35:00Z'), 7), null);
  });
  test('trial ending goes once, not again in the evening', () => {
    const am = reminderDue({ ...base, status: 'trialing', trialEndsAt: days(3) }, NOW, 7)!;
    assert.equal(am.kind, 'trial_ending');
    assert.equal(reminderDue({ ...base, status: 'trialing', trialEndsAt: days(3), lastReminder: am.key }, new Date('2026-12-25T13:30:00Z'), 7), null);
  });
  test('every day of grace, once a day', () => {
    const r = reminderDue({ ...base, status: 'past_due', graceEndsAt: days(4) }, NOW, 7)!;
    assert.deepEqual([r.kind, r.daysLeft], ['grace', 4]);
    assert.equal(reminderDue({ ...base, status: 'past_due', graceEndsAt: days(4), lastReminder: r.key }, NOW, 7), null);
  });
  test('once when it turns read-only', () => {
    const r = reminderDue({ ...base, status: 'past_due', graceEndsAt: days(-1) }, NOW, 7)!;
    assert.equal(r.kind, 'locked');
    assert.equal(reminderDue({ ...base, status: 'past_due', graceEndsAt: days(-1), lastReminder: r.key }, addDays(NOW, 1), 7), null);
  });
});

describe('Razorpay webhook signature', () => {
  const secret = 'whsec_test';
  const body = '{"event":"subscription.charged"}';
  const sign = (b: string, s = secret) => createHmac('sha256', s).update(b).digest('hex');
  test('a correct signature passes', () => assert.equal(verifySignature(Buffer.from(body), sign(body), secret), true));
  test('a changed body fails', () => assert.equal(verifySignature(Buffer.from(body + ' '), sign(body), secret), false));
  test('another secret fails', () => assert.equal(verifySignature(body, sign(body, 'other'), secret), false));
  test('no secret set: refused', () => assert.equal(verifySignature(body, sign(body), null), false));
  test('empty signature: refused', () => assert.equal(verifySignature(body, '', secret), false));
  test('short garbage does not throw', () => assert.equal(verifySignature(body, 'abc', secret), false));
});

describe('Razorpay entities', () => {
  test('subscription times are unix seconds', () => {
    const s = subscriptionOf({ id: 'sub_1', status: 'active', short_url: 'https://rzp.io/i/x', current_start: 1766620800, current_end: 0 });
    assert.equal(s.currentStart!.toISOString(), '2025-12-25T00:00:00.000Z');
    assert.equal(s.currentEnd, null);
  });
  test('payment paise → rupees with GST', () => {
    const p = paymentOf({ id: 'pay_1', amount: 99900, method: 'upi' }, 18);
    assert.deepEqual([p.amount, p.gst, p.method], [999, 152.39, 'upi']);
  });
});

describe('subscription command', () => {
  for (const t of ['subscription', 'mera plan', 'octo bill', 'renew', 'billing?']) test(`"${t}"`, () => assert.ok(SUBSCRIPTION_RE.test(t)));
  for (const t of ['rakesh traders bill 76000', 'bill', 'plan bana do kal ka']) test(`not "${t}"`, () => assert.ok(!SUBSCRIPTION_RE.test(t)));
});

describe('webhook service', () => {
  const secret = 'whsec_unit';
  const companyId = new Types.ObjectId();
  function setup(sub: any) {
    const claimed = new Set<string>();
    const updates: any[] = [];
    const payments: any[] = [];
    const svc = new BillingWebhookServiceImpl(
      { verifyWebhook: (raw: Buffer, sig: string) => verifySignature(raw, sig, secret) } as any,
      { claim: async (id: string) => (claimed.has(id) ? false : (claimed.add(id), true)), release: async (id: string) => claimed.delete(id) } as any,
      {
        byRazorpayIdAnyCompany: async () => sub,
        update: async (_c: unknown, p: any) => updates.push(p),
        useDiscountMonth: async () => updates.push('month'),
      } as any,
      { record: async (_c: unknown, p: any) => (payments.push(p), { _id: 'p1', ...p }) } as any,
      { standard: async () => ({ gstPercent: 18, graceDays: 7 }) } as any,
      { subscribe: async () => null } as any,
      { notifyPaid: async () => undefined } as any,
    );
    const send = (body: object, eventId = 'evt_1', sig?: string) => {
      const raw = Buffer.from(JSON.stringify(body));
      return svc.receive(raw, sig ?? createHmac('sha256', secret).update(raw).digest('hex'), eventId, body);
    };
    return { send, updates, payments };
  }
  const charged = {
    event: 'subscription.charged',
    payload: {
      subscription: { entity: { id: 'sub_1', status: 'active', current_start: 1766620800, current_end: 1769299200 } },
      payment: { entity: { id: 'pay_1', amount: 99900, method: 'upi' } },
    },
  };
  test('a bad signature is refused', async () => {
    const { send } = setup({ companyId, status: 'trialing' });
    await assert.rejects(send(charged, 'evt_x', 'deadbeef'), /Bad signature/);
  });
  test('charged: active, paid period, payment saved', async () => {
    const { send, updates, payments } = setup({ companyId, status: 'trialing' });
    const r = await send(charged);
    assert.equal(r.skipped, undefined);
    assert.equal(updates[0].status, 'active');
    assert.equal(updates[0].currentPeriodEnd.toISOString(), '2026-01-25T00:00:00.000Z');
    assert.deepEqual([payments[0].amount, payments[0].status], [999, 'captured']);
  });
  test('the same event twice is applied once', async () => {
    const { send, payments } = setup({ companyId, status: 'trialing' });
    await send(charged, 'evt_dup');
    assert.equal((await send(charged, 'evt_dup')).skipped, 'duplicate');
    assert.equal(payments.length, 1);
  });
  test('halted: past_due with grace', async () => {
    const { send, updates } = setup({ companyId, status: 'active', graceEndsAt: null });
    await send({ event: 'subscription.halted', payload: { subscription: { entity: { id: 'sub_1', status: 'halted' } } } });
    assert.equal(updates[0].status, 'past_due');
    assert.ok(updates[0].graceEndsAt instanceof Date);
  });
  test('a free company stays free', async () => {
    const { send, updates } = setup({ companyId, status: 'free' });
    await send({ event: 'subscription.cancelled', payload: { subscription: { entity: { id: 'sub_1', status: 'cancelled' } } } });
    assert.equal(updates[0].status, undefined);
  });
  test('a coupon month is counted on each charge', async () => {
    const { send, updates } = setup({ companyId, status: 'active', couponId: new Types.ObjectId(), discountMonthsLeft: 2 });
    await send(charged, 'evt_coupon');
    assert.ok(updates.includes('month'));
  });
  test('an unknown subscription is skipped, not an error', async () => {
    const { send } = setup(null);
    assert.equal((await send(charged, 'evt_unknown')).skipped, 'unknown_subscription');
  });
});
