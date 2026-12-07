/**
 * A throw or rejection from the checker's or the capture's handler (hub.ts,
 * guard.ts). Before the guard the hub called both with `void handle(req, res)`:
 * a rejection was unhandled, Node ended the process (exit 1) and the request
 * never got an answer, nor did any other request in flight on the hub.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Service } from 'mult-streak';
import { createHub, HeavyJobs } from '../src/hub.js';
import { APP_ORIGIN } from '../src/checker.js';
import { CAPTURE_ORIGIN } from '../src/capture.js';
import { CAPTURE_INTERNAL, CHECKER_INTERNAL, errorKind, guarded } from '../src/guard.js';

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
});
/** Lets any rejection that is unhandled be reported before the test checks. */
const settle = () => new Promise((r) => setImmediate(r));
const logged = () => errors.mock.calls.map((c) => c.join(' '));

describe('a mount that rejects', () => {
  it('the checker: 500 with its own words and CORS for its origin, one log line without the message, nothing unhandled', async () => {
    const { app } = createHub({ multStreak: fakeMultStreak(), checker: { handle: rejects } });
    const r = await request(app).get('/tagging-doctor/api/jobs/abc').set('origin', APP_ORIGIN);
    await settle();
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: CHECKER_INTERNAL });
    expect(r.headers['access-control-allow-origin']).toBe(APP_ORIGIN);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(logged()).toEqual(['tagging-doctor: a request failed (Error); the hub answered it']);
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
    expect(logged()).toEqual([
      'heard-as-check: a request failed (Error); the hub answered it',
      'heard-as-check: a request failed (Error); the hub answered it',
    ]);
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
    expect(logged()).toEqual(['tagging-doctor: a request failed (TypeError); the hub answered it']);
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
    expect(logged()).toEqual(['tagging-doctor: a request failed (Error); the hub answered it']);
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
    expect(lines).toEqual(['x: a request failed (string); the hub answered it']);
  });
});

describe('in a process of its own', () => {
  it('the hub stays up after both mounts reject: each request is answered 500 and the next request is served', async () => {
    const fixture = fileURLToPath(new URL('./fixtures/failing-mounts-hub.ts', import.meta.url));
    const child = spawn(process.execPath, ['--import', 'tsx', fixture], { stdio: ['ignore', 'pipe', 'pipe'] });
    let exited: number | null = null;
    child.on('exit', (code) => (exited = code ?? -1));
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += String(d)));
    try {
      const lines = createInterface({ input: child.stdout });
      const [port] = (await once(lines, 'line')) as [string];
      const base = `http://127.0.0.1:${port}`;
      expect((await fetch(`${base}/tagging-doctor/api/health`)).status).toBe(500);
      expect((await fetch(`${base}/heard-as-check/api/health`)).status).toBe(500);
      expect((await fetch(`${base}/api/health`)).status).toBe(200);
      expect(exited).toBeNull();
      expect(stderr).toContain('tagging-doctor: a request failed (Error); the hub answered it');
      expect(stderr).toContain('heard-as-check: a request failed (Error); the hub answered it');
      expect(stderr).not.toContain('a mount failed');
    } finally {
      child.kill();
    }
  }, 20_000);
});
