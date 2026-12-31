/**
 * The page's app events, sent through the platform's first-party `hw-events.js`, which the deploy adds to the page
 * (docs/platform.md, "First-party analytics"). AC-75 lists every event the app may send; milestone 3 sends
 * `print_opened` with its `format` (AC-45). No property ever holds a share code, a title, a card, a topic, a name, an
 * email or a key: each is built from a fixed word.
 */
export type AppEvent = 'deck_started' | 'round_finished' | 'deck_made' | 'deck_saved' | 'deck_shared' | 'print_opened' | 'report_sent';
export type EventProps = Record<string, string>;
export type Track = (name: AppEvent, props?: EventProps) => void;

declare global {
  interface HintwiseGlobal {
    track?: (name: string, props?: EventProps) => void;
  }
}

/** Sends through `window.hintwise.track` when the deploy's script is on the page; otherwise nothing. */
export function pageTrack(win: Window): Track {
  return (name, props) => {
    try {
      win.hintwise?.track?.(name, props);
    } catch {
      /* analytics never breaks the page */
    }
  };
}
