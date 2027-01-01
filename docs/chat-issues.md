# Chat issues tracker

Problems found by reading real customer chats and the production logs, and how each was fixed.
Add a row when a problem is found; move it to **Fixed** with the commit when it ships.

**Status:** Open · Fixed · Watching (fixed, not yet seen working with a real customer)

## Fixed

| # | Found | Who | What went wrong | Cause | How it was fixed | Commit | Status |
|---|---|---|---|---|---|---|---|
| F1 | 31 Dec | Admin | Conversations page cut off the newest messages | The chat's grid row grew to the whole chat (1653px on an 810px page) | One row the height of the page: `grid-template-rows: minmax(0, 1fr)` | 1d041f7 | Fixed (checked live) |
| F2 | 31 Dec | Bansilal · Brins Infra | Rs. 3,100 saved 6 times in 9 minutes; the site showed Rs. 16,520 against a real Rs. 4,120 | Voice notes failed (Gemini busy), so he re-sent and re-typed the same expense; each one was saved | The same total on the same site within 2 hours now asks "➕ Naya kharcha / ✋ Wahi hai" before saving | 38cbe5b | Watching |
| F3 | 31 Dec | Bansilal · Brins Infra | The bot said "zero kar diya" (made it zero) but changed nothing | For a request it couldn't do, the AI's own reply was sent word for word | Replies that claim an action are swapped for an honest "can't do that here" with what to do instead; prompt rule added | 38cbe5b | Watching |
| F4 | 31 Dec | Bansilal · Brins Infra | The bot promised "aage se message nahi karenge" (we won't message you again); there is no way to stop messages | Same as F3 | Same as F3 | 38cbe5b | Watching |
| F5 | 31 Dec | Bansilal, Navdeep | "Voice note mila, par sun nahi paaye" (couldn't hear the voice note); photos not read | Gemini answered 503 "high demand"; there was no retry | Busy answers (429, 500–504) are retried after 0.8 s and 2 s | 38cbe5b | Watching (no 503 since the deploy) |
| F6 | 31 Dec | Bansilal · Brins Infra | "Abhi tak ka kharcha 3100 hai" (spent 3100 so far) saved as a new expense | The AI read a running total as a new expense | Prompt rule: a total already in the chat is an expense-total question, not a new expense | 38cbe5b | Watching |
| F7 | 31 Dec | Dev (e2e test) | After F2, a reused bill photo asked the repeat question, so the owner's "same photo used twice" alert never came | The repeat question ran before the photo checks | Bill photos skip the repeat question and go through the reused-photo check | 37b06d7 | Fixed |
| F8 | 31 Dec | Brins Infra data | 4 duplicate Rs. 3,100 entries already saved | From F2, before the fix | One-off script on the server reversed the 4 entries (7 lines); Inder's 7 pm summary showed Rs. 4,120 | data fix | Fixed |
| F9 | before 27 Dec | All | WhatsApp messages failed to send | Templates not yet approved by Meta | Templates approved 27 Dec; no failed sends since | — | Fixed |
| F10 | 1 Jan | Harshit, Ram, Yogesh | Cash handed over was saved as money **spent**: "5000 navdeep supervisor ko diya" (Navdeep not on the team), "aaj 5000 construction site me le ke aaya" (owner's own cash), a Rs. 7,500 UPI paid to the supervisor's own name | Gemini was told cash to anyone not on the team is an expense; no case for the sender's own cash; the UPI path never compared the payee with the sender | Gemini decides: cash to a supervisor/munshi (on the team or not) and the sender's own cash are cash handed over (new `self` field). Subcontractors and dealers already in OCTO are paid as before. OCTO then asks before saving: not on team → [💸 Kharcha tha] [👷 Advance tha]; owner's own cash → [Kharcha tha] [💼 Sirf cash tha]; supervisor → [Kharcha tha] [📥 Mujhe mila] (adds to their site cash). A UPI to the sender's own name asks [📥 Mujhe mila] [💸 Maine pay kiya]. The keyword fallback (Gemini down) accepts typos ("diay", "dia", "suprvisor", "leke aya") | 630056e | Watching |
| F11 | 31 Dec | Bansilal · Brins Infra | Asked to stop messages ("Age se massage mat karna"); there was no opt-out, so prompts and templates kept going | Feature missing | STOP, "message band karo", "msg mat bhejo" and typos turn off every business-initiated message for that number (prompts, nudges, reports, templates); replies to their own messages still go. START turns them back on. Vaguer wording that Gemini reads as STOP_MESSAGES asks Yes/No first. "auto-pay band karo" still stops auto-pay, not messages. Bansilal opted out by a one-off script on 2 Jan | ab2c71c | Watching |
| F12 | 1 Jan | Akr Long · Aakar | Asked 7 times for a PDF of yesterday's material and expenses; got the same one-line balance every time | Supervisors had no PDF | "report", "pdf bhejo" or "kal ka pdf" from a supervisor now sends a Site Report PDF of their own sites: every expense with time, material, progress and their own cash; no pending UPI or private alerts. "kal" gives yesterday (owners too) | ab2c71c | Watching |
| F13 | 2 Jan | Admin (own test) | "do din pehle ka pdf chahiye" got today's summary, not 31 Dec's | F12 only knew "kal" / yesterday | Gemini now returns the date asked for (reportDate); a typo-tolerant fallback reads "do din pehle", "parso", "3 days ago", "31 dec", "30/12", "30 tarikh". Future or over 92 days old → today. The summary text says "Kharcha" instead of "Aaj ka kharcha", so an earlier day reads right | not committed | Watching |

## Open

| # | Found | Who | What went wrong | Likely cause | Idea to fix | Priority |
|---|---|---|---|---|---|---|
| O3 | 1 Jan | Bansilal · Brins Infra | An album of 25 photos got 25 separate "progress saved … Photo N saved" replies; asked for "2 more photos" right after "kal wali hi photo hai" (same as yesterday) | One reply per photo; the reply ignores what he just said | Group a burst into one reply ("25 photos saved"); don't ask for more once photos are in | Medium |
| O4 | 31 Dec | Akr Long · Aakar | Rs. 500 fuel saved twice: UPI to Baghel Filling Station and a cash "Fuel 500" from a photo. It doubles once Vedprakash tags the UPI | No check between a UPI payment and a cash expense with the same amount | When tagging a UPI, warn if a cash expense with the same amount and site exists that day | Medium |
| O5 | 31 Dec | Akr Long · Aakar | Possible double material: "2 bag Fine powder" and "2 Bag Line Powder" from the same dealer a minute apart | Two photos of one challan read as two deliveries | Check with the customer; same-dealer same-qty within minutes → ask | Low |
| O6 | 31 Dec | Akr Long · Aakar | "10 Ltr Diesel issue" rejected with "Amount samajh nahi aaya" | Diesel issued from stock has litres, no rupees | Treat "X ltr diesel issue" as a stock issue, not an expense | Medium |
| O7 | 31 Dec | Bijay · RR Realty | One number added as both Supervisor and Dealer, named "Supervisor"; gets every site prompt twice | Add-person allowed the same phone in two roles; name not asked | One prompt per phone; ask the name when it looks like a role | Medium |
| O8 | 31 Dec | Bansilal · Brins Infra | "Amount badlo" changed 3,100 to 3,100 | The new amount wasn't read from the message | Ask for the new amount when it's missing or the same | Medium |
| O9 | 31 Dec | Navdeep · Tech Sphere | Site photos treated as attendance; "Satish" listed 3 times | Photo-kind guess; names not de-duplicated | De-dupe names per day; ask when the photo kind is unclear | Medium |
| O11 | 31 Dec | Inactive customers | 3–4 templates a day to people who never reply | Prompts and nudges go out regardless of activity | Fewer nudges after N days of silence | Medium |
| O12 | 31 Dec | Pratibha | "Malik summary dedo" got "Samajh nahi aaya" | No intent for asking for the summary | Map "summary dedo / report bhejo" to the owner summary | Medium |
| O13 | 31 Dec | Harshit · Marbella | Language chosen during signup not kept | Signup didn't save the language choice | Save it on the account when the account is made | Low |
| O14 | 31 Dec | Harshit · Marbella | Dashboard link expired after ~38 minutes | Short link lifetime | Longer lifetime, or "send again" in the expired page | Low |
| O15 | 1 Jan | Bijay · RR Realty | "can we talk ?" got a generic bot reply | No hand-off to a person | Detect "call / baat karni hai" → tell the owner team and reply with a contact | Medium |
| O16 | 31 Dec | 2 website leads | Started "I want a demo", stopped at the company-name question; no follow-up | No nudge for half-finished signups | One reminder after a few hours; show on Leads | Medium |
| O17 | 31 Dec | Gaurav · Sunrise | A bare phone number "9084219317" not understood as "add this person" | No rule for a bare number | Ask "Supervisor, Thekedar ya Dealer?" with buttons | Low |
| O18 | 31 Dec | Bansilal · Brins Infra | Two Rs. 150 tea entries at 15:15 and 15:16, maybe the same payment | Unclear — only the customer knows | Ask Bansilal; Undo the 15:16 one if it's the same | Low (data) |
| O19 | 31 Dec | Admin | 3 failed admin logins (08:39, 08:40, 12:08) | Unknown — check whether it was you | If not you: rate-limit and alert | Check |
| O20 | 31 Dec | +44 number | Only Facebook/Instagram OTP messages reach the bot | A business number receiving OTPs | Hide from Conversations | Low |
| O21 | 1 Jan | Dev | The keyword fallback (Gemini down) only matches an engineer saved with a one-word name: "Sunil ko 20000 diye" misses "Sunil Kumar" | fuzzyPick compares the whole message with the full name | Match on the first name too | Low |
| O22 | 1 Jan | Dev (e2e test) | "aaj 5 trolley gitti laga" is logged as used, but the reply still says "bacha 40 trolley" instead of 35 | Not looked into; the stock code was not changed by F10 | Check how the stock balance counts same-day use | Medium |
| O23 | 1 Jan | Admin | Who sent STOP is not shown anywhere in the admin | F11 keeps it only in the conversation state | Show "🔕 Opted out" in Conversations and Directory | Low |
| O24 | 2 Jan | Admin (own test, Moglix Ltd) | A supervisor named "7007949890" (a phone number as the name) shows "cash bacha Rs. -500" in the summary | Added without a name; spent more than given | Ask for the name when a person is added by number only (same as O7); negative cash is real data | Low |

Existing wrong entries from F10 (Harshit Rs. 5,000 on 31 Dec, Ram Rs. 5,000 on 31 Dec) are still saved; fix only with the customer's OK.
