/**
 * True inside the claude-built-apps monorepo, false in a lone copy of this folder (the pisan-labs mirror, R6.1-3). A
 * test that reads a file outside `two-losing-games/` (the platform's copies, the root README, CLAUDE.md, PROJECTS.md,
 * the root CI) runs only here; the mirror's CI checks everything inside the folder.
 */
import { existsSync } from 'node:fs';

export const MONOREPO = existsSync('../platform/supabase.json') && existsSync('../CLAUDE.md');
