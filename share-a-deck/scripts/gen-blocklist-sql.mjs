#!/usr/bin/env node
// Writes src/core/blocklist.json into supabase/migrations/0001_init.sql, between the lines "-- BEGIN blocklist" and
// "-- END blocklist", as one insert into app_share_a_deck.blocked_terms. `--check` writes nothing and exits 1 when the
// migration differs from what it would write (test/kidsafe-parity.test.ts runs the same comparison).
//
// After the app's first deploy 0001 is frozen: this script must then never change it. A term added later reaches the
// database through the admin's box only (SPEC AC-15, AC-73).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIST = path.join(ROOT, 'src', 'core', 'blocklist.json');
const MIGRATION = path.join(ROOT, 'supabase', 'migrations', '0001_init.sql');
const CATEGORIES = ['profanity', 'hate', 'sexual', 'drugs', 'self_harm', 'violence'];
const TERM = /^[a-z]+( [a-z]+)*$/;

export function blockSql(list) {
  const rows = [];
  for (const c of CATEGORIES) {
    for (const t of list.terms[c] ?? []) {
      if (!TERM.test(t)) throw new Error(`blocklist.json: "${t}" is not a normalised term`);
      rows.push(`  ('${t}', '${c}')`);
    }
  }
  return `-- BEGIN blocklist\ninsert into app_share_a_deck.blocked_terms (term, category) values\n${rows.join(',\n')}\non conflict (term) do nothing;\n-- END blocklist`;
}

export function withBlock(sql, block) {
  const re = /-- BEGIN blocklist\n[\s\S]*?-- END blocklist/;
  if (!re.test(sql)) throw new Error('0001_init.sql has no "-- BEGIN blocklist" ... "-- END blocklist" block');
  return sql.replace(re, () => block);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = JSON.parse(fs.readFileSync(LIST, 'utf8'));
  const sql = fs.readFileSync(MIGRATION, 'utf8');
  const next = withBlock(sql, blockSql(list));
  if (process.argv.includes('--check')) {
    if (next !== sql) {
      console.error('0001_init.sql is out of date with src/core/blocklist.json');
      process.exit(1);
    }
    console.log('0001_init.sql agrees with src/core/blocklist.json');
  } else {
    fs.writeFileSync(MIGRATION, next);
    console.log(`wrote ${Object.values(list.terms).flat().length} terms into 0001_init.sql`);
  }
}
