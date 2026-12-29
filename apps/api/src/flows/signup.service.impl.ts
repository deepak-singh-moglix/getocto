import { Injectable, Logger } from '@nestjs/common';
import { AiService } from '../ai/ai.service';
import { extractName, isGreeting, istDateKey } from '../common/util';
import { SIGNUP_FIELDS, SignupDraft, SignupField, SignupReading, SignupService, SignupStep } from './signup.service';

/**
 * Signup replies are read by the model first: it knows "nhi Moglix Pvt Ltd" corrects the
 * company even while OCTO waits for the owner's name, and answers "ye kya hai?" on the way.
 * What it returns is checked: a value must be words of the message, never a greeting.
 * With no model, or a bad answer, the rules read the message.
 */
@Injectable()
export class SignupServiceImpl implements SignupService {
  private readonly log = new Logger(SignupService.name);

  constructor(private readonly ai: AiService) {}

  async read(phone: string, text: string, draft: SignupDraft): Promise<SignupReading> {
    const out = await this.ai.readJson(
      { purpose: 'signup', system: SIGNUP_PROMPT, user: signupPrompt(text, draft) },
      { role: 'UNKNOWN', sites: [], engineers: [], dealers: [], today: istDateKey(), audit: { phone } },
    );
    const ai = out ? checkReading(out, text, draft) : null;
    if (ai) return ai;
    if (out) this.log.warn(`signup: model answer for "${text.slice(0, 60)}" did not check out; using rules`);
    return rulesReading(text, draft);
  }
}

const NOTHING: Omit<SignupReading, 'by'> = { company: null, name: null, site: null, confirm: null, answer: null };

