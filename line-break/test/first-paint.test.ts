/**
 * AC-75's request order (src/lib/first-paint.ts): the Data API's requests wait for the first screen's paint, once,
 * or for the wait to run out; the sign-in's own requests never wait.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('../src/lib/first-paint');
let m: Mod;
beforeEach(async () => {
  vi.resetModules();
  m = await import('../src/lib/first-paint');
});
afterEach(() => vi.useRealTimers());

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('the first screen and the account’s requests', () => {
  it('holds a /rest/v1/ request until the frame after the first screen, then lets every request through at once', async () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const f = m.afterFirstScreen(async (input) => {
      sent.push(String(input));
      return new Response('[]');
    });
    void f('https://auth.hintwise.org/rest/v1/progress?select=*');
    void f('https://auth.hintwise.org/auth/v1/token?grant_type=refresh_token');
    await flush();
    // The sign-in's request went; the data request waits.
    expect(sent).toEqual(['https://auth.hintwise.org/auth/v1/token?grant_type=refresh_token']);
    // A browser without largest-paint entries: the frame after the next.
    const frames: FrameRequestCallback[] = [];
    m.screenDrawn({ requestAnimationFrame: (cb) => (frames.push(cb), frames.length) });
    await flush();
    expect(sent).toHaveLength(1);
    // The painting frame: still held.
    frames.shift()?.(0);
    vi.advanceTimersByTime(0);
    await flush();
    expect(sent).toHaveLength(1);
    // The frame after it.
    frames.shift()?.(16);
    vi.advanceTimersByTime(0);
    await flush();
    expect(sent).toEqual(['https://auth.hintwise.org/auth/v1/token?grant_type=refresh_token', 'https://auth.hintwise.org/rest/v1/progress?select=*']);
    expect(m.firstScreenPainted()).toBe(true);
    // Later requests are not held, a URL or a Request alike.
    void f(new URL('https://auth.hintwise.org/rest/v1/rules'));
    void f(new Request('https://auth.hintwise.org/rest/v1/rpc/touch_person', { method: 'POST' }));
    await flush();
    expect(sent).toHaveLength(4);
  });

  /** A PerformanceObserver that the test feeds largest-paint entries to. */
  function observer() {
    const seen: { cb: (list: { getEntries: () => { startTime: number }[] }) => void; off: boolean }[] = [];
    class PO {
      static supportedEntryTypes = ['largest-contentful-paint'];
      private me: (typeof seen)[number];
      constructor(cb: (typeof seen)[number]['cb']) {
        this.me = { cb, off: false };
        seen.push(this.me);
      }
      observe() {}
      disconnect() {
        this.me.off = true;
      }
    }
    const paint = (startTime: number) => {
      for (const o of seen) if (!o.off) o.cb({ getEntries: () => [{ startTime }] });
    };
    return { PO: PO as unknown as typeof PerformanceObserver, paint, seen };
  }

  it('in Chromium, opens at the first largest paint at or after the draw, not at an earlier one', async () => {
    vi.useFakeTimers();
    const o = observer();
    let now = 100;
    m.screenDrawn({ PerformanceObserver: o.PO, performance: { now: () => now } });
    o.paint(60); // the static first screen, painted before the draw
    vi.advanceTimersByTime(0);
    expect(m.firstScreenPainted()).toBe(false);
    now = 150;
    o.paint(130); // the drawn screen's largest paint
    vi.advanceTimersByTime(0);
    expect(m.firstScreenPainted()).toBe(true);
    expect(o.seen.every((x) => x.off)).toBe(true);
  });

  it('in Chromium, opens after SCREEN_PAINT_WAIT_MS when no larger paint comes', async () => {
    vi.useFakeTimers();
    const o = observer();
    m.screenDrawn({ PerformanceObserver: o.PO, performance: { now: () => 100 } });
    vi.advanceTimersByTime(m.SCREEN_PAINT_WAIT_MS - 1);
    expect(m.firstScreenPainted()).toBe(false);
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(1);
    expect(m.firstScreenPainted()).toBe(true);
  });

  it('R7.1-5: without largest-paint entries and with frames that never come (a hidden tab), opens after SCREEN_PAINT_WAIT_MS', () => {
    vi.useFakeTimers();
    m.screenDrawn({ requestAnimationFrame: () => 1 });
    vi.advanceTimersByTime(m.SCREEN_PAINT_WAIT_MS - 1);
    expect(m.firstScreenPainted()).toBe(false);
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(1);
    expect(m.firstScreenPainted()).toBe(true);
  });

  it('lets a held request go after the wait when no screen is drawn', async () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const f = m.afterFirstScreen(async (input) => {
      sent.push(String(input));
      return new Response('[]');
    }, 500);
    void f('https://auth.hintwise.org/rest/v1/rpc/ensure_profile');
    await flush();
    vi.advanceTimersByTime(499);
    await flush();
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    await flush();
    expect(sent).toHaveLength(1);
    // The wait ran out: the gate is open, so a later request is not held for another wait (review).
    expect(m.firstScreenPainted()).toBe(true);
    void f('https://auth.hintwise.org/rest/v1/progress?select=*');
    await flush();
    expect(sent).toHaveLength(2);
  });

  it('opens at once with no frames to wait for, and a second screenDrawn changes nothing', async () => {
    vi.useFakeTimers();
    m.screenDrawn(null);
    vi.advanceTimersByTime(0);
    expect(m.firstScreenPainted()).toBe(true);
    m.screenDrawn(null);
    expect(m.FIRST_SCREEN_WAIT_MS).toBe(3000);
  });
});
