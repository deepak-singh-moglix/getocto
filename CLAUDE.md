# OCTO: working rules

OCTO is an npm workspace with three parts:
- `apps/api`: NestJS + Mongoose 9, the chat engine and the HTTP API.
- `apps/web`: Angular.
- `packages/shared`: `@octo/shared`, the DTO types both apps use.

The README ("Layers") explains the architecture. The rules below are the ones to keep when you change it. For any web UI work, load the `octo-ui` skill first.

## API layers

Every HTTP endpoint goes through four layers: controller → service → serviceImpl → repository.

- **Controller** (`x.controller.ts`): reads the request (params, body, session) and calls one service method. No business rules, no database code.
- **Service** (`x.service.ts`): an `export abstract class X` with only `abstract` methods. It also holds the shared types and constants. No code.
- **ServiceImpl** (`x.service.impl.ts`): `@Injectable() export class XImpl implements X`, where the logic lives. Pure helper functions (no `this`) also go here and are exported from here.
- **Repository** (`repositories/x.repository.ts`): the only place a Mongoose model is injected. One per collection, extending `BaseRepository`. No business rules.

Bind every service in `app.module.ts` with `{ provide: X, useClass: XImpl }`. Callers inject the abstract class `X`, never `XImpl`.

Internal services follow the same split, even with no controller:
- `core/`: Directory, Group, Ledger, Media, Messaging
- `ai/`: Ai, LlmAudit
- `flows/`: Router, Scheduler, Guard, Budget, Report, Wages, Khata, Labour, Stock, SiteResolver

The one exception is `EventsService`, a plain event bus.

**Contracts return plain records.** A service method returns `Promise<Site>`, never a Mongoose `Document`, `Query` or `Aggregate`. Return `doc.toObject()` or a `.lean()` result.

## Repositories

- **Named methods only.** Outside `repositories/`, nobody writes a Mongo filter, `.find(...)`, `.updateOne(...)` or `.aggregate(...)`. Every read and update is a named method that says what it means: `siteRepo.activeOf(companyId)`, `sheets.claimForPayment(...)`. If one is missing, add it to the repository. Don't reach for the model.
- **`BaseRepository` surface.** It passes only `create` and `insertMany` straight through. Write everything else with `this.model` inside the repository.
- **Criteria objects.** When a search has many options, take one criteria object: `entries.search(companyId, { kind, siteIds, from, to })`, as in `EntryQuery`, `ReceiptQuery`, `ProgressQuery` and `CallFilter`. Export its type from `repositories/index.ts`.
- **Tenancy.** Every method takes `companyId` first and filters on it. Methods for the platform admin (all companies) use `ANY_COMPANY`, are grouped at the end of the file, and are named to show it (`byIdAnyCompany`).
- **New collection.** Add a schema in `schemas/`, an entry in `MODELS`, a repository file, and an entry in `REPOSITORIES` (plus the `index.ts` export).
- **Keep repositories private.** Services keep injected repositories `private readonly`. Never expose a repository so other code can query through a service (`this.dir.users.find(...)`).

## Chat flows

- **What a flow is.** `flows/*.flow.ts` are the WhatsApp counterpart of controllers. Each one `implements FlowHandler` and declares its intents, buttons and replies in `routes()`. A new flow goes in `FLOW_HANDLER_CLASSES` in `app.module.ts`.
- **Chat steps only.** A flow holds chat steps: replies, prompts, nudges, confirmations. Logic that other code needs (computing a khata, a wage tally, a balance) goes in a service with contract + Impl, like `KhataService` and `LabourService`.
- **Who injects a flow.** Dashboards, controllers and services never inject a flow. Two exceptions: a flow may call another flow's chat step (`labour.hafta(turn, ...)`), and the scheduler calls the flows' prompts and nudges.
- **Single-caller helpers.** A helper only one flow uses becomes a `private` method of that flow, using the repository directly.

## Size and shape

- **Limits.** A `.ts` file stays at 500 lines or fewer, and a function at 80 or fewer. `npm test` enforces both (`scripts/size-check.mjs`).
- **Known exceptions.** The files and functions already over a limit are listed in `scripts/size-baseline.json`. They may shrink but never grow, and nothing new joins the list. Split the code instead of raising a number.
- **After shrinking one,** run `npm run size:update` so the smaller size becomes the new ceiling.
- **How to split a long function.**
  - Load the data once (`loadSite`, `loadOverview`), then write one builder per section of the output (`siteMaterials`, `siteLabour`).
  - For rule chains, use an ordered list of small stage functions (`STAGES` in `ai/heuristic.engine.ts`).
  - Pull shared steps out into named helpers (`nameStartRe`, `paymentSummary` in `flows/query.flow.ts`).
- **PDFs** are drawn with `PdfReport` from `common/pdf.ts` (banner, KPI strip, heading, line, table, photos, footer). Don't call pdfkit directly.
- **Web components.**
  - One component per file. Pages lazy-load from `app.routes.ts` by their own file.
  - When a template or its styles pass about 100 lines, move them to `x.html` / `x.scss` (`templateUrl`, `styleUrl`).

## Before every commit

Run from the repo root:

```bash
npm run format
npm test
node apps/api/test/tenancy.mjs
```

- `npm test` runs the size check, the unit tests, the build, the rule checks and the route table check (`test/flow-routes.cjs`).
- For changes to flows or services, also restart the local server (`octo-local`, port 3100) and run the end-to-end chat test in the background:

```bash
API=http://localhost:3100 node apps/api/test/e2e-flows.mjs
```

- Type-check with `npx tsc --noEmit -p apps/api/tsconfig.json`. Don't leave unused imports behind; `--noUnusedLocals` shows them.

## Deploying

The user runs production commands themselves. Give them the commands and don't run them over ssh:

```bash
ssh octo
bash /opt/octo/deploy/update.sh
```
