import { Injectable, Logger } from '@nestjs/common';
import { langOf } from '../common/i18n';
import { inr, istDateKey, itemsText } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { CompanyRepository, LedgerEntryRepository, MaterialReceiptRepository, SiteRepository } from '../repositories';
import { Company, LedgerEntry, MaterialReceipt, Site, User } from '../schemas';
import { MENU_BUTTON } from './menu';
import { NudgeState, OnboardingService, SETUP_STEPS, SetupDetail, SetupProgress, SetupStep, SetupStepDetail } from './onboarding.service';
import { ONBOARDING } from './text/onboarding.text';

const HOUR = 3_600_000;
/** No nudge in the first hours (they just signed up), none after the first week. */
const FIRST_NUDGE_AFTER = 20 * HOUR;
const LAST_NUDGE_BEFORE = 8 * 24 * HOUR;

/** The scheduler's nudge run, 11:00 IST, is 05:30 UTC. */
const RUN_UTC_MINUTES = 5 * 60 + 30;
const DAY = 24 * HOUR;

/** The first 11 AM IST run at or after `t`. */
export function runAtOrAfter(t: Date): Date {
  const day = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) + RUN_UTC_MINUTES * 60_000;
  return new Date(day >= t.getTime() ? day : day + DAY);
}

/** The last 11 AM IST run at or before `t`. */
export function runAtOrBefore(t: Date): Date {
  const next = runAtOrAfter(t);
  return next.getTime() === t.getTime() ? next : new Date(next.getTime() - DAY);
}

/** What setup steps a company has done, from facts about it. */
export function setupProgress(f: { sites: number; supervisors: number; ownerOnSite: boolean; expenses: number; deliveries: number }): SetupProgress {
  const has: Record<SetupStep, boolean> = {
    site: f.sites > 0,
    team: f.ownerOnSite || f.supervisors > 0,
    expense: f.expenses > 0,
    material: f.deliveries > 0,
  };
  const done = SETUP_STEPS.filter((s) => has[s]);
  return { done, next: SETUP_STEPS.find((s) => !has[s]) ?? null };
}

/** Whether a company is due a setup nudge now. */
export function nudgeDue(c: Pick<Company, 'createdAt' | 'onboarding'>, now: Date): boolean {
  const age = now.getTime() - new Date(c.createdAt).getTime();
  if (c.onboarding?.doneAt || age < FIRST_NUDGE_AFTER || age > LAST_NUDGE_BEFORE) return false;
  return c.onboarding?.nudgedOn !== istDateKey(now);
}

/** What the setup steps are worked out from. */
export interface SetupFacts {
  sites: Pick<Site, 'name' | 'createdAt'>[];
  supervisors: Pick<User, 'name' | 'createdAt'>[];
  expense: Pick<LedgerEntry, 'occurredAt' | 'amount' | 'item'> | null;
  delivery: Pick<MaterialReceipt, 'createdAt' | 'dealerName' | 'items'> | null;
}

function progressOfFacts(c: Pick<Company, 'ownerOnSite'>, f: SetupFacts): SetupProgress {
  return setupProgress({
    sites: f.sites.length,
    supervisors: f.supervisors.length,
    ownerOnSite: !!c.ownerOnSite,
    expenses: f.expense ? 1 : 0,
    deliveries: f.delivery ? 1 : 0,
  });
}

/** "a · b" without the empty parts; null when nothing is left. */
const joined = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ') || null;

const earliest = <T extends { createdAt: Date }>(xs: T[]) => [...xs].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))[0];

