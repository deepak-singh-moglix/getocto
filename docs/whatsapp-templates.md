# WhatsApp message templates for OCTO

WhatsApp only lets a business start a conversation with **pre-approved templates**. A
conversation counts as started when the person has not messaged OCTO in the last 24 hours.
Examples are the 6 PM progress prompt, the 7 PM Malik Summary, a dealer's delivery confirm and
a fraud alert.

Inside the 24h window, OCTO sends the normal free-form message with buttons instead.
`MessagingService.sendProactive` picks the right one automatically. Until a template is
approved, messages outside the window fail with Meta error `132001`. The message log shows
`status: failed`.

## How to submit

1. Open **WhatsApp Manager**, then **Message templates**, then **Create template**.
2. Set **Category** to *Utility* for every template below.
3. Set **Language** to *Hindi* (`hi`). The exceptions are `octo_pdf_share`, `octo_new_lead`
   and `octo_login_otp`: those are *English* (`en`). The language must match the code.
4. **Name**: exactly as listed below. The code sends it by name.
5. **Body**: paste the body. `{{1}}`, `{{2}}`… are filled in by OCTO in the order listed. Meta
   asks for a sample value for each one: use the examples.
6. **Buttons**: add *Quick reply* buttons with the titles shown. OCTO attaches its own payload
   to each button when sending, so the titles only need to match. Meta drops emoji from button
   titles, so they are plain text.
7. **Header**: only where the table says *image* or *document*. OCTO uploads the media when
   it sends.

Approval usually takes minutes to a few hours.

**Keeping code and Meta in step.** `apps/api/src/channels/whatsapp/templates.ts` lists every
approved template (language, number of params and buttons, header). The WhatsApp adapter refuses
a send that does not match, with the reason, instead of letting Meta reject it. The unit test
`whatsapp-templates.test.ts` checks that list against this table and against every template the
code sends. Change a template here, in `templates.ts` and in WhatsApp Manager together.

**Image header without a photo.** `octo_delivery_confirm` and `octo_trade_verify` have an image
header, which Meta requires on every send. When there is no photo, OCTO sends a teal
"Photo nahi bheji gayi" card instead.

**Failed sends.** A send Meta refuses, and a message Meta later reports as failed (delivery
receipt), are marked failed with Meta's reason. The admin console lists them under *Failed
sends*, with the common Meta error codes in plain words.

Parameters may not contain line breaks. OCTO turns line breaks into ` · ` before sending.

In the table, ` ⏎ ` in a body is an empty line (two line breaks) in the template.

**Wording rules Meta enforces** (found while submitting):

- A body may not start or end with a variable, and needs enough fixed text around its
  variables.
- Meta's category check flags a Utility body that reads like promotion or a generic "update".
  Say what the message is about (a payment request, a delivery, an account entry), and end on a
  plain line like "Ye aapke account ki jaankari hai."
- A body that asks someone to "verify" can be flagged as Authentication: use other words.

## Status (28 Dec 2026)

All 25 templates of the first batch are approved (*Active*). `octo_login_otp` is not submitted: until it
is approved, the dashboard login code and the admin "Delete a number" code reach a number only inside its
24-hour chat window (the number messages OCTO first).

- **Approved as Marketing:** `octo_delivery_status`, `octo_welcome_dealer`,
  `octo_welcome_supervisor`. They send, at the Marketing price, and people can turn marketing
  messages off. Utility versions under new names were submitted on 28 Dec 2026 (below). Once
  they are approved, the code switches to them and these three move out of the table.
- **In review:** `octo_setup_step` (submitted 27 Dec 2026), and the three Utility versions:

  | Name | Replaces | Body | Example values | Buttons |
  | --- | --- | --- | --- | --- |
  | `octo_delivery_confirmed` | `octo_delivery_status` | ✅ Delivery record: {{1}} ne {{2}} ki delivery confirm ki hai ({{3}} site). ⏎ Ye aapke site order ki jaankari hai. | Rakesh Traders · 200 bori UltraTech Cement · Jhatikara | – |
  | `octo_dealer_added` | `octo_welcome_dealer` | 🙏 Namaste {{1}}! {{2}} ({{3}}) ne aapko apne material supplier ke roop mein OCTO account mein joda hai. ⏎ Aapki har delivery ka record isi number par aayega, Confirm / Dispute ke liye. ⏎ Ye aapke account ki jaankari hai. | Rakesh Traders · Singh Builders · Deepak | – |
  | `octo_supervisor_added` | `octo_welcome_supervisor` | 👷 Namaste {{1}}! {{2}} ({{3}}) ne aapko {{4}} site ke supervisor ke roop mein OCTO account mein joda hai. ⏎ Is site ka kharcha aur maal ab isi number se record hoga. ⏎ Ye aapke account ki jaankari hai. | Sunil · Deepak · Singh Builders · Jhatikara | Kaise use karein |

  `octo_delivery_confirmed` takes the site as {{3}}, where `octo_delivery_status` took the raw
  status code ("VERIFIED"), which the supervisor saw as is.
