/** Admin console: leads, customers, platform stats, AI usage. */

export type LeadStatus = 'NEW' | 'CONTACTED' | 'DEMO' | 'WON' | 'LOST';

export interface LeadActivity {
  at: string;
  kind: 'CREATED' | 'NOTE' | 'CALL' | 'STATUS' | 'FOLLOW_UP' | 'CONVERTED';
  text: string;
  by: string;
}

export interface Lead {
  id: string;
  name: string;
  phone: string;
  company?: string | null;
  city?: string | null;
  sites?: string | null;
  role?: string | null;
  message?: string | null;
  source?: string | null;
  utm?: Record<string, string>;
  status: LeadStatus;
  followUpAt?: string | null;
  companyId?: string | null;
  activity: LeadActivity[];
  createdAt: string;
  updatedAt: string;
}

/** GET /admin/customers — one company each. */
export interface CustomerRow {
  id: string;
  name: string;
  owner: { name: string; phone: string } | null;
  sites: number;
  supervisors: number;
  dealers: number;
  trades: number;
  lastActive: string | null;
  messages7d: number;
  spendMonth: number;
  spendAll: number;
  openAlerts: number;
  fromLead: boolean;
  /** First-week setup: steps done (site, team, expense, material) and the next one. */
  setup: { done: number; total: number; next: SetupStepKey | null };
  createdAt: string;
}

/** GET /admin/customers/:id */
export interface Customer {
  id: string;
  name: string;
  createdAt: string;
  settings: { progressPromptAt: string; summaryAt: string };
  owner: { name: string; phone: string } | null;
  lead: { id: string; name: string; source?: string | null; createdAt: string } | null;
  kpis: { sites: number; spendMonth: number; spendAll: number; cashWithEngineers: number; openAlerts: number; pendingUpi: number; toVerify: number };
  usage: {
    lastActive: string | null;
    inbound7d: number;
    inbound30d: number;
    outbound30d: number;
    templates30d: number;
    days: { day: string; messages: number }[];
  };
  sites: {
    id: string;
    name: string;
    active: boolean;
    supervisors: string[];
    spendMonth: number;
    spendAll: number;
    topCategories: { label: string; amount: number }[];
    cashWithEngineers: number;
    deliveries: number;
    disputed: number;
    pendingDealer: number;
    lastSpend: string | null;
    lastProgress: string | null;
    progressDays14: number;
    labourToday: number | null;
    lastHaazri: string | null;
  }[];
  people: { name: string; phone: string | null; role: string; lastActive: string | null; messages: number; sites?: string[] }[];
  groups: { name: string; members: number; site: string | null }[];
  alerts: { id: string; kind: string; message: string; status: string; at: string }[];
  engineers: { engineer: string; site: string; given: number; spent: number; balance: number }[];
  /** First-week setup: the 4 steps and the daily 11 AM nudge. */
  setup: CustomerSetup;
}

export type SetupStepKey = 'site' | 'team' | 'expense' | 'material';

export interface CustomerSetup {
  done: SetupStepKey[];
  next: SetupStepKey | null;
  total: number;
  steps: { step: SetupStepKey; done: boolean; at: string | null; detail: string | null }[];
  /**
   * upcoming: signed up under 20 hours ago · active: in the first week with a step left ·
   * done: every step done · ended: the first week is over with steps left. from / until: the first
   * and last 11 AM runs that can nudge (20 hours to 8 days after signup).
   */
  nudge: { state: 'upcoming' | 'active' | 'done' | 'ended'; lastOn: string | null; doneAt: string | null; from: string; until: string };
}

/** GET /admin/customers/:id/language: the bot's reply language for the company and each person. */
export interface CustomerLanguages {
  team: 'hinglish' | 'en';
  people: { id: string; name: string; phone: string; role: 'OWNER' | 'SUPERVISOR'; language: 'hinglish' | 'en' | null }[];
}

