// Stock register: the balance check, units, the tally, and reading stock messages offline.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { RegisterLine } from '../../src/common/types';
import { HeuristicEngine } from '../../src/ai/heuristic.engine';
import { parseRegister, registerDate, stockQuestion, stockUsed } from '../../src/ai/heuristic.stock';
import { checkRows, materialKey, mismatchLines, normQty, registerTable } from '../../src/flows/stock';
import { planLines, stockMessage, withDates, withOpening } from '../../src/flows/stock.flow';
import { Move, tally } from '../../src/flows/stock.service.impl';

// The cement page from the photo: O.B. 189, used 99 → 90, used 90 → Nil, 200 in, 155 used → 45.
const PAGE = [
  { dateKey: '2026-10-01', opening: 189 },
  { dateKey: '2026-10-01', used: 99, balance: 90 },
  { dateKey: '2026-10-03', used: 90, balance: 0 },
  { dateKey: '2026-10-05', received: 200, used: 155, balance: 45 },
];

describe('checkRows: every written balance against the line before', () => {
  test('the photo page adds up', () => assert.ok(checkRows(PAGE).every((c) => c.ok)));
  test('one misread number flags that line only', () => {
    const rows = PAGE.map((r, i) => (i === 3 ? { ...r, used: 150 } : r));
    const checks = checkRows(rows);
    assert.deepEqual(
      checks.map((c) => c.ok),
      [true, true, true, false],
    );
    assert.equal(checks[3].expected, 50);
    assert.match(mismatchLines(rows, 'bori')[0], /register mein 45 bori, hisaab se 50 bori/);
  });
  test('a misread balance does not flag the lines after it', () => {
    const rows = PAGE.map((r, i) => (i === 1 ? { ...r, balance: 80 } : r));
    assert.deepEqual(
      checkRows(rows).map((c) => c.ok),
      [true, false, false, true],
    );
  });
  test('the table is monospace and short enough for a WhatsApp body', () => {
    const t = registerTable(PAGE);
    assert.ok(t.startsWith('```') && t.endsWith('```'));
    assert.ok(t.includes('05 Oct') && t.includes(' 200 ') && t.length < 300);
  });
});

describe('materials and units', () => {
  for (const [name, key] of [
    ['UltraTech PPC Cement', 'cement'],
    ['TMT sariya 12mm', 'sariya'],
    ['Badarpur', 'ret'],
    ['Gitti', 'rodi'],
    ['Eent', 'eent'],
    ['Tile adhesive', 'tile adhesive'],
  ]) {
    test(`${name} → ${key}`, () => assert.equal(materialKey(name).key, key));
  }
  test('kg of sariya counts in ton', () => assert.deepEqual(normQty('sariya', 5000, 'kg'), { qty: 5, unit: 'ton' }));
  test('bags of cement count in bori', () => assert.deepEqual(normQty('cement', 50, 'bags'), { qty: 50, unit: 'bori' }));
  test('no unit takes the material default', () => assert.deepEqual(normQty('cement', 50, null), { qty: 50, unit: 'bori' }));
});

describe('tally: an opening restarts the count from its day', () => {
  const mv = (dateKey: string, kind: Move['kind'], qty: number): Move => ({ key: 'cement', material: 'Cement', unit: 'bori', dateKey, kind, qty });
  test('the photo page ends at 45', () => {
    const moves = [
      mv('2026-10-01', 'OPENING', 189),
      mv('2026-10-01', 'USED', 99),
      mv('2026-10-03', 'USED', 90),
      mv('2026-10-05', 'IN', 200),
      mv('2026-10-05', 'USED', 155),
    ];
    assert.equal(tally(moves).get('cement|bori')?.qty, 45);
  });
  test('deliveries before the opening are already in it', () => {
    const moves = [mv('2026-09-20', 'IN', 500), mv('2026-10-01', 'OPENING', 189), mv('2026-10-02', 'USED', 9)];
    assert.equal(tally(moves).get('cement|bori')?.qty, 180);
  });
  test('without an opening it is in − out', () => {
    assert.equal(tally([mv('2026-10-01', 'IN', 100), mv('2026-10-02', 'USED', 30), mv('2026-10-02', 'OUT', 20)]).get('cement|bori')?.qty, 50);
  });
});

