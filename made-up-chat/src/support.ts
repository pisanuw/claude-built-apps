// The oldest browsers the picture can be drawn in (R1.1-6). The renderer needs the canvas's roundRect (Safari 16,
// Chrome 99, Firefox 112) and Intl.Segmenter for the reactions (Firefox 125). Without them the page says so instead
// of showing an editor whose picture stays blank.

export const TOO_OLD =
  'This browser is too old to draw the picture. Made-Up Chat needs Safari 16, Chrome 99 or Firefox 125, or a later version.';

interface Win {
  CanvasRenderingContext2D?: { prototype: object };
  Intl?: { Segmenter?: unknown };
}

/** The features this browser lacks, by name; empty when the app can run. */
export function missingFeatures(win: Win): string[] {
  const out: string[] = [];
  if (!win.CanvasRenderingContext2D || !('roundRect' in win.CanvasRenderingContext2D.prototype)) out.push('canvas roundRect');
  if (typeof win.Intl?.Segmenter !== 'function') out.push('Intl.Segmenter');
  return out;
}
