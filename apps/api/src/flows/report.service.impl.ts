import { Injectable } from '@nestjs/common';
import { DEFAULT_LANG, Lang } from '../common/i18n';
import { PDF_AMBER, PDF_MUTED, PDF_RED, PdfReport, pdfText } from '../common/pdf';
import { CATEGORY_LABEL, ExpenseCategory } from '../common/types';
import { inr, isGreeting, istDateKey, istDateLabel, istDayRange, istTime, maskUtr, round2 } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { DailyProgress, LedgerEntry, MaterialReceipt } from '../schemas';
import { itemsText } from './material.flow';
import { labourText, realWork } from './progress.flow';
import {
  AlertRepository,
  DailyProgressRepository,
  MaterialReceiptRepository,
  UpiPaymentRepository,
  CompanyRepository,
  UserRepository,
  SiteRepository,
  LedgerEntryRepository,
} from '../repositories';
import { ReportService, SiteSummary, DailySummary } from './report.service';
import { REPORT } from './text/report.text';

/** Flow D: builds the 7 PM "Malik Summary" (WhatsApp text + 1-page PDF). */
@Injectable()
export class ReportServiceImpl implements ReportService {
  constructor(
    private readonly entries: LedgerEntryRepository,
    private readonly siteRepo: SiteRepository,
    private readonly userRepo: UserRepository,
    private readonly companyRepo: CompanyRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly progress: DailyProgressRepository,
    private readonly payments: UpiPaymentRepository,
    private readonly alerts: AlertRepository,
    private readonly ledger: LedgerService,
    private readonly dir: DirectoryService,
    private readonly media: MediaService,
  ) {}

  async build(companyId: string, dateKey = istDateKey(), siteIds?: string[]): Promise<DailySummary> {
    const { start, end } = istDayRange(dateKey);
    const company = await this.companyRepo.byId(companyId);
    const owner = await this.dir.owner(companyId);
    const only = siteIds ? new Set(siteIds.map(String)) : null;
    const sites = (await this.siteRepo.activeOf(companyId)).filter((s) => !only || only.has(String(s.id)));
    const users = await this.userRepo.ofCompany(companyId);
    const day: DayData = {
      uname: (id: any) => users.find((u) => String(u.id) === String(id))?.name ?? '—',
      entries: await this.entries.search(companyId, { from: start, to: end }),
      wallets: await this.ledger.wallets(companyId),
      receipts: (await this.receipts.search(companyId, { from: start, to: end }, { oldest: true })).filter((r) => !only || only.has(String(r.siteId))),
      progress: await this.progress.onDay(companyId, dateKey),
    };
    const pending = only ? [] : await this.payments.pending(companyId);
    const alerts = only ? [] : await this.alerts.between(companyId, start, end);
    const siteSummaries = sites.map((s) => siteSummary(String(s.id), s.name, day));
    const receipts = day.receipts;

    const cash = round2(siteSummaries.reduce((a, b) => a + b.cash, 0));
    const upi = round2(siteSummaries.reduce((a, b) => a + b.upi, 0));
    return {
      // A firm saved as "Hi" during signup must not head the owner's PDF.
      companyName: company?.name && !isGreeting(company.name) ? company.name : (owner?.name ?? 'Company'),
      ownerName: owner?.name ?? 'Malik',
      dateKey,
      dateLabel: istDateLabel(dateKey),
      generatedAt: new Date(),
      totals: { cash, upi, all: round2(cash + upi) },
      sites: siteSummaries,
      pendingUpi: pending.map((p) => ({ amount: p.amount, payee: p.payeeName ?? p.upiId ?? 'Unknown', utr: maskUtr(p.utr), at: istTime(p.paidAt) })),
      materialCounts: {
        VERIFIED: receipts.filter((r) => r.status === 'VERIFIED').length,
        PENDING: receipts.filter((r) => r.status === 'PENDING_DEALER' || r.status === 'AWAITING_DEALER_PHONE').length,
        DISPUTED: receipts.filter((r) => r.status === 'DISPUTED').length,
      },
      alerts: alerts.map((a) => a.message.replace(/\*/g, '')),
    };
  }

  sample(companyName: string, siteName: string, now = new Date()): DailySummary {
    return sampleSummary(companyName, siteName, now);
  }

