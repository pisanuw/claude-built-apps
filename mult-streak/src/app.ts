import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  applyAnswer,
  ensureProblem,
  isLocked,
  newGame,
  setMode,
  type GameState,
  type Mode,
} from './game.js';
import { COOKIE_NAME, decodeState, encodeState, newId } from './cookie.js';
import type { ActivityStore } from './store.js';
import type { Emailer } from './email.js';

export interface AppDeps {
  store: ActivityStore;
  /** Only its `enabled` is read here (the health route): the app's requests never send (email.ts, sendDigest). */
  emailer: Emailer;
  cookieSecret: string;
  /** Injectable clock and rng for deterministic tests. */
  now?: () => number;
  rng?: () => number;
  /** Serve the static UI from here (defaults to ./public). */
  publicDir?: string;
  /** Where a failed request's one line goes (defaults to console.error). */
  log?: (line: string) => void;
}

const COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * The game's cookie value from a Cookie header. A value that does not decode
 * is no cookie: the visitor starts a new game, as with a cookie that does not
 * verify.
 */
export function readCookie(header: string | undefined): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k !== COOKIE_NAME) continue;
    try {
      return decodeURIComponent(v.join('='));
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** The error's kind for the log: its name when it is a plain word, never its message. */
export function errorKind(e: unknown): string {
  try {
    if (!(e instanceof Error)) return typeof e;
    return typeof e.name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,40}$/.test(e.name) ? e.name : 'Error';
  } catch {
    return 'unknown';
  }
}

const CODE = /^[A-Z0-9_]{1,40}$/;
/** A stack frame's place in the code: an absolute path of a source file, a line and a column, and nothing else. */
const FRAME = /^ {4}at (?:[^\n]*? \()?(?:file:\/\/)?(\/[\w./-]{1,200}\.[cm]?[jt]s):(\d{1,7}):(\d{1,7})\)?$/;

/**
 * Where the error was thrown, for the log: the first frame of its stack that names a source file (path:line:col),
 * or null. The stack's head (the name, Node's code, the message) is skipped whole, so nothing of the message is read
 * as a frame. A copy of backend-hub's (src/guard.ts), as errorKind is.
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

/** The body parser's error types (body-parser, raw-body): a body this app could not read, the client's fault. */
const BODY_ERROR = /^(?:entity\.(?:parse\.failed|too\.large|verify\.failed)|(?:encoding|charset)\.unsupported|request\.(?:aborted|size\.invalid))$/;

/** zlib's error codes: a body sent as gzip or deflate that is not. The body parser passes zlib's error on with no type. */
const ZLIB_CODE = /^Z_[A-Z_]{1,30}$/;

/**
 * The 4xx status the body parser gave its error (a body too large, not JSON, or not the compression it says), else
 * null. Only the body parser's errors: a route's error with a status of its own is the server's failure, answered
 * 500 and logged.
 */
function clientStatus(e: unknown): number | null {
  try {
    const { status, type, code } = (e ?? {}) as { status?: unknown; type?: unknown; code?: unknown };
    const parsers = typeof type === 'string' ? BODY_ERROR.test(type) : typeof code === 'string' && ZLIB_CODE.test(code);
    if (!parsers) return null;
    return typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500 ? status : null;
  } catch {
    return null;
  }
}

/** The answer as the game reads it: a string or a number; anything else (none, an object, a list) is no answer. */
function answerOf(body: unknown): number | string {
  // The body is what the JSON parser made (or nothing): reading a field of it cannot throw.
  const answer = (body as { answer?: unknown } | null | undefined)?.answer;
  return typeof answer === 'string' || typeof answer === 'number' ? answer : '';
}

type AsyncRoute = (req: Request, res: Response) => Promise<void>;

/** Express 4 does not catch an async route's rejection: hand it to the error handler. */
function route(fn: AsyncRoute) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res).catch(next);
  };
}

