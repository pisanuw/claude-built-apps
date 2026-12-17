#!/usr/bin/env node
/**
 * Supabase admin for the shared HintWise project (docs/platform.md).
 * Runs from the "Supabase admin" GitHub Actions workflow with the repo
 * secrets; nothing here ever prints a secret value.
 *
 *   inspect                 project, region, exposed schemas, auth settings
 *                           (booleans and hosts only), each Auth email
 *                           template (set or empty, prints a code or not;
 *                           never the text), schemas, tables with row
 *                           estimates, extensions, edge functions, the names
 *                           of function secrets
 *   sql <file.sql>          run one SQL file through the Management API
 *   apply-shared            run platform/supabase/shared/*.sql in name order,
 *                           skipping files already recorded with the same
 *                           sha256 in platform.migrations (app "platform")
 *   migrate <slug>          run <slug>/supabase/migrations/*.sql the same way
 *                           (app = slug); refuses if a recorded file changed
 *   expose-schema <schema> [--reapply]
 *                           add a schema to PostgREST's db_schema list;
 *                           --reapply sends the list again when it is stored
 *                           but the API does not serve it yet
 *   check-schema <schema>   security check of an app schema, read-only:
 *                           RLS on every table, no anon table access,
 *                           security definer functions pin search_path, a
 *                           signed-in stranger sees no row of real data, and
 *                           Supabase's security advisor; exits 1 on a finding
 *   configure-auth [--google] [--email-rate=N] [--otp-length=N] [--dry-run]
 *                           additive auth settings: hintwise.org redirect
 *                           allow-list, Resend SMTP (RESEND_API), email
 *                           rate limit; --google also switches the Google
 *                           client to HINTWISE_AUTH_GOOGLE_ID / _SECRET;
 *                           --otp-length=N (6 to 10) sets the length of
 *                           Auth's own email code, mailer_otp_length (owner,
 *                           22 Nov 2026: 10), and leaves mailer_otp_exp as it
 *                           is; alone, it sends that key and nothing else
 *   configure-auth --templates-no-code [--dry-run]
 *                           (owner, 23 Nov 2026: "take code out") rewrites
 *                           every Auth email template that prints Auth's
 *                           code, an empty one whose built-in default does
 *                           included, and sends only those keys, nothing when
 *                           none does; it runs alone (refused with
 *                           --otp-length, --google or --email-rate) and
 *                           lists the keys with character counts, never the
 *                           text; the real run needs a known Auth version.
 *                           configure-auth refuses any flag it does not know
 *   keys [--write]          print the project URL and anon (publishable) key
 *                           as the JSON for platform/supabase.json
 *   usage [days]            print platform.llm_usage_report(days) as tables
 *   domain-setup <host>     custom domain add-on (owner buys it first): start
 *                           <host> (e.g. auth.hintwise.org) on the project,
 *                           create its CNAME and TXT records in Cloudflare
 *                           (DNS only; existing records are never changed)
 *                           and ask Supabase to verify them
 *   domain-status           where the custom domain stands; re-verifies while
 *                           it is waiting, and lists any record still missing
 *   domain-activate --callbacks-ready
 *                           switch Auth to the custom domain. Only after every
 *                           OAuth client lists https://<host>/auth/v1/callback:
 *                           from then on Google is sent that callback
 *   check-google [returnTo] [--base=URL]
 *                           start a Google sign-in the way a browser would
 *                           and report what Supabase and Google answer: the
 *                           Google client in use, the callback URL, whether
 *                           Google accepts them (redirect_uri_mismatch shows
 *                           up here), and where Supabase would send the user
 *                           back. No login, no secret. --base is the auth host
 *                           to test (default SUPABASE_URL; later the custom
 *                           domain). Exits 1 when the flow is broken.
 *   external-hosts          print HOOK_EXTERNAL_HOSTS: the auth redirect
 *                           allow-list and site URL hosts minus hintwise.org
 *                           (set-sign-in-secrets sets it from the last line)
 *   email-hook status|check|on|off [--dry-run] [--allow-otp-apps] [--accept-external-breakage]
 *                           Supabase Auth's Send Email hook (auth-email-hook):
 *                           status prints it; check exits 1 unless the function
 *                           is deployed, its secrets are set and no app in this
 *                           repo still calls signInWithOtp, signUp or resend;
 *                           on refuses with no external hosts unless given
 *                           --accept-external-breakage; on points the
 *                           hook at the function with SEND_EMAIL_HOOK_SECRET
 *                           from the env (the workflow generates it and sets
 *                           the same value as the function secret first); off
 *                           switches it off. Owner's yes before on. check
 *                           also needs the email-optout function and the
 *                           EMAIL_OPTOUT_SECRET function secret
 *   brand-upload            create the public Storage bucket `brand` if it
 *                           is missing (public read, PNG and ICO only, 256 KB
 *                           a file; settings corrected if they differ), upload
 *                           platform/brand/*.png and favicon.ico over any
 *                           earlier copy (content type, one-day cache: a
 *                           changed image shows within a day), check the
 *                           email logo's public URL and print it as
 *                           EMAIL_LOGO_URL=...; idempotent. No SVG (a public
 *                           SVG can run script on auth.hintwise.org). Needs
 *                           SUPABASE_SERVICE_ROLE_KEY, not the access token
 *   admin add|remove|list [email]
 *                           HintWise admins (platform.admins: may grant
 *                           credits): the address comes from
 *                           ADMIN_EMAIL_INPUT (the workflow's masked "email"
 *                           input); the account must have signed in to a
 *                           HintWise app. The log shows only the action and
 *                           the count. Needs SUPABASE_SERVICE_ROLE_KEY
 *   email-optout status|add|remove [email]
 *                           support for the email opt-out: the address comes
 *                           from OPTOUT_EMAIL (the workflow's masked "email"
 *                           input) and is hashed by the email-optout function;
 *                           the log shows only the action, the time and the
 *                           hash prefix. add stops all HintWise email (run it
 *                           on any request). remove turns it all back on: run
 *                           it ONLY on a request sent from that address that
 *                           passes DMARC, or after a confirming reply from
 *                           it. Needs SUPABASE_SERVICE_ROLE_KEY, not the
 *                           access token
 *   analytics-register <slug> <origin>
 *                           add an https origin to platform.analytics_apps
 *                           (shared/0014), creating the app's row or merging
 *                           the origin into it; never changes enabled. The
 *                           Deploy workflow runs it for every Netlify app
 *                           (scripts/site-analytics.mjs)
 *   gateway-check           the post-deploy check of the LLM gateway, end to
 *                           end, as the test app `gateway-check` (cheapest
 *                           model, $0.05 a day): upserts its llm_apps row
 *                           (switched on), makes or reuses its stand-in
 *                           sign-in, stores the sha256 of a fresh app key
 *                           (masked, never printed), then makes a
 *                           non-streaming call and a stream read to
 *                           message_stop (32 tokens each), and a long stream
 *                           (512 tokens) it leaves after the first
 *                           content_block_delta, and checks the three
 *                           llm_usage rows: all ok, the third with the
 *                           ClientLeft note and at least 200 output tokens
 *                           (the gateway read it to its end). The test app is
 *                           switched off at the end of every run. Prints
 *                           statuses, counts, tokens and cost only; exits 1
 *                           on any mismatch. Needs SUPABASE_SERVICE_ROLE_KEY
 *                           and the access token
 *   optout-ready            exit 1 unless platform.email_optout_check answers
 *                           (0003 applied); the workflow runs it before it
 *                           deploys sign-in-link or auth-email-hook, which
 *                           send no email without it. Needs
 *                           SUPABASE_SERVICE_ROLE_KEY, not the access token
 *
 * Edge functions are deployed, and their secrets set, by shell steps of the
 * same workflow (deploy-function, deploy-gateway, set-gateway-key,
 * set-sign-in-secrets), not by this script.
 *
 * Env: SUPABASE_ACCESS_TOKEN (personal access token; not needed by
 * brand-upload, email-optout and optout-ready), and SUPABASE_URL
 * (https://<ref>.supabase.co) or SUPABASE_PROJECT_REF. configure-auth also
 * reads RESEND_API and, with --google, HINTWISE_AUTH_GOOGLE_ID and
 * HINTWISE_AUTH_GOOGLE_SECRET. domain-setup also reads CLOUDFLARE_API_TOKEN
 * (and CLOUDFLARE_ZONE_ID as a fallback) for the DNS records. email-hook on
 * reads SEND_EMAIL_HOOK_SECRET.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { cfApi, dnsRecords, showRecord, zoneIdFor } from '../accessibility-lens/deploy/cloudflare-dns.mjs';

const API = 'https://api.supabase.com';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const token = process.env.SUPABASE_ACCESS_TOKEN;
const url = process.env.SUPABASE_URL || '';
const ref = process.env.SUPABASE_PROJECT_REF || url.match(/^https?:\/\/([a-z0-9]+)\.supabase\.co/i)?.[1];
const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
/** The value of a --name=value flag, or undefined. */
const flagValue = (name) => [...flags].find((f) => f.startsWith(`${name}=`))?.slice(name.length + 1);
const [cmd, arg, arg2] = argv.filter((a) => !a.startsWith('--'));

function fail(msg) { console.log(`::error::${msg}`); process.exit(1); }

