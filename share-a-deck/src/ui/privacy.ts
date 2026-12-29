/** The privacy page (`#/privacy`, AC-81): static text from src/core/messages.ts, drawn at once. */
import { MESSAGES, PRIVACY } from '../core/messages';
import { el } from './dom';

export function privacyScreen(): HTMLElement {
  return el(
    'section',
    { class: 'privacy' },
    el('h1', { tabindex: '-1' }, PRIVACY.heading),
    el('p', {}, PRIVACY.intro),
    ...PRIVACY.sections.flatMap((s) => [el('h2', {}, s.heading), ...s.lines.map((l) => el('p', {}, l))]),
    el('p', { class: 'link-row' }, el('a', { href: '#/data', class: 'button' }, MESSAGES.dataHeading), ' ', el('a', { href: '#/', class: 'button' }, MESSAGES.backToDecks)),
  );
}
