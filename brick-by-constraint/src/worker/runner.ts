/**
 * The search as the Web Worker runs it (AC-49): `progressEvery` moves at a
 * time, a progress message after each run, then a pause in which a "cancel"
 * message can arrive; on "cancel" it sends the best layout found so far. Its
 * result does not depend on where it pauses: the moves are the same, in the
 * same order (AC-47). Kept apart from the worker's own file so Node tests run
 * it.
 */
import { Search } from '../core/improve';
import { LIMITS } from '../core/limits';
import type { Model } from '../core/model';
import { brickText, readBrickText } from '../core/tiling';
import type { FromWorker, ToWorker } from './protocol';

export interface Runner {
  onMessage(msg: ToWorker): Promise<void>;
}

/**
 * `post` sends a message to the page; `pause` lets the worker read its
 * messages between runs of moves.
 */
export function createRunner(post: (m: FromWorker) => void, pause: () => Promise<void>, every: number = LIMITS.progressEvery): Runner {
  let cancelled = false;
  return {
    async onMessage(msg: ToWorker): Promise<void> {
      if (msg.type === 'cancel') {
        cancelled = true;
        return;
      }
      if (msg.type !== 'start') return;
      let search: Search;
      try {
        const model: Model = { w: msg.w, d: msg.d, h: msg.h, cells: msg.cells };
        if (!(msg.cells instanceof Uint8Array) || msg.cells.length !== msg.w * msg.d * msg.h) throw new RangeError('cells');
        const read = readBrickText(msg.bricks, model);
        if (!read.ok) throw new RangeError('bricks');
        search = new Search(model, read.bricks, msg.seed, msg.effort);
      } catch {
        post({ type: 'error' });
        return;
      }
      try {
        post({ type: 'progress', done: 0, total: search.total });
        while (!search.finished()) {
          search.step(every);
          post({ type: 'progress', done: search.moves(), total: search.total });
          if (search.finished()) break;
          await pause();
          if (cancelled) break;
        }
        const r = search.result();
        post({ type: 'done', bricks: brickText(r.bricks), stopped: r.stopped, start: r.start, best: r.best, moves: r.moves, total: r.total });
      } catch {
        post({ type: 'error' });
      }
    },
  };
}
