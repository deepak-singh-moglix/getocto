// Size limits for TypeScript source: files of at most 500 lines, functions of at most 80.
// Files and functions already over a limit are listed in scripts/size-baseline.json with their
// size today. They may shrink but not grow, and nothing new may join them.
//
// Usage:
//   node scripts/size-check.mjs           check (part of npm test)
//   node scripts/size-check.mjs --update  rewrite the baseline after fixing offenders
//                                         (it must only ever shrink)
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const ts = createRequire(import.meta.url)('typescript');
const MAX_FILE = 500;
const MAX_FUNCTION = 80;
const DIRS = ['apps/api/src', 'apps/web/src', 'packages/shared'];
const BASELINE = join(ROOT, 'scripts/size-baseline.json');

const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === 'node_modules' || name === 'dist') return [];
    if (statSync(p).isDirectory()) return files(p);
    return /\.ts$/.test(name) && !/\.(spec|d)\.ts$/.test(name) ? [p] : [];
  });

/** Every function, method and arrow function bound to a name, with its length in lines. */
function functionsIn(path, text) {
  const src = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const out = [];
  const visit = (node, owner) => {
    if (ts.isClassDeclaration(node) && node.name) owner = node.name.text;
    const named =
      ts.isMethodDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isConstructorDeclaration(node) ||
      ((ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) &&
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)));
    if (named) {
      const name = ts.isConstructorDeclaration(node) ? 'constructor' : (node.name?.getText(src) ?? '(anonymous)');
      const start = src.getLineAndCharacterOfPosition(node.getStart(src)).line;
      const end = src.getLineAndCharacterOfPosition(node.getEnd()).line;
      out.push({ name: owner ? `${owner}.${name}` : name, lines: end - start + 1, line: start + 1 });
    }
    ts.forEachChild(node, (c) => visit(c, owner));
  };
  visit(src);
  return out;
}

const found = { files: {}, functions: {} };
const where = {};
for (const dir of DIRS) {
  let list;
  try {
    list = files(join(ROOT, dir));
  } catch {
    continue;
  }
  for (const path of list) {
    const rel = relative(ROOT, path);
    const text = readFileSync(path, 'utf8');
    const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
    if (lines > MAX_FILE) found.files[rel] = lines;
    for (const f of functionsIn(path, text)) {
      if (f.lines <= MAX_FUNCTION) continue;
      const key = `${rel} ${f.name}`;
      found.functions[key] = Math.max(found.functions[key] ?? 0, f.lines);
      where[key] = `${rel}:${f.line}`;
    }
  }
}

if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify(found, null, 2) + '\n');
  console.log(`size baseline: ${Object.keys(found.files).length} files, ${Object.keys(found.functions).length} functions`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const problems = [];
for (const [kind, limit] of [
  ['files', MAX_FILE],
  ['functions', MAX_FUNCTION],
]) {
  for (const [key, size] of Object.entries(found[kind])) {
    const allowed = baseline[kind][key];
    const at = kind === 'files' ? key : where[key];
    if (allowed == null) problems.push(`${at}: ${size} lines (limit ${limit}). Split it.`);
    else if (size > allowed) problems.push(`${at}: grew to ${size} lines (was ${allowed}, limit ${limit}). Split it rather than add to it.`);
  }
}
const fixed = ['files', 'functions'].flatMap((k) => Object.keys(baseline[k]).filter((key) => found[k][key] == null || found[k][key] < baseline[k][key]));

if (problems.length) {
  console.error(`✘ size check: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(
  `✔ size check: files ≤ ${MAX_FILE} lines, functions ≤ ${MAX_FUNCTION} (${Object.keys(baseline.files).length + Object.keys(baseline.functions).length} known exceptions)` +
    (fixed.length ? `\n  Shrunk or fixed since the baseline, run --update to lock it in: ${fixed.join(', ')}` : ''),
);
