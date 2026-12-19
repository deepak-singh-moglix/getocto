import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import PDFDocument from 'pdfkit';
import { CATEGORY_LABEL, ExpenseCategory } from '../common/types';
import { inr, isGreeting, istDateKey, istDateLabel, istDayRange, istTime, maskUtr, round2 } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { Alert, DailyProgress, LedgerEntry, MaterialReceipt, UpiPayment } from '../schemas';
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
} from '../repositories';

export interface SiteSummary {
  siteId: string;
  name: string;
  cash: number;
  upi: number;
  byCategory: { category: string; amount: number }[];
  wallets: { engineer: string; givenToday: number; spentToday: number; balance: number }[];
  materials: { text: string; dealer: string; status: string; at: string }[];
  /** Material paid for today with no delivery entry (e.g. a UPI tagged Material). */
  materialPaid: { amount: number; to: string; item: string }[];
  progress: { work: string[]; labour: string; photos: number } | null;
}

export interface DailySummary {
  companyName: string;
  ownerName: string;
  dateKey: string;
  dateLabel: string;
  generatedAt: Date;
  totals: { cash: number; upi: number; all: number };
  sites: SiteSummary[];
  pendingUpi: { amount: number; payee: string; utr: string; at: string }[];
  materialCounts: { VERIFIED: number; PENDING: number; DISPUTED: number };
  alerts: string[];
}

