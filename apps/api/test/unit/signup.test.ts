// AI-led signup on WhatsApp: company, own name, first site, corrections, questions, then one
// confirmation before anything is made. The model is a stub here; the rules run when it is silent.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AdminFlow } from '../../src/flows/admin.flow';
import { SignupDraft } from '../../src/flows/signup.service';
import { applyReading, checkReading, cleanValue, rulesReading, saidIn, SignupServiceImpl } from '../../src/flows/signup.service.impl';

const draft = (o: Partial<SignupDraft> = {}): SignupDraft => ({ company: null, name: null, site: null, asked: 'company', ...o });

describe('signup rules (no model)', () => {
  test('a bare reply answers what was asked', () => assert.equal(rulesReading('Moglix', draft()).company, 'Moglix'));
  test('filler is removed', () => assert.equal(rulesReading('mera naam Deepak hai', draft({ asked: 'name' })).name, 'Deepak'));
  test('"nhi Moglix Pvt Ltd" while asked for the name fixes the company', () => {
    const r = rulesReading('nhi Moglix Pvt Ltd', draft({ company: 'Moglix', asked: 'name' }));
    assert.equal(r.company, 'Moglix Pvt Ltd');
    assert.equal(r.name, null);
  });
  test('"galat hai, Deepak Singh" while asked for the site fixes the name', () =>
    assert.equal(rulesReading('galat hai, Deepak Singh', draft({ asked: 'site' })).name, 'Deepak Singh'));
  for (const g of ['Hi', 'hello ji', 'ok', 'haan', 'nahi'])
    test(`"${g}" is never a name`, () => assert.deepEqual([rulesReading(g, draft()).company, rulesReading(g, draft()).name], [null, null]));
  test('"haan" confirms the summary', () => assert.equal(rulesReading('haan', draft({ asked: 'confirm' })).confirm, 'yes'));
  test('"haan" after Badlo goes back to the summary, not round the change question again', () => {
    const d = draft({ company: 'A', name: 'B', site: 'C', asked: 'change' });
    const r = rulesReading('sahi hai', d);
    assert.equal(r.confirm, 'yes');
    assert.equal(applyReading(d, r).asked, 'confirm');
  });
  test('a model "yes" after Badlo also goes back to the summary', () => {
    const d = draft({ company: 'A', name: 'B', site: 'C', asked: 'change' });
    assert.equal(applyReading(d, { company: null, name: null, site: null, confirm: 'yes', answer: null, by: 'ai' }).asked, 'confirm');
  });
  test('"nahi" on the summary asks what to change', () => assert.equal(rulesReading('nahi', draft({ asked: 'confirm' })).confirm, 'no'));
});

describe('checking the model', () => {
  const asked = draft({ company: 'Moglix', asked: 'name' });
  test('a correction it reads is kept', () =>
    assert.equal(checkReading({ company: 'Moglix Pvt Ltd', name: null }, 'nhi Moglix Pvt Ltd', asked)?.company, 'Moglix Pvt Ltd'));
  test('a name that is not in the message is dropped', () => assert.equal(checkReading({ name: 'Rahul' }, 'Deepak', asked), null));
  test('a greeting as a value is dropped', () => assert.equal(checkReading({ company: 'Hi' }, 'Hi', draft()), null));
  test('"yes" with a new value is a change, not a yes', () =>
    assert.equal(checkReading({ site: 'Sector 111', confirm: 'yes' }, 'site Sector 111', draft({ asked: 'confirm' }))?.confirm, 'no'));
  test('confirm counts only on the summary', () => assert.equal(checkReading({ confirm: 'yes', name: 'Deepak' }, 'Deepak', asked)?.confirm, null));
  test('cleanValue', () => assert.deepEqual([cleanValue('"moglix pvt ltd."'), cleanValue('x'), cleanValue(42)], ['Moglix pvt ltd', null, null]));
  test('saidIn', () => assert.deepEqual([saidIn('Moglix Pvt Ltd', 'nhi moglix pvt ltd'), saidIn('Moglix India', 'moglix')], [true, false]));
});

describe('folding a reading into the draft', () => {
  const none = { company: null, name: null, site: null, confirm: null, answer: null, by: 'ai' as const };
  test('all three in one message go straight to the summary', () =>
    assert.equal(applyReading(draft(), { ...none, company: 'Moglix Pvt Ltd', name: 'Deepak', site: 'Sector 110' }).asked, 'confirm'));
  test('a fixed company asks for the name again', () =>
    assert.equal(applyReading(draft({ company: 'Moglix', asked: 'name' }), { ...none, company: 'Moglix Pvt Ltd' }).asked, 'name'));
  test('"no" alone asks which detail', () =>
    assert.equal(applyReading(draft({ company: 'A', name: 'B', site: 'C', asked: 'confirm' }), { ...none, confirm: 'no' }).asked, 'change'));
});

