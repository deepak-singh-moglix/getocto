import PDFDocument from 'pdfkit';

/** OCTO's PDF colours. */
export const PDF_INK = '#1f2a37';
export const PDF_MUTED = '#6b7280';
export const PDF_BRAND = '#0f766e';
export const PDF_RED = '#b91c1c';
export const PDF_AMBER = '#b45309';

/** The built-in PDF font has no emoji or Indic glyphs: drop them rather than print garbage. */
export const pdfText = (s: string | null | undefined) =>
  (s ?? '')
    .replace(/[^\x20-\x7E -ÿ\n–—‘’“”•…]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

export interface PdfColumn {
  h: string;
  /** Share of the page width, 0–1. */
  w: number;
  right?: boolean;
}

export interface LineStyle {
  bold?: boolean;
  color?: string;
  indent?: number;
  size?: number;
}

const LEFT = 36;
const TOP_OF_NEW_PAGE = 40;

/**
 * One A4 report with OCTO's look: a brand banner, a KPI strip, section headings, lines,
 * tables, a photo grid and a footer on every page. Text goes through pdfText, and content
 * flows onto a new page when it reaches the bottom.
 */
export class PdfReport {
  readonly doc: PDFKit.PDFDocument;
  /** Usable page width. */
  readonly width: number;
  y = 0;
  private readonly done: Promise<Buffer>;

  constructor(title: string) {
    this.doc = new PDFDocument({ size: 'A4', margin: LEFT, bufferPages: true, info: { Title: title } });
    const chunks: Buffer[] = [];
    this.done = new Promise((resolve, reject) => {
      this.doc.on('data', (c) => chunks.push(c));
      this.doc.on('end', () => resolve(Buffer.concat(chunks)));
      this.doc.on('error', reject);
    });
    this.width = this.doc.page.width - 2 * LEFT;
  }

  private get bottom() {
    return this.doc.page.height - 50;
  }

  /** Start a new page when `h` more points would not fit. */
  ensure(h: number) {
    if (this.y + h > this.bottom) {
      this.doc.addPage();
      this.y = TOP_OF_NEW_PAGE;
    }
  }

  space(h: number) {
    this.y += h;
  }

  /** The brand band at the top of the first page: big and small text on each side. */
  banner(left: { title: string; sub: string }, right: { title: string; sub: string }, height = 72) {
    const { doc, width: W } = this;
    doc.rect(0, 0, doc.page.width, height).fill(PDF_BRAND);
    doc
      .fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(18)
      .text(pdfText(left.title), LEFT, 20, { width: W * 0.55 });
    doc
      .font('Helvetica')
      .fontSize(10)
      .text(pdfText(left.sub), LEFT, 46, { width: W * 0.55 });
    doc.font('Helvetica-Bold').fontSize(13).text(pdfText(right.title), LEFT, 20, { width: W, align: 'right' });
    doc.font('Helvetica').fontSize(10).text(pdfText(right.sub), LEFT, 42, { width: W, align: 'right' });
    this.y = height + 16;
  }

  /** A row of grey boxes: label on top, value below. `highlight` tints one box green. */
  kpis(items: [string, string][], o: { height?: number; valueSize?: number; highlight?: number } = {}) {
    const { doc } = this;
    const h = o.height ?? 54;
    const kw = this.width / items.length;
    items.forEach(([label, value], i) => {
      const x = LEFT + i * kw;
      doc.roundedRect(x + 2, this.y, kw - 4, h, 4).fill(i === o.highlight ? '#ecfdf5' : '#f1f5f9');
      doc
        .fillColor(PDF_MUTED)
        .font('Helvetica')
        .fontSize(7.5)
        .text(label.toUpperCase(), x + 9, this.y + 8, { width: kw - 18 });
      doc
        .fillColor(PDF_INK)
        .font('Helvetica-Bold')
        .fontSize(o.valueSize ?? 10)
        .text(pdfText(value), x + 9, this.y + 21, { width: kw - 18 });
    });
    this.y += h + 14;
  }

  heading(t: string) {
    this.ensure(40);
    const { doc } = this;
    doc.fillColor(PDF_BRAND).font('Helvetica-Bold').fontSize(11.5).text(pdfText(t), LEFT, this.y);
    this.y = doc.y + 3;
    doc
      .moveTo(LEFT, this.y)
      .lineTo(LEFT + this.width, this.y)
      .lineWidth(0.5)
      .strokeColor('#cbd5e1')
      .stroke();
    this.y += 6;
  }

  line(t: string, o: LineStyle = {}) {
    this.ensure(16);
    const indent = o.indent ?? 0;
    this.doc
      .fillColor(o.color ?? PDF_INK)
      .font(o.bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(o.size ?? 9)
      .text(pdfText(t), LEFT + indent, this.y, { width: this.width - indent });
    this.y = this.doc.y + 3;
  }

  /** A header row and striped data rows; rows that do not fit start a new page. */
  table(cols: PdfColumn[], data: string[][]) {
    this.tableRow(
      cols,
      cols.map((c) => c.h),
      true,
      false,
    );
    data.forEach((d, i) => this.tableRow(cols, d, false, i % 2 === 0));
    this.y += 8;
  }

  private tableRow(cols: PdfColumn[], cells: string[], header: boolean, shade: boolean) {
    const { doc, width: W } = this;
    const font = header ? 'Helvetica-Bold' : 'Helvetica';
    const h =
      Math.max(
        ...cells.map((c, i) =>
          doc
            .font(font)
            .fontSize(8.5)
            .heightOfString(pdfText(c), { width: cols[i]!.w * W - 8 }),
        ),
      ) + 7;
    this.ensure(h);
    if (shade) doc.rect(LEFT, this.y - 2, W, h).fill('#f8fafc');
    let x = LEFT;
    cells.forEach((c, i) => {
      doc
        .fillColor(header ? PDF_MUTED : PDF_INK)
        .font(font)
        .fontSize(8.5)
        .text(pdfText(c), x + 4, this.y + 1, { width: cols[i]!.w * W - 8, align: cols[i]!.right ? 'right' : 'left' });
      x += cols[i]!.w * W;
    });
    this.y += h;
  }

  /** Images two to a row. */
  photos(images: Buffer[]) {
    const pw = (this.width - 12) / 2;
    const ph = pw * 0.66;
    images.forEach((img, i) => {
      const col = i % 2;
      if (col === 0) this.ensure(ph);
      try {
        this.doc.image(img, LEFT + col * (pw + 12), this.y, { fit: [pw, ph], align: 'center', valign: 'center' });
      } catch {
        /* unreadable image */
      }
      if (col === 1 || i === images.length - 1) this.y += ph + 10;
    });
  }

  /** Writes the footer on every page, closes the document and returns its bytes. */
  finish(footer: (page: number, pages: number) => string): Promise<Buffer> {
    const { doc } = this;
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      doc.page.margins.bottom = 0; // the footer sits below the text area
      doc
        .fillColor(PDF_MUTED)
        .font('Helvetica')
        .fontSize(7.5)
        .text(pdfText(footer(i + 1, range.count)), LEFT, doc.page.height - 32, { width: this.width, align: 'center', lineBreak: false });
    }
    doc.end();
    return this.done;
  }
}
