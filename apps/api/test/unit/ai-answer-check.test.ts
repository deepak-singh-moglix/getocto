// A model answer that misspells a field or leaves out the data its intent needs is repaired,
// or the model is asked once more, instead of OCTO asking the user for what they already said.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AiServiceImpl, missingPayload } from '../../src/ai/ai.service.impl';
import { editDistance, normalizeInterpretation, repairKeys } from '../../src/ai/openai-compat.engine';
import { LlmTrace } from '../../src/ai/ai.types';
import { TraceServiceImpl } from '../../src/core/trace.service.impl';

const owner = { role: 'OWNER' as const, sites: ['Jhatikara'], engineers: ['Sunil'], dealers: [], today: '2026-12-27' };
const IMPREST_TEXT = 'Sunil ko 20000 diye Jhatikara ke liye';

/** An AiService whose only model is `answers` (one per call, the last repeated), recording audit rows. */
function serviceWith(answers: any[]) {
  const calls: any[] = [];
  const ai = new AiServiceImpl({ record: (_t: any, o: any) => calls.push(o) } as any, new TraceServiceImpl({ create: async () => {} } as any));
  let n = 0;
  (ai as any).llm = null;
  (ai as any).gemini = {
    name: 'fake',
    interpret: async (_i: any, _c: any, trace: LlmTrace) => {
      Object.assign(trace, { provider: 'fake', request: {} });
      const raw = structuredClone(answers[Math.min(n++, answers.length - 1)]);
      return normalizeInterpretation(raw, 'fake', trace);
    },
  };
  return { ai, calls, count: () => n };
}

describe('editDistance', () => {
  test('counts single edits', () => {
    assert.equal(editDistance('impres', 'imprest'), 1);
    assert.equal(editDistance('expnse', 'expense'), 1);
    assert.equal(editDistance('upi', 'upi'), 0);
    assert.ok(editDistance('query', 'person') > 2);
  });
});

describe('repairKeys', () => {
  test('renames a misspelled field the answer lacks', () => {
    const p: any = { intent: 'IMPREST_CREDIT', impres: { personName: 'Sunil', amount: 20000 } };
    assert.deepEqual(repairKeys(p), ['impres → imprest']);
    assert.deepEqual(p.imprest, { personName: 'Sunil', amount: 20000 });
    assert.ok(!('impres' in p));
  });
  test('leaves known fields and far-off keys alone', () => {
    const p: any = { intent: 'EXPENSE', expense: { items: [], total: 0 }, foo: 1, expence: 2 };
    assert.deepEqual(repairKeys(p), []);
    assert.equal(p.foo, 1);
  });
  test('normalizeInterpretation notes the rename on the trace', () => {
    const trace: LlmTrace = {};
    const r = normalizeInterpretation({ intent: 'UPI_PAYMENT', upii: { amount: 500 } }, 'x', trace);
    assert.equal(r.upi?.amount, 500);
    assert.deepEqual(trace.fixes, ['upii → upi']);
  });
});

describe('missingPayload', () => {
  test('names the field an intent needs', () => {
    assert.equal(missingPayload({ intent: 'IMPREST_CREDIT', confidence: 1 } as any), 'imprest');
    assert.equal(missingPayload({ intent: 'EXPENSE', confidence: 1, expense: null } as any), 'expense');
  });
  test('null when present or not needed', () => {
    assert.equal(missingPayload({ intent: 'IMPREST_CREDIT', confidence: 1, imprest: { amount: 1 } } as any), null);
    assert.equal(missingPayload({ intent: 'BALANCE', confidence: 1 } as any), null);
  });
});

describe('AiService answer check', () => {
  test('a misspelled field is renamed and the call marked fixed', async () => {
    const { ai, calls } = serviceWith([{ intent: 'IMPREST_CREDIT', confidence: 1, impres: { personName: 'Sunil', amount: 20000 } }]);
    const r = await ai.interpret({ text: IMPREST_TEXT }, owner);
    assert.equal(r.imprest?.amount, 20000);
    assert.equal(calls[0].status, 'fixed');
    assert.match(calls[0].error, /impres → imprest/);
  });

  test('a missing field the rules can read is filled in from them', async () => {
    const { ai, calls, count } = serviceWith([{ intent: 'IMPREST_CREDIT', confidence: 1, siteName: 'Jhatikara', foo: {} }]);
    const r = await ai.interpret({ text: IMPREST_TEXT }, owner);
    assert.deepEqual(r.imprest, { personName: 'Sunil', amount: 20000 });
    assert.equal(r.siteName, 'Jhatikara');
    assert.equal(r.engine, 'fake+rules');
    assert.equal(count(), 1);
    assert.equal(calls[0].status, 'fixed');
  });

  test('otherwise the model is asked once more', async () => {
    const { ai, calls, count } = serviceWith([
      { intent: 'EXPENSE', confidence: 1 },
      { intent: 'EXPENSE', confidence: 1, expense: { items: [{ category: 'FOOD', item: 'Chai', amount: 120 }], total: 120 } },
    ]);
    const r = await ai.interpret({ text: 'staff ki pet pooja ho gayi' }, { ...owner, role: 'SUPERVISOR' });
    assert.equal(count(), 2);
    assert.equal(r.expense?.total, 120);
    assert.deepEqual(
      calls.map((c) => c.status),
      ['error', 'ok'],
    );
    assert.match(calls[0].error, /EXPENSE had no expense; asked again/);
  });

  test('a second incomplete answer is used as it is', async () => {
    const { ai, count } = serviceWith([{ intent: 'EXPENSE', confidence: 1 }]);
    const r = await ai.interpret({ text: 'staff ki pet pooja ho gayi' }, { ...owner, role: 'SUPERVISOR' });
    assert.equal(count(), 2);
    assert.equal(r.intent, 'EXPENSE');
    assert.equal(r.expense ?? null, null);
  });

  test('complete answers pass untouched', async () => {
    const { ai, calls } = serviceWith([{ intent: 'BALANCE', confidence: 1 }]);
    assert.equal((await ai.interpret({ text: 'kitna bacha hai' }, owner)).intent, 'BALANCE');
    assert.equal(calls[0].status, 'ok');
    assert.equal(calls[0].error, null);
  });
});