async function api(route, init = {}) {
  const res = await fetch(`${API}${route}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${route}: HTTP ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

// Runs SQL through the Management API; a select returns its rows as an array.
// Other statements return something else (shape unconfirmed): treat anything
// that is not an HTTP error as success.
async function sql(query) {
  return api(`/v1/projects/${ref}/database/query`, { method: 'POST', body: JSON.stringify({ query }) });
}

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

// Keys whose values are secrets or long tokens: never print them.
const SECRET_KEY = /(pass|secret|key|token|password|private)/i;
function safe(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (SECRET_KEY.test(k)) out[k] = v === null || v === undefined || v === '' ? '(unset)' : '(set)';
    else out[k] = v;
  }
  return out;
}

function table(rows) {
  if (!rows?.length) return console.log('  (none)');
  const keys = Object.keys(rows[0]);
  console.log('  ' + keys.join(' | '));
  for (const r of rows) console.log('  ' + keys.map((k) => String(r[k] ?? '')).join(' | '));
}

async function inspect() {
  const p = await api(`/v1/projects/${ref}`);
  console.log(`Project ${p.name} (${ref}): region ${p.region}, status ${p.status}, created ${p.created_at}`);
  console.log(`Database host: ${p.database?.host || '?'} (version ${p.database?.version || '?'})`);

  console.log('\nPostgREST (exposed schemas):');
  // The config carries jwt_secret: print only the non-secret settings.
  try {
    const pg = await api(`/v1/projects/${ref}/postgrest`);
    console.log(`  db_schema: ${pg.db_schema}; db_extra_search_path: ${pg.db_extra_search_path}; max_rows: ${pg.max_rows}`);
  } catch (e) { console.log('  cannot read:', String(e).slice(0, 200)); }

  console.log('\nAuth settings (values hidden for secret-like keys):');
  let authConfig = null;
  try {
    const a = await api(`/v1/projects/${ref}/config/auth`);
    authConfig = a;
    const keep = /^(site_url|uri_allow_list|disable_signup|external_email_enabled|external_anonymous_users_enabled|mailer_autoconfirm|mailer_otp_exp|mailer_otp_length|smtp_host|smtp_port|smtp_user|smtp_sender_name|smtp_admin_email|smtp_max_frequency|rate_limit_email_sent|external_google_enabled|external_google_client_id|external_google_skip_nonce_check|password_min_length|jwt_exp|refresh_token_rotation_enabled|security_captcha_enabled|mfa_totp_enroll_enabled|external_github_enabled|external_apple_enabled|external_azure_enabled|hook_send_email_enabled|hook_send_email_uri)$/;
    const shown = Object.fromEntries(Object.entries(safe(a)).filter(([k]) => keep.test(k)));
    for (const [k, v] of Object.entries(shown)) console.log(`  ${k}: ${JSON.stringify(v)}`);
    // A boolean, but its name has "password" in it, which safe() hides: whether a password change asks for a reauthentication code (the hook refuses those).
    console.log(`  security_update_password_require_reauthentication: ${a.security_update_password_require_reauthentication === true}`);
    const providers = Object.entries(a).filter(([k, v]) => /^external_.*_enabled$/.test(k) && v === true).map(([k]) => k.replace(/^external_|_enabled$/g, ''));
    console.log(`  enabled providers: ${providers.join(', ') || '(none)'}`);
  } catch (e) { console.log('  cannot read:', String(e).slice(0, 200)); }

  // Set or empty, and whether each prints Auth's code (configure-auth
  // --templates-no-code takes it out); the text itself is never printed.
  if (authConfig) {
    console.log("\nAuth email templates (set or empty, and whether each prints Auth's code; never the text):");
    const version = await authVersion();
    console.log(`  ${authVersionLine(version)}`);
    for (const line of templateLines(templateStates(authConfig, version))) console.log(line);
  }

  console.log('\nSchemas (non-system):');
  table(await sql(`select nspname as schema, pg_get_userbyid(nspowner) as owner
    from pg_namespace where nspname not in ('pg_catalog','information_schema','pg_toast')
    and nspname not like 'pg_temp%' and nspname not like 'pg_toast%' order by 1`));

  console.log('\nTables (row estimates):');
  table(await sql(`select n.nspname as schema, c.relname as "table", c.reltuples::bigint as est_rows,
      pg_size_pretty(pg_total_relation_size(c.oid)) as size, c.relrowsecurity as rls
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema','pg_toast','extensions','realtime','vault','supabase_functions','graphql','graphql_public','pgsodium','pgsodium_masks','net','cron','supabase_migrations')
    order by 1,2`));

  console.log('\nAuth users:');
  table(await sql(`select count(*)::int as users, count(*) filter (where last_sign_in_at > now() - interval '30 days')::int as active_30d,
    min(created_at)::date as first, max(created_at)::date as last from auth.users`));

  console.log('\nStorage buckets:');
  try { table(await sql(`select id, public, created_at::date as created from storage.buckets order by 1`)); }
  catch (e) { console.log('  cannot read:', String(e).slice(0, 120)); }

  console.log('\nExtensions:');
  table(await sql(`select extname as name, extversion as version from pg_extension order by 1`));

  console.log('\nCron jobs (pg_cron):');
  try { table(await sql(`select jobid, jobname, schedule, active from cron.job order by 1`)); }
  catch { console.log('  pg_cron not installed'); }

  console.log('\nEdge functions:');
  try { table((await api(`/v1/projects/${ref}/functions`)).map((f) => ({ slug: f.slug, status: f.status, version: f.version, updated: f.updated_at }))); }
  catch (e) { console.log('  cannot read:', String(e).slice(0, 200)); }

  console.log('\nFunction secret names:');
  try { table((await api(`/v1/projects/${ref}/secrets`)).map((s) => ({ name: s.name }))); }
  catch (e) { console.log('  cannot read:', String(e).slice(0, 200)); }

  console.log('\nPlatform migrations recorded:');
  try { table(await sql(`select app, file, left(sha256, 12) as sha256, applied_at from platform.migrations order by app, file`)); }
  catch { console.log('  platform.migrations does not exist yet (run apply-shared)'); }
}

async function runFile(file) {
  if (!file || !fs.existsSync(file)) fail(`sql: file not found: ${file}`);
  const text = fs.readFileSync(file, 'utf8');
  console.log(`Running ${file} (${text.length} chars)`);
  const rows = await sql(text);
  console.log(`Done. ${Array.isArray(rows) ? rows.length : 0} row(s) returned.`);
  if (Array.isArray(rows) && rows.length) table(rows.slice(0, 50));
}

// ---- migrations -----------------------------------------------------------

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

// Recorded files for one app. On the very first run the table does not exist
// yet (the shared SQL creates it), which reads as an empty record.
async function recorded(app) {
  try {
    const rows = await sql(`select file, sha256 from platform.migrations where app = ${lit(app)}`);
    return new Map((Array.isArray(rows) ? rows : []).map((r) => [r.file, r.sha256]));
  } catch (e) {
    if (/does not exist/i.test(String(e.message))) return new Map();
    throw e;
  }
}

async function record(app, file, hash) {
  await sql(`insert into platform.migrations (app, file, sha256) values (${lit(app)}, ${lit(file)}, ${lit(hash)})
    on conflict (app, file) do update set sha256 = excluded.sha256, applied_at = now()`);
}

/**
 * Applies every .sql file of a directory in name order, recording each in
 * platform.migrations. `onChanged` says what to do with a file whose recorded
 * hash differs from its content: 'rerun' (shared SQL is idempotent by
 * contract) or 'refuse' (an app migration that ran must not be edited).
 */
async function applyDir(app, dir, onChanged) {
  if (!fs.existsSync(dir)) fail(`${app}: no directory ${path.relative(ROOT, dir)}`);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  if (!files.length) { console.log(`${app}: no .sql files in ${path.relative(ROOT, dir)}`); return; }
  const done = await recorded(app);
  let applied = 0;
  for (const file of files) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    const hash = sha256(text);
    const had = done.get(file);
    if (had === hash) { console.log(`  skip ${file} (already applied, ${hash.slice(0, 12)})`); continue; }
    if (had && onChanged === 'refuse') {
      fail(`${app}: ${file} was applied with sha256 ${had.slice(0, 12)} but now hashes ${hash.slice(0, 12)}. A migration that has run must not change: add a new numbered file instead.`);
    }
    console.log(`  ${had ? 'rerun' : 'apply'} ${file} (${text.length} chars, ${hash.slice(0, 12)})`);
    await sql(text);
    await record(app, file, hash);
    applied += 1;
  }
  console.log(`${app}: ${applied} file(s) applied, ${files.length - applied} skipped.`);
}

async function applyShared() {
  await applyDir('platform', path.join(ROOT, 'platform', 'supabase', 'shared'), 'rerun');
}

async function migrate(slug) {
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) fail('migrate: give an app slug, e.g. migrate donation-receipts');
  await applyDir(slug, path.join(ROOT, slug, 'supabase', 'migrations'), 'refuse');
}

// ---- PostgREST ------------------------------------------------------------

async function exposeSchema(schema) {
  if (!schema || !/^[a-z_][a-z0-9_]*$/.test(schema)) fail('expose-schema: give a schema name, e.g. expose-schema app_my_app');
  const pg = await api(`/v1/projects/${ref}/postgrest`);
  const before = String(pg.db_schema || '');
  const list = before.split(',').map((s) => s.trim()).filter(Boolean);
  console.log(`db_schema before: ${before}`);
  // --reapply: the stored list already has the schema but the API still answers
  // PGRST106 (seen 10 Nov: PostgREST was not restarted after the PATCH), so
  // send the same list again to make Supabase reconfigure PostgREST.
  if (list.includes(schema) && !flags.has('--reapply')) { console.log(`${schema} is already exposed; nothing to do (add --reapply to send the list again).`); return; }
  const after = (list.includes(schema) ? list : [...list, schema]).join(',');
  // PATCH only this one field; the config also carries jwt_secret, never sent back or printed.
  await api(`/v1/projects/${ref}/postgrest`, { method: 'PATCH', body: JSON.stringify({ db_schema: after }) });
  const check = await api(`/v1/projects/${ref}/postgrest`);
  console.log(`db_schema after:  ${check.db_schema}`);
  await waitServed(schema, after);
}

/**
 * Takes an app schema off the Data API's list, the first step of retiring an
 * app (then drop it with `sql`: PostgREST must not be left listing a schema
 * that no longer exists). Only app_* schemas; the rest of the list is sent
 * back unchanged.
 */
async function unexposeSchema(schema) {
  if (!schema || !/^app_[a-z0-9_]+$/.test(schema)) fail('unexpose-schema: give an app schema, e.g. unexpose-schema app_my_app');
  const pg = await api(`/v1/projects/${ref}/postgrest`);
  const before = String(pg.db_schema || '');
  const list = before.split(',').map((s) => s.trim()).filter(Boolean);
  console.log(`db_schema before: ${before}`);
  if (!list.includes(schema)) { console.log(`${schema} is not exposed; nothing to do.`); return; }
  const after = list.filter((s) => s !== schema).join(',');
  await api(`/v1/projects/${ref}/postgrest`, { method: 'PATCH', body: JSON.stringify({ db_schema: after }) });
  const check = await api(`/v1/projects/${ref}/postgrest`);
  console.log(`db_schema after:  ${check.db_schema}`);
  if (String(check.db_schema || '').split(',').map((s) => s.trim()).includes(schema)) fail(`${schema} is still exposed`);
}

/**
 * Waits until the Data API serves `schema` (any answer but PGRST106, "Invalid
 * schema"). On 10 Nov the stored list had the new schema but PostgREST kept
 * the old one for 25 minutes, until the same list was sent again; so after
 * 60 seconds the list is sent once more, then a warning is printed.
 */
async function waitServed(schema, list, { tries = 12, delayMs = 5000 } = {}) {
  let anonKey = '';
  try { anonKey = JSON.parse(fs.readFileSync(path.join(ROOT, 'platform', 'supabase.json'), 'utf8')).anonKey || ''; } catch { /* no public key file */ }
  if (!anonKey || !url) { console.log('Not checking the Data API (no platform/supabase.json anon key or SUPABASE_URL).'); return; }
  const served = async () => {
    const res = await fetch(`${url.replace(/\/$/, '')}/rest/v1/`, { headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, 'accept-profile': schema } });
    const text = await res.text();
    return !text.includes('PGRST106');
  };
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < tries; i++) {
      if (await served()) { console.log(`The Data API serves ${schema}.`); return; }
      await new Promise((r) => setTimeout(r, delayMs));
    }
    if (round === 0) {
      console.log(`The Data API does not serve ${schema} yet; sending the list again.`);
      await api(`/v1/projects/${ref}/postgrest`, { method: 'PATCH', body: JSON.stringify({ db_schema: list }) });
    }
  }
  console.log(`::warning::The Data API still does not serve ${schema}; run Supabase admin expose-schema ${schema} --reapply later.`);
}

// ---- Schema security check -------------------------------------------------

/**
 * SQL expression: the exact row count of table `<alias>.relname` in schema n,
 * run as the current role. `count(*)` names no column, so PostgreSQL allows it
 * to a role with SELECT on any one column (execMain.c, ExecCheckOneRelPerms:
 * "allow the query if we have SELECT on any column of the rel, as per SQL
 * spec"); `count(t)`, a whole-row reference, would need every column. Keep it
 * `count(*)`, so a table with only column-level grants is counted too.
 */
const ROWS = (alias) => `(xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, ${alias}.relname), false, true, '')))[1]::text::int`;

/**
 * SQL expression: true when `role` holds `privilege` on table c or on any of
 * its columns. has_table_privilege alone is false for a role that holds only
 * column-level grants, such as `grant select (id, name) on t to authenticated`.
 * SELECT, INSERT, UPDATE and REFERENCES have a column form; DELETE does not.
 */
const anyColumn = (role, privilege) => `has_any_column_privilege(${lit(role)}, c.oid, ${lit(privilege)})`;

/** Pure: SQL (run as postgres) describing every table and risky function of `schema`. */
export function schemaFactsSql(schema) {
  const s = lit(schema);
  return `select json_build_object(
  'tables', (select coalesce(json_agg(t order by t.name), '[]'::json) from (
    select c.relname as name, c.relrowsecurity as rls,
      (select count(*) from pg_policies p where p.schemaname = n.nspname and p.tablename = c.relname)::int as policies,
      (${anyColumn('anon', 'SELECT')} or ${anyColumn('anon', 'INSERT')}
        or ${anyColumn('anon', 'UPDATE')} or has_table_privilege('anon', c.oid, 'DELETE')) as anon_access,
      ${ROWS('c')} as rows
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = ${s} and c.relkind in ('r', 'p')) t),
  'definers', (select coalesce(json_agg(p.proname order by p.proname), '[]'::json)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = ${s} and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) cfg where cfg like 'search_path=%'))
) as result;`;
}

/**
 * Pure: SQL that counts, per table of `schema`, the rows a signed-in user with
 * id `uid` (nobody's real id) can see. SET LOCAL keeps the role and claims to
 * this transaction, which the API ends; nothing is written. Every table the
 * role can select from, wholly or by some columns, is counted; a table it
 * cannot read at all is left out, since counting it would fail the query.
 */
export function strangerSql(schema, uid) {
  const claims = JSON.stringify({ sub: uid, role: 'authenticated' });
  return `begin;
set local role authenticated;
set local request.jwt.claims = ${lit(claims)};
set local request.jwt.claim.sub = ${lit(uid)};
select coalesce(json_object_agg(c.relname, ${ROWS('c')}), '{}'::json) as result
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = ${lit(schema)} and c.relkind in ('r', 'p') and ${anyColumn('authenticated', 'SELECT')};`;
}

/** Pure: the first `result` value anywhere in a query response. */
export function queryResult(resp) {
  if (Array.isArray(resp)) {
    for (const item of resp) {
      const r = queryResult(item);
      if (r !== undefined) return r;
    }
    return undefined;
  }
  if (resp && typeof resp === 'object' && 'result' in resp) {
    return typeof resp.result === 'string' ? JSON.parse(resp.result) : resp.result;
  }
  return undefined;
}

/**
 * Tables every signed-in user is meant to read, so a stranger seeing their
 * rows is by design, not a leak. Keep this list short and say why.
 */
export const SHARED_TABLES = {
  'platform.llm_apps': 'which apps use the gateway, with their models and caps; no secrets (policy llm_apps_select_authenticated, shared/0001)',
  'app_udebt.repositories': 'public GitHub repositories udebt has analysed (URL, name, licence); no personal data (udebt 0001/0002)',
  'app_udebt.analyses': 'analyses of public repositories, shared with every signed-in person by design (owner, 15 Nov); no answers or personal data (udebt 0002)',
};

/**
 * Pure: findings from the facts, the stranger's view and the advisor lints.
 * Errors fail the check; notes say what could not be exercised.
 */
export function schemaFindings(schema, facts, visible, lints) {
  const errors = [];
  const warnings = [];
  const notes = [];
  for (const t of facts?.tables ?? []) {
    if (!t.rls) errors.push(`${schema}.${t.name}: row level security is off`);
    else if (!t.policies) warnings.push(`${schema}.${t.name}: RLS is on but has no policy, so the app cannot use it`);
    if (t.anon_access) errors.push(`${schema}.${t.name}: the anon role has access to the table or some of its columns (share rows through a security definer function instead)`);
    const seen = visible?.[t.name];
    const shared = SHARED_TABLES[`${schema}.${t.name}`];
    if (typeof seen === 'number' && seen > 0) {
      if (shared) notes.push(`${schema}.${t.name}: a signed-in stranger sees ${seen} of ${t.rows} row(s), by design: ${shared}`);
      else errors.push(`${schema}.${t.name}: a signed-in stranger sees ${seen} of ${t.rows} row(s)`);
    }
    if (!t.rows) notes.push(`${schema}.${t.name}: no rows yet, so the stranger check had nothing to see`);
  }
  for (const fn of facts?.definers ?? []) errors.push(`${schema}.${fn}(): security definer without a fixed search_path`);
  for (const l of lints ?? []) {
    if (l?.metadata?.schema !== schema) continue;
    const line = `advisor ${l.level}: ${l.title || l.name}${l.metadata?.name ? ` (${l.metadata.name})` : ''}`;
    if (String(l.level).toUpperCase() === 'ERROR') errors.push(line);
    else warnings.push(line);
  }
  return { errors, warnings, notes };
}

async function checkSchema(schema) {
  if (!schema || !/^[a-z_][a-z0-9_]*$/.test(schema)) fail('check-schema: give a schema name, e.g. check-schema app_my_app');
  const facts = queryResult(await sql(schemaFactsSql(schema)));
  if (!facts?.tables?.length) { console.log(`${schema} has no tables; nothing to check.`); return; }
  console.log(`${schema}: ${facts.tables.map((t) => `${t.name} (${t.rows} row(s), RLS ${t.rls ? 'on' : 'OFF'}, ${t.policies} polic${t.policies === 1 ? 'y' : 'ies'})`).join('; ')}`);
  const visible = queryResult(await sql(strangerSql(schema, crypto.randomUUID())));
  console.log(`A signed-in stranger sees: ${JSON.stringify(visible ?? {})}`);
  let lints = [];
  try {
    const adv = await api(`/v1/projects/${ref}/advisors/security`);
    lints = Array.isArray(adv) ? adv : (adv?.lints ?? []);
  } catch (e) {
    console.log(`::warning::Security advisor not read: ${String(e.message || e).slice(0, 200)}`);
  }
  const { errors, warnings, notes } = schemaFindings(schema, facts, visible, lints);
  for (const n of notes) console.log(`note: ${n}`);
  for (const w of warnings) console.log(`::warning::${w}`);
  for (const e of errors) console.log(`::error::${e}`);
  if (errors.length) process.exit(1);
  console.log(`${schema}: security check passed.`);
}

// ---- Auth -----------------------------------------------------------------

const HINTWISE_REDIRECT = 'https://*.hintwise.org/**';
/** Auth's own email code: the Management API takes 6 to 10 digits, and Auth falls back to 6 outside that range. */
export const OTP_LENGTH_MIN = 6;
export const OTP_LENGTH_MAX = 10;
/** Pure: true for a length configure-auth may set. */
export const isOtpLength = (n) => Number.isInteger(n) && n >= OTP_LENGTH_MIN && n <= OTP_LENGTH_MAX;

/**
 * Pure: the --otp-length flag's value as a number, undefined without the
 * flag, or an error message for anything but a whole number from 6 to 10
 * (digits only: "10", not "1e1" or "10.0").
 * @param {string | undefined} text
 * @returns {{ value?: number, error?: string }}
 */
export function parseOtpLength(text) {
  if (text === undefined) return {};
  const value = /^\d{1,2}$/.test(text) ? Number(text) : NaN;
  if (!isOtpLength(value)) return { error: `--otp-length wants a whole number of digits from ${OTP_LENGTH_MIN} to ${OTP_LENGTH_MAX}, got ${JSON.stringify(text)}` };
  return { value };
}

/**
 * Pure: the lines configure-auth prints about Auth's code when --otp-length
 * is given: the length now and the expiry kept, as numbers only.
 */
export function otpLines(current, otpLength) {
  if (otpLength === undefined) return [];
  const len = current?.mailer_otp_length ?? null;
  const exp = current?.mailer_otp_exp ?? null;
  return [
    `Auth's email code: mailer_otp_length ${JSON.stringify(len)}${len === otpLength ? ' (already as wanted)' : ` -> ${otpLength}`}; mailer_otp_exp ${JSON.stringify(exp)} (not changed)`,
  ];
}

