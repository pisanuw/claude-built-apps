/**
 * Fakes for milestone 5's page tests: a canvas context, a Storage over a Map, a worker that runs the real runner,
 * and an account whose person the test reports, over the in-memory repository with calls that can fail or wait.
 */
import { MemoryModels, RepoError, type AdminRepository, type ModelRepository, type SharedReader } from '../src/lib/models';
import type { AccountDeps, Person, WorkerLike } from '../src/ui/app';
import type { FromWorker, ToWorker } from '../src/worker/protocol';
import { createRunner } from '../src/worker/runner';

export function fakeCtx(canvas: HTMLCanvasElement) {
  const noop = () => undefined;
  return { canvas, fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', font: '', textAlign: '', textBaseline: '', setTransform: noop, transform: noop, fillRect: noop, strokeRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop, stroke: noop, ellipse: noop, arc: noop, save: noop, restore: noop, rect: noop, clip: noop, setLineDash: noop, fillText: noop };
}

export function memoryStorage(): Storage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

/** A worker that runs the real runner; held, it waits after each run of moves until `next()`. */
export class FakeWorker implements WorkerLike {
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  terminated = false;
  private waiting: (() => void) | null = null;
  done: Promise<void> = Promise.resolve();
  constructor(private readonly hold: boolean) {}
  private readonly runner = createRunner(
    (m) => {
      if (!this.terminated) this.onmessage?.({ data: m } as MessageEvent<FromWorker>);
    },
    () =>
      new Promise<void>((r) => {
        if (this.hold) this.waiting = r;
        else r();
      }),
    50,
  );
  postMessage(m: ToWorker): void {
    const p = this.runner.onMessage(m);
    if (m.type === 'start') this.done = p;
  }
  terminate(): void {
    this.terminated = true;
  }
  async next(): Promise<void> {
    const w = this.waiting;
    this.waiting = null;
    w?.();
    for (let i = 0; i < 3; i += 1) await Promise.resolve();
  }
  async finish(): Promise<void> {
    while (this.waiting) await this.next();
    await this.done;
  }
}

export type Call = keyof ModelRepository | keyof AdminRepository | keyof SharedReader;

/** An account the test drives: `set` reports a person; repository calls can be made to fail or to wait. */
export function fakeAccount(mem: MemoryModels = new MemoryModels()) {
  let report: ((p: Person | null) => void) | null = null;
  const fail = new Set<Call>();
  const held = new Map<Call, Promise<void>>();
  /** Calls held one by one: each call of a kind in `each` is answered when made and delivered at its own release, in `queued` in the order made. */
  const each = new Set<Call>();
  const queued: { call: Call; release: () => void }[] = [];
  const calls: { person: string; call: Call }[] = [];
  const signIns = { google: 0, email: 0 };
  const wrap = (person: string, repo: ModelRepository): ModelRepository =>
    new Proxy(repo, {
      get(target, k: string) {
        const f = (target as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[k];
        return async (...a: unknown[]) => {
          calls.push({ person, call: k as Call });
          const wait = held.get(k as Call);
          if (wait) await wait;
          if (fail.has(k as Call)) throw new RepoError('The database is resting.', 'failed');
          if (each.has(k as Call)) {
            // Answered when asked, delivered when released, as over a network.
            const answer = f.apply(target, a);
            // Held, a refused answer must not be an unhandled rejection before its release (review m5a r2's note).
            answer.catch(() => undefined);
            await new Promise<void>((r) => queued.push({ call: k as Call, release: r }));
            return answer;
          }
          return f.apply(target, a);
        };
      },
    });
  const wrapAny = <T extends object>(person: string, r: T): T => wrap(person, r as unknown as ModelRepository) as unknown as T;
  const deps: AccountDeps = {
    onPerson: (cb) => {
      report = cb;
    },
    repoFor: (id) => wrap(id, mem.forPerson(id)),
    signInWithGoogle: () => void (signIns.google += 1),
    openEmailCode: () => void (signIns.email += 1),
    shared: () => wrapAny('anyone', mem.sharedReader()),
    adminFor: (id) => wrapAny(id, mem.adminFor(id)),
  };
  /** Holds a call until the returned function is called. */
  const hold = (call: Call): (() => void) => {
    let release: () => void = () => undefined;
    held.set(
      call,
      new Promise<void>((r) => {
        release = () => {
          held.delete(call);
          r();
        };
      }),
    );
    return release;
  };
  return {
    mem,
    deps,
    calls,
    fail,
    hold,
    /** From now on, every call of this kind waits for its own release in `queued`. */
    holdEach: (call: Call) => void each.add(call),
    queued,
    signIns,
    set: (p: Person | null) => report?.(p),
    rowsOf: (id: string) => [...mem.rows.values()].filter((r) => r.user === id),
  };
}

export const ANN: Person = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com' };
export const BOB: Person = { id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com' };

/** Lets promise chains and queued tasks (a hash change) run. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    await new Promise((r) => setTimeout(r, 0));
    for (let j = 0; j < 10; j += 1) await Promise.resolve();
  }
}