  text(s: DailySummary, lang: Lang = DEFAULT_LANG): string {
    const t = REPORT(lang);
    const L: string[] = [t.head(s.dateLabel), `${s.companyName}`, ''];
    L.push(t.spendToday(inr(s.totals.all), inr(s.totals.cash), inr(s.totals.upi)));
    for (const site of s.sites) {
      L.push('', `📍 *${site.name}* — ${inr(site.cash + site.upi)}`);
      if (site.byCategory.length)
        L.push('   ' + site.byCategory.map((c) => `${CATEGORY_LABEL[c.category as ExpenseCategory] ?? c.category} ${inr(c.amount)}`).join(' · '));
      for (const w of site.wallets) L.push(t.cashLeft(w.engineer, inr(w.balance)));
      for (const m of site.materials) L.push(`   📦 ${m.text} (${m.dealer}) — ${statusLabel(m.status)}`);
      for (const m of site.materialPaid) L.push(t.noDeliveryEntry(inr(m.amount), m.to));
      if (site.progress) {
        L.push(`   🏗️ ${site.progress.work.join('; ') || t.noWorkText} · ${t.photos(site.progress.photos)}`);
        if (site.progress.labour) L.push(t.labour(site.progress.labour));
      } else L.push(t.noProgress);
    }
    L.push('', t.materialCounts(s.materialCounts.VERIFIED, s.materialCounts.PENDING, s.materialCounts.DISPUTED));
    if (s.pendingUpi.length) L.push(t.upiPending(s.pendingUpi.length, inr(s.pendingUpi.reduce((a, b) => a + b.amount, 0))));
    if (s.alerts.length) L.push(t.alerts(s.alerts.length));
    return L.join('\n');
  }

  /** Renders the 1-page branded PDF and stores it as media. */
  async pdf(s: DailySummary, phone: string, companyId: string, lang: Lang = DEFAULT_LANG, forSite = false) {
    const t = REPORT(lang);
    const buf = await renderPdf(s, forSite ? t.siteTitle : t.title, forSite);
    return this.media.save({
      buffer: buf,
      mimeType: 'application/pdf',
      filename: forSite ? `OCTO_Site_Report_${s.dateKey}.pdf` : `OCTO_Malik_Summary_${s.dateKey}.pdf`,
      phone,
      companyId,
      kind: 'REPORT',
    });
  }
}

/** One day's records for the whole company, loaded once and split per site. */
interface DayData {
  uname: (id: any) => string;
  entries: LedgerEntry[];
  wallets: any[];
  receipts: MaterialReceipt[];
  progress: DailyProgress[];
}

function siteSummary(sid: string, name: string, d: DayData): SiteSummary {
  const ex = d.entries.filter((e) => String(e.siteId) === sid && e.kind === 'EXPENSE' && e.category !== 'PERSONAL');
  const cats = new Map<string, number>();
  ex.forEach((e) => cats.set(e.category ?? 'OTHER', (cats.get(e.category ?? 'OTHER') ?? 0) + e.amount));
  const pr = d.progress.find((p) => String(p.siteId) === sid);
  const siteReceipts = d.receipts.filter((r) => String(r.siteId) === sid);
  return {
    siteId: sid,
    name,
    cash: round2(ex.filter((e) => e.mode === 'CASH').reduce((a, b) => a + b.amount, 0)),
    upi: round2(ex.filter((e) => e.mode === 'UPI').reduce((a, b) => a + b.amount, 0)),
    byCategory: [...cats.entries()].map(([category, amount]) => ({ category, amount: round2(amount) })).sort((a, b) => b.amount - a.amount),
    wallets: d.wallets
      .filter((w: any) => String(w.siteId) === sid)
      .map((w: any) => {
        const mine = d.entries.filter((e) => String(e.siteId) === sid && String(e.holderId) === String(w.holderId) && e.mode === 'CASH');
        return {
          engineer: d.uname(w.holderId),
          givenToday: round2(mine.filter((e) => e.kind === 'IMPREST').reduce((a, b) => a + b.amount, 0)),
          spentToday: round2(mine.filter((e) => e.kind === 'EXPENSE').reduce((a, b) => a + b.amount, 0)),
          balance: round2(w.balance),
        };
      }),
    materials: siteReceipts.map((r) => ({ text: itemsText(r), dealer: r.dealerName, status: r.status, at: istTime(r.createdAt) })),
    // Spend says "Material ₹1,950": show it under material too, unless a delivery today carries that amount.
    materialPaid: ex
      .filter((e) => e.category === 'MATERIAL' && !siteReceipts.some((r) => r.amount != null && Math.abs(r.amount - e.amount) < 1))
      .map((e) => ({ amount: e.amount, to: e.paidTo ?? '', item: e.item && e.item !== e.paidTo ? e.item : 'Material' })),
    progress: pr ? { work: realWork(pr.work), labour: labourText(pr), photos: pr.photoIds.length } : null,
    expenses: [...ex]
      .sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime())
      .map((e) => ({
        at: istTime(e.occurredAt),
        item: e.item || (CATEGORY_LABEL[e.category as ExpenseCategory] ?? 'Expense'),
        to: e.paidTo ?? '',
        amount: e.amount,
        mode: e.mode ?? 'CASH',
        by: d.uname(e.createdBy),
      })),
  };
}