/** AdminFlow with the directory, messaging and model stubbed; `model` answers each read. */
function chat(model: (user: string) => Record<string, unknown> | null) {
  const sent: any[] = [];
  const made: any = {};
  let state: any = null;
  const dir = {
    setAwaiting: async (_p: string, type: string | null, data?: any) => (state = type ? { type, data } : null),
    createCompany: async (_p: string, name: string, company: string) =>
      Object.assign(made, { name, company }) && { company: { id: 'c1', name: company }, owner: { name } },
    addSite: async (_c: string, name: string) => (made.site = name) && { site: { id: 's1', name } },
    setActiveSite: async () => undefined,
  };
  const messaging = { send: async (_p: string, m: any) => sent.push(m) };
  const report = { sample: () => ({}), text: () => 'sample' };
  const ai = { readJson: async (task: any) => model(task.user) };
  const flow = new AdminFlow({} as any, dir as any, messaging as any, report as any, new SignupServiceImpl(ai as any));
  const say = async (text?: string, iid?: string) => {
    sent.length = 0;
    await flow.onboarding('919415332242', text, state, iid);
    return sent.map((m) => m.text).join('\n');
  };
  return { say, made, state: () => state };
}

describe('signup chat', () => {
  test('the chat from 29 Dec: "nhi Moglix Pvt Ltd" fixes the company, and nothing is made before Yes', async () => {
    const c = chat((u) => (u.includes('nhi Moglix') ? { company: 'Moglix Pvt Ltd' } : null));
    assert.match(await c.say('Hi'), /company \/ firm ka naam/i);
    assert.match(await c.say('Moglix'), /Moglix\*\. Aapka naam/);
    assert.match(await c.say('nhi Moglix Pvt Ltd'), /Moglix Pvt Ltd\*\. Aapka naam/);
    assert.match(await c.say('Deepak'), /Pehli site/);
    const check = await c.say('Sector 110');
    assert.match(check, /Company: \*Moglix Pvt Ltd\*[\s\S]*Naam: \*Deepak\*[\s\S]*Site: \*Sector 110\*/);
    assert.equal(c.made.company, undefined, 'no account before the confirmation');
    assert.match(await c.say(undefined, 'signup_yes'), /Account ban gaya, Deepak ji/);
    assert.deepEqual({ ...c.made }, { name: 'Deepak', company: 'Moglix Pvt Ltd', site: 'Sector 110' });
    assert.equal(c.state(), null);
  });

  test('everything in one message, then "haan"', async () => {
    const c = chat(() => ({ company: 'Moglix Pvt Ltd', name: 'Deepak', site: 'Sector 110' }));
    assert.match(await c.say('Moglix Pvt Ltd, main Deepak, site Sector 110'), /Sahi hai\?/);
    const c2 = chat((u) => (u.includes('"haan"') ? { confirm: 'yes' } : { company: 'Moglix Pvt Ltd', name: 'Deepak', site: 'Sector 110' }));
    await c2.say('Moglix Pvt Ltd, main Deepak, site Sector 110');
    assert.match(await c2.say('haan'), /Account ban gaya/);
  });

  test('Change → Site → new name → summary again', async () => {
    const c = chat(() => ({ company: 'Moglix Pvt Ltd', name: 'Deepak', site: 'Sector 110' }));
    await c.say('Moglix Pvt Ltd, main Deepak, site Sector 110');
    assert.match(await c.say(undefined, 'signup_edit'), /Kya badalna hai/);
    assert.match(await c.say(undefined, 'signup_fix:site'), /Site ka sahi naam/);
    const c2 = chat(() => null);
    await c2.say('Hi');
    await c2.say('Moglix');
    await c2.say('Deepak');
    await c2.say('Sector 110');
    await c2.say(undefined, 'signup_fix:site');
    assert.match(await c2.say('Sector 111'), /Site: \*Sector 111\*/);
  });

  test('a question is answered, then the same detail is asked again', async () => {
    const c = chat((u) => (u.includes('ye kya hai') ? { answer: 'OCTO site ka hisaab WhatsApp par rakhta hai.' } : null));
    await c.say('Hi');
    const r = await c.say('ye kya hai?');
    assert.match(r, /OCTO site ka hisaab/);
    assert.match(r, /company \/ firm ka naam/i);
  });

  test('with no model the rules still get there, and "Hi" again is not the company', async () => {
    const c = chat(() => null);
    await c.say('Hi');
    assert.match(await c.say('Hi'), /company \/ firm ka naam/i);
    await c.say('Moglix');
    await c.say('Deepak');
    assert.match(await c.say('Sector 110'), /Sahi hai\?/);
    assert.match(await c.say('haan'), /Account ban gaya, Deepak ji/);
  });

  test('a chat that was mid-way in the old signup carries on', async () => {
    const sent: any[] = [];
    const flow = new AdminFlow(
      {} as any,
      { setAwaiting: async () => undefined } as any,
      { send: async (_p: string, m: any) => sent.push(m) } as any,
      {} as any,
      new SignupServiceImpl({ readJson: async () => null } as any),
    );
    await flow.onboarding('919415332242', 'Deepak', { type: 'ONBOARD_NAME', data: { company: 'Moglix' } });
    assert.match(sent[0].text, /Pehli site/);
  });
});
