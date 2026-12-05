/**
 * AC-97's test build inside the image (CR-13): the runner's thread with one charge turned off, a text's characters,
 * as test/thread-uncharged.ts does in the repository. Mounted with probe.ts; never in the image.
 */
import type * as Core from '../../../bot-ladder/src/core/index.ts';

const ROOT = process.env.BL_ROOT ?? '/app';
const core = (await import(`${ROOT}/bot-ladder/src/core/index.ts`)) as typeof Core;
(core.LIMITS.nativeFuel as { charsPerStep: number }).charsPerStep = 1e15;
await import(`${ROOT}/bot-ladder-worker/src/thread.ts`);