/** Demo numbers for a new owner, on their own firm and site name. */
export function sampleSummary(companyName: string, siteName: string, now = new Date()): DailySummary {
  const dateKey = istDateKey(now);
  return {
    companyName,
    ownerName: 'Malik',
    dateKey,
    dateLabel: istDateLabel(dateKey),
    generatedAt: now,
    totals: { cash: 6200, upi: 4500, all: 10700 },
    sites: [
      {
        siteId: 'sample',
        name: siteName,
        cash: 6200,
        upi: 4500,
        byCategory: [
          { category: 'MATERIAL', amount: 6900 },
          { category: 'LABOUR', amount: 3000 },
          { category: 'FUEL', amount: 800 },
        ],
        wallets: [{ engineer: 'Supervisor', givenToday: 0, spentToday: 6200, balance: 13800 }],
        materials: [{ text: '200 bori Cement', dealer: 'Sharma Traders', status: 'VERIFIED', at: '11:20 AM' }],
        materialPaid: [],
        progress: { work: ['2nd floor plaster', 'Lintel shuttering'], labour: '2 mistri, 5 beldar', photos: 3 },
        expenses: [],
      },
    ],
    // No pending UPI: its line says to tap [Tag], and the sample has no buttons.
    pendingUpi: [],
    materialCounts: { VERIFIED: 1, PENDING: 0, DISPUTED: 0 },
    alerts: [],
  };
}

export function statusLabel(s: string) {
  return s === 'VERIFIED' ? '✅ Confirmed' : s === 'DISPUTED' ? '⚠️ Disputed' : '⏳ Pending';
}

/** The owner's daily summary as a one-file PDF; `title` is "Malik Summary" / "Owner Summary". */
function renderPdf(s: DailySummary, title: string, forSite = false): Promise<Buffer> {
  const pdf = new PdfReport(`OCTO ${title} ${s.dateKey}`);
  pdf.banner({ title: 'OCTO', sub: title }, { title: s.companyName, sub: `${s.dateLabel}  ·  generated ${istTime(s.generatedAt)}` }, 70);
  const m = s.materialCounts;
  pdf.kpis(
    [
      ['Total spend', inr(s.totals.all)],
      ['Cash', inr(s.totals.cash)],
      ['UPI', inr(s.totals.upi)],
      ['Material', `${m.VERIFIED} ok · ${m.PENDING} pend · ${m.DISPUTED} disp`],
    ],
    { height: 44, valueSize: 11 },
  );
  if (forSite) expenseSection(pdf, s);
  else spendSection(pdf, s);
  materialSection(pdf, s);
  progressSection(pdf, s);
  if (!forSite) upiSection(pdf, s);
  return pdf.finish(() => 'Prepared with OCTO  ·  WhatsApp-first site ledger');
}

