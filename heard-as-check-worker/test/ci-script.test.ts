/**
 * AC-68: the sample script heard-as-check-ci.mjs (heard-as-check/public/ci/,
 * no dependencies) run as the CI step runs it, against a test service built
 * from the mount (test/harness.ts: the real routes, jobs and quota; the real
 * engine on the committed captures), and against stand-in services for each
 * way a check can fail. The script's waits are set to 0 by its test setting.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CORE_DIR, ENGINE } from '../src/mount.ts';
import { engineArgv, runEngine, type RunOutcome, type RunRequest } from '../src/runner.ts';
import { MESSAGES } from '../src/messages.ts';
import { closeAll, KEY_A, REVOKED, StandInRunner, summary, testMount } from './harness.ts';
import { generateAll } from '../../heard-as-check/test/fixtures/generate.ts';

/**
 * backend-hub's own stand-in (R6.1-3), loaded at run time: its file imports the hub's types, whose packages
 * (express, mult-streak) this package's typecheck does not have. Its code needs only node:http.
 */
const HUB_CAPTURE = path.resolve(import.meta.dirname, '../../backend-hub/src/capture.ts');
const { CAPTURE_UNAVAILABLE, captureStandIn } = (await import(HUB_CAPTURE)) as {
  CAPTURE_UNAVAILABLE: string;
  captureStandIn: (req: IncomingMessage, res: ServerResponse) => void;
};

afterEach(closeAll);

const SCRIPT = path.resolve(import.meta.dirname, '../../heard-as-check/public/ci/heard-as-check-ci.mjs');
const CAPTURES = path.resolve(import.meta.dirname, '../../heard-as-check/test/captures');
const bySha = new Map<string, string>();
for (const n of readdirSync(CAPTURES)) {
  const text = readFileSync(path.join(CAPTURES, n), 'utf8');
  bySha.set((JSON.parse(text) as { file: { sha256: string } }).file.sha256, text);
}
const dir = mkdtempSync(path.join(tmpdir(), 'hac-script-'));
const files = new Map(generateAll(dir, ['good-table', 'no-alt']).map((m) => [m.name, m.file]));

async function engineRun(req: RunRequest): Promise<RunOutcome> {
  const capture = bySha.get(createHash('sha256').update(readFileSync(req.file)).digest('hex'));
  if (!capture || !req.ci) return { ok: false, reason: 'unreadable', message: MESSAGES.unreadable, summary: summary() };
  const e = await runEngine(engineArgv({ node: process.execPath, enginePath: ENGINE, coreDir: CORE_DIR, uid: 0, gid: 0, root: false }), req.ci.input, Buffer.from(capture), () => undefined);
  return e.ok ? { ok: true, output: e.output, summary: summary() } : { ok: false, reason: e.reason, message: MESSAGES.internal, summary: summary() };
}

/** Runs the script; resolves with its exit code and what it printed. */
function script(args: string[], env: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args], { env: { PATH: process.env.PATH ?? '', HEARD_AS_CHECK_TEST_WAIT_MS: '0', ...env }, timeout: 60_000 }, (err, stdout) => {
      resolve({ code: err ? Number((err as { code?: number }).code ?? 99) : 0, out: String(stdout) });
    });
  });
}

/** A stand-in service answering each request with `answer`; counts what it saw. */
async function standIn(answer: (req: IncomingMessage, res: ServerResponse, n: number) => void) {
  const seen: string[] = [];
  const s = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    req.resume();
    req.on('end', () => answer(req, res, seen.length));
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  return { url, seen, close: () => new Promise<void>((r) => { s.closeAllConnections(); s.close(() => r()); }) };
}
const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};

