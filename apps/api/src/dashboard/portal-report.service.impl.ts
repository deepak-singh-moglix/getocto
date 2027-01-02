import { BadRequestException, Injectable } from '@nestjs/common';
import { PDF_MUTED, PDF_RED, PdfReport } from '../common/pdf';
import { inr, istDateKey, istDateLabel, istTime } from '../common/util';
import { PortalReportService } from './portal-report.service';
import type { DealerAccount, LedgerRow, Overview, PortalMe, SiteDetail } from '@octo/shared';
import { Wire } from '../common/wire';
import { PortalLedgerService } from './portal-ledger.service';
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
const safe = (s: string) => s.replace(/[^\w-]+/g, '_').replace(/^_|_$/g, '');

/** What one CSV download needs: the caller, the sites in scope and the range. */
interface CsvScope {
  phone: string;
  r: Range;
  siteId?: string;
  sites: PortalMe['sites'];
}
type Table = { head: string[]; rows: unknown[][] };

/** What the PDF draws: the portal's numbers for the range, for all sites or one. */
interface PdfData {
  me: PortalMe;
  o: Overview;
  site: PortalMe['sites'][number] | null;
  rows: Overview['sites'];
  detail: SiteDetail | null;
  dealers: DealerAccount[];
}

/** Downloadable reports for the owner portal: CSV for spreadsheets, a PDF for sharing. */
@Injectable()
export class PortalReportServiceImpl implements PortalReportService {
  constructor(
    private readonly portal: PortalService,
    private readonly ledgerRows: PortalLedgerService,
  ) {}

  private readonly tables: Record<Exclude<ReportType, 'dealers'>, (c: CsvScope) => Promise<Table>> = {
    summary: (c) => this.summaryTable(c),
    ledger: (c) => this.ledgerTable(c),
    materials: (c) => this.materialsTable(c),
    labour: (c) => this.labourTable(c),
  };

  async csv(phone: string, type: string, r: Range, siteId?: string) {
    if (!REPORT_TYPES.includes(type as ReportType)) throw new BadRequestException('Unknown report');
    const me = plain<PortalMe>(await this.portal.me(phone));
    if (type === 'dealers') {
      const t = await this.dealersTable(phone);
      return { filename: `OCTO_${safe(me.company)}_dealers_${istDateKey()}.csv`, body: csv(t.head, t.rows) };
    }
    const site = siteId ? me.sites.find((s) => s.id === siteId) : null;
    if (siteId && !site) throw new BadRequestException('Site not found');
    const scope = site ? safe(site.name) : 'all_sites';
    const t = await this.tables[type as Exclude<ReportType, 'dealers'>]({ phone, r, siteId, sites: site ? [site] : me.sites });
    return { filename: `OCTO_${safe(me.company)}_${type}_${scope}_${r.from}_to_${r.to}.csv`, body: csv(t.head, t.rows) };
  }

