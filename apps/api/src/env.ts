import { config } from 'dotenv';
import { join } from 'path';
import { findRepoRoot } from './common/util';

// Loaded before anything else so module constructors (e.g. AiService) see the .env values.
config({ path: join(findRepoRoot(), '.env'), quiet: true });