// Every test here starts the script as a Node process, from once to several times, and the first also runs the real
// engine as a child process for each check: about 1.5 s alone, but on a shared CI runner under coverage the first test
// passed vitest's default 5 s three times in a week (runs 48563598959, 49211725171, 50005251871) and its siblings reach
// 4 s under load. The limit is not what they prove, so each has 30 s (the script's own child timeout is 60 s).
describe('AC-68: the sample script against a test service built from the mount', { timeout: 30_000 }, () => {
  it('good-table as the baseline, then no-alt for the same document: exit 1 with the new fault; good-table twice: exit 0', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    const m = await testMount({ runner });
    const env = { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: `${m.base}/heard-as-check`.replace('/heard-as-check', '') };
    const summaryFile = path.join(dir, 'summary.md');
    const first = await script(['--document', 'report', '--summary', summaryFile, files.get('good-table')!], env);
    expect(first.out).toContain('Baseline created');
    expect(first.code).toBe(0);
    const second = await script(['--document', 'report', '--summary', summaryFile, files.get('no-alt')!], env);
    expect(second.code).toBe(1);
    expect(second.out).toContain('#### New faults');
    expect(second.out).toMatch(/Figure[^\n]*\(error\)/);
    expect(second.out).toContain('exit 1 (a new fault was found)');
    // The summary file holds what a pull-request comment shows.
    expect(readFileSync(summaryFile, 'utf8')).toContain('### Heard-As Check: report: fail');
    // good-table twice, for another document: exit 0.
    expect((await script(['--document', 'other', files.get('good-table')!], env)).code).toBe(0);
    expect((await script(['--document', 'other', files.get('good-table')!], env)).code).toBe(0);
    // The key never reached the output.
    for (const r of [first, second]) expect(r.out).not.toContain(KEY_A);
    // Without --document, the file's path names the document.
    expect((await script([files.get('good-table')!], env)).out).toContain('Baseline created');
  });

  it('finds the service through /ci/endpoint.json when HEARD_AS_CHECK_URL is not set', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    const m = await testMount({ runner });
    const page = await standIn((_q, res) => json(res, 200, { url: m.base }));
    const r = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_PAGE: page.url });
    await page.close();
    expect(page.seen).toEqual(['GET /ci/endpoint.json']);
    expect(r.code).toBe(0);
  });

  it('exits 2 on a 401, with the service\'s words, and on a 429 with the reset time', async () => {
    const runner = new StandInRunner();
    runner.auto = engineRun;
    const m = await testMount({ runner });
    const bad = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: REVOKED, HEARD_AS_CHECK_URL: m.base });
    expect(bad.code).toBe(2);
    expect(bad.out).toContain(MESSAGES.badKey);
    const limit = await standIn((_q, res) => json(res, 429, { error: "You have used today's 20 checks. They reset at midnight UTC." }, { 'retry-after': '3600' }));
    const r = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: limit.url });
    await limit.close();
    expect(r.code).toBe(2);
    expect(r.out).toContain("You have used today's 20 checks.");
    expect(r.out).toMatch(/Try again after \d{4}-\d\d-\d\dT/);
    // No key at all, or not one: 2 before any request.
    expect((await script([files.get('good-table')!], { HEARD_AS_CHECK_KEY: 'nope', HEARD_AS_CHECK_URL: m.base })).code).toBe(2);
  });

  it('on a busy 503 tries again for at most 5 minutes of waiting, then exits 2; "not available" exits 2 at once', async () => {
    const busy = await standIn((_q, res) => json(res, 503, { error: 'The checker is busy, try again in a minute.', reason: 'busy' }, { 'retry-after': '60' }));
    const r = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: busy.url });
    await busy.close();
    expect(r.code).toBe(2);
    // Five waits of 60 s fill the budget: six tries.
    expect(busy.seen.filter((x) => x.startsWith('POST'))).toHaveLength(6);
    expect(r.out).toContain('stayed busy for 5 minutes');
    // Busy twice, then free: it goes on and passes.
    const runner = new StandInRunner();
    runner.auto = engineRun;
    const m = await testMount({ runner });
    // The mount itself behind a front that is busy for the first two tries.
    let n = 0;
    const front = createServer((req, res) => {
      if (++n <= 2) {
        req.resume();
        return json(res, 503, { error: 'busy', reason: 'busy' }, { 'retry-after': '60' });
      }
      void m.cap.handle(req, res);
    });
    await new Promise<void>((r) => front.listen(0, '127.0.0.1', r));
    const ok = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: `http://127.0.0.1:${(front.address() as AddressInfo).port}` });
    await new Promise<void>((r) => { front.closeAllConnections(); front.close(() => r()); });
    expect(ok.code).toBe(0);
    // The hub's own stand-in, as it answers when the mount did not start (R6.1-3): exit 2 at the first answer.
    const down = await standIn((q, res) => captureStandIn(q, res));
    const d = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: down.url });
    await down.close();
    expect(d.code).toBe(2);
    expect(d.out).toContain(CAPTURE_UNAVAILABLE);
    expect(down.seen).toHaveLength(1);
    // A stand-in of an older hub, with the words and no reason: the words alone stop it too.
    const old = await standIn((_q, res) => json(res, 503, { error: CAPTURE_UNAVAILABLE }));
    const o = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: old.url });
    await old.close();
    expect(o.code).toBe(2);
    expect(old.seen).toHaveLength(1);
  });

  it('a job lost to a restart is tried once more, then exit 2', async () => {
    const lost = await standIn((req, res) => (req.method === 'POST' ? json(res, 202, { id: 'a'.repeat(32), status: 'running' }) : json(res, 404, { error: 'The check was interrupted. Try again.' })));
    const r = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: lost.url });
    await lost.close();
    expect(r.code).toBe(2);
    expect(r.out).toContain('The check was interrupted. Try again.');
    expect(lost.seen.filter((x) => x.startsWith('POST'))).toHaveLength(2);
  });

  it('exits 2 on a refused connection, a timeout, an unreadable answer and a failed check', async () => {
    // An address that refuses connections: a port that was just closed.
    const gone = await standIn(() => undefined);
    await gone.close();
    const refused = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: gone.url });
    expect(refused.code).toBe(2);
    expect(refused.out).toContain('the connection failed');
    const silent = await standIn(() => undefined);
    const t = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: silent.url, HEARD_AS_CHECK_TIMEOUT_MS: '200' });
    await silent.close();
    expect(t.code).toBe(2);
    expect(t.out).toContain('it did not answer in time');
    const garbled = await standIn((req, res) => {
      if (req.method === 'POST') return json(res, 202, { id: 'a'.repeat(32) });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{not json');
    });
    const g = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: garbled.url });
    await garbled.close();
    expect(g.code).toBe(2);
    expect(g.out).toContain('The answer could not be read');
    const failed = await standIn((req, res) => (req.method === 'POST' ? json(res, 202, { id: 'a'.repeat(32) }) : json(res, 422, { status: 'error', error: 'This PDF is password protected. Remove the password and try again.' })));
    const f = await script(['--document', 'r', files.get('good-table')!], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: failed.url });
    await failed.close();
    expect(f.code).toBe(2);
    expect(f.out).toContain('password protected');
    // A missing file, and a usage error.
    expect((await script(['--document', 'r', path.join(dir, 'none.pdf')], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: failed.url })).code).toBe(2);
    expect((await script([], { HEARD_AS_CHECK_KEY: KEY_A })).code).toBe(2);
    expect((await script(['--document', 'r', 'a.pdf', 'b.pdf'], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: failed.url })).code).toBe(2);
    writeFileSync(path.join(dir, 'x.pdf'), 'x');
    expect((await script(['--fail-on', 'info', path.join(dir, 'x.pdf')], { HEARD_AS_CHECK_KEY: KEY_A, HEARD_AS_CHECK_URL: failed.url })).code).toBe(2);
  });
});