function spendSection(pdf: PdfReport, s: DailySummary) {
  pdf.heading('1. Site-wise spend & imprest');
  for (const site of s.sites) {
    pdf.line(`${site.name}   —   ${inr(site.cash + site.upi)}  (Cash ${inr(site.cash)}, UPI ${inr(site.upi)})`, { bold: true });
    if (site.byCategory.length)
      pdf.line(site.byCategory.map((c) => `${CATEGORY_LABEL[c.category as ExpenseCategory] ?? c.category}: ${inr(c.amount)}`).join('    '), {
        indent: 10,
        color: PDF_MUTED,
      });
    for (const w of site.wallets)
      pdf.line(`Engineer ${w.engineer}: given today ${inr(w.givenToday)}, spent today ${inr(w.spentToday)}, cash in hand ${inr(w.balance)}`, { indent: 10 });
    pdf.space(3);
  }
}

/** A supervisor's site report: every expense of the day, then cash in hand. */
function expenseSection(pdf: PdfReport, s: DailySummary) {
  pdf.heading('1. Expenses');
  for (const site of s.sites) {
    pdf.line(`${site.name}   —   ${inr(site.cash + site.upi)}  (Cash ${inr(site.cash)}, UPI ${inr(site.upi)})`, { bold: true });
    if (!site.expenses.length) pdf.line('No expenses logged.', { indent: 10, color: PDF_MUTED });
    for (const e of site.expenses)
      pdf.line(`${e.at}   ${pdfText(e.item)}${e.to && e.to !== e.item ? ` — ${pdfText(e.to)}` : ''}   ${inr(e.amount)} ${e.mode === 'UPI' ? '(UPI)' : ''}`, {
        indent: 10,
      });
    for (const w of site.wallets)
      pdf.line(`${w.engineer}: received ${inr(w.givenToday)}, spent ${inr(w.spentToday)}, cash in hand ${inr(w.balance)}`, { indent: 10, color: PDF_MUTED });
    pdf.space(3);
  }
}

function materialSection(pdf: PdfReport, s: DailySummary) {
  pdf.heading('2. Material received');
  const mats = s.sites.flatMap((x) => x.materials.map((m) => ({ ...m, site: x.name })));
  const paid = s.sites.flatMap((x) => x.materialPaid.map((m) => ({ ...m, site: x.name })));
  if (!mats.length && !paid.length) pdf.line('No deliveries logged.', { color: PDF_MUTED });
  for (const m of mats) {
    const st = m.status === 'VERIFIED' ? 'CONFIRMED' : m.status === 'DISPUTED' ? 'DISPUTED' : 'PENDING';
    pdf.line(`[${st}]  ${m.site}: ${m.text} — ${m.dealer} (${m.at})`, { color: m.status === 'DISPUTED' ? PDF_RED : undefined });
  }
  for (const m of paid) pdf.line(`[PAID, NO DELIVERY ENTRY]  ${m.site}: ${m.item} ${inr(m.amount)}${m.to ? ` to ${m.to}` : ''}`, { color: PDF_AMBER });
  pdf.space(3);
}

function progressSection(pdf: PdfReport, s: DailySummary) {
  pdf.heading('3. Work progress & labour');
  for (const site of s.sites) {
    const p = site.progress;
    if (!p) {
      pdf.line(`${site.name}: no update received`, { color: PDF_MUTED });
      continue;
    }
    pdf.line(`${site.name}: ${pdfText(p.work.join('; ')) || 'No written update (photos only)'}`, { bold: true });
    pdf.line(`Labour: ${pdfText(p.labour) || '—'}   ·   Photos: ${p.photos}`, { indent: 10, color: PDF_MUTED });
  }
  pdf.space(3);
}

function upiSection(pdf: PdfReport, s: DailySummary) {
  pdf.heading('4. UPI payments waiting for your tag');
  if (!s.pendingUpi.length) pdf.line('None — all payments tagged.', { color: PDF_MUTED });
  for (const p of s.pendingUpi.slice(0, 10)) pdf.line(`${inr(p.amount)} to ${p.payee}  (UTR ${p.utr}, ${p.at})`);
  if (s.pendingUpi.length > 10) pdf.line(`+${s.pendingUpi.length - 10} more`, { color: PDF_MUTED });
  if (!s.alerts.length) return;
  pdf.space(3);
  pdf.heading('Private alerts');
  for (const a of s.alerts.slice(0, 5)) pdf.line(a, { color: PDF_AMBER });
}
