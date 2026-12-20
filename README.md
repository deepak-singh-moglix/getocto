# OCTO — WhatsApp-first AI site ledger

MVP for small and mid-size civil contractors. Engineers send Hinglish voice notes, kachchi-parchi photos,
UPI screenshots and challans; OCTO keeps site cash, materials, progress and the 7 PM "Malik Summary".

For now everyone chats through a **WhatsApp-style web simulator**. The bot core is channel-agnostic, so moving to
WhatsApp Cloud API means turning on an adapter that is already written. The flows do not change.

```
apps/
  api/   NestJS 12 + MongoDB (Mongoose). Bot core, flows, scheduler, channels.
  web/   Angular 22: the WhatsApp-style simulator and control room.
```

It runs as **one process**: Nest serves the built Angular app at `/` and the API at `/api`.

## Run

Needs Node 22+ and MongoDB on `mongodb://127.0.0.1:27017`.

```bash
npm install
cp .env.example .env            # set LLM_API_KEY for the LLM gateway
npm run build && npm start      # single process → http://localhost:3000
```

Development (hot reload: Nest watch on :3000 + Angular dev server on :4200 with an /api proxy):

```bash
npm run dev                     # open http://localhost:4200
```

**Tests.** Fast, no database or server (about 20 seconds): unit tests (`apps/api/test/unit/*.test.ts`,
Node's built-in runner: money, IST dates, report periods, the offline message reader, AI cost, log
redaction, the company guard), the delivery-phrasing rules and chat routing:

```bash
npm test
```

Integration suites (each starts its own server against a local MongoDB; AI audit, S3 media, company
isolation, settings check): `npm run test:integration -w @octo/api`. New pure logic gets a unit test
next to the others; a whole chat flow gets an e2e case.

Before you push, format the code (Prettier, one config for the API, web and shared package in
`.prettierrc.json`; `npm run format:check` only reports):

```bash
npm run format
```

End-to-end check of every flow over HTTP. It **wipes the configured DB** via `/api/dev/seed`, so point it at a test instance:

```bash
API=http://localhost:3000 npm run test:e2e
```

The AI spend audit has its own self-contained check (fake Gemini and gateway, its own server on :3101, local Mongo DB `octo_llmtest`); build first:

```bash
npm run build -w @octo/api && npm run test:llm-audit -w @octo/api
```

Media in S3 (fake S3 server, own server on :3102, DB `octo_s3test`): `npm run test:media-s3 -w @octo/api`.

Chat routing (every intent, button and reply has exactly one handler; no database): `npm run test:routes -w @octo/api`.

Company isolation (two companies; forged buttons with the other's ids change nothing; own server on :3103,
DB `octo_tenancytest`): `npm run test:tenancy -w @octo/api`.

Settings check (bad values stop the server; a typo in `.env` names the real setting):
`npm run test:config -w @octo/api`.

**API ↔ web contract:** every JSON response has one type in `packages/shared` (`@octo/shared`, types
only, nothing to build). The API states it on the handler (`Promise<Wire<Overview>>`; `Wire` lets ids and
dates still be ObjectId/Date before JSON makes them strings) and the web app reads the same type. Rename
or drop a field and both apps fail to compile until they agree. Check the shared files themselves:
`npm run check -w @octo/shared`.

**Settings rule:** every setting is read in `apps/api/src/config.ts` and nowhere else; code uses
`config.x` (typed). A new setting goes there, with its default, and in `.env.example`. Check a `.env`
without starting OCTO: `node apps/api/dist/config.js` (the deploy script does this before restarting).

**Company data rule:** every query on a collection that belongs to a company must filter by `companyId`
(or, for an aggregate, in its first `$match`). A query that reads across companies on purpose (platform
admin, scheduler, "who is this phone number") says so with `.setOptions(ANY_COMPANY)` /
`.option(ANY_COMPANY)` from `core/tenancy.ts`. Anything else is refused in dev and tests and logged
(`… without companyId (file:line)`) in production. Leads and AI-call records are platform data and are
not scoped.

**Adding a chat feature:** write a flow in `apps/api/src/flows/` that `implements FlowHandler` and declares
its `routes()` (intents, buttons, replies), then add the class to `FLOW_HANDLER_CLASSES` in
`app.module.ts`. The router finds it through `FlowRegistry`; two flows claiming the same key stop the
server at startup.