/**
 * Pure: true when configure-auth sends mailer_otp_length and nothing else:
 * --otp-length without --google or --email-rate, the flags that widen the
 * patch. The usual settings are then left alone, smtp_pass above all: the
 * GET answers it only as a digest, never the key, so comparing it with
 * RESEND_API would rewrite it on every run.
 * @param {{ google?: boolean, emailRate?: number, otpLength?: number }} [opts]
 */
export const otpOnly = ({ google = false, emailRate, otpLength } = {}) => otpLength !== undefined && !google && emailRate === undefined;

/**
 * Pure: the additive PATCH for config/auth given the current config. With
 * --otp-length alone (otpOnly), only mailer_otp_length, and only when it
 * differs.
 * @param {Record<string, unknown>} current
 * @param {Record<string, string | undefined>} env
 * @param {{ google?: boolean, emailRate?: number, otpLength?: number }} [opts]
 */
export function authPatch(current, env, { google = false, emailRate, otpLength } = {}) {
  const patch = {};
  const want = (k, v) => { if (current[k] !== v) patch[k] = v; };
  if (otpLength !== undefined && !isOtpLength(otpLength)) throw new Error(`otpLength must be a whole number from ${OTP_LENGTH_MIN} to ${OTP_LENGTH_MAX}, got ${otpLength}`);
  if (otpOnly({ google, emailRate, otpLength })) {
    want('mailer_otp_length', otpLength);
    return patch;
  }

  const allow = String(current.uri_allow_list || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allow.includes(HINTWISE_REDIRECT)) patch.uri_allow_list = [...allow, HINTWISE_REDIRECT].join(',');

  want('external_email_enabled', true);
  want('smtp_host', 'smtp.resend.com');
  want('smtp_port', '465');
  want('smtp_user', 'resend');
  if (env.RESEND_API) want('smtp_pass', env.RESEND_API);
  want('smtp_admin_email', 'sign-in@hintwise.org');
  want('smtp_sender_name', 'HintWise');
  // Emails an hour for the whole project (every app shares it). Only ever
  // raised here: 30 by default, or --email-rate=N (owner, 10 Nov: 200).
  const rate = Number(current.rate_limit_email_sent);
  const wantRate = Math.max(30, Number.isInteger(emailRate) && emailRate > 0 ? emailRate : 30);
  if (!Number.isFinite(rate) || rate < wantRate) patch.rate_limit_email_sent = wantRate;
  // The digits of Auth's own email code (the hook never emails it; anyone with
  // the anon key can try it at /verify). Only with --otp-length; the expiry,
  // mailer_otp_exp, is never touched here.
  if (otpLength !== undefined) want('mailer_otp_length', otpLength);

  if (google) {
    want('external_google_enabled', true);
    if (env.HINTWISE_AUTH_GOOGLE_ID) want('external_google_client_id', env.HINTWISE_AUTH_GOOGLE_ID);
    if (env.HINTWISE_AUTH_GOOGLE_SECRET) want('external_google_secret', env.HINTWISE_AUTH_GOOGLE_SECRET);
  }
  return patch;
}

async function configureAuth() {
  const google = flags.has('--google');
  const dryRun = flags.has('--dry-run');
  const combination = configureAuthFlagProblem([...flags]);
  if (combination) fail(combination);
  if (flags.has(TEMPLATES_FLAG)) return configureTemplates(dryRun);
  if (google && !(process.env.HINTWISE_AUTH_GOOGLE_ID && process.env.HINTWISE_AUTH_GOOGLE_SECRET)) {
    fail('--google needs HINTWISE_AUTH_GOOGLE_ID and HINTWISE_AUTH_GOOGLE_SECRET');
  }
  const rateFlag = flags.has('--email-rate') ? '' : flagValue('--email-rate');
  const emailRate = rateFlag === undefined ? undefined : Number(rateFlag);
  if (rateFlag !== undefined && !(Number.isInteger(emailRate) && emailRate > 0 && emailRate <= 10000)) fail(`--email-rate wants a whole number of emails an hour, got ${rateFlag || '(nothing)'}`);
  const otp = parseOtpLength(flags.has('--otp-length') ? '' : flagValue('--otp-length'));
  if (otp.error) fail(otp.error);
  const opts = { google, emailRate, otpLength: otp.value };
  if (otpOnly(opts)) console.log('--otp-length alone: only mailer_otp_length is sent; every other auth setting is left as it is.');
  else if (!process.env.RESEND_API) console.log('::warning::RESEND_API is not set; smtp_pass will not be changed');
  const current = await api(`/v1/projects/${ref}/config/auth`);
  const patch = authPatch(current, process.env, opts);
  for (const line of otpLines(current, otp.value)) console.log(line);
  const keys = Object.keys(patch);
  if (!keys.length) { console.log('Auth config already as wanted; nothing to change.'); return; }
  console.log(`${dryRun ? 'Would change' : 'Changing'} ${keys.length} key(s):`);
  for (const k of keys) {
    if (SECRET_KEY.test(k)) console.log(`  ${k}: ${current[k] ? '(set)' : '(unset)'} -> (set)`);
    else console.log(`  ${k}: ${JSON.stringify(current[k] ?? null)} -> ${JSON.stringify(patch[k])}`);
  }
  if (dryRun) { console.log('Dry run: nothing sent.'); return; }
  await api(`/v1/projects/${ref}/config/auth`, { method: 'PATCH', body: JSON.stringify(patch) });
  const after = await api(`/v1/projects/${ref}/config/auth`);
  const shown = Object.fromEntries(Object.entries(safe(after)).filter(([k]) => keys.includes(k)));
  console.log('After:', JSON.stringify(shown));
  if (otp.value !== undefined) console.log(`After: mailer_otp_length ${JSON.stringify(after?.mailer_otp_length ?? null)}; mailer_otp_exp ${JSON.stringify(after?.mailer_otp_exp ?? null)}`);
}

// ---- Auth's email templates without the code ------------------------------
//
// Owner, 23 Nov 2026: "take code out". The Send Email hook sends every Auth
// email and never shows Auth's code (src/signin/README.md, "Auth's own
// code"); these templates are used only while the hook is off. inspect
// reports each one (set or empty, prints a code or not) and
// configure-auth --templates-no-code rewrites the ones that print the code.
// The template text is never printed.

export const TEMPLATES_FLAG = '--templates-no-code';
/** config/auth keys of Auth's email templates: a subject, or a body. */
export const TEMPLATE_KEY = /^mailer_(?:subjects_([a-z_]+)|templates_([a-z_]+)_content)$/;

/**
 * Auth's built-in subjects since v2.190.0 (supabase/auth
 * internal/mailer/templatemailer/templatemailer.go, defaultTemplateSubjects;
 * read 23 Nov 2026 at 10ef107): an empty mailer_subjects_<type> sends these.
 * Only reauthentication's prints the code.
 */
export const AUTH_DEFAULT_SUBJECTS = {
  invite: "You've been invited",
  confirmation: 'Confirm your email address',
  recovery: 'Reset your password',
  magic_link: 'Your sign-in link',
  email_change: 'Confirm your new email address',
  reauthentication: '{{ .Token }} is your verification code',
  password_changed_notification: 'Your password was changed',
  email_changed_notification: 'Your email address was changed',
  phone_changed_notification: 'Your phone number was changed',
  identity_linked_notification: 'A new sign-in method was linked to your account',
  identity_unlinked_notification: 'A sign-in method was removed from your account',
  mfa_factor_enrolled_notification: 'A new verification method was added to your account',
  mfa_factor_unenrolled_notification: 'A verification method was removed from your account',
};
/** The first Auth whose built-in bodies print the code in reauthentication only (305c1bf, #2517). */
export const AUTH_CODE_FREE_DEFAULTS = [2, 190, 0];
/** Built-in bodies that print the code since v2.190.0 ("<p>{{ .Token }}</p>"). */
export const DEFAULT_BODY_CODE_TYPES = ['reauthentication'];
/** Built-in bodies that print the code before v2.190.0 ("Alternatively, enter the code: {{ .Token }}"; reauthentication "Enter the code: {{ .Token }}"). */
export const OLD_DEFAULT_BODY_CODE_TYPES = ['invite', 'confirmation', 'recovery', 'magic_link', 'email_change', 'reauthentication'];
/**
 * Code-free bodies for the five link emails: Auth's own built-in bodies
 * since v2.190.0, written only where an empty body would print the code
 * (an Auth before v2.190.0, or one whose version cannot be read).
 */
export const AUTH_LINK_BODIES = {
  invite: `<h2>You've been invited</h2>\n\n<p>You've been invited to create an account. Follow the link below to accept.</p>\n<p><a href="{{ .ConfirmationURL }}">Accept invitation</a></p>`,
  confirmation: '<h2>Confirm your email address</h2>\n\n<p>Follow the link below to confirm this email address and finish signing up.</p>\n<p><a href="{{ .ConfirmationURL }}">Confirm email address</a></p>\n',
  recovery: `<h2>Reset your password</h2>\n\n<p>We received a request to reset your password. Follow the link below to choose a new one.</p>\n<p><a href="{{ .ConfirmationURL }}">Reset password</a></p>\n<p>If you didn't request this, you can safely ignore this email.</p>`,
  magic_link: '<h2>Your sign-in link</h2>\n\n<p>Follow the link below to sign in. This link expires shortly and can only be used once.</p>\n<p><a href="{{ .ConfirmationURL }}">Sign in</a></p>',
  email_change: `<h2>Confirm your new email address</h2>\n\n<p>Follow the link below to confirm {{ .NewEmail }} as your new email address.</p>\n<p><a href="{{ .ConfirmationURL }}">Confirm new email address</a></p>\n<p>If you didn't request this change, you can safely ignore this email.</p>`,
};
/** Reauthentication is nothing but the code: these replace it, in the words of the hook's refusal (src/signin/hook.ts CODE_ONLY_REFUSAL_MESSAGE). */
export const CODE_OFF_SENTENCE = 'Email confirmation codes are off. Sign out and back in, then make the change.';
export const CODE_OFF_SUBJECT = 'Email confirmation codes are off';
export const CODE_OFF_BODY = `<p>${CODE_OFF_SENTENCE}</p>\n`;

/** Pure: the kind (subject or content) and type of a template key, or null. */
export function templateKeyInfo(key) {
  const m = TEMPLATE_KEY.exec(key);
  if (!m) return null;
  return m[1] ? { kind: 'subject', type: m[1] } : { kind: 'content', type: m[2] };
}

/**
 * Pure: true when one Go template action (the text between {{ and }}) can
 * print Auth's code: the field .Token or .TokenNew of the data (spacing,
 * trim markers and $.Token too; not .TokenHash, not .Data.Token), index with
 * "Token", or the whole data (a bare . or $, which prints every field).
 * Comments print nothing.
 */
export function actionPrintsCode(inner) {
  const a = String(inner).replace(/^-(?=\s)/, '').replace(/(?<=\s)-$/, '').trim();
  if (a.startsWith('/*')) return false;
  if (/\bindex\b/.test(a) && /(["`])Token(?:New)?\1/.test(a)) return true;
  const code = a.replace(/"(?:[^"\\]|\\.)*"|`[^`]*`|'(?:[^'\\]|\\.)*'/g, '""');
  if (/(?<![\w)\]])\.Token(?:New)?(?!\w)/.test(code)) return true;
  return /(?<![\w)\]$])\.(?![\w.])/.test(code) || /(?<!\w)\$(?![\w.])/.test(code);
}

/** Pure: where each action that can print the code sits in a template, as [start, end) offsets. */
export function codeActions(text) {
  return [...String(text ?? '').matchAll(/\{\{([\s\S]*?)\}\}/g)]
    .filter((m) => actionPrintsCode(m[1]))
    .map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

/** Pure: true when a template's text can print Auth's code. */
export const printsCode = (text) => codeActions(text).length > 0;

/** A version: major.minor.patch and an optional pre-release (letters, digits, dots and hyphens only). */
const VERSION = /(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]{1,40})?/;

/**
 * Pure: whose built-in templates an Auth version has: 'new' (v2.190.0 or
 * later: only reauthentication prints the code), 'old' (before: the five
 * link emails' bodies too), or 'unknown' (counted as both): no version, or
 * a pre-release of 2.190.0 itself (2.190.0-rc.4), which may have either.
 */
export function authDefaultsEra(version) {
  const m = VERSION.exec(String(version ?? ''));
  if (!m) return 'unknown';
  const v = m.slice(1, 4).map(Number);
  const i = v.findIndex((n, k) => n !== AUTH_CODE_FREE_DEFAULTS[k]);
  if (i === -1) return m[4] ? 'unknown' : 'new';
  return v[i] > AUTH_CODE_FREE_DEFAULTS[i] ? 'new' : 'old';
}

/** Pure: Auth's version from the Management API's health answer for auth (rebuilt from its parts, so safe to print), or undefined. */
export function pickAuthVersion(rows) {
  const auth = Array.isArray(rows) ? rows.find((r) => r?.name === 'auth') : undefined;
  const m = VERSION.exec(String(auth?.info?.version ?? ''));
  return m ? `v${m[1]}.${m[2]}.${m[3]}${m[4] ?? ''}` : undefined;
}

/** Pure: the line that says which built-in templates were counted. */
export function authVersionLine(version) {
  const era = authDefaultsEra(version);
  const every = "counting every built-in template that prints the code in any version (reauthentication's subject and body; before v2.190.0 also the five link emails' bodies)";
  if (era === 'new') return `Auth ${version}: of Auth's built-in templates, only reauthentication's subject and body print the code.`;
  if (era === 'old') return `Auth ${version} is older than v2.190.0: the built-in bodies of invite, confirmation, recovery, magic_link, email_change and reauthentication print the code.`;
  if (version) return `Auth ${version} is a pre-release of v2.190.0, which may have either set of built-in templates: ${every}.`;
  return `Auth's version cannot be read: ${every}.`;
}

/** Pure: true when an empty template of this kind and type sends a built-in default that prints the code. */
export function defaultPrintsCode(kind, type, era) {
  const newer = kind === 'subject' ? printsCode(AUTH_DEFAULT_SUBJECTS[type]) : DEFAULT_BODY_CODE_TYPES.includes(type);
  const older = kind === 'content' && OLD_DEFAULT_BODY_CODE_TYPES.includes(type);
  if (era === 'new') return newer;
  if (era === 'old') return older;
  return newer || older;
}

/**
 * Pure: every Auth email template key the config holds, in its order: set
 * or empty (Auth's built-in default), and whether it prints the code.
 * @returns {{ key: string, kind: string, type: string, set: boolean, printsCode: boolean }[]}
 */
export function templateStates(config, version) {
  const era = authDefaultsEra(version);
  return Object.keys(config ?? {}).filter((k) => TEMPLATE_KEY.test(k)).map((key) => {
    const { kind, type } = templateKeyInfo(key);
    const text = config[key];
    const set = typeof text === 'string' && text !== '';
    return { key, kind, type, set, printsCode: set ? printsCode(text) : defaultPrintsCode(kind, type, era) };
  });
}

/** Pure: inspect's lines for the templates: names and booleans only, never the text. */
export function templateLines(states) {
  if (!states.length) return ['  (no mailer_subjects_* or mailer_templates_*_content key in the answer)'];
  const lines = states.map((s) => `  ${s.key}: ${s.set ? 'set' : "empty (Auth's default)"}; prints code: ${s.printsCode}`);
  const n = states.filter((s) => s.printsCode).length;
  lines.push(n ? `  ${n} template(s) print a code: configure-auth ${TEMPLATES_FLAG} --dry-run, then without --dry-run` : '  No template prints a code.');
  return lines;
}

