export type JobName = 'progress-prompt' | 'daily-summary' | 'pending-upi' | 'haazri-prompt' | 'rental-nudge' | 'wage-sheet' | 'billing' | 'onboarding';

/**
 * Daily jobs in IST. 9 AM: haazri prompt to supervisors. 6 PM: progress prompt to supervisors. 7 PM: unknown-payee question
 * and the Malik Summary PDF to owners. Each can also be run on demand from the simulator.
 */
export abstract class SchedulerService {
  abstract nineAm(): Promise<void>;
  /** 8 AM (and 7 PM): OCTO subscription reminders to owners (trial ending, payment due). */
  abstract eightAm(): Promise<void>;
  /** Monday 10 AM: what each piece of hired equipment has cost so far. */
  abstract mondayTen(): Promise<void>;
  /** 11 AM: new owners' next setup step, once a day in their first week. */
  abstract elevenAm(): Promise<void>;
  /** 5 PM on each company's pay day: the week's hafta sheet per site to the owner. */
  abstract fivePm(): Promise<void>;
  abstract sixPm(): Promise<void>;
  abstract sevenPm(): Promise<void>;
  /** anyDay: run the pay-day job now, whatever the day (simulator / admin). */
  abstract run(
    job: JobName,
    companyId?: string,
    anyDay?: boolean,
  ): Promise<{
    job: JobName;
    companies: number;
    sent: number;
  }>;
}
