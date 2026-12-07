import type { IncomingMessage, ServerResponse } from 'node:http';
import { CAPTURE_ORIGIN } from './capture.js';
import { APP_ORIGIN } from './checker.js';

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
export type FailAnswer = (req: IncomingMessage, res: ServerResponse) => void;

/** The error's kind for the log: its name and, for a system error, its code. Never its message. */
export function errorKind(e: unknown): string {
  if (!(e instanceof Error)) return typeof e;
  const code = (e as { code?: unknown }).code;
  return typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code) ? `${e.name} ${code}` : e.name;
}

/** Calls `handle` for one request and answers its throw or rejection with `answer` (see above). */
export function guarded(
  label: string,
  handle: MountHandle,
  answer: FailAnswer,
  log: (line: string) => void = (line) => console.error(line),
): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    const failed = (e: unknown): void => {
      log(`${label}: a request failed (${errorKind(e).slice(0, 80)}); the hub answered it`);
      if (!res.headersSent) answer(req, res);
      else if (!res.writableEnded) res.destroy();
    };
    try {
      Promise.resolve(handle(req, res)).catch(failed);
    } catch (e) {
      failed(e);
    }
  };
}

function json(res: ServerResponse, status: number, body: unknown, cors: Record<string, string>): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors });
  res.end(JSON.stringify(body));
}

const corsFor = (req: IncomingMessage, origin: string): Record<string, string> =>
  req.headers.origin === origin
    ? { 'access-control-allow-origin': origin, 'access-control-expose-headers': 'location, retry-after', vary: 'Origin' }
    : { vary: 'Origin' };

/** The checker's own 500 (tagging-doctor-worker/src/server.ts, its handler's catch). */
export const CHECKER_INTERNAL = 'The checker had an internal error.';
export const checkerFailed: FailAnswer = (req, res) => json(res, 500, { error: CHECKER_INTERNAL }, corsFor(req, APP_ORIGIN));

/** The capture's own 500 (heard-as-check-worker/src/messages.ts, `internal`, with its reason). */
export const CAPTURE_INTERNAL = 'The checker had an internal error. Try again.';
export const captureFailed: FailAnswer = (req, res) =>
  json(res, 500, { error: CAPTURE_INTERNAL, reason: 'internal' }, corsFor(req, CAPTURE_ORIGIN));