// Elements one code is taken out with: the innermost of these around it.
const BLOCK_TAG = /<(\/?)(p|li|h[1-6]|pre|blockquote|td|th|div)\b[^>]*>/gi;
const LINE_BREAK = /\n|<br\s*\/?>/gi;
const LINK_VARS = ['ConfirmationURL', 'TokenHash', 'SiteURL', 'RedirectTo'];

// Block-level elements a cut may not take out unless they hold the code.
const OTHER_BLOCK = /<(\/?)(p|div|h[1-6]|table|ul|ol|li|section|blockquote)\b[^>]*>/gi;

/**
 * Pure: the elements of the given tags as [start, end) offsets, each open
 * tag matched to its close; one left open ends where its parent closes, or
 * at the end of the text (closed: false).
 */
function elementSpans(text, tags) {
  const open = [];
  const spans = [];
  for (const m of text.matchAll(tags)) {
    const name = m[2].toLowerCase();
    if (!m[1]) { open.push({ name, start: m.index }); continue; }
    let i = open.length - 1;
    while (i >= 0 && open[i].name !== name) i--;
    if (i < 0) continue;
    const end = m.index + m[0].length;
    spans.push({ start: open[i].start, end, closed: true });
    for (const o of open.splice(i).slice(1)) spans.push({ start: o.start, end, closed: false });
  }
  for (const o of open) spans.push({ start: o.start, end: text.length, closed: false });
  return spans;
}

/** Pure: the matched open and close tags of the block elements, as [start, end) offsets. */
const blockPairs = (text) => elementSpans(text, BLOCK_TAG).filter((s) => s.closed);

/** Pure: what to cut for one code action: its innermost block element, else its line; a lone element's whole line. */
function cutRange(text, { start, end }) {
  const around = blockPairs(text).filter((p) => p.start <= start && p.end >= end).sort((x, y) => (x.end - x.start) - (y.end - y.start))[0];
  let from;
  let to;
  if (around) ({ start: from, end: to } = around);
  else {
    from = 0;
    for (const m of text.slice(0, start).matchAll(LINE_BREAK)) from = m.index + m[0].length;
    const breaks = new RegExp(LINE_BREAK.source, 'gi');
    breaks.lastIndex = end;
    const next = breaks.exec(text);
    to = next ? next.index + next[0].length : text.length;
  }
  const lineStart = from === 0 ? 0 : text.lastIndexOf('\n', from - 1) + 1;
  const nl = text.indexOf('\n', to);
  const lineEnd = nl === -1 ? text.length : nl + 1;
  if (!text.slice(lineStart, from).trim() && !text.slice(to, lineEnd).trim()) return { from: lineStart, to: lineEnd };
  return { from, to };
}

/**
 * Pure: why one cut cannot go, or undefined. It must keep the template's
 * structure: its depth of {{ if }}, {{ range }}, {{ with }}, {{ define }} and
 * {{ block }} never goes below zero, no {{ else }} sits at depth zero, and it
 * ends at depth zero. And every other block-level element in it must hold
 * the code too, so a wrapper never goes with the code.
 */
