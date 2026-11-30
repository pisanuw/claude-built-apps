/** The small modules: settings, log, sign-in check, daily caps, the job user's processes and files, veraPDF, messages. */
import { spawn } from 'node:child_process';
import { chownSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthUnavailable, bearer, supabaseVerifier, tokenExpiry } from '../src/auth.ts';
import { ConfigError, LIMITS, loadConfig, LOCAL_ORIGIN, PRODUCTION_ORIGIN } from '../src/config.ts';
import { clean, createLogger } from '../src/log.ts';
import { MESSAGES, pagesNote } from '../src/messages.ts';
import { ALL_LIMIT_MESSAGE, PERSON_LIMIT_MESSAGE, Quota } from '../src/quota.ts';
import { asUser, KILL_HELPER, killAsUser, PERL, runAsync, killUid, liveProcessesOf, liveTaskOf, pidsOf, stopUid, sweepOwned } from '../src/sandbox.ts';
import { flavour, JAVA_FLAGS, JAVA_NO_NETWORK, parseReport, verapdfArgs } from '../src/verapdf.ts';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'hac-unit-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('loadConfig', () => {
  const base = { SUPABASE_URL: 'https://auth.hintwise.org/', SUPABASE_ANON_KEY: 'anon' };
  it('reads the settings with the defaults of the image', () => {
    const c = loadConfig(base, { pdfjsDir: '/p' });
    expect(c).toMatchObject({
      supabaseUrl: 'https://auth.hintwise.org',
      allowedOrigins: [PRODUCTION_ORIGIN],
      jobUid: 10002,
      jobGid: 10002,
      jobsRoot: '/hac-jobs',
      chrome: '/opt/chrome/chrome-headless-shell',
      pdfjsDir: '/p',
      sweepDirs: ['/tmp', '/var/tmp', '/dev/shm'],
      jobMs: 90_000,
      fontconfigFile: '/opt/hac-fontconfig/fonts.conf',
    });
    expect(loadConfig({ ...base, FONTCONFIG_FILE: '' }, { pdfjsDir: '' }).fontconfigFile).toBe('');
  });
  it('allows localhost only with ALLOW_LOCAL=1 (AC-16)', () => {
    expect(loadConfig({ ...base, ALLOW_LOCAL: '1' }, { pdfjsDir: '' }).allowedOrigins).toEqual([PRODUCTION_ORIGIN, LOCAL_ORIGIN]);
    expect(loadConfig({ ...base, ALLOW_LOCAL: 'true' }, { pdfjsDir: '' }).allowedOrigins).toEqual([PRODUCTION_ORIGIN]);
  });
  it('refuses missing or wrong settings, root and the checker\'s uid as the job user (AC-14)', () => {
    expect(() => loadConfig({}, { pdfjsDir: '' })).toThrow(ConfigError);
    expect(() => loadConfig({ SUPABASE_URL: 'https://a' }, { pdfjsDir: '' })).toThrow(/ANON_KEY/);
    expect(() => loadConfig({ ...base, ALLOWED_ORIGIN: 'http://x' }, { pdfjsDir: '' })).toThrow(/https origin/);
    expect(() => loadConfig({ ...base, JOB_UID: '0' }, { pdfjsDir: '' })).toThrow(/neither root/);
    expect(() => loadConfig({ ...base, JOB_UID: '10001' }, { pdfjsDir: '' })).toThrow(/10001/);
    expect(() => loadConfig({ ...base, JOB_UID: 'x' }, { pdfjsDir: '' })).toThrow(/whole number/);
  });
  it('takes a shorter job limit for tests, never a longer one', () => {
    expect(loadConfig({ ...base, JOB_MS: '5000' }, { pdfjsDir: '' }).jobMs).toBe(5000);
    expect(loadConfig({ ...base, JOB_MS: '999999' }, { pdfjsDir: '' }).jobMs).toBe(90_000);
  });
  it('has SPEC section 3\'s numbers', () => {
    expect(LIMITS).toMatchObject({ uploadBytes: 10 * 2 ** 20, maxPages: 60, treeNodes: 24_700, heldBytes: 40 * 2 ** 20, keepMs: 600_000, jobMs: 90_000, perPersonPerDay: 20, allPerDay: 60, sampleMs: 100 });
    expect(LIMITS.killJobBytes).toBeGreaterThanOrEqual(292 * 2 ** 20);
    expect(LIMITS.killJobBytes).toBeLessThanOrEqual(300 * 2 ** 20);
    expect(LIMITS.killContainerBytes).toBe(470 * 2 ** 20);
  });
  it('gives up on a slow upload before the hub\'s request timeout, so the mount\'s own answer is sent (R2.1-5)', () => {
    const hub = readFileSync(new URL('../../backend-hub/src/index.ts', import.meta.url), 'utf8');
    const m = /server\.requestTimeout = ([\d_]+);/.exec(hub);
    expect(m).not.toBeNull();
    const hubMs = Number((m as RegExpExecArray)[1].replace(/_/g, ''));
    expect(LIMITS.bodyMs).toBeLessThanOrEqual(hubMs - 10_000);
  });
});

