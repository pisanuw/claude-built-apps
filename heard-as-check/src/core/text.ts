/**
 * The words every screen and report shares. Pure data: `src/core/` is the
 * engine's folder (no DOM), and the reports read the label from here too
 * (AC-33).
 */

export const APP_NAME = 'Heard-As Check';

/** The sentence every result carries (SPEC section 1, AC-33). */
export const SIMULATED_LABEL = 'Simulated from pdf.js in Chromium; evaluation, not certification.';

/** The promise, in one sentence (SPEC section 1). */
export const PROMISE =
  'See what a PDF viewer’s tagged layer hands to a screen reader from your tagged PDF, beside veraPDF’s verdict, so the faults a validator passes are caught before a listener hears them.';

/** The upload screen while no capture service answers for this page's payload version (AC-11, AC-13). */
export const NOT_AVAILABLE = 'The checker is not available yet.';

/** The note above the transcript (SPEC section 4, CR-4; AC-27). It blames no file. */
export const NO_TAG_TEXT_NOTE =
  'On this viewer pair no tag is heard with its text: headings, list items and table cells are announced first, and their words follow as plain text. This is how the viewer reads the file, not a fault in it.';

/** The upload box's empty state (SPEC section 4, Home). */
export const DROP_HERE = 'Drop a tagged PDF here (up to 10 MB).';

/** AC-35: at most this many transcript lines are shown. */
export const SHOWN_LINES = 5000;

/** "Transcript cut after 5000 lines of N." (AC-35). */
export function cutNote(total: number, shown = SHOWN_LINES): string | null {
  return total > shown ? `Transcript cut after ${shown} lines of ${total}.` : null;
}

/** The stage words of the Check screen (SPEC section 4; AC-36). */
export const STAGE_WORDS = {
  uploading: 'Uploading the file.',
  reading: 'Reading the file with pdf.js in Chromium.',
  validating: 'Validating the file with veraPDF.',
} as const;

/** What the live region says when the reading is shown (the verdict takes its place in milestone 5; D-67). */
export const READING_SHOWN = 'The check is done. The reading is shown below.';

/** AC-54's words (milestone 5 shows them on screen); the Markdown report says them now when veraPDF did not run (R3.1-7). */
export const VERAPDF_NOT_RUN = 'veraPDF could not run. The reading is shown without it.';

/** Section 4: the Example screen's error. */
export const EXAMPLE_FAILED = 'This example could not be shown.';

/** Section 4, Result: an expired session. */
export const SESSION_ENDED = 'Your session has ended. Sign in again; your result is still here.';

/** The mount's words the page also says itself (heard-as-check-worker/src/messages.ts). */
export const MOUNT_WORDS = {
  tooLargeUpload: 'This file is larger than 10 MB, the limit for one check.',
  interrupted: 'The check was interrupted. Try again.',
  unavailable: 'The checker is not available.',
  busy: 'The checker is busy, try again in a minute.',
  internal: 'The checker had an internal error. Try again.',
  cancelled: 'The check was cancelled.',
  network: 'The checker could not be reached. Check your connection and try again.',
} as const;

/** The upload limit (AC-17; D-4: binary MB, as the mount's). */
export const UPLOAD_BYTES = 10 * 1024 * 1024;

/** The Differences tab when nothing is found (SPEC section 4, Result: empty). */
export const NO_DIFFERENCES = 'No differences found. This does not mean a listener hears the file as intended: see Not covered.';
