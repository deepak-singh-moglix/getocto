import { BadRequestException, Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { inr, istDateKey, istDateLabel, istTime } from '../common/util';
import { PortalReportService } from './portal-report.service';
import type { DealerAccount, LedgerRow, Overview, PortalMe, SiteDetail } from '@octo/shared';
import { Wire } from '../common/wire';
import { PortalService, Range } from './portal.service';

/** The portal's answer as the browser gets it: ids and dates as strings. */
const plain = <T>(v: Wire<T>): T => JSON.parse(JSON.stringify(v));

export const REPORT_TYPES = ['summary', 'ledger', 'materials', 'labour', 'dealers'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

/** Quote cells; neutralise leading = + - @ so a spreadsheet never runs them as formulas. */
function cell(v: unknown) {
  let s = v instanceof Date ? istDateKey(v) : String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csv = (head: string[], rows: unknown[][]) => '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
export const RECEIPT_LABEL: Record<string, string> = {
  VERIFIED: 'Confirmed',
  DISPUTED: 'Disputed',
  PENDING_DEALER: 'Waiting for dealer',
  AWAITING_DEALER_PHONE: 'Dealer number needed',
};
export const JOB_LABEL: Record<string, string> = { PENDING_VERIFY: 'Waiting for site check', VERIFIED: 'Verified', REJECTED: 'Rejected', PAID: 'Paid' };
/** The built-in PDF font has no emoji or Indic glyphs: drop them rather than print garbage. */
const pdfText = (s: string) =>
  s
    .replace(/[^\x20-\x7E\u00A0-\u00FF\n\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
const safe = (s: string) => s.replace(/[^\w-]+/g, '_').replace(/^_|_$/g, '');

/** Downloadable reports for the owner portal: CSV for spreadsheets, a PDF for sharing. */
@Injectable()
export class PortalReportServiceImpl implements PortalReportService {
  constructor(private readonly portal: PortalService) {}

  async csv(phone: string, type: string, r: Range, siteId?: string) {
    if (!REPORT_TYPES.includes(type as ReportType)) throw new BadRequestException('Unknown report');
    const me = plain<PortalMe>(await this.portal.me(phone));
    const site = siteId ? me.sites.find((s) => s.id === siteId) : null;
    if (siteId && !site) throw new BadRequestException('Site not found');
    const scope = site ? safe(site.name) : 'all_sites';
    const filename = `OCTO_${safe(me.company)}_${type}_${scope}_${r.from}_to_${r.to}.csv`;
    const sites = site ? [site] : me.sites;

    if (type === 'summary') {
      const o = plain<Overview>(await this.portal.overview(phone, r));
      const rows = o.sites.filter((s) => sites.some((x) => x.id === s.id));
      return {
        filename,
        body: csv(
          [
            'Site',
            'Spend',
            'Cash',
            'UPI',
            'Cash given to engineers',
            'Cash with engineers now',
            'Deliveries',
            'Disputed',
            'Labour man-days',
            'Progress days',
            'Top category',
          ],
          rows.map((s) => [
            s.name,
            s.spend,
            s.cash,
            s.upi,
            s.imprest,
            s.cashWithEngineers,
            s.deliveries,
            s.disputed,
            s.manDays,
            s.progressDays,
            s.categories[0] ? `${s.categories[0].label} ${s.categories[0].amount}` : '',
          ]),
        ),
      };
    }
    if (type === 'ledger') {
      const rows = plain<LedgerRow[]>(await this.portal.ledgerRows(phone, r, siteId));
      return {
        filename,
        body: csv(
          ['Date', 'Time', 'Site', 'Type', 'Mode', 'Category', 'Item', 'Qty', 'Unit', 'Amount', 'Paid to', 'Cash holder', 'Entered by'],
          rows.map((e) => [
            istDateKey(new Date(e.at)),
            istTime(new Date(e.at)),
            e.site,
            e.kind === 'IMPREST' ? 'Cash given' : 'Expense',
            e.mode,
            e.category,
            e.item,
            e.qty ?? '',
            e.unit ?? '',
            e.amount,
            e.paidTo ?? '',
            e.holder,
            e.by,
          ]),
        ),
      };
    }
    if (type === 'materials') {
      const lines: unknown[][] = [];
      for (const s of sites) {
        const d = plain<SiteDetail>(await this.portal.site(phone, s.id, r));
        for (const m of d.materials.deliveries)
          lines.push([
            istDateKey(new Date(m.at)),
            s.name,
            m.dealer,
            m.items,
            m.challan ?? '',
            m.amount ?? '',
            RECEIPT_LABEL[m.status] ?? m.status,
            m.dispute ?? '',
            m.by,
          ]);
      }
      return { filename, body: csv(['Date', 'Site', 'Dealer', 'Items', 'Challan', 'Bill amount', 'Status', 'Dispute note', 'Logged by'], lines) };
    }
    if (type === 'labour') {
      const lines: unknown[][] = [];
      for (const s of sites) {
        const d = plain<SiteDetail>(await this.portal.site(phone, s.id, r));
        for (const a of d.labour.days) lines.push([a.date, s.name, a.heads, a.present.join('; '), a.by, a.located ? 'Yes' : 'No']);
        for (const t of d.labour.trades)
          lines.push([
            istDateKey(new Date(t.at)),
            s.name,
            '',
            `${t.trade} (${t.type}) ${t.kind === 'PAYOUT' ? 'payment request' : 'work'}: ${t.work ?? ''} ${t.amount ? 'Rs ' + t.amount : ''} — ${JOB_LABEL[t.status] ?? t.status}`,
            '',
            '',
          ]);
      }
      lines.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      return { filename, body: csv(['Date', 'Site', 'Head count', 'Present / subcontractor work', 'Reported by', 'Location shared'], lines) };
    }
    // dealers
    const ds = plain<DealerAccount[]>(await this.portal.dealers(phone));
    return {
      filename: `OCTO_${safe(me.company)}_dealers_${istDateKey()}.csv`,
      body: csv(
        ['Dealer', 'Phone', 'Billed', 'Paid', 'Due', 'Deliveries without bill amount', 'Deliveries not confirmed'],
        ds.map((d) => [d.name, d.phone ?? '', d.billed, d.paid, d.due, d.unpriced, d.pending]),
      ),
    };
  }

  /** A shareable PDF: all sites (or one site) for the range. */
  async pdf(phone: string, r: Range, siteId?: string) {
    const me = plain<PortalMe>(await this.portal.me(phone));
    const site = siteId ? me.sites.find((s) => s.id === siteId) : null;
    if (siteId && !site) throw new BadRequestException('Site not found');
    const o = plain<Overview>(await this.portal.overview(phone, r));
    const rows = site ? o.sites.filter((s) => s.id === site.id) : o.sites;
    const detail = site ? plain<SiteDetail>(await this.portal.site(phone, site.id, r)) : null;
    const dealers =
      !site && me.role === 'OWNER'
        ? plain<DealerAccount[]>(await this.portal.dealers(phone))
            .filter((d) => d.due > 0)
            .slice(0, 12)
        : [];
    const title = site ? `${site.name} site report` : 'All sites report';
    const period = r.from === r.to ? istDateLabel(r.from) : `${istDateLabel(r.from)} – ${istDateLabel(r.to)}`;

    const body = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true, info: { Title: `OCTO ${title} ${r.from} to ${r.to}` } });
      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      const W = doc.page.width - 72;
      const ink = '#1f2a37';
      const muted = '#6b7280';
      const brand = '#0f766e';
      const bottom = doc.page.height - 50;
      let y = 0;
      const ensure = (h: number) => {
        if (y + h > bottom) {
          doc.addPage();
          y = 40;
        }
      };

      doc.rect(0, 0, doc.page.width, 72).fill(brand);
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text('OCTO', 36, 20);
      doc.font('Helvetica').fontSize(10).text(pdfText(title), 36, 46);
      doc
        .font('Helvetica-Bold')
        .fontSize(13)
        .text(pdfText(me.company), 200, 20, { width: W - 164, align: 'right' });
      doc
        .font('Helvetica')
        .fontSize(10)
        .text(period, 200, 40, { width: W - 164, align: 'right' });
      y = 88;

      const k = site && detail ? detail.kpis : o.kpis;
      const kpis: [string, string][] = [
        ['Total spend', inr(k.spend)],
        ['Cash / UPI', `${inr(k.cash)} / ${inr(k.upi)}`],
        ['With engineers', inr(k.cashWithEngineers)],
        ['Deliveries', `${k.deliveries}${k.disputed ? ` (${k.disputed} disputed)` : ''}`],
        ['Labour man-days', String(k.manDays)],
      ];
      const kw = W / kpis.length;
      kpis.forEach(([a, b], i) => {
        const x = 36 + i * kw;
        doc.roundedRect(x + 2, y, kw - 4, 54, 4).fill('#f1f5f9');
        doc
          .fillColor(muted)
          .font('Helvetica')
          .fontSize(7.5)
          .text(a.toUpperCase(), x + 9, y + 8, { width: kw - 18 });
        doc
          .fillColor(ink)
          .font('Helvetica-Bold')
          .fontSize(10)
          .text(b, x + 9, y + 21, { width: kw - 18 });
      });
      y += 70;

      const heading = (t: string) => {
        ensure(40);
        doc.fillColor(brand).font('Helvetica-Bold').fontSize(11.5).text(t, 36, y);
        y = doc.y + 3;
        doc
          .moveTo(36, y)
          .lineTo(36 + W, y)
          .lineWidth(0.5)
          .strokeColor('#cbd5e1')
          .stroke();
        y += 6;
      };
      const table = (cols: { h: string; w: number; right?: boolean }[], data: string[][]) => {
        const row = (cells: string[], bold = false, shade = false) => {
          const h =
            Math.max(
              ...cells.map((c, i) =>
                doc
                  .font(bold ? 'Helvetica-Bold' : 'Helvetica')
                  .fontSize(8.5)
                  .heightOfString(pdfText(c), { width: cols[i]!.w * W - 8 }),
              ),
            ) + 7;
          ensure(h);
          if (shade) doc.rect(36, y - 2, W, h).fill('#f8fafc');
          let x = 36;
          cells.forEach((c, i) => {
            doc
              .fillColor(bold ? muted : ink)
              .font(bold ? 'Helvetica-Bold' : 'Helvetica')
              .fontSize(8.5)
              .text(pdfText(c), x + 4, y + 1, { width: cols[i]!.w * W - 8, align: cols[i]!.right ? 'right' : 'left' });
            x += cols[i]!.w * W;
          });
          y += h;
        };
        row(
          cols.map((c) => c.h),
          true,
        );
        data.forEach((d, i) => row(d, false, i % 2 === 0));
        y += 8;
      };
      const para = (t: string, color = ink) => {
        ensure(16);
        doc.fillColor(color).font('Helvetica').fontSize(9).text(pdfText(t), 36, y, { width: W });
        y = doc.y + 4;
      };

      heading(site ? 'Spend by category' : 'Sites');
      if (!site) {
        table(
          [
            { h: 'Site', w: 0.22 },
            { h: 'Spend', w: 0.13, right: true },
            { h: 'Cash', w: 0.12, right: true },
            { h: 'UPI', w: 0.12, right: true },
            { h: 'With engineers', w: 0.13, right: true },
            { h: 'Deliveries', w: 0.1, right: true },
            { h: 'Man-days', w: 0.09, right: true },
            { h: 'Progress', w: 0.09, right: true },
          ],
          rows.map((s) => [
            s.name,
            inr(s.spend),
            inr(s.cash),
            inr(s.upi),
            inr(s.cashWithEngineers),
            `${s.deliveries}${s.disputed ? ` (${s.disputed}!)` : ''}`,
            String(s.manDays),
            `${s.progressDays}/${o.range.days}`,
          ]),
        );
        heading('Spend by category');
      }
      const cats = site && detail ? detail.categories : o.categories;
      if (!cats.length) para('No spend recorded in this period.', muted);
      else
        table(
          [
            { h: 'Category', w: 0.6 },
            { h: 'Amount', w: 0.25, right: true },
            { h: 'Share', w: 0.15, right: true },
          ],
          cats.map((c) => [c.label, inr(c.amount), `${Math.round((c.amount / Math.max(1, k.spend)) * 100)}%`]),
        );

      if (detail) {
        heading('Material received (confirmed by dealer)');
        if (!detail.materials.received.length) para('No confirmed deliveries in this period.', muted);
        else
          table(
            [
              { h: 'Material', w: 0.5 },
              { h: 'Quantity', w: 0.3, right: true },
              { h: 'Deliveries', w: 0.2, right: true },
            ],
            detail.materials.received.map((m) => [m.material, `${m.qty} ${m.unit}`.trim(), String(m.deliveries)]),
          );
        const disputes = detail.materials.deliveries.filter((d) => d.status === 'DISPUTED');
        for (const d of disputes) para(`Disputed ${istDateKey(new Date(d.at))}: ${d.items} from ${d.dealer}${d.dispute ? ` — "${d.dispute}"` : ''}`, '#b91c1c');

        heading('Daily progress');
        if (!detail.progress.length) para('No progress reported in this period.', muted);
        for (const p of detail.progress.slice(0, 40)) {
          const labour = [p.mistri != null ? `${p.mistri} mistri` : '', p.beldar != null ? `${p.beldar} beldar` : '', p.other ? `${p.other} other` : '']
            .filter(Boolean)
            .join(', ');
          para(
            `${istDateLabel(p.date)}: ${p.work.join('; ') || 'No work note'}${labour ? `  (${labour})` : ''}${p.photos.length ? `  · ${p.photos.length} photo${p.photos.length === 1 ? '' : 's'}` : ''}`,
          );
        }

        if (detail.engineers.length) {
          heading('Cash with engineers');
          table(
            [
              { h: 'Engineer', w: 0.4 },
              { h: 'Given', w: 0.2, right: true },
              { h: 'Spent', w: 0.2, right: true },
              { h: 'Balance', w: 0.2, right: true },
            ],
            detail.engineers.map((e) => [e.engineer, inr(e.given), inr(e.spent), inr(e.balance)]),
          );
        }
      } else {
        const notes = rows
          .filter((s) => s.lastProgress)
          .map((s) => `${s.name} (${istDateLabel(s.lastProgress!.date)}): ${s.lastProgress!.work || 'No work note'}`);
        heading('Latest progress');
        if (!notes.length) para('No progress reported yet.', muted);
        for (const n of notes) para(n);
        if (dealers.length) {
          heading('Dealer balances (due)');
          table(
            [
              { h: 'Dealer', w: 0.4 },
              { h: 'Billed', w: 0.2, right: true },
              { h: 'Paid', w: 0.2, right: true },
              { h: 'Due', w: 0.2, right: true },
            ],
            dealers.map((d) => [d.name, inr(d.billed), inr(d.paid), inr(d.due)]),
          );
        }
        if (o.attention.length) {
          heading('Needs attention');
          for (const a of o.attention.slice(0, 15)) para(`• ${a.text}`);
        }
      }

      const pages = doc.bufferedPageRange();
      for (let i = 0; i < pages.count; i++) {
        doc.switchToPage(pages.start + i);
        doc.page.margins.bottom = 0; // the footer sits below the text area
        doc
          .fillColor(muted)
          .font('Helvetica')
          .fontSize(7.5)
          .text(`Generated by OCTO on ${istDateLabel(istDateKey())}, ${istTime(new Date())} · page ${i + 1} of ${pages.count}`, 36, doc.page.height - 30, {
            width: W,
            align: 'center',
            lineBreak: false,
          });
      }
      doc.end();
    });
    return { filename: `OCTO_${safe(me.company)}_${site ? safe(site.name) : 'all_sites'}_${r.from}_to_${r.to}.pdf`, body };
  }
}
