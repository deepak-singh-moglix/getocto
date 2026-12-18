/** Meta's webhook: verification, signature check, inbound messages and group events. Implemented by WhatsAppWebhookServiceImpl. */
export abstract class WhatsAppWebhookService {
  /** Meta's GET handshake: the challenge if the verify token matches, else 403. */
  abstract verify(mode: string, token: string, challenge: string): string;
  /**
   * Checks the signature (403 if wrong), then acks at once and processes in the background:
   * Meta retries slow webhooks, and the router dedupes on message id.
   */
  abstract receive(rawBody: Buffer | undefined, signature: string, body: unknown): { ok: true };
}
