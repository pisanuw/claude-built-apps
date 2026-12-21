#!/usr/bin/env node
// Writes src/core/blocklist.json into supabase/migrations/0001_init.sql: its terms between the lines "-- BEGIN blocklist"
// and "-- END blocklist", as one insert into app_share_a_deck.blocked_terms, and its "allow" phrases between
// "-- BEGIN allow" and "-- END allow", as the helper kid_allow (each phrase replaced by its mask, in the order of
// src/core/kidsafe.ts ALLOW). `--check` writes nothing and exits 1 when the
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

/** The allowed phrases with their masks, longest first then in order: kidsafe.ts sorts them the same way. */
export function allowList(list) {
  const allow = [...(list.allow ?? [])];
  for (const { phrase, mask } of allow) {
    if (!TERM.test(phrase)) throw new Error(`blocklist.json: allow "${phrase}" is not normalised`);
    if (!/^([a-z]+|\|)( ([a-z]+|\|))*$/.test(mask)) throw new Error(`blocklist.json: the mask of "${phrase}" is not words and "|"`);
  }
  return allow.sort((a, b) => b.phrase.length - a.phrase.length || (a.phrase < b.phrase ? -1 : 1));
}

export function allowSql(list) {
  const allow = allowList(list);
  const arr = (xs) => `array[\n    ${xs.map((x) => `'${x}'`).join(',\n    ')}\n  ]`;
  return [
    '-- BEGIN allow',
    'create or replace function app_share_a_deck.kid_allow(words text) returns text',
    "language plpgsql immutable security definer set search_path = '' as $$",
    'declare',
    `  phrases constant text[] := ${arr(allow.map((a) => a.phrase))};`,
    `  masks constant text[] := ${arr(allow.map((a) => a.mask))};`,
    "  out_ text := coalesce(words, '');",
    '  i integer;',
    'begin',
    '  for i in 1 .. array_length(phrases, 1) loop',
    '    if strpos(out_, phrases[i]) > 0 then',
    "      out_ := regexp_replace(out_, '(^| )' || phrases[i] || '(?= |$)', '\\1' || masks[i], 'g');",
    '    end if;',
    '  end loop;',
    '  return out_;',
    'end $$;',
    '-- END allow',
  ].join('\n');
}

function replaceBlock(sql, name, block) {
  const re = new RegExp(`-- BEGIN ${name}\\n[\\s\\S]*?-- END ${name}`);
  if (!re.test(sql)) throw new Error(`0001_init.sql has no "-- BEGIN ${name}" ... "-- END ${name}" block`);
  return sql.replace(re, () => block);
}

export function withBlock(sql, block, allow) {
  const out = replaceBlock(sql, 'blocklist', block);
  return allow === undefined ? out : replaceBlock(out, 'allow', allow);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = JSON.parse(fs.readFileSync(LIST, 'utf8'));
  const sql = fs.readFileSync(MIGRATION, 'utf8');
  const next = withBlock(sql, blockSql(list), allowSql(list));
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
