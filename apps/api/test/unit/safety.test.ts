// Secrets out of logs, WhatsApp template limits, and the company guard's filter check.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Types } from 'mongoose';
import { templateButtons, templateParam } from '../../src/channels/whatsapp/whatsapp.adapter';
import { safeUrl } from '../../src/common/logger';
import { hasCompany } from '../../src/core/tenancy';

describe('safeUrl keeps login links out of the access log', () => {
  test('dashboard magic link', () => assert.equal(safeUrl('/d/eyJhbGciOi.sig123?x=1'), '/d/[redacted]?x=1'));
  test('dealer khata link and its API', () => {
    assert.equal(safeUrl('/k/abc123'), '/k/[redacted]');
    assert.equal(safeUrl('/api/public/khata/abc123'), '/api/public/khata/[redacted]');
  });
  test('?token= and ?code= values', () => assert.equal(safeUrl('/api/x?token=abc&code=1234&y=2'), '/api/x?token=[redacted]&code=[redacted]&y=2'));
  test('a signed token anywhere in the path', () => assert.equal(safeUrl('/api/media/eyJpZCI6MX0.c2ln/view'), '/api/media/[redacted]/view'));
  test('ordinary URLs are untouched', () => assert.equal(safeUrl('/api/dash/overview?from=2026-12-01'), '/api/dash/overview?from=2026-12-01'));
});

describe('WhatsApp template parameters', () => {
  test('newlines become " · ", tabs become spaces', () => assert.equal(templateParam('Cement\n\nSariya\tRet'), 'Cement · Sariya Ret'));
  test('4+ spaces are squeezed to 3', () => assert.equal(templateParam('a      b'), 'a   b'));
  test('empty becomes "-" (Meta rejects empty params)', () => assert.equal(templateParam(''), '-'));
  test('capped at 1000 characters', () => assert.equal(templateParam('x'.repeat(2000)).length, 1000));
});

describe('company guard: does a filter name a company?', () => {
  const id = new Types.ObjectId();
  test('top-level companyId', () => assert.equal(hasCompany({ companyId: id, status: 'OPEN' }), true));
  test('inside $and', () => assert.equal(hasCompany({ $and: [{ status: 'OPEN' }, { companyId: id }] }), true));
  test('companyId: null does not count', () => assert.equal(hasCompany({ companyId: null }), false));
  test('inside $or does not count (another branch could match any company)', () =>
    assert.equal(hasCompany({ $or: [{ companyId: id }, { phone: '91' }] }), false));
  test('an empty filter', () => assert.equal(hasCompany({}), false));
});

describe('WhatsApp template buttons', () => {
  test('authentication template sends the code to its Copy code button', () =>
    assert.deepEqual(templateButtons({ copyCode: '275018' }), [
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: '275018' }] },
    ]));
  test('quick replies keep their payloads', () =>
    assert.deepEqual(templateButtons({ buttons: [{ id: 'mat_ok', title: 'OK' }] }), [
      { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: 'mat_ok' }] },
    ]));
  test('no buttons', () => assert.deepEqual(templateButtons({}), []));
});
