import { Injectable } from '@nestjs/common';
import { OutboundMessage } from '../channels/channel.types';
import { Interpretation, RegisterLine } from '../common/types';
import { fuzzyPick, istDateKey } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MediaService } from '../core/media.service';
import { MaterialReceiptRepository, StockRegisterRepository } from '../repositories';
import { RegisterRow, StockRegister } from '../schemas';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { MaterialFlow } from './material.flow';
import { MENU_BUTTON } from './menu';
import { SiteResolver } from './site.resolver';
import { dayLabel, materialKey, mismatchLines, normQty, qtyText, registerTable, round3, ROW_FIELDS, RowField, rowLabel } from './stock';
import { RegisterPlan, StockLevel, StockService } from './stock.service';
import { goId, parseAmount } from './tap';
import { Choice, choose, Turn } from './turn';

/** WhatsApp caps a message with buttons at 1024 characters. */
const BODY_MAX = 1000;
const STOCK_BUTTON = { id: goId('STOCK'), title: '📦 Stock dekhein' };
/** Stock that lasts this many days or less gets a warning. */
const LOW_DAYS = 3;

/**
 * Stock register by photo: OCTO reads the page, checks every balance, shows what saving will
 * change and waits for a tap. Nothing is written until [Save]; any number can be fixed with
 * one tap and one number first. Also daily use typed in chat and "stock kitna bacha".
 */
