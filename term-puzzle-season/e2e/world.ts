/**
 * A group made through the app's own Data API calls (src/lib/api.ts on supabase-js), answered by the Postgres stand-in
 * of test/pglite-rest.ts in the Playwright process, as test/m5.test.ts does: quicker than drawing every step in the page,
 * for milestone 6's checks of finished pages (AC-51, AC-53, AC-54, AC-55, AC-57). The walkthrough (AC-56) does every
 * step in the page instead.
 */
import { createClient } from '@supabase/supabase-js';
import { puzzleByKey } from '../src/engine';
import { SupabaseApi, type Api } from '../src/lib/api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { topUp } from '../src/ui/inputs';
import { type PgRest, SCHEMA, tokenFor } from '../test/pglite-rest';
import { person, type Person } from './stubs';

/** The Data API as `p`, straight to the stand-in (no browser). */
export function apiAs(rest: PgRest, p: Person): Api {
  return new SupabaseApi(
    createClient('https://auth.hintwise.org', 'anon-key', {
      ...CLIENT_OPTIONS,
      auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, storageKey: `tps-e2e-${p.id}` },
      global: { fetch: rest.fetch(), headers: { Authorization: `Bearer ${tokenFor(p.id, p.email)}` } },
    }),
  );
}

export interface World {
  ann: Person;
  ben: Person;
  cleo: Person;
  admin: Person;
  groupId: string;
  seasonId: string;
  puzzleId: string;
  code: string;
  shareCode: string;
  /** The app's own routes for this group. */
  urls: { home: string; group: string; setup: string; season: string; puzzle: string; shared: string; admin: string; privacy: string; about: string };
}

/**
 * Ann runs "Polish club" (its Warm-up season and Lantern Row, open now, with inputs); Ben joins and solves stage 1;
 * Cleo joins and solves nothing; the board is shared; an admin is in platform.admins. Each person is added to `people`
 * so serveAuth knows them.
 */
export async function makeWorld(rest: PgRest, people: Person[], name = 'Polish club'): Promise<World> {
  const [ann, ben, cleo, admin] = ['Ann', 'Ben', 'Cleo', 'Admin'].map((n) => person(n));
  people.push(ann, ben, cleo, admin);
  for (const p of [ann, ben, cleo, admin]) await rest.addUser(p.id, p.email);
  await rest.db.query(`insert into platform.admins (user_id) values ($1) on conflict do nothing`, [admin.id]);
  const a = apiAs(rest, ann);
  const g = await a.createGroup(name, 'America/Los_Angeles', true);
  if (!g.ok) throw new Error(`createGroup: ${g.code}`);
  const made = await topUp(a, [g.season_puzzle_id], 10, () => true);
  if (made.failed) throw new Error('topUp failed');
  const join = async (p: Person, nick: string) => {
    const r = await apiAs(rest, p).joinGroup(g.join_code, nick, true);
    if (!r.ok) throw new Error(`joinGroup: ${r.code}`);
  };
  await join(ben, 'Benbrook');
  await join(cleo, 'Cleo');
  const b = apiAs(rest, ben);
  const assigned = await b.assignInput(g.season_puzzle_id);
  if (!assigned.ok || assigned.kind !== 'seed') throw new Error('assignInput');
  const p01 = puzzleByKey('p01');
  if (!p01) throw new Error('p01');
  const [first] = p01.solve(p01.generate(assigned.seed).input);
  const r = await b.recordAnswer(g.season_puzzle_id, 1, first);
  if (!r.ok || !r.correct) throw new Error('recordAnswer');
  await apiAs(rest, cleo).assignInput(g.season_puzzle_id);
  const share = await a.setShare(g.season_id, true);
  if (!share.ok || !share.share_code) throw new Error('setShare');
  const groupId = g.group_id;
  const seasonId = g.season_id;
  // The organiser's season, set as a season would be: an AI policy (the puzzle page shows it).
  await rest.db.query(`update ${SCHEMA}.seasons set ai_policy = 'allowed' where id = $1`, [seasonId]);
  return {
    ann,
    ben,
    cleo,
    admin,
    groupId,
    seasonId,
    puzzleId: g.season_puzzle_id,
    code: g.join_code,
    shareCode: share.share_code,
    urls: {
      home: '/#/',
      group: `/#/g/${groupId}`,
      setup: `/#/g/${groupId}/season/${seasonId}/setup`,
      season: `/#/g/${groupId}/season/${seasonId}`,
      puzzle: `/#/g/${groupId}/season/${seasonId}/p/1`,
      shared: `/#/s/${share.share_code}`,
      admin: '/#/admin',
      privacy: '/#/privacy',
      about: '/#/about',
    },
  };
}
