/**
 * The messages between the page and the search's Web Worker (AC-49). The
 * model goes as its cells and the tiling as its canonical brick text, so
 * the worker checks what it is given as any reader does (`readBrickText`).
 */
import type { Effort } from '../core/improve';
import type { Score } from '../core/score';

export interface StartMessage {
  readonly type: 'start';
  readonly w: number;
  readonly d: number;
  readonly h: number;
  readonly cells: Uint8Array;
  /** The canonical brick text of the layout to start from. */
  readonly bricks: string;
  readonly seed: number;
  readonly effort: Effort;
}

export interface CancelMessage {
  readonly type: 'cancel';
}

export type ToWorker = StartMessage | CancelMessage;

export interface ProgressMessage {
  readonly type: 'progress';
  readonly done: number;
  readonly total: number;
}

export interface DoneMessage {
  readonly type: 'done';
  /** The best layout found, as canonical brick text. */
  readonly bricks: string;
  /** True when "Cancel" stopped it before its planned moves. */
  readonly stopped: boolean;
  readonly start: Score;
  readonly best: Score;
  readonly moves: number;
  readonly total: number;
}

export interface ErrorMessage {
  readonly type: 'error';
}

export type FromWorker = ProgressMessage | DoneMessage | ErrorMessage;
