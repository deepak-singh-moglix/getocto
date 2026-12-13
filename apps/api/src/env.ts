import { config } from 'dotenv';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { findRepoRoot } from './common/repo-root';

// Loaded before anything else so the typed config (config.ts) sees the .env values.
// ENV_FILE points elsewhere (tests); default: .env at the repo root.
export const ENV_FILE = process.env.ENV_FILE?.trim() || join(findRepoRoot(), '.env');
config({ path: ENV_FILE, quiet: true });

/** Names set in the .env file (not the whole environment), for the typo check in config.ts. */
export const ENV_FILE_KEYS: string[] = existsSync(ENV_FILE)
  ? readFileSync(ENV_FILE, 'utf8')
      .split('\n')
      .map((l) => l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/)?.[1])
      .filter((k): k is string => !!k)
  : [];
