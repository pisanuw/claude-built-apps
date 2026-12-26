/**
 * About (`#/about`; SPEC section 4, screen 4). Milestone 1 has "What is stored" with the milestone 1 rows of
 * section 5's "Personal data" table, word for word (AC-16); "How it counts" and the spoiler come in milestone 2.
 */
import { el } from './dom';
import { PRIVACY_M1, type PrivacyRow } from './privacy';
import { ABOUT_TITLE, BACK_TO_WORKSHOP, WHAT_IS_STORED } from './states';

export function mountAbout(main: HTMLElement, rows: PrivacyRow[] = PRIVACY_M1): void {
  main.replaceChildren(
    el('h2', {}, ABOUT_TITLE),
    el(
      'section',
      { class: 'stored', 'aria-labelledby': 'what-is-stored' },
      el('h3', { id: 'what-is-stored' }, WHAT_IS_STORED),
      ...rows.map((row) => el('div', { class: 'stored-row' }, el('h4', {}, row.name), el('ul', {}, ...row.sentences.map((s) => el('li', {}, s))))),
    ),
    el('nav', { class: 'more', 'aria-label': 'More' }, el('a', { href: '#/' }, BACK_TO_WORKSHOP)),
  );
}
