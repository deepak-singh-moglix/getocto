/** What a webhook call did, for the log and Razorpay's dashboard. */
export interface WebhookResult {
  ok: true;
  event: string;
  /** Already handled (Razorpay retried), or not about a subscription of ours. */
  skipped?: 'duplicate' | 'unknown_subscription' | 'ignored_event';
}

/**
 * Razorpay webhooks: checks the signature, applies each event once, and keeps the company's
 * subscription and payments in step. Implemented by BillingWebhookServiceImpl.
 */
export abstract class BillingWebhookService {
  /** Throws 401 when X-Razorpay-Signature does not match the raw body. */
  abstract receive(rawBody: Buffer | undefined, signature: string, eventId: string, body: any): Promise<WebhookResult>;
}
