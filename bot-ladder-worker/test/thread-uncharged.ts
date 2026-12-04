/**
 * AC-97's test build (CR-13): the runner's thread with one charge turned off, a text's characters (`charsPerStep`),
 * so a built-in route that no charge sees exists, and AC-46 (iii) is shown to hold for it. Never shipped.
 */
import { LIMITS } from '../../bot-ladder/src/core/index.ts';

(LIMITS.nativeFuel as { charsPerStep: number }).charsPerStep = 1e15;
await import('../src/thread.ts');
