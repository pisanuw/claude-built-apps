/**
 * Vibration and the screen wake lock (AC-29). Both are optional on a device: when one is missing, or refuses, the
 * round goes on and the page shows nothing about it.
 */
export const VIBRATE = { correct: 40, pass: [25, 60, 25], end: 300 } as const;

export interface NavigatorLike {
  vibrate?: (pattern: number | number[]) => boolean;
  wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void>; released?: boolean }> };
}

export interface Haptics {
  setOn(on: boolean): void;
  correct(): void;
  pass(): void;
  end(): void;
}

export function createHaptics(nav: NavigatorLike, on: boolean): Haptics {
  let enabled = on;
  const buzz = (p: number | readonly number[]) => {
    if (!enabled || typeof nav.vibrate !== 'function') return;
    try {
      nav.vibrate.call(nav, typeof p === 'number' ? p : [...p]);
    } catch {
      /* ignored */
    }
  };
  return {
    setOn(v) {
      enabled = v;
    },
    correct: () => buzz(VIBRATE.correct),
    pass: () => buzz(VIBRATE.pass),
    end: () => buzz(VIBRATE.end),
  };
}

export interface WakeLock {
  /** Asks for the lock (again); a second call while it is held does nothing. */
  request(): void;
  release(): void;
  readonly held: boolean;
}

export function createWakeLock(nav: NavigatorLike): WakeLock {
  let sentinel: { release(): Promise<void>; released?: boolean } | null = null;
  let wanted = false;
  let pending = false;
  const api = {
    request() {
      wanted = true;
      if (!nav.wakeLock || pending || (sentinel && !sentinel.released)) return;
      pending = true;
      let p: Promise<{ release(): Promise<void>; released?: boolean }>;
      try {
        p = nav.wakeLock.request('screen');
      } catch {
        pending = false;
        return;
      }
      p.then(
        (s) => {
          pending = false;
          // Released while the request was in flight: let it go at once.
          if (!wanted) void s.release().catch(() => undefined);
          else sentinel = s;
        },
        () => {
          pending = false;
        },
      );
    },
    release() {
      wanted = false;
      const s = sentinel;
      sentinel = null;
      if (s && !s.released) void s.release().catch(() => undefined);
    },
    get held() {
      return sentinel !== null && !sentinel.released;
    },
  };
  return api;
}
