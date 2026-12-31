/**
 * The words of each state (SPEC section 4, "The words of each state"; AC-72
 * reads them from this one file, which the page also uses). Milestones 1 and
 * 2 use the workspace's, the results', the canvas's, the draft's and the
 * saved or kept bricks'; milestone 3 the steps' and the check's; milestone 4
 * the search's; milestone 5a "My models", Save, the actions on a saved
 * model, export, "Delete all my data", sharing switched off and a change of
 * person; milestone 5b the shared page, admin and "I built this".
 */
export const STATES = {
  /** The closed "Start from" button (AC-84 (d), CR-5): its words with nothing chosen; `startFromText` with a sample. */
  startFrom: {
    none: 'Start from: choose a shape',
  },
  workspace: {
    empty: 'Pick a sample, open a file or draw a shape to start.',
    loading: 'Reading the file...',
    unchanged: 'Your current model is unchanged.',
  },
  results: {
    empty: 'No bricks yet. Press Make bricks.',
    loading: 'Making bricks...',
    error: 'The bricks could not be made. Your model is unchanged.',
    /** Not in the spec's table: while "Add supports" works, before its result (m3's Suggestion 4). */
    supporting: 'Adding supports...',
  },
  canvas: {
    error: 'Your browser could not draw the model. The lists below still work.',
  },
  draft: {
    error: 'Your work is not kept in this browser.',
    /** Not in the spec's table: AC-29 says only that the page says so (D-29). */
    tooLarge: 'This model is too large to keep in this browser. It stays on the page until you leave.',
  },
  kept: {
    error: 'The saved bricks could not be read. Press Make bricks.',
  },
  steps: {
    empty: 'Make bricks first to see the steps.',
    error: 'This model has floating pieces. Add supports first.',
  },
  improve: {
    /** The results status while it runs, with no number: "Improving the layout... 40%" (`improvingText`) is the words under the bar, which move (R4.1-5). */
    running: 'Improving the layout...',
    /** Added to the words under the bar from "Cancel" until the search ends (R4.1-5). */
    stopping: 'Stopping...',
    error: 'The search could not run. Your layout is unchanged.',
    stopped: 'Stopped early. Kept the best layout found so far.',
    /** Not in the spec's table: the search found nothing better than the layout it was given (D-59). */
    none: 'No better layout was found. Your layout is unchanged.',
  },
  /** "My models" (AC-56). */
  models: {
    empty: 'No saved models yet. Make one and press Save.',
    loading: 'Loading your models...',
    error: 'Could not load your models. Try again.',
    /** Not in the spec's table: "My models" while nobody is signed in (D-71). */
    signedOut: 'Sign in to see your saved models.',
  },
  /** Save and Save as new (AC-55, AC-57). */
  save: {
    loading: 'Saving...',
    done: 'Saved',
    /** Not in the spec's table: the model changed while it was saving, so the row holds it as it was when Save was pressed (R5a.1-5). */
    earlier: 'Saved as it was when you pressed Save. Press Save again to keep what is shown now.',
    error: 'Could not save. Your model is still here. Try again.',
    signIn: 'Sign in to save this model.',
    /** Not in the spec's table: the row it was opened from was deleted elsewhere, so Save makes a new one next (D-70). */
    gone: 'This model is no longer in your account. Press Save to save it as a new model.',
    /** Not in the spec's table: the name box's rule (AC-20). */
    badName: 'A name has 1 to 60 characters, and no line breaks or tabs.',
  },
  /** Rename, Delete, Share, Stop sharing in "My models" (the list is unchanged on an error). */
  modelAction: {
    loading: 'Working...',
    rename: 'Could not rename. Try again.',
    delete: 'Could not delete. Try again.',
    share: 'Could not share. Try again.',
    unshare: 'Could not stop sharing. Try again.',
    /** Not in the spec's table: "Open" on a row, and the row's voxels unreadable or the row gone (D-71). */
    open: 'Could not open this model. Try again.',
    unreadable: 'This model could not be read.',
  },
  exportData: {
    loading: 'Preparing your file...',
    error: 'Could not export your data. Try again.',
  },
  deleteAll: {
    loading: 'Deleting...',
    error: 'Could not delete your data. Nothing was removed. Try again.',
  },
  sharing: {
    blocked: 'Sharing is switched off for your account.',
  },
  person: {
    closed: 'You signed out, so your saved model was closed.',
  },
  /** A shared model, `#/s/<code>` (AC-60, AC-61). */
  shared: {
    empty: 'This link does not match a shared model. It may have been removed.',
    loading: 'Loading the model...',
    error: 'Could not load this model. Try again.',
    unreadable: 'This model could not be read.',
  },
  /** Admin, `#/admin` (AC-65). */
  admin: {
    empty: 'Nobody has signed in yet.',
    loading: 'Loading people...',
    error: 'Could not load the list. Try again.',
    notAdmin: 'This page is for HintWise admins.',
    actionLoading: 'Working...',
    actionError: 'Could not change sharing. Try again.',
    confirm: 'This stops every link this person has shared, and stops them sharing until you allow it again.',
    /** Not in the spec's table: shares while there are none (D-84). */
    noShares: 'No shared models.',
  },
} as const;

