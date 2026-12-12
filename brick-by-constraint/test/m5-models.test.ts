// @vitest-environment node
/**
 * AC-54: the saved models' repository, in memory and over Supabase. One set of cases runs on both: the in-memory
 * repository (MemoryModels.forPerson) and SupabaseModels on supabase-js, whose requests go to test/pglite-rest.ts, a
 * real Postgres (PGlite) holding migration 0001, so the limits of AC-20 and AC-21 are the database's own (the
 * criterion's "fake client that applies the same limits"). A model, its tiling (by SHA-256 of the canonical brick
 * text), its settings and its metrics come back equal.
 */
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseLayerText } from '../src/core/layer-text';
import { brickText, tileGreedy } from '../src/core/tiling';
import {
  BLOCKED_SENTENCE,
  fieldsProblem,
  LIMIT_SENTENCE,
  MemoryModels,
  newShareCode,
  RepoError,
  SupabaseAdmin,
  SupabaseModels,
  SupabaseShared,
  type ModelFields,
  type ModelRepository,
} from '../src/lib/models';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { SAMPLES } from '../src/samples';
import { PgRest, SCHEMA, tokenFor } from './pglite-rest';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

function fieldsOf(sampleIndex: number, name?: string): ModelFields {
  const s = SAMPLES[sampleIndex];
  const r = parseLayerText(s.text);
  if (!r.ok) throw new Error('sample');
  return {
    name: name ?? s.name,
    source: 'sample',
    voxels: s.text,
    bricks: brickText(tileGreedy(r.model)),
    settings: { seed: 7, effort: 'normal', engine: 1 },
    metrics: { bricks: 10, pieces: 1, floating: 0, hung: 0, weak: 0, stackedSeams: 3, verdict: 'Holds together' },
  };
}

interface Backend {
  name: string;
  repo(person: string): ModelRepository;
  /** An admin's block on the person's sharing. */
  block(person: string): Promise<void>;
  /** A row as the database holds it (for the "no other change" checks). */
  raw(id: string): Promise<Record<string, unknown> | undefined>;
}

let rest: PgRest;
const memory = new MemoryModels();

const backends: Backend[] = [
  {
    name: 'in memory',
    repo: (p) => memory.forPerson(p),
    block: async (p) => memory.block(p),
    raw: async (id) => {
      const r = memory.rows.get(id);
      return r ? { ...r } : undefined;
    },
  },
  {
    name: 'Supabase over Postgres',
    repo: (p) =>
      new SupabaseModels(
        createClient('https://auth.hintwise.org', 'anon-key', {
          ...CLIENT_OPTIONS,
          auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false },
          global: { fetch: rest.fetch(), headers: { Authorization: `Bearer ${tokenFor(p)}` } },
        }),
      ),
    block: async (p) => {
      await rest.addUser(p);
      await rest.db.query(`insert into ${SCHEMA}.share_blocks (user_id) values ($1) on conflict do nothing`, [p]);
      await rest.db.query(`delete from ${SCHEMA}.shares where user_id = $1`, [p]);
    },
    raw: async (id) => (await rest.db.query<Record<string, unknown>>(`select * from ${SCHEMA}.models where id = $1`, [id])).rows[0],
  },
];

beforeAll(async () => {
  rest = await PgRest.start();
});

