/**
 * `#/about` (CR-11, AC-53): what the game is, who it is for, the daily five, chips, how the referee decides and its
 * honest limit, and what signing in is for, with a link to Privacy. Fixed text; nothing is stored or asked.
 */
import { ABOUT } from '../core/messages';
import { el } from './dom';
import { jarPicture, sizeFor } from './jar';

export function aboutScreen(): HTMLElement {
  return el(
    'section',
    { class: 'about', 'aria-labelledby': 'about-heading' },
    el('h2', { id: 'about-heading', tabindex: '-1' }, ABOUT.title),
    // The jar of the page's own example, "Start: red 13": a picture only.
    el('div', { class: 'about-jar jar-red' }, jarPicture(13n, sizeFor([13]))),
    ...ABOUT.parts.flatMap(([title, lines]) => [...(title ? [el('h3', {}, title)] : []), ...lines.map((l) => el('p', {}, l))]),
    el('p', { class: 'about-privacy' }, el('a', { href: '#/privacy' }, ABOUT.privacy[0]), ABOUT.privacy[1]),
  );
}
