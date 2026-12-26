/**
 * The four modes that are chunks of their own (AC-79, src/ui/lazy.ts) are loaded before each test file, so the page's
 * screens draw in the same turn as their route, as before milestone 6. `test/lazy.test.ts` tests the first load.
 */
import { preloadModes } from '../src/ui/lazy';

await preloadModes();