- **Not submitted:** `octo_login_otp`. Meta answers "This WhatsApp business account doesn't have
  permission to create message template" for the Authentication category. It needs Meta
  Business Verification first. Until then, dashboard login codes only reach people who
  messaged OCTO in the last 24 hours.

## Templates

| Name | Header | Body | Params (example) | Quick-reply buttons | Sent when |
|---|---|---|---|---|---|
| `octo_welcome_supervisor` | – | 🙏 Namaste {{1}}! {{2}} ({{3}}) ne aapko OCTO par {{4}} site ke liye add kiya hai. Kharcha, maal aur kaam ki update yahin WhatsApp par bhejein. | Sunil · Deepak · Singh Builders · Jhatikara | Kaise use karein | Owner maps a contact as Supervisor (Flow 1) |
| `octo_welcome_trade` | – | 🙏 Namaste {{1}}! {{2}} ({{3}}) ne aapko OCTO par {{4}} ke roop mein add kiya hai. Kaam ki photo, naap aur payment request yahin bhejein. | Raju · Deepak · Singh Builders · Plumber | – | Owner maps a contact as Trade/Subcon (Flow 1) |
| `octo_welcome_dealer` | – | 🙏 Namaste {{1}}! {{2}} ({{3}}) ab OCTO par maal ka hisaab rakhte hain. Delivery aane par yahan Confirm / Dispute ka message aayega. | Rakesh Traders · Singh Builders · Deepak | – | Owner maps a contact as Material Dealer (Flow 1) |
| `octo_imprest_credit` | – | 💰 {{1}} ne {{2}} site ke liye {{3}} cash diya. Aapka site cash balance: {{4}}. Kharche ki entry isi chat mein bhejte rahein. | Deepak · Jhatikara · ₹20,000 · ₹24,500 | – | Owner hands imprest to an engineer (Flow 2) |
| `octo_pending_upi` | – | 🧾 Aaj {{1}} UPI payment ({{2}}) ka site/head batana baaki hai. Neeche button dabakar tag karein. | 3 · ₹18,400 | Tag karein | 7 PM, untagged UPI payees (Flow 3) |
| `octo_delivery_confirm` | image (challan) | 📦 Delivery record: {{1}} ne {{2}} site par delivery di: {{3}} (Challan {{4}}). Kya ye sahi hai? Neeche button se batayein. | Singh Builders · Jhatikara · 200 bori UltraTech Cement · 4471 | Confirm Delivery · Dispute / Wrong Qty | Material logged against a dealer (Flow 4) |
| `octo_delivery_status` | – | 📦 Delivery update: {{1}} ne {{2}} ki delivery {{3}} ki hai. Ye aapke site order ki jaankari hai. | Rakesh Traders · 200 bori Cement · VERIFIED | – | Dealer confirmed/disputed, tells the supervisor (Flow 4) |
| `octo_daily_progress` | – | 🏗️ {{1}} Site: Aaj ka kaam, labour count aur 2 site photos bhejein. | Jhatikara | Abhi bhejta hoon | 6 PM, each supervisor × site (Flow 5) |
| `octo_daily_summary` | document (PDF) | 📊 Malik Summary {{1}}: aaj ka site kharcha {{2}}. {{3}} UPI payment ka tag baaki hai. Poori report PDF mein attached hai. | 12 Dec · ₹42,300 · 2 | Details dekhein | 7 PM to the owner (Flow 6) |
| `octo_owner_alert` | – | 🔒 OCTO entry check: ⏎ {{1}} ⏎ Ye aapke account ki ek entry ki jaankari hai. Neeche button se jawab dein ya OCTO dashboard par dekhein. | Duplicate parchi? Sunil ne abhi jo photo bheji (₹3,800) vo 3 Dec ki ek purani photo jaisi hai. | View Both Photos · Approve Anyway · Entry Hatao | Fraud shield, disputes (Flow 8) |
| `octo_haazri` | – | 👷 {{1}} site: 9 baje ki haazri — labour ki group photo bhejein (location on rakhein). | Jhatikara | Photo bhejta hoon | 9 AM, each supervisor × site (Flow 10) |
| `octo_indent_approval` | – | 📝 Material indent #{{1}} ({{2}} site): {{3}} ne {{4}} manga hai. Ye aapki site ke order ki request hai, neeche button se jawab dein. | 14 · Jhatikara · Sunil · 3 trolley Ret | Approve & Send · Edit Qty · Hold | Supervisor raises a material indent (Flow 12) |
| `octo_material_order` | – | 📦 Naya material order {{1}} se, {{2}} site ke liye: {{3}} (Indent #{{4}}). Delivery ki jaankari isi chat mein bhejein. | Singh Builders · Jhatikara · 3 trolley Ret · 14 | – | Owner approves an indent, order goes to the dealer (Flow 12) |
| `octo_indent_status` | – | 📝 Aapke material indent #{{1}} ka update: {{2}}. Poori jaankari OCTO dashboard par dekhein. | 14 · Approve ho gaya, Rakesh Traders ko order bheja. | – | Indent approved / edited / on hold (Flow 12) |
| `octo_trade_verify` | image | 🔧 Site kaam ka record: {{1}} ({{2}}) ne {{3}} site par ye kaam pura bataya: {{4}}. Site par dekh kar neeche button se jawab dein. | Raju Plumber · Plumber · Jhatikara · 2nd floor bathroom fitting complete | Verified on Site · Galat hai | Trade sends work / payment request (Flow 13) |
| `octo_trade_payout` | – | 💸 Payment request: {{1}} · {{2}} site ka bill {{3}}, site par verify ho gaya. Advance kaat ke Net Payable: {{4}}. Neeche button se jawab dein. | Raju Plumber · Jhatikara · ₹40,000 · ₹35,000 | Pay · Baad mein | Supervisor verified a trade payout (Flow 13) |
| `octo_trade_status` | – | 🔧 Aapki payment request ka status badla hai: ⏎ {{1}} ⏎ Is request ki poori jaankari OCTO par hai. | Sunil ne site par verify kiya. Payment request Malik ke paas hai. | – | Trade's job verified / rejected / paid (Flow 13) |
| `octo_transfer_incoming` | – | 🚚 Site transfer: {{1}} site se maal bheja gaya hai: {{2}} → {{3}} site. Bhejne wale: {{4}}. Maal pahunchne par neeche button se batayein. | Jhatikara · 40 bori Cement · Sector 57 · Sunil | Received · Kam aaya | Inter-site transfer logged (Flow 14) |
| `octo_transfer_status` | – | 🚚 Aapke site transfer ka status badla hai: ⏎ {{1}} ⏎ Is transfer ki poori jaankari OCTO par hai. | Received: 40 bori Cement · Jhatikara → Sector 57 (Vikas) | – | Transfer received / short (Flow 14) |
| `octo_rental_nudge` | – | ⏱️ Rental record: {{1}} ka kiraya {{2}} din se chal raha hai, ab tak {{3}} ({{4}} site). Saamaan wapas karne par neeche button dabayein. | 120 Shuttering Plate · 24 · ₹14,400 · Jhatikara | Return ho gaya | Monday 10 AM, each open rental (Flow 14) |
| `octo_wage_sheet` | – | 👷 {{1}} site ki hafta wage sheet ({{2}}): ⏎ {{3}} ⏎ Neeche button se jawab dein. | Jhatikara · 13 – 19 Dec · kul Rs. 18,400, approve karein | Approve · Payment ho gaya | Pay day 5 PM to the owner; owner approves → supervisors; supervisor pays → owner (Flow 10b) |
| `octo_billing` | – | 💳 Aapke OCTO account ka subscription update: ⏎ {{1}} ⏎ Ye aapke account ki jaankari hai. Koi sawaal ho to isi chat mein reply karein. | Aapka OCTO free trial 3 din mein khatam ho raha hai. Auto-pay yahan set karein: https://rzp.io/i/abc | – | 8 AM and 7 PM: trial / free period ending, payment due, access turned read-only (billing) |
| `octo_pdf_share` | – | 📄 Document from {{1}}: "{{2}}" has been shared with your OCTO account. ⏎ View it here: {{3}} ⏎ This is a private link for your account. | Sharma Builders · Malik Summary · 25 Dec 2026 · https://octo.example/api/s/abc | – | Owner taps [📤 Share PDF] on the summary, or sends an invoice from the billing page; each person gets their own link and opens are counted |
| `octo_budget_alert` | – | 💰 Site budget alert, {{1}} site: ⏎ {{2}} ⏎ Ye aapki site ke kharche ki jaankari hai. Budget OCTO par dekhein. | Jhatikara · Total budget 85% use ho gaya: Rs. 42,50,000 / Rs. 50,00,000, Rs. 7,50,000 bacha. Is speed (Rs. 85,000/din) se baaki budget ~9 din mein khatam (22 Dec 2026). | Budget dekho | A site's spend crosses 80% or 100% of a budget the owner set |
| `octo_new_lead` | – | 🆕 New demo request on the OCTO website: {{1}}, phone {{2}}, sites: {{3}}. Please call them back today. | Ramesh, Shiv Infra, Jaipur · +91 98765 43210 · 3–5 | – | Someone fills the website's “Book a demo” form (to LEADS_NOTIFY_PHONE) |
| `octo_setup_step` | – | ⚙️ Aapka OCTO account setup {{1}} poora hua hai. ⏎ {{2}} ⏎ Koi sawaal ho to isi chat mein reply karein. | 2/4 · 🎙️ *Agla step: pehla kharcha likhein* · Voice note bolo ya likho: "Aaj 5 beldar aaye 3000, 800 ka diesel". | – | 11 AM in a new owner's first week, while a setup step (site, team, first expense, first delivery) is left |
| `octo_login_otp` | – | *Authentication* category, language English: Meta's standard "{{1}} is your verification code" body with a Copy code button. | 482913 | Copy code | Dashboard login by code (Flow 7) |

`octo_login_otp` is the one exception to "Utility": create it under **Authentication**.

The client RA bill (Flow 9) and the dashboard magic link (Flow 7) are replies to the owner's
own message, so they go out inside the 24-hour window and need no template.
