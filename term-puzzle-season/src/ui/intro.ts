/**
 * The signed-out home's introduction for a new visitor (owner, 20 December 2026; D-124): who it is for, how a season
 * works, the library grouped by level, a puzzle of your own, what is good to know and what the app does not do. The
 * words are src/core/messages.ts's INTRO; the puzzles, their count, levels, blurbs and concepts come from the library
 * registry (src/engine), and the numbers from limits.json, so the page cannot drift from the code. It has no control
 * and no link, so the keyboard's path through the signed-out home is unchanged (AC-52).
 */
import limits from '../core/limits.json' with { type: 'json' };
import { INTRO } from '../core/messages';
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
  return h('li', {}, h('strong', {}, p.title), `: ${p.blurb} `, h('span', { class: 'practises' }, `${INTRO.practises} ${listWords(p.concepts)}.`));
}

/** The introduction's sections, in reading order, each a region named by its heading. */
export function introSections(library: readonly LibraryPuzzle[] = LIBRARY): HTMLElement[] {
  const levels = [...new Set(library.map((p) => p.level))].sort((a, b) => a - b);
  const byLevel = levels.flatMap((level) => {
    const id = `intro-level-${level}`;
    return [h('h3', { id }, INTRO.levels[level].heading), h('p', {}, INTRO.levels[level].suits), h('ul', { class: 'intro-puzzles', 'aria-labelledby': id }, ...library.filter((p) => p.level === level).map(puzzleItem))];
  });
  const days = { days: limits.retentionDaysDefault, min: limits.retentionDaysMin, max: limits.retentionDaysMax };
  return [
    section('intro-for', INTRO.forHeading, h('ul', {}, h('li', {}, INTRO.forOrganisers), h('li', {}, INTRO.forPlayers))),
    section('intro-steps', INTRO.stepsHeading, h('ol', {}, ...INTRO.steps.map((s) => h('li', {}, fill(s, { warmUp: limits.warmUpDays }))))),
    section('intro-library', INTRO.libraryHeading, h('p', {}, fill(INTRO.libraryLead, { count: countWord(library.length) })), ...byLevel),
    section('intro-own', INTRO.ownHeading, h('p', {}, fill(INTRO.own, { pairs: limits.uploadPairsMax }))),
    section('intro-good', INTRO.goodHeading, h('ul', {}, ...INTRO.good.map((s) => h('li', {}, fill(s, days))))),
    section('intro-limits', INTRO.limitsHeading, h('ul', {}, ...INTRO.limits.map((s) => h('li', {}, s)))),
  ];
}
