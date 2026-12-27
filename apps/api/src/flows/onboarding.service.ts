/** The first-week setup steps, in the order an owner is nudged through them. */
export const SETUP_STEPS = ['site', 'team', 'expense', 'material'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export interface SetupProgress {
  done: SetupStep[];
  /** The first step not done yet; null once all are. */
  next: SetupStep | null;
}

/**
 * New owners' first week: which setup steps they have done (a site, a team, a first expense, a
 * first delivery) and one WhatsApp nudge a day with the next step, until all are done or the
 * week is over.
 */
export abstract class OnboardingService {
  abstract progress(companyId: string): Promise<SetupProgress>;
  /**
   * Sends today's nudge to the company's owner if they are in their first week, have a step left
   * and were not nudged today. `force` skips the first-week and once-a-day checks (admin, tests).
   * Returns how many messages went out (0 or 1).
   */
  abstract nudge(companyId: string, force?: boolean): Promise<number>;
}
