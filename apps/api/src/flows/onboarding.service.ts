/** The first-week setup steps, in the order an owner is nudged through them. */
export const SETUP_STEPS = ['site', 'team', 'expense', 'material'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export interface SetupProgress {
  done: SetupStep[];
  /** The first step not done yet; null once all are. */
  next: SetupStep | null;
}

/** One setup step on the admin's customer page: done or not, since when, and what did it. */
export interface SetupStepDetail {
  step: SetupStep;
  done: boolean;
  /** When it was first done; null when not done, or when the date is unknown (owner runs the site). */
  at: Date | null;
  /** What did it: the first site's name, the supervisor, the first expense, the first delivery. */
  detail: string | null;
}

/**
 * Where nudges stand. upcoming: signed up under 20 hours ago · active: in the first week with a
 * step left · done: every step done · ended: the first week is over with steps left.
 */
export type NudgeState = 'upcoming' | 'active' | 'done' | 'ended';

export interface SetupDetail extends SetupProgress {
  total: number;
  steps: SetupStepDetail[];
  /** from / until: the first and last 11 AM runs that can nudge (20 hours to 8 days after signup). */
  nudge: { state: NudgeState; lastOn: string | null; doneAt: Date | null; from: Date; until: Date };
}

/**
 * New owners' first week: which setup steps they have done (a site, a team, a first expense, a
 * first delivery) and one WhatsApp nudge a day with the next step, until all are done or the
 * week is over.
 */
export abstract class OnboardingService {
  abstract progress(companyId: string): Promise<SetupProgress>;
  /** Each step with when and how it was done, and where the nudges stand (admin customer page). */
  abstract detail(companyId: string): Promise<SetupDetail | null>;
  /**
   * Sends today's nudge to the company's owner if they are in their first week, have a step left
   * and were not nudged today. `force` skips the first-week and once-a-day checks (admin, tests).
   * Returns how many messages went out (0 or 1).
   */
  abstract nudge(companyId: string, force?: boolean): Promise<number>;
}
