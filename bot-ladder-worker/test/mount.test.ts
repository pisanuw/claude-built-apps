/**
 * The mount's routes, health and runner (AC-43, AC-44, AC-45, AC-47), with stub plays and a clock of its own; the
 * real thread's self-test is in runner.test.ts.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { AFTER_START_MS, type HeavyLockLike } from '../src/lock.ts';
import { APP_ORIGIN, corsFor, DEV_ORIGIN, startBotLadder, type BotLadder } from '../src/mount.ts';
import { MAX_QUEUED, RoundQueue } from '../src/queue.ts';
import type { RoundMatch, RoundOutcome } from '../src/round.ts';
import { scripted, ticks } from './stub.ts';

function lockFree(startedAt = 0): HeavyLockLike & { owners: string[] } {
  let owner: string | null = null;
  const owners: string[] = [];
  return {
    owners,
    startedAt,
    holder: () => owner,
    checkerBusyAt: () => null,
    acquire: async (o) => {
      if (owner) return { ok: false, reason: 'capture' };
      owner = o;
      owners.push(o);
      return { ok: true, release: () => (owner = null) };
    },
  };
}

function clock(start = AFTER_START_MS) {
  let t = start;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
}

const MATCH = (id: string, a = 'A', b = 'B'): RoundMatch => ({ id, entries: [a, b], match: { mapId: 'open-field', seed: 1, keepLogs: false, a: { name: a, source: '', house: null }, b: { name: b, source: '', house: null } } });

const mounts: BotLadder[] = [];
const servers: Server[] = [];
afterEach(() => {
  for (const m of mounts.splice(0)) m.stop();
  for (const s of servers.splice(0)) s.close();
});

async function serve(m: BotLadder): Promise<string> {
  const server = createServer((req, res) => void m.handle(req, res));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function start(env: Record<string, string> = {}, ok = true, extra: Partial<Parameters<typeof startBotLadder>[1]> = {}) {
  let runs = 0;
  const lines: string[] = [];
  const m = await startBotLadder(env, {
    heavy: lockFree(),
    clock: clock(),
    selfTest: async () => {
      runs++;
      return ok ? { ok: true, detail: 'one tick played' } : { ok: false, detail: 'tick memory' };
    },
    play: scripted([ticks(3, 1, 1)]),
    log: (l) => lines.push(l),
    ...extra,
  });
  mounts.push(m);
  await m.ready;
  return { m, runs: () => runs, lines };
}

describe('the mount', () => {
  it('AC-43: health is the stored self-test, { ok: true, sandbox: true }; the route never runs one', async () => {
    const { m, runs } = await start();
    const base = await serve(m);
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${base}/api/health`);
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ ok: true, sandbox: true });
    }
    expect(runs()).toBe(1);
  });

  it('AC-43: a failed self-test says sandbox: false, and the runner takes no round', async () => {
    const { m, lines } = await start({}, false);
    const base = await serve(m);
    expect(await (await fetch(`${base}/api/health`)).json()).toMatchObject({ ok: true, sandbox: false });
    expect(m.askRound('ladder-1', [MATCH('m1')])).toBe('unavailable');
    expect(lines.join('\n')).toMatch(/self-test failed \(tick memory\)/);
  });

  it('AC-43: the self-test runs again at most every 10 minutes, and not while a round runs', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { m, runs } = await start({}, true, {
      selfTestEveryMs: 20,
      play: async (match) => {
        await gate;
        return scripted([ticks(1, 1, 1)])(match);
      },
    });
    expect(m.askRound('ladder-1', [MATCH('m1')])).toBe('started');
    const before = runs();
    await new Promise((r) => setTimeout(r, 120));
    expect(runs()).toBe(before);
    release();
    await m.queue.drained();
    await new Promise((r) => setTimeout(r, 120));
    expect(runs()).toBeGreaterThan(before);
  });

  it('AC-44: the only route is GET /api/health (and its preflight); every other path or method is 404', async () => {
    const { m } = await start();
    const base = await serve(m);
    for (const [method, p] of [['POST', '/api/health'], ['POST', '/api/run'], ['POST', '/api/round'], ['GET', '/api/round/1'], ['GET', '/'], ['PUT', '/api/match']]) {
      expect((await fetch(`${base}${p}`, { method })).status, `${method} ${p}`).toBe(404);
    }
    expect((await fetch(`${base}/api/health`, { method: 'OPTIONS', headers: { origin: APP_ORIGIN } })).status).toBe(204);
    expect((await fetch(`${base}/api/health`, { method: 'HEAD' })).status).toBe(200);
  });

  it('AC-47: CORS for the app\'s origin only; the dev origin only when BOT_LADDER_DEV_ORIGIN is set', async () => {
    const plain = await serve((await start()).m);
    const dev = await serve((await start({ DEV_ORIGIN: '1' })).m);
    const allow = async (base: string, origin: string) => (await fetch(`${base}/api/health`, { headers: { origin } })).headers.get('access-control-allow-origin');
    expect(await allow(plain, APP_ORIGIN)).toBe(APP_ORIGIN);
    expect(await allow(plain, DEV_ORIGIN)).toBeNull();
    expect(await allow(plain, 'https://evil.example')).toBeNull();
    expect(await allow(dev, DEV_ORIGIN)).toBe(DEV_ORIGIN);
    expect(await allow(dev, 'http://localhost:5173')).toBeNull();
    expect(corsFor(undefined, true)).toEqual({ vary: 'Origin' });
  });

  it('AC-45 and AC-87: a round runs its matches one at a time under the hub\'s lock, and reports them', async () => {
    const heavy = lockFree();
    const { m } = await start({}, true, { heavy, play: scripted([ticks(3, 1, 1)]) });
    let out: RoundOutcome | null = null;
    expect(m.askRound('ladder-1', [MATCH('m1'), MATCH('m2')], (o) => (out = o))).toBe('started');
    await m.queue.drained();
    expect(out!.ends.map((e) => e.kind)).toEqual(['result', 'result']);
    expect(heavy.owners).toEqual(['bot-ladder', 'bot-ladder']);
    expect(heavy.holder()).toBeNull();
  });

  it('AC-87: a round whose lock is never free for 8 minutes stops, and says so', async () => {
    const heavy = lockFree();
    await heavy.acquire('capture');
    const { m, lines } = await start({}, true, { heavy });
    let out: RoundOutcome | null = null;
    m.askRound('ladder-1', [MATCH('m1')], (o) => (out = o));
    await m.queue.drained();
    expect(out!.stopped).toBe(true);
    expect(out!.ends).toEqual([]);
    expect(lines.join('\n')).toMatch(/round of ladder-1 stopped/);
  });
});

describe('AC-45: the round queue', () => {
  it('a round asked for while another runs waits; at most 5 ladders, each once; a sixth is refused', async () => {
    const q = new RoundQueue();
    const order: string[] = [];
    let open!: () => void;
    const first = new Promise<void>((r) => (open = r));
    expect(q.ask('L0', async () => { order.push('L0 start'); await first; order.push('L0 end'); })).toBe('started');
    for (let i = 1; i <= MAX_QUEUED; i++) expect(q.ask(`L${i}`, async () => void order.push(`L${i}`))).toBe('queued');
    expect(q.ask('L3', async () => {})).toBe('already');
    expect(q.ask('L0', async () => {})).toBe('already');
    expect(q.ask('L6', async () => {})).toBe('full');
    expect(q.state()).toEqual({ running: 'L0', waiting: ['L1', 'L2', 'L3', 'L4', 'L5'] });
    open();
    await q.drained();
    expect(order).toEqual(['L0 start', 'L0 end', 'L1', 'L2', 'L3', 'L4', 'L5']);
    expect(q.state()).toEqual({ running: null, waiting: [] });
  });

  it('a round that throws is logged and the next one starts', async () => {
    const errors: unknown[] = [];
    const q = new RoundQueue((e) => errors.push(e));
    let ran = false;
    q.ask('L0', async () => {
      throw new Error('boom');
    });
    q.ask('L1', async () => void (ran = true));
    await q.drained();
    expect(ran).toBe(true);
    expect(String(errors[0])).toMatch(/boom/);
  });

  it('a rejected entry plays no more of its voided matches in the round', async () => {
    const { runRound } = await import('../src/round.ts');
    // m1 is void twice with A over (i); m2 (A against C) is void once and A is rejected before its replay.
    const noBound = { ...(await import('../src/limits.ts')).TIME_RULES, tickBoundMs: Infinity, loadBoundMs: Infinity };
    const hang = [[0, 'load', 5], [1, 'load', 5], [0, 'tick', 60_000]] as const;
    const play = scripted([hang as never, hang as never, hang as never], noBound);
    const out = await runRound([MATCH('m1'), MATCH('m2', 'A', 'C')], { play });
    expect(play.count()).toBe(3);
    expect([...out.rejected.keys()]).toEqual(['A']);
    expect(out.ends.map((e) => [e.id, e.kind])).toEqual([['m1', 'void'], ['m2', 'void']]);
  });
});
