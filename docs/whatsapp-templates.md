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
