/**
 * The game's own events (AC-39), sent through the deploy's analytics script (`hw-events.js`, which defines
 * `window.hintwise.track`; docs/platform.md, "First-party analytics"). Each carries props only from `case` (a case's
 * id, or "own" for a friend's notebook) and `perfect` (true or false): never a line, a word, a link's code or anything a
 * player typed. Without the script (development, tests, an app built without the deploy) nothing is sent.
 */
export type GameEvent = 'case_opened' | 'retrained' | 'solved' | 'shared' | 'link_made' | 'link_opened';

export interface EventProps {
  case: string;
  perfect?: boolean;
}

/** The id a case's events carry: its two digits, or "own" for a notebook from a link or the make page. */
export const caseProp = (id: string | undefined) => (id !== undefined && /^\d{2}$/.test(id) ? id : 'own');

type Tracker = { hintwise?: { track?: (name: string, props?: Record<string, string | boolean>) => void } };

export function track(win: Window | null | undefined, name: GameEvent, props: EventProps): void {
  const t = (win as (Window & Tracker) | null | undefined)?.hintwise?.track;
  if (typeof t !== 'function') return;
  const sent: Record<string, string | boolean> = { case: caseProp(props.case) };
  if (props.perfect !== undefined) sent.perfect = props.perfect;
  try {
    t(name, sent);
  } catch {
    // Counting a visit must never break the game.
  }
}
