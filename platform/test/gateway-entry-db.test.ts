/**
 * The gateway's own entry point (supabase/functions/llm-gateway/index.ts)
 * against a real Postgres with the shared SQL: supabase-js and the Anthropic
 * SDK are replaced by stand-ins, the first of which runs each query on its own
 * connection as service_role. The model answers only when a test says so, so
 * "at the same time" is exact and nothing waits on the clock.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import { costUsd } from '../src/gateway/pricing.ts';
import { estimatePromptTokens } from '../src/gateway/reserve.ts';
import { createDb, PG_URL, type TestDb } from './gateway-db.ts';

interface ModelCall {
  params: Record<string, unknown>;
  answer(v: unknown): void;
  fail(e: unknown): void;
}
const stub = vi.hoisted(() => ({ pool: null as unknown, calls: [] as unknown[] }));
const pool = (): pg.Pool => stub.pool as pg.Pool;
const calls = stub.calls as ModelCall[];

vi.mock('npm:@supabase/supabase-js@2', () => {
  const run = async (sql: string, args: unknown[]) => {
    try {
      return { rows: (await pool().query(sql, args)).rows as Record<string, unknown>[], error: null };
    } catch (e) {
      return { rows: [], error: { message: (e as Error).message } };
    }
  };
  // Set-returning functions come back as an array of rows, the others as their value, as from PostgREST.
  const SETS = new Set(['llm_spend_and_calls', 'llm_spend_and_held', 'llm_reserve']);
  const createClient = () => ({
    auth: { getUser: async (jwt: string) => ({ data: { user: { id: jwt } }, error: null }) },
    async rpc(fn: string, args: Record<string, unknown>) {
      const names = Object.keys(args);
      const { rows, error } = await run(`select * from platform.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')})`, Object.values(args));
      return { data: error ? null : SETS.has(fn) ? rows : rows[0]?.[fn], error };
    },
    from: (table: string) => ({
      select(cols: string) {
        const where: [string, unknown][] = [];
        const q = {
          eq(c: string, v: unknown) {
            where.push([c, v]);
            return q;
          },
          async maybeSingle() {
            const { rows, error } = await run(`select ${cols} from platform.${table} where ${where.map(([c], i) => `${c} = $${i + 1}`).join(' and ')}`, where.map(([, v]) => v));
            return { data: rows[0] ?? null, error };
          },
        };
        return q;
      },
      async insert(row: Record<string, unknown>) {
        const names = Object.keys(row);
        const { error } = await run(`insert into platform.${table} (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
        return { error };
      },
    }),
  });
  return { createClient };
});

vi.mock('npm:@anthropic-ai/sdk', () => ({
  default: class {
    beta = {
      messages: {
        create(params: Record<string, unknown>) {
          const p = new Promise((answer, fail) => stub.calls.push({ params, answer, fail }));
          p.catch(() => undefined);
          return Object.assign(p, { asResponse: () => p });
        },
      },
    };
  },
}));

const IN_CI = Boolean(process.env.CI);
it.runIf(IN_CI)('PLATFORM_PG_URL is set in CI (the platform job starts its Postgres)', () => {
  expect(PG_URL, 'PLATFORM_PG_URL is missing: the CI job must start Postgres and pass its address').toBeTruthy();
});

describe.skipIf(!PG_URL)('llm-gateway on a real Postgres', () => {
  let db: TestDb;
  let handler: (req: Request) => Promise<Response>;
  let unload: (ev: unknown) => void;
  const waitUntil = vi.fn();

  beforeAll(async () => {
    db = await createDb();
    stub.pool = db.service;
    vi.stubGlobal('EdgeRuntime', { waitUntil });
    vi.stubGlobal('Deno', { env: { get: () => 'x' }, serve: (h: typeof handler) => void (handler = h) });
    vi.stubGlobal('addEventListener', (type: string, f: typeof unload) => {
      if (type === 'beforeunload') unload = f;
    });
    // By URL: the entry is Deno code, outside this project's tsconfig.
    await import(new URL('../supabase/functions/llm-gateway/index.ts', import.meta.url).href);
  }, 60_000);
  afterAll(async () => {
    vi.unstubAllGlobals();
    await db?.drop();
  });
  beforeEach(() => {
    calls.length = 0;
  });

  const MODEL = 'claude-haiku-5-5';
  const post = (user: string, body: Record<string, unknown>): Promise<Response> =>
    handler(
      new Request('http://gateway.test/', {
        method: 'POST',
        headers: { authorization: `Bearer ${user}` },
        body: JSON.stringify({ model: MODEL, max_tokens: 1000, messages: [{ role: 'user', content: 'hi' }], ...body }),
      }),
    );
  const reply = { model: MODEL, usage: { input_tokens: 10, output_tokens: 10 }, content: [] };
  const rows = async (sql: string, args: unknown[]): Promise<Record<string, unknown>[]> => (await db.root.query(sql, args)).rows;
  const usage = (app: string) => rows('select ok, error, input_tokens, output_tokens, cost_usd::float as cost, paid_with_credit as paid from platform.llm_usage where app = $1 order by id', [app]);
  const held = (app: string) => rows('select amount_usd::float as amount, paid_with_credit as paid from platform.llm_reservations where app = $1', [app]);
  const reached = (n: number) => vi.waitFor(() => expect(calls.length).toBe(n), { timeout: 10_000, interval: 5 });

  /** Sends every request at once; the model answers none until each has reached it or been answered. */
  async function burst(sent: Promise<Response>[]): Promise<{ through: number; answers: { status: number; body: Record<string, unknown> }[] }> {
    let answered = 0;
    for (const p of sent) void p.then(() => (answered += 1));
    await vi.waitFor(() => expect(calls.length + answered).toBe(sent.length), { timeout: 20_000, interval: 5 });
    const through = calls.length;
    for (const c of calls) c.answer(reply);
    const answers = await Promise.all(sent.map(async (p) => ({ status: (await p).status, body: (await (await p).json()) as Record<string, unknown> })));
    return { through, answers };
  }
  const N = 20;
  const times = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

  it('lets exactly K of N parallel calls through a cap on calls', async () => {
    const app = await db.app({ cap_app_user_day_calls: 3 });
    const user = await db.user();
    const { through, answers } = await burst(times(N, () => post(user, { app })));
    expect(through).toBe(3);
    expect(answers.filter((a) => a.status === 200)).toHaveLength(3);
    const refused = answers.filter((a) => a.status !== 200);
    expect(refused).toHaveLength(N - 3);
    for (const a of refused) expect(a).toMatchObject({ status: 429, body: { error: 'cap', scope: 'app-user-day-calls', credits: 0 } });
    expect(await usage(app)).toHaveLength(3);
    expect(await held(app)).toEqual([]);
  });

  it('lets exactly K of N parallel calls through a dollar cap, for one person and for an app with many people', async () => {
    // Learn what one such call holds, then allow three and a half of them: the fourth starts under the cap.
    const probe = await db.app();
    const one = post(await db.user(), { app: probe });
    await reached(1);
    const amount = (await held(probe))[0]?.amount as number | undefined;
    calls[0].answer(reply);
    await one;
    for (const [cap, scope, people] of [
      ['cap_user_day_usd', 'user-day', 1],
      ['cap_app_user_day_usd', 'app-user-day', 1],
      ['cap_app_user_week_usd', 'app-user-week', 1],
      ['cap_day_usd', 'app-day', N],
      ['cap_week_usd', 'app-week', N],
      ['cap_month_usd', 'app-month', N],
    ] as const) {
      calls.length = 0;
      const app = await db.app({ [cap]: (amount ?? 0.002) * 3.5 });
      const users = await Promise.all(times(people, () => db.user()));
      const { through, answers } = await burst(times(N, (i) => post(users[i % people], { app })));
      expect([cap, through]).toEqual([cap, 4]);
      for (const a of answers.filter((x) => x.status !== 200)) expect(a).toMatchObject({ status: 429, body: { error: 'cap', scope } });
    }
  }, 60_000);

  // The caps and request sizes of the two apps whose visitors share one stand-in user (ops/ypai-caps.sql,
  // udebt/supabase/ops/udebt-llm-caps.sql), 30 at once, nothing spent.
  it.each([
    ['a chat with a 190 KB prompt, $2 a day', { cap_day_usd: 5, cap_user_day_usd: 2 }, 189_600, 600, 13],
    ['a chat with a 60 KB prompt, $2 a day', { cap_day_usd: 5, cap_user_day_usd: 2 }, 60_000, 600, 30],
    ['a quiz request of 70 KB, $1 a day', { cap_day_usd: 5, cap_user_day_usd: 1 }, 70_000, 4096, 10],
  ])('leaves room for visitors who share one cap: %s', async (_name, caps, size, max_tokens, expected) => {
    const app = await db.app(caps);
    const user = await db.user();
    const body = { app, model: 'claude-sonnet-5-5', max_tokens, messages: [{ role: 'user', content: 'x'.repeat(size) }] };
    expect((await burst(times(30, () => post(user, body)))).through).toBe(expected);
  });

  it('does not count one person\'s calls in flight against another', async () => {
    const app = await db.app({ cap_app_user_day_calls: 1, cap_user_day_usd: 0.000001 });
    const [a, b] = [await db.user(), await db.user()];
    const first = post(a, { app });
    await reached(1);
    const second = post(b, { app });
    await reached(2);
    expect((await post(a, { app })).status).toBe(429);
    for (const c of calls) c.answer(reply);
    expect([(await first).status, (await second).status]).toEqual([200, 200]);
  });

  it('refuses for a call in flight only until it must have ended, and reports it in check mode', async () => {
    const app = await db.app({ cap_app_user_day_calls: 1 });
    const user = await db.user();
    const first = post(user, { app });
    await reached(1);
    const refused = (await (await post(user, { app })).json()) as { resets_at: string; message: string };
    expect(Date.parse(refused.resets_at) - Date.now()).toBeLessThanOrEqual(600_000);
    expect(refused.message).toMatch(/still running/);
    const check = await (await post(user, { app, check: true })).json();
    expect(check).toMatchObject({ allowed: false, scope: 'app-user-day-calls', calls_left: 0, resets_at: refused.resets_at });
    calls[0].answer(reply);
    await first;
    const after = (await (await post(user, { app })).json()) as { resets_at: string; message: string };
    expect(after.resets_at).toMatch(/T00:00:00\.000Z$/);
    expect(after.message).toMatch(/is reached/);
  });

  it('releases the reservation of a failed call, and the place it held', async () => {
    const app = await db.app({ cap_app_user_day_calls: 1 });
    const user = await db.user();
    const first = post(user, { app });
    await reached(1);
    calls[0].fail(Object.assign(new Error('overloaded'), { status: 529 }));
    expect((await first).status).toBe(502);
    expect(await held(app)).toEqual([]);
    expect(await usage(app)).toEqual([{ ok: false, error: 'Error 529: overloaded', input_tokens: 0, output_tokens: 0, cost: 0, paid: false }]);
    const second = post(user, { app });
    await reached(2);
    calls[1].answer(reply);
    expect((await second).status).toBe(200);
  });

  it('keeps the cost of a call whose account is deleted while it runs', async () => {
    const app = await db.app();
    const user = await db.user();
    const sent = post(user, { app });
    await reached(1);
    await db.root.query('delete from auth.users where id = $1', [user]);
    calls[0].answer(reply);
    expect((await sent).status).toBe(200);
    expect(await usage(app)).toMatchObject([{ ok: true, output_tokens: 10 }]);
    expect(await held(app)).toEqual([]);
  });

  const enc = new TextEncoder();
  const event = (o: { type: string } & Record<string, unknown>) => enc.encode(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
  const START = event({ type: 'message_start', message: { model: MODEL, usage: { input_tokens: 10, output_tokens: 1 } } });
  function upstream() {
    let c!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (x) => void (c = x) });
    return { res: new Response(body), send: (b: Uint8Array) => c.enqueue(b), close: () => c.close() };
  }

  it('settles a stream when it ends, when its first event is an error, and when its request fails', async () => {
    const app = await db.app();
    const user = await db.user();
    const good = post(user, { app, stream: true });
    await reached(1);
    const up = upstream();
    calls[0].answer(up.res);
    up.send(START);
    const res = await good;
    expect(res.status).toBe(200);
    expect(await held(app)).toHaveLength(1);
    up.send(event({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 7 } }));
    up.send(event({ type: 'message_stop' }));
    up.close();
    await res.text();
    expect(await held(app)).toEqual([]);

    const bad = post(user, { app, stream: true });
    await reached(2);
    const up2 = upstream();
    calls[1].answer(up2.res);
    up2.send(event({ type: 'error', error: { type: 'overloaded_error', message: 'busy' } }));
    expect((await bad).status).toBe(502);
    expect(await held(app)).toEqual([]);

    const refused = post(user, { app, stream: true });
    await reached(3);
    calls[2].fail(new Error('no'));
    expect((await refused).status).toBe(502);
    expect(await held(app)).toEqual([]);
    expect(await usage(app)).toMatchObject([{ ok: true, output_tokens: 7 }, { ok: false, error: 'overloaded_error 529: busy' }, { ok: false, error: 'Error: no' }]);
  });

  it('settles every open call once when the worker stops, wherever it is', async () => {
    const app = await db.app();
    const user = await db.user();
    const done = post(user, { app });
    await reached(1);
    calls[0].answer(reply);
    await done;
    const plain = post(user, { app });
    await reached(2);
    const early = post(user, { app, stream: true }); // no event yet
    await reached(3);
    const open = post(user, { app, stream: true });
    await reached(4);
    const up = upstream();
    calls[3].answer(up.res);
    up.send(START);
    const text = (await open).text();
    expect(await held(app)).toHaveLength(3);

    waitUntil.mockClear();
    unload({ detail: { reason: 'wall_clock' } });
    expect(waitUntil).toHaveBeenCalledTimes(3); // the worker is kept alive for each row
    expect(await text).toContain('"type":"error"');
    await vi.waitFor(async () => expect(await held(app)).toEqual([]), { timeout: 10_000, interval: 5 });
    const shut = 'Shutdown: The gateway stopped before the call ended (wall_clock).';
    const input_tokens = estimatePromptTokens({ messages: [{ role: 'user', content: 'hi' }] });
    const expected = [
      { ok: true, error: null, output_tokens: 10 },
      { ok: false, error: `${shut}; no answer yet: input_tokens is an estimate, output_tokens is max_tokens`, output_tokens: 1000, input_tokens, cost: costUsd(MODEL, { input_tokens, output_tokens: 1000 }) },
      { ok: false, error: `${shut}; no answer yet: input_tokens is an estimate`, output_tokens: 0, input_tokens, cost: costUsd(MODEL, { input_tokens }) },
      { ok: false, error: `${shut}; output_tokens is max_tokens (no final message_delta)`, output_tokens: 1000 },
    ];
    const byError = (a: { error?: unknown }, b: { error?: unknown }) => String(a.error).localeCompare(String(b.error));
    expect((await usage(app)).sort(byError)).toMatchObject(expected.sort(byError));

    // Answers that still arrive change nothing: each call is settled once.
    calls[1].answer(reply);
    calls[2].fail(new Error('late'));
    expect([(await plain).status, (await early).status]).toEqual([200, 502]);
    expect(await usage(app)).toHaveLength(4);
  });

  describe('credits', () => {
    const balance = async (user: string, app: string) => (await rows('select balance from platform.credits where user_id = $1 and app = $2', [user, app]))[0].balance;
    const ledger = async (user: string) => (await rows('select kind, credits, note from platform.credit_ledger where user_id = $1 order by id', [user])).map((r) => `${r.kind} ${r.credits} ${r.note}`);
    async function withCredits(credits: number, caps: Record<string, number>) {
      const app = await db.app(caps);
      const user = await db.user();
      await db.root.query('insert into platform.credits (user_id, app, balance) values ($1, $2, $3)', [user, app, credits]);
      return { app, user };
    }

    it('spends one per call past the person\'s cap, gives it back on failure, and never two calls the same one', async () => {
      const { app, user } = await withCredits(2, { cap_app_user_day_calls: 1 });
      const { through, answers } = await burst(times(N, () => post(user, { app })));
      expect(through).toBe(3); // one free, two paid
      expect(answers.filter((a) => a.status === 429)).toHaveLength(N - 3);
      expect(await balance(user, app)).toBe(0);
      expect(await ledger(user)).toEqual(['spend -1 gateway call', 'spend -1 gateway call']);
      expect((await usage(app)).map((r) => r.paid).sort()).toEqual([false, true, true]);
      expect(await held(app)).toEqual([]);

      await db.root.query('update platform.credits set balance = 1 where user_id = $1', [user]);
      calls.length = 0;
      const fails = post(user, { app });
      await reached(1);
      expect(await held(app)).toMatchObject([{ paid: true }]);
      calls[0].fail(new Error('no'));
      expect((await fails).status).toBe(502);
      expect(await balance(user, app)).toBe(1);
      expect((await ledger(user)).slice(2)).toEqual(['spend -1 gateway call', 'refund 1 Error']);
      expect((await usage(app)).at(-1)).toMatchObject({ ok: false, paid: false });
    });

    it('gives it back when a stream fails or the worker stops, not when the stream completes', async () => {
      const { app, user } = await withCredits(3, { cap_app_user_day_calls: 0 });
      const ups = [upstream(), upstream()];
      const texts: Promise<string>[] = [];
      for (const [i, up] of ups.entries()) {
        const sent = post(user, { app, stream: true });
        await reached(i + 1);
        calls[i].answer(up.res);
        up.send(START);
        texts.push((await sent).text());
      }
      const plain = post(user, { app });
      await reached(3);
      expect(await balance(user, app)).toBe(0);
      ups[0].send(event({ type: 'message_stop' }));
      ups[0].close();
      await texts[0];
      expect(await balance(user, app)).toBe(0);
      ups[1].close(); // before message_stop
      await texts[1];
      expect(await balance(user, app)).toBe(1);
      unload({});
      await vi.waitFor(async () => expect(await balance(user, app)).toBe(2), { timeout: 10_000, interval: 5 });
      calls[2].answer(reply);
      await plain;
      expect((await ledger(user)).slice(3)).toEqual(['refund 1 StreamError', 'refund 1 Shutdown']);
      expect((await usage(app)).map((r) => r.paid)).toEqual([true, false, false]);
      expect(await held(app)).toEqual([]);
    });

    it('never passes the app\'s own caps, and then leaves the balance alone', async () => {
      const { app, user } = await withCredits(N, { cap_app_user_day_calls: 0, cap_day_usd: 0.000001 });
      const { through, answers } = await burst(times(N, () => post(user, { app })));
      expect(through).toBe(1);
      for (const a of answers.filter((x) => x.status !== 200)) expect(a).toMatchObject({ status: 429, body: { scope: 'app-day' } });
      expect(await balance(user, app)).toBe(N - 1);
      expect(await ledger(user)).toHaveLength(1);
    });
  });
});
