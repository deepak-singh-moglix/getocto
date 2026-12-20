import { Injectable } from '@nestjs/common';
import { CATEGORY_LABEL, ExpenseCategory, Interpretation, ExpenseItem } from '../common/types';
import { fuzzyPick, inr } from '../common/util';
import { AiService } from '../ai/ai.service';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { GuardService } from './guard.service';
import { SiteResolver } from './site.resolver';
import { choose, oid, siteList, Turn } from './turn';
import { parseAmount } from './tap';
import { LedgerEntry } from '../schemas';
import { FlowHandler, FlowRoutes } from './flow-registry';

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
        switch_site: (t, [entry]) => this.askSwitch(t, entry),
        move: (t, [entry, site]) => this.moveGroup(t, entry, site),
        set_site: (t, [site]) => this.setActive(t, site),
      },
      replies: {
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
          // The model may read "450 ka cement bori 1" as a delivery; with an amount it is the bill's total.
          const mat = interp.material;
          const items: ExpenseItem[] =
            interp.expense?.items ??
            (interp.upi
              ? [{ category: 'OTHER' as const, item: interp.upi.payeeName ?? 'Parchi', amount: interp.upi.amount }]
              : mat?.amount
                ? [
                    {
                      category: 'MATERIAL' as const,
                      item: mat.items?.map((i) => i.material).join(', ') || 'Material',
                      qty: mat.items?.length === 1 ? mat.items[0].qty : null,
                      unit: mat.items?.length === 1 ? mat.items[0].unit : null,
                      amount: mat.amount,
                    },
                  ]
                : []);
          // No amount: "skip" drops the photo; anything else ("Hi", a question) is a new message.
          // Asking again here kept people stuck for the question's two hours.
          if (!items.length) {
            await this.dir.setAwaiting(turn.user.phone, null);
            if (!ctx.isSkip) return false;
            await turn.reply('Theek hai, ye parchi chhod di.');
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
    const engineers = await this.dir.companySupervisors(turn.company._id);
    const engineer = fuzzyPick(person, engineers, (e) => [e.name]);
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
      await turn.reply('Imprest (site cash) sirf Malik credit kar sakte hain.');
      return;
    }
    if (!amount) {
      await turn.reply('Kitne rupaye diye? Jaise: "Sunil ko 20000 diye Jhatikara ke liye"');
      return;
    }
    if (!engineer) {
      const site = turn.sites[0]?.name ?? 'Site';
      await turn.reply(
        engineers.length
          ? `Kis engineer ko diye? Engineers: ${engineers.map((e) => e.name).join(', ')}`
          : `Pehle engineer add karein: "add supervisor Sunil 9876543210 ${site}"`,
      );
      return;
    }
    // Site must be one the engineer is mapped to.
    const engSites = turn.sites.filter((s) => engineer.siteIds.some((id) => String(id) === String(s._id)));
    const scoped: Turn = { ...turn, sites: engSites.length ? engSites : turn.sites };
    const res = await this.sites.resolve(scoped, interp, forcedSiteId);
    if (!res) return;
    const groupId = await this.ledger.creditImprest({
      companyId: turn.company._id,
      siteId: res.site._id,
      holderId: engineer._id,
      amount,
      createdBy: turn.user._id,
      sourceMessageId: turn.logId,
    });
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);
    const bal = await this.ledger.walletBalance(turn.company._id, engineer._id, res.site._id);
    await turn.reply({
      kind: 'buttons',
      text: `✅ *Imprest credited*\n${inr(amount)} → ${engineer.name} (${res.site.name})` + (turn.group ? '' : `\nSite cash balance: *${inr(bal.balance)}*`),
      buttons: [{ id: `undo:${groupId}`, title: 'Undo' }],
    });
    await this.messaging.sendProactive(
      engineer.phone,
      { kind: 'text', text: `💰 ${turn.user.name} ne ${res.site.name} site ke liye ${inr(amount)} cash diya.\nAapka site cash balance: *${inr(bal.balance)}*` },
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
    if (isImage && ((interp.ocrConfidence ?? 1) < OCR_MIN || !items.length)) {
      await this.media.setMeta(turn.media!._id, { kind: 'PARCHI' });
      await this.dir.setAwaiting(turn.user.phone, 'EXPENSE_CLARIFY', { mediaId: String(turn.media!._id) }, 120);
      await turn.reply(
        this.ai.readsImages
          ? '📄 Parchi blur hai / saaf nahi padh paaye. Sirf total amount aur item bol ya likh ke bhej dein.\nJaise: "3800 - 5 beldar 3000, diesel 800"'
          : '📄 Photo se amount abhi khud padh nahi sakte. Total amount aur item bol ya likh ke bhej dein, photo isi entry ke saath save ho jayegi.\nJaise: "3800 - 5 beldar 3000, diesel 800"',
      );
      return;
    }
    if (!items.length) {
      await turn.reply('Amount samajh nahi aaya. Jaise bhejein: "5 beldar 3000, 800 ka diesel"');
      return;
    }
    const res = await this.sites.resolve(turn, interp, forcedSiteId);
    if (!res) return;
    const site = res.site;
    const mediaIds = turn.media ? [turn.media._id] : [];
    const extraMedia = turn.state.awaiting?.type === 'EXPENSE_CLARIFY' ? [oid(turn.state.awaiting.data.mediaId)] : [];

    const isSupervisor = turn.user.role === 'SUPERVISOR';
    const groupId = await this.ledger.recordExpenses({
      companyId: turn.company._id,
      siteId: site._id,
      items,
      mode: 'CASH',
      holderId: isSupervisor ? turn.user._id : null,
      createdBy: turn.user._id,
      paidTo: interp.expense?.paidTo ?? null,
      sourceMessageId: turn.logId,
      mediaIds: [...mediaIds, ...extraMedia],
    });
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', groupId);
    if (extraMedia.length) await this.dir.setAwaiting(turn.user.phone, null);

    const total = items.reduce((a, b) => a + b.amount, 0);
    const breakdown = items.map((i) => `${CATEGORY_LABEL[i.category as ExpenseCategory] ?? i.category}: ${inr(i.amount)}`).join(', ');
    let text = `✅ Saved ${inr(total)} (${breakdown}) · ${site.name}`;
    if (isSupervisor && !turn.group) {
      const bal = await this.ledger.walletBalance(turn.company._id, turn.user._id, site._id);
      text += `\nRemaining Site Cash: *${inr(bal.balance)}*`;
      if (bal.balance < 0) text += ' ⚠️ (imprest se zyada kharcha)';
    }
    const buttons = [
      { id: `fix_amt:${groupId}`, title: '✏️ Amount badlo' },
      { id: `undo:${groupId}`, title: 'Undo' },
    ];
    if (res.how === 'active' && turn.sites.length > 1) buttons.unshift({ id: `switch_site:${groupId}`, title: 'Switch Site' });
    await turn.reply({ kind: 'buttons', text, buttons });

    // Silent owner-only checks.
    if (turn.media && isImage) {
      await this.media.setMeta(turn.media._id, { kind: 'PARCHI' });
      await this.guard.checkDuplicateImage({ ...turn.media, kind: 'PARCHI' }, turn.user, total, { groupId });
    }
    await this.guard.checkRateSpike(turn.company._id, groupId, items, site.name);
  }

  /* ───────── Balance ───────── */
  async balance(turn: Turn) {
    if (turn.user.role === 'SUPERVISOR') {
      const lines = await Promise.all(
        turn.sites.map(async (s) => {
          const b = await this.ledger.walletBalance(turn.company._id, turn.user._id, s._id);
          return `• ${s.name}: *${inr(b.balance)}* (mila ${inr(b.given)}, kharcha ${inr(b.spent)})`;
        }),
      );
      await turn.reply(`💼 Aapka site cash:\n${lines.join('\n') || 'Koi site nahi'}`);
      return;
    }
    const wallets = await this.ledger.wallets(turn.company._id);
    const users = await this.dir.companySupervisors(turn.company._id);
    const name = (id: any) => users.find((u) => String(u._id) === String(id))?.name ?? '—';
    const site = (id: any) => turn.sites.find((s) => String(s._id) === String(id))?.name ?? '—';
    const lines = wallets.map((w: any) => `• ${name(w.holderId)} @ ${site(w.siteId)}: *${inr(w.balance)}* (diya ${inr(w.given)}, kharcha ${inr(w.spent)})`);
    await turn.reply(`💼 Engineers ke paas site cash:\n${lines.join('\n') || 'Abhi koi imprest nahi diya.'}`);
  }

  /* ───────── Undo ───────── */
  async undo(turn: Turn, groupId?: string) {
    const target = groupId ?? (turn.state.lastAction?.kind === 'LEDGER' ? turn.state.lastAction.id : null);
    if (!target) {
      await turn.reply('Undo karne ke liye koi recent entry nahi mili.');
      return;
    }
    const entries = await this.ledger.group(turn.company._id, target);
    if (!entries.length || String(entries[0].createdBy) !== String(turn.user._id)) {
      await turn.reply('Ye entry aapki nahi hai, undo nahi ho sakta.');
      return;
    }
    const n = await this.ledger.reverseGroup(turn.company._id, target, 'UNDO');
    if (!n) {
      await turn.reply('Ye entry pehle hi hata di gayi hai.');
      return;
    }
    const total = entries.reduce((a, b) => a + b.amount, 0);
    let text = `↩️ Entry hata di: ${inr(total)} (${entries.map((e) => e.item ?? e.kind).join(', ')})`;
    if (turn.user.role === 'SUPERVISOR' && !turn.group) {
      const bal = await this.ledger.walletBalance(turn.company._id, turn.user._id, entries[0].siteId);
      text += `\nRemaining Site Cash: *${inr(bal.balance)}*`;
    }
    await turn.reply(text);
  }

  /* ───────── Correction: "3000 nahi 3500 tha" ───────── */
  async correct(turn: Turn, interp: Interpretation) {
    const last = turn.state.lastAction?.kind === 'LEDGER' ? turn.state.lastAction.id : null;
    const newAmount = interp.correction?.newAmount;
    if (!last || !newAmount) {
      await turn.reply('Kaunsi entry theek karni hai samajh nahi aaya. Jaise: "3000 nahi 3500 tha"');
      return;
    }
    const entries = await this.ledger.group(turn.company._id, last);
    const active = entries.filter((e) => e.status === 'ACTIVE');
    if (!active.length) {
      await turn.reply('Last entry already hata di gayi hai.');
      return;
    }
    const old = interp.correction?.oldAmount;
    const target = (old != null ? active.find((e) => e.amount === old) : undefined) ?? (active.length === 1 ? active[0] : undefined);
    if (!target) {
      await turn.reply(
        `Last entry mein ${active.map((e) => `${e.item} ${inr(e.amount)}`).join(', ')} hai. Bataiye kaunsa amount badalna hai: "<purana> nahi <naya> tha"`,
      );
      return;
    }
    return this.reissue(turn, last, target, newAmount);
  }

  /** [Amount badlo]: which line (if the entry has several), then the new amount. */
  async askFix(turn: Turn, groupId: string, entryId?: string) {
    const active = await this.ownActive(turn, groupId);
    if (!active.length) return turn.reply('Entry nahi mili ya pehle hi hata di gayi.');
    const target = entryId ? active.find((e) => String(e._id) === entryId) : active.length === 1 ? active[0] : undefined;
    if (!target) {
      const rows = active.map((e) => ({ id: `fix_amt:${groupId}:${e._id}`, title: `${e.item ?? 'Entry'} ${inr(e.amount)}` }));
      return turn.reply(choose('✏️ Kaunsa amount badalna hai?', rows, 'Line chunein', 'Entry'));
    }
    await this.dir.setAwaiting(turn.user.phone, 'FIX_AMOUNT', { groupId, entryId: String(target._id) }, 30);
    return turn.reply(`✏️ ${target.item ?? 'Entry'} abhi ${inr(target.amount)} hai. Sahi amount bolein ya likhein (jaise "3500").`);
  }

  async applyFix(turn: Turn, groupId: string, entryId: string, newAmount: number) {
    const target = (await this.ownActive(turn, groupId)).find((e) => String(e._id) === entryId);
    if (!target) return turn.reply('Entry nahi mili ya pehle hi hata di gayi.');
    return this.reissue(turn, groupId, target, newAmount);
  }

  /** The entry's live lines, only for the person who made it. */
  private async ownActive(turn: Turn, groupId: string) {
    const entries = await this.ledger.group(turn.company._id, groupId);
    if (!entries.length || String(entries[0].createdBy) !== String(turn.user._id)) return [];
    return entries.filter((e) => e.status === 'ACTIVE');
  }

  /** Re-books the entry with one line's amount changed, and says so with [Undo]. */
  private async reissue(turn: Turn, groupId: string, target: LedgerEntry, newAmount: number) {
    const newGroup = await this.ledger.reissue(turn.company._id, groupId, 'CORRECTION', (e) =>
      String(e._id) === String(target._id) ? { amount: newAmount } : {},
    );
    if (!newGroup) return;
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', newGroup);
    let text = `✏️ Theek kar diya: ${target.item ?? 'Entry'} ${inr(target.amount)} → *${inr(newAmount)}*`;
    if (turn.user.role === 'SUPERVISOR' && target.kind === 'EXPENSE' && !turn.group) {
      const bal = await this.ledger.walletBalance(turn.company._id, turn.user._id, target.siteId);
      text += `\nRemaining Site Cash: *${inr(bal.balance)}*`;
    }
    await turn.reply({ kind: 'buttons', text, buttons: [{ id: `undo:${newGroup}`, title: 'Undo' }] });
  }

  /* ───────── Site switching ───────── */
  async askSwitch(turn: Turn, groupId: string) {
    await turn.reply(siteList('Ye entry kis site par daalein?', turn.sites, `move:${groupId}`));
  }

  async moveGroup(turn: Turn, groupId: string, siteId: string) {
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site) return turn.reply('Site nahi mili.');
    const entries = await this.ledger.group(turn.company._id, groupId);
    if (!entries.length || String(entries[0].createdBy) !== String(turn.user._id)) return turn.reply('Entry nahi mili.');
    if (String(entries[0].siteId) === siteId) {
      await this.dir.setActiveSite(turn.user.phone, site._id);
      return turn.reply(`Entry pehle se ${site.name} par hai. Active site: ${site.name}`);
    }
    const newGroup = await this.ledger.reissue(turn.company._id, groupId, 'SITE_MOVE', () => ({ siteId: site._id }));
    if (!newGroup) return turn.reply('Ye entry ab active nahi hai.');
    await this.dir.setActiveSite(turn.user.phone, site._id);
    await this.dir.setLastAction(turn.user.phone, 'LEDGER', newGroup);
    let text = `🔁 Entry ${site.name} par shift kar di. Active site ab *${site.name}* hai.`;
    if (turn.user.role === 'SUPERVISOR' && !turn.group) {
      const bal = await this.ledger.walletBalance(turn.company._id, turn.user._id, site._id);
      text += `\n${site.name} Site Cash: *${inr(bal.balance)}*`;
    }
    await turn.reply(text);
  }

  async switchActive(turn: Turn, interp: Interpretation) {
    const site = this.dir.matchSite(interp.siteName, turn.sites);
    if (!site) return turn.reply(siteList('Kaunsi site active karein?', turn.sites, 'set_site'));
    await this.dir.setActiveSite(turn.user.phone, site._id);
    await turn.reply(`📍 Active site: *${site.name}*`);
  }

  async setActive(turn: Turn, siteId: string) {
    const site = turn.sites.find((s) => String(s._id) === siteId);
    if (!site) return turn.reply('Site nahi mili.');
    await this.dir.setActiveSite(turn.user.phone, site._id);
    await turn.reply(`📍 Active site: *${site.name}*`);
  }
}