export function cutProblem(cut) {
  let depth = 0;
  const actions = cut.replace(/\{\{-?\s*\/\*[\s\S]*?\*\/\s*-?\}\}/g, '');
  for (const m of actions.matchAll(/\{\{-?\s*(if|range|with|define|block|else|end)\b/g)) {
    if (m[1] === 'end') depth--;
    else if (m[1] !== 'else') depth++;
    if (depth < 0) return 'the block around the code holds an {{ end }} whose {{ if }}, {{ range }} or {{ with }} is outside it';
    if (m[1] === 'else' && depth === 0) return 'the block around the code holds an {{ else }} whose {{ if }}, {{ range }} or {{ with }} is outside it';
  }
  if (depth !== 0) return 'the block around the code opens an {{ if }}, {{ range }} or {{ with }} whose {{ end }} is outside it';
  const codes = codeActions(cut);
  if (elementSpans(cut, OTHER_BLOCK).some((s) => !codes.some((c) => c.start >= s.start && c.end <= s.end))) return 'taking the code out would take another block element out too';
  return undefined;
}

/**
 * Pure: where a cut starts once the label just before it goes too: a block
 * element, or a line with no tag, whose text ends in "code:" (any case),
 * with no template action and no link. Otherwise the cut's own start.
 */
function withLabel(text, from) {
  const end = text.slice(0, from).replace(/\s+$/, '').length;
  const label = blockPairs(text).find((p) => p.end === end);
  let start;
  if (label) start = label.start;
  else if (text.slice(end, from).includes('\n')) start = end === 0 ? 0 : text.lastIndexOf('\n', end - 1) + 1;
  else return from;
  const fragment = text.slice(start, end);
  if (/\{\{|href/i.test(fragment) || (!label && /</.test(fragment)) || elementSpans(fragment, OTHER_BLOCK).length > 1) return from;
  if (!/code:$/i.test(fragment.replace(/<[^>]*>/g, '').trim())) return from;
  const lineStart = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  return text.slice(lineStart, start).trim() ? start : lineStart;
}

const countOf = (list, x) => list.filter((y) => y === x).length;
const hrefs = (text) => [...text.matchAll(/\bhref\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi)].map((m) => m[1]);
const linkVars = (text) => [...text.matchAll(/\{\{([\s\S]*?)\}\}/g)].flatMap((m) => LINK_VARS.filter((v) => new RegExp(`\\.${v}(?!\\w)`).test(m[1])));

/**
 * Pure: a template body without the code: each block element (or line)
 * that holds the code is taken out, with a label just before it ("Or enter
 * this code:"), and nothing else. Refused, with a reason and never the
 * text, when that would also take out a link (an href, or ConfirmationURL,
 * TokenHash, SiteURL or RedirectTo) or another block element, break an
 * {{ if }}/{{ range }}/{{ with }}, or leave nothing.
 * @returns {{ text?: string, error?: string }}
 */
export function withoutCode(text) {
  let out = String(text);
  for (let spans = codeActions(out); spans.length; spans = codeActions(out)) {
    const { from, to } = cutRange(out, spans[0]);
    const problem = cutProblem(out.slice(from, to));
    if (problem) return { error: problem };
    out = out.slice(0, withLabel(out, from)) + out.slice(to);
  }
  out = out.replace(/\n{3,}/g, '\n\n');
  if (!/\s$/.test(text)) out = out.replace(/\s+$/, '');
  const before = { h: hrefs(text), v: linkVars(text) };
  const after = { h: hrefs(out), v: linkVars(out) };
  if (before.h.some((h) => countOf(after.h, h) < countOf(before.h, h)) || before.v.some((v) => countOf(after.v, v) < countOf(before.v, v))) {
    return { error: 'taking the code out would take a link out too' };
  }
  if (!after.h.length && !after.v.length && !out.replace(/<[^>]*>|\{\{[\s\S]*?\}\}/g, '').trim()) return { error: 'nothing but the code would be left' };
  return { text: out };
}

/**
 * Pure: the code-free text for one template that prints the code, and how
 * it was made ('replaced', 'default' for an empty one, or 'cut').
 * Reauthentication, nothing but the code, gets CODE_OFF_SUBJECT and
 * CODE_OFF_BODY; another subject gets Auth's built-in subject for its type;
 * an empty link-email body gets Auth's own code-free body (AUTH_LINK_BODIES);
 * a set body loses the elements that hold the code (withoutCode).
 * @returns {{ text?: string, how?: string, error?: string }}
 */
export function codeFreeTemplate({ kind, type, set }, text) {
  const how = set ? 'replaced' : 'default';
  if (type === 'reauthentication') return { text: kind === 'subject' ? CODE_OFF_SUBJECT : CODE_OFF_BODY, how };
  if (kind === 'subject') return AUTH_DEFAULT_SUBJECTS[type] ? { text: AUTH_DEFAULT_SUBJECTS[type], how } : { error: 'no code-free subject is known for this type' };
  if (!set) return AUTH_LINK_BODIES[type] ? { text: AUTH_LINK_BODIES[type], how } : { error: 'no code-free body is known for this type' };
  const r = withoutCode(text);
  return r.error ? r : { text: r.text, how: 'cut' };
}

/**
 * Pure: the PATCH for --templates-no-code: only the template keys that print
 * the code, each with its code-free text; per key, how it was made and how
 * many characters were removed, kept and written; and the keys that cannot
 * be rewritten safely (key and reason, never the text). Nothing else, ever.
 * @returns {{ patch: Record<string, string>, changes: { key: string, how: string, removed: number, kept: number, written: number }[], problems: { key: string, reason: string }[] }}
 */
export function templatesPatch(config, version) {
  /** @type {Record<string, string>} */
  const patch = {};
  const changes = [];
  const problems = [];
  for (const s of templateStates(config, version)) {
    if (!s.printsCode) continue;
    const old = s.set ? config[s.key] : '';
    const r = codeFreeTemplate(s, old);
    if (r.error) { problems.push({ key: s.key, reason: r.error }); continue; }
    patch[s.key] = r.text;
    const kept = r.how === 'cut' ? r.text.length : 0;
    changes.push({ key: s.key, how: r.how, removed: old.length - kept, kept, written: r.text.length });
  }
  return { patch, changes, problems };
}

/** Pure: the line for one key: its name, how it changes and character counts, never the text. */
export function changeLine({ key, how, removed, kept, written }) {
  if (how === 'cut') return `  ${key}: prints code -> no code (cut: ${removed} characters removed, ${kept} kept)`;
  if (how === 'replaced') return `  ${key}: prints code -> no code (replaced: ${removed} characters removed, 0 kept, ${written} written)`;
  return `  ${key}: prints code -> no code (empty, Auth's default: ${written} characters written)`;
}

/** configure-auth's flags: switches, and flags that take =N. Any other is refused before any API call. */
export const CONFIGURE_AUTH_SWITCHES = ['--dry-run', '--google', TEMPLATES_FLAG];
export const CONFIGURE_AUTH_VALUES = ['--email-rate', '--otp-length'];

/**
 * Pure: why configure-auth cannot run with these flags, or undefined. A
 * flag it does not know (--template-no-code, --dryrun) is refused: a typo
 * would otherwise run the full additive patch, smtp_pass included. A switch
 * takes no value. --templates-no-code runs alone, with --dry-run at most:
 * never in one PATCH with --otp-length, --google or --email-rate (the last
 * two widen it to smtp_pass and the rest). The values of --email-rate and
 * --otp-length are checked by configure-auth itself.
 */
export function configureAuthFlagProblem(flagList) {
  const name = (f) => f.split('=')[0];
  const unknown = flagList.filter((f) => !CONFIGURE_AUTH_SWITCHES.includes(name(f)) && !CONFIGURE_AUTH_VALUES.includes(name(f)));
  if (unknown.length) return `configure-auth does not know ${unknown.map((f) => JSON.stringify(name(f))).join(', ')}; it takes --dry-run, --google, --email-rate=N, --otp-length=N or ${TEMPLATES_FLAG}`;
  const valued = flagList.filter((f) => CONFIGURE_AUTH_SWITCHES.includes(name(f)) && f.includes('='));
  if (valued.length) return `${valued.map(name).join(', ')} takes no value`;
  if (!flagList.includes(TEMPLATES_FLAG)) return undefined;
  const others = flagList.filter((f) => f !== TEMPLATES_FLAG && f !== '--dry-run').map(name);
  if (others.length) return `${TEMPLATES_FLAG} runs alone (with --dry-run at most), not with ${others.join(', ')}: run --otp-length, --google or --email-rate in a run of its own`;
  return undefined;
}

/** Auth's version as the Management API's health check reports it, or undefined. */
async function authVersion() {
  try { return pickAuthVersion(await api(`/v1/projects/${ref}/health?services=auth`)); }
  catch { return undefined; }
}

async function configureTemplates(dryRun) {
  console.log(`${TEMPLATES_FLAG}: only the Auth email templates that print a code are sent; every other auth setting is left as it is.`);
  const version = await authVersion();
  console.log(authVersionLine(version));
  // The real run writes only what a known version says; the dry run (and
  // inspect) show the cautious answer, so the owner can compare the two.
  if (!dryRun && authDefaultsEra(version) === 'unknown') fail(`${TEMPLATES_FLAG}: nothing sent: Auth's version is not known; run it again once the version line names a release`);
  const current = await api(`/v1/projects/${ref}/config/auth`);
  const { patch, changes, problems } = templatesPatch(current, version);
  const keys = Object.keys(patch);
  if (!keys.length && !problems.length) { console.log('No Auth email template prints a code; nothing to change.'); return; }
  if (keys.length) {
    console.log(`${dryRun || problems.length ? 'Would change' : 'Changing'} ${keys.length} key(s):`);
    for (const c of changes) console.log(changeLine(c));
  }
  if (problems.length) {
    console.log(`Cannot take the code out of ${problems.length} key(s) safely (edit them by hand in the dashboard, then run this again):`);
    for (const p of problems) console.log(`  ${p.key}: prints code -> ${p.reason}`);
    fail(`${TEMPLATES_FLAG}: nothing sent; ${problems.map((p) => p.key).join(', ')} cannot be rewritten safely`);
  }
  if (dryRun) { console.log('Dry run: nothing sent.'); return; }
  await api(`/v1/projects/${ref}/config/auth`, { method: 'PATCH', body: JSON.stringify(patch) });
  const after = templateStates(await api(`/v1/projects/${ref}/config/auth`), version).filter((s) => keys.includes(s.key));
  console.log(`After: ${after.map((s) => `${s.key} ${s.set ? 'set' : 'empty'}, prints code: ${s.printsCode}`).join('; ')}`);
  const still = keys.filter((k) => !after.some((s) => s.key === k && s.set && !s.printsCode));
  if (still.length) fail(`${TEMPLATES_FLAG}: after the PATCH, ${still.join(', ')} still print a code or did not change`);
}

// ---- Keys -----------------------------------------------------------------

/** Pure: picks the public anon/publishable key out of the api-keys listing. */
export function pickAnonKey(keys) {
  const list = Array.isArray(keys) ? keys : [];
  const hit = list.find((k) => k?.name === 'anon' || k?.type === 'publishable' || k?.name === 'publishable'
    || (typeof k?.api_key === 'string' && k.api_key.startsWith('sb_publishable_')));
  return hit && typeof hit.api_key === 'string' ? hit.api_key : null;
}

/** Pure: platform/supabase.json with url and anonKey first, keeping any other public value it already has. */
export function publicClientFile(existing, publicUrlValue, anonKey) {
  const rest = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
  const others = Object.fromEntries(Object.entries(rest).filter(([k]) => k !== 'url' && k !== 'anonKey'));
  return { url: publicUrlValue, anonKey, ...others };
}

async function keys() {
  const list = await api(`/v1/projects/${ref}/api-keys`);
  const anon = pickAnonKey(list);
  if (!anon) {
    console.log('Could not find an anon or publishable key with an api_key field. Key names:');
    table((Array.isArray(list) ? list : []).map((k) => ({ name: k?.name, type: k?.type ?? '' })));
    fail('keys: endpoint shape differs from the expected [{name, api_key}] list');
  }
  // The anon key is public by design (it is shipped in every app's bundle);
  // the service_role key in the same listing is never printed. Once the custom
  // domain is active, apps use it (docs/platform.md section 2, step 7).
  // Other public values already in the file (turnstileSiteKey) are kept.
  let existing = {};
  try { existing = JSON.parse(fs.readFileSync(path.join(ROOT, 'platform', 'supabase.json'), 'utf8')); } catch { /* no file yet */ }
  const out = publicClientFile(existing, publicUrl(await hostnameConfig(), url || `https://${ref}.supabase.co`), anon);
  const json = JSON.stringify(out, null, 2) + '\n';
  console.log('platform/supabase.json:');
  console.log(json);
  if (flags.has('--write')) {
    fs.writeFileSync(path.join(ROOT, 'platform', 'supabase.json'), json);
    console.log('Written to platform/supabase.json (commit it).');
  }
}

// ---- Usage ----------------------------------------------------------------

async function usage(daysArg) {
  const days = Math.max(1, Number(daysArg) || 1);
  const rows = await sql(`select platform.llm_usage_report(${days})::text as report`);
  const raw = Array.isArray(rows) ? rows[0]?.report : null;
  if (!raw) fail('usage: platform.llm_usage_report returned nothing (run apply-shared first)');
  const report = typeof raw === 'string' ? JSON.parse(raw) : raw;
  // Same renderer as the daily email (platform/llm-usage-report.mjs).
  const { renderText } = await import('./src/report/format.mjs');
  console.log(renderText(report, new Date()));
}

// ---- Custom domain (paid add-on) ------------------------------------------

/**
 * Pure: the DNS records Supabase wants for the custom hostname, from the GET
 * /custom-hostname response: the CNAME to the project, the ownership TXT and
 * the certificate TXT records (data.result.ownership_verification and
 * data.result.ssl.validation_records[].txt_name / txt_value).
 */
export function domainRecords(cfg, projectRef) {
  const host = String(cfg?.custom_hostname || '').toLowerCase();
  const result = cfg?.data?.result || {};
  const out = [];
  if (host) out.push({ type: 'CNAME', name: host, content: `${projectRef}.supabase.co` });
  const own = result.ownership_verification;
  if (own?.name && own?.value) out.push({ type: String(own.type || 'txt').toUpperCase(), name: String(own.name).toLowerCase(), content: String(own.value).trim() });
  for (const v of result.ssl?.validation_records || []) {
    if (v?.txt_name && v?.txt_value) out.push({ type: 'TXT', name: String(v.txt_name).toLowerCase(), content: String(v.txt_value).trim() });
  }
  return out;
}

/** Pure: one line on where the custom domain stands. */
export function domainSummary(cfg) {
  const r = cfg?.data?.result || {};
  const errs = [...(r.verification_errors || []), ...(r.ssl?.validation_errors || []).map((e) => e?.message || e)].filter(Boolean);
  return `${cfg?.custom_hostname || '(none)'}: ${cfg?.status || 'unknown'}; hostname ${r.status || '?'}, certificate ${r.ssl?.status || '?'}${errs.length ? `; errors: ${errs.join('; ')}` : ''}`;
}

const hostnameApi = (suffix = '', init) => api(`/v1/projects/${ref}/custom-hostname${suffix}`, init);

/** Pure: Supabase answers GET /custom-hostname with HTTP 400 before one is set up. */
export function isNoHostnameError(err) {
  return /HTTP 400\b/.test(String(err?.message || err)) && /no custom hostname configuration/i.test(String(err?.message || err));
}

/** Pure: the address apps should use: the custom domain once it is active, else the fallback. */
export function publicUrl(cfg, fallback) {
  const host = String(cfg?.custom_hostname || '').toLowerCase();
  return host && cfg?.status === '5_services_reconfigured' ? `https://${host}` : fallback;
}

/** The custom hostname configuration, or null when there is none yet. */
async function hostnameConfig() {
  try {
    return await hostnameApi();
  } catch (e) {
    if (isNoHostnameError(e)) return null;
    throw e;
  }
}

async function ensureRecords(records) {
  const cfToken = process.env.CLOUDFLARE_API_TOKEN;
  if (!cfToken) { console.log('::warning::CLOUDFLARE_API_TOKEN is not set: create these records by hand:'); records.forEach((r) => console.log(`  ${showRecord(r)}`)); return; }
  for (const want of records) {
    const zoneId = await zoneIdFor({ domain: want.name, token: cfToken });
    const have = await dnsRecords({ zoneId, name: want.name, token: cfToken });
    const same = have.find((r) => r.type === want.type && String(r.content).replace(/^"|"$/g, '').replace(/\.$/, '') === want.content.replace(/\.$/, ''));
    if (same) { console.log(`  ok      ${showRecord(same)}`); continue; }
    if (want.type === 'CNAME' && have.length) {
      console.log(`  ::warning::${want.name} already has ${have.map(showRecord).join(', ')}; not changed. It must be CNAME -> ${want.content}.`);
      continue;
    }
    const made = await cfApi(fetch, cfToken, `/zones/${zoneId}/dns_records`, {
      method: 'POST',
      body: JSON.stringify({ type: want.type, name: want.name, content: want.content, ttl: 60, proxied: false, comment: 'Supabase custom domain (platform/supabase-admin.mjs)' }),
    });
    console.log(`  created ${showRecord(made)}`);
  }
}

async function domainSetup(host) {
  const h = String(host || '').trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)) fail('domain-setup needs a hostname, e.g. auth.hintwise.org');
  let cfg = await hostnameConfig();
  if (cfg?.custom_hostname && cfg.custom_hostname !== h && cfg.status !== '1_not_started') {
    fail(`the project already has custom hostname ${cfg.custom_hostname} (${cfg.status}); remove it in the dashboard first`);
  }
  if (cfg?.custom_hostname !== h || cfg.status === '1_not_started') {
    await hostnameApi('/initialize', { method: 'POST', body: JSON.stringify({ custom_hostname: h }) });
    cfg = await hostnameApi();
  }
  console.log(domainSummary(cfg));
  const records = domainRecords(cfg, ref);
  console.log('DNS records:');
  await ensureRecords(records);
  try { await hostnameApi('/reverify', { method: 'POST' }); } catch (e) { console.log(`reverify: ${String(e.message).slice(0, 200)} (DNS can take a few minutes; run domain-status later)`); }
  console.log(domainSummary(await hostnameApi()));
  console.log(`Next: add https://${h}/auth/v1/callback to the Google client's Authorized redirect URIs (keep the supabase.co one), wait for status 4_origin_setup_completed (domain-status), then domain-activate --callbacks-ready.`);
}

async function domainStatus() {
  let cfg = await hostnameConfig();
  if (!cfg) { console.log('No custom hostname yet: run domain-setup <host>.'); return; }
  if (cfg?.status === '2_initiated' || cfg?.status === '3_challenge_verified') {
    try { await hostnameApi('/reverify', { method: 'POST' }); cfg = await hostnameApi(); } catch (e) { console.log(`reverify: ${String(e.message).slice(0, 200)}`); }
  }
  console.log(domainSummary(cfg));
  for (const r of domainRecords(cfg, ref)) console.log(`  needs ${showRecord({ ...r, proxied: false })}`);
}

async function domainActivate() {
  if (!flags.has('--callbacks-ready')) {
    fail('domain-activate switches Google sign-in to https://<host>/auth/v1/callback at once. Add that URI to every OAuth client of this project first, then re-run with --callbacks-ready.');
  }
  const cfg = await hostnameConfig();
  if (cfg?.status !== '4_origin_setup_completed') fail(`not ready to activate: ${domainSummary(cfg)}`);
  await hostnameApi('/activate', { method: 'POST' });
  console.log(domainSummary(await hostnameApi()));
  console.log(`Activated. Check sign-in with: check-google --base=https://${cfg.custom_hostname}`);
}

// ---- Google sign-in check -------------------------------------------------

/** Pure: client_id, redirect_uri and state from Supabase's redirect to Google, or null if it is not one. */
export function parseGoogleRedirect(location) {
  let u;
  try { u = new URL(location); } catch { return null; }
  if (u.hostname !== 'accounts.google.com') return null;
  const p = u.searchParams;
  return { clientId: p.get('client_id') || '', redirectUri: p.get('redirect_uri') || '', scope: p.get('scope') || '', state: p.get('state') || '' };
}

/**
 * Pure: where Supabase will send the user back after Google, read from the
 * payload of its state token (not verified: it is only for reporting, and it
 * is public in the sign-in URL anyway). Supabase falls back to the site URL
 * when the requested address is not in the redirect allow-list.
 */
export function stateReferrer(state) {
  const part = String(state || '').split('.')[1];
  if (!part) return null;
  try {
    const json = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return typeof json.referrer === 'string' ? json.referrer : typeof json.redirect_to === 'string' ? json.redirect_to : null;
  } catch { return null; }
}

/** Pure: Google's verdict on the client and callback, from one response (status, URL, body). */
export function googleVerdict(status, pageUrl, body) {
  let text = String(body || '');
  try {
    const u = new URL(pageUrl);
    const authError = u.searchParams.get('authError');
    if (authError) text += ' ' + Buffer.from(authError.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    if (/\/oauth\/error/.test(u.pathname) && !text) text = 'oauth error';
  } catch { /* not a URL */ }
  if (/redirect_uri_mismatch/i.test(text)) return 'redirect_uri_mismatch';
  if (/invalid_client|deleted_client|OAuth client was not found/i.test(text)) return 'invalid_client';
  if (/org_internal|admin_policy_enforced|access_denied/i.test(text)) return 'blocked';
  if (/\/oauth\/error/.test(String(pageUrl))) return 'error';
  if (status >= 200 && status < 400) return 'ok';
  return `http_${status}`;
}

const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

async function checkGoogle(returnTo) {
  const base = (flagValue('--base') || url || `https://${ref}.supabase.co`).replace(/\/+$/, '');
  const back = returnTo || 'https://studio.hintwise.org/';
  const start = `${base}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(back)}`;
  console.log(`Auth host: ${base}\nReturn to: ${back}`);

  let res = await fetch(start, { redirect: 'manual', headers: { 'user-agent': BROWSER_UA } });
  if (res.status === 401) {
    // Some gateways want the public anon key even on this browser route.
    const anon = pickAnonKey(await api(`/v1/projects/${ref}/api-keys`));
    if (anon) res = await fetch(start, { redirect: 'manual', headers: { 'user-agent': BROWSER_UA, apikey: anon } });
  }
  const location = res.headers.get('location') || '';
  const google = parseGoogleRedirect(location);
  if (!google) {
    const body = (await res.text().catch(() => '')).slice(0, 300);
    fail(`Supabase did not redirect to Google (HTTP ${res.status}${location ? `, to ${location.slice(0, 120)}` : ''}): ${body}`);
  }
  const hintwise = process.env.HINTWISE_AUTH_GOOGLE_ID;
  console.log(`Google client: ${google.clientId}${hintwise ? ` (HintWise client: ${google.clientId === hintwise ? 'yes' : 'no'})` : ''}`);
  console.log(`Callback URL Google must allow: ${google.redirectUri}`);
  console.log(`Scopes: ${google.scope}`);
  const referrer = stateReferrer(google.state);
  if (referrer) console.log(`Supabase will return the user to: ${referrer}${referrer.replace(/\/+$/, '') === back.replace(/\/+$/, '') ? '' : '  (NOT the address asked for: add it to the redirect allow-list)'}`);

  // Follow Google's own redirects (account chooser or sign-in page, or an error page).
  let pageUrl = location;
  let verdict = 'unknown';
  for (let hop = 0; hop < 6; hop++) {
    const r = await fetch(pageUrl, { redirect: 'manual', headers: { 'user-agent': BROWSER_UA, 'accept-language': 'en' } });
    const next = r.headers.get('location');
    const body = next ? '' : await r.text().catch(() => '');
    verdict = googleVerdict(r.status, pageUrl, body);
    if (verdict !== 'ok' || !next) break;
    pageUrl = new URL(next, pageUrl).toString();
    verdict = googleVerdict(0, pageUrl, '');
    if (verdict !== 'ok' && verdict !== 'http_0') break;
  }
  if (verdict === 'http_0') verdict = 'ok';
  console.log(`Google says: ${verdict}`);
  if (verdict === 'redirect_uri_mismatch') fail(`add ${google.redirectUri} to the Google client's Authorized redirect URIs`);
  if (verdict !== 'ok') fail(`Google refused the sign-in request (${verdict})`);
  console.log('Google sign-in request accepted: a person can sign in from here.');
}

// ---- Send Email hook (auth-email-hook) -------------------------------------

/**
 * The function secrets auth-email-hook needs before Auth may hand it every
 * email. EMAIL_OPTOUT_SECRET signs the footer's opt-out links (without it the
 * footer only names support). EMAIL_LOGO_URL is optional (the text wordmark
 * stands in) and only reported.
 */
export const EMAIL_HOOK_SECRETS = ['SEND_EMAIL_HOOK_SECRET', 'RESEND_API', 'SIGN_IN_HASH_KEY', 'HOOK_EXTERNAL_HOSTS', 'EMAIL_OPTOUT_SECRET'];

/** The same lists as platform/src/signin/hook.ts (a test keeps them equal). */
export const HOOK_SIGN_IN_TYPES = ['magiclink', 'signup', 'email', 'recovery'];
export const HOOK_ACCOUNT_TYPES = ['invite', 'email_change'];
export const HOOK_CODE_ONLY_TYPES = ['reauthentication'];

/** Pure: which types auth-email-hook refuses or sends for which hosts, printed by email-hook check. */
export function hookPolicyLines(hosts) {
  const ext = hosts.length ? hosts.join(', ') : '(none)';
  return [
    `Refused (logged, bypass alert): ${HOOK_SIGN_IN_TYPES.join(', ')} for hintwise.org pages and every host not in HOOK_EXTERNAL_HOSTS; HintWise apps send these through sign-in-link.`,
    `Sent through the per-address ladder, as links: ${HOOK_SIGN_IN_TYPES.join(', ')} for ${ext}.`,
    `Sent through the per-address ladder, as links or notices: ${HOOK_ACCOUNT_TYPES.join(', ')} and every *_notification, for every host.`,
    `Refused for every host (logged, bypass alert): ${HOOK_CODE_ONLY_TYPES.join(', ')}, whose only content is Auth's own code. No email carries Auth's code.`,
    'Refused: any other type.',
    'Refused, every type: an address on the opt-out list (platform.email_optouts), logged as refused (suppressed), no bypass alert.',
  ];
}

/** The Auth calls that send a sign-in email without sign-in-link: the hook refuses those for HintWise apps. */
export const DIRECT_AUTH_CALLS = ['signInWithOtp', 'signUp', 'resend'];

/**
 * Pure: the hosts of the apps outside HintWise that share the project, from
 * the auth config: every uri_allow_list entry and the site_url, minus
 * hintwise.org names and names without a dot (localhost). Wildcard entries
 * keep their '*.' (https://*.example.org/** -> *.example.org). This is
 * HOOK_EXTERNAL_HOSTS, the hosts whose magic links, sign-ups and recovery
 * emails the send-email hook still sends.
 */
export function externalHosts(cfg) {
  const entries = [...String(cfg?.uri_allow_list || '').split(','), String(cfg?.site_url || '')];
  const hosts = new Set();
  for (const raw of entries) {
    const e = raw.trim().toLowerCase();
    if (!e) continue;
    const host = e.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/^\*\*\./, '*.');
    if (!/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) continue;
    if (host === 'hintwise.org' || host.endsWith('.hintwise.org')) continue;
    hosts.add(host);
  }
  return [...hosts].sort();
}

/** Pure: the function URL Auth calls (the project's own address, not the custom domain). */
export const emailHookUri = (projectRef) => `https://${projectRef}.supabase.co/functions/v1/auth-email-hook`;

/** Pure: the files that still call signInWithOtp, signUp or resend, as "path (calls)"; the hook refuses those emails for HintWise apps. */
export function otpCallers(files) {
  const out = [];
  for (const f of Array.isArray(files) ? files : []) {
    const text = String(f?.text ?? '');
    const calls = DIRECT_AUTH_CALLS.filter((c) => new RegExp(`\\.${c}\\s*\\(`).test(text));
    if (calls.length) out.push(`${f.path} (${calls.join(', ')})`);
  }
  return out;
}

/** The app sources in this repo: <app>/src/**.{ts,tsx,js,jsx,mjs}, without node_modules, dist and the platform. */
function appSources(root) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|jsx|mjs)$/.test(e.name)) out.push({ path: path.relative(root, full), text: fs.readFileSync(full, 'utf8') });
    }
  };
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'platform' || e.name === 'node_modules') continue;
    const src = path.join(root, e.name, 'src');
    if (fs.existsSync(src)) walk(src);
  }
  return out;
}

