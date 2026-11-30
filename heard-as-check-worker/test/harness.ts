/**
 * A mount with stand-ins, for the CI route tests and the sample script's test
 * service (AC-66 to AC-70): the real routes, jobs, quota and log; a stand-in
 * sign-in check, `ci_*` functions in memory, and a runner that answers each
 * job from the test.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { startCapture } from '../src/mount.ts';
import type { RunOutcome, RunRequest, Runner } from '../src/runner.ts';
import type { HeavyLock } from '../src/server.ts';
import { DbRefused, KeyRefused, type Baseline, type CiDb } from '../src/ci.ts';
import { MESSAGES } from '../src/messages.ts';

export const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const TOKENS: Record<string, string> = { 'token-of-person-a': A, 'token-of-person-b': B };
export const KEY_A = `hac_${'A1'.repeat(16)}`;
export const KEY_B = `hac_${'B2'.repeat(16)}`;
export const REVOKED = `hac_${'R3'.repeat(16)}`;
export const PDF = Buffer.from('%PDF-1.7\n% a stand-in\n');
export const summary = (driver: Record<string, unknown> | null = null) => ({ ms: 1, peakJobBytes: 0, peakContainerBytes: 0, monitorMaxGapMs: 0, monitorSamples: 1, driver });
const GOOD_SELF_TEST = summary({ heading: true, verapdf: true, sandbox: { processes: 7, seccomp: 7, namespaced: 3 } });

/** A runner whose jobs end when the test says (`next`), or at once through `auto`. */
export class StandInRunner implements Runner {
  pending: { req: RunRequest; end: (o: RunOutcome) => void }[] = [];
  seen: RunRequest[] = [];
  auto: ((req: RunRequest) => Promise<RunOutcome> | RunOutcome) | null = null;
  run(req: RunRequest): Promise<RunOutcome> {
    this.seen.push(req);
    if (req.expect) return Promise.resolve({ ok: true, output: Buffer.from('{}'), summary: GOOD_SELF_TEST });
    if (this.auto) return Promise.resolve(this.auto(req));
    return new Promise((resolve) => {
      this.pending.push({ req, end: resolve });
      req.signal?.addEventListener('abort', () => resolve({ ok: false, reason: 'cancelled', message: MESSAGES.cancelled, summary: summary() }));
    });
  }
  async next(): Promise<{ req: RunRequest; end: (o: RunOutcome) => void }> {
    while (!this.pending.length) await new Promise((r) => setImmediate(r));
    return this.pending.shift() as { req: RunRequest; end: (o: RunOutcome) => void };
  }
}

export function lock(): HeavyLock & { held: string | null } {
  const l = {
    held: null as string | null,
    async acquire(owner: string) {
      if (l.held) return { ok: false as const, reason: 'capture' };
      l.held = owner;
      return { ok: true as const, release: () => (l.held = null) };
    },
    holder: () => l.held,
  };
  return l;
}

/** The two ci_* functions in memory, with migration 0001's rules the mount relies on. */
export class MemoryCi implements CiDb {
  keys = new Map<string, string>([[KEY_A, A], [KEY_B, B]]);
  docs = new Map<string, { id: string; baseline: Baseline | null; runs: unknown[] }>();
  calls: { fn: string; key: string; document: string }[] = [];
  failRecord: Error | null = null;
  down = false;
  private owner(key: string): string {
    if (this.down) throw new Error('down');
    const o = this.keys.get(key);
    if (!o) throw new KeyRefused('invalid key');
    return o;
  }
  async baseline(key: string, document: string) {
    this.calls.push({ fn: 'ci_baseline', key, document });
    const owner = this.owner(key);
    if (document.includes('\u0000')) throw new DbRefused('invalid input', '22023');
    return { owner, baseline: this.docs.get(`${owner}/${document}`)?.baseline ?? null };
  }
  async record(key: string, document: string, run: unknown) {
    this.calls.push({ fn: 'ci_record_run', key, document });
    const owner = this.owner(key);
    if (this.failRecord) throw this.failRecord;
    const k = `${owner}/${document}`;
    let d = this.docs.get(k);
    if (!d) this.docs.set(k, (d = { id: randomUUID(), baseline: null, runs: [] }));
    const r = run as Record<string, unknown>;
    const id = randomUUID();
    d.runs.push(r);
    const isBaseline = d.baseline === null;
    if (isBaseline) d.baseline = { id, created_at: new Date().toISOString(), source: 'ci', file_sha256: String(r.file_sha256), pdfjs_version: String(r.pdfjs_version), chromium_version: String(r.chromium_version), verdict: String(r.verdict), transcript_sha256: String(r.transcript_sha256), faults: (r.faults as unknown[]) ?? [] };
    return { runId: id, documentId: d.id, isBaseline };
  }
}

const roots: string[] = [];
const servers: Server[] = [];
export async function closeAll(): Promise<void> {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => { s.closeAllConnections(); s.close(r); })));
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
}

export async function testMount(o: { runner?: StandInRunner; ci?: MemoryCi; now?: () => number; verify?: (t: string) => Promise<string | null> } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'hac-ci-'));
  roots.push(root);
  const selfTestFile = path.join(root, '..', `${path.basename(root)}-selftest.pdf`);
  writeFileSync(selfTestFile, PDF);
  roots.push(selfTestFile);
  const runner = o.runner ?? new StandInRunner();
  const ci = o.ci ?? new MemoryCi();
  const heavy = lock();
  const lines: string[] = [];
  const verified: string[] = [];
  const cap = await startCapture(
    {
      SUPABASE_URL: 'https://auth.example',
      SUPABASE_ANON_KEY: 'anon',
      JOBS_ROOT: root,
      // Only root may chown a job folder to 10002; as any other user (CI) the job user is the test's own (R2.1-1).
      JOB_UID: String(process.getuid?.() === 0 ? 10002 : process.getuid?.()),
      JOB_GID: String(process.getgid?.() === 0 ? 10002 : process.getgid?.()),
    },
    {
      basePath: '/heard-as-check',
      heavy,
      write: (l) => lines.push(l),
      verify: o.verify ?? (async (t) => (verified.push(t), TOKENS[t] ?? null)),
      ci,
      runner,
      versions: { pdfjs: '6.5.438', chromium: '158.0.8127.36', verapdf: 'veraPDF 1.30.4' },
      selfTestFile,
      now: o.now,
    },
  );
  await cap.ready;
  const server = createServer((req, res) => void cap.handle(req, res));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (p: string, init: RequestInit & { token?: string } = {}) =>
    fetch(`${base}${p}`, { ...init, headers: { ...(init.token ? { authorization: `Bearer ${init.token}` } : {}), ...(init.headers as Record<string, string>) } });
  return { cap, runner, ci, heavy, lines, root, base, call, verified };
}
