/**
 * The CI routes (AC-65 to AC-70) through the real mount: the key on the two
 * CI routes only, `ci_baseline` before any capture, the quota under the key
 * owner, the engine's answer saved by `ci_record_run` and fetched by the key,
 * and no key in any log line. The runner is a stand-in whose CI jobs run the
 * real engine (engine.ts) on the committed captures.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CORE_DIR, ENGINE } from '../src/mount.ts';
import { engineArgv, runEngine, type RunOutcome, type RunRequest } from '../src/runner.ts';
import { MESSAGES } from '../src/messages.ts';
import { PERSON_LIMIT_MESSAGE } from '../src/quota.ts';
import { DbRefused, KeyRefused } from '../src/ci.ts';
import { A, closeAll, KEY_A, KEY_B, MemoryCi, PDF, REVOKED, StandInRunner, summary, testMount } from './harness.ts';
import { generateAll } from '../../heard-as-check/test/fixtures/generate.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

afterEach(closeAll);

const CAPTURES = path.resolve(import.meta.dirname, '../../heard-as-check/test/captures');
/** The committed captures by the sha256 of the file they were captured from. */
const bySha = new Map<string, string>();
for (const n of readdirSync(CAPTURES)) {
  const text = readFileSync(path.join(CAPTURES, n), 'utf8');
  bySha.set((JSON.parse(text) as { file: { sha256: string } }).file.sha256, text);
}
const fixtures = new Map(generateAll(mkdtempSync(path.join(tmpdir(), 'hac-fx-')), ['good-table', 'no-alt', 'basic']).map((m) => [m.name, readFileSync(m.file)]));

/** A CI job as the real runner ends it: the engine on the capture of the uploaded file. */
async function engineRun(req: RunRequest): Promise<RunOutcome> {
  const sha = createHash('sha256').update(readFileSync(req.file)).digest('hex');
  const capture = bySha.get(sha);
  if (!capture) return { ok: false, reason: 'unreadable', message: MESSAGES.unreadable, summary: summary() };
  if (!req.ci) return { ok: true, output: Buffer.from(capture), summary: summary() };
  const argv = engineArgv({ node: process.execPath, enginePath: ENGINE, coreDir: CORE_DIR, uid: 0, gid: 0, root: false });
  const e = await runEngine(argv, req.ci.input, Buffer.from(capture), () => undefined);
  return e.ok ? { ok: true, output: e.output, summary: summary() } : { ok: false, reason: e.reason, message: MESSAGES.internal, summary: summary() };
}

const ci = (file: Buffer, key: string | null = KEY_A, document = 'report', extra = '') => ({
  method: 'POST',
  body: file,
  headers: { 'content-type': 'application/pdf', ...(key ? { authorization: `Bearer ${key}` } : {}) },
  path: `/api/ci/runs?document=${encodeURIComponent(document)}${extra}`,
});

async function submit(m: Awaited<ReturnType<typeof testMount>>, file: Buffer, key = KEY_A, document = 'report', extra = '') {
  const c = ci(file, key, document, extra);
  return m.call(c.path, c);
}

async function follow(m: Awaited<ReturnType<typeof testMount>>, id: string, key = KEY_A): Promise<Response> {
  for (;;) {
    const r = await m.call(`/api/ci/runs/${id}`, { headers: { authorization: `Bearer ${key}` } });
    if (r.status !== 202) return r;
    await new Promise((res) => setImmediate(res));
  }
}