/**
 * Pure: what stops the hook from being switched on: the function not
 * deployed, a secret missing, or an app in this repo still calling
 * signInWithOtp, signUp or resend (that email would stop; --allow-otp-apps
 * overrides).
 */
export function emailHookProblems(functions, secrets, otpFiles = []) {
  const problems = [];
  for (const f of otpFiles) problems.push(`${f} sends Auth email directly: that email stops while the hook is on (move it to the template's sendMagicLink, or pass --allow-otp-apps)`);
  for (const [slug, why] of [['auth-email-hook', ''], ['email-optout', ": the footer's opt-out links would not work"]]) {
    const fn = (Array.isArray(functions) ? functions : []).find((f) => f?.slug === slug);
    if (!fn) problems.push(`the ${slug} function is not deployed (deploy-function ${slug})${why}`);
    else if (fn.status && fn.status !== 'ACTIVE') problems.push(`the ${slug} function is ${fn.status}`);
  }
  const names = new Set((Array.isArray(secrets) ? secrets : []).map((s) => s?.name));
  for (const n of EMAIL_HOOK_SECRETS) if (!names.has(n)) problems.push(`function secret ${n} is not set (set-sign-in-secrets)`);
  return problems;
}

/**
 * Pure: the PATCH for config/auth. On: enabled, the function URL and the
 * secret (a 'v1,whsec_<base64>' value, the same as the function secret).
 * Off: only the enabled flag, so switching it on again needs a new secret.
 */
export function emailHookPatch(action, { uri, secret } = {}) {
  if (action === 'off') return { hook_send_email_enabled: false };
  if (action !== 'on') throw new Error(`email-hook: unknown action ${action}`);
  if (!uri) throw new Error('email-hook on: no function URL');
  if (!/^v1,whsec_[A-Za-z0-9+/]+=*$/.test(String(secret || ''))) throw new Error('email-hook on: SEND_EMAIL_HOOK_SECRET must be v1,whsec_<base64>');
  return { hook_send_email_enabled: true, hook_send_email_uri: uri, hook_send_email_secrets: secret };
}

/** Prints HOOK_EXTERNAL_HOSTS (host names are not secret); the last line is for set-sign-in-secrets. */
async function externalHostsCommand() {
  const hosts = externalHosts(await api(`/v1/projects/${ref}/config/auth`));
  console.log(`Hosts outside HintWise (auth redirect allow-list and site URL, minus hintwise.org): ${hosts.join(', ') || '(none)'}`);
  console.log(`HOOK_EXTERNAL_HOSTS=${hosts.join(',') || 'none'}`);
}

async function emailHook(action = 'status') {
  const current = await api(`/v1/projects/${ref}/config/auth`);
  console.log(`Send Email hook: enabled ${current.hook_send_email_enabled === true}; uri ${current.hook_send_email_uri || '(none)'}; secret ${current.hook_send_email_secrets ? '(set)' : '(unset)'}`);
  if (action === 'status') return;
  if (action === 'check' || action === 'on') {
    const otp = flags.has('--allow-otp-apps') ? [] : otpCallers(appSources(ROOT));
    const secrets = await api(`/v1/projects/${ref}/secrets`);
    const secretNames = (Array.isArray(secrets) ? secrets : []).map((x) => x?.name);
    const problems = emailHookProblems(await api(`/v1/projects/${ref}/functions`), secrets, otp);
    for (const p of problems) console.log(`::error::${p}`);
    if (problems.length) fail('the Send Email hook cannot be switched on yet');
    console.log('auth-email-hook and email-optout are deployed, the secrets are set, and no app in this repo sends Auth email directly.');
    console.log(`EMAIL_LOGO_URL set: ${secretNames.includes('EMAIL_LOGO_URL')} (false: the emails show the text wordmark)`);
    const hosts = externalHosts(current);
    console.log(`HOOK_EXTERNAL_HOSTS (set by set-sign-in-secrets from this list): ${hosts.join(', ') || '(none)'}`);
    console.log('What the hook does:');
    for (const line of hookPolicyLines(hosts)) console.log(`  ${line}`);
    if (!hosts.length && action === 'on' && !flags.has('--accept-external-breakage')) {
      fail('no external hosts: with the hook on, every app outside HintWise on this project loses its email sign-in, sign-up and recovery. Pass --accept-external-breakage to go ahead.');
    }
    if (action === 'check') return;
  }
  const dryRun = flags.has('--dry-run');
  const patch = emailHookPatch(action, { uri: emailHookUri(ref), secret: dryRun ? 'v1,whsec_DRYRUN' : process.env.SEND_EMAIL_HOOK_SECRET });
  console.log(`${dryRun ? 'Would change' : 'Changing'}:`);
  for (const [k, v] of Object.entries(patch)) console.log(`  ${k}: ${SECRET_KEY.test(k) ? '(new secret)' : JSON.stringify(v)}`);
  if (dryRun) { console.log('Dry run: nothing sent.'); return; }
  await api(`/v1/projects/${ref}/config/auth`, { method: 'PATCH', body: JSON.stringify(patch) });
  const after = await api(`/v1/projects/${ref}/config/auth`);
  console.log(`After: enabled ${after.hook_send_email_enabled === true}; uri ${after.hook_send_email_uri || '(none)'}; secret ${after.hook_send_email_secrets ? '(set)' : '(unset)'}`);
}

// ---- Brand files (platform/brand) in public Storage -------------------------

export const BRAND_BUCKET = 'brand';
/** The file the emails' header shows (EMAIL_LOGO_URL). */
export const EMAIL_LOGO_FILE = 'hintwise-wordmark-email@2x.png';
/** One day: a changed image under the same name shows within a day. */
export const BRAND_CACHE_SECONDS = 86400;
/** The largest brand file is about 12 KB. */
export const BRAND_SIZE_LIMIT = 256 * 1024;
/**
 * PNG and ICO only. No SVG: a public SVG opened directly runs any script in
 * it on auth.hintwise.org, so the SVGs stay in the repo and are not served.
 */
export const BRAND_TYPES = { '.png': 'image/png', '.ico': 'image/x-icon' };

/** Pure: the bucket's settings: public read, these image types only, small files. */
export function brandBucketConfig() {
  return { public: true, file_size_limit: BRAND_SIZE_LIMIT, allowed_mime_types: [...new Set(Object.values(BRAND_TYPES))].sort() };
}

/** Pure: the files brand-upload sends, from a directory listing: *.png and favicon.ico, sorted, with their content types. */
export function brandFiles(names) {
  return (Array.isArray(names) ? names : [])
    .filter((n) => typeof n === 'string' && /^[A-Za-z0-9@._-]+$/.test(n) && (/\.png$/.test(n) || n === 'favicon.ico'))
    .sort()
    .map((name) => ({ name, contentType: BRAND_TYPES[path.extname(name)] }));
}

/** Pure: what to do with the bucket: create it, update the settings that differ, or nothing. */
export function brandBucketPlan(existing) {
  const want = brandBucketConfig();
  if (!existing) return { action: 'create', body: { id: BRAND_BUCKET, name: BRAND_BUCKET, ...want } };
  const differs = [];
  if (existing.public !== true) differs.push('public');
  if (Number(existing.file_size_limit) !== want.file_size_limit) differs.push('file_size_limit');
  const types = [...(Array.isArray(existing.allowed_mime_types) ? existing.allowed_mime_types : [])].sort();
  if (JSON.stringify(types) !== JSON.stringify(want.allowed_mime_types)) differs.push('allowed_mime_types');
  return differs.length ? { action: 'update', differs, body: { id: BRAND_BUCKET, name: BRAND_BUCKET, ...want } } : { action: 'none' };
}

/** Pure: a brand file's public URL on `base` (the custom domain from platform/supabase.json). */
export const brandPublicUrl = (base, name) => `${String(base).replace(/\/+$/, '')}/storage/v1/object/public/${BRAND_BUCKET}/${name}`;

/**
 * Pure: the headers for the Storage and function APIs with the service-role
 * key: a legacy JWT goes in apikey and Authorization; a new sb_secret_ key
 * only in apikey (it is not a JWT).
 */
export function serviceHeaders(key) {
  return String(key).startsWith('sb_') ? { apikey: key } : { apikey: key, authorization: `Bearer ${key}` };
}

/** Pure: the upload headers: type, a one-day cache, and overwrite (so a rerun replaces the file). */
export function brandUploadHeaders(key, contentType) {
  return { ...serviceHeaders(key), 'content-type': contentType, 'cache-control': `max-age=${BRAND_CACHE_SECONDS}`, 'x-upsert': 'true' };
}

/** Pure: the public base address from platform/supabase.json, else the project address. */
export function publicBase(json, fallback) {
  const u = json && typeof json.url === 'string' ? json.url : '';
  return /^https:\/\/[a-z0-9.-]+$/i.test(u) ? u : fallback;
}

/**
 * Creates the public bucket `brand` when it is missing (or corrects its
 * settings), uploads platform/brand/*.png and favicon.ico over any earlier
 * copy, and checks the email logo's public URL. Idempotent.
 */
async function brandUpload() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) fail('brand-upload needs SUPABASE_SERVICE_ROLE_KEY (the workflow passes the repo secret)');
  const base = (url || `https://${ref}.supabase.co`).replace(/\/+$/, '');
  const dir = path.join(ROOT, 'platform', 'brand');
  const files = brandFiles(fs.readdirSync(dir));
  if (!files.length) fail('brand-upload: no brand files in platform/brand');
  for (const f of files) {
    f.bytes = fs.readFileSync(path.join(dir, f.name));
    if (f.bytes.length > BRAND_SIZE_LIMIT) fail(`brand-upload: ${f.name} is ${f.bytes.length} bytes, over the bucket's ${BRAND_SIZE_LIMIT}`);
  }
  const storage = async (route, init = {}) => {
    const res = await fetch(`${base}/storage/v1${route}`, { ...init, headers: { ...serviceHeaders(key), ...(init.headers || {}) } });
    return { status: res.status, ok: res.ok, text: await res.text() };
  };
  const got = await storage(`/bucket/${BRAND_BUCKET}`);
  let existing = null;
  if (got.ok) existing = JSON.parse(got.text);
  else if (!/not.?found/i.test(got.text)) fail(`brand-upload: reading bucket ${BRAND_BUCKET}: HTTP ${got.status} ${got.text.slice(0, 200)}`);
  const plan = brandBucketPlan(existing);
  if (plan.action !== 'none') {
    const res = plan.action === 'create'
      ? await storage('/bucket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(plan.body) })
      : await storage(`/bucket/${BRAND_BUCKET}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(plan.body) });
    if (!res.ok) fail(`brand-upload: ${plan.action} bucket ${BRAND_BUCKET}: HTTP ${res.status} ${res.text.slice(0, 200)}`);
  }
  const cfg = brandBucketConfig();
  const done = plan.action === 'none' ? 'already there' : plan.action === 'create' ? 'created' : `updated (${plan.differs.join(', ')})`;
  console.log(`Bucket ${BRAND_BUCKET}: ${done}; public ${cfg.public}, up to ${cfg.file_size_limit} bytes, ${cfg.allowed_mime_types.join(', ')}`);
  for (const f of files) {
    const res = await storage(`/object/${BRAND_BUCKET}/${f.name}`, { method: 'POST', headers: brandUploadHeaders(key, f.contentType), body: f.bytes });
    if (!res.ok) fail(`brand-upload: ${f.name}: HTTP ${res.status} ${res.text.slice(0, 200)}`);
    console.log(`  ${f.name}: ${f.contentType}, ${f.bytes.length} bytes, uploaded`);
  }
  let pub = {};
  try { pub = JSON.parse(fs.readFileSync(path.join(ROOT, 'platform', 'supabase.json'), 'utf8')); } catch { /* none */ }
  const logo = brandPublicUrl(publicBase(pub, base), EMAIL_LOGO_FILE);
  const check = await fetch(logo);
  const type = check.headers.get('content-type') || '';
  console.log(`Public check: ${logo} -> HTTP ${check.status}, ${type || '(no type)'}, cache-control ${check.headers.get('cache-control') || '(none)'}`);
  if (!check.ok || !type.startsWith('image/png')) fail('brand-upload: the email logo is not served as image/png at its public URL');
  console.log(`EMAIL_LOGO_URL=${logo}`);
}

// ---- Email opt-out support (the email-optout function) ---------------------

export const OPTOUT_ACTIONS = ['status', 'add', 'remove'];

/** Pure: the support request: POST <project>/functions/v1/email-optout with the service-role key and { action, email }. */
export function optOutSupportRequest(base, key, action, email) {
  return {
    url: `${String(base).replace(/\/+$/, '')}/functions/v1/email-optout`,
    init: { method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ action, email }) },
  };
}

/** Why a support command failed, by HTTP status: fixed words, never the function's text. */
const OPTOUT_FAILURES = { 400: 'the function refused the address or the action', 401: 'the key was refused', 403: 'the key was refused', 404: 'the email-optout function is not deployed', 503: 'the email-optout function is not configured' };

/**
 * Pure: the lines to print for the function's answer. This repo's logs are
 * public, so only the action, the time and the hash prefix appear: never the
 * address, its domain or a mask of it.
 */
export function optOutSummary(action, status, answer, when) {
  const at = when.toISOString();
  if (!answer || answer.ok !== true) return [`email-optout ${action} at ${at}: failed, HTTP ${status} (${OPTOUT_FAILURES[status] || 'no answer from the function'})`];
  const head = `email-optout ${action} ${String(answer.hash).slice(0, 16)} at ${at}`;
  if (action === 'status') {
    return [`${head}: ${answer.optedOut ? 'email off' : 'email on'}`, ...(answer.entries || []).map((e) => `  scope ${e.scope}, via ${e.via}, since ${e.since}`)];
  }
  if (action === 'add') return [`${head}: email off (on the opt-out list; sign-in links included)`];
  return [`${head}: ${answer.removed ? `email on again (${answer.removed} row(s) removed)` : 'was not on the opt-out list; nothing changed'}`];
}

/** Support: status, add or remove for one address (env OPTOUT_EMAIL, or the second argument when run by hand). */
async function emailOptout(action) {
  if (!OPTOUT_ACTIONS.includes(action)) fail('email-optout: give status, add or remove');
  const email = String(process.env.OPTOUT_EMAIL || arg2 || '').trim();
  if (!email || !email.includes('@')) fail('email-optout: give the address (the workflow input "email")');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) fail('email-optout needs SUPABASE_SERVICE_ROLE_KEY (the workflow passes the repo secret)');
  const req = optOutSupportRequest(url || `https://${ref}.supabase.co`, key, action, email);
  let status = 0;
  let answer = null;
  try {
    const res = await fetch(req.url, req.init);
    status = res.status;
    answer = JSON.parse(await res.text());
  } catch { /* reported below */ }
  const lines = optOutSummary(action, status, answer, new Date());
  for (const line of lines) console.log(line);
  if (answer?.ok !== true) process.exit(1);
}

// ---- HintWise admins (platform.admins, shared/0008) --------------------------

export const ADMIN_ACTIONS = ['add', 'remove', 'list'];

/** Pure: POST <project>/rest/v1/rpc/admin_set (schema platform) with the service-role key. */
export function adminSetRequest(base, key, action, email) {
  return {
    url: `${String(base).replace(/\/+$/, '')}/rest/v1/rpc/admin_set`,
    init: {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json', 'content-profile': 'platform' },
      body: JSON.stringify({ p_action: action, p_email: email }),
    },
  };
}

/** Pure: what to print. The logs are public: the count and the action, never the address. */
export function adminSummary(action, status, answer, when) {
  const at = when.toISOString();
  if (!answer || typeof answer !== 'object') return [`admin ${action} at ${at}: failed, HTTP ${status} (no answer from the database)`];
  if (answer.ok !== true) {
    const why = /no account/.test(String(answer.error)) ? 'no account with that email: sign in to a HintWise app with it first' : 'refused';
    return [`admin ${action} at ${at}: ${why}`];
  }
  if (action === 'list') return [`admin list at ${at}: ${answer.admins} admin(s)`];
  const did = answer.changed ? (action === 'add' ? 'added' : 'removed') : action === 'add' ? 'was already an admin' : 'was not an admin';
  return [`admin ${action} at ${at}: ${did}; ${answer.admins} admin(s) now`];
}

/** admin add|remove|list: the address comes from ADMIN_EMAIL_INPUT (the workflow's masked "email" input). */
async function adminCommand(action) {
  if (!ADMIN_ACTIONS.includes(action)) fail('admin: give add, remove or list');
  const email = String(process.env.ADMIN_EMAIL_INPUT || arg2 || '').trim();
  if (action !== 'list' && (!email || !email.includes('@'))) fail('admin: give the address (the workflow input "email")');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) fail('admin needs SUPABASE_SERVICE_ROLE_KEY (the workflow passes the repo secret)');
  const req = adminSetRequest(url || `https://${ref}.supabase.co`, key, action, email);
  let status = 0;
  let answer = null;
  try {
    const res = await fetch(req.url, req.init);
    status = res.status;
    answer = JSON.parse(await res.text());
  } catch { /* reported below */ }
  for (const line of adminSummary(action, status, answer, new Date())) console.log(line);
  if (answer?.ok !== true) process.exit(1);
}

// ---- Deploy guard: the opt-out list must exist ------------------------------

/** A mailbox hash no address has: the guard's probe. */
export const PROBE_HASH = '0'.repeat(64);

/** Pure: the probe of platform.email_optout_check with the service-role key (PostgREST, schema platform). */
export function optOutReadyRequest(base, key) {
  return {
    url: `${String(base).replace(/\/+$/, '')}/rest/v1/rpc/email_optout_check`,
    init: { method: 'POST', headers: { ...serviceHeaders(key), 'content-type': 'application/json', 'content-profile': 'platform', accept: 'application/json' }, body: JSON.stringify({ p_email_hash: PROBE_HASH, p_scopes: [] }) },
  };
}

/** Pure: null when the probe answered a boolean, else why sign-in-link and auth-email-hook must not be deployed. */
export function optOutReadyProblem(status, text) {
  const body = String(text ?? '').trim();
  if (status === 200 && (body === 'true' || body === 'false')) return null;
  if (status === 404 || /PGRST202|could not find the function/i.test(body)) return 'platform.email_optout_check does not exist: run apply-shared (0003_email_optout.sql) first';
  return `platform.email_optout_check did not answer a boolean (HTTP ${status}: ${body.slice(0, 120)})`;
}

/**
 * optout-ready: run by the workflow before it deploys sign-in-link or
 * auth-email-hook. Both stop all email (fail closed) while the opt-out list
 * is missing, so they are deployed only once email_optout_check answers.
 */
async function optOutReady() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) fail('optout-ready needs SUPABASE_SERVICE_ROLE_KEY (the workflow passes the repo secret)');
  const req = optOutReadyRequest(url || `https://${ref}.supabase.co`, key);
  let status = 0;
  let text = '';
  try {
    const res = await fetch(req.url, req.init);
    status = res.status;
    text = await res.text();
  } catch (e) {
    text = String(e?.message || e);
  }
  const problem = optOutReadyProblem(status, text);
  if (problem) fail(`${problem}. Not deploying: without it sign-in-link and auth-email-hook send no email.`);
  console.log('platform.email_optout_check answers: the opt-out list is in place.');
}