@Injectable()
export class StockFlow implements FlowHandler {
  constructor(
    private readonly stock: StockService,
    private readonly registers: StockRegisterRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly sites: SiteResolver,
    private readonly dir: DirectoryService,
    private readonly media: MediaService,
    private readonly material: MaterialFlow,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: {
        STOCK_REGISTER: (t, i, site) => this.read(t, i, site),
        STOCK_USED: (t, i, site) => this.used(t, i, site),
        STOCK: (t, i, site) => this.show(t, i, site),
      },
      buttons: {
        stock_review: (t, [id]) => this.withDraft(t, id, (reg) => this.review(t, reg)),
        stock_save: (t, [id, how]) => this.save(t, id, how === 'match'),
        stock_edit: (t, [id]) => this.withDraft(t, id, (reg) => this.pickRow(t, reg)),
        stock_row: (t, [id, i]) => this.withDraft(t, id, (reg) => this.pickField(t, reg, +i)),
        stock_fld: (t, [id, i, f]) => this.withDraft(t, id, (reg) => this.askNumber(t, reg, +i, f as RowField)),
        stock_cancel: (t, [id]) => this.cancel(t, id),
        stock_undo: (t, [id]) => this.undo(t, id),
        stock_dealer: (t, [id, receiptId, dealerId]) => this.onDealer(t, id, receiptId, dealerId),
      },
      replies: {
        // The one number asked for after [Aaya] / [Kharch] / [Bacha].
        STOCK_FIX: async (turn, a, ctx) => {
          if (ctx.isSkip) {
            await this.dir.setAwaiting(turn.user.phone, null);
            await this.withDraft(turn, a.data.regId, (reg) => this.review(turn, reg));
            return true;
          }
          const n = parseAmount(ctx.text);
          if (n == null || turn.media) return false;
          await this.dir.setAwaiting(turn.user.phone, null);
          await this.fixRow(turn, a.data.regId, a.data.row, a.data.field, n);
          return true;
        },
      },
    };
  }

  /** A register page was read: keep it as a draft and show it back for checking. */
  async read(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const page = interp.register;
    const rows = (page?.rows ?? []).filter((r) => r.opening != null || r.received || r.used || r.balance != null);
    if (!page || !rows.length) {
      return turn.reply('📒 Register ki photo saaf nahi padh paaye. Poora page, seedha aur roshni mein lekar dobara bhejein.');
    }
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const m = materialKey(page.material);
    // The page's unit may not be the one stock is kept in (kg of sariya → ton).
    const { qty: factor, unit } = normQty(m.key, 1, page.unit ?? m.unit);
    const scale = (n?: number | null) => (n == null ? null : round3(n * factor));
    const reg = await this.registers.create({
      companyId: turn.company._id,
      siteId: res.site._id,
      key: m.key,
      material: m.label,
      unit,
      rows: withOpening(withDates(rows)).map((r) => ({
        dateKey: r.date ?? null,
        opening: scale(r.opening),
        received: scale(r.received),
        used: scale(r.used),
        balance: scale(r.balance),
        note: r.note ?? null,
        dealerName: r.dealerName ?? null,
      })),
      mediaId: turn.media?._id ?? null,
      loggedBy: turn.user._id,
    });
    if (turn.media) await this.media.setMeta(turn.media._id, { kind: 'REGISTER' });
    await this.review(turn, reg.toObject(), res.site.name);
  }

  /** The page as read, the balance check, what saving changes, and the buttons. */
  async review(turn: Turn, reg: StockRegister, siteName?: string, note?: string) {
    const plan = await this.stock.plan(reg);
    const site = siteName ?? turn.sites.find((s) => String(s._id) === String(reg.siteId))?.name ?? '';
    const issues = mismatchLines(reg.rows, reg.unit);
    const text = [
      note ?? '',
      `📒 *${reg.material} register padha*${site ? ` · ${site}` : ''}`,
      registerTable(reg.rows),
      issues.length ? issues.join('\n') : '✅ Hisaab sahi: har line ka bacha mil gaya',
      '',
      '*Save karne par:*',
      ...planLines(plan, reg.material),
    ]
      .filter((l, i) => l || i > 0)
      .join('\n');
    const differs = plan.lastWritten != null && Math.abs(plan.lastWritten - plan.after) > 0.001;
    const buttons = differs
      ? [
          { id: `stock_save:${reg._id}`, title: `✅ Save (bacha ${round3(plan.after)})`.slice(0, 20) },
          { id: `stock_save:${reg._id}:match`, title: `📒 Register: ${round3(plan.lastWritten!)}`.slice(0, 20) },
          { id: `stock_edit:${reg._id}`, title: '✏️ Line badlo' },
        ]
      : [
          { id: `stock_save:${reg._id}`, title: '✅ Sahi hai, save' },
          { id: `stock_edit:${reg._id}`, title: '✏️ Line badlo' },
          { id: `stock_cancel:${reg._id}`, title: '❌ Galat padha' },
        ];
    const ask = differs
      ? `Stock ${qtyText(plan.after, reg.unit)} hoga, register mein ${qtyText(plan.lastWritten!, reg.unit)} likha hai. Kaunsa sahi hai?`
      : 'Save karein?';
    if (text.length + ask.length + 2 <= BODY_MAX) return turn.reply({ kind: 'buttons', text: `${text}\n\n${ask}`, buttons });
    await turn.reply(text);
    return turn.reply({ kind: 'buttons', text: ask, buttons });
  }

  private async save(turn: Turn, regId: string, matchWritten: boolean) {
    const reg = await this.registers.inCompany(turn.company._id, regId);
    if (!reg) return turn.reply('Ye register page nahi mila.');
    if (reg.status !== 'DRAFT')
      return turn.reply(reg.status === 'SAVED' ? '✅ Ye page pehle hi save ho chuka hai.' : 'Ye page ab save nahi ho sakta. Photo dobara bhejein.');
    const done = await this.stock.saveRegister(reg, matchWritten);
    if (!done) return turn.reply('✅ Ye page pehle hi save ho chuka hai.');
    const levels = await this.stock.levels(reg.companyId, reg.siteId);
    const now = levels.find((l) => l.key === reg.key && l.unit === reg.unit);
    const p = done.plan;
    const usedNew = p.used.filter((u) => !u.same);
    const lines = [
      `✅ *Register save ho gaya* · ${reg.material}`,
      p.opening && !p.opening.already ? `• Opening: ${qtyText(p.opening.qty, reg.unit)} (${dayLabel(p.opening.dateKey)})` : '',
      usedNew.length ? `• Kharch ${usedNew.length} din: ${qtyText(sum(usedNew.map((u) => u.qty)), reg.unit)}` : '',
      done.receiptIds.length ? `• Maal aaya: ${qtyText(sum(p.received.filter((r) => !r.duplicate).map((r) => r.qty)), reg.unit)}` : '',
      matchWritten && p.lastWritten != null && p.lastWritten !== p.after
        ? `• Register ke hisaab se ${signed(p.lastWritten - p.after)} ${reg.unit} adjust kiya`
        : '',
      `📦 *${reg.material} stock abhi: ${qtyText(now?.qty ?? 0, reg.unit)}*${lowNote(now)}`,
    ];
    await turn.reply({
      kind: 'buttons',
      text: lines.filter(Boolean).join('\n'),
      buttons: [STOCK_BUTTON, { id: `stock_undo:${reg._id}`, title: '↩️ Undo' }, MENU_BUTTON],
    });
    if (done.receiptIds.length) await this.askDealer(turn, reg, done.receiptIds[0]);
  }

  /** "5 Oct ko 200 bori kahan se aaya?": a dealer picker for a delivery read off the page. */
  private async askDealer(turn: Turn, reg: StockRegister, receiptId: string) {
    const receipt = await this.receipts.inCompany(turn.company._id, receiptId);
    if (!receipt) return;
    const item = receipt.items[0];
    const what = `📦 ${dayLabel(istDateKey(receipt.createdAt))} ko ${qtyText(item?.qty ?? 0, item?.unit ?? reg.unit)} ${reg.material} aaya.`;
    const dealers = await this.dir.companyDealers(turn.company._id);
    if (!dealers.length) {
      await this.dir.setAwaiting(turn.user.phone, 'DEALER_NAME', { receiptId }, 10);
      return turn.reply(`${what} Dealer ka naam bata dein (jaise "Rakesh Traders"), ya "skip".`);
    }
    const read = receipt.dealerName !== 'Unknown dealer' ? fuzzyPick(receipt.dealerName, dealers, (d) => [d.name]) : undefined;
    const ordered = read ? [read, ...dealers.filter((d) => d !== read)] : dealers;
    const choices: Choice[] = [
      ...ordered
        .slice(0, 9)
        .map((d) => ({ id: `stock_dealer:${reg._id}:${receiptId}:${d._id}`, title: d.name, description: d === read ? 'Register mein likha' : undefined })),
      { id: `stock_dealer:${reg._id}:${receiptId}:none`, title: 'Naam nahi pata' },
    ];
    return turn.reply(choose(`${what} Kis dealer se?`, choices, 'Dealer chunein', 'Dealers'));
  }

  private async onDealer(turn: Turn, regId: string, receiptId: string, dealerId: string) {
    const reg = await this.registers.inCompany(turn.company._id, regId);
    if (!reg || reg.status !== 'SAVED' || !reg.awaitingDealer.some((r) => String(r) === receiptId))
      return turn.reply('Is delivery ka dealer pehle hi chuna ja chuka hai.');
    await this.registers.dropReceipt(turn.company._id, regId, receiptId);
    if (dealerId === 'none') await turn.reply('Theek hai, delivery dealer ke bina save hai.');
    else {
      const dealer = (await this.dir.companyDealers(turn.company._id)).find((d) => String(d._id) === dealerId);
      if (dealer) await this.material.onDealerName(turn, receiptId, dealer.name, dealer.phone ?? null);
    }
    const next = reg.awaitingDealer.map(String).find((r) => r !== receiptId);
    if (next) await this.askDealer(turn, reg, next);
  }

  private async pickRow(turn: Turn, reg: StockRegister) {
    const rows: Choice[] = reg.rows.slice(0, 9).map((r, i) => ({
      id: `stock_row:${reg._id}:${i}`,
      title: `${dayLabel(r.dateKey)}${r.opening != null ? ' opening' : ''}`,
      description: rowLabel(r),
    }));
    return turn.reply(
      choose('Kaunsi line badalni hai?', [...rows, { id: `stock_cancel:${reg._id}`, title: '❌ Galat padha, chhodo' }], 'Line chunein', 'Register'),
    );
  }

  private async pickField(turn: Turn, reg: StockRegister, i: number) {
    const r = reg.rows[i];
    if (!r) return this.review(turn, reg);
    const fields: RowField[] = r.opening != null ? ['opening'] : ['received', 'used', 'balance'];
    const buttons = fields.map((f) => ({
      id: `stock_fld:${reg._id}:${i}:${f}`,
      title: `${ROW_FIELDS[f]} (${r[f] == null ? '–' : round3(r[f])})`.slice(0, 20),
    }));
    if (buttons.length < 3) buttons.push({ id: `stock_review:${reg._id}`, title: '← Wapas' });
    return turn.reply({ kind: 'buttons', text: `${rowLabel(r)}\nKya badlein?`, buttons });
  }

  private async askNumber(turn: Turn, reg: StockRegister, i: number, field: RowField) {
    const r = reg.rows[i];
    if (!r || !(field in ROW_FIELDS)) return this.review(turn, reg);
    await this.dir.setAwaiting(turn.user.phone, 'STOCK_FIX', { regId: String(reg._id), row: i, field }, 30);
    const now = r[field] == null ? '' : ` Abhi: ${round3(r[field])}`;
    return turn.reply(`${dayLabel(r.dateKey)} ka sahi *${ROW_FIELDS[field].toLowerCase()}* bhejein (bas number, ${reg.unit} mein).${now}`);
  }

  private async fixRow(turn: Turn, regId: string, i: number, field: RowField, n: number) {
    await this.withDraft(turn, regId, async (reg) => {
      const r = reg.rows[i];
      if (!r) return this.review(turn, reg);
      const before = r[field];
      const rows: RegisterRow[] = reg.rows.map((x, j) => (j === i ? { ...x, [field]: n } : x));
      await this.registers.setRows(turn.company._id, regId, rows);
      const note = `✏️ ${dayLabel(r.dateKey)} ${ROW_FIELDS[field].toLowerCase()}: ${before == null ? '–' : round3(before)} → ${round3(n)}\n`;
      return this.review(turn, { ...reg, rows }, undefined, note);
    });
  }

  private async cancel(turn: Turn, regId: string) {
    await this.registers.claim(turn.company._id, regId, 'DRAFT', { status: 'CANCELLED' });
    return turn.reply({
      kind: 'buttons',
      text: 'Theek hai, kuch save nahi kiya. Page seedha aur roshni mein lekar photo dobara bhejein.',
      buttons: [MENU_BUTTON],
    });
  }

  private async undo(turn: Turn, batchId: string) {
    const ok = await this.stock.undo(turn.company._id, batchId);
    return turn.reply(ok ? '↩️ Hata diya. Stock pehle jaisa ho gaya.' : 'Ye pehle hi hata diya gaya hai.');
  }

  /** "aaj 50 bori cement laga": use typed in chat. */
  async used(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const items = interp.material?.items?.filter((i) => i.qty) ?? [];
    if (!items.length) return turn.reply('Kitna maal laga? Jaise: "aaj 50 bori cement laga"');
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const done = await this.stock.recordUse(turn.company._id, res.site._id, turn.user._id, items, istDateKey());
    const levels = await this.stock.levels(turn.company._id, res.site._id);
    const lines = done.lines.map((l) => {
      const now = levels.find((x) => x.key === l.key && x.unit === l.unit);
      return `• ${l.material} ${qtyText(l.qty, l.unit)} → bacha ${qtyText(now?.qty ?? 0, l.unit)}${lowNote(now)}`;
    });
    return turn.reply({
      kind: 'buttons',
      text: [`📉 *Kharch likha* · ${res.site.name}`, ...lines].join('\n'),
      buttons: [{ id: `stock_undo:${done.batchId}`, title: '↩️ Undo' }, STOCK_BUTTON],
    });
  }

  /** "cement kitna bacha", "stock": the site's stock, with days left at the recent rate. */
  async show(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const want = interp.query?.material ? materialKey(interp.query.material).key : null;
    const levels = (await this.stock.levels(turn.company._id, res.site._id)).filter((l) => !want || l.key === want);
    if (!levels.length) {
      return turn.reply({
        kind: 'buttons',
        text: `📦 ${res.site.name}: abhi ${want ? 'is maal ka ' : ''}koi stock record nahi.\nStock register ki photo bhejein, ya likhein: "aaj 50 bori cement laga".`,
        buttons: [MENU_BUTTON],
      });
    }
    return turn.reply(stockMessage(res.site.name, levels));
  }

  /** Runs `fn` on a draft page; says so if it was saved or cancelled meanwhile. */
  private async withDraft(turn: Turn, regId: string, fn: (reg: StockRegister) => Promise<unknown>) {
    const reg = await this.registers.inCompany(turn.company._id, regId);
    if (!reg) return turn.reply('Ye register page nahi mila.');
    if (reg.status !== 'DRAFT')
      return turn.reply(
        reg.status === 'SAVED'
          ? '✅ Ye page save ho chuka hai. Badalna ho to [Undo] karke photo dobara bhejein.'
          : 'Ye page chhod diya gaya tha. Photo dobara bhejein.',
      );
    return fn(reg);
  }
}

