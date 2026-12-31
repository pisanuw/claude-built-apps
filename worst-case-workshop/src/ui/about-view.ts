/**
 * About (`#/about`; SPEC section 4, screen 4): who the app is for (AC-43, launch), "How it counts" and the closed
 * spoiler (AC-23, milestone 2), then "What is stored" with the rows of section 5's "Personal data" table, word for word
 * (AC-16 the milestone 1 rows, AC-33 the milestone 5 rows), and after them the paragraph under that table (AC-33, CR-3).
 */
import { el } from './dom';
import { PRIVACY_M1, PRIVACY_M5, PRIVACY_SIGN_IN, type PrivacyRow } from './privacy';
import { ABOUT_FOR_WHOM, ABOUT_TITLE, BACK_TO_WORKSHOP, HOW_IT_COUNTS, SPOILER, WHAT_IS_STORED, NAV_MORE } from './states';

export interface AboutOptions {
  /** "Show an arrangement that does it": loads the organ pipe into the workshop and goes there. */
  showMax(): void;
  /** The spoiler was opened (AC-40's `spoiler_opened`, which the page counts once a page load). */
  spoilerOpened?: () => void;
  rows?: PrivacyRow[];
}

export function mountAbout(main: HTMLElement, options: AboutOptions): void {
  const rows = options.rows ?? [...PRIVACY_M1, ...PRIVACY_M5];
  const show = el('button', { type: 'button' }, SPOILER.button);
  show.addEventListener('click', () => options.showMax());
  const spoiler = el(
    'details',
    { class: 'spoiler', id: 'spoiler' },
    el('summary', {}, SPOILER.title),
    ...SPOILER.argument.map((p) => el('p', {}, p)),
    el('p', { class: 'sum' }, SPOILER.sum),
    el('p', {}, SPOILER.check),
    el('p', {}, show),
  );
  spoiler.addEventListener('toggle', () => {
    if (spoiler.open) options.spoilerOpened?.();
  });
  main.replaceChildren(
    el('h2', {}, ABOUT_TITLE),
    el('p', { class: 'for-whom' }, ABOUT_FOR_WHOM),
    el(
      'section',
      { class: 'counts', 'aria-labelledby': 'how-it-counts' },
      el('h3', { id: 'how-it-counts' }, HOW_IT_COUNTS.title),
      el('p', {}, HOW_IT_COUNTS.intro),
      el('ol', {}, ...HOW_IT_COUNTS.steps.map((step) => el('li', {}, step))),
      el('p', {}, HOW_IT_COUNTS.comparison),
      el('p', {}, HOW_IT_COUNTS.textbooks),
      el('p', {}, HOW_IT_COUNTS.citation),
      spoiler,
    ),
    el(
      'section',
      { class: 'stored', 'aria-labelledby': 'what-is-stored' },
      el('h3', { id: 'what-is-stored' }, WHAT_IS_STORED),
      ...rows.map((row) => el('div', { class: 'stored-row' }, el('h4', {}, row.name), el('ul', {}, ...row.sentences.map((s) => el('li', {}, s))))),
      el('p', { class: 'stored-sign-in' }, PRIVACY_SIGN_IN),
    ),
    el('nav', { class: 'more', 'aria-label': NAV_MORE }, el('a', { href: '#/' }, BACK_TO_WORKSHOP)),
  );
}
