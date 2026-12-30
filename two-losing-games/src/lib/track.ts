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

/** Sends one event when the deploy's script is there; otherwise, or if it throws, nothing. */
export function track(event: GameEvent): void {
  try {
    const send = globalThis.window?.hintwise?.track;
    if (!send) return;
    if (event.props) send(event.name, { ...event.props });
    else send(event.name);
  } catch {
    /* counting never breaks the game */
  }
}