/** "Save karne par" bullets: what the page adds, what is already in OCTO, and the stock after. */
export function planLines(p: RegisterPlan, material: string): string[] {
  const u = p.unit;
  const usedNew = p.used.filter((x) => !x.same);
  const replacing = usedNew.filter((x) => x.replaces > 0).length;
  const sameDays = p.used.length - usedNew.length;
  const newIn = p.received.filter((r) => !r.duplicate);
  const dupIn = p.received.length - newIn.length;
  return [
    p.opening ? `• Opening ${qtyText(p.opening.qty, u)} (${dayLabel(p.opening.dateKey)})${p.opening.already ? ': pehle se hai' : ''}` : '',
    usedNew.length
      ? `• Kharch ${usedNew.length} din: ${qtyText(sum(usedNew.map((x) => x.qty)), u)}${replacing ? ` (${replacing} din ki purani entry badlegi)` : ''}`
      : '',
    sameDays ? `• ${sameDays} din ka kharch pehle se same hai` : '',
    newIn.length ? `• Maal aaya: ${newIn.map((r) => `${qtyText(r.qty, u)} (${dayLabel(r.dateKey)})`).join(', ')}` : '',
    dupIn ? `• ${dupIn} delivery pehle se logged hai, dobara nahi judegi` : '',
    `• ${material} stock: ${qtyText(p.before, u)} → *${qtyText(p.after, u)}*`,
  ].filter(Boolean);
}