/** Each step with when and how it was done, and where the nudges stand. */
export function setupDetail(c: Pick<Company, 'createdAt' | 'ownerOnSite' | 'onboarding'>, f: SetupFacts, now: Date): SetupDetail {
  const p = progressOfFacts(c, f);
  const site = earliest(f.sites);
  const sup = earliest(f.supervisors);
  const more = f.supervisors.length > 1 ? ` +${f.supervisors.length - 1} more` : '';
  const team = sup ? { at: sup.createdAt, detail: `${sup.name}${more}` } : c.ownerOnSite ? { at: null, detail: 'Owner runs the site' } : null;
  const found: Record<SetupStep, { at: Date | null; detail: string | null } | null> = {
    site: site ? { at: site.createdAt, detail: site.name } : null,
    team,
    expense: f.expense ? { at: f.expense.occurredAt, detail: joined(inr(f.expense.amount), f.expense.item) } : null,
    material: f.delivery ? { at: f.delivery.createdAt, detail: joined(itemsText({ items: f.delivery.items ?? [] }), f.delivery.dealerName) } : null,
  };
  const steps: SetupStepDetail[] = SETUP_STEPS.map((step) => ({
    step,
    done: p.done.includes(step),
    at: found[step]?.at ?? null,
    detail: found[step]?.detail ?? null,
  }));
  const signedUp = new Date(c.createdAt).getTime();
  // The nudge runs at 11 AM: the first and last runs inside the window are when nudges can go.
  const from = runAtOrAfter(new Date(signedUp + FIRST_NUDGE_AFTER));
  const until = runAtOrBefore(new Date(signedUp + LAST_NUDGE_BEFORE));
  const state: NudgeState = !p.next || c.onboarding?.doneAt ? 'done' : now < from ? 'upcoming' : now > until ? 'ended' : 'active';
  return {
    ...p,
    total: SETUP_STEPS.length,
    steps,
    nudge: { state, lastOn: c.onboarding?.nudgedOn ?? null, doneAt: c.onboarding?.doneAt ?? null, from, until },
  };
}

@Injectable()
export class OnboardingServiceImpl implements OnboardingService {
  private readonly log = new Logger(OnboardingService.name);

  constructor(
    private readonly companyRepo: CompanyRepository,
    private readonly siteRepo: SiteRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly receipts: MaterialReceiptRepository,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
  ) {}

  async progress(companyId: string) {
    const company = await this.companyRepo.byId(companyId);
    if (!company) return { done: [], next: 'site' as const };
    return this.progressOf(company);
  }

  async detail(companyId: string) {
    const company = await this.companyRepo.byId(companyId);
    return company ? setupDetail(company, await this.facts(company), new Date()) : null;
  }

  private async progressOf(company: Company) {
    return progressOfFacts(company, await this.facts(company));
  }

  /** The owner's own PERSONAL spend is not a site expense (as in the admin's Customers list). */
  private async facts(company: Company): Promise<SetupFacts> {
    const [sites, supervisors, expense, delivery] = await Promise.all([
      this.siteRepo.activeOf(company.id),
      this.dir.companySupervisors(company.id),
      this.entries.first(company.id, { kind: 'EXPENSE', excludePersonal: true }),
      this.receipts.first(company.id),
    ]);
    return { sites, supervisors, expense, delivery };
  }

  async nudge(companyId: string, force = false) {
    const company = await this.companyRepo.byId(companyId);
    const now = new Date();
    if (!company || (!force && !nudgeDue(company, now))) return 0;
    const [p, owner] = await Promise.all([this.progressOf(company), this.dir.owner(company.id)]);
    if (!owner) return 0;
    if (!p.next) return this.finish(company, owner);
    await this.companyRepo.setOnboardingNudged(company.id, istDateKey(now));
    await this.send(owner.phone, langOf(owner, company), p);
    this.log.log(`setup nudge: ${company.name} - step: ${p.next} - done: ${p.done.length}/${SETUP_STEPS.length}`);
    return 1;
  }

  /** All steps done: no more nudges, and a well done if they are in the chat (free inside 24h). */
  private async finish(company: Company, owner: User) {
    await this.companyRepo.setOnboardingDone(company.id);
    if (!(await this.messaging.isWindowOpen(owner.phone))) return 0;
    await this.messaging.send(owner.phone, { kind: 'text', text: ONBOARDING(langOf(owner, company)).done }, { onboarding: 'done' });
    return 1;
  }

  private async send(phone: string, lang: ReturnType<typeof langOf>, p: SetupProgress) {
    const t = ONBOARDING(lang);
    const head = t.progress(p.done.length, SETUP_STEPS.length);
    const step = t[p.next!];
    const text = `${head}\n\n${step}`;
    const buttons =
      p.next === 'team'
        ? [
            { id: 'tip:people', title: t.hasSupervisor },
            { id: 'owner_self', title: t.myself },
          ]
        : [MENU_BUTTON];
    // The approved template is Hinglish, whatever the owner's language.
    const hi = ONBOARDING('hinglish');
    await this.messaging.sendProactive(
      phone,
      { kind: 'buttons', text, buttons },
      { kind: 'template', name: 'octo_setup_step', language: 'hi', params: [`${p.done.length}/${SETUP_STEPS.length}`, hi[p.next!]], preview: text },
      { onboarding: p.next },
    );
  }
}
