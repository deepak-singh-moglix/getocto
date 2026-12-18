import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { CATEGORY_LABEL, ExpenseCategory, Interpretation } from '../common/types';
import { inr, istDateKey, itemsText } from '../common/util';
import { MediaService } from '../core/media.service';
import { Attendance, Company, DailyProgress, LedgerEntry, MaterialReceipt, RaBill, Site } from '../schemas';
import { SiteResolver } from './site.resolver';
import { Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';

const DAYS = 15;

interface RaData {
  company: string;
  site: string;
  number: number;
  from: Date;
  to: Date;
  previousClaim: number;
  currentClaim: number;
  claimBasis: 'stated' | 'cost';
  work: { date: string; items: string[]; labour: string }[];
  spend: { category: string; amount: number }[];
  spendTotal: number;
  materials: { date: string; text: string; dealer: string }[];
  manDays: number;
  photos: Buffer[];
}

/**
 * Flow 9: "Jhatikara client bill bana de" → a client-ready Running Account bill PDF from the
 * last 15 days: work done (daily progress + verified trade work), photos, labour, materials,
 * and previous vs current claim. Footer: "Prepared with OCTO".
 */
@Injectable()
export class RaBillFlow implements FlowHandler {
  private readonly log = new Logger(RaBillFlow.name);

  constructor(
    @InjectModel('RaBill') private readonly bills: Model<RaBill>,
    @InjectModel('DailyProgress') private readonly progress: Model<DailyProgress>,
    @InjectModel('LedgerEntry') private readonly entries: Model<LedgerEntry>,
    @InjectModel('MaterialReceipt') private readonly receipts: Model<MaterialReceipt>,
    @InjectModel('Attendance') private readonly attendance: Model<Attendance>,
    private readonly sites: SiteResolver,
    private readonly media: MediaService,
  ) {}

  routes(): FlowRoutes {
    return { intents: { RA_BILL: (t, i, site) => this.generate(t, i, site) } };
  }

  async generate(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    if (turn.user.role !== 'OWNER') return turn.reply('Client bill sirf Malik bana sakte hain.');
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    // "Jhatikara client bill 250000" states the claim; otherwise the period's cost is the basis.
    const stated = Number((turn.msg.text ?? '').replace(/,/g, '').match(/\b(\d{4,})\b/)?.[1]) || null;
    await turn.reply(`🧾 ${res.site.name} ka client RA bill bana rahe hain (pichhle ${DAYS} din)…`);
    const data = await this.collect(turn.company, res.site, stated);
    const pdf = await render(data);
    const saved = await this.media.save({
      buffer: pdf,
      mimeType: 'application/pdf',
      filename: `RA-${data.number}_${res.site.name.replace(/\s+/g, '_')}_${istDateKey()}.pdf`,
      phone: turn.user.phone,
      companyId: turn.company._id,
      kind: 'RA_BILL',
    });
    await this.bills.create({
      companyId: turn.company._id,
      siteId: res.site._id,
      number: data.number,
      from: data.from,
      to: data.to,
      previousClaim: data.previousClaim,
      currentClaim: data.currentClaim,
      mediaId: saved._id,
      createdBy: turn.user._id,
    });
    await turn.reply({
      kind: 'document',
      mediaId: String(saved._id),
      filename: saved.filename!,
      caption:
        `🧾 *RA Bill #${data.number}* · ${res.site.name}\nPichhla claim: ${inr(data.previousClaim)} · Is baar: *${inr(data.currentClaim)}* · Kul: ${inr(data.previousClaim + data.currentClaim)}` +
        (data.claimBasis === 'cost' ? `\n_Claim = is period ka kharcha. Apna amount dena ho to: "${res.site.name} client bill 250000"_` : '') +
        `\n${data.work.length} din ka kaam · ${data.photos.length} photos. Client ko forward kar dein.`,
    });
  }

  private async collect(company: Company, site: Site, stated: number | null): Promise<RaData> {
    const to = new Date();
    const from = new Date(to.getTime() - DAYS * 86_400_000);
    const fromKey = istDateKey(from);
    const [days, spendRows, mats, att, prev] = await Promise.all([
      this.progress
        .find({ companyId: site.companyId, siteId: site._id, dateKey: { $gte: fromKey } })
        .sort({ dateKey: 1 })
        .lean(),
      this.entries
        .find({ companyId: site.companyId, siteId: site._id, kind: 'EXPENSE', status: 'ACTIVE', category: { $ne: 'PERSONAL' }, occurredAt: { $gte: from } })
        .lean(),
      this.receipts
        .find({ companyId: site.companyId, siteId: site._id, status: 'VERIFIED', createdAt: { $gte: from } })
        .sort({ createdAt: 1 })
        .lean(),
      this.attendance.find({ companyId: site.companyId, siteId: site._id, dateKey: { $gte: fromKey } }).lean(),
      this.bills.find({ companyId: site.companyId, siteId: site._id }).lean(),
    ]);
    const byCat = new Map<string, number>();
    for (const e of spendRows) byCat.set(e.category ?? 'OTHER', (byCat.get(e.category ?? 'OTHER') ?? 0) + e.amount);
    const spendTotal = [...byCat.values()].reduce((a, b) => a + b, 0);
    const label = (k: string) => new Date(`${k}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

    // Up to 6 recent site photos, normalised to JPEG for the PDF.
    const photoIds = days
      .flatMap((d) => d.photoIds)
      .reverse()
      .slice(0, 6);
    const photos: Buffer[] = [];
    for (const id of photoIds) {
      try {
        const m = await this.media.get(id);
        if (m?.mimeType.startsWith('image/'))
          photos.push(
            await sharp(await this.media.read(m))
              .rotate()
              .resize({ width: 900, withoutEnlargement: true })
              .jpeg({ quality: 70 })
              .toBuffer(),
          );
      } catch (e) {
        this.log.warn(`RA photo ${id}: ${e.message}`);
      }
    }
    return {
      company: company.name,
      site: site.name,
      number: prev.length + 1,
      from,
      to,
      previousClaim: prev.reduce((a, b) => a + b.currentClaim, 0),
      currentClaim: stated ?? Math.round(spendTotal),
      claimBasis: stated ? 'stated' : 'cost',
      work: days
        .filter((d) => d.work.length || d.mistriCount || d.beldarCount)
        .map((d) => ({
          date: label(d.dateKey),
          items: d.work,
          labour: [
            d.mistriCount ? `${d.mistriCount} mistri` : '',
            d.beldarCount ? `${d.beldarCount} beldar` : '',
            d.otherLabourCount ? `${d.otherLabourCount} other` : '',
          ]
            .filter(Boolean)
            .join(', '),
        })),
      spend: [...byCat.entries()]
        .map(([category, amount]) => ({ category: CATEGORY_LABEL[category as ExpenseCategory] ?? category, amount }))
        .sort((a, b) => b.amount - a.amount),
      spendTotal,
      materials: mats.map((r) => ({
        date: r.createdAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }),
        text: itemsText(r),
        dealer: r.dealerName,
      })),
      manDays:
        att.reduce((a, b) => a + (b.headCount ?? b.present.length ?? 0), 0) +
        days.reduce((a, d) => a + (d.mistriCount ?? 0) + (d.beldarCount ?? 0) + (d.otherLabourCount ?? 0), 0),
      photos,
    };
  }
}

/** Plain ASCII for the PDF's built-in fonts (no ₹ glyph in Helvetica). */
const rs = (n: number) => `Rs ${Math.round(n).toLocaleString('en-IN')}`;
const ascii = (s: string) =>
  s
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function render(d: RaData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true, info: { Title: `RA Bill ${d.number} - ${d.site}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const W = doc.page.width - 72;
    const ink = '#1f2a37';
    const muted = '#6b7280';
    const brand = '#0f766e';
    const fmt = (x: Date) => x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

    doc.rect(0, 0, doc.page.width, 78).fill(brand);
    doc
      .fillColor('#fff')
      .font('Helvetica-Bold')
      .fontSize(18)
      .text(ascii(d.company), 36, 20, { width: W * 0.6 });
    doc.font('Helvetica').fontSize(10).text('Running Account (RA) Bill', 36, 46);
    doc.font('Helvetica-Bold').fontSize(14).text(`RA-${d.number}`, 36, 20, { width: W, align: 'right' });
    doc
      .font('Helvetica')
      .fontSize(10)
      .text(`${ascii(d.site)}  |  ${fmt(d.from)} - ${fmt(d.to)}`, 36, 42, { width: W, align: 'right' });

    let y = 96;
    const heading = (t: string) => {
      if (y > doc.page.height - 120) {
        doc.addPage();
        y = 40;
      }
      doc.fillColor(brand).font('Helvetica-Bold').fontSize(11).text(t, 36, y);
      y = doc.y + 2;
      doc
        .moveTo(36, y)
        .lineTo(36 + W, y)
        .lineWidth(0.5)
        .strokeColor('#cbd5e1')
        .stroke();
      y += 6;
    };
    const line = (t: string, o: { bold?: boolean; color?: string; indent?: number } = {}) => {
      if (y > doc.page.height - 60) {
        doc.addPage();
        y = 40;
      }
      doc
        .fillColor(o.color ?? ink)
        .font(o.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9.5)
        .text(ascii(t), 36 + (o.indent ?? 0), y, { width: W - (o.indent ?? 0) });
      y = doc.y + 2;
    };

    // Claim summary
    const boxes: [string, string][] = [
      ['Previous claim', rs(d.previousClaim)],
      ['This claim', rs(d.currentClaim)],
      ['Cumulative', rs(d.previousClaim + d.currentClaim)],
    ];
    const bw = W / 3;
    boxes.forEach(([k, v], i) => {
      const x = 36 + i * bw;
      doc.roundedRect(x + 2, y, bw - 4, 48, 4).fill(i === 1 ? '#ecfdf5' : '#f1f5f9');
      doc
        .fillColor(muted)
        .font('Helvetica')
        .fontSize(8)
        .text(k.toUpperCase(), x + 12, y + 9);
      doc
        .fillColor(ink)
        .font('Helvetica-Bold')
        .fontSize(14)
        .text(v, x + 12, y + 23);
    });
    y += 60;
    if (d.claimBasis === 'cost')
      line('This claim is based on the cost recorded at site for the period (labour, material, equipment and other heads).', { color: muted });
    y += 4;

    heading('1. Work done (milestones)');
    if (!d.work.length) line('No progress updates recorded in this period.', { color: muted });
    for (const w of d.work) {
      line(`${w.date}: ${w.items.join('; ') || '-'}`, { bold: true });
      if (w.labour) line(`Labour: ${w.labour}`, { indent: 12, color: muted });
    }
    y += 4;

    heading('2. Cost summary for the period');
    for (const s of d.spend) line(`${s.category.padEnd(24, ' ')} ${rs(s.amount)}`);
    line(`Total: ${rs(d.spendTotal)}${d.manDays ? `   |   Labour man-days: ${d.manDays}` : ''}`, { bold: true });
    y += 4;

    heading('3. Material received (dealer-verified)');
    if (!d.materials.length) line('No verified deliveries in this period.', { color: muted });
    for (const m of d.materials) line(`${m.date}: ${m.text} - ${m.dealer}`);
    y += 4;

    if (d.photos.length) {
      heading('4. Site photos');
      const pw = (W - 12) / 2;
      const ph = pw * 0.66;
      d.photos.forEach((p, i) => {
        const col = i % 2;
        if (col === 0 && y + ph > doc.page.height - 50) {
          doc.addPage();
          y = 40;
        }
        try {
          doc.image(p, 36 + col * (pw + 12), y, { fit: [pw, ph], align: 'center', valign: 'center' });
        } catch {
          /* unreadable image */
        }
        if (col === 1 || i === d.photos.length - 1) y += ph + 10;
      });
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc
        .fillColor(muted)
        .font('Helvetica')
        .fontSize(8)
        .text('Prepared with OCTO  |  WhatsApp-first site ledger', 36, doc.page.height - 34, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}
