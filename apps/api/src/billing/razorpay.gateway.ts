/** A Razorpay subscription as OCTO needs it. */
export interface RazorpaySubscription {
  id: string;
  status: string;
  shortUrl: string | null;
  currentStart: Date | null;
  currentEnd: Date | null;
  /** When Razorpay charges next (the first charge, for a new auto-pay). */
  chargeAt: Date | null;
}

export interface NewRazorpaySubscription {
  planId: string;
  /** Number of monthly charges (Razorpay needs an end). */
  totalCount: number;
  /** First charge on this date (after a trial); null = now. */
  startAt: Date | null;
  notes: Record<string, string>;
}

/**
 * Razorpay's API (Subscriptions). Keys come from config; nothing here logs them.
 * Implemented by RazorpayGatewayImpl.
 */
export abstract class RazorpayGateway {
  /** Both API keys are set. */
  abstract enabled(): boolean;
  /** The public key id, for Razorpay Checkout in the browser (null while billing is off). */
  abstract publicKey(): string | null;
  /** A fixed monthly price; returns its Razorpay plan id. */
  abstract createPlan(name: string, amountRupees: number): Promise<string>;
  abstract createSubscription(s: NewRazorpaySubscription): Promise<RazorpaySubscription>;
  /** atCycleEnd: keep the paid month, stop after it. */
  abstract cancelSubscription(id: string, atCycleEnd: boolean): Promise<RazorpaySubscription>;
  /** Checks X-Razorpay-Signature on a webhook body. */
  abstract verifyWebhook(rawBody: Buffer | string, signature: string): boolean;
}
