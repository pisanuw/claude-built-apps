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
import { sweepIdle, type Emailer } from './email.js';

export interface AppDeps {
  store: ActivityStore;
  emailer: Emailer;
  cookieSecret: string;
  idleMs: number;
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

/** A 4xx status the body parser gave its error (a body too large, or not JSON), else null. */
function clientStatus(e: unknown): number | null {
  try {
    const status = (e as { status?: unknown } | null)?.status;
    return typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500 ? status : null;
  } catch {
    return null;
  }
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

  /** Record activity and opportunistically email anyone who has gone idle. */
  async function recordAndSweep(state: GameState): Promise<void> {
    deps.store.touch(state.id, state.streak, now());
    await sweepIdle(deps.store, deps.emailer, deps.idleMs, now());
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', email: deps.emailer.enabled });
  });

  app.get('/api/state', route(async (req, res) => {
    const current = decodeState(readCookie(req.headers.cookie), deps.cookieSecret);
    const state = ensureProblem(current ?? newGame(newId(), 'mult', rng), now(), rng);
    writeCookie(res, state);
    await recordAndSweep(state);
    res.json(viewState(state, now()));
  }));

  app.post('/api/answer', route(async (req, res) => {
    const current = decodeState(readCookie(req.headers.cookie), deps.cookieSecret);
    if (!current) {
      res.status(400).json({ error: 'No game in progress. Reload to start.' });
      return;
    }
    const answer = (req.body?.answer ?? '') as number | string;
    const result = applyAnswer(current, answer, now(), rng);
    writeCookie(res, result.state);
    await recordAndSweep(result.state);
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
    await recordAndSweep(state);
    res.json(viewState(state, now()));
  }));

  if (publicDir && fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  // Any error a route or the body parser passes on: a JSON answer and one log line with the error's kind only
  // (no message, URL or cookie, any of which can carry what a visitor sent). Express's own handler would log
  // the stack, message included.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    const status = clientStatus(err);
    if (status === null) log(`mult-streak: a request failed (${errorKind(err)})`);
    if (res.headersSent) {
      if (!res.writableEnded) res.destroy();
      return;
    }
    res.status(status ?? 500).json({ error: status ? 'The request could not be read.' : 'Something went wrong. Reload to try again.' });
  });
  return app;
}