describe.each(backends.map((b, i) => [b.name, i] as const))('AC-54: the repository, %s', (_name, index) => {
  const b = () => backends[index];
  const base = 0x100 * (index + 1);

  it('a saved model comes back equal: the layer text, the tiling by SHA-256, the settings and the metrics', async () => {
    const repo = b().repo(uid(base + 1));
    const f = fieldsOf(1);
    const saved = await repo.create(f);
    const back = await repo.get(saved.id);
    expect(back).not.toBeNull();
    expect(back!.voxels).toBe(f.voxels);
    expect(sha(back!.bricks)).toBe(sha(f.bricks));
    expect(back!.settings).toEqual(f.settings);
    expect(back!.metrics).toEqual(f.metrics);
    expect(back!.name).toBe(f.name);
    expect(back!.source).toBe('sample');
    expect(back!.shareCode).toBeNull();
    // An improved layout's settings are numbers and words; a greedy one's are empty, and come back empty.
    const greedy = await repo.create({ ...f, settings: {} });
    expect((await repo.get(greedy.id))!.settings).toEqual({});
  });

  it('the list holds the summaries, newest saved first, without voxels or bricks, and the link code once shared', async () => {
    const repo = b().repo(uid(base + 2));
    const a = await repo.create(fieldsOf(0, 'First'));
    const c = await repo.create(fieldsOf(2, 'Second'));
    await new Promise((r) => setTimeout(r, 5));
    await repo.update(a.id, { name: 'First again' });
    const list = await repo.list();
    expect(list.map((m) => m.name)).toEqual(['First again', 'Second']);
    expect(list[0]).not.toHaveProperty('voxels');
    expect(list[0]).not.toHaveProperty('bricks');
    const code = await repo.share(c.id);
    expect((await repo.list()).find((m) => m.id === c.id)!.shareCode).toBe(code);
  });

  it('AC-20 through the repository: names of 1 to 60 characters without control characters; the 31st model is refused with the database sentence', async () => {
    const repo = b().repo(uid(base + 3));
    for (const name of ['', 'x'.repeat(61), 'tab\there']) await expect(repo.create(fieldsOf(0, name))).rejects.toBeInstanceOf(RepoError);
    await repo.create(fieldsOf(0, 'x'.repeat(60)));
    for (let i = 1; i < 30; i += 1) await repo.create(fieldsOf(0, `M${i}`));
    const err = await repo.create(fieldsOf(0, 'One too many')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RepoError);
    expect((err as RepoError).message).toBe(LIMIT_SENTENCE);
    expect((err as RepoError).code).toBe('refused');
  });

  it('AC-20: settings and metrics are objects of at most 1,000 bytes; a 2,000-byte object and an array are refused', async () => {
    const repo = b().repo(uid(base + 4));
    await expect(repo.create({ ...fieldsOf(0), settings: { pad: 'x'.repeat(2000) } })).rejects.toBeInstanceOf(RepoError);
    await expect(repo.create({ ...fieldsOf(0), metrics: [1, 2] as unknown as ModelFields['metrics'] })).rejects.toBeInstanceOf(RepoError);
    await expect(repo.create({ ...fieldsOf(0), voxels: 'x'.repeat(150_001) })).rejects.toBeInstanceOf(RepoError);
  });

  it('an owner update changes only name, voxels, bricks, settings and metrics; a resized model saves over its row', async () => {
    const repo = b().repo(uid(base + 5));
    const saved = await repo.create(fieldsOf(0));
    const before = await b().raw(saved.id);
    const bigger = fieldsOf(3);
    const after = await repo.update(saved.id, { voxels: bigger.voxels, bricks: bigger.bricks, settings: {}, metrics: { bricks: 1 }, source: 'vox' } as never);
    expect(after.id).toBe(saved.id);
    expect(after.voxels).toBe(bigger.voxels);
    expect(after.bricks).toBe(bigger.bricks);
    expect(after.source).toBe('sample');
    const raw = await b().raw(saved.id);
    expect(String(raw!.created_at ?? raw!.createdAt)).toBe(String(before!.created_at ?? before!.createdAt));
    expect((await repo.list()).length).toBe(1);
  });

  it("another person reaches none of it: get, update, remove, share and unshare of A's model", async () => {
    const a = b().repo(uid(base + 6));
    const other = b().repo(uid(base + 7));
    const saved = await a.create(fieldsOf(0));
    expect(await other.get(saved.id)).toBeNull();
    expect(await other.list()).toEqual([]);
    await expect(other.update(saved.id, { name: 'Mine now' })).rejects.toMatchObject({ code: 'gone' });
    await other.remove(saved.id);
    await expect(other.share(saved.id)).rejects.toBeInstanceOf(RepoError);
    await expect(other.unshare(saved.id)).rejects.toBeInstanceOf(RepoError);
    expect((await a.get(saved.id))!.name).toBe(SAMPLES[0].name);
  });

  it('AC-21: a code of 16 hexadecimal characters, the same on a second call; unshare stops it; sharing switched off is refused with its sentence', async () => {
    const who = uid(base + 8);
    const repo = b().repo(who);
    const saved = await repo.create(fieldsOf(0));
    const code = await repo.share(saved.id);
    expect(code).toMatch(/^[0-9a-f]{16}$/);
    expect(await repo.share(saved.id)).toBe(code);
    await repo.unshare(saved.id);
    expect((await repo.get(saved.id))!.shareCode).toBeNull();
    await b().block(who);
    const err = await repo.share(saved.id).catch((e: unknown) => e);
    expect((err as RepoError).message).toBe(BLOCKED_SENTENCE);
  });

  it('removing a model removes it and its link', async () => {
    const repo = b().repo(uid(base + 9));
    const saved = await repo.create(fieldsOf(0));
    await repo.share(saved.id);
    await repo.remove(saved.id);
    expect(await repo.get(saved.id)).toBeNull();
    expect(await repo.list()).toEqual([]);
  });

  it('AC-64 and AC-22 through the repository: the person data, then "Delete all my data" counts what went, keeps the block and nothing of another person goes', async () => {
    const who = uid(base + 10);
    const repo = b().repo(who);
    const other = b().repo(uid(base + 11));
    const theirs = await other.create(fieldsOf(0));
    await repo.touchVisit();
    const one = await repo.create(fieldsOf(0, 'One'));
    await repo.create(fieldsOf(1, 'Two'));
    const code = await repo.share(one.id);
    const data = await repo.personData();
    expect(data.visit).not.toBeNull();
    expect(Date.parse(data.visit!.firstSeen)).not.toBeNaN();
    expect(data.sharingBlockedAt).toBeNull();
    expect(data.models.map((m) => [m.name, m.shareCode])).toEqual([
      ['One', code],
      ['Two', null],
    ]);
    expect(data.models[0].voxels).toBe(fieldsOf(0).voxels);
    expect(await repo.deleteMyData()).toEqual({ models: 2, shares: 1 });
    expect(await repo.list()).toEqual([]);
    expect((await repo.personData()).visit).toBeNull();
    expect(await other.get(theirs.id)).not.toBeNull();
    await b().block(who);
    expect(await repo.deleteMyData()).toEqual({ models: 0, shares: 0 });
    expect((await repo.personData()).sharingBlockedAt).not.toBeNull();
  });
});