/**
 * account-deletion-test: the live test of "Delete my account" (docs/platform.md,
 * "Account deletion"), end to end through the deployed delete-account
 * function. It creates a throwaway sign-in (deletion-test+<random>@hintwise.org,
 * confirmed, no email sent: generate_link only returns the token), signs it
 * in, gives it a platform profile and one Qualified Overtime Checker file,
 * asks delete-account to delete it from the app's Origin, and then checks
 * that the sign-in and both rows are gone. The address and id are masked in
 * the log; it prints outcomes and counts only. If anything fails, the
 * throwaway sign-in is removed anyway.
 */
async function accountDeletionTest() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) fail('account-deletion-test needs SUPABASE_SERVICE_ROLE_KEY (the workflow passes the repo secret)');
  const base = (url || `https://${ref}.supabase.co`).replace(/\/+$/, '');
  const anon = JSON.parse(fs.readFileSync(path.join(ROOT, 'platform', 'supabase.json'), 'utf8')).anonKey;
  const admin = { apikey: key, ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }), 'content-type': 'application/json' };
  const email = `deletion-test+${crypto.randomBytes(6).toString('hex')}@hintwise.org`;
  console.log(`::add-mask::${email}`);
  const call = async (u, init) => {
    const res = await fetch(u, init);
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { status: res.status, body };
  };
  let uid = null;
  const step = (name, ok, detail = '') => {
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
    if (!ok) throw new Error(`account-deletion-test: ${name} failed`);
  };
  try {
    const created = await call(`${base}/auth/v1/admin/users`, { method: 'POST', headers: admin, body: JSON.stringify({ email, email_confirm: true }) });
    uid = created.body?.id ?? null;
    if (uid) console.log(`::add-mask::${uid}`);
    step('create a throwaway sign-in', created.status === 200 && !!uid, `HTTP ${created.status}`);

    const link = await call(`${base}/auth/v1/admin/generate_link`, { method: 'POST', headers: admin, body: JSON.stringify({ type: 'magiclink', email }) });
    const hashed = link.body?.hashed_token ?? link.body?.properties?.hashed_token;
    step('make a sign-in token (no email sent)', link.status === 200 && !!hashed, `HTTP ${link.status}`);

    const session = await call(`${base}/auth/v1/verify`, { method: 'POST', headers: { apikey: anon, 'content-type': 'application/json' }, body: JSON.stringify({ type: 'magiclink', token_hash: hashed }) });
    const tok = session.body?.access_token;
    if (tok) console.log(`::add-mask::${tok}`);
    step('sign in with it', session.status === 200 && !!tok, `HTTP ${session.status}`);
    const user = { apikey: anon, authorization: `Bearer ${tok}`, 'content-type': 'application/json' };

    const prof = await call(`${base}/rest/v1/rpc/ensure_profile`, { method: 'POST', headers: { ...user, 'content-profile': 'platform' }, body: '{}' });
    step('give it a platform profile', prof.status === 200, `HTTP ${prof.status}`);
    const file = await call(`${base}/rest/v1/client_files`, {
      method: 'POST',
      headers: { ...user, 'content-profile': 'app_qualified_overtime_checker', prefer: 'return=minimal' },
      body: JSON.stringify({ id: crypto.randomUUID(), name: 'deletion test', tax_year: 2026, data: {} }),
    });
    step('give it one Qualified Overtime Checker file', file.status === 201, `HTTP ${file.status}`);

    const countRows = async () => (await sql(`select
        (select count(*) from platform.profiles where id = ${lit(uid)}::uuid)::int as profiles,
        (select count(*) from app_qualified_overtime_checker.client_files where user_id = ${lit(uid)}::uuid)::int as files,
        (select count(*) from auth.users where id = ${lit(uid)}::uuid)::int as users`))[0];
    const before = await countRows();
    step('rows are there before', before.profiles === 1 && before.files === 1 && before.users === 1, JSON.stringify(before));

    const del = await call(`${base}/functions/v1/delete-account`, {
      method: 'POST',
      headers: { ...user, origin: 'https://qualified-overtime-checker.hintwise.org' },
      body: JSON.stringify({ confirm: 'DELETE' }),
    });
    step('delete-account answers deleted', del.status === 200 && del.body?.status === 'deleted', `HTTP ${del.status} ${JSON.stringify(del.body?.status ?? null)}`);

    const after = await countRows();
    step('sign-in, profile and file are gone', after.profiles === 0 && after.files === 0 && after.users === 0, JSON.stringify(after));
    uid = null;
    console.log('account-deletion-test passed.');
  } finally {
    if (uid) {
      const r = await fetch(`${base}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: admin }).catch(() => null);
      console.log(`  cleanup: removed the throwaway sign-in (HTTP ${r?.status ?? 'none'})`);
    }
  }
}

// ---- Anonymous gateway use (shared/0013) -----------------------------------

/** The stand-in sign-in for an app's visitors who are not signed in. */
export const anonEmail = (slug) => `visitors+${slug}@hintwise.org`;

/**
 * The stand-in never signs in: banned from interactive sign-in (magic links,
 * Google) for about 100 years. The gateway never uses its JWT, so the ban
 * does not affect anonymous calls (security review, 15 Nov).
 */
export const STAND_IN_BAN = '876000h';

/**
 * Pure: the SQL that switches anonymous use on for an app (validated inputs
 * only). With appKeyOnly (flag --app-key-only, shared/0018) it also sets
 * llm_apps.app_key_only, so the gateway answers the app only for calls that
 * carry its key; without the flag the column is neither read nor changed.
 */
export function anonSetupSql(slug, userId, keySha256, { appKeyOnly = false } = {}) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error('anon-setup: bad slug');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(userId)) throw new Error('anon-setup: bad user id');
  if (!/^[0-9a-f]{64}$/.test(keySha256)) throw new Error('anon-setup: --key-sha256 must be 64 lowercase hex characters');
  return `insert into platform.llm_app_anon (slug, user_id, key_sha256) values (${lit(slug)}, ${lit(userId)}::uuid, ${lit(keySha256)})
on conflict (slug) do update set user_id = excluded.user_id, key_sha256 = excluded.key_sha256;
${appKeyOnly ? `update platform.llm_apps set app_key_only = true where slug = ${lit(slug)};\n` : ''}select jsonb_build_object('slug', a.slug, 'has_user', a.user_id is not null, 'key_prefix', left(a.key_sha256, 8), 'app_enabled', l.enabled${appKeyOnly ? ", 'app_key_only', l.app_key_only" : ''})::text as result
  from platform.llm_app_anon a join platform.llm_apps l using (slug) where a.slug = ${lit(slug)};`;
}

/**
 * anon-setup <slug> --key-sha256=<hex> [--app-key-only]: creates (or reuses)
 * the confirmed, passwordless sign-in visitors+<slug>@hintwise.org and points
 * the app's platform.llm_app_anon row at it with the secret's sha256. The
 * secret itself never reaches this workflow: the owner makes it, puts it in
 * the app's Netlify env and passes only its hash. --app-key-only also sets
 * llm_apps.app_key_only (needs shared/0018); without it the column is left as
 * it is. anon-off <slug> removes the row (app_key_only stays, so an
 * app-key-only app is then refused on the HintWise key altogether).
 */
/**
 * Creates (or reuses) the stand-in sign-in visitors+<slug>@hintwise.org and
 * bans it from interactive sign-in; returns its id. `who` names the command
 * in error messages (anon-setup, gateway-check). It throws rather than
 * calling fail(), so gateway-check's finally still runs; the dispatcher
 * prints a throw as the same ::error:: line and exits 1.
 */
async function ensureStandIn(slug, key, who) {
  const email = anonEmail(slug);
  const base = (url || `https://${ref}.supabase.co`).replace(/\/+$/, '');
  const admin = { apikey: key, ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }), 'content-type': 'application/json' };
  const found = queryResult(await sql(`select jsonb_build_object('id', id)::text as result from auth.users where email = ${lit(email)}`));
  let uid = found?.id ?? null;
  if (!uid) {
    const res = await fetch(`${base}/auth/v1/admin/users`, { method: 'POST', headers: admin, body: JSON.stringify({ email, email_confirm: true, ban_duration: STAND_IN_BAN, user_metadata: { stand_in_for: `${slug} visitors who are not signed in` } }) });
    const body = await res.json().catch(() => null);
    if (res.status !== 200 || !body?.id) throw new Error(`${who}: creating ${email} answered HTTP ${res.status}`);
    uid = body.id;
    console.log(`Created the stand-in sign-in ${email}.`);
  } else {
    console.log(`Reusing the stand-in sign-in ${email}.`);
  }
  const res = await fetch(`${base}/auth/v1/admin/users/${uid}`, { method: 'PUT', headers: admin, body: JSON.stringify({ ban_duration: STAND_IN_BAN }) });
  if (res.status !== 200) throw new Error(`${who}: banning ${email} from interactive sign-in answered HTTP ${res.status}`);
  console.log(`${email} is banned from interactive sign-in (the gateway does not need it to sign in).`);
  return uid;
}

async function anonSetup(slug) {
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) fail('anon-setup: give an app slug, e.g. anon-setup udebt');
  const hash = String(flagValue('--key-sha256') || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) fail('anon-setup: pass --key-sha256=<the sha256 of the app secret, 64 hex>');
  const app = queryResult(await sql(`select jsonb_build_object('enabled', enabled)::text as result from platform.llm_apps where slug = ${lit(slug)}`));
  if (!app) fail(`anon-setup: ${slug} is not in platform.llm_apps; register the app first`);
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) fail('anon-setup needs SUPABASE_SERVICE_ROLE_KEY (the workflow passes the repo secret)');
  const uid = await ensureStandIn(slug, key, 'anon-setup');
  const row = queryResult(await sql(anonSetupSql(slug, uid, hash, { appKeyOnly: flags.has('--app-key-only') })));
  console.log(`Anonymous use on for ${slug}: ${JSON.stringify(row)}`);
}

async function anonOff(slug) {
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) fail('anon-off: give an app slug');
  await sql(`delete from platform.llm_app_anon where slug = ${lit(slug)}`);
  console.log(`Anonymous use off for ${slug} (the stand-in sign-in is kept; its usage rows stay).`);
}

/** The SQL for analytics-register: insert the app, or merge the origin into its list. */
export function analyticsRegisterSql(slug, origin) {
  return (
    `insert into platform.analytics_apps (slug, origins) values (${lit(slug)}, array[${lit(origin)}]) ` +
    `on conflict (slug) do update set origins = (select array(select distinct o from unnest(platform.analytics_apps.origins || excluded.origins) o order by o)) ` +
    `returning slug, origins, enabled`
  );
}

