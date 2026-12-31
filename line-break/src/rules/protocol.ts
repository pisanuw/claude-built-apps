/** The messages between the page and the rule's worker (src/rules/worker.ts, src/rules/runner.ts). */
import type { PenaltyLevel } from '../core/penalties';
import type { ParagraphResult } from './run';

export interface RunRequest {
  readonly type: 'run';
  readonly source: string;
  readonly paragraphs: readonly PenaltyLevel[];
  readonly limit: number;
}

export type WorkerMessage =
  /** The worker's script has loaded: its first message (R5.2-2). */
  | { readonly type: 'ready' }
  | { readonly type: 'syntax'; readonly line: number; readonly column: number; readonly message: string }
  | { readonly type: 'fault' }
  | { readonly type: 'start'; readonly index: number }
  | { readonly type: 'done'; readonly index: number; readonly result: ParagraphResult; readonly ms: number }
  | { readonly type: 'end' };
