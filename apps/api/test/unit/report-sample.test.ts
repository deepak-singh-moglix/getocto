// The sample Malik Summary a new owner gets after adding the first site.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ReportServiceImpl, sampleSummary } from '../../src/flows/report.service.impl';
import { ADMIN } from '../../src/flows/text/admin.text';

const report = new (ReportServiceImpl as any)() as ReportServiceImpl;
const now = new Date('2026-12-27T08:00:00Z');

describe('sampleSummary', () => {
  const s = sampleSummary('Gupta Builders', 'Sector 21', now);
  test('uses the firm, the site and today', () => {
    assert.equal(s.companyName, 'Gupta Builders');
    assert.equal(s.sites[0].name, 'Sector 21');
    assert.equal(s.dateKey, '2026-12-27');
  });
  test('totals add up', () => {
    assert.equal(s.totals.all, s.totals.cash + s.totals.upi);
    const site = s.sites[0];
    assert.equal(
      site.byCategory.reduce((a, c) => a + c.amount, 0),
      site.cash + site.upi,
    );
  });
});

describe('sample message', () => {
  for (const lang of ['hinglish', 'en'] as const) {
    test(`${lang}: says it is a sample and shows the summary`, () => {
      const msg = ADMIN(lang).sampleSummary(report.text(sampleSummary('Gupta Builders', 'Sector 21', now), lang));
      assert.match(msg, /\*sample\*/);
      assert.match(msg, /Gupta Builders/);
      assert.match(msg, /Sector 21\* — Rs\. 10,700|Sector 21\* — ₹10,700/);
      assert.match(msg, lang === 'en' ? /Owner Summary/ : /Malik Summary/);
    });
  }
});
