// The short introduction on the main page, for a first-time visitor. The full
// story is on the About page (about.html); test/about.test.ts checks both.

export const ABOUT_HREF = 'about.html';
export const ABOUT_LABEL = 'About Poincaré Paint';

export const INTRO_SENTENCES: readonly string[] = [
  'A drawing toy for anyone curious about geometry, and a classroom demo of non-Euclidean geometry: whatever you draw in the disk is copied into every tile of a hyperbolic tiling, so a doodle becomes a pattern like M. C. Escher’s Circle Limit prints.',
  'It has 10 preset tilings (or any {p,q} you type), a freehand and a straight-line brush, and a tool that measures distances and the angles of a triangle.',
  'To start, draw in the disk; then use the Move tool, or Shift-drag, to slide the plane.',
  'No sign-in: it all runs in your browser and nothing is uploaded.',
];

/** The introduction block: the sentences, then the link to the About page. */
export function introBlock(doc: Document = document): HTMLElement {
  const p = doc.createElement('p');
  p.className = 'intro';
  p.textContent = INTRO_SENTENCES.join(' ') + ' ';
  const a = doc.createElement('a');
  a.href = ABOUT_HREF;
  a.textContent = ABOUT_LABEL;
  p.append(a);
  return p;
}
