/**
 * What the match worker does with one request, without the worker around it
 * (so a test can call it in Node with the Node interpreter).
 */
import { dropSentence, SIDE_NAMES, type DropReason, type Side } from '../core/engine.ts';
import { houseBot } from '../core/house/index.ts';
import { playMatch } from '../core/match.ts';
import { resimulate, type Replay } from '../core/replay.ts';
import { HOST_STACK_ERROR, type BotModule, type QuickJSFactory } from '../core/sandbox.ts';
import type { PracticeDrops, RunAnswer, RunRequest, RunResult } from './protocol.ts';

/** At most this many dropped commands a player a match are carried (AC-96: 100, apart from the 200 log lines). */
export const DROPS_PER_MATCH = 100;

const word = (v: unknown) => (typeof v === 'string' ? v.slice(0, 20) : typeof v === 'number' || typeof v === 'boolean' || v === null ? String(v) : typeof v);

/** A raw command in a bot writer's words: "train brute", "move to 1, 1", "attack 12" (AC-96's line). */
export function commandText(raw: unknown): string {
  if (!Array.isArray(raw) || typeof raw[0] !== 'string') return 'a command that is not a list with a name';
  const [name, , a, b, c] = raw as unknown[];
  switch (name) {
    case 'train':
      return `train ${word(a)}`;
    case 'move':
    case 'attackMove':
      return `${name} to ${word(a)}, ${word(b)}`;
    case 'attack':
      return `attack ${word(a)}`;
    case 'mine':
      return `mine node ${word(a)}`;
    case 'build':
      return `build ${word(a)} at ${word(b)}, ${word(c)}`;
    default:
      return word(name);
  }
}

/** The drops of one match, kept as the engine gave them, then put into words with the state of each one's tick. */
class DropLog {
  private readonly kept: [number, Side, unknown, DropReason][] = [];
  private readonly count: [number, number] = [0, 0];

  add(tick: number, side: Side, raw: unknown, reason: DropReason): void {
    if (reason === 'superseded' || reason === 'unchanged') return;
    if (this.count[side]++ < DROPS_PER_MATCH) this.kept.push([tick, side, raw, reason]);
  }

  words(replay: Replay): PracticeDrops {
    const cut: [boolean, boolean] = [this.count[0] > DROPS_PER_MATCH, this.count[1] > DROPS_PER_MATCH];
    if (this.kept.length === 0) return { list: [], cut };
    const sim = resimulate(replay);
    if (!sim.ok) return { list: [], cut };
    return {
      list: this.kept.map(([tick, side, raw, reason]) => ({ tick, side: SIDE_NAMES[side], command: commandText(raw), reason: dropSentence(reason, raw, { state: sim.states.at(tick), side }) as string })),
      cut,
    };
  }
}

/**
 * A finished match with its drops in words. Should putting them into words ever throw, the match is kept and the
 * drops are left out, as for a page that did not ask (R6b.1-5 (4)): a drop list is never worth a lost match.
 */
function withDrops(replay: Replay, drops: DropLog): RunResult {
  try {
    return { type: 'replay', replay, drops: drops.words(replay) };
  } catch {
    return { type: 'replay', replay };
  }
}

/**
 * AC-92 (CR-29): a bot whose call ran out of the browser's own stack forfeits as out of memory in the replay's result,
 * as on the hub. The practice replay's error list gets that tick's line with the sandbox's words, so the console names
 * the recursion and the result line can say so (src/ui/app.ts, hostStackForfeit), in a saved replay too. Only a match
 * where it happened changes; every other answer is byte for byte as before.
 */
export function withHostStack(replay: Replay, sides: [boolean, boolean]): Replay {
  if (!sides[0] && !sides[1]) return replay;
  const lines = ([0, 1] as const).filter((s) => sides[s]).map((s): [number, 'a' | 'b', string, null] => [replay.result.ticks, SIDE_NAMES[s], HOST_STACK_ERROR, null]);
  return { ...replay, errors: [...(replay.errors ?? []), ...lines] };
}

/**
 * The interpreter's `.wasm` could not be fetched at all: the network failed, not the server (Manager's minor (f) of
 * m6b). The browser's own words ("Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed")
 * say nothing to a bot writer, so the page says what the slow download's limit says, and Run works again.
 */
