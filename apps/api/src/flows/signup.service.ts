/** The three details a new owner gives on WhatsApp before OCTO makes their account. */
export const SIGNUP_FIELDS = ['company', 'name', 'site'] as const;
export type SignupField = (typeof SIGNUP_FIELDS)[number];

/** What OCTO just asked for: a detail, "is this right?", or "what should change?". */
export type SignupStep = SignupField | 'confirm' | 'change';

/** Saved on the chat state (awaiting ONBOARD_SIGNUP) between messages. */
export interface SignupDraft {
  company: string | null;
  name: string | null;
  site: string | null;
  asked: SignupStep;
}

/** What one message said. A field is set only when this message gives it. */
export interface SignupReading {
  company: string | null;
  name: string | null;
  site: string | null;
  /** Only when OCTO asked "is this right?". A correction with a value is "no" plus that value. */
  confirm: 'yes' | 'no' | null;
  /** The user asked something ("price kitna hai?"): a short answer to send before the next ask. */
  answer: string | null;
  /** Who read it: the model, or the rules when no model answered. */
  by: 'ai' | 'rules';
}

/**
 * Reads a new owner's signup replies (company, own name, first site), corrections such as
 * "nhi, Moglix Pvt Ltd" and questions on the way, with a language model, and with rules when
 * no model answers. The chat steps live in AdminFlow.onboarding.
 */
export abstract class SignupService {
  abstract read(phone: string, text: string, draft: SignupDraft): Promise<SignupReading>;
}