const YES_RE = /^(haan+|han|ha|hn|ji|ji haan|yes|y|yep|ok|okay|ok ji|sahi|sahi hai|theek|theek hai|thik hai|done|confirm|👍|✅)[\s!.]*$/i;
const NO_RE = /^(nahi|nhi|nahin|nai|no|n|nope|galat|galat hai|badlo|change|edit|❌)[\s!.]*$/i;
/** "nhi, Moglix Pvt Ltd" / "galat hai, Deepak" / "no it's Acme": a correction that carries the right value. */
const CORRECTION_RE = /^(?:nahi|nhi|nahin|nai|no|nope|galat(?: hai)?|not|sorry)\b[\s,.:-]*(?:(?:it'?s|its|is|ye|yeh|sahi(?: hai)?|likho)\b[\s,.:-]*)?(.+)$/i;

/** The order OCTO asks in. */
export function nextStep(d: Omit<SignupDraft, 'asked'>): SignupStep {
  return SIGNUP_FIELDS.find((f) => !d[f]) ?? 'confirm';
}

/** The detail asked before this one: what a bare "nhi, X" most likely corrects. */
function previousField(asked: SignupStep): SignupField {
  const i = SIGNUP_FIELDS.indexOf(asked as SignupField);
  return i > 0 ? SIGNUP_FIELDS[i - 1] : 'company';
}

/** A name as it is kept: filler and quotes gone, the first letter capitalised, 2 to 60 characters. */
export function cleanValue(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v
    .replace(/["“”*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.,!?;:]+$/, '');
  if (s.length < 2 || s.length > 60 || isGreeting(s) || YES_RE.test(s) || NO_RE.test(s)) return null;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

/** Every word of the value is in the message (a model may not invent a name). */
export function saidIn(value: string, text: string): boolean {
  const said = new Set(words(text));
  return words(value).every((w) => said.has(w));
}

/** The model's answer, kept only where it holds up; null when it gives nothing usable. */
export function checkReading(out: Record<string, unknown>, text: string, draft: SignupDraft): SignupReading | null {
  const r: SignupReading = { ...NOTHING, by: 'ai' };
  for (const f of SIGNUP_FIELDS) {
    const v = cleanValue(out[f]);
    if (v && saidIn(v, text)) r[f] = v;
  }
  if (draft.asked === 'confirm' || draft.asked === 'change') r.confirm = out.confirm === 'yes' || out.confirm === 'no' ? out.confirm : null;
  if (r.confirm === 'yes' && SIGNUP_FIELDS.some((f) => r[f])) r.confirm = 'no';
  const answer = typeof out.answer === 'string' ? out.answer.trim() : '';
  r.answer = answer && answer.length <= 400 ? answer : null;
  const any = r.answer || r.confirm || SIGNUP_FIELDS.some((f) => r[f]);
  return any ? r : null;
}

/** Without a model: yes/no while confirming, a correction for the detail before, else an answer to what was asked. */
export function rulesReading(text: string, draft: SignupDraft): SignupReading {
  const r: SignupReading = { ...NOTHING, by: 'rules' };
  const t = text.trim();
  const confirming = draft.asked === 'confirm' || draft.asked === 'change';
  // "haan" after Badlo means nothing needs changing: back to the summary (the flow re-asks there).
  if (confirming && YES_RE.test(t)) return { ...r, confirm: 'yes' };
  if (NO_RE.test(t)) return confirming ? { ...r, confirm: 'no' } : r;
  const fix = t.match(CORRECTION_RE)?.[1];
  if (fix) {
    // While confirming, a bare correction is ambiguous: ask which detail to change.
    if (confirming) return { ...r, confirm: 'no' };
    const v = cleanValue(extractName(fix));
    return v ? { ...r, [previousField(draft.asked)]: v } : r;
  }
  if (confirming) return r;
  const v = cleanValue(extractName(t));
  return v ? { ...r, [draft.asked]: v } : r;
}

/** The reading folded into the draft, and what to ask next. */
export function applyReading(d: SignupDraft, r: SignupReading): SignupDraft {
  const next = { company: r.company ?? d.company, name: r.name ?? d.name, site: r.site ?? d.site };
  const changed = SIGNUP_FIELDS.some((f) => r[f]);
  if (d.asked === 'change' && !changed) return { ...next, asked: r.confirm === 'yes' ? 'confirm' : 'change' };
  if (r.confirm === 'no' && !changed) return { ...next, asked: 'change' };
  return { ...next, asked: nextStep(next) };
}

export function signupPrompt(text: string, d: SignupDraft): string {
  const have = SIGNUP_FIELDS.map((f) => `${f}: ${d[f] ? JSON.stringify(d[f]) : '(not yet)'}`).join('\n');
  const asked =
    d.asked === 'confirm'
      ? 'OCTO showed all three details and asked "Sahi hai?" (is this right?)'
      : d.asked === 'change'
        ? 'OCTO asked which detail to change'
        : `OCTO asked for: ${d.asked}`;
  return `Collected so far:\n${have}\n${asked}\nUser's message: ${JSON.stringify(text)}\nRespond with ONE JSON object only.`;
}

export const SIGNUP_PROMPT = `You read WhatsApp replies from a construction contractor signing up for OCTO.
OCTO needs three details: "company" (the firm's name), "name" (the owner's own name) and "site" (the first construction site's name).
You get what is collected so far, what OCTO just asked, and the user's message (Hinglish, Hindi or English).

Answer with ONE JSON object:
{"company": string|null, "name": string|null, "site": string|null, "confirm": "yes"|"no"|null, "answer": string|null}

Rules:
- Set a detail only when this message gives it; otherwise null. Copy the words as written: never invent, translate or guess a name.
- A bare reply answers what OCTO just asked ("Deepak" when asked for name).
- Remove filler: "mera naam Deepak hai" -> name "Deepak"; "company ka naam Moglix hai" -> company "Moglix"; "site Sector 110 hai" -> site "Sector 110".
- One message may give several details: "Moglix Pvt Ltd, main Deepak, site Sector 110" -> all three.
- Corrections replace an earlier detail: "nhi X", "nahi X", "galat hai, X", "no it's X", "X likho". Decide which detail X is from the words and from what was collected:
  asked for name, collected company "Moglix", message "nhi Moglix Pvt Ltd" -> company "Moglix Pvt Ltd", name null (it fixes the company, it is not a person's name).
  asked for site, message "naam galat hai, Deepak Singh" -> name "Deepak Singh".
- A greeting ("hi", "hello", "namaste"), "haan", "ok", "nahi" is never a detail.
- "confirm" only when OCTO asked "Sahi hai?" or which detail to change: "yes" for haan / ha / ok / sahi / yes / theek hai / 👍 (after "which detail to change" it means nothing needs changing); "no" for nahi / galat / badlo / change. A correction that carries a new value is "no" plus that value.
- "answer": if the user asks a question, reply in their language in at most 2 short sentences, else null. Facts you may use:
  OCTO keeps a construction site's hisaab on WhatsApp, with no app: kharcha, labour attendance and wages, material and dealer khata, daily summary and PDF reports.
  The first 14 days are a free trial. Plans and prices are shown in OCTO before the trial ends; do not state a price.
  Say nothing else about OCTO. Do not ask for the next detail yourself: OCTO does that.`;