describe('AC-66 and AC-67: a CI check, its baseline and its answer', () => {
  it('answers 202 with a job id; the first run is the baseline (pass, "Baseline created"); no-alt after good-table fails', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    const m = await testMount({ runner });
    const first = await submit(m, fixtures.get('good-table')!);
    expect(first.status).toBe(202);
    const b = (await first.json()) as { id: string; status: string; checksLeft: number };
    expect(b.id).toMatch(/^[0-9a-f]{32}$/);
    expect(first.headers.get('location')).toBe(`/heard-as-check/api/ci/runs/${b.id}`);
    expect(b.checksLeft).toBe(19);
    const r1 = await follow(m, b.id);
    expect(r1.status).toBe(200);
    const a1 = (await r1.json()) as Record<string, any>;
    expect(a1).toMatchObject({ id: b.id, status: 'pass', baselineCreated: true, isBaseline: true, viewerChanged: false, versions: { pdfjs: '6.5.438', chromium: '158.0.8127.36' }, label: 'Simulated from pdf.js in Chromium; evaluation, not certification.' });
    expect(a1.summary).toContain('Baseline created');
    expect(Array.isArray(a1.newFaults) && Array.isArray(a1.quirks)).toBe(true);
    // ci_baseline came before the capture, ci_record_run after it, both with the key and the name.
    // The baseline is read again under the lock, after the upload (R6.1-2).
    expect(m.ci.calls.map((c) => c.fn)).toEqual(['ci_baseline', 'ci_baseline', 'ci_record_run']);
    // The CI input reached the runner, with veraPDF on.
    expect(runner.seen.at(-1)).toMatchObject({ verapdf: true, ci: { input: JSON.stringify({ document: 'report', failOn: 'error', baseline: null }) } });

    const second = await submit(m, fixtures.get('no-alt')!);
    const a2 = (await (await follow(m, ((await second.json()) as { id: string }).id)).json()) as Record<string, any>;
    expect(a2.status).toBe('fail');
    expect(a2.newFaults.map((f: { class: string }) => f.class)).toContain('missing-alt');
    const third = await submit(m, fixtures.get('good-table')!);
    expect(((await (await follow(m, ((await third.json()) as { id: string }).id)).json()) as { status: string }).status).toBe('pass');
  });

  it('a wrong, revoked or missing key, and a web token, get the same 401 body and cost no capture', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    const m = await testMount({ runner });
    const bodies: string[] = [];
    for (const key of [REVOKED, 'hac_short', null, 'token-of-person-a']) {
      const c = ci(PDF, key);
      const r = await m.call(c.path, c);
      expect(r.status, String(key)).toBe(401);
      bodies.push(await r.text());
    }
    expect(new Set(bodies).size).toBe(1);
    expect(JSON.parse(bodies[0])).toEqual({ error: MESSAGES.badKey, reason: 'bad-key' });
    // No capture ran (the self-test is the runner's only job), and the web token was never sent to Supabase.
    expect(runner.seen.filter((r) => !r.expect)).toHaveLength(0);
    expect(m.verified).toEqual([]);
    // The GET route too.
    expect((await m.call(`/api/ci/runs/${'a'.repeat(32)}`, { token: 'token-of-person-a' })).status).toBe(401);
  });

  it('AC-70: an API key on any other route is 401, and a web token on a CI route', async () => {
    const m = await testMount();
    for (const [p, method] of [['/api/jobs', 'POST'], [`/api/jobs/${'a'.repeat(32)}`, 'GET'], [`/api/jobs/${'a'.repeat(32)}/result`, 'GET'], [`/api/jobs/${'a'.repeat(32)}`, 'DELETE']] as const) {
      const r = await m.call(p, { method, token: KEY_A, ...(method === 'POST' ? { body: PDF } : {}) });
      expect(r.status, p).toBe(401);
      expect(((await r.json()) as { reason: string }).reason).toBe('key-only');
    }
    expect(m.verified).toEqual([]);
    expect(m.runner.seen.filter((r) => !r.expect)).toHaveLength(0);
  });

  it('checks the document name and failOn before the database; failOn=warning reaches the engine', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    const m = await testMount({ runner });
    for (const name of ['', 'a'.repeat(81), 'bad;name', 'x\u0000y', 'semi"quote']) {
      const r = await submit(m, PDF, KEY_A, name);
      expect(r.status, JSON.stringify(name)).toBe(400);
      expect(((await r.json()) as { error: string }).error).toBe(MESSAGES.badDocument);
    }
    expect((await submit(m, PDF, KEY_A, 'r', '&failOn=info')).status).toBe(400);
    expect(m.ci.calls).toEqual([]);
    // Every allowed character, and 80 of them.
    for (const name of ['docs/Report v2.pdf', 'ü_ß-1.2', 'a'.repeat(80)]) {
      const r = await submit(m, fixtures.get('basic')!, KEY_A, name, '&failOn=warning');
      expect(r.status, name).toBe(202);
      await follow(m, ((await r.json()) as { id: string }).id);
    }
    expect(JSON.parse(runner.seen.at(-1)!.ci!.input)).toMatchObject({ failOn: 'warning' });
  });

  it('a database that is down is 503; a name the database refuses is 400', async () => {
    const db = new MemoryCi();
    const m = await testMount({ ci: db });
    db.down = true;
    const r = await submit(m, PDF);
    expect(r.status).toBe(503);
    expect(((await r.json()) as { error: string }).error).toBe(MESSAGES.authUnavailable);
    db.down = false;
    expect((await submit(m, PDF, KEY_A, 'x\u0000y')).status).toBe(400);
  });

  it('a run the database refuses fails the check with its words (the 21st document), and other refusals plainly', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    const db = new MemoryCi();
    const m = await testMount({ runner, ci: db });
    db.failRecord = new DbRefused('You can keep up to 20 documents.', 'P0001');
    const r = await follow(m, ((await (await submit(m, fixtures.get('basic')!)).json()) as { id: string }).id);
    expect(r.status).toBe(422);
    // Each refusal says its own reason (R6.1-5), in the answer and the log.
    expect(await r.json()).toMatchObject({ status: 'error', error: 'You can keep up to 20 documents.', reason: 'db-refused' });
    db.failRecord = new Error('boom');
    const r2 = await follow(m, ((await (await submit(m, fixtures.get('basic')!)).json()) as { id: string }).id);
    expect(await r2.json()).toMatchObject({ status: 'error', error: MESSAGES.notSaved, reason: 'not-saved' });
    // A P0001 whose words the database does not say to people is "not saved", never the bare word "refused".
    db.failRecord = new DbRefused('refused', 'P0001');
    const r4 = await follow(m, ((await (await submit(m, fixtures.get('basic')!)).json()) as { id: string }).id);
    expect(await r4.json()).toMatchObject({ status: 'error', error: MESSAGES.notSaved, reason: 'not-saved' });
    db.failRecord = new KeyRefused('revoked meanwhile');
    const r5 = await follow(m, ((await (await submit(m, fixtures.get('basic')!)).json()) as { id: string }).id);
    expect(await r5.json()).toMatchObject({ status: 'error', error: MESSAGES.badKey, reason: 'bad-key' });
    const finished = m.lines.filter((l) => l.includes('job-finished')).join('\n');
    for (const w of ['db-refused', 'not-saved', 'bad-key']) expect(finished).toContain(`"reason":"${w}"`);
    // A file the engine cannot read: the job fails, nothing is saved.
    db.failRecord = null;
    const before = db.calls.length;
    const r3 = await follow(m, ((await (await submit(m, PDF)).json()) as { id: string }).id);
    expect(await r3.json()).toMatchObject({ status: 'error', error: MESSAGES.unreadable });
    expect(db.calls.slice(before).map((c) => c.fn)).toEqual(['ci_baseline', 'ci_baseline']);
  });

  it('R6.1-2: the baseline is read again under the lock: a run saved while this one uploaded is the one it is compared with', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    /** The first read of the next check sees no baseline, as when another run of the document was saved during its upload. */
    class Stale extends MemoryCi {
      stale = 0;
      downAt = 0;
      override async baseline(key: string, document: string) {
        if (this.downAt > 0 && --this.downAt === 0) throw new Error('down');
        const r = await super.baseline(key, document);
        if (this.stale > 0) {
          this.stale--;
          return { ...r, baseline: null };
        }
        return r;
      }
    }
    const db = new Stale();
    const m = await testMount({ runner, ci: db });
    await follow(m, ((await (await submit(m, fixtures.get('good-table')!)).json()) as { id: string }).id);
    db.stale = 1;
    const a = (await (await follow(m, ((await (await submit(m, fixtures.get('no-alt')!)).json()) as { id: string }).id)).json()) as Record<string, any>;
    expect(a).toMatchObject({ status: 'fail', baselineCreated: false, isBaseline: false });
    expect(a.newFaults.map((f: { class: string }) => f.class)).toContain('missing-alt');
    // A database that is down at the second read, under the lock: refused, the lock freed, the check not counted.
    const left = ((await (await submit(m, fixtures.get('basic')!)).json()) as { checksLeft: number }).checksLeft;
    await m.cap.jobs.idle();
    db.downAt = 2;
    const down = await submit(m, fixtures.get('basic')!);
    expect(down.status).toBe(503);
    expect(((await down.json()) as { reason: string }).reason).toBe('auth-unavailable');
    expect(m.heavy.holder()).toBeNull();
    expect(((await (await submit(m, fixtures.get('basic')!)).json()) as { checksLeft: number }).checksLeft).toBe(left - 1);
  });

  it('R6.1-2: a baseline changed on the page during the check is an error, not a pass that says "Baseline created"', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    /** The person picks no baseline (here: it is gone) while the engine runs. */
    class Changed extends MemoryCi {
      drop = false;
      override async record(key: string, document: string, run: unknown) {
        if (this.drop) for (const d of this.docs.values()) d.baseline = null;
        return super.record(key, document, run);
      }
    }
    const db = new Changed();
    const m = await testMount({ runner, ci: db });
    await follow(m, ((await (await submit(m, fixtures.get('good-table')!)).json()) as { id: string }).id);
    db.drop = true;
    const r = await follow(m, ((await (await submit(m, fixtures.get('good-table')!)).json()) as { id: string }).id);
    expect(r.status).toBe(422);
    expect(await r.json()).toMatchObject({ status: 'error', error: MESSAGES.baselineChanged, reason: 'baseline-changed' });
  });

  it('only the key that started a check finds it; a web token does not; DELETE drops it', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    const m = await testMount({ runner });
    const id = ((await (await submit(m, fixtures.get('basic')!)).json()) as { id: string }).id;
    expect((await follow(m, id)).status).toBe(200);
    expect((await m.call(`/api/ci/runs/${id}`, { headers: { authorization: `Bearer ${KEY_B}` } })).status).toBe(404);
    expect((await m.call(`/api/jobs/${id}`, { token: 'token-of-person-a' })).status).toBe(404);
    // Fetched again within the minute (R3.F-2), then dropped.
    expect((await m.call(`/api/ci/runs/${id}`, { headers: { authorization: `Bearer ${KEY_A}` } })).status).toBe(200);
    expect((await m.call(`/api/ci/runs/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${KEY_A}` } })).status).toBe(204);
    expect((await m.call(`/api/ci/runs/${id}`, { headers: { authorization: `Bearer ${KEY_A}` } })).status).toBe(404);
    expect((await m.call(`/api/ci/runs/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${KEY_A}` } })).status).toBe(404);
  });

  it('a running check answers 202 with its stage; a second check while one runs is 503 and asks the database nothing', async () => {
    const m = await testMount();
    const id = ((await (await submit(m, PDF)).json()) as { id: string }).id;
    const r = await m.call(`/api/ci/runs/${id}`, { headers: { authorization: `Bearer ${KEY_A}` } });
    expect(r.status).toBe(202);
    expect(await r.json()).toMatchObject({ id, status: 'running', stage: 'reading' });
    const calls = m.ci.calls.length;
    const busy = await submit(m, PDF, KEY_B);
    expect(busy.status).toBe(503);
    expect(busy.headers.get('retry-after')).toBe('60');
    expect(m.ci.calls.length).toBe(calls);
    (await m.runner.next()).end({ ok: false, reason: 'timeout', message: MESSAGES.timeout, summary: summary() });
    expect(await (await follow(m, id)).json()).toMatchObject({ status: 'error', error: MESSAGES.timeout, reason: 'timeout' });
  });
});

