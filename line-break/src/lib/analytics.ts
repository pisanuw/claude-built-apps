/**
 * The game's own events for the platform's cookieless analytics (AC-36): `window.hintwise.track`, added by the deploy.
 * Only level and world ids and whether a setting was optimal; never anything the player typed.
 *
 * The deploy puts its `<script defer src="/hw-events.js">` after the app's module script, and the two run in that
 * order, so the app draws its first screen, and asks for that screen's event, before the tracker exists. A level opened
 * as the first page of a visit lost its `level_start` that way (live acceptance, 2026-12-30; D-194). So an event asked
 * for before the tracker exists waits here, and goes when the tracker appears: at DOMContentLoaded (a deferred tag has
 * run by then) or at the window's load (an async one). An event is claimed, marked as sent in the caller's storage,
 * only at the moment a tracker is there to take it; one that no tracker took is never marked, so a later visit may
 * still send it. A page that finished loading with no tracker (blocked, or never added) sends nothing and keeps
 * nothing waiting.
 */
export type EventName = 'level_start' | 'level_solved' | 'world_done';
export type Props = Record<string, string | number | boolean>;

/** At most this many events wait for the tracker (each event key once): a page that never gets one holds no more. */
export const WAIT_LIMIT = 16;

export interface PageEvents {
  /**
   * Hands one event to the tracker. `claim` is called only when a tracker is there, just before it is handed over;
   * it marks the event as sent and says whether it was fresh (false: already sent, or no longer this person's, and
   * nothing is sent). Before the tracker exists, the event waits (one per `key`).
   */
  readonly send: (key: string, name: EventName, props: Props, claim: () => boolean) => void;
  /** How many events are waiting for the tracker. */
  readonly waiting: () => number;
}

interface Waiting {
  readonly key: string;
  readonly name: EventName;
  readonly props: Props;
  readonly claim: () => boolean;
}

type Tracker = { track?: unknown };

export function pageEvents(win: Window = window): PageEvents {
  const queue: Waiting[] = [];
  let listening = false;

  const tracker = (): Tracker | null => {
    try {
      const t = (win as unknown as { hintwise?: Tracker }).hintwise;
      return t && typeof t.track === 'function' ? t : null;
    } catch {
      return null;
    }
  };

  const hand = (t: Tracker, w: Waiting): void => {
    try {
      if (w.claim()) (t.track as (n: string, p: Props) => void).call(t, w.name, w.props);
    } catch {
      // Analytics never breaks the game.
    }
  };

  const flush = (): void => {
    const t = tracker();
    if (t) for (const w of queue.splice(0)) hand(t, w);
  };

  // The page has loaded: a tracker that is not here now is not coming. Nothing that waited is marked.
  const settle = (): void => {
    flush();
    queue.length = 0;
  };

  const listen = (): void => {
    if (listening) return;
    listening = true;
    win.document.addEventListener('DOMContentLoaded', flush, { once: true });
    win.addEventListener('load', settle, { once: true });
  };

  const loaded = (): boolean => win.document.readyState === 'complete';

  return {
    send: (key, name, props, claim) => {
      const w: Waiting = { key, name, props, claim };
      const t = tracker();
      if (t) {
        flush(); // anything that waited goes first, in the order it was asked for
        hand(t, w);
        return;
      }
      if (loaded()) return;
      if (queue.length >= WAIT_LIMIT || queue.some((q) => q.key === key)) return;
      queue.push(w);
      listen();
    },
    waiting: () => queue.length,
  };
}