/** The stock reply: one fixed-width line per material, and a warning for what runs out soon. */
export function stockMessage(siteName: string, levels: StockLevel[]): OutboundMessage {
  const rows = levels
    .slice(0, 15)
    .map((l) => `${l.material.slice(0, 10).padEnd(10)} ${qtyText(l.qty, l.unit).padStart(12)}${l.qty < 0 ? '  ⚠️' : lowNote(l, true)}`);
  const low = levels.filter((l) => l.daysLeft != null && l.daysLeft <= LOW_DAYS);
  const rate = levels
    .filter((l) => l.perDay)
    .slice(0, 2)
    .map((l) => `${l.material} roz ~${qtyText(round3(l.perDay!), l.unit)}`);
  const text = [
    `📦 *${siteName} stock*`,
    '```',
    ...rows,
    '```',
    rate.length ? `Kharch: ${rate.join(', ')}` : '',
    low.length ? `⚠️ ${low.map((l) => l.material).join(', ')} ${LOW_DAYS} din mein khatam ho sakta hai. Indent bhejein.` : '',
    levels.some((l) => l.qty < 0) ? 'Minus stock = opening nahi pata. Register ki photo bhejein.' : '',
  ];
  return { kind: 'buttons', text: text.filter(Boolean).join('\n'), buttons: [MENU_BUTTON] };
}

