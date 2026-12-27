import { Injectable, Logger } from '@nestjs/common';
import { langOf } from '../common/i18n';
import { istDateKey } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { CompanyRepository, LedgerEntryRepository, MaterialReceiptRepository, SiteRepository } from '../repositories';
import { Company, User } from '../schemas';
import { MENU_BUTTON } from './menu';
import { OnboardingService, SETUP_STEPS, SetupProgress, SetupStep } from './onboarding.service';
import { ONBOARDING } from './text/onboarding.text';

const HOUR = 3_600_000;
/** No nudge in the first hours (they just signed up), none after the first week. */
const FIRST_NUDGE_AFTER = 20 * HOUR;
const LAST_NUDGE_BEFORE = 8 * 24 * HOUR;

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

  private async progressOf(company: Company) {
    const [sites, sups, expense, deliveries] = await Promise.all([
      this.siteRepo.activeOf(company.id),
      this.dir.companySupervisors(company.id),
      this.entries.first(company.id, { kind: 'EXPENSE' }),
      this.receipts.hasAny(company.id),
    ]);
    return setupProgress({
      sites: sites.length,
      supervisors: sups.length,
      ownerOnSite: !!company.ownerOnSite,
      expenses: expense ? 1 : 0,
      deliveries: deliveries ? 1 : 0,
    });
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
