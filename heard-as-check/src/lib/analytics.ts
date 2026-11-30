/**
 * The page's two app events (AC-76), sent through the platform's first-party
 * `hw-events.js`, which the deploy adds to the page (docs/new-app-guide.md,
 * Analytics, option A; scripts/site-analytics.mjs). Nothing else on the page
 * sends anything about a visit.
 *
 * - `check_done`, after a signed-in person's own check: the verdict (one of
 *   AC-52's six strings) and the counts of file faults and reading
 *   differences that count against the file (viewer quirks left out).
 * - `ci_key_created`, after an API key is made, with no props.
 *
 * No prop holds a file name, a document name, transcript text, a key label or
 * a key: the props are built here from the verdict and two numbers only.
 * `hw-events.js` sends no path but the page's own (`/`), and sends nothing
 * under Global Privacy Control, Do Not Track or an automated browser.
 */
import { VERDICTS, counted, type Verdict } from '../core/verdict';
import type { ResultObject } from '../core/report';

export type EventProps = Record<string, string | number | boolean>;
export type Track = (name: 'check_done' | 'ci_key_created', props?: EventProps) => void;

declare global {
  interface HintwiseGlobal {
    track?: (name: string, props?: EventProps, value?: number) => void;
  }
}

/** Sends through `window.hintwise.track` when the deploy's script is there; otherwise nothing. */
export const pageTrack: Track = (name, props) => {
  try {
    globalThis.window?.hintwise?.track?.(name, props);
  } catch {
    /* analytics never breaks the page */
  }
};

/** `check_done`'s props: the verdict and two counts, nothing taken from the file or its text. */
export function checkDoneProps(result: Pick<ResultObject, 'verdict' | 'faults'>): EventProps {
  const verdict: Verdict = (VERDICTS as readonly string[]).includes(result.verdict) ? (result.verdict as Verdict) : VERDICTS[5];
  const faults = counted(result.faults);
  return {
    verdict,
    file_faults: faults.filter((f) => f.kind === 'file').length,
    reading_differences: faults.filter((f) => f.kind === 'reading').length,
  };
}