/** Flow D: builds the 7 PM "Malik Summary" (WhatsApp text + 1-page PDF). */
@Injectable()
export class ReportService {
  constructor(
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

  async build(companyId: Types.ObjectId, dateKey = istDateKey()): Promise<DailySummary> {
    const { start, end } = istDayRange(dateKey);
    const company = await this.companyRepo.byId(companyId);
    const owner = await this.dir.owner(companyId);
    const sites = await this.siteRepo.activeOf(companyId);
    const users = await this.userRepo.ofCompany(companyId);
    const uname = (id: any) => users.find((u) => String(u._id) === String(id))?.name ?? '—';

    const entries: LedgerEntry[] = await this.ledger.entries.find({ companyId, status: 'ACTIVE', occurredAt: { $gte: start, $lt: end } }).lean();
    const wallets = await this.ledger.wallets(companyId);
    const receipts = await this.receipts
      .find({ companyId, createdAt: { $gte: start, $lt: end } })
      .sort({ createdAt: 1 })
      .lean();
    const progress = await this.progress.find({ companyId, dateKey }).lean();
    const pending = await this.payments.find({ companyId, status: 'PENDING_TAG' }).sort({ paidAt: 1 }).lean();
    const alerts = await this.alerts
      .find({ companyId, createdAt: { $gte: start, $lt: end } })
      .sort({ createdAt: 1 })
      .lean();

    const siteSummaries: SiteSummary[] = sites.map((s) => {
      const sid = String(s._id);
      const ex = entries.filter((e) => String(e.siteId) === sid && e.kind === 'EXPENSE' && e.category !== 'PERSONAL');
      const cats = new Map<string, number>();
      ex.forEach((e) => cats.set(e.category ?? 'OTHER', (cats.get(e.category ?? 'OTHER') ?? 0) + e.amount));
      const pr = progress.find((p) => String(p.siteId) === sid);
      const siteReceipts = receipts.filter((r) => String(r.siteId) === sid);
      return {
        siteId: sid,
        name: s.name,
        cash: round2(ex.filter((e) => e.mode === 'CASH').reduce((a, b) => a + b.amount, 0)),
        upi: round2(ex.filter((e) => e.mode === 'UPI').reduce((a, b) => a + b.amount, 0)),
        byCategory: [...cats.entries()].map(([category, amount]) => ({ category, amount: round2(amount) })).sort((a, b) => b.amount - a.amount),
        wallets: wallets
          .filter((w: any) => String(w.siteId) === sid)
          .map((w: any) => {
            const mine = entries.filter((e) => String(e.siteId) === sid && String(e.holderId) === String(w.holderId) && e.mode === 'CASH');
            return {
              engineer: uname(w.holderId),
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
      };
    });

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

  text(s: DailySummary): string {
    const L: string[] = [`📊 *Malik Summary — ${s.dateLabel}*`, `${s.companyName}`, ''];
    L.push(`💸 Aaj ka kharcha: *${inr(s.totals.all)}* (Cash ${inr(s.totals.cash)} · UPI ${inr(s.totals.upi)})`);
    for (const site of s.sites) {
      L.push('', `📍 *${site.name}* — ${inr(site.cash + site.upi)}`);
      if (site.byCategory.length)
        L.push('   ' + site.byCategory.map((c) => `${CATEGORY_LABEL[c.category as ExpenseCategory] ?? c.category} ${inr(c.amount)}`).join(' · '));
      for (const w of site.wallets) L.push(`   👷 ${w.engineer}: cash bacha *${inr(w.balance)}*`);
      for (const m of site.materials) L.push(`   📦 ${m.text} (${m.dealer}) — ${statusLabel(m.status)}`);
      for (const m of site.materialPaid) L.push(`   📦 Material payment ${inr(m.amount)}${m.to ? ` → ${m.to}` : ''} — delivery entry nahi`);
      if (site.progress) {
        L.push(`   🏗️ ${site.progress.work.join('; ') || 'Kaam ka likhit update nahi'} · ${site.progress.photos} photo`);
        if (site.progress.labour) L.push(`   👷 Labour: ${site.progress.labour}`);
      } else L.push('   🏗️ Progress update nahi aaya');
    }
    L.push('', `📦 Material: ✅ ${s.materialCounts.VERIFIED} confirmed · ⏳ ${s.materialCounts.PENDING} pending · ⚠️ ${s.materialCounts.DISPUTED} disputed`);
    if (s.pendingUpi.length)
      L.push(`🧾 ${s.pendingUpi.length} UPI payment tag baaki (${inr(s.pendingUpi.reduce((a, b) => a + b.amount, 0))}) — "pending" likhein`);
    if (s.alerts.length) L.push(`🕵️ ${s.alerts.length} alert aaj`);
    return L.join('\n');
  }

  /** Renders the 1-page branded PDF and stores it as media. */
  async pdf(s: DailySummary, ownerPhone: string, companyId: Types.ObjectId) {
    const buf = await renderPdf(s);
    return this.media.save({
      buffer: buf,
      mimeType: 'application/pdf',
      filename: `OCTO_Malik_Summary_${s.dateKey}.pdf`,
      phone: ownerPhone,
      companyId,
      kind: 'REPORT',
    });
  }
}

export function statusLabel(s: string) {
  return s === 'VERIFIED' ? '✅ Confirmed' : s === 'DISPUTED' ? '⚠️ Disputed' : '⏳ Pending';
}

function renderPdf(s: DailySummary): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36, info: { Title: `OCTO Malik Summary ${s.dateKey}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const W = doc.page.width - 72;
    const ink = '#1f2a37';
    const muted = '#6b7280';
    const brand = '#0f766e';

    // Header band
    doc.rect(0, 0, doc.page.width, 70).fill(brand);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text('OCTO', 36, 22);
    doc.font('Helvetica').fontSize(10).text('Malik Summary', 36, 46);
    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .text(s.companyName, 200, 22, { width: W - 164, align: 'right' });
    doc
      .font('Helvetica')
      .fontSize(10)
      .text(`${s.dateLabel}  ·  generated ${istTime(s.generatedAt)}`, 200, 42, { width: W - 164, align: 'right' });

    // KPI row
    let y = 86;
    const kpis = [
      ['Total spend', inr(s.totals.all)],
      ['Cash', inr(s.totals.cash)],
      ['UPI', inr(s.totals.upi)],
      ['Material', `${s.materialCounts.VERIFIED} ok · ${s.materialCounts.PENDING} pend · ${s.materialCounts.DISPUTED} disp`],
    ];
    const kw = W / kpis.length;
    kpis.forEach(([k, v], i) => {
      const x = 36 + i * kw;
      doc.roundedRect(x + 2, y, kw - 4, 44, 4).fill('#f1f5f9');
      doc
        .fillColor(muted)
        .font('Helvetica')
        .fontSize(8)
        .text(k.toUpperCase(), x + 10, y + 8, { width: kw - 20 });
      doc
        .fillColor(ink)
        .font('Helvetica-Bold')
        .fontSize(i === 3 ? 9 : 13)
        .text(v, x + 10, y + 21, { width: kw - 20 });
    });
    y += 58;

    const heading = (t: string) => {
      doc.fillColor(brand).font('Helvetica-Bold').fontSize(11).text(t, 36, y);
      y = doc.y + 2;
      doc
        .moveTo(36, y)
        .lineTo(36 + W, y)
        .lineWidth(0.5)
        .strokeColor('#cbd5e1')
        .stroke();
      y += 5;
    };
    const line = (t: string, opts: { color?: string; bold?: boolean; indent?: number; size?: number } = {}) => {
      if (y > doc.page.height - 60) return;
      doc
        .fillColor(opts.color ?? ink)
        .font(opts.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(opts.size ?? 9);
      doc.text(t, 36 + (opts.indent ?? 0), y, { width: W - (opts.indent ?? 0) });
      y = doc.y + 2;
    };

    heading('1. Site-wise spend & imprest');
    for (const site of s.sites) {
      line(`${site.name}   —   ${inr(site.cash + site.upi)}  (Cash ${inr(site.cash)}, UPI ${inr(site.upi)})`, { bold: true });
      if (site.byCategory.length)
        line(site.byCategory.map((c) => `${CATEGORY_LABEL[c.category as ExpenseCategory] ?? c.category}: ${inr(c.amount)}`).join('    '), {
          indent: 10,
          color: muted,
        });
      for (const w of site.wallets)
        line(`Engineer ${w.engineer}: given today ${inr(w.givenToday)}, spent today ${inr(w.spentToday)}, cash in hand ${inr(w.balance)}`, { indent: 10 });
      y += 3;
    }

    heading('2. Material received');
    const mats = s.sites.flatMap((x) => x.materials.map((m) => ({ ...m, site: x.name })));
    const paid = s.sites.flatMap((x) => x.materialPaid.map((m) => ({ ...m, site: x.name })));
    if (!mats.length && !paid.length) line('No deliveries logged today.', { color: muted });
    for (const m of mats) {
      const st = m.status === 'VERIFIED' ? 'CONFIRMED' : m.status === 'DISPUTED' ? 'DISPUTED' : 'PENDING';
      line(`[${st}]  ${m.site}: ${m.text} — ${m.dealer} (${m.at})`, { color: m.status === 'DISPUTED' ? '#b91c1c' : ink });
    }
    for (const m of paid)
      line(`[PAID, NO DELIVERY ENTRY]  ${m.site}: ${pdfSafe(m.item)} ${inr(m.amount)}${m.to ? ` to ${pdfSafe(m.to)}` : ''}`, { color: '#b45309' });
    y += 3;

    heading('3. Work progress & labour');
    for (const site of s.sites) {
      const p = site.progress;
      if (!p) {
        line(`${site.name}: no update received`, { color: muted });
        continue;
      }
      line(`${site.name}: ${pdfSafe(p.work.join('; ')) || 'No written update (photos only)'}`, { bold: true });
      line(`Labour: ${pdfSafe(p.labour) || '—'}   ·   Photos: ${p.photos}`, { indent: 10, color: muted });
    }
    y += 3;

    heading('4. UPI payments waiting for your tag');
    if (!s.pendingUpi.length) line('None — all payments tagged.', { color: muted });
    for (const p of s.pendingUpi.slice(0, 10)) line(`${inr(p.amount)} to ${p.payee}  (UTR ${p.utr}, ${p.at})`);
    if (s.pendingUpi.length > 10) line(`+${s.pendingUpi.length - 10} more`, { color: muted });

    if (s.alerts.length) {
      y += 3;
      heading('Private alerts');
      for (const a of s.alerts.slice(0, 5)) line(a.replace(/[^\x20-\x7E]/g, '').trim(), { color: '#b45309' });
    }

    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(8)
      .text('Prepared with OCTO  ·  WhatsApp-first site ledger', 36, doc.page.height - 40, { width: W, align: 'center' });
    doc.end();
  });
}

/** The PDF's built-in font has no "—" or "₹"-style glyphs beyond Latin-1; keep text readable. */
function pdfSafe(t: string): string {
  return (t ?? '')
    .replace(/[—–]/g, '-')
    .replace(/[^\x20-\xFF]/g, '')
    .trim();
}
