/**
 * The game's four events (AC-39), sent through the platform's first-party `hw-events.js`, which the deploy adds to the
 * page (docs/new-app-guide.md, Analytics, option A). Its visit counts carry no cookie and no id kept in the browser.
 *
 * - `pattern_run`: the pattern's length and the verdict;
 * - `goal_solved`: the goal's id (G1 to G6);
 * - `why_shown`: no props;
 * - `link_copied`: `kind`, `pattern` or `challenge`.
 *
 * No prop holds a pattern, a seed, a name or an email: the props are built from these types only. `hw-events.js` sends
 * nothing under Global Privacy Control, Do Not Track or an automated browser, and the page works without it.
 */
import type { GoalId } from '../core/goals';
import type { Verdict } from '../core/verdict';

declare global {
  interface HintwiseGlobal {
    track?: (name: string, props?: Record<string, string | number | boolean>) => void;
  }
}

export type GameEvent =
  | { name: 'pattern_run'; props: { length: number; verdict: Verdict } }
  | { name: 'goal_solved'; props: { goal: GoalId } }
  | { name: 'why_shown'; props?: undefined }
  | { name: 'link_copied'; props: { kind: 'pattern' | 'challenge' } };

type Send = (name: string, props?: Record<string, string | number | boolean>) => void;

/** Events made before the deploy's analytics script has run (L-1, D-82), at most this many. */
export const WAITING_MAX = 20;
const waiting: GameEvent[] = [];
let hooked = false;

function deliver(send: Send, event: GameEvent): void {
  try {
    if (event.props) send(event.name, { ...event.props });
    else send(event.name);
  } catch {
    /* counting never breaks the game */
  }
}

/**
 * Sends one event through the deploy's script (L-1, D-82, as Tangle to Untie's D-77 and Nobody Said That's D-89). The
 * deploy adds `hw-events.js` as a deferred tag after Vite's module script, so the page draws a link's first run (its
 * `pattern_run`, and `why_shown` when the reveal opens) before `window.hintwise.track` exists. An event made then
 * waits, in order (at most 20), and goes once the document has been parsed (`DOMContentLoaded`, which follows every
 * deferred script) or, at the latest, on `load`. With no tracker by `load` (a build without the deploy's script) the
 * waiting events are dropped, and once the page has loaded nothing waits. A failure of the script is silent.
 */
export function track(event: GameEvent): void {
  try {
    const win = globalThis.window;
    if (!win) return;
    const send = win.hintwise?.track;
    if (send) {
      // Whatever still waits goes first, so an event made after the script has run, but before DOMContentLoaded,
      // never overtakes the first draw's (RL1.1-2).
      for (const e of waiting.splice(0)) deliver(send, e);
      return deliver(send, event);
    }
    if (win.document.readyState === 'complete') return;
    if (waiting.length < WAITING_MAX) waiting.push(event.props ? { ...event, props: { ...event.props } } as GameEvent : event);
    if (hooked) return;
    hooked = true;
    const flush = (last: boolean) => {
      const t = win.hintwise?.track;
      if (!t && !last) return;
      for (const e of waiting.splice(0)) if (t) deliver(t, e);
      win.document.removeEventListener('DOMContentLoaded', early);
      win.removeEventListener('load', late);
      hooked = false;
    };
    const early = () => flush(false);
    const late = () => flush(true);
    win.document.addEventListener('DOMContentLoaded', early);
    win.addEventListener('load', late);
  } catch {
    /* counting never breaks the game */
  }
}