describe('AC-70 and AC-25: CI checks count in the person\'s 20 a day, and the CI file is gone when the job ends', () => {
  it('a CI check counts under the key owner, with web checks, and is answered 429 beyond 20', async () => {
    const runner = new StandInRunner();
    // The count needs no engine: a stand-in answer, so the test waits on no process (R6.1-6; the engine runs in the tests above).
    runner.auto = (req) =>
      req.ci ? { ok: true, output: Buffer.from(JSON.stringify({ ok: true, result: { status: 'pass' }, run: { faults: [] } })), summary: summary() } : engineRun(req);
    const m = await testMount({ runner });
    for (let i = 0; i < 10; i++) {
      const r = await m.call('/api/jobs', { method: 'POST', body: fixtures.get('basic')!, token: 'token-of-person-a', headers: { 'content-type': 'application/pdf' } });
      expect(r.status).toBe(202);
      await m.cap.jobs.idle();
    }
    for (let i = 0; i < 10; i++) {
      const r = await submit(m, fixtures.get('basic')!);
      expect(r.status).toBe(202);
      await follow(m, ((await r.json()) as { id: string }).id);
    }
    const over = await submit(m, fixtures.get('basic')!);
    expect(over.status).toBe(429);
    expect(((await over.json()) as { error: string }).error).toBe(PERSON_LIMIT_MESSAGE);
    expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
    // The web route says the same for that person; another person's key still works.
    expect((await m.call('/api/jobs', { method: 'POST', body: PDF, token: 'token-of-person-a' })).status).toBe(429);
    expect((await submit(m, fixtures.get('basic')!, KEY_B)).status).toBe(202);
    // The job folders and uploads are gone (AC-22).
    await m.cap.jobs.idle();
    expect(readdirSync(m.root)).toEqual([]);
  });
});

describe('AC-65: the key is never in a log line', () => {
  it('logs routes, codes and reasons of every CI call, and never the key, the document name or the token', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    const m = await testMount({ runner });
    const id = ((await (await submit(m, fixtures.get('no-alt')!, KEY_A, 'secret-document-name')).json()) as { id: string }).id;
    await follow(m, id);
    await submit(m, PDF, REVOKED);
    await m.call('/api/jobs', { method: 'POST', body: PDF, token: KEY_B });
    const log = m.lines.join('\n');
    expect(log).toContain('"route":"ci"');
    expect(log).toContain('"route":"ci-run"');
    expect(log).toContain('"reason":"bad-key"');
    expect(log).toContain('"reason":"key-only"');
    for (const s of [KEY_A, KEY_B, REVOKED, 'hac_', 'secret-document-name', A]) expect(log).not.toContain(s);
  });
});