/** Public-facing view of state (never leaks the unguessable correct answer). */
function viewState(state: GameState, now: number) {
  if (isLocked(state, now)) {
    return {
      status: 'locked' as const,
      mode: state.mode,
      streak: state.streak,
      lockoutRemainingMs: state.lockoutUntil - now,
    };
  }
  return {
    status: 'playing' as const,
    mode: state.mode,
    streak: state.streak,
    problem: state.problem,
  };
}

export function createApp(deps: AppDeps): Express {
  const now = deps.now ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  const log = deps.log ?? ((line: string) => console.error(line));
  // Resolve the static dir defensively. When this module is bundled into a
  // serverless function, import.meta.url can be undefined, so guard it: in that
  // case we simply do not serve static files (the CDN serves the page) and only
  // the /api routes run here.
  let publicDir = deps.publicDir;
  if (!publicDir) {
    try {
      publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
    } catch {
      publicDir = undefined;
    }
  }

  const app = express();
  app.use(express.json({ limit: '16kb' }));

  function writeCookie(res: Response, state: GameState): void {
    const value = encodeState(state, deps.cookieSecret);
    res.cookie(COOKIE_NAME, value, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: COOKIE_MAX_AGE_MS,
      path: '/',
    });
  }

  /**
   * Record activity, and whether it was an answer: only a player who answered is ever in the idle digest. A request
   * never sends email; the digest goes from the background sweep (email.ts, sendDigest).
   */
  function record(state: GameState, answered = false): void {
    deps.store.touch(state.id, state.streak, now(), answered);
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', email: deps.emailer.enabled });
  });

  app.get('/api/state', route(async (req, res) => {
    const current = decodeState(readCookie(req.headers.cookie), deps.cookieSecret);
    const state = ensureProblem(current ?? newGame(newId(), 'mult', rng), now(), rng);
    writeCookie(res, state);
    record(state);
    res.json(viewState(state, now()));
  }));

  app.post('/api/answer', route(async (req, res) => {
    const current = decodeState(readCookie(req.headers.cookie), deps.cookieSecret);
    if (!current) {
      res.status(400).json({ error: 'No game in progress. Reload to start.' });
      return;
    }
    const result = applyAnswer(current, answerOf(req.body), now(), rng);
    writeCookie(res, result.state);
    record(result.state, true);
    res.json({
      ...viewState(result.state, now()),
      outcome: result.outcome,
      correctValue: result.outcome === 'wrong' ? result.correctValue : undefined,
      correctFactors: result.outcome === 'wrong' ? result.correctFactors : undefined,
    });
  }));

  app.post('/api/mode', route(async (req, res) => {
    const current = decodeState(readCookie(req.headers.cookie), deps.cookieSecret);
    if (!current) {
      res.status(400).json({ error: 'No game in progress. Reload to start.' });
      return;
    }
    if (current.streak > 0 || isLocked(current, now())) {
      res.status(400).json({ error: 'Mode can only be changed at the start of a streak.' });
      return;
    }
    const mode = req.body?.mode as Mode | undefined;
    if (mode !== 'mult' && mode !== 'factor') {
      res.status(400).json({ error: 'mode must be "mult" or "factor".' });
      return;
    }
    const state = setMode(current, mode, rng);
    writeCookie(res, state);
    record(state);
    res.json(viewState(state, now()));
  }));

  if (publicDir && fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  // Any error a route or the body parser passes on: a JSON answer and one log line with the error's kind and where
  // it was thrown only (no message, URL or cookie, any of which can carry what a visitor sent). Express's own
  // handler would log the stack, message included.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    const status = clientStatus(err);
    if (status === null) {
      const place = errorPlace(err);
      log(`mult-streak: a request failed (${errorKind(err)}${place ? ` at ${place}` : ''})`);
    }
    if (res.headersSent) {
      if (!res.writableEnded) res.destroy();
      return;
    }
    // A cookie the route staged before it failed is not sent: the game does not move on while the visitor is told
    // to reload.
    res.removeHeader('Set-Cookie');
    res.status(status ?? 500).json({ error: status ? 'The request could not be read.' : 'Something went wrong. Reload to try again.' });
  });
  return app;
}
