import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { langOf } from '../common/i18n';
import { IST_TZ } from '../common/util';
import { elapsedMs, newRequestId, withRequest } from '../common/request-context';
import { DirectoryService } from '../core/directory.service';
import { EventsService } from '../core/events.service';
import { LabourFlow } from './labour.flow';
import { ProgressFlow } from './progress.flow';
import { SiteOpsFlow } from './site-ops.flow';
import { ReportFlow } from './report.flow';
import { UpiFlow } from './upi.flow';
import { BillingFlow } from './billing.flow';
import { WagesService } from './wages.service';
import { OnboardingService } from './onboarding.service';
import { config } from '../config';
import { SiteRepository, CompanyRepository } from '../repositories';
import { SchedulerService, JobName } from './scheduler.service';

/**
 * Daily jobs in IST. 9 AM: haazri prompt to supervisors. 11 AM: setup nudge to new owners. 8 AM and 7 PM: subscription reminders to owners. 6 PM: progress prompt to supervisors. 7 PM: unknown-payee question
 * and the Malik Summary PDF to owners. Each can also be run on demand from the simulator.
 */
@Injectable()
export class SchedulerServiceImpl implements SchedulerService {
  private readonly log = new Logger(SchedulerService.name);
  private readonly enabled = config.schedulerEnabled;

  constructor(
    private readonly companyRepo: CompanyRepository,
    private readonly siteRepo: SiteRepository,
    private readonly dir: DirectoryService,
    private readonly progress: ProgressFlow,
    private readonly report: ReportFlow,
    private readonly upi: UpiFlow,
    private readonly events: EventsService,
    private readonly labour: LabourFlow,
    private readonly siteOps: SiteOpsFlow,
    private readonly wages: WagesService,
    private readonly billing: BillingFlow,
    private readonly onboarding: OnboardingService,
  ) {}

  @Cron('0 9 * * *', { timeZone: IST_TZ, name: 'haazri-prompt' })
  async nineAm() {
    if (this.enabled) await this.run('haazri-prompt');
  }

  /** Subscription reminders run twice a day: 8 AM and again at 7 PM. */
  @Cron('0 8 * * *', { timeZone: IST_TZ, name: 'billing-am' })
  async eightAm() {
    if (this.enabled) await this.run('billing');
  }

  /** Monday 10 AM: what each piece of hired equipment has cost so far. */
  @Cron('0 10 * * 1', { timeZone: IST_TZ, name: 'rental-nudge' })
  async mondayTen() {
    if (this.enabled) await this.run('rental-nudge');
  }

  /** 11 AM: new owners' next setup step, once a day in their first week. */
  @Cron('0 11 * * *', { timeZone: IST_TZ, name: 'onboarding' })
  async elevenAm() {
    if (this.enabled) await this.run('onboarding');
  }

  /** 5 PM on each company's pay day: the week's hafta sheet per site to the owner. */
  @Cron('0 17 * * *', { timeZone: IST_TZ, name: 'wage-sheet' })
  async fivePm() {
    if (this.enabled) await this.run('wage-sheet');
  }

  @Cron('0 18 * * *', { timeZone: IST_TZ, name: 'progress-prompt' })
  async sixPm() {
    if (this.enabled) await this.run('progress-prompt');
  }

  @Cron('0 19 * * *', { timeZone: IST_TZ, name: 'seven-pm' })
  async sevenPm() {
    if (!this.enabled) return;
    await this.run('pending-upi');
    await this.run('daily-summary');
    await this.run('billing');
  }

  /** anyDay: run the pay-day job now, whatever the day (simulator / admin). Logged under its own request id. */
  run(job: JobName, companyId?: string, anyDay = false) {
    return withRequest(newRequestId('job'), async () => {
      const t0 = process.hrtime.bigint();
      this.log.log(`job: ${job}: START${companyId ? ` - company: ${companyId}` : ''}`);
      const r = await this.runJob(job, companyId, anyDay);
      this.log.log(`job: ${job}: COMPLETED - companies: ${r.companies} - sent: ${r.sent} - total_time: ${elapsedMs(t0)}ms`);
      return r;
    });
  }

  private async runJob(job: JobName, companyId: string | undefined, anyDay: boolean) {
    const companies = companyId ? [await this.companyRepo.byId(companyId)].filter((c) => !!c) : await this.companyRepo.all();
    let sent = 0;
    for (const company of companies) {
      try {
        if (job === 'progress-prompt' || job === 'haazri-prompt') {
          const sites = await this.siteRepo.activeOf(company.id);
          const sups = await this.dir.companySupervisors(company.id);
          const owner = company.ownerOnSite ? await this.dir.owner(company.id) : null;
          for (const site of sites) {
            // An owner who is their own supervisor is asked about every site.
            const onSite = sups.filter((u) => u.siteIds.some((id) => String(id) === String(site.id)));
            // One question per phone per site, however the people are saved.
            const people = [...new Map((owner ? [...onSite, owner] : onSite).map((u) => [u.phone, u])).values()];
            for (const sup of people) {
              if (job === 'progress-prompt') await this.progress.promptSupervisor(sup, site, langOf(sup, company));
              else await this.labour.promptSupervisor(sup, site, langOf(sup, company));
              sent++;
            }
          }
        } else if (job === 'wage-sheet') {
          sent += await this.wages.sendDue(company.id, anyDay);
        } else if (job === 'billing') {
          sent += await this.billing.nudge(company.id);
        } else if (job === 'onboarding') {
          sent += await this.onboarding.nudge(company.id, anyDay);
        } else if (job === 'rental-nudge') {
          sent += await this.siteOps.nudge(company.id);
        } else {
          const owner = await this.dir.owner(company.id);
          if (!owner) continue;
          if (job === 'pending-upi') sent += (await this.upi.promptNext(owner, { proactive: true }, langOf(owner, company))) ? 1 : 0;
          if (job === 'daily-summary') {
            await this.report.sendSummary(owner, company, true);
            sent++;
          }
        }
      } catch (e) {
        this.log.error(`${job} for ${company.name}: ${e.stack ?? e}`);
      }
    }
    this.events.emit({ type: 'data-changed' });
    return { job, companies: companies.length, sent };
  }
}
