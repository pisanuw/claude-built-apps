/**
 * The game's own events (AC-39), sent through the deploy's analytics script (`hw-events.js`, which defines
 * `window.hintwise.track`; docs/platform.md, "First-party analytics"). Each carries props only from `case` (a case's
 * id, or "own" for a friend's notebook) and `perfect` (true or false): never a line, a word, a link's code or anything a
 * player typed. Without the script (development, tests, an app built without the deploy) nothing is sent. An event
 * made before the script has run is kept until it has (see `early`).
 */
export type GameEvent = 'case_opened' | 'retrained' | 'solved' | 'shared' | 'link_made' | 'link_opened';

export interface EventProps {
  case: string;
  perfect?: boolean;
}

/** The id a case's events carry: its two digits, or "own" for a notebook from a link or the make page. */
export const caseProp = (id: string | undefined) => (id !== undefined && /^\d{2}$/.test(id) ? id : 'own');

type Props = Record<string, string | boolean>;
type Tracker = { hintwise?: { track?: (name: string, props?: Props) => void } };

const trackerOf = (win: Window | null | undefined) => (win as (Window & Tracker) | null | undefined)?.hintwise?.track;

function send(t: (name: string, props?: Props) => void, name: GameEvent, props: Props): void {
  try {
    t(name, props);
  } catch {
    // Counting a visit must never break the game.
  }
}

/**
 * Events made while the page loads, before the tracker exists, per window (R6.1-1). The deploy adds its script as
 * `<script defer>` before `</head>`, after the page's module script, and the two run in document order once the page
 * is parsed: so the page draws its first route, and sends that route's `case_opened` or `link_opened`, before
 * `window.hintwise.track` is defined. Every deferred script has run by `DOMContentLoaded`, so what was made before is
 * handed on then, once and in order (or at `load`, if the page heard of it later); once the document has loaded,
 * nothing is kept: a page without the script sends nothing, as before.
 */
const early = new WeakMap<Window, [GameEvent, Props][]>();

function hold(win: Window, name: GameEvent, props: Props): void {
  let held = early.get(win);
  if (!held) {
    held = [];
    early.set(win, held);
    const release = () => {
      const list = early.get(win);
      early.delete(win);
      const t = trackerOf(win);
      if (list && typeof t === 'function') for (const [n, p] of list) send(t, n, p);
    };
    win.document.addEventListener('DOMContentLoaded', release, { once: true });
    win.addEventListener('load', release, { once: true });
  }
  held.push([name, props]);
}

export function track(win: Window | null | undefined, name: GameEvent, props: EventProps): void {
  const sent: Props = { case: caseProp(props.case) };
  if (props.perfect !== undefined) sent.perfect = props.perfect;
  const t = trackerOf(win);
  if (typeof t === 'function') return send(t, name, sent);
  if (win?.document && win.document.readyState !== 'complete') hold(win, name, sent);
}
