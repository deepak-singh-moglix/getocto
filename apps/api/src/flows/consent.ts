/* STOP / START for OCTO's own messages: typo-tolerant phrases, read before anything else. */

const MSG = '(?:messages?|massages?|messeges?|mesages?|msgs?|sms|reminders?|remainders?|notifications?|alerts?)';
const NOT = '(?:mat|mt|na|nahi|nhi|nahin)';
const SEND = '(?:bhejo|bhejna|bhejiye|bhejein|bheje|bhejo|karo|karna|kariye|karein|kare|kro|krna|krein|do|dena|dijiye)';

const OPT_OUT: RegExp[] = [
  /^\s*(stop|stop all|opt ?out|unsubscribe me|stop messages?)\s*[.!]*\s*$/,
  new RegExp(`\\b${MSG}\\b.{0,25}\\b(band|bandh|bnd|stop|rok|roko|rokdo)\\b`),
  new RegExp(`\\b${MSG}\\b.{0,25}\\b${NOT}\\s+${SEND}\\b`),
  new RegExp(`\\b${MSG}\\b.{0,20}\\b${NOT}\\s+(chahiye|chaiye|chahie|chaahiye)\\b`),
  new RegExp(`\\b(stop|don'?t|do not|no more)\\s+(sending\\s+|send\\s+)?(me\\s+)?(any\\s+)?(more\\s+)?${MSG}`),
  /^\s*(mujhe|hume|humein|hamein)?\s*(kuch\s+)?(mat|mt)\s+bhej\w*\s*[.!]*\s*$/,
];
const OPT_IN = new RegExp(`^\\s*(start|unstop|resume|chalu karo|${MSG}\\s+(?:phir se |fir se )?(?:chalu|start|shuru)(?:\\s+karo|\\s+kar do)?)\\s*[.!]*\\s*$`);
/** OCTO's own subscription: that is auto-pay, not messages. */
const BILLING_RE = /\b(subscription|auto-?pay|plan)\b/;

/** What the message asks of OCTO's own messages, if anything. */
export function optWish(text: string | null | undefined): 'stop' | 'start' | null {
  const t = (text ?? '').toLowerCase().trim();
  if (!t || t.length > 120 || BILLING_RE.test(t)) return null;
  if (OPT_IN.test(t)) return 'start';
  return OPT_OUT.some((re) => re.test(t)) ? 'stop' : null;
}
