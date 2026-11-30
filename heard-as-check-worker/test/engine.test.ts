/**
 * The CI engine (AC-66, D-132): engine.ts loads heard-as-check/src/core as
 * it is, in a process of its own, and the runner starts it after the driver
 * (and veraPDF) has ended, within the job's limits; and ci.ts's parts (the
 * key, the name, the Data API calls).
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { coreHooks, ENGINE_INPUT_BYTES, splitInput } from '../src/engine.ts';
import { CORE_DIR, ENGINE } from '../src/mount.ts';
import { createLogger } from '../src/log.ts';
import { DriverRunner, ENGINE_HEAP_MB, engineArgv, runEngine } from '../src/runner.ts';
import { apiKey, ciOwner, DbRefused, engineAnswer, failOnOf, KeyRefused, supabaseCi, validDocument } from '../src/ci.ts';
import { AuthUnavailable } from '../src/auth.ts';
import { KEY_A } from './harness.ts';

const CAPTURE = readFileSync(path.resolve(import.meta.dirname, '../../heard-as-check/test/captures/no-alt.json'));
const INPUT = JSON.stringify({ document: 'report', failOn: 'error', baseline: null });
const argv = engineArgv({ node: process.execPath, enginePath: ENGINE, coreDir: CORE_DIR, uid: 10002, gid: 10002, root: false });

describe('the engine process', () => {
  it('reads the capture with core/ as the page does and answers one line with the result and the run', async () => {
    const e = await runEngine(argv, INPUT, CAPTURE, () => undefined);
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    const a = engineAnswer(e.output)!;
    expect(a.result).toMatchObject({ status: 'pass', baselineCreated: true, document: 'report', verdict: 'Fails the validator and the reading' });
    expect(a.run).toMatchObject({ pdfjs_version: '6.5.438', verdict: 'Fails the validator and the reading' });
    expect(Object.keys(a.run as object)).not.toContain('transcript');
  });

  it('says it could not read a payload that is not one (exit 3), and refuses input past its cap', async () => {
    const bad = await runEngine(argv, INPUT, Buffer.from('{"nope":1}'), () => undefined);
    expect(bad).toEqual({ ok: false, reason: 'unreadable' });
    const noLine = await runEngine(argv, '{"document"', Buffer.from(''), () => undefined);
    expect(noLine).toEqual({ ok: false, reason: 'unreadable' });
    const big = await runEngine(argv, INPUT, Buffer.alloc(ENGINE_INPUT_BYTES + 1, 0x20), () => undefined);
    expect(big).toEqual({ ok: false, reason: 'unreadable' });
  });

  it('as root runs as the job user with no new privileges, a bounded heap and no code from strings', () => {
    const root = engineArgv({ node: '/usr/local/bin/node', enginePath: '/e.ts', coreDir: '/c', uid: 10002, gid: 10002, root: true });
    expect(root.slice(0, 7)).toEqual(['setpriv', '--reuid=10002', '--regid=10002', '--clear-groups', '--no-new-privs', '--inh-caps=-all', '--']);
    expect(root).toContain(`--max-old-space-size=${ENGINE_HEAP_MB}`);
    expect(root).toContain('--disallow-code-generation-from-strings');
    expect(root.slice(-2)).toEqual(['/e.ts', '/c']);
    expect(argv[0]).toBe(process.execPath);
  });

  it('maps the way the process ended: an answer over 4 MB, V8 out of memory, another exit, a command that does not start', async () => {
    const node = (code: string) => [process.execPath, '-e', code];
    expect(await runEngine(node(`process.stdout.write('x'.repeat(5*1024*1024))`), '', Buffer.from(''), () => undefined)).toEqual({ ok: false, reason: 'output-cap' });
    expect(await runEngine(node('process.abort()'), '', Buffer.from(''), () => undefined)).toEqual({ ok: false, reason: 'memory' });
    expect(await runEngine(node('process.exit(134)'), '', Buffer.from(''), () => undefined)).toEqual({ ok: false, reason: 'memory' });
    expect(await runEngine(node('process.exit(5)'), '', Buffer.from(''), () => undefined)).toEqual({ ok: false, reason: 'engine-failed' });
    expect(await runEngine(['/nonexistent/node'], '', Buffer.from(''), () => undefined)).toEqual({ ok: false, reason: 'engine-failed' });
    // Its environment is a PATH and a locale only, never the hub's.
    process.env.HAC_TEST_SECRET = 'do-not-pass';
    const env = await runEngine(node(`process.stdout.write(JSON.stringify(process.env))`), '', Buffer.from(''), () => undefined);
    delete process.env.HAC_TEST_SECRET;
    expect(env.ok && JSON.parse(env.output.toString())).toEqual({ PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8' });
  });

  it('the hooks touch only files inside the core folder', () => {
    const h = coreHooks('file:///app/core');
    const next = vi.fn((s: string) => s);
    expect(h.resolve('./faults', { parentURL: 'file:///app/core/report.ts' }, next)).toBe('./faults.ts');
    expect(h.resolve('./data/quirks.json', { parentURL: 'file:///app/core/quirks.ts' }, next)).toBe('./data/quirks.json');
    expect(h.resolve('./x', { parentURL: 'file:///elsewhere/a.ts' }, next)).toBe('./x');
    expect(h.resolve('node:fs', { parentURL: 'file:///app/core/a.ts' }, next)).toBe('node:fs');
    const load = vi.fn(() => 'next');
    expect(h.load('file:///elsewhere/a.json', {}, load)).toBe('next');
    expect(splitInput(Buffer.from('{"a":1}\nrest'))).toEqual({ input: { a: 1 }, payload: 'rest' });
    expect(() => splitInput(Buffer.from('no line'))).toThrow();
  });
});

describe('the runner with a CI job (D-132)', () => {
  const cfg = { jobUid: 10002, jobGid: 10002, chrome: '/c', verapdfHome: '/v', pdfjsDir: '/p', sweepDirs: [], cgroupDir: '/nonexistent', jobMs: 90_000 };
  const driver = (body: string) => () =>
    spawn(process.execPath, ['-e', `const send=(m)=>new Promise(r=>process.send(m,r)); const out=(s)=>new Promise(r=>process.stdout.write(s,r)); (async()=>{${body}})().then(()=>process.exit(0));`], { stdio: ['ignore', 'pipe', 'ignore', 'ipc'], detached: true });
  const make = (body: string, spawnEngine?: typeof spawn) => {
    const order: string[] = [];
    const r = new DriverRunner({
      cfg,
      staticDir: '/s',
      driverPath: '/d',
      log: createLogger(() => undefined),
      spawnDriver: driver(body),
      read: { job: () => 0, container: () => null },
      cleanup: () => (order.push('cleanup'), { killed: 0, removed: 0 }),
      engine: { enginePath: ENGINE, coreDir: CORE_DIR },
      spawnEngine: spawnEngine ? (((...a: Parameters<typeof spawn>) => (order.push('engine'), spawnEngine(...a))) as typeof spawn) : undefined,
      limits: { windDownMs: 0 },
    });
    return { r, order };
  };
  const text = CAPTURE.toString('utf8');
  const done = `await send({type:'stage',stage:'reading'}); await send({type:'done',bytes:${CAPTURE.length},summary:{}}); await out(${JSON.stringify(text)});`;

  it('runs the engine after the driver has ended, then the clean-up; the job\'s output is the engine\'s answer', async () => {
    const { r, order } = make(done, spawn);
    const stages: string[] = [];
    const out = await r.run({ id: 'a'.repeat(32), file: '/f', jobDir: '/j', verapdf: true, ci: { input: INPUT }, onStage: (s) => stages.push(s) });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(engineAnswer(out.output)?.result).toMatchObject({ status: 'pass', document: 'report' });
    // The check before the job, then the engine after the driver's end, and the deciding clean-up after the engine.
    expect(order).toEqual(['cleanup', 'engine', 'cleanup']);
    expect(stages).toEqual(['reading', 'validating']);
    // A web job never starts the engine, and its output is the capture.
    const web = make(done, spawn);
    const w = await web.r.run({ id: 'b'.repeat(32), file: '/f', jobDir: '/j', verapdf: true });
    expect(w.ok && w.output.equals(CAPTURE)).toBe(true);
    expect(web.order).toEqual(['cleanup', 'cleanup']);
  });

  it('a driver that failed starts no engine; an engine that fails fails the job with its reason', async () => {
    const failed = make(`await send({type:'fail',reason:'password'});`, spawn);
    expect(await failed.r.run({ id: 'c'.repeat(32), file: '/f', jobDir: '/j', verapdf: true, ci: { input: INPUT } })).toMatchObject({ ok: false, reason: 'password' });
    expect(failed.order).toEqual(['cleanup', 'cleanup']);
    const unreadable = make(`await send({type:'done',bytes:2,summary:{}}); await out('{}');`, spawn);
    expect(await unreadable.r.run({ id: 'd'.repeat(32), file: '/f', jobDir: '/j', verapdf: true, ci: { input: INPUT } })).toMatchObject({ ok: false, reason: 'unreadable', message: 'This PDF could not be read.' });
  });

  it('a cancel while the engine runs kills it and the job ends cancelled', async () => {
    const ac = new AbortController();
    // An engine that never answers: the stand-in waits on its stdin forever.
    const stuck = ((cmd: string, _a: readonly string[], o: Parameters<typeof spawn>[2]) => {
      const c = spawn(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], o);
      setImmediate(() => ac.abort());
      void cmd;
      return c;
    }) as unknown as typeof spawn;
    const { r } = make(done, stuck);
    expect(await r.run({ id: 'e'.repeat(32), file: '/f', jobDir: '/j', verapdf: true, ci: { input: INPUT }, signal: ac.signal })).toMatchObject({ ok: false, reason: 'cancelled' });
  });
});

describe('ci.ts: the key, the name and the Data API', () => {
  it('reads an API key only from a Bearer header; anything starting hac_ looks like one', () => {
    expect(apiKey(`Bearer ${KEY_A}`)).toEqual({ key: KEY_A, looksLikeKey: true });
    expect(apiKey('Bearer hac_short')).toEqual({ key: null, looksLikeKey: true });
    expect(apiKey('Bearer eyJ.a.b')).toEqual({ key: null, looksLikeKey: false });
    expect(apiKey(undefined)).toEqual({ key: null, looksLikeKey: false });
    expect(apiKey([`Bearer ${KEY_A}`])).toEqual({ key: null, looksLikeKey: false });
    expect(ciOwner(KEY_A)).toMatch(/^ci:[0-9a-f]{64}$/);
    expect(ciOwner(KEY_A)).not.toContain(KEY_A.slice(4));
  });

  it('checks a name as AC-67 and failOn', () => {
    for (const ok of ['a', 'docs/x.pdf', 'Ünïcode 1_2-3', 'z'.repeat(80)]) expect(validDocument(ok), ok).toBe(true);
    for (const no of [null, '', 'z'.repeat(81), 'a;b', 'a\nb', 'a\\b', 'a:b']) expect(validDocument(no), String(no)).toBe(false);
    expect(failOnOf(null)).toBe('error');
    expect(failOnOf('error')).toBe('error');
    expect(failOnOf('warning')).toBe('warning');
    expect(failOnOf('info')).toBeNull();
  });

  it('calls ci_baseline and ci_record_run with the anon key and the app\'s schema; maps each refusal', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const answer = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
    let next: () => Response = () => answer(200, { user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', document: null, baseline: null });
    const db = supabaseCi('https://auth.example', 'anon-key', (async (url: string, init: RequestInit) => (seen.push({ url, init }), next())) as unknown as typeof fetch);
    expect(await db.baseline(KEY_A, 'report')).toEqual({ owner: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', baseline: null });
    expect(seen[0].url).toBe('https://auth.example/rest/v1/rpc/ci_baseline');
    const h = seen[0].init.headers as Record<string, string>;
    expect(h).toMatchObject({ apikey: 'anon-key', authorization: 'Bearer anon-key', 'content-profile': 'app_heard_as_check' });
    // The key goes in the body, never the URL.
    expect(seen[0].url).not.toContain('hac_');
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ p_key: KEY_A, p_document: 'report' });
    next = () => answer(200, { user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', document: { id: 'd' }, baseline: { id: 'b', faults: [] } });
    expect((await db.baseline(KEY_A, 'report')).baseline).toMatchObject({ id: 'b' });
    next = () => answer(200, { run_id: 'r', document_id: 'd', is_baseline: true });
    expect(await db.record(KEY_A, 'report', { a: 1 })).toEqual({ runId: 'r', documentId: 'd', isBaseline: true });
    const cases: [() => Response, unknown][] = [
      [() => answer(403, { code: '28000', message: 'invalid key' }), KeyRefused],
      [() => answer(400, { code: '22023', message: 'invalid document name' }), DbRefused],
      [() => answer(400, { code: 'P0001', message: 'You can keep up to 20 documents.' }), DbRefused],
      [() => answer(400, { code: 'P0001', message: 'something internal' }), DbRefused],
      [() => answer(503, ''), AuthUnavailable],
      [() => answer(200, 'not json'), AuthUnavailable],
      [() => answer(200, { user_id: 'not-a-uuid' }), AuthUnavailable],
      [() => answer(200, 'x'.repeat(600 * 1024)), AuthUnavailable],
      [() => answer(200, '{}', { 'content-length': String(600 * 1024) }), AuthUnavailable],
    ];
    for (const [res, kind] of cases) {
      next = res;
      await expect(db.baseline(KEY_A, 'r')).rejects.toBeInstanceOf(kind);
    }
    next = () => answer(400, { code: 'P0001', message: 'something internal' });
    // Only the caps' own words are passed on.
    await expect(db.baseline(KEY_A, 'r')).rejects.toMatchObject({ message: 'refused' });
    next = () => answer(400, { code: 'P0001', message: 'You can keep up to 20 documents.' });
    await expect(db.record(KEY_A, 'r', {})).rejects.toMatchObject({ message: 'You can keep up to 20 documents.', code: 'P0001' });
    next = () => answer(200, {});
    await expect(db.record(KEY_A, 'r', {})).rejects.toBeInstanceOf(AuthUnavailable);
    // R6.1-7: a chunked answer with no content-length is read with a running count and stopped past 512 kB, not held in full.
    let pulled = 0;
    let cancelled = false;
    next = () =>
      new Response(
        new ReadableStream({
          pull(c) {
            pulled++;
            c.enqueue(new Uint8Array(64 * 1024).fill(32));
            if (pulled > 100) c.close();
          },
          cancel() {
            cancelled = true;
          },
        }),
        { status: 200 },
      );
    await expect(db.baseline(KEY_A, 'r')).rejects.toMatchObject({ message: 'the database answered too much' });
    expect(pulled).toBeLessThanOrEqual(10);
    expect(cancelled).toBe(true);
    const cut = supabaseCi('https://auth.example', 'k', (async () =>
      new Response(new ReadableStream({ pull(c) { c.error(new Error('reset')); } }), { status: 200 })) as unknown as typeof fetch);
    await expect(cut.baseline(KEY_A, 'r')).rejects.toMatchObject({ message: 'the database answer was cut off' });
    const down = supabaseCi('https://auth.example', 'k', (async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch);
    await expect(down.baseline(KEY_A, 'r')).rejects.toBeInstanceOf(AuthUnavailable);
    expect(engineAnswer(Buffer.from('{"ok":false}'))).toBeNull();
    expect(engineAnswer(Buffer.from('nope'))).toBeNull();
  });
});
