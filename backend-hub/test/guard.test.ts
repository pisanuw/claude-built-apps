/**
 * A throw or rejection from the checker's or the capture's handler (hub.ts,
 * guard.ts). Before the guard the hub called both with `void handle(req, res)`:
 * a rejection was unhandled, Node ended the process (exit 1) and the request
 * never got an answer, nor did any other request in flight on the hub.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { once } from 'node:events';
import { connect, type AddressInfo } from 'node:net';
import type { Service } from 'mult-streak';
import { createHub, HeavyJobs } from '../src/hub.js';
import { APP_ORIGIN } from '../src/checker.js';
import { CAPTURE_ORIGIN } from '../src/capture.js';
import { CAPTURE_INTERNAL, CHECKER_INTERNAL, checkerFailed as checkerFailedFor, errorKind, errorPlace, guarded } from '../src/guard.js';
import { killChildren, startChild } from './child.js';

function fakeMultStreak(): Service {
  return { app: express(), config: {} as Service['config'], emailer: { enabled: false } as Service['emailer'], startSweep: vi.fn() };
}

/** What a visitor sent, in the error's message: it must never reach the log. */
const SECRET = 'visitor-token-abc123';
type Handle = (req: IncomingMessage, res: ServerResponse) => Promise<void>;
const rejects: Handle = async () => {
  throw new Error(`could not read ${SECRET}`);
};

let errors: ReturnType<typeof vi.spyOn>;
const unhandled: unknown[] = [];
const onUnhandled = (e: unknown) => unhandled.push(e);
beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  unhandled.length = 0;
  process.on('unhandledRejection', onUnhandled);
});
afterEach(() => {
  process.off('unhandledRejection', onUnhandled);
  errors.mockRestore();
  killChildren();
});
/** Lets any rejection that is unhandled be reported before the test checks. */
const settle = () => new Promise((r) => setImmediate(r));
const logged = () => errors.mock.calls.map((c) => c.join(' '));
/** One guard line: the mount, the error's kind, where it was thrown when the stack says, and what the hub did. */
const guardLine = (label: string, kind: string, done: string) =>
  new RegExp(`^${label}: a request failed \\(${kind}( at /[\\w./-]+:\\d+:\\d+)?\\); ${done}$`);

describe('a mount that rejects', () => {
  it('the checker: 500 with its own words and CORS for its origin, one log line without the message, nothing unhandled', async () => {
    const { app } = createHub({ multStreak: fakeMultStreak(), checker: { handle: rejects } });
    const r = await request(app).get('/tagging-doctor/api/jobs/abc').set('origin', APP_ORIGIN);
    await settle();
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: CHECKER_INTERNAL });
    expect(r.headers['access-control-allow-origin']).toBe(APP_ORIGIN);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatch(guardLine('tagging-doctor', 'Error', 'the hub answered 500'));
    expect(logged().join('')).not.toContain(SECRET);
    expect(logged().join('')).not.toContain('/api/jobs');
    expect(unhandled).toEqual([]);
  });

  it('the capture: 500 with its own words and reason, and no CORS permission for another origin', async () => {
    const { app } = createHub({ multStreak: fakeMultStreak(), capture: { handle: rejects } });
    const mine = await request(app).post('/heard-as-check/api/jobs').set('origin', CAPTURE_ORIGIN).send('x');
    expect(mine.status).toBe(500);
    expect(mine.body).toEqual({ error: CAPTURE_INTERNAL, reason: 'internal' });
    expect(mine.headers['access-control-allow-origin']).toBe(CAPTURE_ORIGIN);
    const other = await request(app).get('/heard-as-check/api/health').set('origin', 'https://evil.example');
    expect(other.status).toBe(500);
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
    await settle();
    expect(logged()).toHaveLength(2);
    for (const l of logged()) expect(l).toMatch(guardLine('heard-as-check', 'Error', 'the hub answered 500'));
    expect(unhandled).toEqual([]);
  });

  it('a checker POST that rejects is no longer counted in flight, so a capture may run after it', async () => {
    const heavy = new HeavyJobs(async () => ({ running: 0, waiting: 0, uploading: 0 }));
    const { app } = createHub({ multStreak: fakeMultStreak(), checker: { handle: rejects }, heavy });
    const r = await request(app).post('/tagging-doctor/api/jobs').send('x');
    expect(r.status).toBe(500);
    expect(heavy.checkerInFlight).toBe(0);
    const got = await heavy.acquire('capture');
    expect(got.ok).toBe(true);
  });

  it('a handler that throws before it returns a promise is answered the same way', async () => {
    const throws = (() => {
      throw new TypeError('sync');
    }) as unknown as Handle;
    const { app } = createHub({ multStreak: fakeMultStreak(), checker: { handle: throws } });
    const r = await request(app).get('/tagging-doctor/api/health');
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: CHECKER_INTERNAL });
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatch(guardLine('tagging-doctor', 'TypeError', 'the hub answered 500'));
  });

  it('a rejection after the answer started cuts the connection (no half body read as whole), and the hub serves the next request', async () => {
    const half: Handle = async (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"status":');
      throw new Error('late');
    };
    const { app } = createHub({ multStreak: fakeMultStreak(), checker: { handle: half } });
    await expect(request(app).get('/tagging-doctor/api/health')).rejects.toThrow();
    await settle();
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatch(guardLine('tagging-doctor', 'Error', 'the hub cut the response off'));
    expect((await request(app).get('/api/health')).status).toBe(200);
    expect(unhandled).toEqual([]);
  });

  it('a rejection after the answer ended changes nothing on it', async () => {
    let destroy: ReturnType<typeof vi.spyOn> | null = null;
    const done: Handle = async (_req, res) => {
      res.writeHead(204);
      res.end();
      destroy = vi.spyOn(res, 'destroy');
      throw new Error('after');
    };
    const { app } = createHub({ multStreak: fakeMultStreak(), capture: { handle: done } });
    const r = await request(app).get('/heard-as-check/api/health');
    await settle();
    expect(r.status).toBe(204);
    expect(destroy).not.toBeNull();
    expect(destroy!).not.toHaveBeenCalled();
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatch(guardLine('heard-as-check', 'Error', 'the mount had already answered'));
  });
});

