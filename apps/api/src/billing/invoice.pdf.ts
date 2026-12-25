import { PDF_MUTED, PdfReport } from '../common/pdf';
import { IST_TZ } from '../common/util';
import { BillingPayment, Invoice, InvoiceParty } from '../schemas';

/*
 * Tax invoices for OCTO's subscription: numbering, the GST split and the PDF. No database here.
 */

/** GST state codes (the first two digits of a GSTIN). */
const STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

const GSTIN_RE = /^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** A GSTIN in capitals, or null when it is empty; throws on a malformed one. */
export function cleanGstin(v: unknown): string | null {
  const g = String(v ?? '')
    .trim()
    .toUpperCase();
  if (!g) return null;
  const m = g.match(GSTIN_RE);
  if (!m || !STATES[m[1]!]) throw new Error('GSTIN should look like 07AAACO1234A1Z5.');
  return g;
}

/** The state of a GSTIN ("07…" → Delhi); null without one. */
export const gstinState = (gstin?: string | null) => (gstin ? (STATES[gstin.slice(0, 2)] ?? null) : null);

/** Indian financial year of a date (April–March, IST): "2026-27". */
export function financialYear(d: Date): string {
  const [y, m] = d.toLocaleDateString('en-CA', { timeZone: IST_TZ }).split('-').map(Number) as [number, number];
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export const invoiceNumber = (fy: string, n: number) => `OCTO/${fy}/${String(n).padStart(4, '0')}`;

const paisa = (n: number) => Math.round(n * 100) / 100;

/**
 * The invoice for a payment of `total` (GST included): the price before GST, and CGST + SGST
 * when the customer is in the seller's state (or has no GSTIN), IGST when in another state.
 */
export function invoiceFor(o: { number: string; issuedAt: Date; seller: InvoiceParty; buyer: InvoiceParty; total: number; gstPercent: number }): Invoice {
  const gst = o.gstPercent > 0 ? paisa((o.total * o.gstPercent) / (100 + o.gstPercent)) : 0;
  const taxable = paisa(o.total - gst);
  const sellerState = o.seller.gstin?.slice(0, 2) ?? null;
  const buyerState = o.buyer.gstin?.slice(0, 2) ?? sellerState;
  const inState = !sellerState || buyerState === sellerState;
  const half = paisa(gst / 2);
  return {
    number: o.number,
    issuedAt: o.issuedAt,
    seller: o.seller,
    buyer: o.buyer,
    taxable,
    gstPercent: o.gstPercent,
    cgst: inState ? half : 0,
    sgst: inState ? paisa(gst - half) : 0,
    igst: inState ? 0 : gst,
    total: o.total,
  };
}

const rs = (n: number) => `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d?: Date | string | null) =>
  d ? new Date(d).toLocaleDateString('en-IN', { timeZone: IST_TZ, day: 'numeric', month: 'short', year: 'numeric' }) : '-';

/** The invoice as an A4 PDF, drawn with PdfReport. */
export function invoicePdf(inv: Invoice, p: Pick<BillingPayment, 'razorpayPaymentId' | 'method' | 'periodStart' | 'periodEnd'>): Promise<Buffer> {
  const pdf = new PdfReport(`OCTO invoice ${inv.number}`);
  const taxInvoice = !!inv.seller.gstin;
  pdf.banner(
    { title: inv.seller.name || 'OCTO', sub: taxInvoice ? `GSTIN ${inv.seller.gstin}` : 'Subscription receipt' },
    { title: taxInvoice ? 'TAX INVOICE' : 'RECEIPT', sub: inv.number },
  );
  pdf.kpis(
    [
      ['Invoice date', day(inv.issuedAt)],
      ['Paid', rs(inv.total)],
      ['For', p.periodStart ? `${day(p.periodStart)} - ${day(p.periodEnd)}` : 'Monthly subscription'],
    ],
    { highlight: 1 },
  );
  pdf.heading('From');
  party(pdf, inv.seller, false);
  pdf.heading('Billed to');
  party(pdf, inv.buyer, true);
  const place = gstinState(inv.buyer.gstin) ?? gstinState(inv.seller.gstin);
  if (place) pdf.line(`Place of supply: ${place}`, { color: PDF_MUTED });
  pdf.heading('Details');
  const rows: string[][] = [[`OCTO subscription (1 month)${p.periodStart ? `, ${day(p.periodStart)} - ${day(p.periodEnd)}` : ''}`, '998431', rs(inv.taxable)]];
  if (inv.cgst) rows.push([`CGST ${inv.gstPercent / 2}%`, '', rs(inv.cgst)], [`SGST ${inv.gstPercent / 2}%`, '', rs(inv.sgst)]);
  if (inv.igst) rows.push([`IGST ${inv.gstPercent}%`, '', rs(inv.igst)]);
  rows.push(['Total paid', '', rs(inv.total)]);
  pdf.table(
    [
      { h: 'Description', w: 0.6 },
      { h: 'SAC', w: 0.15 },
      { h: 'Amount', w: 0.25, right: true },
    ],
    rows,
  );
  pdf.line(`Paid online through Razorpay${p.method ? ` (${p.method.toUpperCase()})` : ''}. Payment id ${p.razorpayPaymentId}.`, { color: PDF_MUTED, size: 8 });
  return pdf.finish((page, pages) => `${inv.number} · page ${page} of ${pages} · computer-generated, no signature needed`);
}

function party(pdf: PdfReport, x: InvoiceParty, buyer: boolean) {
  pdf.line(x.name || '-', { bold: true });
  if (x.address) pdf.line(x.address);
  if (x.gstin) pdf.line(`GSTIN ${x.gstin}${gstinState(x.gstin) ? ` · ${gstinState(x.gstin)}` : ''}`);
  else if (buyer) pdf.line('Unregistered (no GSTIN)', { color: PDF_MUTED });
}
