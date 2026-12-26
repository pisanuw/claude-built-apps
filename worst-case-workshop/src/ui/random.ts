/** The page's random source for "Shuffle" (AC-8): `crypto.getRandomValues`, a number in [0, 1). */
import type { Random } from '../core/arrangements';

export const cryptoRandom: Random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