  private async summaryTable({ phone, r, sites }: CsvScope): Promise<Table> {
    const o = plain<Overview>(await this.portal.overview(phone, r));
    const rows = o.sites.filter((s) => sites.some((x) => x.id === s.id));
    return {
      head: [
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
      rows: rows.map((s) => [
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
    };
  }

  private async ledgerTable({ phone, r, siteId }: CsvScope): Promise<Table> {
    const rows = plain<LedgerRow[]>(await this.ledgerRows.rows(phone, r, siteId));
    return {
      head: ['Date', 'Time', 'Site', 'Type', 'Mode', 'Category', 'Item', 'Qty', 'Unit', 'Amount', 'Paid to', 'Cash holder', 'Entered by'],
      rows: rows.map((e) => [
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
    };
  }

  private async materialsTable({ phone, r, sites }: CsvScope): Promise<Table> {
    const rows: unknown[][] = [];
    for (const s of sites) {
      const d = plain<SiteDetail>(await this.portal.site(phone, s.id, r));
      for (const m of d.materials.deliveries)
        rows.push([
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
    return { head: ['Date', 'Site', 'Dealer', 'Items', 'Challan', 'Bill amount', 'Status', 'Dispute note', 'Logged by'], rows };
  }

  private async labourTable({ phone, r, sites }: CsvScope): Promise<Table> {
    const rows: unknown[][] = [];
    for (const s of sites) {
      const d = plain<SiteDetail>(await this.portal.site(phone, s.id, r));
      for (const a of d.labour.days) rows.push([a.date, s.name, a.heads, a.present.join('; '), a.by, a.located ? 'Yes' : 'No']);
      for (const t of d.labour.trades) {
        const what = `${t.trade} (${t.type}) ${t.kind === 'PAYOUT' ? 'payment request' : 'work'}: ${t.work ?? ''} ${t.amount ? 'Rs ' + t.amount : ''} — ${JOB_LABEL[t.status] ?? t.status}`;
        rows.push([istDateKey(new Date(t.at)), s.name, '', what, '', '']);
      }
    }
    rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    return { head: ['Date', 'Site', 'Head count', 'Present / subcontractor work', 'Reported by', 'Location shared'], rows };
  }

  private async dealersTable(phone: string): Promise<Table> {
    const ds = plain<DealerAccount[]>(await this.portal.dealers(phone));
    return {
      head: ['Dealer', 'Phone', 'Billed', 'Paid', 'Due', 'Deliveries without bill amount', 'Deliveries not confirmed'],
      rows: ds.map((d) => [d.name, d.phone ?? '', d.billed, d.paid, d.due, d.unpriced, d.pending]),
    };
  }

  /** A shareable PDF: all sites (or one site) for the range. */
  async pdf(phone: string, r: Range, siteId?: string) {
    const d = await this.pdfData(phone, r, siteId);
    const title = d.site ? `${d.site.name} site report` : 'All sites report';
    const period = r.from === r.to ? istDateLabel(r.from) : `${istDateLabel(r.from)} – ${istDateLabel(r.to)}`;
    const pdf = new PdfReport(`OCTO ${title} ${r.from} to ${r.to}`);
    pdf.banner({ title: 'OCTO', sub: title }, { title: d.me.company, sub: period });
    const k = d.detail ? d.detail.kpis : d.o.kpis;
    pdf.kpis([
      ['Total spend', inr(k.spend)],
      ['Cash / UPI', `${inr(k.cash)} / ${inr(k.upi)}`],
      ['With engineers', inr(k.cashWithEngineers)],
      ['Deliveries', `${k.deliveries}${k.disputed ? ` (${k.disputed} disputed)` : ''}`],
      ['Labour man-days', String(k.manDays)],
    ]);
    if (!d.site) this.sitesTable(pdf, d);
    this.categories(pdf, d.detail ? d.detail.categories : d.o.categories, k.spend);
    if (d.detail) this.siteSections(pdf, d.detail);
    else this.companySections(pdf, d);
    const body = await pdf.finish((page, pages) => `Generated by OCTO on ${istDateLabel(istDateKey())}, ${istTime(new Date())} · page ${page} of ${pages}`);
    return { filename: `OCTO_${safe(d.me.company)}_${d.site ? safe(d.site.name) : 'all_sites'}_${r.from}_to_${r.to}.pdf`, body };
  }

  private async pdfData(phone: string, r: Range, siteId?: string): Promise<PdfData> {
    const me = plain<PortalMe>(await this.portal.me(phone));
    const site = siteId ? (me.sites.find((s) => s.id === siteId) ?? null) : null;
    if (siteId && !site) throw new BadRequestException('Site not found');
    const o = plain<Overview>(await this.portal.overview(phone, r));
    const detail = site ? plain<SiteDetail>(await this.portal.site(phone, site.id, r)) : null;
    const dealers =
      !site && me.role === 'OWNER'
        ? plain<DealerAccount[]>(await this.portal.dealers(phone))
            .filter((x) => x.due > 0)
            .slice(0, 12)
        : [];
    return { me, o, site, rows: site ? o.sites.filter((s) => s.id === site.id) : o.sites, detail, dealers };
  }

  private sitesTable(pdf: PdfReport, d: PdfData) {
    pdf.heading('Sites');
    pdf.table(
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
      d.rows.map((s) => [
        s.name,
        inr(s.spend),
        inr(s.cash),
        inr(s.upi),
        inr(s.cashWithEngineers),
        `${s.deliveries}${s.disputed ? ` (${s.disputed}!)` : ''}`,
        String(s.manDays),
        `${s.progressDays}/${d.o.range.days}`,
      ]),
    );
  }

  private categories(pdf: PdfReport, cats: Overview['categories'], spend: number) {
    pdf.heading('Spend by category');
    if (!cats.length) return pdf.line('No spend recorded in this period.', { color: PDF_MUTED });
    pdf.table(
      [
        { h: 'Category', w: 0.6 },
        { h: 'Amount', w: 0.25, right: true },
        { h: 'Share', w: 0.15, right: true },
      ],
      cats.map((c) => [c.label, inr(c.amount), `${Math.round((c.amount / Math.max(1, spend)) * 100)}%`]),
    );
  }

  /** One site: material, daily progress and cash with engineers. */
  private siteSections(pdf: PdfReport, detail: SiteDetail) {
    pdf.heading('Material received (confirmed by dealer)');
    if (!detail.materials.received.length) pdf.line('No confirmed deliveries in this period.', { color: PDF_MUTED });
    else
      pdf.table(
        [
          { h: 'Material', w: 0.5 },
          { h: 'Quantity', w: 0.3, right: true },
          { h: 'Deliveries', w: 0.2, right: true },
        ],
        detail.materials.received.map((m) => [m.material, `${m.qty} ${m.unit}`.trim(), String(m.deliveries)]),
      );
    for (const x of detail.materials.deliveries.filter((m) => m.status === 'DISPUTED'))
      pdf.line(`Disputed ${istDateKey(new Date(x.at))}: ${x.items} from ${x.dealer}${x.dispute ? ` — "${x.dispute}"` : ''}`, { color: PDF_RED });

    pdf.heading('Daily progress');
    if (!detail.progress.length) pdf.line('No progress reported in this period.', { color: PDF_MUTED });
    for (const p of detail.progress.slice(0, 40)) {
      const labour = [p.mistri != null ? `${p.mistri} mistri` : '', p.beldar != null ? `${p.beldar} beldar` : '', p.other ? `${p.other} other` : '']
        .filter(Boolean)
        .join(', ');
      const photos = p.photos.length ? `  · ${p.photos.length} photo${p.photos.length === 1 ? '' : 's'}` : '';
      pdf.line(`${istDateLabel(p.date)}: ${p.work.join('; ') || 'No work note'}${labour ? `  (${labour})` : ''}${photos}`);
    }

    if (!detail.engineers.length) return;
    pdf.heading('Cash with engineers');
    pdf.table(
      [
        { h: 'Engineer', w: 0.4 },
        { h: 'Given', w: 0.2, right: true },
        { h: 'Spent', w: 0.2, right: true },
        { h: 'Balance', w: 0.2, right: true },
      ],
      detail.engineers.map((e) => [e.engineer, inr(e.given), inr(e.spent), inr(e.balance)]),
    );
  }

  /** All sites: latest progress, dealer dues and what needs attention. */
  private companySections(pdf: PdfReport, d: PdfData) {
    const notes = d.rows
      .filter((s) => s.lastProgress)
      .map((s) => `${s.name} (${istDateLabel(s.lastProgress!.date)}): ${s.lastProgress!.work || 'No work note'}`);
    pdf.heading('Latest progress');
    if (!notes.length) pdf.line('No progress reported yet.', { color: PDF_MUTED });
    for (const n of notes) pdf.line(n);
    if (d.dealers.length) {
      pdf.heading('Dealer balances (due)');
      pdf.table(
        [
          { h: 'Dealer', w: 0.4 },
          { h: 'Billed', w: 0.2, right: true },
          { h: 'Paid', w: 0.2, right: true },
          { h: 'Due', w: 0.2, right: true },
        ],
        d.dealers.map((x) => [x.name, inr(x.billed), inr(x.paid), inr(x.due)]),
      );
    }
    if (d.o.attention.length) {
      pdf.heading('Needs attention');
      for (const a of d.o.attention.slice(0, 15)) pdf.line(`• ${a.text}`);
    }
  }
}