describe('the log', () => {
  it('keeps only listed fields and words; a token, a file name or a path is redacted or dropped', () => {
    expect(clean({ job: 'a'.repeat(32), route: 'jobs', reason: 'hac_secretkey', code: 202, ms: 'x', ok: 'yes', file: 'invoice.pdf', status: 'done' })).toEqual({
      job: 'a'.repeat(32),
      route: 'jobs',
      reason: '[redacted]',
      code: 202,
      ms: '[redacted]',
      ok: '[redacted]',
      status: 'done',
    });
    expect(clean({ job: '../etc', capped: true, nodes: null })).toEqual({ job: '[redacted]', capped: true });
    const lines: string[] = [];
    createLogger((l) => lines.push(l), () => 0).log('request', { method: 'GET' });
    expect(JSON.parse(lines[0])).toEqual({ t: '1970-01-01T00:00:00.000Z', app: 'heard-as-check', event: 'request', method: 'GET' });
  });
});

describe('the sign-in check (AC-16)', () => {
  const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  /** A JWT-shaped token whose payload carries `exp` (seconds); the signature is Supabase's to check. */
  const jwt = (exp: number | undefined, tag = 'x') => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: tag, ...(exp === undefined ? {} : { exp }) })).toString('base64url')}.sig-${tag}`;
  it('reads a bearer token and nothing else', () => {
    expect(bearer('Bearer abcdefghijk')).toBe('abcdefghijk');
    expect(bearer('Bearer short')).toBeNull();
    expect(bearer('Basic abcdefghijk')).toBeNull();
    expect(bearer(undefined)).toBeNull();
    expect(bearer(['Bearer abcdefghijk'])).toBeNull();
  });
  it('asks Supabase with the anon key, keeps the answer a minute, and refuses wrong and expired tokens', async () => {
    let t = 0;
    const GOOD = jwt(3_600, 'good');
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string>).authorization;
      if (auth === `Bearer ${GOOD}`) return new Response(JSON.stringify({ id: USER }), { status: 200 });
      if (auth === 'Bearer expired-tok') return new Response('{}', { status: 401 });
      if (auth === 'Bearer forbidden-t') return new Response('{}', { status: 403 });
      if (auth === 'Bearer not-a-uuid1') return new Response(JSON.stringify({ id: 'x' }), { status: 200 });
      if (auth === 'Bearer no-json-tok') return new Response('nope', { status: 200 });
      return new Response('{}', { status: 500 });
    });
    const verify = supabaseVerifier('https://auth.example', 'anon', fetchFn as unknown as typeof fetch, () => t);
    expect(await verify(GOOD)).toBe(USER);
    expect(await verify(GOOD)).toBe(USER);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect((fetchFn.mock.calls[0][1]?.headers as Record<string, string>).apikey).toBe('anon');
    t = 61_000;
    expect(await verify(GOOD)).toBe(USER);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(await verify('expired-tok')).toBeNull();
    expect(await verify('forbidden-t')).toBeNull();
    expect(await verify('not-a-uuid1')).toBeNull();
    await expect(verify('no-json-tok')).rejects.toBeInstanceOf(AuthUnavailable);
    await expect(verify('server-down')).rejects.toBeInstanceOf(AuthUnavailable);
    const unreachable = supabaseVerifier('https://a', 'k', (async () => Promise.reject(new Error('down'))) as unknown as typeof fetch);
    await expect(unreachable(GOOD)).rejects.toThrow(/unreachable/);
  });

  it('never keeps an answer past the token\'s own exp: a token checked 10 s before it expires is asked again after (Manager\'s AC-16 probe, D-49)', async () => {
    let t = 1_000_000_000_000;
    const exp = t / 1000 + 10;
    const token = jwt(exp, 'soon');
    let expired = false;
    const fetchFn = vi.fn(async () => (expired ? new Response('{}', { status: 401 }) : new Response(JSON.stringify({ id: USER }), { status: 200 })));
    const verify = supabaseVerifier('https://a', 'k', fetchFn as unknown as typeof fetch, () => t);
    expect(await verify(token)).toBe(USER);
    t += 9_000;
    expect(await verify(token)).toBe(USER);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    // 15 s after its expiry (Manager's probe): asked again, and Supabase refuses it.
    t += 16_000;
    expired = true;
    expect(await verify(token)).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    // A token with no readable exp is never kept, and one already expired is not kept either.
    expired = false;
    for (const odd of ['no-dots-at-all', jwt(undefined, 'noexp'), 'a.!!!notbase64.c', `a.${Buffer.from('[1]').toString('base64url')}.c`, jwt(t / 1000 - 1, 'past')]) {
      const before = fetchFn.mock.calls.length;
      await verify(odd);
      await verify(odd);
      expect(fetchFn.mock.calls.length, odd).toBe(before + 2);
    }
    expect(tokenExpiry(jwt(123))).toBe(123_000);
    expect(tokenExpiry(`a.${'A'.repeat(5000)}.c`)).toBeNull();
  });

  it('keeps at most 500 answers', async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ id: USER }), { status: 200 }));
    const verify = supabaseVerifier('https://a', 'k', fetchFn as unknown as typeof fetch, () => 0);
    for (let i = 0; i < 501; i++) await verify(jwt(3_600, `n${i}`));
    await verify(jwt(3_600, 'n0'));
    expect(fetchFn).toHaveBeenCalledTimes(502);
    await verify(jwt(3_600, 'n500'));
    expect(fetchFn).toHaveBeenCalledTimes(502);
  });
});

describe('the daily caps (AC-25)', () => {
  const DAY = 86_400_000;
  it('allows 20 a person and 60 in all per UTC day, with the reset time, and resets at midnight UTC', () => {
    let t = 10 * DAY + 3_600_000; // 01:00 UTC
    const q = new Quota(20, 60, () => t);
    for (let i = 0; i < 20; i++) {
      expect(q.check('a').ok).toBe(true);
      q.count('a');
    }
    const v = q.check('a');
    expect(v).toEqual({ ok: false, reason: 'daily-limit', message: PERSON_LIMIT_MESSAGE, retryAfter: 23 * 3600 });
    expect(PERSON_LIMIT_MESSAGE).toBe("You have used today's 20 checks. They reset at midnight UTC.");
    expect(q.left('a')).toBe(0);
    for (const p of ['b', 'c']) for (let i = 0; i < 20; i++) q.count(p);
    expect(q.check('d')).toMatchObject({ ok: false, reason: 'all-limit', message: ALL_LIMIT_MESSAGE });
    expect(ALL_LIMIT_MESSAGE).toBe("The checker has reached today's limit for everyone.");
    t = 11 * DAY;
    expect(q.check('a').ok).toBe(true);
    expect(q.left('a')).toBe(20);
    t = 12 * DAY - 1;
    expect(q.secondsToReset()).toBe(1);
  });
});

describe('the job user\'s processes and files (AC-14)', () => {
  function fakeProc(entries: Record<string, number | 'gone'>): string {
    const root = tmp();
    for (const [pid, uid] of Object.entries(entries)) {
      mkdirSync(path.join(root, pid));
      if (uid !== 'gone') writeFileSync(path.join(root, pid, 'status'), `Name:\tchrome\nUid:\t${uid}\t${uid}\t${uid}\t${uid}\n`);
    }
    mkdirSync(path.join(root, 'self'));
    return root;
  }
  it('kills only the job user\'s processes, never the checker\'s (10001) or root\'s', () => {
    const proc = fakeProc({ 10: 10002, 11: 10001, 12: 0, 13: 10002, 14: 'gone' });
    const killed: number[] = [];
    expect(pidsOf(10002, proc)).toEqual([10, 13]);
    expect(killUid(10002, proc, (p) => killed.push(p))).toBe(2);
    expect(killed.sort()).toEqual([10, 13]);
    expect(() => killUid(10001, proc)).toThrow(/refusing/);
    expect(() => killUid(0, proc)).toThrow(/refusing/);
    expect(killUid(10002, proc, () => { throw new Error('gone'); })).toBe(0);
    expect(pidsOf(10002, path.join(proc, 'nope'))).toEqual([]);
  });
  it('the checker\'s clean-up (uid 10001) leaves the job user\'s processes alone, and the mount\'s leaves the checker\'s', async () => {
    const proc = fakeProc({ 20: 10002, 21: 10001 });
    // The checker's own function, as its mount runs it after a TeX step.
    const checker = await import('../../tagging-doctor-worker/src/sandbox.ts');
    const killedByChecker: number[] = [];
    checker.killUserProcesses(10001, proc, (p: number) => killedByChecker.push(p));
    expect(killedByChecker).toEqual([21]);
    const killedByMount: number[] = [];
    killUid(10002, proc, (p) => killedByMount.push(p));
    expect(killedByMount).toEqual([20]);
  });
  it('reads every task\'s uids: a live task of the job user by real, effective or saved uid counts; a zombie does not (R2.1-2)', () => {
    const root = tmp();
    const task = (pid: number, tid: number, uids: string, state = 'S') => {
      mkdirSync(path.join(root, String(pid), 'task', String(tid)), { recursive: true });
      writeFileSync(path.join(root, String(pid), 'task', String(tid), 'status'), `Name:\tx\nState:\t${state} (s)\nUid:\t${uids}\n`);
    };
    task(30, 30, '10002\t10002\t10002\t10002');
    task(31, 31, '0\t0\t0\t0');
    task(31, 32, '0\t10002\t0\t0'); // a thread of root's that took the job user's effective uid
    task(33, 33, '10002\t10002\t10002\t10002', 'Z');
    task(34, 34, '10001\t10001\t10001\t10001');
    // A process whose task folder cannot be read: its status is read instead.
    mkdirSync(path.join(root, '35'));
    writeFileSync(path.join(root, '35', 'status'), 'State:\tR (running)\nUid:\t1\t1\t10002\t1\n');
    expect(liveProcessesOf(10002, root).sort()).toEqual([30, 31, 35]);
    expect(liveProcessesOf(10002, path.join(root, 'none'))).toEqual([]);
    expect(liveTaskOf('State:\tX (dead)\nUid:\t10002\t10002\t10002\t10002\n', 10002)).toBe(false);
    expect(liveTaskOf('Name:\tx\n', 10002)).toBe(false);
  });

  it('stops the job user from inside the uid and by pid, pass after pass, until no task is left; reports when one stays (R2.1-2)', async () => {
    const root = tmp();
    const add = (pid: number) => {
      mkdirSync(path.join(root, String(pid)), { recursive: true });
      writeFileSync(path.join(root, String(pid), 'status'), `State:\tS\nUid:\t10002\t10002\t10002\t10002\n`);
    };
    // A fork-hopper: each pass kills what it sees, and a child it could not see appears, twice.
    add(40);
    let births = 2;
    const calls: string[] = [];
    const s = await stopUid(10002, 10002, {
      procRoot: root,
      pause: async () => undefined,
      killAs: (u, g) => (calls.push(`as ${u}:${g}`), 0),
      kill: (pid) => {
        rmSync(path.join(root, String(pid)), { recursive: true });
        if (births-- > 0) add(100 + births);
      },
    });
    expect(s).toEqual({ clear: true, killed: 3, passes: 4, alive: false });
    expect(calls).toEqual(['as 10002:10002', 'as 10002:10002', 'as 10002:10002', 'as 10002:10002']);
    // One that cannot be killed: not clear, after every pass, even with helpers that say they killed.
    add(50);
    const stuck = await stopUid(10002, 10002, { procRoot: root, pause: async () => undefined, killAs: () => 0, kill: () => { throw new Error('EPERM'); }, passes: 4 });
    expect(stuck).toEqual({ clear: false, killed: 0, passes: 4, alive: true });
    await expect(stopUid(10001, 10001)).rejects.toThrow(/refusing/);
    await expect(stopUid(0, 0)).rejects.toThrow(/refusing/);
  });

  it('runs the in-uid kill before it scans, so a hopper no scan sees is still killed, and clears only after a helper that ran to its end (R2.3-2)', async () => {
    const empty = tmp();
    // The scans see nothing (a one-chain hopper between two forks), yet the helper must run, and its exit 0 is the proof.
    const calls: string[] = [];
    expect(await stopUid(10002, 10002, { procRoot: empty, pause: async () => undefined, killAs: (u, g) => (calls.push(`as ${u}:${g}`), 0) })).toEqual({ clear: true, killed: 0, passes: 1, alive: false });
    expect(calls).toEqual(['as 10002:10002']);
    // A helper that proves nothing: stopped or killed by the uid (null), could not become the job user (2), anything
    // but 0, or no helper at all. The empty scan then never counts, and the loop fails closed after its passes.
    for (const code of [null, 2, 1, 126, 255]) {
      let n = 0;
      const r = await stopUid(10002, 10002, { procRoot: empty, pause: async () => undefined, killAs: () => (n++, code), passes: 5 });
      // Nothing of the uid alive, only the helper's proof missing: alive false, so health names the helper (R2.F-1).
      expect(r, `helper exit ${code}`).toEqual({ clear: false, killed: 0, passes: 5, alive: false });
      expect(n).toBe(5);
    }
    const thrown = await stopUid(10002, 10002, { procRoot: empty, pause: async () => undefined, killAs: () => { throw new Error('no perl'); }, passes: 3 });
    expect(thrown).toEqual({ clear: false, killed: 0, passes: 3, alive: false });
    // A helper the uid stopped once, then one that ran: clear at the second pass.
    const codes: (number | null)[] = [null, 0];
    expect(await stopUid(10002, 10002, { procRoot: empty, pause: async () => undefined, killAs: async () => codes.shift() ?? null })).toEqual({ clear: true, killed: 0, passes: 2, alive: false });
    // The case the old code got right: a live process the helper kills is gone at the scan that follows it.
    const root = tmp();
    mkdirSync(path.join(root, '60'));
    writeFileSync(path.join(root, '60', 'status'), 'State:\tS\nUid:\t10002\t10002\t10002\t10002\n');
    const byHelper = await stopUid(10002, 10002, { procRoot: root, pause: async () => undefined, killAs: () => (rmSync(path.join(root, '60'), { recursive: true }), 0), kill: () => { throw new Error('never'); } });
    expect(byHelper).toEqual({ clear: true, killed: 0, passes: 1, alive: false });
    // A live process with a helper that proves nothing is killed by pid as root, and still not clear without proof.
    mkdirSync(path.join(root, '61'));
    writeFileSync(path.join(root, '61', 'status'), 'State:\tS\nUid:\t10002\t10002\t10002\t10002\n');
    const byRoot = await stopUid(10002, 10002, { procRoot: root, pause: async () => undefined, killAs: () => 2, kill: (pid) => rmSync(path.join(root, String(pid)), { recursive: true }), passes: 3 });
    expect(byRoot).toEqual({ clear: false, killed: 1, passes: 3, alive: false });
  });

  it('kills as the job user with a Perl helper that drops privileges itself, from an empty environment, asynchronously and limited in time; never as root or the checker\'s user (R2.2-3, R2.3-1)', async () => {
    const seen: unknown[][] = [];
    const code = await killAsUser(10002, 10003, async (cmd, args, opts) => (seen.push([cmd, args, opts]), 0));
    expect(code).toBe(0);
    expect(seen[0][0]).toBe(PERL);
    expect(PERL).toBe('/usr/bin/perl');
    expect(seen[0][1]).toEqual(['-e', KILL_HELPER, '10002', '10003']);
    // Nothing of the hub's environment: an empty one, given explicitly.
    expect(seen[0][2]).toEqual({ timeout: 2_000, killSignal: 'SIGKILL', env: {} });
    // Privileges dropped in the process itself, each checked, and no exec after it (an exec would make it dumpable again).
    expect(KILL_HELPER).toContain('POSIX::setgid($g) or exit 2; POSIX::setuid($u) or exit 2;');
    expect(KILL_HELPER).toContain('($< == $u && $> == $u && $( == $g && $) == $g) or exit 2');
    expect(KILL_HELPER).toContain('kill("KILL", -1); exit 0;');
    expect(KILL_HELPER).not.toMatch(/\bexec\b|system|`/);
    await expect(killAsUser(0, 0)).rejects.toThrow(/refusing/);
    await expect(killAsUser(10001, 10001)).rejects.toThrow(/refusing/);
  });

  it.runIf(process.platform === 'linux')('runs the helper without holding the thread, reads its exit code, and kills it at its time limit (R2.2-3)', async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 5);
    expect(await runAsync('/bin/sh', ['-c', 'exit 0'], { timeout: 2_000, killSignal: 'SIGKILL' })).toBe(0);
    expect(await runAsync('/bin/sh', ['-c', 'exit 3'], { timeout: 2_000, killSignal: 'SIGKILL' })).toBe(3);
    // A helper that hangs (stopped by the job user, say) is killed at the limit, and the thread ran meanwhile.
    const before = ticks;
    expect(await runAsync('/bin/sh', ['-c', 'sleep 5'], { timeout: 100, killSignal: 'SIGKILL' })).toBeNull();
    expect(ticks - before).toBeGreaterThan(3);
    // Killed by anyone (here by itself): no exit code of its own.
    expect(await runAsync('/bin/sh', ['-c', 'kill -9 $$'], { timeout: 2_000, killSignal: 'SIGKILL' })).toBeNull();
    expect(await runAsync('/nonexistent/helper', [], { timeout: 100, killSignal: 'SIGKILL' })).toBeNull();
    clearInterval(timer);
  });

  it.runIf(process.platform === 'linux')('gives a helper only the environment it is handed, never the hub\'s (R2.3-1)', async () => {
    process.env.HAC_TEST_SECRET = 'hub-secret-value';
    try {
      // The hub's environment holds the secret; the helper sees none of it.
      expect(await runAsync('/bin/sh', ['-c', 'test -z "$HAC_TEST_SECRET" && test -z "$HOME"'], { timeout: 2_000, killSignal: 'SIGKILL' })).toBe(0);
      expect(await runAsync('/bin/sh', ['-c', 'test -z "$HAC_TEST_SECRET"'], { timeout: 2_000, killSignal: 'SIGKILL', env: {} })).toBe(0);
      // What it is handed, it gets.
      expect(await runAsync('/bin/sh', ['-c', 'test "$X" = given'], { timeout: 2_000, killSignal: 'SIGKILL', env: { X: 'given' } })).toBe(0);
    } finally {
      delete process.env.HAC_TEST_SECRET;
    }
  });

  it.runIf(process.platform === 'linux' && existsSync(PERL))('the helper exits 2 when it cannot become the job user, and for root as the target (R2.3-1, R2.3-2)', async () => {
    const asNobody = process.getuid?.() === 0 ? ['setpriv', ['--reuid=65534', '--regid=65534', '--clear-groups', '--', PERL]] as const : [PERL, []] as const;
    const run = (u: string, g: string) => runAsync(asNobody[0], [...asNobody[1], '-e', KILL_HELPER, u, g], { timeout: 5_000, killSignal: 'SIGKILL' });
    expect(await run('999998', '999998')).toBe(2);
    expect(await run('0', '0')).toBe(2);
    expect(await run('x', '999998')).toBe(2);
  });

  it.runIf(process.platform === 'linux' && process.getuid?.() === 0 && existsSync(PERL))('the real helper kills every process of the uid, nothing of another uid, and stopUid then clears (as root)', async () => {
    const uid = 999_990 + (process.pid % 7);
    const victim = spawn('setpriv', [`--reuid=${uid}`, `--regid=${uid}`, '--clear-groups', '--', 'sleep', '30'], { stdio: 'ignore' });
    const bystander = spawn('setpriv', [`--reuid=${uid + 1}`, `--regid=${uid + 1}`, '--clear-groups', '--', 'sleep', '30'], { stdio: 'ignore' });
    const gone = (p: typeof victim) => new Promise<string | null>((r) => p.once('exit', (_c, sig) => r(sig)));
    const victimGone = gone(victim);
    try {
      await vi.waitFor(() => expect(liveProcessesOf(uid)).toHaveLength(1));
      expect(await killAsUser(uid, uid)).toBe(0);
      expect(await victimGone).toBe('SIGKILL');
      expect(bystander.exitCode).toBeNull();
      expect(liveProcessesOf(uid + 1)).toHaveLength(1);
      expect(await stopUid(uid, uid)).toEqual({ clear: true, killed: 0, passes: 1, alive: false });
    } finally {
      victim.kill('SIGKILL');
      bystander.kill('SIGKILL');
    }
  });

  it.runIf(process.getuid?.() === 0)('sweeps only the job user\'s entries from /tmp, /var/tmp and /dev/shm stand-ins, never the checker\'s or root\'s', () => {
    const a = tmp();
    const b = tmp();
    for (const [dir, name, uid] of [[a, 'job', 10002], [a, 'tex', 10001], [a, 'root', 0], [b, 'jobdir', 10002]] as const) {
      if (name === 'jobdir') mkdirSync(path.join(dir, name));
      else writeFileSync(path.join(dir, name), 'x');
      chownSync(path.join(dir, name), uid, uid);
    }
    expect(sweepOwned([a, b, path.join(a, 'missing')], 10002)).toBe(2);
    expect(readdirSync(a).sort()).toEqual(['root', 'tex']);
    expect(readdirSync(b)).toEqual([]);
    expect(() => sweepOwned([a], 0)).toThrow(/refusing/);
    expect(() => sweepOwned([a], 10001)).toThrow(/refusing/);
  });
  it('runs a command as the job user; no_new_privs only when asked (never for Chromium, AC-14)', () => {
    expect(asUser(['chrome'], 10002, 10002, false)).toEqual(['setpriv', '--reuid=10002', '--regid=10002', '--clear-groups', '--inh-caps=-all', '--', 'chrome']);
    expect(asUser(['java'], 10002, 10002, true)).toContain('--no-new-privs');
  });
});