export class InterpreterDownloadError extends Error {
  constructor() {
    super('The interpreter could not be downloaded.');
    this.name = 'InterpreterDownloadError';
  }
}

/**
 * Fetches and compiles the interpreter's `.wasm`. A network failure, before the answer (`fetch()` rejects) or while its
 * body arrives (`arrayBuffer()` rejects: a connection cut part-way, R7.1-2), is an InterpreterDownloadError; an HTTP
 * error keeps its status in the words, and a body that is not WebAssembly keeps the compiler's error.
 */
export async function downloadInterpreter(url: string, fetchFn: (url: string) => Promise<Pick<Response, 'ok' | 'status' | 'arrayBuffer'>> = fetch): Promise<WebAssembly.Module> {
  let r: Pick<Response, 'ok' | 'status' | 'arrayBuffer'>;
  try {
    r = await fetchFn(url);
  } catch {
    throw new InterpreterDownloadError();
  }
  if (!r.ok) throw new Error(`The interpreter could not be loaded (HTTP ${r.status}).`);
  let body: ArrayBuffer;
  try {
    body = await r.arrayBuffer();
  } catch {
    throw new InterpreterDownloadError();
  }
  return WebAssembly.compile(body);
}

/** The words for InterpreterDownloadError, beside the slow download's (src/ui/runner.ts LOAD_TEXT). */
export const DOWNLOAD_FAILED_TEXT = 'The match could not start: the program that runs bots could not be downloaded. Check your connection and press Run again.';

/** The visitor's bot as named in replays. */
export const YOUR_BOT = 'Your bot';

/**
 * The worker's whole answer to one request: 'ready' once the interpreter is downloaded and compiled and the
 * first bot's module is made (which loads the interpreter's two script chunks), before either bot's source runs
 * (the page's watchdog starts there, R1.2-1, R1.3-2), then the match, which uses that module first. If the
 * interpreter or that module cannot be had, no 'ready' is sent and the answer is the failure in plain words; no
 * second try is made, so a match never runs without 'ready' (R1.F1-4 (3)).
 */
export async function handleRun(ready: () => Promise<unknown>, newModule: QuickJSFactory, req: RunRequest, post: (a: RunAnswer) => void): Promise<void> {
  let first: BotModule | null;
  try {
    await ready();
    first = await newModule();
  } catch (e) {
    post({ type: 'failed', message: e instanceof InterpreterDownloadError ? DOWNLOAD_FAILED_TEXT : `The sandbox could not run the match: ${e instanceof Error ? e.message : String(e)}` });
    return;
  }
  post({ type: 'ready' });
  const factory: QuickJSFactory = () => {
    const m = first;
    first = null;
    return m ? Promise.resolve(m) : newModule();
  };
  post(await runRequest(factory, req, post));
}

export async function runRequest(newModule: QuickJSFactory, req: RunRequest, post: (a: RunAnswer) => void = () => {}): Promise<RunResult> {
  const opponent = houseBot(req.opponent);
  if (!opponent) return { type: 'failed', message: 'That opponent does not exist.' };
  const drops = req.drops ? new DropLog() : null;
  const hostStack: [boolean, boolean] = [false, false];
  try {
    const out = await playMatch(newModule, {
      mapId: req.mapId,
      seed: req.seed,
      a: { name: YOUR_BOT, source: req.source, house: null },
      b: { name: opponent.name, source: opponent.source, house: opponent.key },
      keepLogs: true,
      onTick: (tick) => {
        if (tick % 100 === 0) post({ type: 'progress', tick });
      },
      onCall: (side, r) => {
        if (r.status === 'memory' && r.error?.message === HOST_STACK_ERROR) hostStack[side] = true;
      },
      ...(drops ? { onDrop: (tick: number, side: Side, raw: unknown, reason: DropReason) => drops.add(tick, side, raw, reason) } : {}),
    });
    if (out.kind === 'load-error') return { type: 'load-error', side: out.side === 0 ? 'a' : 'b', status: out.status, error: out.error };
    const replay = withHostStack(out.replay, hostStack);
    return drops ? withDrops(replay, drops) : { type: 'replay', replay };
  } catch (e) {
    return { type: 'failed', message: `The sandbox could not run the match: ${e instanceof Error ? e.message : String(e)}` };
  }
}
