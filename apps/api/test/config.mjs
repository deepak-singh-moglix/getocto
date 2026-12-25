// Settings are checked at startup (src/config.ts): bad values stop the server with every problem
// listed; an unknown name in .env (a typo) is a warning naming the closest real setting.
// Starts the built server with throwaway .env files (ENV_FILE), never the real one.
// Needs a build: npm run build -w @octo/api.   Usage: node apps/api/test/config.mjs
import { spawn } from 'child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const API_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const MONGO = process.env.CONFIG_TEST_MONGO || 'mongodb://127.0.0.1:27017/octo_configtest';
const dir = mkdtempSync(join(tmpdir(), 'octo-config-'));
let failures = 0;
const expect = (cond, label) => {
  if (cond) console.log(`   ✔ ${label}`);
  else {
    failures++;
    console.log(`   ✘ FAIL: ${label}`);
  }
};

/** Starts the server with this .env; resolves when it exits or prints that it is running. */
function start(name, lines) {
  const file = join(dir, name);
  writeFileSync(file, lines.join('\n') + '\n');
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) => !/^(PORT|MONGO_URI|MEDIA_|LLM_|GEMINI_|WA_|DEFAULT_CHANNEL|TENANT_GUARD|LOG_|SCHEDULER_|AUTH_|ADMIN_|PUBLIC_URL)/.test(k),
    ),
  );
  const child = spawn(process.execPath, ['dist/main.js'], {
    cwd: API_DIR,
    env: { ...clean, NODE_ENV: 'test', ENV_FILE: file },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  return new Promise((resolve) => {
    const done = (code) => {
      clearTimeout(t);
      resolve({ code, out });
    };
    const t = setTimeout(() => {
      child.kill();
      done('timeout');
    }, 40000);
    const onData = (d) => {
      out += d;
      if (/OCTO running on/.test(out)) {
        child.kill();
        done('running');
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => done(code));
  });
}

try {
  console.log('Bad values stop the server, all listed at once');
  const bad = await start('bad.env', [
    'PORT=abc',
    `MONGO_URI=${MONGO}`,
    'MEDIA_STORAGE=s4',
    'LLM_VISION=maybe',
    'LOG_DIR=off',
    'SCHEDULER_ENABLED=false',
    'DEFAULT_CHANNEL=whatsapp',
    'LLM_PRICE_GATEWAY_OUTPUT_PER_M=-1',
  ]);
  expect(bad.code === 1, `server exits with code 1 (${bad.code})`);
  expect(!/OCTO running on/.test(bad.out), 'it never starts listening');
  expect(/Settings in .*bad\.env need fixing/.test(bad.out), 'the message names the .env file');
  expect(/PORT=abc is not a whole number/.test(bad.out), 'PORT=abc is reported');
  expect(/MEDIA_STORAGE=s4 should be one of: disk, s3/.test(bad.out), 'MEDIA_STORAGE=s4 is reported with the allowed values');
  expect(/LLM_VISION=maybe should be true or false/.test(bad.out), 'LLM_VISION=maybe is reported');
  expect(/LLM_PRICE_GATEWAY_OUTPUT_PER_M=-1 is not a number ≥ 0/.test(bad.out), 'a negative price is reported');
  expect(/DEFAULT_CHANNEL=whatsapp needs WA_PHONE_NUMBER_ID and WA_ACCESS_TOKEN/.test(bad.out), 'settings that need each other are checked');

  console.log('A typo in .env is a warning that names the real setting');
  const typo = await start('typo.env', [
    'PORT=3104',
    `MONGO_URI=${MONGO}`,
    'LOG_DIR=off',
    'SCHEDULER_ENABLED=false',
    'LLM_PRICE_GATEWAY_INPUT=0.4',
    'MEDIA_S3_BUKET=octo-media',
    'TOTALLY_UNRELATED_THING=1',
  ]);
  expect(typo.code === 'running', `server still starts (${typo.code})`);
  expect(
    /LLM_PRICE_GATEWAY_INPUT is not an OCTO setting \(did you mean LLM_PRICE_GATEWAY_INPUT_PER_M\?\)/.test(typo.out),
    'LLM_PRICE_GATEWAY_INPUT → did you mean LLM_PRICE_GATEWAY_INPUT_PER_M',
  );
  expect(/MEDIA_S3_BUKET is not an OCTO setting \(did you mean MEDIA_S3_BUCKET\?\)/.test(typo.out), 'MEDIA_S3_BUKET → did you mean MEDIA_S3_BUCKET');
  expect(
    /TOTALLY_UNRELATED_THING is not an OCTO setting\n/.test(typo.out) || /TOTALLY_UNRELATED_THING is not an OCTO setting$/m.test(typo.out),
    'an unrelated name is flagged without a guess',
  );
  expect(
    /\[Config\] test · port 3104 · AI offline reader only · media disk data\/media · WhatsApp off · scheduler off · billing off · company guard strict/.test(
      typo.out,
    ),
    'one summary line shows what is on (no secrets)',
  );
} catch (e) {
  failures++;
  console.log(`   ✘ ERROR: ${e.stack ?? e}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
