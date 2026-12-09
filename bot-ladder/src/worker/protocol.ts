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
  /**
   * The page asks for the dropped commands (AC-95). Without it the answer is as it always was, byte for byte, which
   * the AC-42 hashes and the hub's runner hold it to.
   */
  drops?: boolean;
}

/** A command the engine dropped (AC-95): its tick, its player, the command in words and the plain reason. */
export interface PracticeDrop {
  tick: number;
  side: 'a' | 'b';
  command: string;
  reason: string;
}

/** Each player's first DROPS_PER_MATCH drops, and whether there were more (AC-96's cap). */
export interface PracticeDrops {
  list: PracticeDrop[];
  cut: [boolean, boolean];
}

export type RunAnswer =
  /** The interpreter is downloaded and compiled; sent before either bot's source is loaded. */
  | { type: 'ready' }
  | { type: 'progress'; tick: number }
  | { type: 'replay'; replay: Replay; drops?: PracticeDrops }
  | { type: 'load-error'; side: 'a' | 'b'; status: LoadFailure['status']; error: BotError }
  | { type: 'failed'; message: string };

export type RunResult = Exclude<RunAnswer, { type: 'progress' } | { type: 'ready' }>;
