import { Injectable } from '@nestjs/common';
import { CATEGORY_LABEL, ExpenseCategory, Interpretation } from '../common/types';
import { fuzzyPick, inr, istTime } from '../common/util';
import { AiService } from '../ai/ai.service';
import { DirectoryService } from '../core/directory.service';
import { ExpenseGroup, LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { GuardService } from './guard.service';
import { SiteResolver } from './site.resolver';
import { choose, siteList, Turn } from './turn';
import { parseAmount } from './tap';
import { LedgerEntry } from '../schemas';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { langOf } from '../common/i18n';
import { EXPENSE } from './text/expense.text';
import {
  CashKind,
  PendingExpense,
  PHOTO_REPEAT_MS,
  REPEAT_ADD_RE,
  REPEAT_SKIP_RE,
  REPEAT_WINDOW_MS,
  cashAnswerOf,
  cashKindOf,
  clarifyItems,
  repeatAsked,
  repeatButtons,
  savedButtons,
  sumOf,
} from './expense.helpers';

export { REPEAT_WINDOW_MS } from './expense.helpers';

const OCR_MIN = 0.75;

/** Flow A: imprest credit, cash expenses (voice/text/parchi), balance, undo, correction, site switch. */
@Injectable()
export class ExpenseFlow implements FlowHandler {
  constructor(
    private readonly dir: DirectoryService,
    private readonly ledger: LedgerService,
    private readonly sites: SiteResolver,
    private readonly guard: GuardService,
    private readonly messaging: MessagingService,
    private readonly media: MediaService,
    private readonly ai: AiService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: {
        IMPREST_CREDIT: (t, i, site) => this.imprest(t, i, site),
        UNDO: (t) => this.undo(t),
        CORRECTION: (t, i) => this.correct(t, i),
        SWITCH_SITE: (t, i) => this.switchActive(t, i),
      },
      buttons: {
        undo: (t, [entry]) => this.undo(t, entry),
        fix_amt: (t, [entry, line]) => this.askFix(t, entry, line),
        repeat_exp: (t, [choice, key]) => this.onRepeat(t, choice, key),
        cash_kind: (t, [choice, key]) => this.onCash(t, choice, key),
        switch_site: (t, [entry]) => this.askSwitch(t, entry),
        move: (t, [entry, site]) => this.moveGroup(t, entry, site),
        set_site: (t, [site]) => this.setActive(t, site),
      },
      replies: {
        // "Kharcha tha" / "sirf cash" typed instead of tapping; anything else is a new message.
        CASH_KIND: async (turn, _a, ctx) => {
          const choice = cashAnswerOf(ctx.text);
          if (!choice) return false;
          await this.onCash(turn, choice);
          return true;
        },
        // "Naya hai" / "wahi hai" typed instead of tapping; anything else is a new message.
        EXPENSE_REPEAT: async (turn, _a, ctx) => {
          const choice = REPEAT_ADD_RE.test(ctx.text) ? 'add' : REPEAT_SKIP_RE.test(ctx.text) ? 'skip' : null;
          if (!choice) return false;
          await this.onRepeat(turn, choice);
          return true;
        },
        // After [Amount badlo]: "3500", "3.5k", or a voice note saying it.
        FIX_AMOUNT: async (turn, a, ctx) => {
          let amount = parseAmount(ctx.text);
          if (!amount && turn.media?.mimeType.startsWith('audio/')) {
            const i = await ctx.interpret('one corrected rupee amount for the last entry');
            amount = i.correction?.newAmount ?? i.expense?.total ?? null;
          }
          await this.dir.setAwaiting(turn.user.phone, null);
          if (!amount) return ctx.isSkip;
          await this.applyFix(turn, a.data.groupId, a.data.entryId, amount);
          return true;
        },
        // The total and items of a blurry parchi, typed or spoken after the photo.
        EXPENSE_CLARIFY: async (turn, _a, ctx) => {
          if (turn.media?.mimeType.startsWith('image/')) return false;
          const interp = await ctx.interpret('total amount and items of a blurry bill (parchi)');
          if (interp.intent === 'UNDO' || interp.intent === 'REPORT') return false;
          const items = clarifyItems(interp);
          // No amount: "skip" drops the photo; anything else ("Hi", a question) is a new message.
          // Asking again here kept people stuck for the question's two hours.
          if (!items.length) {
            await this.dir.setAwaiting(turn.user.phone, null);
            if (!ctx.isSkip) return false;
            await turn.reply(EXPENSE(turn).parchiSkipped);
            return true;
          }
          await this.expense(turn, { ...interp, intent: 'EXPENSE', expense: { items, total: items.reduce((x, y) => x + y.amount, 0) } });
          return true;
        },
      },
    };
  }

  /* ───────── Imprest: "Gave Rs 20,000 cash to Sunil for Jhatikara" ───────── */
  async imprest(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const amount = interp.imprest?.amount ?? 0;
    const person = interp.imprest?.personName?.trim() || null;
    const engineers = await this.dir.companySupervisors(turn.company.id);
    const engineer = fuzzyPick(person, engineers, (e) => [e.name]);
    const t = EXPENSE(turn);
    // Cash that may not be spending ("5000 site le ke aaya", an advance to someone not on the team): ask first.
    const kind = amount ? cashKindOf(turn.user.role, !!interp.imprest?.self, person, !!engineer) : null;
    if (kind && !(kind === 'team' && (await this.isKnownPayee(turn, person)))) return this.askCash(turn, kind, interp, amount, person, forcedSiteId);
    // Not one of the engineers ("Shyam ko 1000 bhej diye"): money paid to a worker or shop,
    // so it is an expense paid to them, not site cash.
    if (!engineer && person && amount) {
      return this.expense(
        turn,
        {
          ...interp,
          intent: 'EXPENSE',
          expense: { items: [{ category: 'OTHER', item: person, qty: null, unit: null, amount }], total: amount, paidTo: person },
        },
        forcedSiteId,
      );
    }
    if (turn.user.role !== 'OWNER') {
      await turn.reply(t.imprestOwnerOnly);
      return;
    }
    if (!amount) {
      await turn.reply(t.imprestAmount);
      return;
    }
    if (!engineer) {
      const site = turn.sites[0]?.name ?? 'Site';
      await turn.reply(engineers.length ? t.whichEngineer(engineers.map((e) => e.name).join(', ')) : t.addEngineer(site));
      return;
    }
    // Site must be one the engineer is mapped to.
    const engSites = turn.sites.filter((s) => engineer.siteIds.some((id) => String(id) === String(s.id)));
    const scoped: Turn = { ...turn, sites: engSites.length ? engSites : turn.sites };
    const res = await this.sites.resolve(scoped, interp, forcedSiteId);
    if (!res) return;
    const groupId = await this.ledger.creditImprest({
      companyId: turn.company.id,
      siteId: res.site.id,
      holderId: engineer.id,
      amount,
      createdBy: turn.user.id,
      sourceMessageId: turn.logId,
    });
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);
    const bal = await this.ledger.walletBalance(turn.company.id, engineer.id, res.site.id);
    await turn.reply({
      kind: 'buttons',
      text: t.imprestDone(inr(amount), engineer.name, res.site.name) + (turn.group ? '' : t.siteCashBalance(inr(bal.balance))),
      buttons: [{ id: `undo:${groupId}`, title: t.undo }],
    });
    await this.messaging.sendProactive(
      engineer.phone,
      { kind: 'text', text: EXPENSE(langOf(engineer, turn.company)).imprestToEngineer(turn.user.name, res.site.name, inr(amount), inr(bal.balance)) },
      {
        kind: 'template',
        name: 'octo_imprest_credit',
        language: 'hi',
        params: [turn.user.name, res.site.name, inr(amount), inr(bal.balance)],
        preview: `💰 ${turn.user.name} ne ${res.site.name} site ke liye ${inr(amount)} cash diya. Aapka balance: ${inr(bal.balance)}`,
      },
    );
  }

  /* ───────── Expense from voice / text / parchi ───────── */
  async expense(turn: Turn, interp: Interpretation, forcedSiteId?: string) {
    const isImage = !!turn.media && turn.media.mimeType.startsWith('image/');
    const items = interp.expense?.items?.filter((i) => i.amount > 0) ?? [];
    const t = EXPENSE(turn);
    if (isImage && ((interp.ocrConfidence ?? 1) < OCR_MIN || !items.length)) {
      await this.media.setMeta(turn.media!.id, { kind: 'PARCHI' });
      await this.dir.setAwaiting(turn.user.phone, 'EXPENSE_CLARIFY', { mediaId: String(turn.media!.id) }, 120);
      await turn.reply(this.ai.readsImages ? t.parchiBlurry : t.parchiUnread);
      return;
    }
    if (!items.length) {
      await turn.reply(t.noAmount);
      return;
    }
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const clarify = turn.state.awaiting?.type === 'EXPENSE_CLARIFY' ? [String(turn.state.awaiting.data.mediaId)] : [];
    const p: PendingExpense = {
      siteId: String(res.site.id),
      items,
      paidTo: interp.expense?.paidTo ?? null,
      mediaIds: [...(turn.media ? [String(turn.media.id)] : []), ...clarify],
      how: res.how,
    };
    // "Abhi tak ka total 3100" after logging 3100 is the same money again: ask before counting it twice.
    // A bill photo only within minutes (the same bill sent again); later, the reused-photo check alerts the owner.
    const earlier = interp.engine === 'tap' || clarify.length ? undefined : await this.repeatOf(turn, p, isImage ? PHOTO_REPEAT_MS : REPEAT_WINDOW_MS);
    if (earlier) return this.askRepeat(turn, p, earlier, res.site.name);
    if (clarify.length) await this.dir.setAwaiting(turn.user.phone, null);
    await this.save(turn, p, res.site.name);
  }

  /** Writes the expense and replies with the saved total, the site cash left, and [Amount badlo] [Undo]. */
  private async save(turn: Turn, p: PendingExpense, siteName: string) {
    const t = EXPENSE(turn);
    const isSupervisor = turn.user.role === 'SUPERVISOR';
    const groupId = await this.ledger.recordExpenses({
      companyId: turn.company.id,
      siteId: p.siteId,
      items: p.items,
      mode: 'CASH',
      holderId: isSupervisor ? turn.user.id : null,
      createdBy: turn.user.id,
      paidTo: p.paidTo,
      sourceMessageId: p.sourceId ?? turn.logId,
      mediaIds: p.mediaIds,
    });
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);

    const total = sumOf(p.items);
    const breakdown = p.items.map((i) => `${CATEGORY_LABEL[i.category as ExpenseCategory] ?? i.category}: ${inr(i.amount)}`).join(', ');
    let text = t.saved(inr(total), breakdown, siteName);
    if (isSupervisor && !turn.group) {
      const bal = await this.ledger.walletBalance(turn.company.id, turn.user.id, p.siteId);
      text += t.remaining(inr(bal.balance));
      if (bal.balance < 0) text += t.overspent;
    }
    await turn.reply({ kind: 'buttons', text, buttons: savedButtons(groupId, t, p.how === 'active' && turn.sites.length > 1) });

    // Silent owner-only checks. After [➕ Naya kharcha] the bill photo came with the earlier message.
    const photo = turn.media ?? (p.mediaIds?.[0] ? await this.media.get(p.mediaIds[0]) : null);
    if (photo?.mimeType.startsWith('image/')) {
      await this.media.setMeta(photo.id, { kind: 'PARCHI' });
      await this.guard.checkDuplicateImage({ ...photo, kind: 'PARCHI' }, turn.user, total, { groupId });
    }
    await this.guard.checkRateSpike(turn.company.id, groupId, p.items, siteName);
  }

  /** The same person's entry with the same total on the same site in the last two hours, if any. */
  private async repeatOf(turn: Turn, p: PendingExpense, windowMs: number): Promise<ExpenseGroup | undefined> {
    const since = new Date(Date.now() - windowMs);
    const total = sumOf(p.items);
    return (await this.ledger.recentGroups(turn.company.id, turn.user.id, p.siteId, since)).find((g) => g.total === total);
  }

  /** "Rs. 3,100 was saved at 2:00 PM too: new, or the same one?" The entry waits 30 minutes for the answer. */
  private async askRepeat(turn: Turn, p: PendingExpense, earlier: ExpenseGroup, siteName: string) {
    const t = EXPENSE(turn);
    if (repeatAsked(turn.state.awaiting, p)) return turn.reply(t.repeatAgain(inr(sumOf(p.items))));
    const key = String(turn.logId ?? Date.now());
    await this.dir.setAwaiting(turn.user.phone, 'EXPENSE_REPEAT', { ...p, sourceId: turn.logId ? String(turn.logId) : null, siteName, key }, 30);
    await turn.reply({
      kind: 'buttons',
      text: t.repeatAsk(inr(sumOf(p.items)), istTime(earlier.at), earlier.items.join(', '), siteName),
      buttons: repeatButtons(key, t),
    });
  }

  /** The answer to askRepeat: save the waiting entry, or drop it. A button from an older question does nothing. */
  async onRepeat(turn: Turn, choice: string, key?: string) {
    const a = turn.state.awaiting;
    const t = EXPENSE(turn);
    if (a?.type !== 'EXPENSE_REPEAT' || (key && a.data?.key !== key)) return turn.reply(t.repeatGone);
    await this.dir.setAwaiting(turn.user.phone, null);
    if (choice !== 'add') return turn.reply(t.repeatSkipped);
    const { siteName, key: _key, ...p } = a.data as PendingExpense & { siteName: string; key: string };
    if (!turn.sites.some((s) => String(s.id) === p.siteId)) return turn.reply(t.siteNotFound);
    return this.save(turn, p, siteName);
  }

  /** A subcontractor or dealer already in OCTO ("Raju Plumber ko 5000 advance"): paying them is an expense, no question. */
  private async isKnownPayee(turn: Turn, person: string | null) {
    const known = [...(await this.dir.companyTrades(turn.company.id)), ...(await this.dir.companyDealers(turn.company.id))];
    return !!fuzzyPick(person, known, (k) => [k.name]);
  }

  /** "Was this spent, or only cash?" Nothing is saved until the answer; the question waits 30 minutes. */
  private async askCash(turn: Turn, kind: CashKind, interp: Interpretation, amount: number, person: string | null, forcedSiteId?: string) {
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const t = EXPENSE(turn);
    const key = String(turn.logId ?? Date.now());
    const p: PendingExpense = {
      siteId: String(res.site.id),
      items: [{ category: 'PETTY', item: person ?? t.cashItem, qty: null, unit: null, amount }],
      paidTo: person,
      mediaIds: turn.media ? [String(turn.media.id)] : [],
      how: res.how,
      sourceId: turn.logId ? String(turn.logId) : null,
    };
    await this.dir.setAwaiting(turn.user.phone, 'CASH_KIND', { ...p, kind, person, siteName: res.site.name, key }, 30);
    await turn.reply({
      kind: 'buttons',
      text: t.cashAsk[kind](inr(amount), person ?? '', res.site.name),
      buttons: [
        { id: `cash_kind:exp:${key}`, title: t.cashExpBtn },
        { id: `cash_kind:cash:${key}`, title: t.cashBtn[kind] },
      ],
    });
  }

  /** The answer to askCash: save it as an expense, or as what it really was. A button from an older question does nothing. */
  async onCash(turn: Turn, choice: string, key?: string) {
    const a = turn.state.awaiting;
    const t = EXPENSE(turn);
    if (a?.type !== 'CASH_KIND' || (key && a.data?.key !== key)) return turn.reply(t.repeatGone);
    await this.dir.setAwaiting(turn.user.phone, null);
    const { siteName, kind, person, key: _key, ...p } = a.data as PendingExpense & { siteName: string; kind: CashKind; person: string | null; key: string };
    if (!turn.sites.some((s) => String(s.id) === p.siteId)) return turn.reply(t.siteNotFound);
    if (choice === 'exp') return this.save(turn, p, siteName);
    const amount = inr(sumOf(p.items));
    if (kind === 'team') return turn.reply(t.cashNotTeam(amount, person ?? ''));
    if (kind === 'own') return turn.reply(t.cashOwn(amount));
    // A supervisor's own site cash: it adds to what they hold, like an imprest from the owner.
    const groupId = await this.ledger.creditImprest({
      companyId: turn.company.id,
      siteId: p.siteId,
      holderId: turn.user.id,
      amount: sumOf(p.items),
      createdBy: turn.user.id,
      sourceMessageId: p.sourceId ?? turn.logId,
    });
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);
    const bal = await this.ledger.walletBalance(turn.company.id, turn.user.id, p.siteId);
    return turn.reply({ kind: 'buttons', text: t.cashGot(amount, siteName, inr(bal.balance)), buttons: [{ id: `undo:${groupId}`, title: t.undo }] });
  }

  /* ───────── Balance ───────── */
  async balance(turn: Turn) {
    const t = EXPENSE(turn);
    if (turn.user.role === 'SUPERVISOR') {
      const lines = await Promise.all(
        turn.sites.map(async (s) => {
          const b = await this.ledger.walletBalance(turn.company.id, turn.user.id, s.id);
          return t.supLine(s.name, inr(b.balance), inr(b.given), inr(b.spent));
        }),
      );
      await turn.reply(t.supHead(lines.join('\n') || t.noSite));
      return;
    }
    const wallets = await this.ledger.wallets(turn.company.id);
    const users = await this.dir.companySupervisors(turn.company.id);
    const name = (id: any) => users.find((u) => String(u.id) === String(id))?.name ?? '—';
    const site = (id: any) => turn.sites.find((s) => String(s.id) === String(id))?.name ?? '—';
    const lines = wallets.map((w: any) => t.walletLine(name(w.holderId), site(w.siteId), inr(w.balance), inr(w.given), inr(w.spent)));
    await turn.reply(t.walletHead(lines.join('\n') || t.noImprest));
  }

  /* ───────── Undo ───────── */
  async undo(turn: Turn, groupId?: string) {
    const t = EXPENSE(turn);
    const target = groupId ?? (turn.state.lastAction?.kind === 'LEDGER' ? turn.state.lastAction.id : null);
    if (!target) {
      await turn.reply(t.nothingToUndo);
      return;
    }
    const entries = await this.ledger.group(turn.company.id, target);
    if (!entries.length || String(entries[0].createdBy) !== String(turn.user.id)) {
      await turn.reply(t.notYours);
      return;
    }
    const n = await this.ledger.reverseGroup(turn.company.id, target, 'UNDO');
    if (!n) {
      await turn.reply(t.alreadyRemoved);
      return;
    }
    const total = entries.reduce((a, b) => a + b.amount, 0);
    let text = t.undone(inr(total), entries.map((e) => e.item ?? e.kind).join(', '));
    if (turn.user.role === 'SUPERVISOR' && !turn.group) {
      const bal = await this.ledger.walletBalance(turn.company.id, turn.user.id, entries[0].siteId);
      text += t.remaining(inr(bal.balance));
    }
    await turn.reply(text);
  }

  /* ───────── Correction: "3000 nahi 3500 tha" ───────── */
  async correct(turn: Turn, interp: Interpretation) {
    const last = turn.state.lastAction?.kind === 'LEDGER' ? turn.state.lastAction.id : null;
    const newAmount = interp.correction?.newAmount;
    const t = EXPENSE(turn);
    if (!last) return turn.reply(t.whichFix);
    const entries = await this.ledger.group(turn.company.id, last);
    const active = entries.filter((e) => e.status === 'ACTIVE');
    if (!active.length) {
      await turn.reply(t.lastRemoved);
      return;
    }
    const old = interp.correction?.oldAmount;
    const target = (old != null ? active.find((e) => e.amount === old) : undefined) ?? (active.length === 1 ? active[0] : undefined);
    // "Amount badlo" with no new amount, or the same one again: ask for it.
    if (!newAmount || newAmount === target?.amount) return this.askFix(turn, last, target && String(target.id));
    if (!target) {
      await turn.reply(t.whichLine(active.map((e) => `${e.item} ${inr(e.amount)}`).join(', ')));
      return;
    }
    return this.reissue(turn, last, target, newAmount);
  }

  /** [Amount badlo]: which line (if the entry has several), then the new amount. */
  async askFix(turn: Turn, groupId: string, entryId?: string) {
    const active = await this.ownActive(turn, groupId);
    const t = EXPENSE(turn);
    if (!active.length) return turn.reply(t.entryGone);
    const target = entryId ? active.find((e) => String(e.id) === entryId) : active.length === 1 ? active[0] : undefined;
    if (!target) {
      const rows = active.map((e) => ({ id: `fix_amt:${groupId}:${e.id}`, title: `${e.item ?? t.entry} ${inr(e.amount)}` }));
      return turn.reply(choose(t.whichAmount, rows, t.pickLine, 'Entry'));
    }
    await this.dir.setAwaiting(turn.user.phone, 'FIX_AMOUNT', { groupId, entryId: String(target.id) }, 30);
    return turn.reply(t.askAmount(target.item ?? t.entry, inr(target.amount)));
  }

  async applyFix(turn: Turn, groupId: string, entryId: string, newAmount: number) {
    const target = (await this.ownActive(turn, groupId)).find((e) => String(e.id) === entryId);
    if (!target) return turn.reply(EXPENSE(turn).entryGone);
    if (target.amount === newAmount) {
      await this.dir.setAwaiting(turn.user.phone, 'FIX_AMOUNT', { groupId, entryId }, 30);
      return turn.reply(EXPENSE(turn).sameAmount(inr(newAmount)));
    }
    return this.reissue(turn, groupId, target, newAmount);
  }

  /** The entry's live lines, only for the person who made it. */
  private async ownActive(turn: Turn, groupId: string) {
    const entries = await this.ledger.group(turn.company.id, groupId);
    if (!entries.length || String(entries[0].createdBy) !== String(turn.user.id)) return [];
    return entries.filter((e) => e.status === 'ACTIVE');
  }

  /** Re-books the entry with one line's amount changed, and says so with [Undo]. */
  private async reissue(turn: Turn, groupId: string, target: LedgerEntry, newAmount: number) {
    const newGroup = await this.ledger.reissue(turn.company.id, groupId, 'CORRECTION', (e) =>
      String(e.id) === String(target.id) ? { amount: newAmount } : {},
    );
    if (!newGroup) return;
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', newGroup);
    const t = EXPENSE(turn);
    let text = t.fixed(target.item ?? t.entry, inr(target.amount), inr(newAmount));
    if (turn.user.role === 'SUPERVISOR' && target.kind === 'EXPENSE' && !turn.group) {
      const bal = await this.ledger.walletBalance(turn.company.id, turn.user.id, target.siteId);
      text += t.remaining(inr(bal.balance));
    }
    await turn.reply({ kind: 'buttons', text, buttons: [{ id: `undo:${newGroup}`, title: t.undo }] });
  }

  /* ───────── Site switching ───────── */
  async askSwitch(turn: Turn, groupId: string) {
    await turn.reply(siteList(EXPENSE(turn).whichSiteForEntry, turn.sites, `move:${groupId}`, turn.lang));
  }

  async moveGroup(turn: Turn, groupId: string, siteId: string) {
    const site = turn.sites.find((s) => String(s.id) === siteId);
    const t = EXPENSE(turn);
    if (!site) return turn.reply(t.siteNotFound);
    const entries = await this.ledger.group(turn.company.id, groupId);
    if (!entries.length || String(entries[0].createdBy) !== String(turn.user.id)) return turn.reply(t.entryNotFound);
    if (String(entries[0].siteId) === siteId) {
      await this.dir.setActiveSite(turn.user.phone, site.id);
      return turn.reply(t.alreadyOnSite(site.name));
    }
    const newGroup = await this.ledger.reissue(turn.company.id, groupId, 'SITE_MOVE', () => ({ siteId: site.id }));
    if (!newGroup) return turn.reply(t.notActive);
    await this.dir.setActiveSite(turn.user.phone, site.id);
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', newGroup);
    let text = t.moved(site.name);
    if (turn.user.role === 'SUPERVISOR' && !turn.group) {
      const bal = await this.ledger.walletBalance(turn.company.id, turn.user.id, site.id);
      text += t.siteCash(site.name, inr(bal.balance));
    }
    await turn.reply(text);
  }

  async switchActive(turn: Turn, interp: Interpretation) {
    const site = this.dir.matchSite(interp.siteName, turn.sites);
    if (!site) return turn.reply(siteList(EXPENSE(turn).whichActive, turn.sites, 'set_site', turn.lang));
    await this.dir.setActiveSite(turn.user.phone, site.id);
    await turn.reply(EXPENSE(turn).activeSite(site.name));
  }

  async setActive(turn: Turn, siteId: string) {
    const site = turn.sites.find((s) => String(s.id) === siteId);
    if (!site) return turn.reply(EXPENSE(turn).siteNotFound);
    await this.dir.setActiveSite(turn.user.phone, site.id);
    await turn.reply(EXPENSE(turn).activeSite(site.name));
  }
}