## Two apps

| URL | Who | What |
|---|---|---|
| `/` (features, pricing, FAQ, blog, `for/…`, contact) | Public | Marketing website, pre-rendered at build time for search engines (titles, canonical, Open Graph, JSON-LD, `/sitemap.xml`, `/robots.txt`). The demo form saves to **Website leads** in the admin console. Set `PUBLIC_URL`, `SITE_WHATSAPP`, `LEADS_NOTIFY_PHONE` in `.env`. |
| `/login` → `/chat` | Owners, supervisors, dealers | Log in with a phone number, then a simple WhatsApp-style 1:1 chat with OCTO: text, buttons, lists, photos, voice notes, PDFs. **No OTP yet** (it's a test simulator). A new number starts owner sign-up. |
| `/admin/login` → `/admin` | You | Username + password from `.env` (`ADMIN_USERNAME` / `ADMIN_PASSWORD`). All conversations (read-only), the control room (Seed demo, Reset, run 6 PM / 7 PM jobs, close a 24h window) and live Today / Ledger / UPI / Material views. **Open chat as…** opens that person's chat in a new tab. |

User sessions are stored per browser tab, so you can be the owner in one tab and a supervisor in another.
The server enforces scope: a user can only send as, read, stream and download media for their own number.
`/api/admin/*` needs the admin token.

Quick test: log in to admin → **Seed demo** → open Harshit (owner), Sunil (supervisor) and Rakesh Traders (dealer)
in three tabs → follow "Try this script" in the control room. Turn on 🧠 in the admin view to see how each message was understood.

**AI.** OCTO understands messages through the LLM gateway (`LLM_BASE_URL`, default `https://os.vanikedge.ai/gateway/v1`,
model `qwen3.8-27b-fp8`, thinking disabled). It reads text and voice transcripts; it reads photos only with `LLM_VISION=true`.
Without `LLM_API_KEY`, or when a gateway call fails, a rule-based Hinglish reader handles typed text plus the browser's speech
transcript for voice notes. Images then need a caption; the sample images fill one in for you.

**AI spend audit.** Every model call (gateway or Gemini, including failed ones and fallbacks) is saved in the
`llm_calls` collection: who it was for (company, site, user, message), the prompt, the answer, input/output/thinking
tokens (audio counted apart, as Gemini bills it higher), cost in USD and ₹ with the prices used, and the raw request and
response (media and the system prompt left out). Each distinct system prompt is stored once in `llm_prompts`. Raw bodies
are cleared after 180 days; tokens and cost are kept. Prices come from `LLM_PRICE_*` in `.env`. See **Admin → AI usage**.

## Flows (from the MVP plan)

| Flow | What happens |
|---|---|
| **A. Imprest + expenses** | "Sunil ko 20000 diye Jhatikara ke liye" credits Sunil's Jhatikara wallet. "Aaj 5 beldar aaye 3000, aur 800 ka JCB diesel" saves Labour 3000 + Fuel 800 and replies with the remaining site cash. A blurry parchi (OCR < 0.75) gets "Parchi blur hai…". Also supports Undo, "3000 nahi 3500 tha", default-to-last-site with a **Switch Site** button, and a site picker for multi-site engineers. |
| **A.3 UPI screenshots** | The reader extracts amount, payee, UPI id, UTR and time. A known payee is auto-tagged. An unknown one is parked as `PENDING_TAG`, and at 7 PM the owner gets a 4-option list (Material / Labour / Diesel-Petty / Personal-Ignore), then a site and an optional label. The payee is remembered for good, and their other pending payments are tagged too. Duplicate UTRs are refused and reported privately to the owner. |
| **B. Material + dealer** | "200 bori UltraTech cement aaya Rakesh Traders se" + challan creates a `PENDING_DEALER` receipt. The dealer gets the challan with **Confirm Delivery / Dispute**, no signup. Confirm marks it `VERIFIED`. Dispute alerts the owner and collects the dealer's note. If the dealer is unknown, OCTO asks for their number. |
| **C. 6 PM progress** | A utility template goes to each supervisor × site. The reply ("plaster 400 sqft complete, 8 mistri 12 beldar") plus 2 photos goes into Daily Progress. |
| **D. 7 PM Malik Summary** | WhatsApp text plus a 1-page branded PDF covering site-wise cash/UPI spend, imprest per engineer, materials confirmed/pending/disputed, progress and labour, and untagged UPI. Also sent whenever the owner types "Report" or "Hisaab". |
| **Hafta sheet** | Every worker on a site for the wage week (7 days ending on the pay day, Saturday by default, changeable in the portal): haazri days × daily rate − kharchi advances − hafta already paid. An advance bigger than the wages carries into the next week. At 5 PM on pay day the owner gets each site's sheet on WhatsApp with **Approve** / **Maine de diya**. Approving sends it to the site's supervisors, who pay everyone in one tap from site cash (one Undo); the owner is told. "hafta sheet", "sabka hafta" or "Jhatikara hafta" shows it any time; "Raju mistri hafta" still gives one worker. Also on the portal's site page, Labour tab. |
| **Site budgets** | The owner sets a budget for the whole project, as a total and/or per head: "Jhatikara ka budget 50 lakh", "Jhatikara cement budget 8 lakh", "material budget hatao", or the Budget card on the portal's site page. "budget kitna bacha" shows spent vs budget for every site. When spend crosses 80% and again at 100%, the owner gets one WhatsApp alert each, with a run-out date at the last 30 days' speed (shown once a site has a week of spend). An undo that brings spend back under re-arms the alert. Spend counts saved expenses only, the same as the portal, so unpaid dealer bills are not in it. |
| **Stock register** | A photo of a handwritten stock register page (date, received, issue, balance) is read line by line. OCTO checks every written balance against the line before it, then shows the page as a table with the mismatches, what saving will change and the stock after. Nothing is saved until **Sahi hai, save**; **Line badlo** fixes any number with one tap and one typed number. If the page's last balance differs from OCTO's count, the user picks which is right (the register's wins as an adjustment). Days already in OCTO with the same use and deliveries already logged are skipped. Use on other days is replaced by the page, and **Undo** brings it back. Deliveries on the page ask for their dealer with a picker and then go to the dealer like a challan. Stock = latest opening + deliveries + transfers in − transfers out − use. "aaj 50 bori cement laga" logs use; "cement kitna bacha" or "stock" shows the stock with days left at the last two weeks' rate. |
| **Silent checks** | Recycled parchi photos (dHash), re-used UTRs, and unit-rate spikes over 25% versus recent entries. Only the owner sees these. |

New numbers onboard themselves as owners (company name → owner name → first site). Owners add people with
`add site …`, `add supervisor <name> <phone> <site>` and `add dealer <name> <phone>`.

## Deploy

Step-by-step for EC2 / Lightsail / any Ubuntu VPS: [`docs/deploy.md`](docs/deploy.md). Server files (systemd unit, Caddy HTTPS, setup and update scripts) are in [`deploy/`](deploy/).

## UI rules

Every screen must be responsive (phone 360px, tablet 768px, laptop 1024px, desktop). The full checklist and the overflow check live in [`.claude/skills/octo-ui/SKILL.md`](.claude/skills/octo-ui/SKILL.md).

## Architecture

```
Channel adapter ──► RouterService.accept()  (dedupe on provider msg id, store media, log, 24h window)
 (web | whatsapp)        │  per-phone ordered queue
                         ▼
                 resolve actor (owner / supervisor / dealer / unknown)
                 button/list reply → deterministic handler   (ids carry their context, no AI)
                 pending question (awaiting state)            (site pick, dealer phone, payee label…)
                 AiService.interpret() → intent → Flow
                         ▼
     ExpenseFlow · UpiFlow · MaterialFlow · ProgressFlow · ReportFlow · AdminFlow
                         ▼
 MessagingService.send / sendProactive  (free-form inside 24h, else approved template) ──► adapter
```

- **Ledger** (`LedgerEntry`) is append-only. Every action writes a *group* of entries. Undo, corrections and site moves mark the old group `REVERSED` and write a new one, so nothing is edited in place and history stays auditable.
- **Wallet balance** = active IMPREST − active CASH expenses, per engineer × site. UPI spend is bank money, so it never touches a wallet.
- **Media** is stored on local disk (`MEDIA_DIR`). `MediaService` is the only place that touches storage; swap it for S3/R2 there.
- **Scheduler** runs at 18:00 and 19:00 `Asia/Kolkata` via `@nestjs/schedule` (`SCHEDULER_ENABLED=false` turns it off).

### Layers: controller → service → serviceImpl → repository

Every HTTP endpoint and every database access follows the same four layers:

| Layer | File | Does | Never |
|---|---|---|---|
| Controller | `leads/leads.controller.ts` | Reads the request (params, body, session) and calls one service method. | Business rules, database code. |
| Service | `leads/leads.service.ts` | An `abstract class`: the interface the controller depends on, with the DTO types from `@octo/shared`. | Code. |
| ServiceImpl | `leads/leads.service.impl.ts` | The logic. `implements LeadsService`. | Mongoose models (use repositories). |
| Repository | `repositories/lead.repository.ts` | The only place a Mongoose model is injected. One per collection, on `BaseRepository`. | Business rules. |

Wire a new service in `app.module.ts` with `{ provide: LeadsService, useClass: LeadsServiceImpl }`. Callers inject `LeadsService`, so an implementation can be swapped or mocked without touching them.

Callers never write a Mongo filter. Every read and update is a named method on the collection's repository, written with `this.model`: `siteRepo.activeOf(companyId)`, `entries.search(companyId, { kind: 'EXPENSE', siteIds, from, to })`, `sheets.claimForPayment(…)`. The companyId filter sits next to its collection. `BaseRepository` passes only `create` and `insertMany` straight through. If a query is missing, add a method to the repository rather than reaching for the model. Each repository's methods for the platform admin (every company) are grouped at the end of its file and use `ANY_COMPANY`. A new collection gets a schema in `schemas/`, an entry in `MODELS`, a repository file and an entry in `REPOSITORIES`. Services keep their repositories `private`: no `this.dir.users.find(…)` from outside.

The internal services follow the same contract + Impl split: `core/` (Directory, Group, Ledger, Media, Messaging), `ai/` (Ai, LlmAudit) and the chat services in `flows/` (Router, Scheduler, Guard, Budget, Report, Wages, Khata, Labour, SiteResolver). Other code injects the abstract class; `app.module` binds it with `{ provide: X, useClass: XImpl }`. Contracts return plain records, never Mongoose documents or queries. Pure helper functions (`sheetMessage`, `costOf`, …) live in the Impl file and are imported from there; `EventsService` stays a plain event bus.

Chat flows (`flows/*.flow.ts`) are the WhatsApp counterpart of controllers: they are picked by intent through `FlowRegistry`, and `FlowHandler` (`routes()`) is their contract. A flow holds chat steps only. Logic that other code needs (a dealer's khata, a worker's wage tally) lives in a service, so dashboards and other flows inject `KhataService` or `LabourService`, never a flow. One flow may still call another's chat step (`labour.hafta(turn, …)`), and the scheduler calls the flows' prompts and nudges.

Key code: `apps/api/src/flows/router.service.ts` (entry point), `flows/*.flow.ts` (one per flow),
`ai/openai-compat.engine.ts` (gateway) + `ai/prompt.ts` + `ai/heuristic.engine.ts` (fallback), `channels/` (web + WhatsApp adapters).

## Moving to WhatsApp

The adapter and webhook already exist (`apps/api/src/channels/whatsapp/`), but they **have not been run against Meta yet**. To switch on:

1. Set `WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN`, `WA_VERIFY_TOKEN` and `WA_APP_SECRET` in `.env`, then set the webhook URL to `https://<host>/api/whatsapp/webhook`.
2. Get these templates approved in Meta Business Manager. Names and params are in code; search for `kind: 'template'`:
   `octo_daily_progress`, `octo_delivery_confirm` (image header + 2 quick replies), `octo_pending_upi`,
   `octo_daily_summary` (document header), `octo_imprest_credit`, `octo_owner_alert`, `octo_delivery_status`, `octo_welcome_supervisor`.
   Quick-reply payloads are the button ids, so a tap routes exactly like a simulator tap.
3. A user's channel is taken from their last inbound message (`ConversationState.channel`), so web and WhatsApp users can coexist.

Seed/Reset are refused when `NODE_ENV=production` unless `DEV_TOOLS=true`. Before exposing this publicly, add an OTP to phone login
(today anyone can log in as any number) and rate-limit the admin login.