function lowNote(l: StockLevel | undefined, short = false): string {
  if (!l?.daysLeft && l?.daysLeft !== 0) return '';
  if (l.daysLeft > LOW_DAYS) return '';
  return short ? `  ⚠️ ${l.daysLeft}d` : ` ⚠️ ~${l.daysLeft} din ka`;
}

/**
 * Every line gets a day: a blank date repeats the line above, and lines before the first
 * date (an "O.B." line is often undated) take the first date on the page.
 */
export function withDates<T extends { date?: string | null }>(rows: T[]): T[] {
  let last: string | null = null;
  const forward = rows.map((r) => ({ ...r, date: (last = r.date || last) }));
  const first = forward.find((r) => r.date)?.date ?? null;
  return forward.map((r) => ({ ...r, date: r.date ?? first }));
}

/**
 * A line with only a balance is where counting started: the page's first line, or one marked
 * O.B. / opening / B/F. Models often put that number in the balance column; it is an opening.
 */
export function withOpening<T extends RegisterLine>(rows: T[]): T[] {
  return rows.map((r, i) => {
    const balanceOnly = r.opening == null && r.balance != null && !r.received && !r.used;
    const marked = /\b(o\.?\s?b\.?|opening|b\/?f|brought)\b/i.test(r.note ?? '');
    return balanceOnly && (i === 0 || marked) ? { ...r, opening: r.balance, balance: null } : r;
  });
}

const sum = (ns: number[]) => round3(ns.reduce((s, n) => s + n, 0));
const signed = (n: number) => (n > 0 ? `+${round3(n)}` : String(round3(n)));
