import type { IncomingMessage, ServerResponse } from 'node:http';
import { CAPTURE_ORIGIN } from './capture.js';
import { APP_ORIGIN } from './checker.js';
import { BOT_LADDER_ORIGIN } from './bot-ladder.js';

/**
 * A mount's failure stays one request's failure. The checker's and the
 * capture's handlers are async and catch their own route errors, but a throw
 * outside that (their logger, their error answer itself) rejects the promise
 * the hub is given. Unhandled, Node ends the process on that rejection, which
 * drops every request in flight on every app the hub serves and leaves the
 * service down until Render restarts it.
 *
 * So the hub answers it at the boundary: the mount's own words for an
 * internal error, with its CORS headers so the app's page can read them; one
 * log line that names the mount and the error's kind only (no message, URL,
 * header or body, any of which can carry what a visitor sent); and a response
 * the mount had already started is cut off (as the mounts do themselves), so
 * a half-written body never reads as a whole one.
 */
export type MountHandle = (req: IncomingMessage, res: ServerResponse) => Promise<void>;
/** The mount's own 500 for a request it failed. */
export type FailAnswer = (req: IncomingMessage, res: ServerResponse) => void;

const NAME = /^[A-Za-z][A-Za-z0-9]{0,40}$/;
const CODE = /^[A-Z0-9_]{1,40}$/;

/**
 * The error's kind for the log: its name when that is a plain word (else `Error`) and, for a system error, its
 * code. Never its message. It does not throw, whatever it is given.
 */
export function errorKind(e: unknown): string {
  try {
    if (!(e instanceof Error)) return typeof e;
    const name = e.name;
    const kind = typeof name === 'string' && NAME.test(name) ? name : 'Error';
    const code = (e as { code?: unknown }).code;
    return typeof code === 'string' && CODE.test(code) ? `${kind} ${code}` : kind;
  } catch {
    return 'unknown';
  }
}

/** A stack frame's place in the code: an absolute path of a source file, a line and a column, and nothing else. */
const FRAME = /^ {4}at (?:[^\n]*? \()?(?:file:\/\/)?(\/[\w./-]{1,200}\.[cm]?[jt]s):(\d{1,7}):(\d{1,7})\)?$/;

/**
 * Where the error was thrown, for the log: the first frame of its stack that names a source file (path:line:col),
 * or null. The stack's head (the name, Node's code, the message) is skipped whole, so nothing of the message is read
 * as a frame.
 */
export function errorPlace(e: unknown): string | null {
  try {
    if (!(e instanceof Error)) return null;
    const stack = e.stack;
    const message = e.message;
    if (typeof stack !== 'string' || typeof message !== 'string') return null;
    // V8 writes `Name: message`, or `Name` alone for an empty message (`Name: ` once source maps rewrite it);
    // Node's own errors carry their code after the name: `Name [CODE]: message`.
    const name = String(e.name);
    const code = (e as { code?: unknown }).code;
    const names = typeof code === 'string' && CODE.test(code) ? [name, `${name} [${code}]`] : [name];
    const heads = names.flatMap((n) => [`${n}: ${message}\n`, ...(message ? [] : [`${n}\n`])]);
    const head = heads.find((h) => stack.startsWith(h));
    if (head === undefined) return null;
    for (const line of stack.slice(head.length).split('\n')) {
      const m = FRAME.exec(line);
      if (m) return `${m[1]}:${m[2]}:${m[3]}`;
    }
    return null;
  } catch {
    return null;
  }
}

/** Calls `handle` for one request and answers its throw or rejection with `answer` (see above). */
export function guarded(
  label: string,
  handle: MountHandle,
  answer: FailAnswer,
  log: (line: string) => void = (line) => console.error(line),
): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    // Nothing here may throw: a throw would be a new unhandled rejection (R-HC.1-2).
    const failed = (e: unknown): void => {
      let done: string;
      try {
        if (!res.headersSent) {
          answer(req, res);
          done = 'the hub answered 500';
        } else if (!res.writableEnded) {
          res.destroy();
          done = 'the hub cut the response off';
        } else done = 'the mount had already answered';
      } catch {
        done = 'the hub cut the connection';
        try {
          res.destroy();
        } catch {
          /* nothing more can be done for this request */
        }
      }
      const place = errorPlace(e);
      try {
        log(`${label}: a request failed (${errorKind(e)}${place ? ` at ${place}` : ''}); ${done}`);
      } catch {
        /* the request is dealt with; a failed log line must not end the hub */
      }
    };
    try {
      Promise.resolve(handle(req, res)).catch(failed);
    } catch (e) {
      failed(e);
    }
  };
}

/**
 * The guard's answer replaces whatever the mount had staged with `setHeader` (a length, its own CORS); an upload
 * it did not read to the end gets `connection: close`, as the hub's own busy answer does, so the rest is not read.
 */
function json(req: IncomingMessage, res: ServerResponse, status: number, body: unknown, cors: Record<string, string>): void {
  for (const n of res.getHeaderNames()) res.removeHeader(n);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...cors,
    ...(req.complete ? {} : { connection: 'close' }),
  });
  res.end(JSON.stringify(body));
}

const corsFor = (req: IncomingMessage, origin: string): Record<string, string> =>
  req.headers.origin === origin
    ? { 'access-control-allow-origin': origin, 'access-control-expose-headers': 'location, retry-after', vary: 'Origin' }
    : { vary: 'Origin' };

/** The checker's own 500 (tagging-doctor-worker/src/server.ts, its handler's catch). */
export const CHECKER_INTERNAL = 'The checker had an internal error.';
export const checkerFailed: FailAnswer = (req, res) => json(req, res, 500, { error: CHECKER_INTERNAL }, corsFor(req, APP_ORIGIN));

/** The capture's own 500 (heard-as-check-worker/src/messages.ts, `internal`, with its reason). */
export const CAPTURE_INTERNAL = 'The checker had an internal error. Try again.';
export const captureFailed: FailAnswer = (req, res) =>
  json(req, res, 500, { error: CAPTURE_INTERNAL, reason: 'internal' }, corsFor(req, CAPTURE_ORIGIN));

/**
 * Bot Ladder's own 500 (bot-ladder-worker/src/mount.ts, its handler's catch), with the mount's CORS for the app's
 * origin (D-136 of Bot Ladder's milestone 4).
 */
export const BOT_LADDER_INTERNAL = 'Something went wrong on the hub.';
export const botLadderFailed: FailAnswer = (req, res) =>
  json(req, res, 500, { error: BOT_LADDER_INTERNAL }, req.headers.origin === BOT_LADDER_ORIGIN ? { 'access-control-allow-origin': BOT_LADDER_ORIGIN, vary: 'Origin' } : { vary: 'Origin' });
