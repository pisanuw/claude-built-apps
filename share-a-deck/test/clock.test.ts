/** AC-4: the round's clock is the limit minus the elapsed time on a monotonic clock, pauses, and ends exactly once. */
import { describe, expect, it } from 'vitest';
import { RoundTimer } from '../src/core/clock';

const fakeClock = () => {
  let t = 1000;
  return { now: () => t, advance: (ms: number) => void (t += ms) };
};

describe('AC-4 the round timer', () => {
  it('shows the limit minus the elapsed time, however late or often the tick fires', () => {
    const c = fakeClock();
    const timer = new RoundTimer(60_000, c.now);
    timer.start();
    c.advance(10_400);
    expect(timer.leftSeconds()).toBe(50);
    // Two ticks at once, then one late tick: the time shown follows the clock alone.
    expect(timer.leftSeconds()).toBe(50);
    c.advance(7_000);
    expect(timer.leftMs()).toBe(42_600);
    expect(timer.leftSeconds()).toBe(43);
  });

  it('a pause stops the count until it starts again', () => {
    const c = fakeClock();
    const timer = new RoundTimer(60_000, c.now);
    timer.start();
    c.advance(5_000);
    timer.pause();
    expect(timer.running).toBe(false);
    c.advance(100_000);
    expect(timer.leftMs()).toBe(55_000);
    timer.pause();
    timer.start();
    timer.start();
    c.advance(1_000);
    expect(timer.leftMs()).toBe(54_000);
    expect(timer.elapsedMs()).toBe(6_000);
  });

  it('ends exactly once at 0, and a clock that goes back counts nothing', () => {
    const c = fakeClock();
    const timer = new RoundTimer(60_000, c.now);
    timer.start();
    c.advance(59_999);
    expect(timer.checkEnd()).toBe(false);
    c.advance(1);
    expect(timer.checkEnd()).toBe(true);
    expect(timer.checkEnd()).toBe(false);
    c.advance(5_000);
    expect(timer.checkEnd()).toBe(false);
    expect(timer.ended).toBe(true);
    expect(timer.leftMs()).toBe(0);
    timer.start();
    expect(timer.running).toBe(false);
    const back = new RoundTimer(1_000, c.now);
    back.start();
    c.advance(-500);
    expect(back.leftMs()).toBe(1_000);
    back.stop();
    expect(back.ended).toBe(true);
  });
});
