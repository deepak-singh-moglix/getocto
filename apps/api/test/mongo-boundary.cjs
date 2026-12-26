// Mongo stays behind the repositories: only repositories/, schemas/ and core/tenancy.ts (the
// company guard hooks Mongoose itself) may import mongoose or the mongodb driver; app.module.ts
// may import @nestjs/mongoose to open the connection. Everything else works with plain records
// (`id: string`), so a different database means rewriting the repositories only.
// Usage: node apps/api/test/mongo-boundary.cjs
const { readdirSync, readFileSync, statSync } = require('fs');
const { join, relative, sep } = require('path');

const src = join(__dirname, '../src');
const ALLOWED_DIRS = ['repositories', 'schemas'];
const ALLOWED_FILES = { 'core/tenancy.ts': ['mongoose'], 'app.module.ts': ['@nestjs/mongoose'] };
const IMPORT = /(?:from\s+|require\(\s*|import\(\s*)['"](mongoose|mongodb|@nestjs\/mongoose)(?:\/[^'"]*)?['"]/g;

const files = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });

const bad = [];
for (const file of files(src)) {
  const rel = relative(src, file).split(sep).join('/');
  if (ALLOWED_DIRS.includes(rel.split('/')[0])) continue;
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const m of line.matchAll(IMPORT)) if (!(ALLOWED_FILES[rel] ?? []).includes(m[1])) bad.push(`src/${rel}:${i + 1} imports ${m[1]}`);
  });
}

if (bad.length) {
  console.error(`Mongo outside the repositories (${bad.length}):\n  ${bad.join('\n  ')}`);
  console.error('Return plain records from a repository method instead (repositories/record.ts).');
  process.exit(1);
}
console.log('mongo boundary: ok');
