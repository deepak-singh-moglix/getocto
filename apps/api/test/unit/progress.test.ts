// ProgressFlow.update: a report saves; a message with nothing in it reads the day back.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ProgressFlow } from '../../src/flows/progress.flow';

const site = { _id: 's1', name: 'Octo Test' };
function setup(day: any = null, awaiting: any = null) {
  const calls = { add: 0, awaiting: [] as any[], replies: [] as string[] };
  const progress: any = {
    add: async (_c: any, _s: any, _d: any, a: any) => {
      calls.add++;
      return { work: a.work, photoIds: a.photoIds, mistriCount: a.$set.mistriCount ?? null, beldarCount: a.$set.beldarCount ?? null, crews: [] };
    },
    onDay: async () => (day ? [{ siteId: 's1', ...day }] : []),
  };
  const dir: any = {
    setAwaiting: async (...a: any[]) => void calls.awaiting.push(a),
    matchSite: (name: string, list: any[]) => list.find((x) => x.name === name),
  };
  const sites: any = {
    resolve: async (_t: any, _i: any, forced?: string) => {
      (calls as any).forced = forced;
      return { site };
    },
  };
  const media: any = { setMeta: async () => undefined };
  const flow = new ProgressFlow(progress, dir, sites, {} as any, media);
  const turn: any = {
    company: { _id: 'c1' },
    user: { _id: 'u1', phone: '919000000001' },
    state: { awaiting },
    sites: [site, { _id: 's2', name: 'Sector 57' }],
    lang: 'hinglish',
    group: null,
    media: null,
    msg: {},
    reply: async (t: string) => void calls.replies.push(t),
  };
  return { flow, turn, calls };
}

describe('progress update', () => {
  test('a question with nothing to add is answered, not saved', async () => {
    const { flow, turn, calls } = setup({ work: ['Boundary wall plaster 400 sqft done'], photoIds: [], mistriCount: 8, beldarCount: 12, crews: [] });
    await flow.update(turn, { intent: 'PROGRESS_UPDATE', progress: { work: [] } } as any);
    assert.equal(calls.add, 0);
    assert.match(calls.replies[0], /aaj ka progress/);
    assert.match(calls.replies[0], /8 mistri, 12 beldar/);
    assert.doesNotMatch(calls.replies[0], /saved/);
  });

  test('no update yet today says so', async () => {
    const { flow, turn, calls } = setup();
    turn.lang = 'en';
    await flow.update(turn, { intent: 'PROGRESS_UPDATE', progress: { work: [] } } as any);
    assert.equal(calls.add, 0);
    assert.equal(calls.replies[0], '🏗️ Octo Test: no progress update yet today.');
  });

  test('a text report waits 30 minutes for its photos', async () => {
    const { flow, turn, calls } = setup();
    await flow.update(turn, { intent: 'PROGRESS_UPDATE', progress: { work: ['plaster 400 sqft'], mistriCount: 8 } } as any);
    assert.equal(calls.add, 1);
    assert.deepEqual(calls.awaiting[0], ['919000000001', 'PROGRESS', { siteId: 's1', dateKey: calls.awaiting[0][2].dateKey }, 30]);
    assert.match(calls.replies[0], /2 site photo aur bhejein/);
  });

  test('another pending question is not replaced', async () => {
    const { flow, turn, calls } = setup(null, { type: 'HAAZRI', data: {} });
    await flow.update(turn, { intent: 'PROGRESS_UPDATE', progress: { work: ['plaster 400 sqft'] } } as any);
    assert.equal(calls.awaiting.length, 0);
  });

  test('a site named in the message beats the awaited one', async () => {
    const { flow, turn, calls } = setup(null, { type: 'PROGRESS', data: { siteId: 's1' } });
    await flow.update(turn, { intent: 'PROGRESS_UPDATE', siteName: 'Sector 57', progress: { work: ['column shuttering'] } } as any);
    assert.equal((calls as any).forced, undefined);
  });

  test('a caption-less photo goes to the awaited site', async () => {
    const { flow, turn, calls } = setup(null, { type: 'PROGRESS', data: { siteId: 's1' } });
    turn.media = { _id: 'm1', mimeType: 'image/jpeg' };
    await flow.update(turn, { intent: 'PROGRESS_UPDATE', progress: { work: [] } } as any);
    assert.equal((calls as any).forced, 's1');
    assert.equal(calls.add, 1);
  });
});
