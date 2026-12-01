/**
 * What the match worker does with one request, without the worker around it
 * (so a test can call it in Node with the Node interpreter).
 */
import { houseBot } from '../core/house/index.ts';
import { playMatch } from '../core/match.ts';
import type { QuickJSFactory } from '../core/sandbox.ts';
import type { RunAnswer, RunRequest, RunResult } from './protocol.ts';

/** The visitor's bot as named in replays. */
export const YOUR_BOT = 'Your bot';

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
