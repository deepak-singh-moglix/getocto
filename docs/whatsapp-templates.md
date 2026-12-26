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
3. Set **Language** to *Hindi* (`hi`).
4. **Name**: exactly as listed below. The code sends it by name.
5. **Body**: paste the body. `{{1}}`, `{{2}}`… are filled in by OCTO in the order listed. Meta
   asks for a sample value for each one: use the examples.
6. **Buttons**: add *Quick reply* buttons with the titles shown. OCTO attaches its own payload
   to each button when sending, so the titles only need to match.
7. **Header**: only where the table says *image* or *document*. OCTO uploads the media when
   it sends.

Approval usually takes minutes to a few hours.

Parameters may not contain line breaks. OCTO turns line breaks into ` · ` before sending.

## Templates

| Name | Header | Body | Params (example) | Quick-reply buttons | Sent when |
|---|---|---|---|---|---|
| `octo_welcome_supervisor` | – | 🙏 Namaste {{1}}! {{2}} ({{3}}) ne aapko OCTO par {{4}} site ke liye add kiya hai. Kharcha, maal aur kaam ki update yahin WhatsApp par bhejein. | Sunil · Deepak · Singh Builders · Jhatikara | Kaise use karein | Owner maps a contact as Supervisor (Flow 1) |
| `octo_welcome_trade` | – | 🙏 Namaste {{1}}! {{2}} ({{3}}) ne aapko OCTO par {{4}} ke roop mein add kiya hai. Kaam ki photo, naap aur payment request yahin bhejein. | Raju · Deepak · Singh Builders · Plumber | – | Owner maps a contact as Trade/Subcon (Flow 1) |
| `octo_welcome_dealer` | – | 🙏 Namaste {{1}}! {{2}} ({{3}}) ab OCTO par maal ka hisaab rakhte hain. Delivery aane par yahan Confirm / Dispute ka message aayega. | Rakesh Traders · Singh Builders · Deepak | – | Owner maps a contact as Material Dealer (Flow 1) |
| `octo_imprest_credit` | – | 💰 {{1}} ne {{2}} site ke liye {{3}} cash diya. Aapka site cash balance: {{4}} | Deepak · Jhatikara · ₹20,000 · ₹24,500 | – | Owner hands imprest to an engineer (Flow 2) |
| `octo_pending_upi` | – | 🧾 Aaj {{1}} UPI payment ({{2}}) ka site/head batana baaki hai. | 3 · ₹18,400 | Tag karein | 7 PM, untagged UPI payees (Flow 3) |
| `octo_delivery_confirm` | image (challan) | 📦 {{1}} – {{2}} site par delivery: {{3}} (Challan {{4}}). Kya ye sahi hai? | Singh Builders · Jhatikara · 200 bori UltraTech Cement · 4471 | ✅ Confirm · ⚠️ Dispute | Material logged against a dealer (Flow 4) |
| `octo_delivery_status` | – | {{1}} ne delivery {{3}} ki: {{2}} | Rakesh Traders · 200 bori Cement · VERIFIED | – | Dealer confirmed/disputed, tells the supervisor (Flow 4) |
| `octo_daily_progress` | – | 🏗️ {{1}} Site: Aaj ka kaam, labour count aur 2 site photos bhejein. | Jhatikara | Abhi bhejta hoon | 6 PM, each supervisor × site (Flow 5) |
| `octo_daily_summary` | document (PDF) | 📊 Malik Summary {{1}}: aaj ka kharcha {{2}}. {{3}} UPI tag baaki. PDF attached. | 12 Dec · ₹42,300 · 2 | Details dekhein | 7 PM to the owner (Flow 6) |
| `octo_owner_alert` | – | 🔒 OCTO alert: {{1}} | Duplicate parchi? Sunil ne abhi jo photo bheji (₹3,800) vo 3 Dec ki ek purani photo jaisi hai. | 🖼️ View Both Photos · ✅ Approve Anyway · 🗑️ Entry Hatao | Fraud shield, disputes (Flow 8) |
| `octo_haazri` | – | 👷 {{1}} site: 9 baje ki haazri — labour ki group photo bhejein (location on rakhein). | Jhatikara | Photo bhejta hoon | 9 AM, each supervisor × site (Flow 10) |
| `octo_indent_approval` | – | 📝 Indent #{{1}} · {{2}} site · {{3}} ne manga: {{4}}. Approve karein? | 14 · Jhatikara · Sunil · 3 trolley Ret | ✅ Approve & Send · ✏️ Edit Qty · ⏸️ Hold | Supervisor raises a material indent (Flow 12) |
| `octo_material_order` | – | 🧾 {{1}} ka order — {{2}} site ke liye: {{3}} (Indent #{{4}}). Kripya bhejein. | Singh Builders · Jhatikara · 3 trolley Ret · 14 | – | Owner approves an indent, order goes to the dealer (Flow 12) |
| `octo_indent_status` | – | 📝 Indent #{{1}}: {{2}} | 14 · Approve ho gaya, Rakesh Traders ko order bheja. | – | Indent approved / edited / on hold (Flow 12) |
| `octo_trade_verify` | image (optional) | 🔧 {{1}} ({{2}}) · {{3}} site: {{4}}. Site par check karke batayein. | Raju Plumber · Plumber · Jhatikara · 2nd floor bathroom fitting complete | ✅ Verified on Site · ❌ Galat hai | Trade sends work / payment request (Flow 13) |
| `octo_trade_payout` | – | 💸 {{1}} · {{2}} site: payment request {{3}}, site par verify ho gayi. Advance kaat ke Net Payable: {{4}}. | Raju Plumber · Jhatikara · ₹40,000 · ₹35,000 | 💸 Pay · ⏸️ Baad mein | Supervisor verified a trade payout (Flow 13) |
| `octo_trade_status` | – | 🔧 OCTO update: {{1}} | Sunil ne site par verify kiya. Payment request Malik ke paas hai. | – | Trade's job verified / rejected / paid (Flow 13) |
| `octo_transfer_incoming` | – | 🚚 {{1}} se maal aa raha hai: {{2}} → {{3}} site. Bheja: {{4}}. Pahunchne par batayein. | Jhatikara · 40 bori Cement · Sector 57 · Sunil | ✅ Received · ⚠️ Kam aaya | Inter-site transfer logged (Flow 14) |
| `octo_transfer_status` | – | 🚚 OCTO transfer update: {{1}} | Received: 40 bori Cement · Jhatikara → Sector 57 (Vikas) | – | Transfer received / short (Flow 14) |
| `octo_rental_nudge` | – | ⏱️ Kiraya chal raha hai: {{1}} = {{2}} days, {{3}} accrued · {{4}} site. Kaam khatam ho to wapas karein. | 120 Shuttering Plate · 24 · ₹14,400 · Jhatikara | ✅ Return ho gaya | Monday 10 AM, each open rental (Flow 14) |
| `octo_wage_sheet` | – | 👷 {{1}} site ki hafta sheet ({{2}}): {{3}} | Jhatikara · 13 – 19 Dec · kul Rs. 18,400, approve karein | ✅ Approve · 💸 Maine de diya (owner) / 💸 Sab ko diye (supervisor) | Pay day 5 PM to the owner; owner approves → supervisors; supervisor pays → owner (Flow 10b) |
| `octo_billing` | – | 💳 OCTO subscription: {{1}} | Aapka OCTO free trial 3 din mein khatam ho raha hai. Auto-pay yahan set karein: https://rzp.io/i/abc | – | 8 AM and 7 PM: trial / free period ending, payment due, access turned read-only (billing) |
| `octo_pdf_share` | – | 📄 {{1}} shared "{{2}}" with you on OCTO: {{3}} | Sharma Builders · Malik Summary · 25 Dec 2026 · https://octo.example/api/s/abc | – | Owner taps [📤 Share PDF] on the summary, or sends an invoice from the billing page; each person gets their own link and opens are counted |
| `octo_budget_alert` | – | 💰 OCTO budget alert, {{1}} site: {{2}} | Jhatikara · Total budget 85% use ho gaya: Rs. 42,50,000 / Rs. 50,00,000, Rs. 7,50,000 bacha. Is speed (Rs. 85,000/din) se baaki budget ~9 din mein khatam (22 Dec 2026). | 📊 Budget dekho | A site's spend crosses 80% or 100% of a budget the owner set |
| `octo_new_lead` | – | 🆕 Website demo request: {{1}} · {{2}} · Sites: {{3}}. Call them back today. | Ramesh, Shiv Infra, Jaipur · +91 98765 43210 · 3–5 | – | Someone fills the website's “Book a demo” form (to LEADS_NOTIFY_PHONE) |
| `octo_login_otp` | – | *Authentication* category, language English: Meta's standard "{{1}} is your verification code" body with a Copy code button. | 482913 | Copy code | Dashboard login by code (Flow 7) |

`octo_login_otp` is the one exception to "Utility": create it under **Authentication**.

The client RA bill (Flow 9) and the dashboard magic link (Flow 7) are replies to the owner's
own message, so they go out inside the 24-hour window and need no template.
