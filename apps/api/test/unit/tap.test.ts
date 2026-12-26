// Tap journeys: pickers fit WhatsApp's limits, menus only point at real routes, amounts parse.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { OutboundMessage } from '../../src/channels/channel.types';
import { MENUS, menuMessage, SITE_ACTIONS, TIPS } from '../../src/flows/menu';
import { summaryMessages } from '../../src/flows/report.flow';
import { parseRecipient } from '../../src/core/sharing.service';
import { isTapIntent, parseAmount } from '../../src/flows/tap';
import { choose } from '../../src/flows/turn';

describe('parseAmount: the one thing a tap cannot give', () => {
  for (const [text, want] of [
    ['3500', 3500],
    ['₹3,500', 3500],
    ['Rs. 50000', 50000],
    ['1,20,000', 120000],
    ['3.5k', 3500],
    ['35 hazar', 35000],
    ['1.2 lakh', 120000],
    ['3500 tha', 3500],
    ['bas 900 rupaye', 900],
  ] as const) {
    test(`"${text}" → ${want}`, () => assert.equal(parseAmount(text), want));
  }
  for (const text of ['', 'kal dunga', 'Rakesh ko 5000 diye', '0', 'skip', '50000 cement aur 300 diesel']) {
    test(`"${text}" is not an amount on its own`, () => assert.equal(parseAmount(text), null));
  }
});

describe('choose: buttons for 3, a list beyond', () => {
  const opts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `x:${i}`, title: `Bahut lamba dealer naam number ${i}` }));
  test('3 choices are buttons, titles ≤ 20', () => {
    const m = choose('?', opts(3));
    assert.equal(m.kind, 'buttons');
    if (m.kind === 'buttons') assert.ok(m.buttons.every((b) => b.title.length <= 20));
  });
  test('12 choices are a list of 10 rows, titles ≤ 24', () => {
    const m = choose('?', opts(12));
    assert.equal(m.kind, 'list');
    if (m.kind === 'list') {
      assert.equal(m.sections[0].rows.length, 10);
      assert.ok(m.sections[0].rows.every((r) => r.title.length <= 24));
    }
  });
});

describe('menus', () => {
  for (const [role, rows] of Object.entries(MENUS)) {
    test(`${role}: at most 10 rows within WhatsApp limits`, () => {
      assert.ok(rows.length <= 10);
      for (const r of rows) assert.ok(r.title.length <= 24 && r.description.length <= 72, r.title);
    });
    test(`${role}: every row points at something that exists`, () => {
      for (const { id } of rows) {
        const [action, arg] = id.split(':');
        if (action === 'go') assert.ok(isTapIntent(arg), id);
        if (action === 'tip') assert.ok(TIPS[arg], id);
        if (action === 'at_site') assert.ok(SITE_ACTIONS.has(arg), id);
      }
    });
  }
  test('the menu is a list under the given text', () => {
    const m = menuMessage('OWNER', 'Kya karna hai?');
    assert.ok(m.kind === 'list' && m.text === 'Kya karna hai?');
  });
});

describe('summary: next steps as taps', () => {
  const doc: OutboundMessage = { kind: 'document', mediaId: 'x', filename: 's.pdf' };
  test('a short summary carries the buttons itself', () => {
    const [m] = summaryMessages('Aaj ka kharcha Rs. 42,300', 3, doc);
    assert.ok(m.kind === 'buttons' && m.buttons[0].id === 'upi_next' && m.buttons[0].title.length <= 20);
  });
  test('no pending UPI, no tag button', () => {
    const [m] = summaryMessages('Aaj ka kharcha', 0, doc);
    assert.ok(m.kind === 'buttons' && !m.buttons.some((b) => b.id === 'upi_next'));
  });
  test('Share PDF: three buttons at most, Share always there', () => {
    for (const upi of [0, 3]) {
      const [m] = summaryMessages('Aaj ka kharcha', upi, doc);
      assert.ok(m.kind === 'buttons' && m.buttons.length <= 3 && m.buttons.some((b) => b.id === 'share_pdf:x' && b.title.length <= 20));
    }
  });
  test('a summary over 1024 characters goes as text, buttons after the PDF', () => {
    const ms = summaryMessages('x'.repeat(1100), 1, doc);
    assert.deepEqual(
      ms.map((m) => m.kind),
      ['text', 'document', 'buttons'],
    );
  });
});

describe('share: name and number from one message', () => {
  const cases: [string, { name: string; phone: string } | null][] = [
    ['Gupta CA 98100 11111', { name: 'Gupta CA', phone: '9810011111' }],
    ['9810011111 Gupta CA', { name: 'Gupta CA', phone: '9810011111' }],
    ['Gupta CA - +91 98100-11111', { name: 'Gupta CA', phone: '9810011111' }],
    ['Sharma ji ko bhejo 919810011111', { name: 'Sharma ji', phone: '9810011111' }],
    ['98100 11111', null],
    ['Gupta CA', null],
    ['Gupta 12345', null],
  ];
  for (const [text, want] of cases) test(`"${text}"`, () => assert.deepEqual(parseRecipient(text), want));
});
