/**
 * The About page, `#/about` (D-124, D-125): who it is for, how a season works, the library grouped by level, a puzzle of
 * your own, what is good to know and what the app does not do; and the short introduction on the signed-out home, which
 * links to it. The words are src/core/messages.ts's ABOUT; the puzzles, their count, levels, blurbs and concepts come
 * from the library registry (src/engine), and the numbers from limits.json, so the page cannot drift from the code.
 * The About page needs no person and no network, like the privacy page.
 */
import limits from '../core/limits.json' with { type: 'json' };
import { ABOUT } from '../core/messages';
import { LIBRARY, type LibraryPuzzle } from '../engine';
import { h } from './dom';

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];

/** A small count in words at the start of a sentence ("Six"), the digits beyond twelve. */
export function countWord(n: number): string {
  return WORDS[n] ?? String(n);
}

/** "loops, comparing neighbours and windows". */
export function listWords(items: readonly string[]): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (all, k: string) => (k in values ? String(values[k]) : all));

function section(id: string, heading: string, ...body: (Node | null)[]): HTMLElement {
  return h('section', { class: 'intro', 'aria-labelledby': id }, h('h2', { id }, heading), ...body);
}

function puzzleItem(p: LibraryPuzzle): HTMLElement {
  return h('li', {}, h('strong', {}, p.title), `: ${p.blurb} `, h('span', { class: 'practises' }, `${ABOUT.practises} ${listWords(p.concepts)}.`));
}

/** The About page's sections, in reading order, each a region named by its h2. */
export function aboutSections(library: readonly LibraryPuzzle[] = LIBRARY): HTMLElement[] {
  const levels = [...new Set(library.map((p) => p.level))].sort((a, b) => a - b);
  const byLevel = levels.flatMap((level) => {
    const id = `intro-level-${level}`;
    return [h('h3', { id }, ABOUT.levels[level].heading), h('p', {}, ABOUT.levels[level].suits), h('ul', { class: 'intro-puzzles', 'aria-labelledby': id }, ...library.filter((p) => p.level === level).map(puzzleItem))];
  });
  const days = { days: limits.retentionDaysDefault, min: limits.retentionDaysMin, max: limits.retentionDaysMax };
  return [
    section('intro-for', ABOUT.forHeading, h('ul', {}, h('li', {}, ABOUT.forOrganisers), h('li', {}, ABOUT.forPlayers))),
    section('intro-steps', ABOUT.stepsHeading, h('ol', {}, ...ABOUT.steps.map((s) => h('li', {}, fill(s, { warmUp: limits.warmUpDays }))))),
    section('intro-library', ABOUT.libraryHeading, h('p', {}, fill(ABOUT.libraryLead, { count: countWord(library.length) })), ...byLevel),
    section('intro-own', ABOUT.ownHeading, h('p', {}, fill(ABOUT.own, { pairs: limits.uploadPairsMax }))),
    section('intro-good', ABOUT.goodHeading, h('ul', {}, ...ABOUT.good.map((s) => h('li', {}, fill(s, days))))),
    section('intro-limits', ABOUT.limitsHeading, h('ul', {}, ...ABOUT.limits.map((s) => h('li', {}, s)))),
  ];
}

/** The About page's nodes: its h1, the promise, the sections and the way back. */
export function aboutPage(promise: string, library: readonly LibraryPuzzle[] = LIBRARY): HTMLElement[] {
  return [h('h1', { id: 'about-heading' }, ABOUT.title), h('p', { class: 'promise' }, promise), ...aboutSections(library), h('p', {}, h('a', { href: '#/' }, ABOUT.back))];
}

/** The signed-out home's short introduction: three lines and the link to the About page. */
export function shortIntro(library: readonly LibraryPuzzle[] = LIBRARY): HTMLElement {
  const count = countWord(library.length);
  return h(
    'section',
    { class: 'intro', 'aria-labelledby': 'intro-short' },
    h('h2', { id: 'intro-short' }, ABOUT.shortHeading),
    h('ul', {}, ...ABOUT.short.map((s) => h('li', {}, fill(s, { count })))),
    h('p', {}, h('a', { href: '#/about', id: 'about-link' }, ABOUT.moreLink)),
  );
}
