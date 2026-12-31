import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ANON_HEADER,
  appKeyMatches,
  appKeyOnlyError,
  isSha256Hex,
  MIN_KEY_CHARS,
  refusesWithoutAppKey,
  sameString,
  sha256Hex,
} from '../src/gateway/anon.ts';
import { corsHeaders } from '../src/gateway/cors.ts';

const KEY = 'k'.repeat(MIN_KEY_CHARS) + '/+=';
const HASH = createHash('sha256').update(KEY).digest('hex');

describe('anonymous gateway key', () => {
  it('hashes like node and accepts only lowercase 64-hex digests', async () => {
    expect(await sha256Hex(KEY)).toBe(HASH);
    expect(isSha256Hex(HASH)).toBe(true);
    expect(isSha256Hex(HASH.toUpperCase())).toBe(false);
    expect(isSha256Hex(HASH.slice(1))).toBe(false);
    expect(isSha256Hex(null)).toBe(false);
  });

  it('matches the right key, trimmed, and nothing else', async () => {
    expect(await appKeyMatches(KEY, HASH)).toBe(true);
    expect(await appKeyMatches(` ${KEY}\n`, HASH)).toBe(true);
    expect(await appKeyMatches(KEY + 'x', HASH)).toBe(false);
    expect(await appKeyMatches(KEY, null)).toBe(false);
    expect(await appKeyMatches(KEY, 'not-a-hash')).toBe(false);
    expect(await appKeyMatches(null, HASH)).toBe(false);
    expect(await appKeyMatches('', HASH)).toBe(false);
  });

  it('refuses a short key even when its hash matches', async () => {
    const short = 'k'.repeat(MIN_KEY_CHARS - 1);
    expect(await appKeyMatches(short, createHash('sha256').update(short).digest('hex'))).toBe(false);
  });

  it('compares strings without an early exit on length mismatch', () => {
    expect(sameString('abc', 'abc')).toBe(true);
    expect(sameString('abc', 'abd')).toBe(false);
    expect(sameString('abc', 'abcd')).toBe(false);
  });

  it('keeps the header out of the CORS allow list, so browsers cannot send it', () => {
    const h = corsHeaders('https://udebt.hintwise.org');
    expect(h['access-control-allow-headers']).toBeDefined();
    expect(h['access-control-allow-headers']).not.toContain(ANON_HEADER);
  });
});

describe('anon-setup SQL', () => {
  type Admin = typeof import('../supabase-admin.mjs');
  let anonSetupSql: Admin['anonSetupSql'];
  let anonEmail: Admin['anonEmail'];
  it('loads the admin helpers', async () => {
    process.env.SUPABASE_ADMIN_NO_RUN = '1';
    const m = await import('../supabase-admin.mjs');
    anonSetupSql = m.anonSetupSql;
    anonEmail = m.anonEmail;
  });

  it('upserts one row and prints only a key prefix', () => {
    const q = anonSetupSql('udebt', '0b6f4a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', HASH);
    expect(q).toContain("values ('udebt', '0b6f4a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b'::uuid, '" + HASH + "')");
    expect(q).toContain('on conflict (slug) do update');
    expect(q).toContain("left(a.key_sha256, 8)");
    expect(q).toContain('::text as result');
    expect(anonEmail('udebt')).toBe('visitors+udebt@hintwise.org');
  });

  it('leaves app_key_only alone without the flag, so it runs before 0018 too', () => {
    const q = anonSetupSql('udebt', '0b6f4a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', HASH);
    expect(q).not.toContain('app_key_only');
    expect(anonSetupSql('udebt', '0b6f4a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', HASH, { appKeyOnly: false })).toBe(q);
  });

  it('with --app-key-only also switches the app to app-key-only and reports it', () => {
    const q = anonSetupSql('letmeclaudethat', '0b6f4a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', HASH, { appKeyOnly: true });
    expect(q).toContain("update platform.llm_apps set app_key_only = true where slug = 'letmeclaudethat';\n");
    expect(q).toContain("'app_key_only', l.app_key_only");
    expect(q.indexOf('insert into platform.llm_app_anon')).toBeLessThan(q.indexOf('update platform.llm_apps'));
    expect(q.indexOf('update platform.llm_apps')).toBeLessThan(q.indexOf('select jsonb_build_object'));
  });

  it('refuses bad slugs, user ids and hashes', () => {
    const uid = '0b6f4a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
    expect(() => anonSetupSql("x'; drop table y; --", uid, HASH)).toThrow(/slug/);
    expect(() => anonSetupSql('udebt', 'nope', HASH)).toThrow(/user id/);
    expect(() => anonSetupSql('udebt', uid, HASH.toUpperCase())).toThrow(/key-sha256/);
  });
});

