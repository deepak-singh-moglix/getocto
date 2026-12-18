// Reading model answers: token counts and the JSON a model sends back.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { geminiUsage, openAiUsage } from '../../src/ai/ai.types';
import { extractJson, normalizeInterpretation } from '../../src/ai/openai-compat.engine';

describe('token usage', () => {
  test('Gemini: voice and text tokens are counted apart', () => {
    const u = geminiUsage({
      promptTokenCount: 1000,
      promptTokensDetails: [
        { modality: 'AUDIO', tokenCount: 800 },
        { modality: 'TEXT', tokenCount: 200 },
      ],
      candidatesTokenCount: 50,
      thoughtsTokenCount: 30,
      totalTokenCount: 1080,
    });
    assert.deepEqual(u?.inputByType, { text: 200, audio: 800, image: 0 });
    assert.deepEqual([u?.outputTokens, u?.thinkingTokens, u?.totalTokens], [50, 30, 1080]);
  });
  test('Gemini without a breakdown: all input is text', () => assert.equal(geminiUsage({ promptTokenCount: 500 })?.inputByType.text, 500));
  test('no usage reported', () => assert.equal(geminiUsage(undefined), null));
  test('OpenAI-style: reasoning is taken out of the output count', () => {
    const u = openAiUsage({ prompt_tokens: 100, completion_tokens: 60, completion_tokens_details: { reasoning_tokens: 40 } });
    assert.deepEqual([u?.outputTokens, u?.thinkingTokens, u?.totalTokens], [20, 40, 160]);
  });
});

describe('model JSON', () => {
  test('code fences and <think> blocks are ignored', () =>
    assert.deepEqual(extractJson('<think>hmm {no}</think>\n```json\n{"intent":"EXPENSE"}\n```'), { intent: 'EXPENSE' }));
  test('no JSON is an error', () => assert.throws(() => extractJson('sorry, I cannot'), /no JSON/));
  test('an unknown intent becomes UNKNOWN', () => assert.equal(normalizeInterpretation({ intent: 'MAKE_TEA' }, 'x').intent, 'UNKNOWN'));
  test('expense items: zero dropped, strings to numbers, bad category to OTHER, total recomputed', () => {
    const r = normalizeInterpretation(
      {
        intent: 'EXPENSE',
        expense: {
          items: [
            { item: 'Chai', amount: '200', category: 'SNACKS' },
            { item: 'x', amount: 0, category: 'FOOD' },
            { item: 'Diesel', amount: 1500, category: 'FUEL' },
          ],
          total: 99,
        },
      },
      'x',
    );
    assert.deepEqual(
      r.expense?.items.map((i) => [i.item, i.amount, i.category]),
      [
        ['Chai', 200, 'OTHER'],
        ['Diesel', 1500, 'FUEL'],
      ],
    );
    assert.equal(r.expense?.total, 1700);
  });
  test('an expense with no real amount is dropped', () =>
    assert.equal(normalizeInterpretation({ intent: 'EXPENSE', expense: { items: [{ item: 'x', amount: 0 }] } }, 'x').expense, null));
  test('a UPI payment of ₹0 is dropped', () => assert.equal(normalizeInterpretation({ intent: 'UPI_PAYMENT', upi: { amount: 0 } }, 'x').upi, null));
});
