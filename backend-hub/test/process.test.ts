/**
 * The hub as the image runs it (src/index.ts with its real mounts and
 * mult-streak's real service), each in a process of its own, so a test sees
 * whether a request or a stray rejection ends the process.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter, once } from 'node:events';
import { connect, createServer, type AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { keepServingOnRejection, onUnhandledRejection, startOrExit } from '../src/process.js';
import { killChildren, startChild } from './child.js';

const SECRET = 'visitor-secret-in-the-message';
const dirs: string[] = [];
afterEach(() => {
  killChildren();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

/** A GET by raw socket, so the path reaches the hub as written (fetch would turn a backslash into a slash). */
async function rawGet(port: number, target: string): Promise<string> {
  const sock = connect(port, '127.0.0.1');
  sock.write(`GET ${target} HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n`);
  let got = '';
  sock.on('data', (d) => (got += String(d)));
  await once(sock, 'close');
  return got;
}

/** The environment the image gives the hub, with a local cookie secret and no checker or capture (their stand-ins). */
function hubEnv(port: number, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const dir = mkdtempSync(path.join(tmpdir(), 'hub-process-'));
  dirs.push(dir);
  return { PATH: process.env.PATH, NODE_ENV: 'production', PORT: String(port), COOKIE_SECRET: 'local-test-secret', ACTIVITY_FILE: path.join(dir, 'activity.json'), ...extra };
}

describe('the real hub in a process of its own', () => {
  it('a malformed request to mult-streak is answered, and the hub goes on serving', async () => {
    const port = await freePort();
    const child = startChild(['--import', 'tsx', 'src/index.ts'], hubEnv(port));
    await child.ready(/^backend-hub on :/);
    const base = `http://127.0.0.1:${port}`;
    expect((await fetch(`${base}/mult-streak/api/state`)).status).toBe(200);
    for (const bad of ['%', '%E0%A4%A']) {
      const r = await fetch(`${base}/mult-streak/api/state`, { headers: { cookie: `mstreak=${bad}` } });
      expect(r.status).toBe(200);
      expect(((await r.json()) as { status: string }).status).toBe('playing');
      const a = await fetch(`${base}/mult-streak/api/answer`, { method: 'POST', headers: { cookie: `mstreak=${bad}`, 'content-type': 'application/json' }, body: '{"answer":1}' });
      expect(a.status).toBe(400);
    }
    expect(child.exited()).toBeNull();
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);
    expect(((await health.json()) as { status: string }).status).toBe('ok');
    // The stand-ins answer a path that does not parse with their 503, not a throw.
    for (const prefix of ['/tagging-doctor', '/heard-as-check']) expect(await rawGet(port, `${prefix}/\\`)).toMatch(/^HTTP\/1\.1 503 /);
    expect(child.exited()).toBeNull();
    expect(child.stderr()).not.toContain('URIError');
  });

  it('a start that fails exits 1 and says why', async () => {
    const port = await freePort();
    const child = startChild(['--import', 'tsx', 'src/index.ts'], hubEnv(port, { COOKIE_SECRET: '' }));
    expect(await child.ended).toBe(1);
    expect(child.stderr()).toContain('backend-hub: the hub did not start:');
    expect(child.stderr()).toContain('COOKIE_SECRET must be set');
  });

  it('a stray rejection is one log line with its kind, and the process goes on', async () => {
    const child = startChild(['--import', 'tsx', 'test/fixtures/stray-rejection.ts'], { PATH: process.env.PATH });
    expect(await child.ended).toBe(0);
    expect(child.stdout()).toBe('still up\n');
    expect(child.stderr()).toMatch(
      /^backend-hub: a promise was rejected and nothing handled it \(TypeError at \/[\w./-]+\/test\/fixtures\/stray-rejection\.ts:\d+:\d+\); the hub goes on serving\n$/,
    );
    expect(child.stderr()).not.toContain(SECRET);
  });
});

describe('process.ts', () => {
  it('onUnhandledRejection logs the kind and where it was thrown only, and a log that throws is dropped', () => {
    const lines: string[] = [];
    const h = onUnhandledRejection((l) => lines.push(l));
    h(new RangeError(SECRET));
    h(SECRET);
    const renamed = Object.assign(new Error(SECRET), { name: `X\n${SECRET}` });
    h(renamed);
    let coded: unknown;
    try {
      Buffer.alloc(SECRET as unknown as number);
    } catch (e) {
      coded = e;
    }
    h(coded);
    const here = '\\/[\\w./-]+\\/process\\.test\\.ts:\\d+:\\d+';
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(new RegExp(`^backend-hub: a promise was rejected and nothing handled it \\(RangeError at ${here}\\); the hub goes on serving$`));
    expect(lines[1]).toBe('backend-hub: a promise was rejected and nothing handled it (string); the hub goes on serving');
    // A name that is not a plain word is logged as Error; its place is read past the head whole, so no part of it.
    expect(lines[2]).toMatch(new RegExp(`^backend-hub: a promise was rejected and nothing handled it \\(Error at ${here}\\); the hub goes on serving$`));
    expect(lines[3]).toMatch(new RegExp(`^backend-hub: a promise was rejected and nothing handled it \\(TypeError ERR_INVALID_ARG_TYPE at ${here}\\); the hub goes on serving$`));
    expect(lines.join('\n')).not.toContain(SECRET);
    expect(() =>
      onUnhandledRejection(() => {
        throw new Error('log');
      })(new Error('x')),
    ).not.toThrow();
  });

  it('keepServingOnRejection listens for unhandledRejection only, never uncaughtException', () => {
    const proc = new EventEmitter();
    const lines: string[] = [];
    const h = keepServingOnRejection(proc as unknown as NodeJS.Process, (l) => lines.push(l));
    expect(proc.listeners('unhandledRejection')).toEqual([h]);
    expect(proc.listenerCount('uncaughtException')).toBe(0);
    proc.emit('unhandledRejection', new TypeError(SECRET));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('(TypeError at ');
  });

  it('startOrExit exits 1 on a failed start, and not on a good one', async () => {
    const exit = vi.fn();
    const log = vi.fn();
    await startOrExit(async () => {
      throw new Error('no secret');
    }, exit, log);
    expect(exit).toHaveBeenCalledWith(1);
    expect(log).toHaveBeenCalledWith('backend-hub: the hub did not start:', expect.any(Error));
    const ok = vi.fn();
    await startOrExit(async () => {}, ok, log);
    expect(ok).not.toHaveBeenCalled();
    // A log that throws still exits.
    const exit2 = vi.fn();
    await startOrExit(
      async () => {
        throw new Error('x');
      },
      exit2,
      () => {
        throw new Error('log');
      },
    ).catch(() => undefined);
    expect(exit2).toHaveBeenCalledWith(1);
  });
});