describe('a mount that does not reject (as before the guard)', () => {
  it('passes its own answers through untouched, its own 500 included, and the hub logs nothing', async () => {
    const own: Handle = async (req, res) => {
      const status = req.url === '/api/fail' ? 500 : 200;
      res.writeHead(status, { 'content-type': 'application/json', 'x-mount': 'yes' });
      res.end(JSON.stringify({ url: req.url }));
    };
    const { app } = createHub({ multStreak: fakeMultStreak(), checker: { handle: own }, capture: { handle: own } });
    const ok = await request(app).get('/tagging-doctor/api/jobs/abc?x=1');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ url: '/api/jobs/abc?x=1' });
    const fail = await request(app).get('/heard-as-check/api/fail');
    expect(fail.status).toBe(500);
    expect(fail.body).toEqual({ url: '/api/fail' });
    expect(fail.headers['x-mount']).toBe('yes');
    await settle();
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('guarded and errorKind', () => {
  it('names the error by its name and a system code, never its message', () => {
    expect(errorKind(new RangeError(SECRET))).toBe('RangeError');
    expect(errorKind(Object.assign(new Error(SECRET), { code: 'ENOENT' }))).toBe('Error ENOENT');
    // A code that is not a system code's shape could be anything: left out.
    expect(errorKind(Object.assign(new Error('x'), { code: SECRET }))).toBe('Error');
    expect(errorKind(Object.assign(new Error('x'), { code: 42 }))).toBe('Error');
    expect(errorKind(SECRET)).toBe('string');
    expect(errorKind(undefined)).toBe('undefined');
  });

  it('a rejection with no Error is answered and logged by its type', async () => {
    const lines: string[] = [];
    const answer = vi.fn((_req: IncomingMessage, res: ServerResponse) => {
      res.writeHead(500);
      res.end();
    });
    const handler = guarded('x', () => Promise.reject(SECRET), answer, (l) => lines.push(l));
    const app = express().use((req, res) => handler(req, res));
    expect((await request(app).get('/')).status).toBe(500);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(lines).toEqual(['x: a request failed (string); the hub answered 500']);
  });
});

describe("the guard's own failure path cannot throw (R-HC.1-2)", () => {
  /** An Error whose name is set to each odd value after it was made. */
  const named = (name: unknown) => Object.assign(new Error(SECRET), { name });
  const throwingName = () => {
    const e = new Error(SECRET);
    Object.defineProperty(e, 'name', { get: () => { throw new Error('getter'); } });
    return e;
  };

  it('errorKind takes a name only when it is a plain word, and never throws', () => {
    expect(errorKind(named(undefined))).toBe('Error');
    expect(errorKind(named(42))).toBe('Error');
    expect(errorKind(named('X\ntagging-doctor: forged line token=abc123'))).toBe('Error');
    expect(errorKind(named('A'.repeat(42)))).toBe('Error');
    expect(errorKind(named('AbortError'))).toBe('AbortError');
    expect(errorKind(throwingName())).toBe('unknown');
    const proxy = new Proxy({}, { getPrototypeOf: () => { throw new Error('trap'); } });
    expect(errorKind(proxy)).toBe('unknown');
  });

  it('each odd error is answered 500 and logged as a safe kind, one line, nothing unhandled', async () => {
    for (const [e, kind] of [
      [named(undefined), 'Error'],
      [named(42), 'Error'],
      [throwingName(), 'unknown'],
      [named('X\ntagging-doctor: forged line token=abc123'), 'Error'],
    ] as const) {
      const lines: string[] = [];
      const handler = guarded('tagging-doctor', () => Promise.reject(e), (_q, res) => {
        res.writeHead(500);
        res.end();
      }, (l) => lines.push(l));
      const app = express().use((req, res) => handler(req, res));
      expect((await request(app).get('/')).status).toBe(500);
      await settle();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(guardLine('tagging-doctor', kind, 'the hub answered 500'));
      expect(lines[0]).not.toContain('\n');
      expect(lines[0]).not.toContain('abc123');
    }
    expect(unhandled).toEqual([]);
  });

  it('an answer that throws cuts the connection, and a log that throws is dropped: nothing unhandled', async () => {
    const lines: string[] = [];
    const handler = guarded('x', rejects, () => {
      throw new Error('answer');
    }, (l) => lines.push(l));
    const app = express().use((req, res) => handler(req, res));
    await expect(request(app).get('/')).rejects.toThrow();
    await settle();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(guardLine('x', 'Error', 'the hub cut the connection'));
    const quiet = guarded('x', rejects, checkerFailedFor, () => {
      throw new Error('log');
    });
    const app2 = express().use((req, res) => quiet(req, res));
    expect((await request(app2).get('/')).status).toBe(500);
    await settle();
    expect(unhandled).toEqual([]);
  });
});

describe('where the error was thrown (R-HC.1-3)', () => {
  it('names the first source frame as path:line:col, never the message', () => {
    const e = new Error(SECRET);
    expect(errorPlace(e)).toMatch(/^\/[\w./-]+guard\.test\.ts:\d+:\d+$/);
    expect(errorPlace(new Error())).toMatch(/guard\.test\.ts:\d+:\d+$/);
  });

  it('a message that looks like a frame is not read as one', () => {
    const forged = new Error(`x\n    at /evil/${SECRET}.ts:1:1`);
    forged.stack = `Error: x\n    at /evil/${SECRET}.ts:1:1\n    at foo (node:internal/x:1:1)`;
    expect(errorPlace(forged)).toBeNull();
    const own = new Error('m');
    own.stack = 'Error: m\n    at f (/app/src/a.ts:3:4)';
    expect(errorPlace(own)).toBe('/app/src/a.ts:3:4');
    own.stack = 'Error: m\n    at file:///app/src/b.js:5:6';
    expect(errorPlace(own)).toBe('/app/src/b.js:5:6');
    own.stack = 'Error: m\n    at f (/app/src/a b.ts:3:4)';
    expect(errorPlace(own)).toBeNull();
    const empty = new Error();
    empty.stack = 'Error\n    at f (/app/src/c.ts:7:8)';
    expect(errorPlace(empty)).toBe('/app/src/c.ts:7:8');
    own.stack = 'not a stack';
    expect(errorPlace(own)).toBeNull();
    expect(errorPlace(SECRET)).toBeNull();
    expect(errorPlace(Object.assign(new Error('m'), { stack: undefined }))).toBeNull();
  });

  it('reads past the code Node puts after the name of its own errors', async () => {
    const thrown: unknown[] = [];
    try {
      Buffer.alloc('a' as unknown as number);
    } catch (e) {
      thrown.push(e);
    }
    const app = express().use((_req, res) => {
      res.end('x');
      try {
        res.setHeader('x-late', '1');
      } catch (e) {
        thrown.push(e);
      }
    });
    await request(app).get('/');
    expect(thrown.map((e) => (e as { code?: string }).code)).toEqual(['ERR_INVALID_ARG_TYPE', 'ERR_HTTP_HEADERS_SENT']);
    for (const e of thrown) expect(errorPlace(e)).toMatch(/^\/[\w./-]+guard\.test\.ts:\d+:\d+$/);
    const coded = Object.assign(new Error('m'), { code: 'ERR_X' });
    coded.stack = 'Error [ERR_X]: m\n    at f (/app/src/d.js:1:2)';
    expect(errorPlace(coded)).toBe('/app/src/d.js:1:2');
    coded.stack = 'Error [ERR_X]\n    at f (/app/src/e.js:1:2)';
    expect(errorPlace(Object.assign(coded, { message: '' }))).toBe('/app/src/e.js:1:2');
    // A code that is not a plain code is no head: the message after it is not read as frames.
    const bad = Object.assign(new Error('m'), { code: `x]: m\n    at /evil/${SECRET}.ts:1:1` });
    bad.stack = `Error [${bad.code}]: m\n    at /evil/${SECRET}.ts:1:1`;
    expect(errorPlace(bad)).toBeNull();
  });
});

describe("the guard's 500 (R-HC.1-4)", () => {
  it('drops headers the mount had staged, and closes the connection of an upload it did not read', async () => {
    const staged: Handle = async (_req, res) => {
      res.setHeader('content-length', '5');
      res.setHeader('x-own', 'yes');
      res.setHeader('access-control-allow-origin', '*');
      throw new Error('staged');
    };
    const { app } = createHub({ multStreak: fakeMultStreak(), checker: { handle: staged } });
    const r = await request(app).get('/tagging-doctor/api/health').set('origin', 'https://evil.example');
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: CHECKER_INTERNAL });
    expect(r.headers['x-own']).toBeUndefined();
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    // An upload that declared more than it sent: the mount rejects before reading it.
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const { port } = server.address() as AddressInfo;
      // A request read whole keeps its connection, as before.
      const get = connect(port, '127.0.0.1');
      get.write('GET /tagging-doctor/api/health HTTP/1.1\r\nhost: x\r\n\r\n');
      const [first] = (await once(get, 'data')) as [Buffer];
      get.destroy();
      expect(String(first)).toMatch(/^HTTP\/1\.1 500/);
      expect(String(first).toLowerCase()).toContain('connection: keep-alive');
      const sock = connect(port, '127.0.0.1');
      sock.write('POST /tagging-doctor/api/jobs HTTP/1.1\r\nhost: x\r\ncontent-length: 1000\r\n\r\n0123456789');
      let got = '';
      sock.on('data', (d) => (got += String(d)));
      await once(sock, 'close');
      expect(got).toMatch(/^HTTP\/1\.1 500/);
      expect(got.toLowerCase()).toContain('connection: close');
      expect(got).not.toContain('x-own');
    } finally {
      server.close();
    }
  });
});

