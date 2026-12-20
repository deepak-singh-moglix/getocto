// Every intent, button and reply the chat understands has exactly one handler.
// Reads routes() straight off the built classes (no database, no server).
// Needs a build: npm run build -w @octo/api.   Usage: node apps/api/test/flow-routes.cjs
const { join } = require('path');
const { readFileSync } = require('fs');
const dist = join(__dirname, '../dist');
require(require.resolve('@nestjs/common', { paths: [join(__dirname, '..')] })).Logger.overrideLogger(['error']);
const load = (file, name) => require(join(dist, file))[name];
const FlowRegistry = load('flows/flow-registry.js', 'FlowRegistry');

// Instances without their services: routes() only builds a table of functions.
const blank = (C) => Object.create(C.prototype);
const appModule = readFileSync(join(__dirname, '../src/app.module.ts'), 'utf8');
const listed = appModule.match(/const FLOW_HANDLER_CLASSES = \[([\s\S]*?)\];/)[1].match(/\w+/g);
const fileOf = (name) => {
  const m = appModule.match(new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '\\./(.+?)'`));
  return `${m[1]}.js`;
};
const handlers = listed.map((name) => blank(load(fileOf(name), name)));
// Services that also answer buttons (contract + Impl): the Impl holds routes().
handlers.push(blank(load('flows/guard.service.impl.js', 'GuardServiceImpl')));
const registry = new FlowRegistry(handlers);
const RouterServiceImpl = load('flows/router.service.impl.js', 'RouterServiceImpl');
registry.add('RouterService', blank(RouterServiceImpl).ownRoutes());
const table = registry.table();

// The cases the router's switch statements handled before the registry (commit 35b9c5e).
const INTENTS =
  'IMPREST_CREDIT EXPENSE UPI_PAYMENT MATERIAL_RECEIPT PROGRESS_UPDATE REPORT BALANCE UNDO CORRECTION SWITCH_SITE ADD_SITE ADD_SUPERVISOR ADD_DEALER LIST_SITES PAYEE_TOTAL DEALER_KHATA TRANSFER RENTAL_START RENTAL_RETURN RA_BILL DASHBOARD ADD_WORKER ATTENDANCE HAFTA INDENT MATERIAL_TOTAL PENDING_TAGS HELP';
const BUTTONS =
  'undo switch_site move set_site pick_site upi_next upi_ask upi_cat upi_site payee_skip prog_start report help img_kind add_as add_trade add_site_for khata_link haazri_start haazri_all hafta_pay indent_ok indent_dealer indent_edit indent_hold tj_ok tj_no tj_pay tj_later tr_ok tr_short rent_ret fraud_view fraud_ok fraud_undo mat_ok mat_dispute';
const REPLIES =
  'ONBOARD_SITE PICK_SITE PAYEE_LABEL DEALER_PHONE DEALER_NAME EXPENSE_CLARIFY UPI_CLARIFY CHALLAN_CLARIFY TRANSFER_NOTE INDENT_QTY RECEIPT_AMOUNT';

let failures = 0;
for (const [kind, want] of [
  ['intents', INTENTS],
  ['buttons', BUTTONS],
  ['replies', REPLIES],
]) {
  const have = Object.keys(table[kind]);
  const missing = want.split(' ').filter((k) => !have.includes(k));
  const extra = have.filter((k) => !want.split(' ').includes(k));
  if (missing.length) {
    failures++;
    console.log(`✘ ${kind} with no handler: ${missing.join(', ')}`);
  } else console.log(`✔ ${have.length} ${kind} routed${extra.length ? ` (new: ${extra.join(', ')})` : ''}`);
}

// Menus and tap buttons: every row and every tap intent lands on a handler.
const { MENUS, SITE_ACTIONS } = require(join(dist, 'flows/menu.js'));
const { TAP_INTENTS } = require(join(dist, 'flows/tap.js'));
const dead = [
  ...Object.values(MENUS)
    .flat()
    .map((r) => r.id.split(':')[0])
    .filter((b) => !table.buttons[b]),
  ...[...SITE_ACTIONS].filter((b) => !table.buttons[b]),
  ...[...TAP_INTENTS].filter((i) => !table.intents[i]).map((i) => `go:${i}`),
];
if (dead.length) {
  failures++;
  console.log(`✘ menu rows / taps with no handler: ${dead.join(', ')}`);
} else console.log('✔ every menu row and tap intent has a handler');

// A key claimed twice must stop the server, not override silently.
try {
  new FlowRegistry([{ routes: () => ({ intents: { HELP: async () => {} } }) }, { routes: () => ({ intents: { HELP: async () => {} } }) }]);
  failures++;
  console.log('✘ duplicate route was accepted');
} catch (e) {
  console.log(`✔ duplicate route rejected: ${e.message}`);
}

console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
