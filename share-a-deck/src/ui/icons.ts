/**
 * The two answer icons, drawn as inline SVG with no text, so a button's name stays its words ("Correct", "Pass") and
 * the colour is never the only signal (AC-31): each feedback shows its icon and its words too.
 */
const NS = 'http://www.w3.org/2000/svg';

function svg(d: string): SVGSVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', '1.2em');
  s.setAttribute('height', '1.2em');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  s.setAttribute('class', 'icon');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '3');
  p.setAttribute('stroke-linecap', 'round');
  p.setAttribute('stroke-linejoin', 'round');
  s.append(p);
  return s;
}

/** A tick mark. */
export const correctIcon = () => svg('M4 12.5l5 5L20 6.5');
/** An arrow that skips to the right. */
export const passIcon = () => svg('M4 12h14M13 6l6 6-6 6');
