import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { DEFAULT_LANG, Lang, langOf } from '../common/i18n';
import { inr, istDateKey, istDayRange } from '../common/util';
import type { Wire } from '../common/wire';
import { DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MessagingService } from '../core/messaging.service';
import { Company, Site, User, WageLine } from '../schemas';
import type { WageSheetView } from '@octo/shared';
import { HAFTA_ITEM, LabourService } from './labour.service';
import { active, addDays, payable, previousWeek, sheetText, total, wageLine, wageWeek, weekdayOf, weekLabel, WEEKDAYS } from './wages';
import { LedgerEntryRepository, WageSheetRepository, CompanyRepository, SiteRepository } from '../repositories';
import { WagesService, Sheet, SheetNote } from './wages.service';
import { WAGES } from './text/wages.text';

type Week = { from: string; to: string };

type SiteRef = Pick<Site, '_id' | 'companyId' | 'name'>;

/**
 * Weekly hafta sheets: every worker on a site, days × rate − advances, approved by the owner and
 * paid in one go. Sheets are worked out live from haazri until approved; then the approved
 * figures are what gets paid.
 */
@Injectable()
export class WagesServiceImpl implements WagesService {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly companyRepo: CompanyRepository,
    private readonly sheets: WageSheetRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly labour: LabourService,
    private readonly dir: DirectoryService,
    private readonly ledger: LedgerService,
    private readonly messaging: MessagingService,
  ) {}

  wageDay(company: Pick<Company, 'settings'>) {
    const d = company.settings?.wageDay;
    return Number.isInteger(d) && d >= 0 && d <= 6 ? d : 6;
  }

  /** The week a date key falls in, for this company. */
  week(company: Pick<Company, 'settings'>, dateKey = istDateKey()) {
    return wageWeek(this.wageDay(company), dateKey);
  }

  /** The sheet for one site and week: the saved one if approved/paid, else worked out now. */
  async load(site: SiteRef, week: Week): Promise<Sheet> {
    let saved = await this.sheets.forWeek(site.companyId, site._id, week.to);
    // A paid sheet whose payment was undone goes back to approved.
    if (saved?.status === 'PAID' && saved.groupId && !(await this.entries.isGroupActive(site.companyId, saved.groupId))) {
      saved = await this.sheets.reopen(site.companyId, saved._id);
    }
    const running = istDateKey() < week.to;
    if (saved) return { site, week, lines: saved.lines, status: saved.status, running, saved };
    return { site, week, lines: await this.compute(site, week), status: 'OPEN', running, saved: null };
  }

  /** Live figures from haazri and the ledger. */
  private async compute(site: SiteRef, week: Week): Promise<WageLine[]> {
    const workers = await this.labour.siteWorkers(site);
    // An advance bigger than last paid week's wages is taken off this week.
    const last = await this.sheets.lastPaidBefore(site.companyId, site._id, week.from);
    const carry = (id: Types.ObjectId) => Math.min(0, last?.lines.find((l) => String(l.workerId) === String(id))?.net ?? 0);
    const from = istDayRange(week.from).start;
    const to = istDayRange(week.to).end;
    const lines = await Promise.all(
      workers.map(async (w) => {
        const t = await this.labour.tally(site.companyId, w, from, to);
        return wageLine(
          { workerId: w._id, name: w.name, kind: w.kind, rate: w.dailyRate },
          { days: t.days, advance: t.kharchi, paid: t.settled, carry: carry(w._id) },
        );
      }),
    );
    return lines.filter(active);
  }

  /** Owner approves: the figures are saved and the site's supervisors are told to pay. */
  async approve(user: User, site: SiteRef, week: Week) {
    if (user.role !== 'OWNER') throw new ForbiddenException('Only the owner can approve the hafta');
    const cur = await this.load(site, week);
    if (cur.status === 'PAID') return cur;
    const lines = cur.saved ? await this.compute(site, week) : cur.lines;
    await this.sheets.approve(site.companyId, site._id, week.to, { weekFrom: week.from, lines, total: total(lines), approvedBy: user._id });
    const sheet = await this.load(site, week);
    const sups = (await this.dir.companySupervisors(site.companyId)).filter((u) => u.siteIds.some((id) => String(id) === String(site._id)));
    if (total(sheet.lines) > 0) for (const s of sups) await this.send(s, sheet, (lang) => WAGES(lang).ownerApproved(inr(total(sheet.lines))));
    return { ...sheet, told: sups.map((s) => s.name) };
  }

  /**
   * Pays every worker with something owed, in one ledger group (one Undo). A supervisor pays from
   * their site cash and only an approved sheet; the owner pays from their own pocket.
   */
  async pay(user: User, site: SiteRef, week: Week, lang: Lang = DEFAULT_LANG) {
    let cur = await this.load(site, week);
    if (cur.status === 'PAID') return { sheet: cur, groupId: null, amount: 0 };
    if (user.role !== 'OWNER' && cur.status !== 'APPROVED') throw new ForbiddenException(WAGES(lang).approveFirst);
    if (!cur.saved) {
      await this.sheets.approveIfUnsaved(site.companyId, site._id, week.to, {
        weekFrom: week.from,
        lines: cur.lines,
        total: total(cur.lines),
        approvedBy: user._id,
      });
      cur = await this.load(site, week);
    }
    const lines = payable(cur.lines);
    if (!lines.length) throw new BadRequestException(WAGES(lang).nobodyDue);
    // Claim it, so two taps (or owner and supervisor together) pay once.
    const claimed = await this.sheets.claimForPayment(site.companyId, cur.saved!._id, user._id);
    if (!claimed) return { sheet: await this.load(site, week), groupId: null, amount: 0 };
    // Booked inside its own week, so next week's sheet does not count it as paid again.
    const weekEnd = istDayRange(week.to).end.getTime() - 1;
    let groupId: string;
    try {
      groupId = await this.ledger.recordExpenses({
        companyId: site.companyId,
        siteId: site._id as Types.ObjectId,
        items: lines.map((l) => ({ category: 'LABOUR' as const, item: HAFTA_ITEM, amount: l.net, paidTo: l.name })),
        mode: 'CASH',
        holderId: user.role === 'SUPERVISOR' ? user._id : null,
        createdBy: user._id,
        occurredAt: new Date(Math.min(Date.now(), weekEnd)),
      });
    } catch (e) {
      await this.sheets.releaseClaim(site.companyId, claimed._id);
      throw e;
    }
    await this.sheets.setGroup(site.companyId, claimed._id, groupId);
    const amount = total(lines);
    if (user.role !== 'OWNER') {
      const owner = await this.dir.owner(site.companyId);
      if (owner) await this.send(owner, await this.load(site, week), (l) => WAGES(l).supPaid(user.name, inr(amount)), false);
    }
    return { sheet: await this.load(site, week), groupId, amount };
  }

  /** WhatsApp the sheet to someone, with the buttons their role needs. */
  async send(to: User, sheet: Sheet, note: SheetNote, withButtons = true) {
    // The free-form message is in the reader's language; the template (window closed) stays Hinglish.
    const lang = langOf(to, await this.companyRepo.byId(to.companyId));
    const noteIn = (l: Lang) => (typeof note === 'string' ? note : note(l));
    const body = sheetText(sheet.site.name, sheet.week, sheet.lines, sheet.status, { running: sheet.running, lang });
    // A plain notice (no buttons) leads with what happened: "💸 Sunil ne Rs. 700 de diye."
    const msg = sheetMessage(sheet, withButtons ? to.role : 'NONE', withButtons ? body : `💸 ${noteIn(lang)}.\n\n${body}`, lang);
    const buttons = withButtons && msg.kind === 'buttons' ? msg.buttons : undefined;
    await this.messaging.sendProactive(
      to.phone,
      msg,
      {
        kind: 'template',
        name: 'octo_wage_sheet',
        language: 'hi',
        params: [sheet.site.name, weekLabel(sheet.week), noteIn('hinglish')],
        preview: 'text' in msg ? msg.text : noteIn(lang),
        ...(buttons ? { buttons } : {}),
      },
      { job: 'wage-sheet', siteId: String(sheet.site._id) },
    );
  }

  /** Pay day: each site's sheet to the owner, for approval. */
  async sendDue(companyId: Types.ObjectId, anyDay = false) {
    const company = await this.companyRepo.byId(companyId);
    if (!company) return 0;
    const today = istDateKey();
    if (!anyDay && weekdayOf(today) !== this.wageDay(company)) return 0;
    const owner = await this.dir.owner(companyId);
    if (!owner) return 0;
    const week = this.week(company, today);
    let sent = 0;
    for (const site of await this.siteRepo.activeOf(companyId)) {
      const sheet = await this.load(site, week);
      if (sheet.status !== 'OPEN' || !sheet.lines.length) continue;
      await this.send(owner, sheet, (lang) => WAGES(lang).dueApprove(inr(total(sheet.lines))));
      sent++;
    }
    return sent;
  }

  async setWageDay(user: User, day: number) {
    if (user.role !== 'OWNER') throw new ForbiddenException('Only the owner can change the pay day');
    if (!Number.isInteger(day) || day < 0 || day > 6) throw new BadRequestException('Pick a day of the week');
    await this.companyRepo.setWageDay(user.companyId, day);
    return WEEKDAYS[day];
  }

  /** For the portal. */
  view(sheet: Sheet, wageDay: number): Wire<WageSheetView> {
    const current = wageWeek(wageDay, istDateKey());
    return {
      site: { id: String(sheet.site._id), name: sheet.site.name },
      week: { ...sheet.week, label: weekLabel(sheet.week) },
      prevWeek: previousWeek(sheet.week).to,
      nextWeek: sheet.week.to < current.to ? addDays(sheet.week.to, 7) : null,
      running: sheet.running,
      status: sheet.status,
      lines: sheet.lines.map((l) => ({
        name: l.name,
        kind: l.kind,
        rate: l.rate,
        days: l.days,
        gross: l.gross,
        advance: l.advance,
        paid: l.paid,
        carry: l.carry,
        net: l.net,
      })),
      total: total(sheet.lines),
      approvedAt: sheet.saved?.approvedAt ?? null,
      paidAt: sheet.saved?.paidAt ?? null,
      wageDay,
    };
  }

  /** A site the user can see, or 404. */
  site(sites: Site[], siteId: string) {
    const s = sites.find((x) => String(x._id) === siteId);
    if (!s) throw new NotFoundException('Site not found');
    return s;
  }
}

/** The sheet as a WhatsApp message, with buttons for what this person can do next. */
export function sheetMessage(sheet: Sheet, role: User['role'] | 'NONE', text: string, lang: Lang = DEFAULT_LANG) {
  const t = WAGES(lang);
  const id = `${sheet.site._id}:${sheet.week.to}`;
  const due = total(sheet.lines);
  const buttons: { id: string; title: string }[] = [];
  if (due > 0 && sheet.status !== 'PAID') {
    if (role === 'OWNER') {
      if (sheet.status === 'OPEN') buttons.push({ id: `wage_ok:${id}`, title: t.approve });
      buttons.push({ id: `wage_pay:${id}`, title: t.iPaid });
    } else if (role === 'NONE') {
      // A notice: no buttons.
    } else if (sheet.status === 'APPROVED') buttons.push({ id: `wage_pay:${id}`, title: t.paidAll });
    else buttons.push({ id: `wage_ask:${id}`, title: t.askApprove });
  }
  return buttons.length ? { kind: 'buttons' as const, text, buttons } : { kind: 'text' as const, text };
}