/** GET /admin/failed-sends: an outbound message that did not reach the person. */
/** WhatsApp messages OCTO sent in a period, by how far each got (Meta's delivery receipts). */
export interface DeliveryStats {
  days: number;
  /** Every WhatsApp message OCTO tried to send. */
  total: number;
  /** Accepted by WhatsApp (sent, delivered or read). */
  sent: number;
  /** Reached the phone (delivered or read). */
  delivered: number;
  /** Opened. Only counted when the person has read receipts on. */
  read: number;
  failed: number;
  /** Still waiting for WhatsApp to accept it. */
  queued: number;
}

export interface FailedSend {
  id: string;
  /** Conversation key: a phone, or g:<group>. */
  phone: string;
  /** Companies this number belongs to (a dealer can supply several). */
  companies: string[];
  channel: string;
  /** text, buttons, template… */
  type: string;
  /** Template name, for a template send. */
  template: string | null;
  text: string | null;
  error: string | null;
  createdAt: string;
}

/** GET /admin/platform/stats */
export interface PlatformStats {
  generatedAt: string;
  leads: {
    total: number;
    open: number;
    thisWeek: number;
    byStatus: Record<LeadStatus, number>;
    dueToday: number;
    conversion: number | null;
    due: { id: string; name: string; company?: string | null; phone: string; status: LeadStatus; followUpAt: string }[];
  };
  customers: { companies: number; owners: number; supervisors: number; dealers: number; trades: number; sites: number; active7d: number; newThisMonth: number };
  usage: { messagesToday: number; inbound7d: number; spendMonth: number; spendAll: number; openAlerts: number };
  series: { week: string; leads: number; signups: number; messages: number }[];
  quiet: { id: string; name: string; lastActive: string | null }[];
  feed: { at: string; kind: string; text: string; link?: string }[];
}

/* ── AI usage ── */

export interface AiSums {
  calls: number;
  errors: number;
  inputTokens: number;
  audioTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUsd: number;
  costInr: number;
  unpriced: number;
  avgLatencyMs: number;
}

