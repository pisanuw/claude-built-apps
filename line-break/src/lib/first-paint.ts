/**
 * The account's data requests wait for the first screen (AC-75). With a stored session the sign-in state is known
 * without the network, and in the same task the page draws its first screen and starts its account calls (the
 * template's `ensure_profile`, `touch_person`, the progress and the rule). On a real phone those calls do not delay
 * the paint, but Lighthouse's simulation of a slow phone and network counts every request started before the largest
 * paint as something that paint waited for, and put a signed-in level's at about 2.9 s (observed: 0.15 s). So the Data
 * API's requests (`/rest/v1/`) start once the first screen's largest paint has been shown (the app calls
 * `screenDrawn`), or after FIRST_SCREEN_WAIT_MS at the latest; the sign-in's own requests (`/auth/v1/`, a token refresh) never wait.
 */
export const FIRST_SCREEN_WAIT_MS = 3_000;

let opened = false;
let open: () => void = () => undefined;
const painted = new Promise<void>((resolve) => {
  open = () => {
    opened = true;
    resolve();
  };
});

/** At most this long after the screen is drawn, when the browser reports no largest paint of it. */
export const SCREEN_PAINT_WAIT_MS = 400;

type Win = { readonly requestAnimationFrame?: Window['requestAnimationFrame']; readonly PerformanceObserver?: typeof PerformanceObserver; readonly performance?: Pick<Performance, 'now'> };

/**
 * The app drew its first screen: requests may start once its largest paint has been shown. Where the browser reports
 * largest paints (Chromium), that is the first one at or after the draw; elsewhere, or when none comes (a screen no
 * larger than what was painted before), the frame after the next or SCREEN_PAINT_WAIT_MS, whichever is first. (A
 * callback of the painting frame runs before its paint is shown, so it is not enough.)
 */
export function screenDrawn(win: Win | null = typeof window === 'undefined' ? null : window): void {
  if (opened) return;
  let gone = false;
  const go = () => {
    if (gone) return;
    gone = true;
    setTimeout(open, 0);
  };
  const PO = win?.PerformanceObserver;
  if (PO && PO.supportedEntryTypes?.includes('largest-contentful-paint') && win?.performance) {
    const drawnAt = win.performance.now();
    const po = new PO((list) => {
      if (list.getEntries().some((e) => e.startTime >= drawnAt)) {
        po.disconnect();
        go();
      }
    });
    po.observe({ type: 'largest-contentful-paint', buffered: true });
    setTimeout(() => {
      po.disconnect();
      go();
    }, SCREEN_PAINT_WAIT_MS);
  } else if (win?.requestAnimationFrame) {
    const raf = win.requestAnimationFrame.bind(win);
    raf(() => raf(go));
    // Frames do not run in a hidden tab: the bound still holds there (R7.1-5).
    setTimeout(go, SCREEN_PAINT_WAIT_MS);
  } else go();
}

/** Whether the first screen has been painted, or a held request's wait ran out. */
export const firstScreenPainted = (): boolean => opened;

/** `fetch` for the Supabase client: a Data API request waits for the first screen's paint, once. */
export function afterFirstScreen(f: typeof fetch, waitMs = FIRST_SCREEN_WAIT_MS): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    // The wait running out opens the gate too, so the requests after it are not held again (review).
    if (!opened && url.includes('/rest/v1/')) await Promise.race([painted, new Promise<void>((r) => setTimeout(r, waitMs))]).then(() => open());
    return f(input, init);
  };
}
