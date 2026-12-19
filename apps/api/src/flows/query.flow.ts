import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { CATEGORY_LABEL, ExpenseCategory, Interpretation, QueryPeriod } from '../common/types';
import { fuzzyPick, inr, istDateKey, istDayRange, normName, titleCase } from '../common/util';
import { DirectoryService, escapeRe } from '../core/directory.service';
import { LedgerEntry, MaterialReceipt, Payee, ReceiptStatus, UpiPayment } from '../schemas';
import { itemsText } from '../common/util';
import { SiteOpsFlow } from './site-ops.flow';
import { Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { LedgerEntryRepository, MaterialReceiptRepository, PayeeRepository, UpiPaymentRepository, UserRepository } from '../repositories';

export const PERIOD_LABEL: Record<QueryPeriod, string> = {
  ALL: 'ab tak',
  TODAY: 'aaj',
  YESTERDAY: 'kal',
  WEEK: 'is hafte',
  LAST_WEEK: 'pichle hafte',
  MONTH: 'is mahine',
  LAST_MONTH: 'pichle mahine',
};

/** [from, to) for a period, in IST calendar terms. */
export function periodRange(p: QueryPeriod, now = new Date()): { from: Date | null; to: Date | null } {
  const today = istDayRange(istDateKey(now));
  const day = 86_400_000;
  switch (p) {
    case 'TODAY':
      return { from: today.start, to: today.end };
    case 'YESTERDAY':
      return { from: new Date(today.start.getTime() - day), to: today.start };
    case 'WEEK': {
      // Week starts Monday (IST).
      const dow = (new Date(today.start.getTime() + 5.5 * 3600_000).getUTCDay() + 6) % 7;
      return { from: new Date(today.start.getTime() - dow * day), to: null };
    }
    case 'LAST_WEEK': {
      const dow = (new Date(today.start.getTime() + 5.5 * 3600_000).getUTCDay() + 6) % 7;
      const monday = today.start.getTime() - dow * day;
      return { from: new Date(monday - 7 * day), to: new Date(monday) };
    }
    case 'MONTH':
      return { from: istDayRange(`${istDateKey(now).slice(0, 7)}-01`).start, to: null };
    case 'LAST_MONTH': {
      const [y, m] = istDateKey(now).slice(0, 7).split('-').map(Number);
      const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
      return { from: istDayRange(`${prev}-01`).start, to: istDayRange(`${istDateKey(now).slice(0, 7)}-01`).start };
    }
    default:
      return { from: null, to: null };
  }
}

/** "kitna kharcha / expense hua": asks for spend, not for who was paid. */
const SPEND_WORD = /\b(kharch|kharcha|kharche|kharchaa|expense|expenses|spend|spent|lagat)\b/i;

const MODE_LABEL: Record<Line['mode'], string> = { CASH: 'Cash', UPI: 'UPI', IMPREST: 'Imprest', UNTAGGED: 'UPI' };

interface Line {
  at: Date;
  amount: number;
  mode: 'CASH' | 'UPI' | 'IMPREST' | 'UNTAGGED';
  by: string;
  what: string;
  site?: string;
}

/**
 * Questions about money already recorded: "ab tak Ramu ko kitne bheje?".
 * Sums cash expenses and UPI payments whose payee / item names the person, plus imprest if
 * the person is one of the company's engineers. Scope: the group's site in a site group,
 * otherwise the sites the asker can see.
 */
@Injectable()
export class QueryFlow implements FlowHandler {
  constructor(
    private readonly userRepo: UserRepository,
    private readonly dir: DirectoryService,
    private readonly entries: LedgerEntryRepository,
    private readonly payments: UpiPaymentRepository,
    private readonly payees: PayeeRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly siteOps: SiteOpsFlow,
  ) {}

  routes(): FlowRoutes {
    return { intents: { MATERIAL_TOTAL: (t, i) => this.materialTotal(t, i), EXPENSE_TOTAL: (t, i) => this.expenseTotal(t, i) } };
  }

  /**
   * "rakesh se ab tak kitna maal liya?", "is mahine kitna cement aaya": material received,
   * summed per material and unit, with delivery status; for a named dealer also what has
   * been paid to them.
   */
  async materialTotal(turn: Turn, interp: Interpretation) {
    const period = interp.query?.period ?? 'ALL';
    const { from, to } = periodRange(period);
    const companyId = turn.company._id;
    const { groupSite, scopeSites, scope } = this.scopeOf(turn, interp);
    if (!scopeSites.length) {
      await turn.reply('Aapki koi site nahi hai, isliye hisaab nahi dikha sakte.');
      return;
    }
    const siteIds = scopeSites.map((s) => s._id);
    const when$ = PERIOD_LABEL[period];
    const wordRe = (raw?: string | null) => {
      const w =
        normName(raw ?? '')
          .split(' ')
          .filter((x) => x.length >= 3)[0] ?? normName(raw ?? '');
      return w ? new RegExp(`(^|[^a-z])${escapeRe(w)}`, 'i') : null;
    };

    // Dealer: prefer a known dealer's full name ("rakesh" → "Rakesh Traders").
    const asked = interp.query?.name?.trim() || null;
    const dealers = asked ? await this.dir.companyDealers(companyId) : [];
    const dealer = asked ? fuzzyPick(asked, dealers, (d) => [d.name]) : null;
    const dealerName = dealer?.name ?? asked;
    const dealerRe = wordRe(dealerName);
    const matRe = wordRe(interp.query?.material);

    const rows = await this.receipts
      .find({
        companyId,
        siteId: { $in: siteIds },
        ...(from || to ? { createdAt: { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } } : {}),
        ...(dealer ? { $or: [{ dealerId: dealer._id }, { dealerName: dealerRe }] } : dealerRe ? { dealerName: dealerRe } : {}),
      })
      .sort({ createdAt: -1 })
      .lean();

    // Per material + unit. With a material filter, only matching lines count.
    const tally = new Map<string, { material: string; unit: string; qty: number; deliveries: number }>();
    const used: typeof rows = [];
    for (const r of rows) {
      const items = r.items.filter((i) => !matRe || matRe.test(i.material ?? ''));
      if (!items.length) continue;
      used.push({ ...r, items });
      for (const i of items) {
        const material = titleCase(i.material ?? 'Maal');
        const unit = (i.unit ?? '').toLowerCase();
        const key = `${normName(material)}|${unit}`;
        const t = tally.get(key) ?? { material, unit, qty: 0, deliveries: 0 };
        t.qty += i.qty ?? 0;
        t.deliveries += 1;
        tally.set(key, t);
      }
    }

    const who = dealerName ? `*${dealerName}* se` : '';
    const what = interp.query?.material ? titleCase(interp.query.material) : 'maal';
    if (!used.length) {
      const spent = matRe ? await this.materialSpend(companyId, siteIds, matRe, from, to) : null;
      if (spent?.sum) {
        await turn.reply(
          `📦 ${when$} ${what}${scope}\nDelivery (challan) ka record nahi hai.\n💸 ${what} par kharcha (bills): *${inr(spent.sum)}* (${spent.n})`,
        );
        return;
      }
      await turn.reply(
        `🔎 ${who ? `${who} ` : ''}${when$} koi ${what} receive nahi hua${scope}.\nMaal aane par bhejein, jaise "200 bori cement aaya Rakesh Traders se".`,
      );
      return;
    }

    const STATUS: Record<ReceiptStatus, string> = {
      VERIFIED: '✅ confirmed',
      PENDING_DEALER: '⏳ dealer confirm baaki',
      AWAITING_DEALER_PHONE: '⏳ dealer number baaki',
      DISPUTED: '⚠️ disputed',
    };
    const count = (st: ReceiptStatus[]) => used.filter((r) => st.includes(r.status)).length;
    const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, ''));
    const lines = [...tally.values()]
      .sort((a, b) => b.deliveries - a.deliveries)
      .map(
        (t) =>
          `• ${t.material}: *${t.qty ? `${qty(t.qty)}${t.unit ? ` ${t.unit}` : ''}` : 'qty nahi likhi'}* (${t.deliveries} ${t.deliveries === 1 ? 'delivery' : 'deliveries'})`,
      );
    const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
    const recent = used.slice(0, 5).map((r) => `${day(r.createdAt)} · ${itemsText(r)}${dealerName ? '' : ` · ${r.dealerName}`} · ${STATUS[r.status]}`);
    const status = `✅ ${count(['VERIFIED'])} confirmed · ⏳ ${count(['PENDING_DEALER', 'AWAITING_DEALER_PHONE'])} pending · ⚠️ ${count(['DISPUTED'])} disputed`;

    // For a dealer, money paid to them too (cash entries naming them + their UPI payments).
    let paid = '';
    if (dealerRe) {
      const upi = await this.payments.find({ companyId, payeeName: dealerRe }, { _id: 1 }).lean();
      const money = await this.entries
        .find({
          companyId,
          kind: 'EXPENSE',
          status: 'ACTIVE',
          siteId: { $in: siteIds },
          $or: [{ paidTo: dealerRe }, { item: dealerRe }, ...(upi.length ? [{ upiPaymentId: { $in: upi.map((u) => u._id) } }] : [])],
        })
        .lean();
      const sum = money.reduce((a, b) => a + b.amount, 0);
      paid = `\n\n💸 ${dealerName} ko payment ab tak: ${sum ? `*${inr(sum)}*` : 'koi record nahi'}`;
    }

    // "cement kitna laga": money spent on that material too (parchi/UPI entries naming it).
    if (matRe && !dealerRe) {
      const spent = await this.materialSpend(companyId, siteIds, matRe, from, to);
      if (spent.sum) paid = `\n\n💸 ${what} par kharcha (bills): *${inr(spent.sum)}* (${spent.n})`;
    }

    // One site: material moved in/out by inter-site transfers too.
    if (scopeSites.length === 1 && !dealerRe) {
      const moved = await this.siteOps.netFor(scopeSites[0], matRe);
      if (moved.length) paid += `\n\n🚚 Transfers:\n${moved.slice(0, 5).join('\n')}`;
    }

    await turn.reply(
      `📦 ${who ? `${who} ` : ''}${when$} ${what}${scope}\n${lines.join('\n')}\n${status}\n\n_Recent:_\n${recent.join('\n')}${used.length > 5 ? `\n…aur ${used.length - 5}` : ''}${paid}`,
    );
  }

  async payeeTotal(turn: Turn, interp: Interpretation) {
    const asked = interp.query?.name?.trim();
    // "iss month kitna expense on labour chai": a spend question, not "who was paid".
    if (!asked && (interp.query?.category || interp.query?.item || SPEND_WORD.test(turn.msg.text ?? ''))) return this.expenseTotal(turn, interp);
    if (!asked) return this.everyone(turn, interp.query?.period ?? 'ALL', interp);
    const period = interp.query?.period ?? 'ALL';
    const { from, to } = periodRange(period);
    const companyId = turn.company._id;

    const { groupSite, scopeSites, scope } = this.scopeOf(turn, interp);
    if (!scopeSites.length) {
      await turn.reply('Aapki koi site nahi hai, isliye hisaab nahi dikha sakte.');
      return;
    }
    const siteIds = scopeSites.map((s) => s._id);
    const siteName = (id: any) => scopeSites.find((s) => String(s._id) === String(id))?.name;

    // Match on any word of the name, at a word start ("Ramu" ↔ "RAMU KUMAR", "Ramu hafta").
    const first =
      normName(asked)
        .split(' ')
        .filter((w) => w.length >= 3)[0] ?? normName(asked);
    if (!first) {
      await turn.reply('Naam samajh nahi aaya. Jaise: "ab tak Ramu ko kitne diye?"');
      return;
    }
    const re = new RegExp(`(^|[^a-z])${escapeRe(first)}`, 'i');

    // Payees the owner labelled with this name ("Ramu mistri") count too.
    const labelled = await this.payees.find({ companyId, $or: [{ label: re }, { name: re }] }, { _id: 1 }).lean();
    const payeeIds = labelled.map((p) => p._id);

    const when = (field: string) => (from || to ? { [field]: { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } } : {});

    const upiIdsForPayees = payeeIds.length ? (await this.payments.find({ companyId, payeeId: { $in: payeeIds } }, { _id: 1 }).lean()).map((p) => p._id) : [];
    const expenseRows = await this.entries
      .find({
        companyId,
        kind: 'EXPENSE',
        status: 'ACTIVE',
        siteId: { $in: siteIds },
        category: { $ne: 'PERSONAL' },
        ...when('occurredAt'),
        $or: [{ paidTo: re }, { item: re }, ...(upiIdsForPayees.length ? [{ upiPaymentId: { $in: upiIdsForPayees } }] : [])],
      })
      .sort({ occurredAt: -1 })
      .lean();

    // An engineer with this name: cash handed over as imprest.
    const engineers = await this.dir.companySupervisors(companyId);
    const engineer = fuzzyPick(asked, engineers, (e) => [e.name]);
    const engineerHit = engineer && re.test(engineer.name) ? engineer : null;
    const imprestRows = engineerHit
      ? await this.entries
          .find({ companyId, kind: 'IMPREST', status: 'ACTIVE', holderId: engineerHit._id, siteId: { $in: siteIds }, ...when('occurredAt') })
          .sort({ occurredAt: -1 })
          .lean()
      : [];

    // UPI screenshots not yet tagged to a site: no site, so only outside a site group.
    const untagged = groupSite
      ? []
      : await this.payments
          .find({
            companyId,
            status: 'PENDING_TAG',
            ...when('paidAt'),
            $or: [{ payeeName: re }, ...(payeeIds.length ? [{ payeeId: { $in: payeeIds } }] : [])],
          })
          .lean();

    const people = await this.userRepo.ofCompany(companyId);
    const nameOf = (id: any) => people.find((u) => String(u._id) === String(id))?.name ?? '—';

    // One line per ledger group (a voice note with two items is one payment).
    const byGroup = new Map<string, Line>();
    for (const e of expenseRows) {
      const g = byGroup.get(e.groupId);
      if (g) {
        g.amount += e.amount;
        continue;
      }
      byGroup.set(e.groupId, {
        at: e.occurredAt,
        amount: e.amount,
        mode: e.mode,
        by: nameOf(e.holderId ?? e.createdBy),
        what: CATEGORY_LABEL[e.category as ExpenseCategory] ?? e.item ?? '',
        site: siteName(e.siteId),
      });
    }
    const lines: Line[] = [
      ...byGroup.values(),
      ...imprestRows.map((e) => ({
        at: e.occurredAt,
        amount: e.amount,
        mode: 'IMPREST' as const,
        by: nameOf(e.createdBy),
        what: 'Site cash',
        site: siteName(e.siteId),
      })),
      ...untagged.map((p) => ({ at: p.paidAt, amount: p.amount, mode: 'UNTAGGED' as const, by: nameOf(p.submittedBy), what: 'UPI (site tag baaki)' })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());

    const who = engineerHit?.name ?? asked;
    const when$ = PERIOD_LABEL[period];
    if (!lines.length) {
      await turn.reply(`🔎 ${who} ke naam se ${when$} koi payment nahi mila${scope}.\nEntry mein naam likhein, jaise "Ramu ko 2000 diye".`);
      return;
    }

    const sum = (m: Line['mode']) => lines.filter((l) => l.mode === m).reduce((a, b) => a + b.amount, 0);
    const count = (m: Line['mode']) => lines.filter((l) => l.mode === m).length;
    const total = lines.reduce((a, b) => a + b.amount, 0);
    const parts: string[] = [];
    if (count('CASH')) parts.push(`• Cash: ${inr(sum('CASH'))} (${count('CASH')})`);
    if (count('UPI')) parts.push(`• UPI: ${inr(sum('UPI'))} (${count('UPI')})`);
    if (count('IMPREST')) parts.push(`• Site cash (imprest): ${inr(sum('IMPREST'))} (${count('IMPREST')})`);
    if (count('UNTAGGED')) parts.push(`• UPI, site tag baaki: ${inr(sum('UNTAGGED'))} (${count('UNTAGGED')})`);

    const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
    const recent = lines.slice(0, 5).map((l) => `${day(l.at)} · ${inr(l.amount)} · ${MODE_LABEL[l.mode]} · ${l.by}${l.what ? ` · ${l.what}` : ''}`);
    const more = lines.length > 5 ? `\n…aur ${lines.length - 5} entries` : '';

    await turn.reply(`💸 *${who}* ko ${when$}: *${inr(total)}*${scope}\n${parts.join('\n')}\n\n_Recent:_\n${recent.join('\n')}${more}`);
  }

  /**
   * "kis kis ko kitna diya, kab diya": every payee with their total and dates. Expenses go
   * under their payee (paidTo, else the UPI payee), imprest under the engineer, and entries
   * with no name under "Bina naam".
   */
  private async everyone(turn: Turn, period: QueryPeriod, interp?: Interpretation) {
    const { from, to } = periodRange(period);
    const companyId = turn.company._id;
    const { scopeSites, scope } = this.scopeOf(turn, interp);
    if (!scopeSites.length) {
      await turn.reply('Aapki koi site nahi hai, isliye hisaab nahi dikha sakte.');
      return;
    }
    const siteIds = scopeSites.map((s) => s._id);
    const when = (field: string) => (from || to ? { [field]: { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } } : {});

    const [expenseRows, imprestRows, engineers] = await Promise.all([
      this.entries
        .find({ companyId, kind: 'EXPENSE', status: 'ACTIVE', siteId: { $in: siteIds }, category: { $ne: 'PERSONAL' }, ...when('occurredAt') })
        .sort({ occurredAt: -1 })
        .lean(),
      this.entries
        .find({ companyId, kind: 'IMPREST', status: 'ACTIVE', siteId: { $in: siteIds }, ...when('occurredAt') })
        .sort({ occurredAt: -1 })
        .lean(),
      this.dir.companySupervisors(companyId),
    ]);
    const upiIds = expenseRows.map((e) => e.upiPaymentId).filter((x): x is Types.ObjectId => !!x);
    const upis = upiIds.length ? await this.payments.find({ companyId, _id: { $in: upiIds } }, { payeeName: 1, payeeId: 1 }).lean() : [];
    const labelIds = upis.map((u) => u.payeeId).filter((x): x is Types.ObjectId => !!x);
    const labels = labelIds.length ? await this.payees.find({ companyId, _id: { $in: labelIds } }, { label: 1, name: 1 }).lean() : [];
    const upiPayee = (id: any) => {
      const u = upis.find((x) => String(x._id) === String(id));
      if (!u) return null;
      const p = labels.find((l) => String(l._id) === String(u.payeeId));
      return p?.label || p?.name || u.payeeName || null;
    };

    interface Payment {
      at: Date;
      amount: number;
      mode: Line['mode'];
      what: string;
    }
    const buckets = new Map<string, { name: string; rows: Payment[] }>();
    const add = (name: string | null, p: Payment) => {
      const label = name?.trim() || 'Bina naam';
      const key = normName(label) || label;
      const b = buckets.get(key) ?? { name: label, rows: [] };
      b.rows.push(p);
      buckets.set(key, b);
    };

    // One payment per ledger group (a voice note with two items is one payment).
    const groups = new Map<string, { name: string | null; p: Payment }>();
    for (const e of expenseRows) {
      const g = groups.get(e.groupId);
      if (g) {
        g.p.amount += e.amount;
        continue;
      }
      const name = e.paidTo || (e.upiPaymentId ? upiPayee(e.upiPaymentId) : null);
      const what = name ? (CATEGORY_LABEL[e.category as ExpenseCategory] ?? '') : e.item || CATEGORY_LABEL[e.category as ExpenseCategory] || '';
      groups.set(e.groupId, { name, p: { at: e.occurredAt, amount: e.amount, mode: e.mode, what } });
    }
    for (const { name, p } of groups.values()) add(name, p);
    for (const e of imprestRows) {
      const eng = engineers.find((x) => String(x._id) === String(e.holderId));
      add(eng?.name ?? 'Engineer', { at: e.occurredAt, amount: e.amount, mode: 'IMPREST', what: 'Site cash' });
    }

    const when$ = PERIOD_LABEL[period];
    if (!buckets.size) {
      await turn.reply(`🔎 ${when$} koi payment record nahi hua${scope}.`);
      return;
    }

    const sum = (rows: Payment[]) => rows.reduce((a, b) => a + b.amount, 0);
    // Named payees by amount, "Bina naam" last.
    const list = [...buckets.values()].sort((a, b) => (a.name === 'Bina naam' ? 1 : b.name === 'Bina naam' ? -1 : sum(b.rows) - sum(a.rows)));
    const total = list.reduce((a, b) => a + sum(b.rows), 0);
    const count = list.reduce((a, b) => a + b.rows.length, 0);
    const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

    const MAX_PAYEES = 12;
    const MAX_ROWS = 3;
    const blocks = list.slice(0, MAX_PAYEES).map((b, i) => {
      const rows = b.rows.sort((x, y) => y.at.getTime() - x.at.getTime());
      const head = `${i + 1}. *${b.name}* — ${inr(sum(rows))}${rows.length > 1 ? ` (${rows.length})` : ''}`;
      const lines = rows.slice(0, MAX_ROWS).map((r) => `   ${day(r.at)} · ${inr(r.amount)} · ${MODE_LABEL[r.mode]}${r.what ? ` · ${r.what}` : ''}`);
      if (rows.length > MAX_ROWS) lines.push(`   …aur ${rows.length - MAX_ROWS}`);
      return [head, ...lines].join('\n');
    });
    const more = list.length > MAX_PAYEES ? `\n\n…aur ${list.length - MAX_PAYEES} log. Kisi ek ka poora hisaab: "Ramu ko kitna diya?"` : '';

    await turn.reply(`💸 *Kisko kitna diya* — ${when$}${scope}\nTotal: *${inr(total)}* (${count} entries)\n\n${blocks.join('\n\n')}${more}`);
  }

  /**
   * "is mahine kitna kharcha hua", "iss month kitna expense on labour chai": spend in a period,
   * narrowed to one head (category) and, if asked, one thing ("cement"). Totals per head when
   * no head is asked.
   */
  async expenseTotal(turn: Turn, interp: Interpretation) {
    const period = interp.query?.period ?? 'ALL';
    const { from, to } = periodRange(period);
    const companyId = turn.company._id;
    const { scopeSites, scope } = this.scopeOf(turn, interp);
    if (!scopeSites.length) return turn.reply('Aapki koi site nahi hai, isliye hisaab nahi dikha sakte.');
    const cat = interp.query?.category && interp.query.category !== 'PERSONAL' ? interp.query.category : null;
    const item = interp.query?.item?.trim() || null;
    const base = {
      companyId,
      kind: 'EXPENSE' as const,
      status: 'ACTIVE' as const,
      siteId: { $in: scopeSites.map((s) => s._id) },
      ...(from || to ? { occurredAt: { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } } : {}),
      category: cat ?? { $ne: 'PERSONAL' },
    };
    let rows = await this.entries.find(base).sort({ occurredAt: -1 }).lean();
    let itemUsed = false;
    if (item) {
      const re = new RegExp(`(^|[^a-z])${escapeRe(item.toLowerCase())}`, 'i');
      const narrowed = rows.filter((e) => re.test(e.item ?? '') || re.test(e.paidTo ?? ''));
      // "chai" inside the Food/Chai head says nothing more: keep the head's total.
      if (narrowed.length || !cat) {
        rows = narrowed;
        itemUsed = true;
      }
    }
    const label = [cat ? CATEGORY_LABEL[cat] : null, itemUsed ? titleCase(item!) : null].filter(Boolean).join(' · ');
    const when$ = PERIOD_LABEL[period];
    if (!rows.length) return turn.reply(`🔎 ${when$}${label ? ` ${label} par` : ''} koi kharcha record nahi hua${scope}.`);

    const total = rows.reduce((a, b) => a + b.amount, 0);
    const cash = rows.filter((e) => e.mode === 'CASH').reduce((a, b) => a + b.amount, 0);
    const lines = [`• Cash ${inr(cash)} · UPI ${inr(total - cash)}`];
    if (!cat) {
      const byCat = new Map<string, number>();
      rows.forEach((e) => byCat.set(e.category ?? 'OTHER', (byCat.get(e.category ?? 'OTHER') ?? 0) + e.amount));
      lines.push(...[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => `• ${CATEGORY_LABEL[c as ExpenseCategory] ?? c}: ${inr(v)}`));
    }
    const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
    const site = (id: any) => (scopeSites.length > 1 ? ` · ${scopeSites.find((s) => String(s._id) === String(id))?.name ?? ''}` : '');
    const recent = rows
      .slice(0, 5)
      .map(
        (e) =>
          `${day(e.occurredAt)} · ${inr(e.amount)} · ${e.item || CATEGORY_LABEL[e.category as ExpenseCategory] || ''}${e.paidTo ? ` → ${e.paidTo}` : ''}${site(e.siteId)}`,
      );
    await turn.reply(
      `💸 *Kharcha* — ${when$}${label ? ` · ${label}` : ''}${scope}\nTotal: *${inr(total)}* (${rows.length} ${rows.length === 1 ? 'entry' : 'entries'})\n${lines.join('\n')}\n\n_Recent:_\n${recent.join('\n')}${rows.length > 5 ? `\n…aur ${rows.length - 5}` : ''}`,
    );
  }

  private async materialSpend(companyId: Types.ObjectId, siteIds: Types.ObjectId[], re: RegExp, from: Date | null, to: Date | null) {
    const rows = await this.entries
      .find({
        companyId,
        kind: 'EXPENSE',
        status: 'ACTIVE',
        siteId: { $in: siteIds },
        item: re,
        ...(from || to ? { occurredAt: { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } } : {}),
      })
      .lean();
    return { sum: rows.reduce((a, b) => a + b.amount, 0), n: new Set(rows.map((r) => r.groupId)).size };
  }

  /**
   * Which sites a question covers: the group's site in a site group, else the site named in
   * the question ("Jhatikara mein…"), else every site the asker can see.
   */
  scopeOf(turn: Turn, interp?: Interpretation | null) {
    const groupSite = turn.group?.siteId ? turn.sites.find((s) => String(s._id) === String(turn.group!.siteId)) : null;
    const named = !groupSite && interp?.siteName ? this.dir.matchSite(interp.siteName, turn.sites) : undefined;
    const pinned = groupSite ?? named ?? null;
    const scopeSites = pinned ? [pinned] : turn.sites;
    const scope = pinned ? ` · ${pinned.name}` : scopeSites.length === 1 ? ` · ${scopeSites[0].name}` : '';
    return { groupSite: pinned, scopeSites, scope };
  }

  /**
   * Owner: "Raju ke paas kitna cash bacha hai aur aaj total kharcha?" — each engineer's cash
   * in hand (optionally one engineer / one site) plus what was spent today.
   */
  async cashPosition(turn: Turn, interp: Interpretation) {
    const { scopeSites, scope } = this.scopeOf(turn, interp);
    const siteIds = scopeSites.map((s) => String(s._id));
    const asked = interp.query?.name ?? interp.person?.name ?? interp.imprest?.personName ?? null;
    const engineers = await this.dir.companySupervisors(turn.company._id);
    const one = asked ? fuzzyPick(asked, engineers, (e) => [e.name]) : null;
    const wallets = await this.entries.aggregate([
      { $match: { companyId: turn.company._id, status: 'ACTIVE', mode: 'CASH', holderId: one ? one._id : { $ne: null } } },
      {
        $group: {
          _id: { holderId: '$holderId', siteId: '$siteId' },
          given: { $sum: { $cond: [{ $eq: ['$kind', 'IMPREST'] }, '$amount', 0] } },
          spent: { $sum: { $cond: [{ $eq: ['$kind', 'EXPENSE'] }, '$amount', 0] } },
        },
      },
    ]);
    const nameOf = (id: any) => engineers.find((u) => String(u._id) === String(id))?.name ?? '—';
    const siteOf = (id: any) => turn.sites.find((s) => String(s._id) === String(id))?.name ?? '—';
    const rows = wallets.filter((w: any) => siteIds.includes(String(w._id.siteId)));
    const lines = rows.map(
      (w: any) => `• ${nameOf(w._id.holderId)} @ ${siteOf(w._id.siteId)}: *${inr(w.given - w.spent)}* (diya ${inr(w.given)}, kharcha ${inr(w.spent)})`,
    );
    const { from, to } = periodRange('TODAY');
    const today = await this.entries
      .find({
        companyId: turn.company._id,
        kind: 'EXPENSE',
        status: 'ACTIVE',
        category: { $ne: 'PERSONAL' },
        siteId: { $in: scopeSites.map((s) => s._id) },
        occurredAt: { $gte: from!, $lt: to! },
      })
      .lean();
    const todaySum = today.reduce((a, b) => a + b.amount, 0);
    const cashToday = today.filter((e) => e.mode === 'CASH').reduce((a, b) => a + b.amount, 0);
    const head = one ? `💼 *${one.name}* ke paas site cash${scope}` : `💼 Engineers ke paas site cash${scope}`;
    const total = rows.reduce((a: number, w: any) => a + w.given - w.spent, 0);
    await turn.reply(
      `${head}:\n${lines.join('\n') || (one ? 'Abhi koi imprest nahi diya.' : 'Abhi koi imprest nahi diya.')}${rows.length > 1 ? `\nKul: *${inr(total)}*` : ''}\n\n📅 Aaj total kharcha${scope}: *${inr(todaySum)}*${todaySum ? ` (Cash ${inr(cashToday)}, UPI ${inr(todaySum - cashToday)}, ${today.length} entries)` : ''}`,
    );
  }
}
