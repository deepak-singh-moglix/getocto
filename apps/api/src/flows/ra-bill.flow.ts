import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { CATEGORY_LABEL, ExpenseCategory, Interpretation } from '../common/types';
import { inr, istDateKey, itemsText } from '../common/util';
import { PDF_MUTED, PdfReport } from '../common/pdf';
import { MediaService } from '../core/media.service';
import { Company, Site } from '../schemas';
import { SiteResolver } from './site.resolver';
import { Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { AttendanceRepository, DailyProgressRepository, LedgerEntryRepository, MaterialReceiptRepository, RaBillRepository } from '../repositories';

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
    private readonly bills: RaBillRepository,
    private readonly progress: DailyProgressRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly attendance: AttendanceRepository,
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
      this.progress.search(site.companyId, { siteIds: [site._id], fromKey }, { oldest: true }),
      this.entries.search(site.companyId, { siteIds: [site._id], kind: 'EXPENSE', excludePersonal: true, from }),
      this.receipts.search(site.companyId, { siteIds: [site._id], status: 'VERIFIED', from }, { oldest: true }),
      this.attendance.search(site.companyId, { siteIds: [site._id], fromKey }),
      this.bills.ofSite(site.companyId, site._id),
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
const fmt = (x: Date) => x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** The client-ready RA bill: claim boxes, work done, cost, verified material, photos. */
function render(d: RaData): Promise<Buffer> {
  const pdf = new PdfReport(`RA Bill ${d.number} - ${d.site}`);
  pdf.banner({ title: d.company, sub: 'Running Account (RA) Bill' }, { title: `RA-${d.number}`, sub: `${d.site}  |  ${fmt(d.from)} - ${fmt(d.to)}` }, 78);
  pdf.kpis(
    [
      ['Previous claim', rs(d.previousClaim)],
      ['This claim', rs(d.currentClaim)],
      ['Cumulative', rs(d.previousClaim + d.currentClaim)],
    ],
    { height: 48, valueSize: 14, highlight: 1 },
  );
  if (d.claimBasis === 'cost')
    pdf.line('This claim is based on the cost recorded at site for the period (labour, material, equipment and other heads).', { color: PDF_MUTED });
  pdf.space(4);

  pdf.heading('1. Work done (milestones)');
  if (!d.work.length) pdf.line('No progress updates recorded in this period.', { color: PDF_MUTED });
  for (const w of d.work) {
    pdf.line(`${w.date}: ${w.items.join('; ') || '-'}`, { bold: true });
    if (w.labour) pdf.line(`Labour: ${w.labour}`, { indent: 12, color: PDF_MUTED });
  }
  pdf.space(4);

  pdf.heading('2. Cost summary for the period');
  pdf.table(
    [
      { h: 'Head', w: 0.7 },
      { h: 'Amount', w: 0.3, right: true },
    ],
    [...d.spend.map((x) => [x.category, rs(x.amount)]), ['Total', rs(d.spendTotal)]],
  );
  if (d.manDays) pdf.line(`Labour man-days: ${d.manDays}`, { color: PDF_MUTED });
  pdf.space(4);

  pdf.heading('3. Material received (dealer-verified)');
  if (!d.materials.length) pdf.line('No verified deliveries in this period.', { color: PDF_MUTED });
  for (const m of d.materials) pdf.line(`${m.date}: ${m.text} - ${m.dealer}`);
  pdf.space(4);

  if (d.photos.length) {
    pdf.heading('4. Site photos');
    pdf.photos(d.photos);
  }
  return pdf.finish(() => 'Prepared with OCTO  |  WhatsApp-first site ledger');
}