describe('in a process of its own', () => {
  it('the hub stays up after both mounts reject: each request is answered 500 and the next request is served', async () => {
    const child = startChild(['--import', 'tsx', 'test/fixtures/failing-mounts-hub.ts'], { PATH: process.env.PATH });
    const [port] = await child.ready(/^(\d+)$/);
    const base = `http://127.0.0.1:${port}`;
    expect((await fetch(`${base}/tagging-doctor/api/health`)).status).toBe(500);
    expect((await fetch(`${base}/heard-as-check/api/health`)).status).toBe(500);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect(child.exited()).toBeNull();
    expect(child.stderr()).toMatch(/tagging-doctor: a request failed \(Error at \/\S+failing-mounts-hub\.ts:\d+:\d+\); the hub answered 500/);
    expect(child.stderr()).toMatch(/heard-as-check: a request failed \(Error at \/\S+failing-mounts-hub\.ts:\d+:\d+\); the hub answered 500/);
    expect(child.stderr()).not.toContain('a mount failed');
  });

  it('a child that ends before it is ready fails at once, with its stderr', async () => {
    const child = startChild(['-e', 'console.error("no port today"); process.exit(3)'], { PATH: process.env.PATH });
    await expect(child.ready(/^\d+$/)).rejects.toThrow(/ended \(3\)[\s\S]*no port today/);
  });
});