export interface AiTokenUsage {
  inputTokens: number;
  inputByType: { text: number; audio: number; image: number };
  cachedTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface AiRates {
  inputPerM: number;
  audioInputPerM: number;
  cachedPerM: number;
  outputPerM: number;
  usdInr: number;
}

export interface AiCost {
  currency?: 'USD';
  input: number;
  output: number;
  total: number;
  totalInr: number;
  priced: boolean;
  rates: AiRates;
}

export interface AiCallRow {
  id: string;
  createdAt: string;
  provider: string;
  model: string;
  inputKind: 'voice' | 'image' | 'text';
  purpose: string;
  hint?: string | null;
  attempt: number;
  /** fixed: the answer was repaired (a field renamed or filled in by the rules); `error` says how. */
  status: 'ok' | 'error' | 'fixed';
  error?: string | null;
  latencyMs: number;
  who: { companyId?: string | null; phone?: string | null; role?: string | null; siteId?: string | null };
  company?: string | null;
  input?: { text?: string | null };
  usage?: AiTokenUsage | null;
  cost?: AiCost | null;
}

/** GET /admin/ai-calls/:id — one call with its prompt and answer. */
export interface AiCallDetail extends AiCallRow {
  site?: string | null;
  httpStatus?: number | null;
  systemPrompt?: string | null;
  input: { promptVersion: string; userPrompt: string; text?: string | null; media: { kind: string; mimeType: string; bytes: number }[]; params: unknown };
  output: { text?: string | null; parsed?: unknown; finishReason?: string | null };
  raw?: { request: unknown; response: unknown } | null;
}

/** GET /admin/ai-usage */
export interface AiUsageSummary {
  days: string;
  allTime: AiSums;
  month: AiSums;
  today: AiSums;
  period: AiSums & { perCallUsd: number; perCallInr: number };
  byModel: (AiSums & { provider: string; model: string; perCallUsd: number })[];
  byKind: (AiSums & { kind: string; perCallUsd: number })[];
  byPurpose: (AiSums & { purpose: string })[];
  byCompany: (AiSums & { companyId: string | null; company: string })[];
  byDay: { day: string; calls: number; costUsd: number; costInr: number; totalTokens: number }[];
  top: AiCallRow[];
  rates: AiRates | null;
}

/** GET /admin/ai-calls */
export interface AiCallPage {
  page: number;
  size: number;
  total: number;
  items: AiCallRow[];
}

/** One step of a message trace: `at` is ms since the message reached OCTO, `ms` the step's own time. */
export interface TraceStep {
  at: number;
  name: string;
  detail?: string | null;
  ms?: number | null;
  ok: boolean;
}

/** GET /admin/traces and /admin/traces/message/:id — what happened to one inbound message. */
export interface MessageTraceDto {
  id: string;
  messageLogId?: string | null;
  conv: string;
  phone: string;
  channel: string;
  kind: string;
  text?: string | null;
  who: { companyId?: string | null; userId?: string | null; role?: string | null; name?: string | null };
  sentAt?: string | null;
  receivedAt: string;
  totalMs: number;
  status: 'ok' | 'error' | 'skipped';
  error?: string | null;
  replies: number;
  steps: TraceStep[];
  /** The message's request id in the server logs (messages since the Errors page went live). */
  requestId?: string | null;
  createdAt: string;
}

/** Admin "Errors": one problem from the server's warning and error log, with its occurrences. */
export interface ErrorGroup {
  key: string;
  level: 'error' | 'warn';
  /** The part of the app that logged it ("Router", "GeminiEngine"). */
  context: string | null;
  /** The latest line of it, phone numbers shortened. */
  message: string;
  count: number;
  firstAt: string;
  lastAt: string;
  /** The stack or extra lines of the latest one. */
  more: string[];
  /** Chat messages it happened on, newest first (only those with a trace). */
  chats: ErrorChat[];
  /** Other request ids it happened in (HTTP calls, scheduled jobs). */
  otherRequests: number;
}

export interface ErrorChat {
  messageLogId: string | null;
  conv: string;
  at: string;
  text: string | null;
  who: string | null;
  company: string | null;
}

export interface ErrorReport {
  days: number;
  /** False when the server writes no log files (LOG_DIR off). */
  logsOn: boolean;
  groups: ErrorGroup[];
  /** Lines read; capped, so a very noisy day shows its first part only. */
  lines: number;
}

/** "Copy bug report": one chat message as plain text, ready to paste. */
export interface BugReport {
  text: string;
}

/**
 * Admin "Delete a number": what one phone number has in OCTO and what deleting it removes.
 * - company: the number owns a company, so the whole company goes (sites, books, team, chats).
 * - person: a supervisor, dealer or trade in someone's company. Their login and chats go; the
 *   entries they recorded stay in that company's books, under their name.
 * - chats: no account, only chats, a demo request or AI logs.
 * - none: nothing stored for this number.
 */
export type ErasureScope = 'company' | 'person' | 'chats' | 'none';

export interface ErasureItem {
  label: string;
  count: number;
}

/** POST /admin/erase/preview */
export interface ErasurePreview {
  phone: string;
  scope: ErasureScope;
  /** Who the number is in OCTO, e.g. "Owner of Gupta Builders", "Dealer Rakesh Traders for Marbella Infra". */
  roles: string[];
  company: { id: string; name: string; people: number; sites: number } | null;
  /** What goes, only the non-zero ones. */
  items: ErasureItem[];
  /** What stays, and why. */
  kept: string[];
  /** Why deleting is refused right now (e.g. a live Razorpay subscription). */
  blockers: string[];
  /** Send back with the delete: it goes through only if the number still matches this preview. */
  fingerprint: string;
}

/** POST /admin/erase/confirm */
export interface ErasureResult {
  phone: string;
  scope: ErasureScope;
  deleted: ErasureItem[];
  total: number;
}
