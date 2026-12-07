import type { IncomingMessage, ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import type { HeavyLock } from './hub.js';

/**
 * Bot Ladder's mount, at /bot-ladder (Bot Ladder SPEC AC-40 to AC-48, AC-87). Its code is
 * `bot-ladder-worker/src/mount.ts`, TypeScript that Node runs itself, with the page's own `bot-ladder/src/core`
 * beside it; the hub loads it at start from the path in BOT_LADDER_MOUNT (set by backend-hub/Dockerfile) and does
 * not compile it. Without that variable, or when the mount cannot start, a stand-in answers health with
 * `sandbox: false` and the hub's other mounts run as before (AC-43).
 *
 * The mount gets the hub's lock for heavy jobs (hub.ts) and takes it for one match at a time (AC-87).
 */
export const BOT_LADDER_PREFIX = '/bot-ladder';
/** The mount's settings are the hub's env vars with this prefix, taken off (the hub's naming rule). */
export const BOT_LADDER_ENV_PREFIX = 'BOT_LADDER_';
/** The one origin the stand-in answers with CORS permission (AC-47); the mount reads its dev origin from its settings. */
export const BOT_LADDER_ORIGIN = 'https://bot-ladder.hintwise.org';

export interface BotLadderMount {
  handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
}

interface BotLadderModule {
  startBotLadder: (env: Record<string, string | undefined>, opts: { basePath: string; heavy: HeavyLock }) => Promise<BotLadderMount>;
}

/** `BOT_LADDER_DEV_ORIGIN` becomes `DEV_ORIGIN`, and so on; nothing else of the hub's env reaches the mount. */
export function botLadderEnv(env: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith(BOT_LADDER_ENV_PREFIX) && key.length > BOT_LADDER_ENV_PREFIX.length) out[key.slice(BOT_LADDER_ENV_PREFIX.length)] = value;
  }
  return out;
}

export type Importer = (url: string) => Promise<unknown>;

/** Starts the mount, or returns null (the stand-in is mounted then) and says why in one line. */
export async function loadBotLadder(
  env: NodeJS.ProcessEnv,
  heavy: HeavyLock,
  importer: Importer = (url) => import(url),
  warn: (line: string) => void = (line) => console.error(line),
): Promise<BotLadderMount | null> {
  const file = env[`${BOT_LADDER_ENV_PREFIX}MOUNT`];
  if (!file) return null;
  try {
    const mod = (await importer(pathToFileURL(file).href)) as Partial<BotLadderModule>;
    if (typeof mod.startBotLadder !== 'function') throw new Error('the module has no startBotLadder');
    return await mod.startBotLadder(botLadderEnv(env), { basePath: BOT_LADDER_PREFIX, heavy });
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    warn(`bot-ladder: the mount did not start (${err.name}: ${err.message.slice(0, 200)}); it answers sandbox: false`);
    return null;
  }
}

/** The mount when none runs: health 200 with `sandbox: false`, every other route 404, as the mount's own (AC-43, AC-44). */
export function botLadderStandIn(req: IncomingMessage, res: ServerResponse): void {
  const cors: Record<string, string> = req.headers.origin === BOT_LADDER_ORIGIN ? { 'access-control-allow-origin': BOT_LADDER_ORIGIN, vary: 'Origin' } : { vary: 'Origin' };
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors });
    res.end(JSON.stringify(body));
  };
  // An address that cannot be read (`//`) is answered 404, not thrown (Bot Ladder TR3b-1).
  let pathname: string | null = null;
  try {
    pathname = new URL(req.url ?? '/', 'http://hub').pathname;
  } catch {
    pathname = null;
  }
  if (pathname === '/api/health' && req.method === 'GET') return json(200, { ok: true, sandbox: false, checkedAt: null });
  json(404, { error: 'Not found.' });
}
