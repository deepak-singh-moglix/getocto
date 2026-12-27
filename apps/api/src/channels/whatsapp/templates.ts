import type { OutboundMessage } from '../channel.types';

type TemplateMessage = Extract<OutboundMessage, { kind: 'template' }>;

/** What Meta approved for one template: a send must match it or Meta rejects it. */
export interface TemplateShape {
  language: 'hi' | 'en';
  /** Number of body variables ({{1}}…{{n}}). */
  params: number;
  /** Quick-reply buttons in the template (a send may fill fewer payloads, never more). */
  buttons: number;
  header?: 'image' | 'document';
  /** Authentication template with a Copy code button. */
  copyCode?: true;
}

/**
 * Every template OCTO sends, as submitted in WhatsApp Manager (docs/whatsapp-templates.md).
 * `test/unit/whatsapp-templates.test.ts` keeps this, the doc and every call site in step.
 */
export const TEMPLATES: Record<string, TemplateShape> = {
  octo_welcome_supervisor: { language: 'hi', params: 4, buttons: 1 },
  octo_welcome_trade: { language: 'hi', params: 4, buttons: 0 },
  octo_welcome_dealer: { language: 'hi', params: 3, buttons: 0 },
  octo_imprest_credit: { language: 'hi', params: 4, buttons: 0 },
  octo_pending_upi: { language: 'hi', params: 2, buttons: 1 },
  octo_delivery_confirm: { language: 'hi', params: 4, buttons: 2, header: 'image' },
  octo_delivery_status: { language: 'hi', params: 3, buttons: 0 },
  octo_daily_progress: { language: 'hi', params: 1, buttons: 1 },
  octo_daily_summary: { language: 'hi', params: 3, buttons: 1, header: 'document' },
  octo_owner_alert: { language: 'hi', params: 1, buttons: 3 },
  octo_haazri: { language: 'hi', params: 1, buttons: 1 },
  octo_indent_approval: { language: 'hi', params: 4, buttons: 3 },
  octo_material_order: { language: 'hi', params: 4, buttons: 0 },
  octo_indent_status: { language: 'hi', params: 2, buttons: 0 },
  octo_trade_verify: { language: 'hi', params: 4, buttons: 2, header: 'image' },
  octo_trade_payout: { language: 'hi', params: 4, buttons: 2 },
  octo_trade_status: { language: 'hi', params: 1, buttons: 0 },
  octo_transfer_incoming: { language: 'hi', params: 4, buttons: 2 },
  octo_transfer_status: { language: 'hi', params: 1, buttons: 0 },
  octo_rental_nudge: { language: 'hi', params: 4, buttons: 1 },
  octo_wage_sheet: { language: 'hi', params: 3, buttons: 2 },
  octo_billing: { language: 'hi', params: 1, buttons: 0 },
  octo_pdf_share: { language: 'en', params: 3, buttons: 0 },
  octo_budget_alert: { language: 'hi', params: 2, buttons: 1 },
  octo_new_lead: { language: 'en', params: 3, buttons: 0 },
  octo_setup_step: { language: 'hi', params: 2, buttons: 0 },
  octo_login_otp: { language: 'en', params: 1, buttons: 0, copyCode: true },
};

/**
 * Why Meta would reject this send, or null when it matches the approved template. A missing
 * media header is not a problem here: the adapter fills it with a placeholder.
 */
export function templateProblem(msg: TemplateMessage): string | null {
  const t = TEMPLATES[msg.name];
  if (!t) return `template ${msg.name} is not in TEMPLATES (not submitted to Meta?)`;
  if (msg.language !== t.language) return `template ${msg.name} is approved in "${t.language}", sent as "${msg.language}"`;
  if (msg.params.length !== t.params) return `template ${msg.name} takes ${t.params} params, sent ${msg.params.length}`;
  const buttons = msg.buttons?.length ?? 0;
  if (buttons > t.buttons) return `template ${msg.name} has ${t.buttons} buttons, sent ${buttons}`;
  if (msg.headerType && msg.headerType !== t.header) return `template ${msg.name} header is ${t.header ?? 'none'}, sent ${msg.headerType}`;
  if (!!msg.copyCode !== !!t.copyCode) return `template ${msg.name} ${t.copyCode ? 'needs' : 'has no'} a Copy code button`;
  return null;
}
