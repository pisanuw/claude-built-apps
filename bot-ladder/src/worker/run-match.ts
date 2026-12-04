/**
 * What the match worker does with one request, without the worker around it
 * (so a test can call it in Node with the Node interpreter).
 */
import { houseBot } from '../core/house/index.ts';
import { playMatch } from '../core/match.ts';
import type { BotModule, QuickJSFactory } from '../core/sandbox.ts';
import type { RunAnswer, RunRequest, RunResult } from './protocol.ts';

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
    post({ type: 'failed', message: `The sandbox could not run the match: ${e instanceof Error ? e.message : String(e)}` });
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
    });
    if (out.kind === 'load-error') return { type: 'load-error', side: out.side === 0 ? 'a' : 'b', status: out.status, error: out.error };
    return { type: 'replay', replay: out.replay };
  } catch (e) {
    return { type: 'failed', message: `The sandbox could not run the match: ${e instanceof Error ? e.message : String(e)}` };
  }
}
