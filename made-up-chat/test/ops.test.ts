// SPEC section 6, "Steps outside the code": the gateway row is an ops file, platform/supabase/ops/made-up-chat-llm-app.sql,
// written in the milestone and run only by PManager after the owner's further yes (Q3). Read as text here: one upsert of
// the made-up-chat row with the owner's amounts and the app's one model, and one select; nothing else. (It was also run
// twice against a stand-in of the table in PGlite when it was written: build/DECISIONS.md D-47.)
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_TOKENS, MODEL } from '../src/replies';
import { APP } from '../src/server/replies';

const FILE = '../platform/supabase/ops/made-up-chat-llm-app.sql';
// The ops file lives in the monorepo's platform/ folder, which a copy of the app alone does not have.
const MONOREPO = existsSync(FILE);
const SQL = MONOREPO ? readFileSync(FILE, 'utf8') : '';
const CODE = SQL.replace(/--[^\n]*/g, '');
const statements = CODE.split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);

describe.runIf(MONOREPO)('section 6: the gateway row, written and not run', () => {
  it('one upsert of platform.llm_apps for made-up-chat and one select of that row, nothing else', () => {
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/^insert into platform\.llm_apps \(/i);
    expect(statements[0]).toMatch(new RegExp(`values \\( ?'${APP}',`, 'i'));
    expect(statements[0]).toMatch(/on conflict \(slug\) do update set/i);
    expect(statements[1]).toMatch(/^select .* from platform\.llm_apps l where slug = 'made-up-chat'$/i);
    expect(CODE).not.toMatch(/\b(delete|drop|alter|grant|revoke|truncate|create)\b/i);
    expect(CODE.match(/\bupdate\b/gi)).toHaveLength(1); // only "do update set"
  });

  it("the owner's amounts, the app's one model and its max_tokens, the per-person cap equal to the day's, app key only", () => {
    const cols = statements[0].match(/^insert into platform\.llm_apps \(([^)]*)\)/i)![1].split(',').map((c) => c.trim());
    const vals = statements[0].match(/values \((.*)\) on conflict/i)![1].match(/'[^']*'|array\[[^\]]*\]|[^,\s][^,]*/g)!.map((v) => v.trim());
    const row = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    expect(row).toEqual({
      slug: `'${APP}'`,
      enabled: 'true',
      default_model: `'${MODEL}'`,
      allowed_models: `array['${MODEL}']`,
      max_tokens: String(MAX_TOKENS),
      cap_day_usd: '0.50',
      cap_week_usd: '2.00',
      cap_month_usd: '5.00',
      cap_user_day_usd: '0.50',
      app_key_only: 'true',
    });
    // Every column inserted is also set on conflict, so a second run resets the row.
    for (const c of cols.filter((c) => c != 'slug')) expect(statements[0]).toContain(`${c} = excluded.${c}`);
  });

  it('says it is not run by the build, and names the order of the steps and the kill switch', () => {
    expect(SQL).toMatch(/WRITTEN, NOT RUN/);
    expect(SQL).toContain('anon-setup made-up-chat --key-sha256=<hex> --app-key-only');
    expect(SQL).toContain("update platform.llm_apps set enabled = false where slug = 'made-up-chat';");
  });
});
