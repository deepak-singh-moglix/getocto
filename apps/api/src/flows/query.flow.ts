import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { Lang } from '../common/i18n';
import { CATEGORY_LABEL, ExpenseCategory, Interpretation, QueryPeriod } from '../common/types';
import { fuzzyPick, inr, istDateKey, istDayRange, normName, titleCase } from '../common/util';
import { DirectoryService, escapeRe } from '../core/directory.service';
import { Site } from '../schemas';
import { itemsText } from '../common/util';
import { Turn } from './turn';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { LedgerEntryRepository, MaterialReceiptRepository, PayeeRepository, UpiPaymentRepository, UserRepository, TransferRepository } from '../repositories';
import { MODE_LABEL, Line, nameStartRe, tallyMaterials, materialSummary, paymentSummary, shortDay } from './query.text';
import { QUERY } from './text/query.text';

/** "ab tak", "is mahine": the Hinglish period words. In a reply use `QUERY(turn).period`. */
export const PERIOD_LABEL: Record<QueryPeriod, string> = QUERY('hinglish').period;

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
    private readonly transferRepo: TransferRepository,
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
    const { scopeSites, scope } = this.scopeOf(turn, interp);
    const t = QUERY(turn);
    if (!scopeSites.length) return turn.reply(t.noSites);
    const siteIds = scopeSites.map((s) => s._id);
    const when$ = t.period[period];

    // Dealer: prefer a known dealer's full name ("rakesh" → "Rakesh Traders").
    const asked = interp.query?.name?.trim() || null;
    const dealer = asked ? fuzzyPick(asked, await this.dir.companyDealers(companyId), (d) => [d.name]) : null;
    const dealerName = dealer?.name ?? asked;
    const dealerRe = nameStartRe(dealerName);
    const matRe = nameStartRe(interp.query?.material);
    const rows = await this.receipts.search(companyId, {
      siteIds,
      from,
      to,
      ...(dealer || dealerRe ? { dealer: { id: dealer?._id, name: dealerRe ?? undefined } } : {}),
    });
    const { tally, used } = tallyMaterials(rows, matRe);

    const what = interp.query?.material ? titleCase(interp.query.material) : t.material;
    if (!used.length) {
      const spent = matRe ? await this.materialSpend(companyId, siteIds, matRe, from, to) : null;
      if (spent?.sum) return turn.reply(t.matNoChallan(when$, what, scope, inr(spent.sum), spent.n));
      return turn.reply(t.matNone(dealerName, when$, what, scope));
    }

    const extra = await this.materialExtras(companyId, scopeSites, { dealerName, dealerRe, matRe, what, from, to }, turn.lang);
    await turn.reply(`${t.matHead(dealerName, when$, what, scope)}\n${materialSummary(tally, used, !!dealerName, turn)}${extra}`);
  }

  /**
   * What goes under a material answer: for a dealer, money paid to them (cash entries naming
   * them + their UPI); for a material, money spent on it (bills); for one site, transfers.
   */
  private async materialExtras(
    companyId: Types.ObjectId,
    scopeSites: Pick<Site, '_id' | 'companyId'>[],
    q: { dealerName: string | null; dealerRe: RegExp | null; matRe: RegExp | null; what: string; from: Date | null; to: Date | null },
    lang: Lang,
  ) {
    const t = QUERY(lang);
    const siteIds = scopeSites.map((s) => s._id);
    let out = '';
    if (q.dealerRe) {
      const upiPaymentIds = await this.payments.idsPaidTo(companyId, { name: q.dealerRe });
      const money = await this.entries.search(companyId, { kind: 'EXPENSE', siteIds, naming: { re: q.dealerRe, upiPaymentIds } });
      const sum = money.reduce((a, b) => a + b.amount, 0);
      out = t.dealerPaid(q.dealerName, sum ? inr(sum) : null);
    }
    // "cement kitna laga": money spent on that material too (parchi/UPI entries naming it).
    if (q.matRe && !q.dealerRe) {
      const spent = await this.materialSpend(companyId, siteIds, q.matRe, q.from, q.to);
      if (spent.sum) out = t.matSpent(q.what, inr(spent.sum), spent.n);
    }
    if (scopeSites.length === 1 && !q.dealerRe) {
      const moved = await this.netFor(scopeSites[0], q.matRe, lang);
      if (moved.length) out += t.transfers(moved.slice(0, 5).join('\n'));
    }
    return out;
  }

  async payeeTotal(turn: Turn, interp: Interpretation) {
    const asked = interp.query?.name?.trim();
    // "iss month kitna expense on labour chai": a spend question, not "who was paid".
    if (!asked && (interp.query?.category || interp.query?.item || SPEND_WORD.test(turn.msg.text ?? ''))) return this.expenseTotal(turn, interp);
    if (!asked) return this.everyone(turn, interp.query?.period ?? 'ALL', interp);
    const period = interp.query?.period ?? 'ALL';
    const { groupSite, scopeSites, scope } = this.scopeOf(turn, interp);
    const t = QUERY(turn);
    if (!scopeSites.length) return turn.reply(t.noSites);
    // Match on any word of the name, at a word start ("Ramu" ↔ "RAMU KUMAR", "Ramu hafta").
    const re = nameStartRe(asked);
    if (!re) return turn.reply(t.nameUnclear);

    const { lines, engineer } = await this.paymentsTo(turn.company._id, asked, re, scopeSites, periodRange(period), !groupSite, turn.lang);
    const who = engineer?.name ?? asked;
    const when$ = t.period[period];
    if (!lines.length) return turn.reply(t.payeeNone(who, when$, scope));
    const total = lines.reduce((a, b) => a + b.amount, 0);
    await turn.reply(`${t.payeeHead(who, when$, inr(total), scope)}\n${paymentSummary(lines, turn)}`);
  }

  /**
   * Every payment to a name: expenses naming them (one line per ledger group), payees the
   * owner labelled with the name, imprest if they are an engineer, and, outside a site group,
   * UPI screenshots not yet tagged to a site.
   */
  private async paymentsTo(
    companyId: Types.ObjectId,
    asked: string,
    re: RegExp,
    scopeSites: Pick<Site, '_id' | 'name'>[],
    { from, to }: { from: Date | null; to: Date | null },
    withUntagged: boolean,
    lang: Lang,
  ) {
    const t = QUERY(lang);
    const siteIds = scopeSites.map((s) => s._id);
    const siteName = (id: unknown) => scopeSites.find((s) => String(s._id) === String(id))?.name;
    const payeeIds = await this.payees.idsNamed(companyId, re);
    const upiIdsForPayees = await this.payments.idsPaidTo(companyId, { payeeIds });
    const expenseRows = await this.entries.search(companyId, {
      kind: 'EXPENSE',
      siteIds,
      excludePersonal: true,
      from,
      to,
      naming: { re, upiPaymentIds: upiIdsForPayees },
    });
    const engineers = await this.dir.companySupervisors(companyId);
    const match = fuzzyPick(asked, engineers, (e) => [e.name]);
    const engineer = match && re.test(match.name) ? match : null;
    const imprestRows = engineer ? await this.entries.search(companyId, { kind: 'IMPREST', holderId: engineer._id, siteIds, from, to }) : [];
    const untagged = withUntagged ? await this.payments.pendingPaidTo(companyId, re, payeeIds, from, to) : [];
    const people = await this.userRepo.ofCompany(companyId);
    const nameOf = (id: unknown) => people.find((u) => String(u._id) === String(id))?.name ?? '—';

    // One line per ledger group (a voice note with two items is one payment).
    const byGroup = new Map<string, Line>();
    for (const e of expenseRows) {
      const g = byGroup.get(e.groupId);
      if (g) g.amount += e.amount;
      else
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
        what: t.siteCash,
        site: siteName(e.siteId),
      })),
      ...untagged.map((p) => ({ at: p.paidAt, amount: p.amount, mode: 'UNTAGGED' as const, by: nameOf(p.submittedBy), what: t.untaggedWhat })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());
    return { lines, engineer };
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
    const t = QUERY(turn);
    if (!scopeSites.length) return void (await turn.reply(t.noSites));
    const siteIds = scopeSites.map((s) => s._id);
    const [expenseRows, imprestRows, engineers] = await Promise.all([
      this.entries.search(companyId, { kind: 'EXPENSE', siteIds, excludePersonal: true, from, to }),
      this.entries.search(companyId, { kind: 'IMPREST', siteIds, from, to }),
      this.dir.companySupervisors(companyId),
    ]);
    const upiIds = expenseRows.map((e) => e.upiPaymentId).filter((x): x is Types.ObjectId => !!x);
    const upis = await this.payments.payeesOf(companyId, upiIds);
    const labelIds = upis.map((u) => u.payeeId).filter((x): x is Types.ObjectId => !!x);
    const labels = await this.payees.labels(companyId, labelIds);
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
      const label = name?.trim() || t.noName;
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
      add(eng?.name ?? 'Engineer', { at: e.occurredAt, amount: e.amount, mode: 'IMPREST', what: t.siteCash });
    }

    const when$ = t.period[period];
    if (!buckets.size) return void (await turn.reply(t.noPayments(when$, scope)));

    const sum = (rows: Payment[]) => rows.reduce((a, b) => a + b.amount, 0);
    // Named payees by amount, "Bina naam" last.
    const list = [...buckets.values()].sort((a, b) => (a.name === t.noName ? 1 : b.name === t.noName ? -1 : sum(b.rows) - sum(a.rows)));
    const total = list.reduce((a, b) => a + sum(b.rows), 0);
    const count = list.reduce((a, b) => a + b.rows.length, 0);

    const MAX_PAYEES = 12;
    const MAX_ROWS = 3;
    const blocks = list.slice(0, MAX_PAYEES).map((b, i) => {
      const rows = b.rows.sort((x, y) => y.at.getTime() - x.at.getTime());
      const head = `${i + 1}. *${b.name}* — ${inr(sum(rows))}${rows.length > 1 ? ` (${rows.length})` : ''}`;
      const lines = rows.slice(0, MAX_ROWS).map((r) => `   ${shortDay(r.at)} · ${inr(r.amount)} · ${MODE_LABEL[r.mode]}${r.what ? ` · ${r.what}` : ''}`);
      if (rows.length > MAX_ROWS) lines.push(t.moreRows(rows.length - MAX_ROWS));
      return [head, ...lines].join('\n');
    });
    const more = list.length > MAX_PAYEES ? t.morePeople(list.length - MAX_PAYEES) : '';

    await turn.reply(`${t.everyoneHead(when$, scope, inr(total), count)}\n\n${blocks.join('\n\n')}${more}`);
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
    const t = QUERY(turn);
    if (!scopeSites.length) return turn.reply(t.noSites);
    const cat = interp.query?.category && interp.query.category !== 'PERSONAL' ? interp.query.category : null;
    const item = interp.query?.item?.trim() || null;
    let rows = await this.entries.search(companyId, { kind: 'EXPENSE', siteIds: scopeSites.map((s) => s._id), from, to, category: cat, excludePersonal: true });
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
    const when$ = t.period[period];
    if (!rows.length) return turn.reply(t.noSpend(when$, label, scope));

    const total = rows.reduce((a, b) => a + b.amount, 0);
    const cash = rows.filter((e) => e.mode === 'CASH').reduce((a, b) => a + b.amount, 0);
    const lines = [`• Cash ${inr(cash)} · UPI ${inr(total - cash)}`];
    if (!cat) {
      const byCat = new Map<string, number>();
      rows.forEach((e) => byCat.set(e.category ?? 'OTHER', (byCat.get(e.category ?? 'OTHER') ?? 0) + e.amount));
      lines.push(...[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => `• ${CATEGORY_LABEL[c as ExpenseCategory] ?? c}: ${inr(v)}`));
    }
    const site = (id: any) => (scopeSites.length > 1 ? ` · ${scopeSites.find((s) => String(s._id) === String(id))?.name ?? ''}` : '');
    const recent = rows
      .slice(0, 5)
      .map(
        (e) =>
          `${shortDay(e.occurredAt)} · ${inr(e.amount)} · ${e.item || CATEGORY_LABEL[e.category as ExpenseCategory] || ''}${e.paidTo ? ` → ${e.paidTo}` : ''}${site(e.siteId)}`,
      );
    await turn.reply(
      `${t.spendHead(when$, label, scope, inr(total), rows.length)}\n${lines.join('\n')}\n\n_Recent:_\n${recent.join('\n')}${rows.length > 5 ? t.more(rows.length - 5) : ''}`,
    );
  }

  private async materialSpend(companyId: Types.ObjectId, siteIds: Types.ObjectId[], re: RegExp, from: Date | null, to: Date | null) {
    const rows = await this.entries.search(companyId, { kind: 'EXPENSE', siteIds, item: re, from, to });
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
    const wallets = await this.entries.wallets(turn.company._id, one?._id);
    const nameOf = (id: any) => engineers.find((u) => String(u._id) === String(id))?.name ?? '—';
    const siteOf = (id: any) => turn.sites.find((s) => String(s._id) === String(id))?.name ?? '—';
    const rows = wallets.filter((w) => siteIds.includes(String(w.siteId)));
    const t = QUERY(turn);
    const lines = rows.map((w) => t.walletLine(nameOf(w.holderId), siteOf(w.siteId), inr(w.given - w.spent), inr(w.given), inr(w.spent)));
    const { from, to } = periodRange('TODAY');
    const today = await this.entries.search(turn.company._id, { kind: 'EXPENSE', excludePersonal: true, siteIds: scopeSites.map((s) => s._id), from, to });
    const todaySum = today.reduce((a, b) => a + b.amount, 0);
    const cashToday = today.filter((e) => e.mode === 'CASH').reduce((a, b) => a + b.amount, 0);
    const head = one ? t.cashHeadOne(one.name, scope) : t.cashHeadAll(scope);
    const total = rows.reduce((a: number, w: any) => a + w.given - w.spent, 0);
    await turn.reply(
      `${head}:\n${lines.join('\n') || t.noImprest}${rows.length > 1 ? t.cashTotal(inr(total)) : ''}\n\n${t.today(scope, inr(todaySum))}${todaySum ? t.todaySplit(inr(cashToday), inr(todaySum - cashToday), today.length) : ''}`,
    );
  }

  /** Net transfers for a site and material (for "Jhatikara mein cement kitna laga"). */
  private async netFor(site: Pick<Site, '_id' | 'companyId'>, matRe: RegExp | null, lang: Lang) {
    const t = QUERY(lang);
    const siteId = site._id;
    const rows = await this.transferRepo.ofSite(site.companyId, siteId);
    const out: string[] = [];
    for (const r of rows) {
      const items = r.items.filter((i) => !matRe || matRe.test(i.material ?? ''));
      if (!items.length) continue;
      const outgoing = String(r.fromSiteId) === String(siteId);
      out.push(`${outgoing ? t.sent : t.received} ${itemsText({ items })}${r.status === 'IN_TRANSIT' ? t.inTransit : ''}`);
    }
    return out;
  }
}
