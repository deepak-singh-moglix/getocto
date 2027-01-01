// A supervisor's "pdf bhejo" / "kal ka report" (tracker O2): a PDF of their own sites only,
// with every expense listed, and nothing that is the owner's alone.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ReportServiceImpl } from '../../src/flows/report.service.impl';
import { ReportFlow } from '../../src/flows/report.flow';
import { reportDay } from '../../src/flows/report-day';

const at = (h: number) => new Date(`2026-12-31T${String(h).padStart(2, '0')}:00:00+05:30`);
const entries = [
  { kind: 'EXPENSE', siteId: 's1', category: 'FUEL', item: 'Diesel', paidTo: 'Baghel Filling', amount: 500, mode: 'UPI', createdBy: 'u1', occurredAt: at(11) },
  {
    kind: 'EXPENSE',
    siteId: 's1',
    category: 'FOOD',
    item: 'Chai',
    paidTo: null,
    amount: 150,
    mode: 'CASH',
    holderId: 'u1',
    createdBy: 'u1',
    occurredAt: at(9),
  },
  { kind: 'EXPENSE', siteId: 's2', category: 'LABOUR', item: 'Other site', amount: 9000, mode: 'CASH', createdBy: 'u9', occurredAt: at(10) },
];
function service(saved: any[]) {
  const never = async () => assert.fail('owner-only data read for a site report');
  return new ReportServiceImpl(
    { search: async () => entries } as any,
    {
      activeOf: async () => [
        { id: 's1', name: 'Aakar Site' },
        { id: 's2', name: 'Other' },
      ],
    } as any,
    { ofCompany: async () => [{ id: 'u1', name: 'Akr Long' }] } as any,
    { byId: async () => ({ id: 'c1', name: 'Aakar' }) } as any,
    {
      search: async () => [
        { siteId: 's1', status: 'VERIFIED', dealerName: 'Gupta', items: [{ name: 'Line Powder', qty: 2, unit: 'bag' }], createdAt: at(12) },
        { siteId: 's2', status: 'DISPUTED', dealerName: 'X', items: [], createdAt: at(12) },
      ],
    } as any,
    { onDay: async () => [] } as any,
    { pending: never } as any,
    { between: never } as any,
    { wallets: async () => [{ siteId: 's1', holderId: 'u1', balance: 350 }] } as any,
    { owner: async () => ({ name: 'Vedprakash' }) } as any,
    { save: async (m: any) => (saved.push(m), { id: 'm1', ...m }) } as any,
  );
}

describe('site report', () => {
  test('only the supervisor’s sites, each expense in time order', async () => {
    const s = await service([]).build('c1', '2026-12-31', ['s1']);
    assert.deepEqual(
      s.sites.map((x) => x.name),
      ['Aakar Site'],
    );
    assert.equal(s.totals.all, 650);
    assert.deepEqual(
      s.sites[0].expenses.map((e) => [e.item, e.amount, e.by]),
      [
        ['Chai', 150, 'Akr Long'],
        ['Diesel', 500, 'Akr Long'],
      ],
    );
    assert.deepEqual(s.materialCounts, { VERIFIED: 1, PENDING: 0, DISPUTED: 0 });
    assert.deepEqual(s.pendingUpi, []);
    assert.deepEqual(s.alerts, []);
  });

  test('renders a Site Report PDF', async () => {
    const saved: any[] = [];
    const r = service(saved);
    const s = await r.build('c1', '2026-12-31', ['s1']);
    await r.pdf(s, '919', 'c1', 'hinglish', true);
    assert.equal(saved[0].filename, 'OCTO_Site_Report_2026-12-31.pdf');
    assert.equal(saved[0].buffer.subarray(0, 4).toString(), '%PDF');
  });
});

describe('which day', () => {
  const now = new Date('2027-01-01T06:00:00Z');
  test('"kal ka material aur kharcha pdf" is yesterday', () => assert.equal(reportDay(null, 'kal ka material aur kharcha pdf', now), '2026-12-31'));
  test('Gemini YESTERDAY is yesterday', () => assert.equal(reportDay({ query: { name: null, period: 'YESTERDAY' } } as any, 'pdf', now), '2026-12-31'));
  test('"pdf bhejo" is today', () => assert.equal(reportDay(null, 'pdf bhejo', now), '2027-01-01'));
});

describe('which day: the real "do din pehle ka pdf chahiye" at 00:13 on 2 Jan', () => {
  const now = new Date('2027-01-01T18:43:00Z'); // 2 Jan 00:13 IST
  const cases: [string, string][] = [
    ['do din pehle ka pdf chahiye', '2026-12-31'],
    ['2 din pahle ka report', '2026-12-31'],
    ['teen din pehle ka pdf', '2026-12-30'],
    ['3 days ago report', '2026-12-30'],
    ['parso ka pdf', '2026-12-31'],
    ['kal ka pdf', '2027-01-01'],
    ['31 dec ka pdf', '2026-12-31'],
    ['pdf 28 december', '2026-12-28'],
    ['dec 29 report', '2026-12-29'],
    ['30/12 ka report', '2026-12-30'],
    ['30 tarikh ka pdf', '2026-12-30'],
    ['2 bag cement wala pdf', '2027-01-02'],
    ['pdf bhejo', '2027-01-02'],
  ];
  for (const [t, want] of cases) test(`"${t}" → ${want}`, () => assert.equal(reportDay(null, t, now), want));
  test('Gemini reportDate wins', () => assert.equal(reportDay({ reportDate: '2026-12-31' } as any, 'pdf', now), '2026-12-31'));
  test('a future date from the AI is ignored', () => assert.equal(reportDay({ reportDate: '2027-01-05' } as any, 'pdf', now), '2027-01-02'));
  test('nonsense from the AI falls back to the text', () => assert.equal(reportDay({ reportDate: 'kal' } as any, 'do din pehle', now), '2026-12-31'));
});

describe('supervisor asks for the PDF', () => {
  test('gets a document of their sites, not the one-line balance', async () => {
    const replies: any[] = [];
    const calls: any[] = [];
    const reports = {
      build: async (...a: any[]) => (
        calls.push(a),
        { dateLabel: '31 Dec', totals: { all: 650 }, sites: [{ wallets: [{ engineer: 'Akr Long' }, { engineer: 'Someone Else' }] }] }
      ),
      pdf: async (s: any, _p: string, _c: string, _l: string, forSite: boolean) => (
        calls.push({ forSite, wallets: s.sites[0].wallets.length }),
        { id: 'm1', filename: 'f.pdf' }
      ),
    };
    const ledger = { walletBalance: async () => ({ given: 500, spent: 650, balance: -150 }) };
    const flow = new ReportFlow(reports as any, {} as any, ledger as any, {} as any, {} as any, {} as any);
    const turn = {
      user: { id: 'u1', role: 'SUPERVISOR', name: 'Akr Long', phone: '919' },
      company: { id: 'c1' },
      sites: [{ id: 's1', name: 'Aakar Site' }],
      lang: 'hinglish',
      msg: { text: 'pdf Nahi milaga he kya' },
      reply: async (m: any) => replies.push(m),
    } as any;
    await flow.routes().intents!.REPORT!(turn, { intent: 'REPORT' } as any);
    assert.deepEqual(calls[0].slice(2), [['s1']]);
    assert.deepEqual(calls[1], { forSite: true, wallets: 1 });
    assert.equal(replies[0].kind, 'document');
    assert.match(replies[0].caption, /Site Report · 31 Dec/);
    assert.match(replies[0].caption, /Aakar Site: mila/);
  });
});