describe('the in-memory repository on its own', () => {
  it('touch_visit moves the last use at most once an hour', async () => {
    let t = Date.parse('2026-12-12T10:00:00Z');
    const mem = new MemoryModels(() => new Date(t));
    const repo = mem.forPerson('p');
    await repo.touchVisit();
    t += 30 * 60_000;
    await repo.touchVisit();
    expect(mem.visits.get('p')).toEqual({ firstSeen: '2026-12-12T10:00:00.000Z', lastSeen: '2026-12-12T10:00:00.000Z' });
    t += 31 * 60_000;
    await repo.touchVisit();
    expect(mem.visits.get('p')!.lastSeen).toBe('2026-12-12T11:01:00.000Z');
  });

  it("the link code is the 8 random bytes in hexadecimal; a blocked person's code reads nothing", async () => {
    expect(newShareCode(() => new Uint8Array([0, 1, 2, 171, 205, 239, 16, 255]))).toBe('000102abcdef10ff');
    const mem = new MemoryModels();
    const repo = mem.forPerson('p');
    const m = await repo.create(fieldsOf(0));
    const code = await repo.share(m.id);
    expect(mem.sharedRow(code)!.name).toBe(SAMPLES[0].name);
    expect(mem.sharedRow('0000000000000000')).toBeNull();
    mem.block('p');
    expect(mem.sharedRow(code)).toBeNull();
  });

  it('fieldsProblem names the first rule broken', () => {
    expect(fieldsProblem(fieldsOf(0))).toBeNull();
    expect(fieldsProblem({ name: 'a\u0085b' })).toBe('name');
    expect(fieldsProblem({ source: 'scan' as never })).toBe('source');
    expect(fieldsProblem({ bricks: 'x'.repeat(300_001) })).toBe('bricks');
    expect(fieldsProblem({ settings: null as never })).toBe('settings');
    expect(fieldsProblem({ name: '\u{1F9F1}'.repeat(60) })).toBeNull();
  });
});

describe('SupabaseModels when the service fails', () => {
  const broken = (body: unknown, status = 500) =>
    new SupabaseModels(
      createClient('https://auth.hintwise.org', 'anon-key', {
        ...CLIENT_OPTIONS,
        auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false },
        global: { fetch: (async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as typeof fetch },
      }),
    );

  it('an error the database words for people keeps its sentence; anything else is "failed"', async () => {
    const limit = await broken({ code: 'P0001', message: LIMIT_SENTENCE }, 400)
      .create(fieldsOf(0))
      .catch((e: unknown) => e);
    expect(limit).toMatchObject({ code: 'refused', message: LIMIT_SENTENCE });
    for (const call of ['list', 'touchVisit', 'personData', 'deleteMyData'] as const) {
      const e = await broken({ code: 'XX000', message: 'resting' })[call]().catch((x: unknown) => x);
      expect(e, call).toMatchObject({ code: 'failed' });
    }
    expect(await broken({ code: '42501', message: 'no' }, 403).share('x').catch((e: unknown) => e)).toMatchObject({ code: 'refused' });
  });

  it('a share that answers no code, and a delete that answers no row, are read safely', async () => {
    expect(await broken(null, 200).share('x').catch((e: unknown) => e)).toMatchObject({ code: 'failed' });
    expect(await broken([], 200).deleteMyData()).toEqual({ models: 0, shares: 0 });
  });
});