describe('reading stock messages offline', () => {
  test('a typed register page', () => {
    const r = parseRegister(
      'Register cement\nOB 189 1/10\n1/10 kharch 99 bacha 90\n3/10 kharch 90 bacha nil\n5/10 aaya 200 kharch 155 bacha 45',
      '2026-12-20',
    )!;
    assert.equal(r.material, 'Cement');
    assert.equal(r.rows.length, 4);
    assert.deepEqual(r.rows[0], { date: '2026-10-01', opening: 189, received: null, used: null, balance: null });
    assert.equal(r.rows[2].balance, 0);
    assert.deepEqual([r.rows[3].received, r.rows[3].used, r.rows[3].balance], [200, 155, 45]);
  });
  test('a day still ahead this year is last year', () => assert.equal(registerDate('28/12 kharch 5', '2026-12-20'), '2025-12-28'));
  test('a two-digit year', () => assert.equal(registerDate('5-10-26', '2027-01-02'), '2026-10-05'));
  test('"cement kitna bacha" is stock', () => assert.equal(stockQuestion(' cement kitna bacha ')?.query?.material, 'Cement'));
  test('cash left is not stock', () => assert.equal(stockQuestion(' raju ke paas kitna cash bacha '), null));
  test('use with units', () => {
    const u = stockUsed(' aaj 50 bori cement laga aur 2 trolley ret bhi lagi ')!;
    assert.deepEqual(u.material?.items, [
      { material: 'Cement', qty: 50, unit: 'bori' },
      { material: 'Ret', qty: 2, unit: 'trolley' },
    ]);
  });
  test('a question or money is not use', () => {
    assert.equal(stockUsed(' cement kitna laga '), null);
    assert.equal(stockUsed(' cement laga rs 5000 '), null);
  });

  const engine = new HeuristicEngine();
  const ctx = { role: 'SUPERVISOR' as const, sites: ['Jhatikara'], engineers: ['Sunil'], dealers: ['Rakesh Traders'], today: '2026-12-20' };
  for (const [text, intent] of [
    ['Jhatikara site pe kitna cement bacha', 'STOCK'],
    ['stock dikhao', 'STOCK'],
    ['aaj 40 bori cement laga PCC mein', 'STOCK_USED'],
    ['Raju ke paas kitna cash bacha hai', 'BALANCE'],
    ['is mahine kitna cement aaya', 'MATERIAL_TOTAL'],
    ['200 bori cement aaya Rakesh Traders se', 'MATERIAL_RECEIPT'],
    ['Cement 2 bori 900', 'EXPENSE'],
    ['50 bori cement chahiye', 'INDENT'],
  ] as const) {
    test(`"${text}" → ${intent}`, async () => assert.equal((await engine.interpret({ text }, ctx)).intent, intent));
  }
});

describe('withDates: every line gets a day', () => {
  test('an undated O.B. takes the first date, a blank date repeats the line above', () => {
    const rows = withDates([{ opening: 50 }, { date: '2026-10-01', used: 10 }, { used: 5 }, { date: '2026-10-03', used: 15 }]);
    assert.deepEqual(
      rows.map((r) => r.date),
      ['2026-10-01', '2026-10-01', '2026-10-01', '2026-10-03'],
    );
  });
});

describe('withOpening: a balance-only first line is the opening', () => {
  // How Gemini read the real photo: O.B. 189 in the balance column.
  const read: RegisterLine[] = [
    { date: '2026-10-01', balance: 189, note: 'O.B.' },
    { date: '2026-10-01', used: 99, balance: 90 },
    { date: '2026-10-05', balance: 45, note: 'B/F' },
    { date: '2026-10-06', balance: 40 },
  ];
  const rows = withOpening(read);
  test('O.B. becomes the opening', () => assert.deepEqual([rows[0].opening, rows[0].balance], [189, null]));
  test('a marked B/F line later is an opening too', () => assert.equal(rows[2].opening, 45));
  test('an unmarked balance-only line stays a balance', () => assert.deepEqual([rows[3].opening, rows[3].balance], [undefined, 40]));
  test('a line with use keeps its balance', () => assert.equal(rows[1].balance, 90));
});

describe('replies fit WhatsApp', () => {
  test('plan lines say what is new and what is already there', () => {
    const lines = planLines(
      {
        key: 'cement',
        unit: 'bori',
        opening: { dateKey: '2026-10-01', qty: 189, already: false },
        used: [
          { dateKey: '2026-10-01', qty: 99, note: null, same: true, replaces: 0 },
          { dateKey: '2026-10-05', qty: 155, note: null, same: false, replaces: 1 },
        ],
        received: [{ dateKey: '2026-10-05', qty: 200, dealerName: null, duplicate: true }],
        before: 0,
        after: 45,
        lastWritten: 45,
      },
      'Cement',
    ).join('\n');
    assert.match(lines, /Kharch 1 din: 155 bori \(1 din ki purani entry badlegi\)/);
    assert.match(lines, /1 din ka kharch pehle se same/);
    assert.match(lines, /1 delivery pehle se logged/);
    assert.match(lines, /0 bori → \*45 bori\*/);
  });
  test('stock reply warns before material runs out', () => {
    const m = stockMessage('Jhatikara', [{ key: 'cement', material: 'Cement', unit: 'bori', qty: 45, perDay: 115, daysLeft: 0 }]);
    assert.equal(m.kind, 'buttons');
    if (m.kind === 'buttons') {
      assert.match(m.text, /Cement 3 din mein khatam/);
      assert.ok(m.text.length < 1024);
    }
  });
});