describe('veraPDF', () => {
  it('uses the checker\'s Java flags, its network block and the declared profile (AC-14, AC-15, AC-51)', () => {
    const argv = verapdfArgs('/j/in.pdf', '/j/tmp', '/j', '/opt/verapdf', 2);
    for (const f of [...JAVA_FLAGS, ...JAVA_NO_NETWORK]) expect(argv).toContain(f);
    expect(argv).toContain('-Xmx192m');
    expect(argv).toContain('-XX:MaxMetaspaceSize=96m');
    expect(argv).toContain('-Dhttp.nonProxyHosts=');
    expect(argv.slice(-7)).toEqual(['--flavour', 'ua2', '--format', 'json', '--maxfailuresdisplayed', '1', '/j/in.pdf']);
    expect(argv[argv.indexOf('--flavour') + 1]).toBe('ua2');
    expect(argv.at(-1)).toBe('/j/in.pdf');
    expect(flavour(1)).toBe('ua1');
    expect(flavour(null)).toBe('ua1');
    // The checker's list, character for character.
    const checker = readFileSync(path.resolve(__dirname, '../../tagging-doctor-worker/src/runner.ts'), 'utf8');
    for (const f of JAVA_NO_NETWORK) expect(checker).toContain(`'${f}'`);
  });
  it('reads a report: profile, version, compliance, failed rules and the 10 most frequent clauses', () => {
    const report = {
      report: {
        buildInformation: { releaseDetails: [{ id: 'core', version: '1.30.4' }] },
        jobs: [
          {
            validationResult: [
              {
                profileName: 'PDF/UA-1 validation profile',
                compliant: false,
                details: { failedRules: 12, ruleSummaries: Array.from({ length: 12 }, (_, i) => ({ specification: 'ISO 14289-1:2014', clause: `7.${i}`, testNumber: i, failedChecks: i, description: 'd'.repeat(400) })) },
              },
            ],
          },
        ],
      },
    };
    const v = parseReport(JSON.stringify(report), null);
    expect(v).toMatchObject({ profile: 'PDF/UA-1 validation profile', version: 'veraPDF 1.30.4', compliant: false, failedRules: 12, declared: false });
    expect(v?.clauses).toHaveLength(10);
    expect(v?.clauses[0].clause).toBe('7.11');
    expect(v?.clauses[0].description).toHaveLength(300);
    const single = { report: { jobs: [{ validationResult: { profileName: 'p', compliant: true } }] } };
    expect(parseReport(JSON.stringify(single), 1)).toMatchObject({ compliant: true, failedRules: 0, clauses: [], version: 'veraPDF unknown', declared: true });
    expect(parseReport('not json', 1)).toBeNull();
    expect(parseReport('{"report":{}}', 1)).toBeNull();
  });
});

describe('the words', () => {
  it('say what AC-17, AC-18, AC-20 and AC-21 say', () => {
    expect(MESSAGES.notPdf).toBe('This does not look like a PDF.');
    expect(MESSAGES.password).toBe('This PDF is password protected. Remove the password and try again.');
    expect(MESSAGES.noTags).toBe('This PDF has no tags: a screen reader has only the plain text to go on.');
    expect(MESSAGES.tooLarge).toBe('This file is too large to read.');
    expect(MESSAGES.memory).toBe('This file needs more memory than the checker has.');
    expect(MESSAGES.structCut).toBe('The structure tree is deeper than 40 levels; pdf.js reads only the first 40.');
    expect(MESSAGES.interrupted).toBe('The check was interrupted. Try again.');
    expect(MESSAGES.unavailable).toBe('The checker is not available.');
    expect(MESSAGES.tooLargeUpload).toContain('10 MB');
    expect(pagesNote(75, 60)).toBe('Read the first 60 of 75 pages.');
    expect(pagesNote(5, 5)).toBeNull();
  });
});
