/** Messages between the page and the match worker. */
import type { BotError, LoadFailure } from '../core/sandbox.ts';
import type { Replay } from '../core/replay.ts';

export interface RunRequest {
  type: 'run';
  mapId: string;
  seed: number;
  /** The visitor's bot plays side A. */
  source: string;
  /** The house bot's key for side B. */
  opponent: string;
}

export type RunAnswer =
  /** The interpreter is downloaded and compiled; sent before either bot's source is loaded. */
  | { type: 'ready' }
  | { type: 'progress'; tick: number }
  | { type: 'replay'; replay: Replay }
  | { type: 'load-error'; side: 'a' | 'b'; status: LoadFailure['status']; error: BotError }
  | { type: 'failed'; message: string };

export type RunResult = Exclude<RunAnswer, { type: 'progress' } | { type: 'ready' }>;
