/**
 * The words of each state (SPEC section 4, "The words of each state"; AC-72
 * reads them from this one file, which the page also uses). Milestones 1 and
 * 2 use the workspace's, the results', the canvas's, the draft's and the
 * saved or kept bricks'; the rest arrive with their screens.
 */
export const STATES = {
  workspace: {
    empty: 'Pick a sample, open a file or draw a shape to start.',
    loading: 'Reading the file...',
    unchanged: 'Your current model is unchanged.',
  },
  results: {
    empty: 'No bricks yet. Press Make bricks.',
    loading: 'Making bricks...',
    error: 'The bricks could not be made. Your model is unchanged.',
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
} as const;

/** "Made 148 bricks." */
export function madeText(count: number, fmt: (n: number) => string): string {
  return `Made ${fmt(count)} ${count === 1 ? 'brick' : 'bricks'}.`;
}

/** After a sample is picked (AC-81): "Arch: made 10 bricks." (one brick: "made 1 brick."). */
export function pickedText(name: string, count: number, fmt: (n: number) => string): string {
  return `${name}: made ${fmt(count)} ${count === 1 ? 'brick' : 'bricks'}.`;
}