async function analyticsRegister(slug, origin) {
  if (!slug || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(slug)) fail('analytics-register: give an app slug');
  if (!origin || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(origin)) fail('analytics-register: give an https origin such as https://<app>.hintwise.org');
  const row = queryResult(await sql(analyticsRegisterSql(slug, origin)));
  console.log(`Analytics: ${slug} sends from ${JSON.stringify(row?.origins ?? [origin])}${row && row.enabled === false ? ' (switched off: enabled is false)' : ''}.`);
}

// ---- Post-deploy check of the LLM gateway (owner, 18 Nov 2026: "21b yes") ---

export const CHECK_APP = 'gateway-check';
export const CHECK_MODEL = 'claude-haiku-5-5';
export const CHECK_URL = 'https://auth.hintwise.org/functions/v1/llm-gateway';
/** The app row's limit, which call (c) uses in full. */
export const CHECK_APP_MAX_TOKENS = 512;
/** Calls (a) and (b): short and cheap. */
export const CHECK_MAX_TOKENS = 32;
export const CHECK_PROMPT = 'Count from one to one hundred in words, separated by commas.';
// Call (c): a reply far longer than 512 tokens (about 1,800 to three hundred),
// so it is still generating, for several seconds, when the caller leaves.
export const CHECK_LEFT_PROMPT = 'Count from one to three hundred in words, separated by commas.';
/**
 * Call (c)'s row must show at least this much output. The caller leaves after
 * the first content_block_delta, a few tokens in; a full reply runs to 512
 * (one to one hundred in words is already about 250). So 200 can only come
 * from reading the stream on after the caller left, and leaves room for a
 * reply that ends early.
 */
export const CHECK_LEFT_MIN_OUTPUT = 200;
export const CHECK_CALLS = ['a non-streaming', 'b streamed', 'c streamed, caller left'];

/** Pure: the idempotent upsert of the test app's row, switched on (only the cheapest model, 512 tokens, small caps). */
export function gatewayCheckAppSql() {
  return `insert into platform.llm_apps (slug, enabled, default_model, allowed_models, max_tokens, cap_day_usd, cap_week_usd, cap_month_usd, cap_user_day_usd)
values (${lit(CHECK_APP)}, true, ${lit(CHECK_MODEL)}, array[${lit(CHECK_MODEL)}], ${CHECK_APP_MAX_TOKENS}, 0.05, 0.20, 0.50, 0.05)
on conflict (slug) do update set enabled = excluded.enabled, default_model = excluded.default_model, allowed_models = excluded.allowed_models,
  max_tokens = excluded.max_tokens, cap_day_usd = excluded.cap_day_usd, cap_week_usd = excluded.cap_week_usd,
  cap_month_usd = excluded.cap_month_usd, cap_user_day_usd = excluded.cap_user_day_usd;
select jsonb_build_object('slug', slug, 'enabled', enabled, 'allowed_models', allowed_models, 'max_tokens', max_tokens,
  'caps_day_week_month_user_day', jsonb_build_array(cap_day_usd, cap_week_usd, cap_month_usd, cap_user_day_usd))::text as result
  from platform.llm_apps where slug = ${lit(CHECK_APP)};`;
}

/** Pure: the SQL that switches the test app off again, at the end of every run. */
export function gatewayCheckOffSql() {
  return `update platform.llm_apps set enabled = false where slug = ${lit(CHECK_APP)};
select jsonb_build_object('slug', slug, 'enabled', enabled)::text as result from platform.llm_apps where slug = ${lit(CHECK_APP)};`;
}

/**
 * Pure: the body of call 'a' (non-streaming), 'b' (a stream read to its end)
 * or 'c' (a long stream the caller leaves). Thinking off: the cheapest model
 * allows it at its default effort.
 */
export function gatewayCheckBody(call) {
  const left = call === 'c';
  const body = {
    app: CHECK_APP,
    model: CHECK_MODEL,
    max_tokens: left ? CHECK_APP_MAX_TOKENS : CHECK_MAX_TOKENS,
    thinking: { type: 'disabled' },
    messages: [{ role: 'user', content: left ? CHECK_LEFT_PROMPT : CHECK_PROMPT }],
  };
  return call === 'a' ? body : { ...body, stream: true };
}

/** Pure: the types of the complete server-sent events in `text`, in order; a trailing partial event is left out. */
export function sseEventTypes(text) {
  const blocks = String(text).replace(/\r\n?/g, '\n').split('\n\n');
  blocks.pop(); // what follows the last blank line is not a whole event yet
  const types = [];
  for (const block of blocks) {
    let name = '';
    const data = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) name = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!data.length) continue;
    let type = name || 'message';
    try {
      const p = JSON.parse(data.join('\n'));
      if (p && typeof p.type === 'string') type = p.type;
    } catch {
      // not JSON: keep the event name
    }
    types.push(type);
  }
  return types;
}

/** Pure: a stream read to its end is complete when message_stop came and no error event. */
export const sseComplete = (types) => types.includes('message_stop') && !types.includes('error');

/**
 * Pure: checks the test app's llm_usage rows from this run (in id order, so
 * a, b, c) against the three calls. Returns the lines to print, the
 * problems (any one fails the run) and the total cost.
 */
export function matchCheckRows(rows) {
  const problems = [];
  const lines = rows.map((r, i) => `${CHECK_CALLS[i] ?? `extra row ${i + 1}`}: ok ${r.ok}, note ${r.error ? JSON.stringify(String(r.error).slice(0, 160)) : 'none'}, input ${r.input_tokens}, output ${r.output_tokens}, cost $${Number(r.cost_usd).toFixed(6)}`);
  if (rows.length !== 3) {
    const hint = rows.length === 2 ? ': the stream the caller left has no row; if call (c) answered 200, the gateway did not finish reading it or its insert' : '';
    problems.push(`expected 3 llm_usage rows for ${CHECK_APP} since the run started, found ${rows.length}${hint}`);
  }
  rows.slice(0, 2).forEach((r, i) => {
    if (r.ok !== true || r.error) problems.push(`${CHECK_CALLS[i]}: expected ok with no note, got ok ${r.ok}, note ${JSON.stringify(r.error)}`);
    if (!(Number(r.output_tokens) > 0)) problems.push(`${CHECK_CALLS[i]}: no output tokens recorded`);
  });
  const c = rows[2];
  if (c) {
    const note = String(c.error ?? '');
    if (note.includes('max_tokens')) problems.push(`${CHECK_CALLS[2]}: counted at max_tokens with no message_delta, so the gateway stopped reading after the caller left (the worker ended?)`);
    else if (c.ok !== true) problems.push(`${CHECK_CALLS[2]}: expected ok, got note ${JSON.stringify(c.error)}`);
    else if (!note.startsWith('ClientLeft')) problems.push(`${CHECK_CALLS[2]}: no ClientLeft note, so the abort reached the gateway only after message_stop and the drain was not tested; run the check again`);
    if (!(Number(c.output_tokens) >= CHECK_LEFT_MIN_OUTPUT)) {
      problems.push(`${CHECK_CALLS[2]}: output ${c.output_tokens} tokens, not clearly more than had streamed when the caller left (expected at least ${CHECK_LEFT_MIN_OUTPUT} of up to ${CHECK_APP_MAX_TOKENS})`);
    }
  }
  const total = Math.round(rows.reduce((sum, r) => sum + (Number(r.cost_usd) || 0), 0) * 1e6) / 1e6;
  if (total >= 0.01) problems.push(`the total cost $${total.toFixed(6)} is not under $0.01`);
  return { lines, problems, total };
}

/** The gateway's own error fields, for the log (never the request or the answer text). */
const gatewaySays = (body) => (body && typeof body === 'object' ? `${body.error ?? ''} ${String(body.message ?? '').slice(0, 200)}`.trim() : '');

/**
 * gateway-check: the post-deploy check of the deployed llm-gateway (docs/platform.md,
 * section 3). It works as the test app `gateway-check`, in app-key mode, with
 * a fresh key each run, and prints statuses, counts, tokens and cost only.
 */
async function gatewayCheck() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) fail('gateway-check needs SUPABASE_SERVICE_ROLE_KEY (the workflow passes the repo secret)');
  const anon = JSON.parse(fs.readFileSync(path.join(ROOT, 'platform', 'supabase.json'), 'utf8')).anonKey;
  const since = queryResult(await sql(`select jsonb_build_object('t', now())::text as result`))?.t;
  if (!since) fail('gateway-check: could not read the database time');

  const problems = [];
  let stillOn = false;
  try {
    await gatewayCheckSteps(key, anon, since, problems);
  } finally {
    // On success, on a mismatch and on a thrown error alike: no one can use
    // the test app between runs (the upsert switches it on again).
    try {
      console.log(`7. Test app switched off: ${JSON.stringify(queryResult(await sql(gatewayCheckOffSql())))}`);
    } catch (e) {
      stillOn = true;
      console.log(`::error::gateway-check: could not switch the test app off; run update platform.llm_apps set enabled = false where slug = '${CHECK_APP}': ${String(e.message || e).slice(0, 200)}`);
    }
  }
  if (problems.length || stillOn) {
    for (const p of problems) console.log(`::error::gateway-check: ${p}`);
    process.exit(1);
  }
  console.log('gateway-check passed.');
}

/** gateway-check's steps 1 to 6; mismatches go to `problems`, an unexpected error throws. */
async function gatewayCheckSteps(key, anon, since, problems) {
  console.log(`1. Test app, switched on: ${JSON.stringify(queryResult(await sql(gatewayCheckAppSql())))}`);
  console.log('2. Stand-in sign-in:');
  const uid = await ensureStandIn(CHECK_APP, key, 'gateway-check');
  const appKey = crypto.randomBytes(32).toString('base64');
  console.log(`::add-mask::${appKey}`);
  console.log(`3. A fresh app key, its sha256 stored: ${JSON.stringify(queryResult(await sql(anonSetupSql(CHECK_APP, uid, sha256(appKey)))))}`);

  const headers = { authorization: `Bearer ${anon}`, 'x-hintwise-app-key': appKey, 'content-type': 'application/json' };
  const post = (call, signal = AbortSignal.timeout(60_000)) => fetch(CHECK_URL, { method: 'POST', headers, body: JSON.stringify(gatewayCheckBody(call)), signal });
  const says = async (res) => {
    try {
      return gatewaySays(JSON.parse(await res.text()));
    } catch {
      return '';
    }
  };
  const report = (name, ok, detail) => {
    console.log(`   ${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
    if (!ok) problems.push(`${name}: ${detail}`);
  };
  console.log(`4. Three calls to ${CHECK_URL} (${CHECK_MODEL}, thinking off; max_tokens ${CHECK_MAX_TOKENS}, ${CHECK_MAX_TOKENS} and ${CHECK_APP_MAX_TOKENS}):`);

  const a = await post('a');
  const aBody = await a.json().catch(() => null);
  const texts = Array.isArray(aBody?.content) ? aBody.content.filter((b) => b?.type === 'text').length : 0;
  report(CHECK_CALLS[0], a.status === 200 && aBody?.type === 'message' && texts > 0, `HTTP ${a.status}, ${texts} text block(s) ${a.status === 200 ? '' : gatewaySays(aBody)}`.trim());

  const b = await post('b');
  const bType = b.headers.get('content-type') || '';
  const bTypes = b.status === 200 ? sseEventTypes(await b.text()) : [];
  const bSays = b.status === 200 ? '' : await says(b);
  report(CHECK_CALLS[1], b.status === 200 && bType.startsWith('text/event-stream') && sseComplete(bTypes), `HTTP ${b.status}, ${bType || 'no content-type'}, ${bTypes.length} events, the last ${bTypes.at(-1) ?? 'none'} ${bSays}`.trim());

  const leave = new AbortController();
  const c = await post('c', AbortSignal.any([leave.signal, AbortSignal.timeout(60_000)]));
  let cTypes = [];
  let cSays = '';
  if (c.status === 200 && c.body) {
    const reader = c.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    try {
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        buf += decoder.decode(r.value, { stream: true });
        cTypes = sseEventTypes(buf);
        if (cTypes.includes('content_block_delta')) {
          leave.abort();
          break;
        }
      }
    } catch {
      // the abort
    }
  } else {
    cSays = await says(c);
  }
  const cLeft = c.status === 200 && cTypes.includes('content_block_delta') && !cTypes.includes('message_stop');
  report(CHECK_CALLS[2], cLeft, `HTTP ${c.status}, left after ${cTypes.length} events${cTypes.includes('message_stop') ? ', but message_stop had already arrived' : ''} ${cSays}`.trim());

  console.log('5. The llm_usage rows from this run (waiting up to 30 s for the third):');
  const rowsSql = `select coalesce(jsonb_agg(jsonb_build_object('ok', ok, 'error', error, 'input_tokens', input_tokens, 'output_tokens', output_tokens, 'cost_usd', cost_usd) order by id), '[]'::jsonb)::text as result
  from platform.llm_usage where app = ${lit(CHECK_APP)} and user_id = ${lit(uid)}::uuid and created_at >= ${lit(since)}::timestamptz`;
  let rows = [];
  for (let waited = 0; waited < 30; waited += 5) {
    await new Promise((r) => setTimeout(r, 5000));
    rows = queryResult(await sql(rowsSql)) ?? [];
    if (rows.length >= 3) break;
  }
  const matched = matchCheckRows(rows);
  for (const line of matched.lines) console.log(`   ${line}`);
  problems.push(...matched.problems);
  console.log(`6. Total cost: $${matched.total.toFixed(6)}`);
}

// ---- main -----------------------------------------------------------------

const commands = {
  inspect: () => inspect(),
  sql: () => runFile(arg),
  'apply-shared': () => applyShared(),
  migrate: () => migrate(arg),
  'expose-schema': () => exposeSchema(arg),
  'unexpose-schema': () => unexposeSchema(arg),
  'check-schema': () => checkSchema(arg),
  'configure-auth': () => configureAuth(),
  keys: () => keys(),
  usage: () => usage(arg),
  'check-google': () => checkGoogle(arg),
  'domain-setup': () => domainSetup(arg),
  'domain-status': () => domainStatus(),
  'domain-activate': () => domainActivate(),
  'external-hosts': () => externalHostsCommand(),
  'email-hook': () => {
    if (arg && !['status', 'check', 'on', 'off'].includes(arg)) fail('email-hook: give status, check, on or off');
    return emailHook(arg || 'status');
  },
  'brand-upload': () => brandUpload(),
  'email-optout': () => emailOptout(arg),
  admin: () => adminCommand(arg),
  'optout-ready': () => optOutReady(),
  'account-deletion-test': () => accountDeletionTest(),
  'anon-setup': () => anonSetup(arg),
  'anon-off': () => anonOff(arg),
  'analytics-register': () => analyticsRegister(arg, arg2),
  'gateway-check': () => gatewayCheck(),
};

/** Commands that use only SUPABASE_URL and the service-role key, never the Management API token. */
export const NO_ACCESS_TOKEN = ['brand-upload', 'email-optout', 'optout-ready', 'admin'];

// SUPABASE_ADMIN_NO_RUN=1 lets tests import the pure helpers without running.
if (process.env.SUPABASE_ADMIN_NO_RUN !== '1') {
  if (!token && !NO_ACCESS_TOKEN.includes(cmd)) fail('SUPABASE_ACCESS_TOKEN is not set');
  if (!ref) fail('SUPABASE_PROJECT_REF or SUPABASE_URL (https://<ref>.supabase.co) is not set');
  try {
    if (!commands[cmd]) fail(`unknown command ${cmd}; use one of ${Object.keys(commands).join(', ')}`);
    await commands[cmd]();
  } catch (e) {
    fail(String(e.message || e).slice(0, 500));
  }
}
