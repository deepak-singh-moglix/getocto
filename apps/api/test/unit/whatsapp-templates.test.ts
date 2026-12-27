// WhatsApp templates: what Meta approved (docs/whatsapp-templates.md), the TEMPLATES registry the
// adapter checks against, and every template the code sends must agree. A mismatch fails at Meta
// only outside the 24-hour window, which no local test reaches, so it is checked here instead.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';
import { TEMPLATES, templateProblem } from '../../src/channels/whatsapp/templates';

const API_SRC = resolve(__dirname, '../../../src');
const DOC = resolve(__dirname, '../../../../../docs/whatsapp-templates.md');
const EN = new Set(['octo_pdf_share', 'octo_new_lead', 'octo_login_otp']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

/**
 * Scans the bracket that opens at `open`: where it closes, and how many top-level items it holds
 * (commas at depth 1). Strings and template literals are skipped.
 */
function scan(src: string, open: number): { close: number; items: number } {
  let depth = 0;
  let items = 0;
  let any = false;
  let quote: string | null = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c) && --depth === 0) return { close: i, items: any ? items + 1 : 0 };
    else if (c === ',' && depth === 1) items++;
    if (depth === 1 && !/[\s,[{(]/.test(c)) any = true;
  }
  throw new Error('unclosed bracket');
}

interface CallSite {
  where: string;
  name: string;
  language: string | null;
  params: number | null;
  buttons: number | null;
}

/** Every `kind: 'template'` object literal in the API source. */
function callSites(): CallSite[] {
  const out: CallSite[] = [];
  for (const file of files(API_SRC)) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/kind: 'template'/g)) {
      const start = src.lastIndexOf('{', m.index);
      const body = src.slice(start, scan(src, start).close + 1);
      const name = body.match(/name: '([a-z_]+)'/)?.[1];
      if (!name) continue;
      const at = (re: RegExp) => {
        const hit = re.exec(body);
        return hit ? scan(src, start + hit.index + hit[0].length - 1).items : null;
      };
      out.push({
        where: `${file.slice(API_SRC.length + 1)} (${name})`,
        name,
        language: body.match(/language: '([a-z]+)'/)?.[1] ?? null,
        params: at(/params: \[/),
        buttons: at(/buttons: \[/),
      });
    }
  }
  return out;
}

/** The templates table of the doc: name → shape. */
function docTable() {
  const rows = readFileSync(DOC, 'utf8')
    .split('\n')
    .filter((l) => l.startsWith('| `octo_'));
  return rows.map((l) => {
    const [name, header, body, , buttons] = l
      .split('|')
      .slice(1)
      .map((c) => c.trim());
    const vars = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((x) => Number(x[1]));
    return {
      name: name.replace(/`/g, ''),
      header: header.startsWith('image') ? 'image' : header.startsWith('document') ? 'document' : undefined,
      params: vars.length ? Math.max(...vars) : 0,
      buttons: buttons === '–' ? 0 : buttons.split(' · ').length,
    };
  });
}

describe('WhatsApp templates', () => {
  const sites = callSites();
  const doc = docTable();

  test('the source has template sends to check', () => assert.ok(sites.length >= 25, `found ${sites.length}`));

  test('every template the code sends is in TEMPLATES', () => {
    for (const s of sites) assert.ok(TEMPLATES[s.name], `${s.where}: not in TEMPLATES`);
  });

  test('every call site uses the approved language, param count and no extra buttons', () => {
    for (const s of sites) {
      const t = TEMPLATES[s.name];
      assert.equal(s.language, t.language, `${s.where}: language`);
      if (s.params !== null) assert.equal(s.params, t.params, `${s.where}: params`);
      if (s.buttons !== null) assert.ok(s.buttons <= t.buttons, `${s.where}: ${s.buttons} buttons, template has ${t.buttons}`);
    }
  });

  test('TEMPLATES matches the doc table, row by row', () => {
    assert.deepEqual(doc.map((d) => d.name).sort(), Object.keys(TEMPLATES).sort());
    for (const d of doc) {
      const t = TEMPLATES[d.name];
      assert.equal(t.language, EN.has(d.name) ? 'en' : 'hi', `${d.name}: language`);
      assert.equal(t.params, d.params, `${d.name}: params`);
      assert.equal(t.header, d.header, `${d.name}: header`);
      if (!t.copyCode) assert.equal(t.buttons, d.buttons, `${d.name}: buttons`);
    }
  });

  test('every TEMPLATES entry is sent somewhere', () => {
    const sent = new Set(sites.map((s) => s.name));
    for (const name of Object.keys(TEMPLATES)) assert.ok(sent.has(name), `${name} is never sent`);
  });
});

describe('templateProblem', () => {
  const ok = { kind: 'template' as const, name: 'octo_haazri', language: 'hi', params: ['Jhatikara'], preview: '' };
  test('a matching send passes', () => assert.equal(templateProblem(ok), null));
  test('an unknown template', () => assert.match(templateProblem({ ...ok, name: 'octo_nope' })!, /not in TEMPLATES/));
  test('wrong language', () => assert.match(templateProblem({ ...ok, language: 'en' })!, /approved in "hi"/));
  test('wrong param count', () => assert.match(templateProblem({ ...ok, params: [] })!, /takes 1 params, sent 0/));
  test('more buttons than approved', () =>
    assert.match(
      templateProblem({
        ...ok,
        buttons: [
          { id: 'a', title: 'A' },
          { id: 'b', title: 'B' },
        ],
      })!,
      /has 1 buttons, sent 2/,
    ));
  test('fewer buttons is fine', () => assert.equal(templateProblem({ ...ok, buttons: [] }), null));
  test('a header the template does not have', () => assert.match(templateProblem({ ...ok, headerType: 'image' })!, /header is none/));
  test('the login code needs its Copy code button', () =>
    assert.match(templateProblem({ kind: 'template', name: 'octo_login_otp', language: 'en', params: ['123456'], preview: '' })!, /needs a Copy code/));
});