describe('the 0013 migration', () => {
  it('lets the gateway (service_role) read the table and nobody else', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('../supabase/shared/0013_llm_app_anon.sql', import.meta.url), 'utf8');
    expect(sql).toContain('grant select on platform.llm_app_anon to service_role;');
    expect(sql).toContain('revoke all on platform.llm_app_anon from public, anon, authenticated;');
    expect(sql).toContain('enable row level security');
  });
});

describe('app-key-only apps (shared/0018)', () => {
  it('refuses a call without a checked app key only when the column is literally true', () => {
    expect(refusesWithoutAppKey({ app_key_only: true }, false)).toBe(true);
    expect(refusesWithoutAppKey({ app_key_only: true }, true)).toBe(false);
    expect(refusesWithoutAppKey({ app_key_only: false }, false)).toBe(false);
    // A gateway deployed before 0018 sees no column: off.
    expect(refusesWithoutAppKey({}, false)).toBe(false);
    expect(refusesWithoutAppKey({ app_key_only: null }, false)).toBe(false);
    expect(refusesWithoutAppKey({ app_key_only: 'true' }, false)).toBe(false);
    expect(refusesWithoutAppKey(null, false)).toBe(false);
    expect(refusesWithoutAppKey(undefined, false)).toBe(false);
  });

  it('answers 403 app with the slug and no secret', () => {
    const e = appKeyOnlyError('letmeclaudethat');
    expect(e.error).toBe('app');
    expect(e.message).toContain('"letmeclaudethat"');
    expect(e.message).toMatch(/app key/);
  });

  it('is wired into the gateway after the key and enabled checks, before app_seen, check mode and any spend', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../supabase/functions/llm-gateway/index.ts', import.meta.url), 'utf8');
    const refusal = src.indexOf('if (refusesWithoutAppKey(app, anonymous)) return json(origin, 403, appKeyOnlyError(slug.slug));');
    expect(refusal).toBeGreaterThan(0);
    // `anonymous` is true only past the 401 for a missing or wrong key.
    expect(src.indexOf("return json(origin, 401, { error: 'auth', anonymous: true")).toBeLessThan(refusal);
    expect(src.indexOf('if (!app || !app.enabled)')).toBeLessThan(refusal);
    for (const later of ["admin.rpc('app_seen'", 'parsed.body.check === true', 'validateRequest(parsed.body', 'spendFor(request.app', "admin.rpc('credit_reserve'", 'anthropic.beta.messages.create']) {
      expect(src.indexOf(later), later).toBeGreaterThan(refusal);
    }
  });

  it('adds one default-off column with no new grants and no RLS change', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('../supabase/shared/0018_llm_app_key_only.sql', import.meta.url), 'utf8');
    const code = sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
    expect(code).toContain('alter table platform.llm_apps add column if not exists app_key_only boolean not null default false;');
    expect(code).not.toMatch(/\b(grant|revoke|policy|row level security)\b/i);
  });

  it('turns it on for letmeclaudethat only, idempotently', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('../supabase/ops/letmeclaudethat-app-key-only.sql', import.meta.url), 'utf8');
    const code = sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
    expect(code).toContain("update platform.llm_apps set app_key_only = true where slug = 'letmeclaudethat';");
    expect(code.match(/\b(update|insert|delete)\b/gi)).toHaveLength(1);
  });
});