/** A save that answers after the page moved to another model (M5a-O2): "Saved "Castle"." */
export function savedNamedText(name: string): string {
  return `Saved "${name}".`;
}

/**
 * A save that fails after the page moved to another model (R5b.1-1), named as the success is: with the way back when
 * Undo or Redo still holds the model, else the name alone (after "Start over").
 */
export function saveFailedText(name: string, back: 'undo' | 'redo' | null): string {
  const words = `Could not save "${name}".`;
  return back === null ? words : `${words} ${back === 'undo' ? 'Undo' : 'Redo'} to get it back and try again.`;
}

/** After "I built this" (AC-62). */
export const BUILT_THANKS = 'Thank you. Counted.';

/** After "Delete all my data" (AC-64): "Removed 3 models and 1 share." */
export function removedText(models: number, shares: number): string {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  return `Removed ${n(models, 'model', 'models')} and ${n(shares, 'share', 'shares')}.`;
}

/** After "Open" in "My models": "Castle: opened 148 bricks. Holds together." (or "Castle: opened, no bricks."). */
export function openedText(name: string, count: number | null, fmt: (n: number) => string, verdict?: string): string {
  if (count === null) return `${name}: opened, no bricks.`;
  return `${name}: opened ${fmt(count)} ${count === 1 ? 'brick' : 'bricks'}.${verdict ? ` ${verdict}.` : ''}`;
}

/** "Improving the layout... 40%" (AC-49). */
export function improvingText(percent: number): string {
  return `Improving the layout... ${percent}%`;
}

/** "Bricks 148 to 131. Stacked seams 37 to 12. Verdict: Holds together." (AC-50). */
export function changeText(before: { bricks: number; seams: number }, after: { bricks: number; seams: number; verdict: string }, fmt: (n: number) => string): string {
  return `Bricks ${fmt(before.bricks)} to ${fmt(after.bricks)}. Stacked seams ${fmt(before.seams)} to ${fmt(after.seams)}. Verdict: ${after.verdict}.`;
}

/** The check's words (AC-36, AC-42, AC-44). */
export const CHECK = {
  /** AC-44's disclosure, exactly; also in the README (AC-73) and on the shared page (AC-60). */
  disclosure: 'It checks how the bricks connect, stud to stud. It does not know weight, how hard studs grip, or glue. Treat it as a guide, not a guarantee.',
  disclosureTitle: 'What this checks',
  nothingFlagged: 'Nothing is floating, hanging or weak.',
  /** Above the download buttons when something floats (AC-42). */
  falls: 'This model has floating pieces and will fall.',
  addSupports: 'Add supports',
  /** After "Add supports" replaced a layout that "Improve the layout" made (AC-37, M4). */
  fromScratch: 'The bricks were made again from scratch.',
  show: 'Show',
} as const;

/** The copy button with no model (R2.1-9). */
export const NOTHING_TO_COPY = 'There is no model to copy.';

/** The verdict after a sentence, from M3 (AC-70, AC-81): " Holds together.". */
const withVerdict = (verdict?: string) => (verdict ? ` ${verdict}.` : '');

/** "Made 148 bricks. Holds together." */
export function madeText(count: number, fmt: (n: number) => string, verdict?: string): string {
  return `Made ${fmt(count)} ${count === 1 ? 'brick' : 'bricks'}.${withVerdict(verdict)}`;
}

/** The closed "Start from" button with a sample chosen (AC-84 (d)): "Start from: Arch". */
export function startFromText(name: string): string {
  return `Start from: ${name}`;
}

/** After a sample is picked (AC-81): "Arch: made 10 bricks. Holds together." (one brick: "made 1 brick."). */
export function pickedText(name: string, count: number, fmt: (n: number) => string, verdict?: string): string {
  return `${name}: made ${fmt(count)} ${count === 1 ? 'brick' : 'bricks'}.${withVerdict(verdict)}`;
}

/** A side's cells counted from 1, as the page counts them (D-27): "3" or "3 to 5". */
const span = (from: number, size: number) => (size === 1 ? `${from + 1}` : `${from + 1} to ${from + size}`);

/** "Floating: layer 4, x 3 to 5, y 2, 1x3" (AC-36; layers and cells counted from 1). */
export function flagText(label: string, f: { layer: number; x: number; y: number; w: number; d: number; kind: string }): string {
  return `${label}: layer ${f.layer + 1}, x ${span(f.x, f.w)}, y ${span(f.y, f.d)}, ${f.kind}`;
}