describe('m5b over Supabase: the shared reader as anyone, and the admin functions (AC-60, AC-65)', () => {
  const client = (token: string | null) =>
    createClient('https://auth.hintwise.org', 'anon-key', {
      ...CLIENT_OPTIONS,
      auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false },
      global: { fetch: rest.fetch(), headers: token ? { Authorization: `Bearer ${token}` } : {} },
    });

  it('a signed-out visitor reads a shared model by its code: its public fields only; an unknown or stopped code reads null', async () => {
    const owner = uid(0x901);
    const repo = backends[1].repo(owner);
    const m = await repo.create(fieldsOf(0, 'Shared arch'));
    const code = await repo.share(m.id);
    const anon = new SupabaseShared(client(null));
    const row = await anon.shared(code);
    expect(row).toMatchObject({ name: 'Shared arch', voxels: fieldsOf(0).voxels, bricks: fieldsOf(0).bricks, metrics: fieldsOf(0).metrics, settings: fieldsOf(0).settings });
    expect(Object.keys(row!).sort()).toEqual(['bricks', 'createdAt', 'metrics', 'name', 'settings', 'voxels']);
    expect(await anon.shared('ffffffffffffffff')).toBeNull();
    await repo.unshare(m.id);
    expect(await anon.shared(code)).toBeNull();
  });

  it('an admin lists people and shares, blocks a person by a code and lets them share again; a non-admin is refused by the database', async () => {
    const owner = uid(0x902);
    const admin = uid(0x903);
    await rest.addUser(admin, 'admin@example.com');
    await rest.db.query('insert into platform.admins (user_id) values ($1) on conflict do nothing', [admin]);
    const repo = backends[1].repo(owner);
    const m = await repo.create(fieldsOf(0, 'Owner model'));
    const code = await repo.share(m.id);
    await repo.touchVisit();
    const a = new SupabaseAdmin(client(tokenFor(admin)));
    expect(await a.isAdmin()).toBe(true);
    const person = (await a.users()).find((p) => p.userId === owner)!;
    expect(person).toMatchObject({ models: 1, shares: 1, sharingBlocked: false });
    expect(typeof person.lastSeen).toBe('string');
    expect((await a.shares()).find((s) => s.code === code)).toMatchObject({ modelName: 'Owner model' });
    expect(await a.blockShare(code)).toBe(true);
    expect(await a.blockShare(code)).toBe(false);
    expect((await a.users()).find((p) => p.userId === owner)!.sharingBlocked).toBe(true);
    expect(await a.unblock(owner)).toBe(true);
    expect(await a.unblock(owner)).toBe(false);
    const not = new SupabaseAdmin(client(tokenFor(owner)));
    expect(await not.isAdmin()).toBe(false);
    for (const call of [() => not.users(), () => not.shares(), () => not.blockShare(code), () => not.unblock(owner)]) await expect(call()).rejects.toMatchObject({ code: 'refused' });
  });

  it('the in-memory admin refuses a non-admin the same way', async () => {
    const mem = new MemoryModels();
    const a = mem.adminFor('nobody');
    expect(await a.isAdmin()).toBe(false);
    for (const call of [() => a.users(), () => a.shares(), () => a.blockShare('x'), () => a.unblock('y')]) await expect(call()).rejects.toMatchObject({ code: 'refused' });
    mem.admins.add('boss');
    expect(await mem.adminFor('boss').blockShare('0000000000000000')).toBe(false);
  });

  it('failures of the shared reader and the admin calls are "failed"', async () => {
    const broken = createClient('https://auth.hintwise.org', 'anon-key', {
      ...CLIENT_OPTIONS,
      auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false },
      global: { fetch: (async () => new Response(JSON.stringify({ code: 'XX000', message: 'resting' }), { status: 500, headers: { 'content-type': 'application/json' } })) as typeof fetch },
    });
    await expect(new SupabaseShared(broken).shared('0000000000000000')).rejects.toMatchObject({ code: 'failed' });
    const a = new SupabaseAdmin(broken);
    for (const call of [() => a.isAdmin(), () => a.users(), () => a.shares(), () => a.blockShare('x'), () => a.unblock('y')]) await expect(call()).rejects.toMatchObject({ code: 'failed' });
  });
});
