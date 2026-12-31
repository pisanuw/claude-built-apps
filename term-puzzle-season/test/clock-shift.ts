/**
 * The test process's clock, moved (review R5.1-4). The stand-in database's now() follows JavaScript's Date (PGlite
 * reads it), so moving Date moves the database too. Not with TPS_PG_URL: a real Postgres keeps its own clock.
 *
 * - `TPS_CLOCK_AT=<ISO time> npm test` runs the suite as at that time (vitest.config.ts loads this file then). A test's
 *   fixed calendar date is a timer: run, for example, TPS_CLOCK_AT=2027-03-13T20:00:00Z before accepting one.
 * - `pinClock(iso)` sets a test file's clock to `iso` once, so the dates written in that file (a schedule around a
 *   change of the clocks, a puzzle that has not opened yet) stay as written whenever it runs. The clock still moves
 *   forward from there in real time, so waits and timeouts behave as before.
 */
type Clock = DateConstructor & { readonly __real?: DateConstructor };
const g = globalThis as unknown as { Date: Clock };
const Real: DateConstructor = g.Date.__real ?? g.Date;

/** Replaces Date by one that runs `offset` milliseconds from the real clock. */
function shiftBy(offset: number): void {
  class Shifted extends Real {
    static readonly __real = Real;
    constructor(...args: unknown[]) {
      if (args.length === 0) super(Real.now() + offset);
      else super(...(args as [number]));
    }
    static override now() {
      return Real.now() + offset;
    }
  }
  g.Date = Shifted as unknown as Clock;
}

/** This file's clock reads `iso` now, and runs on from there (see above). */
export function pinClock(iso: string): void {
  shiftBy(Real.parse(iso) - Real.now());
}

const at = typeof process !== 'undefined' ? process.env.TPS_CLOCK_AT : undefined;
if (at) shiftBy(Real.parse(at) - Real.now());
