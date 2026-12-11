/**
 * The words of each state (SPEC section 4, "The words of each state"; AC-72
 * reads them from this one file, which the page also uses). Milestone 1 uses
 * the workspace's, the results' and the canvas's; the rest arrive with their
 * screens.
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
} as const;

/** "Made 148 bricks." */
export function madeText(count: number, fmt: (n: number) => string): string {
  return `Made ${fmt(count)} ${count === 1 ? 'brick' : 'bricks'}.`;
}
