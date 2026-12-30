/**
 * A level (AC-2 to AC-9, AC-13, AC-14, AC-36): the instruction, the paragraph editor with each line's cost, "Undo",
 * "Clear", "Move left", "Move right", the move counter and "Set it"; after "Set it", the reveal in the same screen.
 *
 * The editor is one tab stop: Left and Right move a cursor from word to word, Up and Down from row to row, Enter or
 * Space ends a line after the word. A tap on a word ends a line after it (or removes that break); a tap elsewhere in a
 * row takes the nearest word. A set line's end marker can be dragged to another word, and stops before the next break.
 *
 * World 3 (AC-57, AC-58): a word with hyphenation points is drawn as its parts with a small mark between them, and
 * every part is a stop of the cursor, a tap target and a place a marker can be dragged to; a line that ends at a
 * point is drawn with its hyphen. Each penalty term is a named amount in the line's margin and in its words, and the
 * level's numbers are under "Rules of this level"; the level that brings in a term says so in a note.
 */
import { clampMove, clear, moveBreak, newEditor, readiness, rowsOf, toggle, undo, wordInNextRow, type EditorState, type Row } from '../core/editor';
import { allowed, endPosition, gapBefore, isBadnessLine, isHyphenPoint, isPenalties, isPenaltyLine, isTypeset, lineText, linesOf, markOf, MARK_TEXT, score, wordAround, bareWord, type AnyLine, type Mark, type Scoring } from '../core/model';
import type { BadnessLine } from '../core/badness';
import type { Typeset } from '../core/model';
import { TERM_ORDER, type PenaltyLevel, type TermName } from '../core/penalties';
import { renderDpPanel } from './dp';
import { firstOf, openState, withFirst, withLevelState, withSetting, type FirstAnswer } from '../core/progress';
import { betterThan } from '../core/histogram';
import type { ApiResult, ClassFields, Histogram, PostAnswer } from '../lib/answers-api';
import { CLASS_TEXT, renderHistogram, TEXT as HIST, type HistogramView } from './histogram';
import type { ClassFirst, ClassNote } from '../lib/class-store';
import { fullnessOf, levelLink, type ShareFacts } from '../core/share';
import { renderShare } from './share';
import { nextLevel, solutionOf, WORLDS, type Level } from '../levels';
import type { Ctx } from './app';
import { h } from './dom';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A number as the page writes it: World 2's demerits run to millions, so they are grouped by thousands. */
export const numText = (n: number): string => n.toLocaleString('en-US');

/**
 * A line's state in words (AC-9, AC-44, AC-57): "3 characters short, cost 9", "2 characters over"; in World 2 "loose,
 * badness 41, demerits 2,601", "too loose", "overfull"; in World 3 each term after the demerits, then the line's total:
 * "loose, badness 41, demerits 2,601, plus hyphen 2,500, line total 5,101".
 */
export function stateWords(line: AnyLine): string {
  if (isBadnessLine(line)) return badnessWords(line);
  switch (line.state) {
    case 'short':
      return `${plural(line.slack, 'character')} short, cost ${line.cost}`;
    case 'exact':
      return 'exactly full, cost 0';
    case 'over':
      return `${plural(-line.slack, 'character')} over`;
    default:
      return 'the last line, free';
  }
}

/** The five terms' names: in words (the lines list, the live region, the rules) and short (the margin). */
export const TERM_NAMES: Readonly<Record<TermName, { readonly long: string; readonly short: string }>> = {
  hyphen: { long: 'hyphen', short: 'hyphen' },
  doubleHyphen: { long: 'two hyphens in a row', short: '2 hyphens' },
  finalHyphen: { long: 'hyphen before the last line', short: 'final hyphen' },
  fitness: { long: 'uneven neighbours', short: 'uneven' },
  shortLast: { long: 'short last line', short: 'short last' },
};

function badnessWords(line: BadnessLine): string {
  const base = badnessBase(line);
  if (!isPenaltyLine(line) || !allowed(line) || !line.terms.length) return base;
  return `${base}, ${line.terms.map((t) => `plus ${TERM_NAMES[t.term].long} ${numText(t.amount)}`).join(', ')}, line total ${numText(line.cost)}`;
}

function badnessBase(line: BadnessLine): string {
  switch (line.state) {
    case 'over':
      return 'overfull';
    case 'too_loose':
      return `too loose, badness ${numText(line.badness)}`;
    case 'too_tight':
      return `too tight, badness ${numText(line.badness)}`;
    case 'last':
      return `the last line, badness ${numText(line.badness)}, demerits ${numText(line.demerits)}`;
    default:
      return `${line.fitness}, badness ${numText(line.badness)}, demerits ${numText(line.demerits)}`;
  }
}

/** The margin beside a line: two short lines of text. */
function costCell(row: Row, scoring: Scoring): HTMLElement {
  const cell = h('div', { class: 'cost', 'aria-hidden': 'true' });
  const line = row.line;
  if (!line) {
    cell.append(h('span', { class: 'c1' }, ''));
    return cell;
  }
  if (isBadnessLine(line) && isTypeset(scoring)) return badnessCell(cell, line, scoring);
  if (line.state === 'over') cell.append(h('span', { class: 'c1 over' }, h('span', { class: 'over-icon' }, '✕'), ` ${-line.slack} over`), h('span', { class: 'c2' }, 'not allowed'));
  else if (line.state === 'last') cell.append(h('span', { class: 'c1' }, 'last line'), h('span', { class: 'c2' }, 'free'));
  else if (line.state === 'exact') cell.append(h('span', { class: 'c1' }, 'full'), h('span', { class: 'c2 n' }, '0'));
  else cell.append(h('span', { class: 'c1' }, `${line.slack} short`), h('span', { class: 'c2 n' }, String(line.cost)));
  return cell;
}

/**
 * Where a ratio sits on the gauge, from 0 (overfull, at the left) to 1 (far too loose, at the right); 0.5 is a line at
 * its natural width. The tolerance is marked where a line's badness reaches it on each side (AC-44).
 */
export function gaugeOf(level: Typeset, ratio: number): { at: number; tight: number; loose: number } {
  const rTol = Math.cbrt(level.tolerance / 100);
  const tightLimit = Math.min(1, rTol);
  const place = (r: number) => (r < 0 ? 0.5 + 0.45 * Math.max(r, -1) : 0.5 + (0.4 * Math.min(r, rTol * 1.25)) / rTol);
  return { at: place(ratio), tight: place(-tightLimit), loose: place(rTol) };
}

/** World 2's margin: a gauge from too tight to too loose with the tolerance marked, then the badness in figures. */
function badnessCell(cell: HTMLElement, line: BadnessLine, level: Typeset): HTMLElement {
  const g = gaugeOf(level, line.ratio);
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const bad = !allowed(line);
  // Placed through the CSSOM: the content security policy drops style attributes (R7.1-6).
  const mark = (cls: string, x: number) => {
    const m = h('span', { class: cls });
    m.style.left = pct(x);
    return m;
  };
  const gauge = h('span', { class: `gauge${bad ? ' gauge-bad' : ''}` }, mark('tol', g.tight), h('span', { class: 'mid' }), mark('tol', g.loose), mark('dot', g.at));
  let words: HTMLElement;
  if (line.state === 'over') words = h('span', { class: 'c2 over' }, h('span', { class: 'over-icon' }, '✕'), ' overfull');
  else if (line.state === 'too_loose') words = h('span', { class: 'c2 over' }, h('span', { class: 'over-icon' }, '✕'), ' too loose');
  else if (line.state === 'too_tight') words = h('span', { class: 'c2 over' }, h('span', { class: 'over-icon' }, '✕'), ' too tight');
  else words = h('span', { class: 'c2' }, 'b ', h('span', { class: 'n' }, numText(line.badness)));
  cell.classList.add('cost-badness');
  cell.append(h('span', { class: 'c1' }, gauge), words);
  // World 3: the line's demerits, then each term as its own named amount, then the line's total (AC-57).
  if (isPenaltyLine(line) && allowed(line)) {
    if (line.terms.length) {
      cell.append(h('span', { class: 'c3' }, 'd ', h('span', { class: 'n' }, numText(line.demerits))));
      for (const t of line.terms)
        cell.append(h('span', { class: 'c3 term', 'data-term': t.term, title: TERM_NAMES[t.term].long }, `+${numText(t.amount)} ${TERM_NAMES[t.term].short}`));
      cell.append(h('span', { class: 'c3 sum' }, '= ', h('span', { class: 'n' }, numText(line.cost))));
    } else cell.append(h('span', { class: 'c3' }, 'd ', h('span', { class: 'n' }, numText(line.cost))));
  }
  return cell;
}

/**
 * How far each space of a drawn line stretches (above 0) or shrinks, in font units: by the line's ratio (AC-43), so
 * an allowed line ends at the column's edge. An overfull line is drawn shrunk all the way; a line with no space, or
 * the rest still unset, at natural width.
 */
export function spaceAdjust(level: Typeset, line: AnyLine | undefined): number {
  if (!line || !isBadnessLine(line) || !Number.isFinite(line.ratio)) return 0;
  const r = line.state === 'over' ? -1 : line.ratio;
  return r < 0 ? r * level.glue.shrink : r * level.glue.stretch;
}

/**
 * One drawn row: the words (each a span with its index), the end marker of a set line, and the margin. An overfull
 * line wraps at the column's width rather than being cut, so every word and its end marker stay on the page
 * (R1a.1-2); each word that ends past the edge is marked `past` and hatched.
 */
export function rowEl(level: Level, row: Row, opts: { handles: boolean; diff?: boolean }): HTMLElement {
  const scoring = level.scoring;
  const over = row.line?.state === 'over';
  // World 2: a line too loose or too tight is not allowed either, though nothing of it crosses the edge.
  const bad = !over && !!row.line && !allowed(row.line);
  const el = h('div', { class: `row row-${row.kind}${over ? ' row-over' : ''}${bad ? ' row-bad' : ''}${opts.diff ? ' row-diff' : ''}` });
  const txt = h('div', { class: 'txt' });
  const handle = opts.handles && row.kind === 'set' && row.line;
  // Where each word ends, in the level's units, as drawn: a word that ends past the edge is hatched.
  const adjust = isTypeset(scoring) ? spaceAdjust(scoring, row.line) : 0;
  if (isTypeset(scoring) && adjust) txt.style.wordSpacing = `${(adjust / scoring.unitsPerEm).toFixed(5)}em`;
  // World 3: a line ending at a hyphenation point is drawn with its hyphen (its width is in the line's).
  const hyphen = !!row.line && row.kind === 'set' && isHyphenPoint(scoring, row.line.to);
  let end = 0;
  row.words.forEach((w, i) => {
    // Between two words a space; between two parts of a word (World 3) a small mark that takes no room.
    const point = i > 0 && isHyphenPoint(scoring, w);
    if (point) txt.append(h('span', { class: 'hp', 'aria-hidden': 'true' }));
    else if (i > 0) txt.append(' ');
    end += (i > 0 ? gapBefore(scoring, w) + (point ? 0 : adjust) : 0) + (isTypeset(scoring) ? scoring.widths[w] : scoring.lengths[w]);
    const lastOne = i === row.words.length - 1;
    const past = over && end + (lastOne && hyphen && isPenalties(scoring) ? scoring.hyphenWidth : 0) > scoring.width;
    // The hyphen is drawn inside the part's own span, so a tap on it is a tap on the part (a one-letter part is
    // narrower than the hyphen).
    const span = h('span', { class: `w${past ? ' past' : ''}`, 'data-i': String(w) }, scoring.words[w], ...(lastOne && hyphen ? [h('span', { class: 'hy', 'aria-hidden': 'true' }, '-')] : []));
    // The marker follows the line's last word with no break between them, so it never wraps away from it.
    if (handle && lastOne)
      txt.append(h('span', { class: 'tail' }, span, h('span', { class: 'end', 'data-k': String(row.line?.to), title: 'Drag to move this line break' })));
    else txt.append(span);
  });
  if (opts.diff) el.append(h('span', { class: 'diff-mark', 'aria-hidden': 'true' }, '≠'));
  el.append(txt, costCell(row, scoring));
  return el;
}

/** A width in font units as ems: "22.55". */
export const emText = (level: Typeset, units = level.width): string => String(Math.round((units / level.unitsPerEm) * 1000) / 1000);

/**
 * The column's size for the stylesheet: World 1 in characters (`--w`), World 2 in ems of IBM Plex Serif (`--wem`),
 * drawn with kerning and ligatures off so each word is as wide as its compiled width (AC-43).
 */
export function columnStyle(page: HTMLElement, editor: HTMLElement, scoring: Scoring): void {
  if (isTypeset(scoring)) {
    const wem = String(scoring.width / scoring.unitsPerEm);
    page.classList.add('page-serif');
    editor.classList.add('serif');
    if (isPenalties(scoring)) editor.classList.add('penalties');
    page.style.setProperty('--wem', wem);
    editor.style.setProperty('--wem', wem);
  } else {
    page.style.setProperty('--w', String(scoring.width));
    editor.style.setProperty('--w', String(scoring.width));
  }
}

/**
 * The instruction above a level. World 1: two sentences. World 2: what stretches and shrinks, and the tolerance; its
 * first level explains stretch, shrink, badness and demerits with the formula (AC-44).
 */
export function howtoText(level: Level): HTMLElement[] {
  const s = level.scoring;
  if (isPenalties(s)) return penaltyHowto(level, s);
  if (!isTypeset(s))
    return [h('p', {}, h('strong', {}, 'Tap the word that should end a line'), ' (tap again to undo it). A line costs the square of its empty space: 3 characters short costs 9. The last line is free. Lowest total wins.')];
  const tol = numText(s.tolerance);
  const first = level.number === 1;
  const tap = h('p', {}, h('strong', {}, 'Tap the word that should end a line'), ' (tap again to undo it). Here letters have their own widths and the spaces stretch or shrink, so every line but the last reaches the ruled edge.');
  if (!first)
    return [tap, h('p', {}, `Badness = 100 × r³ (r: how far the spaces stretch or shrink); demerits = (10 + badness)². This level’s tolerance is ${tol}: a line with a higher badness is too loose. Lowest total of demerits wins.`)];
  const u = s.unitsPerEm;
  return [
    tap,
    h('p', {}, h('strong', {}, 'Stretch and shrink. '), `A space is ${s.glue.width} units wide (${numText(u)} units to the em). It may stretch by ${s.glue.stretch} units or shrink by ${s.glue.shrink}. A line’s ratio r is the room it has to fill divided by its spaces’ stretch (or, when it is too long, its spaces’ shrink, and then r is below 0).`),
    h('p', {}, h('strong', {}, 'Badness'), ' = 100 × |r|³, rounded, at most 10,000. At r = 1 the spaces are twice as wide, badness 100; at r = −1 they are half as wide. ',
      `A line with badness over the tolerance, ${tol} here, is too loose (or too tight); one that would need to shrink further than r = −1 is overfull. Neither is allowed.`),
    h('p', {}, h('strong', {}, 'Demerits'), ' = (10 + badness)². They are a line’s cost: a perfect line costs 100, a line at badness 41 costs 2,601. The last line may stretch freely, so it has badness 0 when it fits. Lowest total of demerits wins.'),
  ];
}

/** World 3's instruction: where the hyphenation points are, and what a line costs here. */
function penaltyHowto(level: Level, s: PenaltyLevel): HTMLElement[] {
  const tap = h('p', {}, h('strong', {}, 'Tap the word that should end a line'), ' (tap again to undo it). The small marks inside words are hyphenation points: tap the part of a word before a mark to break the word there, with a hyphen.');
  return [
    tap,
    h('p', {}, `As in World 2, a line’s demerits are (10 + badness)², with a tolerance of ${numText(s.tolerance)}. Here a line also pays the terms of this level, each shown beside it: see “Rules of this level”. Lowest total of demerits wins.`),
    ...(level.number === 1 ? [h('p', {}, 'The points are TeX’s, from its US English hyphenation patterns: at least 2 letters before a point and 3 after it.')] : []),
  ];
}

/** The terms a World 3 level uses that the level before it did not (AC-58): the level where each first matters. */
export function newTerms(level: Level): TermName[] {
  const s = level.scoring;
  if (!isPenalties(s)) return [];
  const world = WORLDS.find((w) => w.number === level.world);
  const before = world?.levels[level.number - 2]?.scoring;
  const had = (t: TermName) => !!before && isPenalties(before) && before.terms[t] > 0;
  return TERM_ORDER.filter((t) => s.terms[t] > 0 && !had(t));
}

const CLASSES_TEXT = 'Each line has a fitness class, as in TeX: tight (shrunk, with a badness over 12), decent (a badness of 12 or less), loose (stretched, 13 to 99) or very loose (stretched, 100 or more).';

/** A term's rule in a sentence, with the level's number (the rules and the note of the level that brings it in). */
export function termRule(s: PenaltyLevel, t: TermName): string {
  const n = s.terms[t];
  switch (t) {
    case 'hyphen':
      return `A line that ends at a hyphenation point is drawn with a hyphen, counted in its width, and adds ${numText(n)}² = ${numText(n * n)} demerits.`;
    case 'doubleHyphen':
      return `A line that ends with a hyphen right after a line that did adds ${numText(n)} demerits.`;
    case 'finalHyphen':
      return `When the second-to-last line ends with a hyphen, the last line adds ${numText(n)} demerits.`;
    case 'fitness':
      return `${CLASSES_TEXT} A line whose class is more than one away from the line before it (tight next to loose, or decent next to very loose) adds ${numText(n)} demerits; the line before the first counts as decent.`;
    default:
      return `A last line narrower than a quarter of the column adds ${numText(n)} demerits.`;
  }
}

/** The note on the level that brings in one or more terms (AC-58). */
function newTermNote(level: Level): HTMLElement | null {
  const s = level.scoring;
  const terms = newTerms(level);
  if (!isPenalties(s) || !terms.length) return null;
  return h('div', { class: 'new-term', role: 'note', 'aria-label': 'New in this level' },
    ...terms.map((t) => h('p', {}, h('strong', {}, `New: ${TERM_NAMES[t].long}. `), termRule(s, t))));
}

/** "Rules of this level" (AC-58): the column, the glue, the tolerance and every term with its number. */
export function rulesOf(level: Level): HTMLElement | null {
  const s = level.scoring;
  if (!isPenalties(s)) return null;
  const u = s.unitsPerEm;
  return h('details', { class: 'rules' },
    h('summary', {}, 'Rules of this level'),
    h('ul', {},
      h('li', {}, `Column: ${emText(s)} em (${numText(s.width)} units, ${numText(u)} to the em).`),
      h('li', {}, `A space: ${numText(s.glue.width)} units; it may stretch by ${numText(s.glue.stretch)} and shrink by ${numText(s.glue.shrink)}. A hyphen: ${numText(s.hyphenWidth)} units.`),
      h('li', {}, `Badness = 100 × |r|³, rounded, at most 10,000. Tolerance: ${numText(s.tolerance)}: a line with a higher badness is not allowed, nor one that would have to shrink past r = −1.`),
      h('li', {}, 'A line’s demerits: (10 + badness)², plus each term of this level:',
        h('ul', {}, ...TERM_ORDER.map((t) =>
          h('li', { 'data-term': t }, h('strong', {}, `${TERM_NAMES[t].long[0].toUpperCase()}${TERM_NAMES[t].long.slice(1)}`), s.terms[t] > 0 ? ` (“${TERM_NAMES[t].short}” beside a line): ${termRule(s, t)}` : ': not in this level.')))),
      h('li', {}, 'Beside each line, b is its badness, d its demerits, then each term it pays and its total. The last line may stretch freely. Lowest total of demerits wins.'),
    ),
  );
}

/** Said above a World 2 or 3 paragraph when its typeface did not arrive (Manager m7, Observation 6). */
export const FONT_FAILED = 'The game’s typeface did not load, so the lines may not meet the ruled edge; the scores are still right. Reload the page to try again.';

/**
 * Whether World 2 and 3's typeface failed to load: the browser's font set refuses the load, or reports the face in
 * error. False where the browser has no font set, and while it loads.
 */
export function typefaceFailed(fonts: Pick<FontFaceSet, 'load'> | undefined | null): Promise<boolean> {
  if (!fonts || typeof fonts.load !== 'function') return Promise.resolve(false);
  return fonts.load('16px "IBM Plex Serif"', 'a').then(
    (faces) => faces.some((f) => f.status === 'error'),
    () => true,
  );
}

/** An open level: `sync` takes the level's state as stored now (another tab changed it); `destroy` ends a drag. */
export interface LevelScreen {
  readonly sync: () => void;
  readonly destroy: () => void;
}

export function mountLevel(main: HTMLElement, level: Level, ctx: Ctx): LevelScreen {
  const scoring = level.scoring;
  const n = endPosition(scoring);
  const world = WORLDS.find((w) => w.number === level.world);
  const stored = ctx.progress().levels[level.id];
  const firstOpen = !stored;
  const open = openState(level, stored);
  let ed: EditorState = newEditor(open.breaks, open.moves, open.history);
  let cursor = 0;
  let selected: number | null = null;
  let confirming = false;
  let revealed = false;
  let drag: { from: number; to: number; pointer: number; moved: boolean } | null = null;

  // Each write changes only this level, in the progress as stored now (R1a.1-1); the best stored is kept.
  const persist = () => ctx.update((p) => withLevelState(p, level, ed));
  if (firstOpen) persist();
  ctx.trackOnce(`level_start:${level.id}`, 'level_start', { level: level.id });

  // ---- the skeleton ------------------------------------------------------------------------------------------
  const badness = isTypeset(scoring) ? scoring : null;
  const fmt = (x: number) => (badness ? numText(x) : String(x));
  const howto = h('div', { class: 'howto', id: 'howto', role: 'note', 'aria-label': 'How to play' }, ...howtoText(level));
  howto.append(h('p', { class: 'keys' }, 'Keys: Tab to the paragraph, arrows to move, Enter to end a line.'));
  const closeHowto = h('button', { type: 'button', class: 'button small' }, 'Got it');
  howto.append(closeHowto);
  const howtoBtn = h('button', { type: 'button', class: 'button small ghost', 'aria-controls': 'howto', 'aria-expanded': 'false' }, 'How to play');

  const head = h('header', { class: 'level-head' },
    h('p', { class: 'crumb' }, h('a', { href: '#/' }, 'Levels'), ` · World ${level.world} · Level ${level.number} of ${world?.levels.length ?? 0}`),
    h('h1', { id: 'level-title', tabindex: '-1' }, level.title),
    h('p', { class: 'source' }, `${level.source.author}, `, h('cite', {}, level.source.work), ` (${level.source.published})`),
    howtoBtn,
  );

  const editor = h('div', {
    class: 'editor',
    tabindex: '0',
    role: 'application',
    'aria-label': `Paragraph editor, column ${badness ? `${emText(badness)} em` : `${scoring.width} characters`} wide. Left and Right move between words${isPenalties(scoring) ? ' and hyphenation points' : ''}, Up and Down between lines, Enter or Space ends a line after the word${isPenalties(scoring) ? ' or at the point' : ''}.`,
    'aria-describedby': 'lb-lines',
  });
  const page = h('div', { class: 'page' });
  page.append(editor);
  columnStyle(page, editor, scoring);
  const linesList = h('ol', { class: 'sr-only', id: 'lb-lines', 'aria-label': 'Lines' });
  const plain = h('p', { class: 'sr-only' }, `The paragraph: ${level.text}`);
  const live = h('p', { class: 'sr-only', 'aria-live': 'polite', id: 'lb-live' });

  const total = h('span', { class: 'total' });
  const moves = h('span', { class: 'moves' });
  const undoBtn = h('button', { type: 'button', class: 'button' }, 'Undo');
  const clearBtn = h('button', { type: 'button', class: 'button' }, 'Clear');
  const leftBtn = h('button', { type: 'button', class: 'button nudge', 'aria-label': 'Move left: the selected break, one word left' }, '◀ Move left');
  const rightBtn = h('button', { type: 'button', class: 'button nudge', 'aria-label': 'Move right: the selected break, one word right' }, 'Move right ▶');
  const setBtn = h('button', { type: 'button', class: 'button primary', 'aria-describedby': 'lb-reason' }, 'Set it');
  const reason = h('p', { class: 'reason', id: 'lb-reason' });
  const confirmBox = h('div', { class: 'confirm', role: 'group', 'aria-label': 'Clear every break?' });
  const yesClear = h('button', { type: 'button', class: 'button danger' }, 'Yes, clear');
  const noClear = h('button', { type: 'button', class: 'button' }, 'Cancel');
  confirmBox.append(h('span', {}, 'Clear every break? '), yesClear, noClear);

  const tools = h('div', { class: 'tools' },
    h('p', { class: 'tally' }, total, ' ', moves),
    h('div', { class: 'buttons' }, undoBtn, clearBtn, leftBtn, rightBtn),
    confirmBox,
    h('div', { class: 'set-row' }, setBtn, reason),
  );
  const play = h('div', { class: 'play' }, page, linesList, plain, tools);
  const reveal = h('section', { class: 'reveal', 'aria-labelledby': 'reveal-title' });
  const screen = h('section', { class: 'screen level', 'aria-labelledby': 'level-title' }, head, ...[newTermNote(level), howto, rulesOf(level)].filter((x): x is HTMLElement => x !== null), play, reveal, live);
  main.append(screen);
  // The widths of World 2 and 3 are the typeface's: without it the lines stop short of the edge, and the page says why.
  if (isTypeset(scoring))
    void typefaceFailed(main.ownerDocument.fonts).then((failed) => {
      if (failed && screen.isConnected) play.before(h('p', { class: 'note font-failed', role: 'status' }, FONT_FAILED));
    });

  let howtoOpen = firstOpen;

  // ---- drawing ------------------------------------------------------------------------------------------------
  const rows = () => rowsOf(scoring, ed.breaks);
  const runningTotal = () => linesOf(scoring, ed.breaks).filter(allowed).reduce((s, l) => s + l.cost, 0);
  const anyOver = () => linesOf(scoring, ed.breaks).slice(0, -1).some((l) => !allowed(l));
  const overWords = badness ? 'a line is not allowed' : 'a line is over the edge';

  function drawEditor() {
    const rs = rows();
    editor.replaceChildren(...rs.map((r) => rowEl(level, r, { handles: true })));
    for (const span of editor.querySelectorAll<HTMLElement>('.w')) {
      const i = Number(span.dataset.i);
      if (i === cursor) span.classList.add('cursor');
      if (ed.breaks.includes(i + 1)) span.classList.add('ends');
      if (selected !== null && i + 1 === selected) span.classList.add('selected');
      if (drag && drag.to === i + 1 && drag.moved) span.classList.add('drop');
    }
    linesList.replaceChildren(
      ...rs.map((r, i) =>
        r.line
          ? h('li', {}, `Line ${i + 1}: ${lineText(scoring, r.line.from, r.line.to)} (${stateWords(r.line)})`)
          : h('li', {}, `Not yet set: ${lineText(scoring, r.words[0], r.words[r.words.length - 1] + 1)}`),
      ),
    );
  }

  function drawTools() {
    total.textContent = `Total so far: ${fmt(runningTotal())}${badness ? ' demerits' : ''}${anyOver() ? ` (${overWords})` : ''}`;
    moves.textContent = `Moves: ${ed.moves}`;
    undoBtn.disabled = !ed.history.length;
    clearBtn.disabled = !ed.breaks.length;
    leftBtn.disabled = selected === null || clampMove(ed.breaks, n, selected, selected - 1) === selected;
    rightBtn.disabled = selected === null || clampMove(ed.breaks, n, selected, selected + 1) === selected;
    const ready = readiness(scoring, ed.breaks);
    setBtn.setAttribute('aria-disabled', String(!ready.ok));
    reason.textContent = ready.ok ? 'Every line fits. Set it to see the best setting.' : ready.reason;
    confirmBox.hidden = !confirming;
    howto.hidden = !howtoOpen || revealed;
    howtoBtn.setAttribute('aria-expanded', String(howtoOpen));
  }

  function draw() {
    play.hidden = revealed;
    reveal.hidden = !revealed;
    howto.hidden = !howtoOpen || revealed;
    howtoBtn.hidden = revealed;
    if (!revealed) {
      drawEditor();
      drawTools();
    }
  }

  const say = (msg: string) => {
    live.textContent = msg;
  };
  // A break position by its word; in World 3 a hyphenation point by the part before it and its word.
  const word = (k: number) => (isHyphenPoint(scoring, k) ? `“${bareWord(lineText(scoring, k - 1, k), true)}” (hyphen point in “${bareWord(wordAround(scoring, k - 1))}”)` : `“${wordAround(scoring, k - 1)}”`);
  const lineEndingAt = (k: number) => linesOf(scoring, ed.breaks).find((l) => l.to === k);
  const totalWords = () => `Total so far ${fmt(runningTotal())}${anyOver() ? (badness ? ', with a line that is not allowed' : ', with a line over the edge') : ''}.`;

  /**
   * Takes the level's state as stored now when it differs from the page's (another tab changed it, or the stored
   * progress was removed, with or without a storage event: R1a.2-2, AC-15). Returns whether it did.
   */
  function refresh(): boolean {
    const now = openState(level, ctx.progress().levels[level.id]);
    if (sameState(now, ed)) return false;
    ed = newEditor(now.breaks, now.moves, now.history);
    drag = null;
    confirming = false;
    if (selected !== null && !ed.breaks.includes(selected)) selected = null;
    cursor = Math.min(cursor, n - 1);
    draw();
    return true;
  }
  /** Before an action: a page that was behind the stored state shows it and does nothing else, so it never writes a stale state back. */
  const stale = () => {
    if (!refresh()) return false;
    say('This level was changed in another tab or cleared. It now shows what is stored.');
    return true;
  };

  function commit(next: EditorState, message: () => string) {
    if (next === ed) return false;
    ed = next;
    persist();
    draw();
    say(message());
    return true;
  }

  // Sound (AC-74): placing a break, and a change that makes a line overfull. Off unless the player turned it on.
  const overCount = () => linesOf(scoring, ed.breaks).slice(0, -1).filter((l) => l.state === 'over').length;
  const sound = (overBefore: number, placed: boolean) => {
    if (overCount() > overBefore) ctx.sound.play('overfull');
    else if (placed) ctx.sound.play('break');
  };

  function toggleAt(k: number) {
    if (stale()) return;
    if (k >= n) {
      say('That is the end of the paragraph: the last line ends there anyway.');
      return;
    }
    const removing = ed.breaks.includes(k);
    selected = removing ? null : k;
    const overBefore = overCount();
    const changed = commit(toggle(ed, scoring, k), () => {
      if (removing) return `Break after ${word(k)} removed. ${totalWords()}`;
      const line = lineEndingAt(k);
      return `Line ${(line?.index ?? 0) + 1} now ends with ${word(k)}: ${line ? stateWords(line) : ''}. ${totalWords()}`;
    });
    if (changed) sound(overBefore, !removing);
  }

  function moveTo(from: number, to: number) {
    if (stale()) return;
    const before = ed;
    const next = moveBreak(ed, scoring, from, to);
    if (next === before) {
      say(`The break after ${word(from)} cannot move further that way.`);
      return;
    }
    const at = next.breaks.find((b) => !before.breaks.includes(b)) ?? from;
    selected = at;
    cursor = at - 1;
    const overBefore = overCount();
    commit(next, () => {
      const line = lineEndingAt(at);
      return `Line ${(line?.index ?? 0) + 1} now ends with ${word(at)}: ${line ? stateWords(line) : ''}. ${totalWords()}`;
    });
    sound(overBefore, true);
  }

  // ---- pointer: taps on words and rows, drags of end markers -------------------------------------------------
  const wordSpans = () => [...editor.querySelectorAll<HTMLElement>('.w')];
  function nearestWord(x: number, y: number, within?: HTMLElement): number | null {
    let best: number | null = null;
    let bestD = Infinity;
    for (const s of within ? [...within.querySelectorAll<HTMLElement>('.w')] : wordSpans()) {
      const r = s.getBoundingClientRect();
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const d = dx + dy * 4;
      if (d < bestD) {
        bestD = d;
        best = Number(s.dataset.i);
      }
    }
    return best;
  }

  // A press that began on an end marker: its click (if the browser sends one) is the marker's, never a word's (D-59).
  // Cleared by that click, by the next press, and wherever no click will follow: a drag that moved the break, a
  // cancelled press, and a touch whose default the touchstart below cancelled (R1b.F3-3).
  let markerPress = false;
  // The current touch began on a marker and its default (pan, zoom, click) was cancelled at touchstart.
  let touchTaken = false;

  /**
   * The end marker under a point, by geometry. On a touch screen Chromium may move a `pointerdown` that reports a
   * contact area to the "best" target in that area (touch adjustment), usually a word next to the small marker; the
   * event's own coordinates stay where the finger is. So the marker is found from those coordinates, not from the
   * event's target (M1b re-check 2, AC-4).
   */
  function markerAt(x: number, y: number): HTMLElement | null {
    for (const end of editor.querySelectorAll<HTMLElement>('.end')) {
      const r = end.getBoundingClientRect();
      if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return end;
    }
    return null;
  }

  editor.addEventListener('click', (e) => {
    // A drag's own click lands on the editor (the common ancestor of the marker and the captured pointer) or on the
    // marker, and does nothing here. After a press on a marker, a click moved to a word by touch adjustment is the
    // marker's too (R1b.F2-2): the press already selected the break or moved it.
    const target = e.target as HTMLElement;
    if (markerPress) {
      markerPress = false;
      return;
    }
    if (target.closest('.end')) return;
    const span = target.closest<HTMLElement>('.w');
    let i: number | null = span ? Number(span.dataset.i) : null;
    if (i === null) {
      const row = target.closest<HTMLElement>('.row');
      if (!row) return;
      i = nearestWord(e.clientX, e.clientY, row);
    }
    if (i === null) return;
    cursor = i;
    toggleAt(i + 1);
  });

  // A touch that starts on a marker's box is a drag, never a pan of the page: the browser chooses a touch's action
  // from the element it lands on (after touch adjustment, often a word next to the marker) before any pointer event,
  // so the choice is undone here, while the finger's point is known. A touch that starts on a word keeps the page's
  // own scrolling and zoom, in every direction (R1b.F3-1, R1b.F3-2, D-72).
  editor.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchTaken = Boolean((e.target as HTMLElement).closest('.end') ?? markerAt(t.clientX, t.clientY));
    if (touchTaken) e.preventDefault();
  }, { passive: false });

  editor.addEventListener('pointerdown', (e) => {
    markerPress = false;
    const handle = (e.target as HTMLElement).closest<HTMLElement>('.end') ?? markerAt(e.clientX, e.clientY);
    if (!handle) return;
    markerPress = true;
    e.preventDefault();
    if (stale()) return;
    const k = Number(handle.dataset.k);
    drag = { from: k, to: k, pointer: e.pointerId, moved: false };
    try {
      editor.setPointerCapture(e.pointerId);
    } catch {
      // jsdom and old browsers: the drag still works while the pointer stays over the editor
    }
  });
  editor.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const i = nearestWord(e.clientX, e.clientY);
    if (i === null) return;
    const to = clampMove(ed.breaks, n, drag.from, i + 1);
    if (to !== drag.to || !drag.moved) {
      drag = { ...drag, to, moved: drag.moved || to !== drag.from };
      drawEditor();
    }
  });
  const endDrag = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const { from, to, moved } = drag;
    drag = null;
    if (moved || (e.pointerType === 'touch' && touchTaken)) markerPress = false;
    if (moved && to !== from) moveTo(from, to);
    else {
      selected = from;
      cursor = from - 1;
      draw();
      say(`Selected the break after ${word(from)}. Use Move left or Move right.`);
    }
  };
  editor.addEventListener('pointerup', endDrag);
  editor.addEventListener('pointercancel', (e) => {
    if (drag && e.pointerId === drag.pointer) {
      markerPress = false;
      drag = null;
      draw();
    }
  });

  // ---- keyboard ------------------------------------------------------------------------------------------------
  editor.addEventListener('keydown', (e) => {
    let to = cursor;
    if (e.key === 'ArrowLeft') to = Math.max(0, cursor - 1);
    else if (e.key === 'ArrowRight') to = Math.min(n - 1, cursor + 1);
    else if (e.key === 'ArrowUp') to = wordInNextRow(scoring, rows(), cursor, -1);
    else if (e.key === 'ArrowDown') to = wordInNextRow(scoring, rows(), cursor, 1);
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = n - 1;
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleAt(cursor + 1);
      return;
    } else return;
    e.preventDefault();
    cursor = to;
    drawEditor();
    const r = rows().findIndex((row) => row.words.includes(cursor));
    const at = isHyphenPoint(scoring, cursor + 1) ? `hyphen point in ${bareWord(wordAround(scoring, cursor))}, after “${bareWord(lineText(scoring, cursor, cursor + 1), true)}”` : wordAround(scoring, cursor);
    say(`${at}, line ${r + 1}${ed.breaks.includes(cursor + 1) ? ', ends the line' : ''}`);
  });

  // ---- buttons ---------------------------------------------------------------------------------------------------
  undoBtn.addEventListener('click', () => {
    if (stale()) return;
    selected = null;
    commit(undo(ed), () => `Undone. ${plural(ed.breaks.length, 'break')} placed. ${totalWords()}`);
  });
  clearBtn.addEventListener('click', () => {
    confirming = true;
    drawTools();
    yesClear.focus();
  });
  noClear.addEventListener('click', () => {
    confirming = false;
    drawTools();
    clearBtn.focus();
  });
  yesClear.addEventListener('click', () => {
    if (stale()) return;
    confirming = false;
    selected = null;
    commit(clear(ed), () => 'Every break cleared.');
    drawTools();
    editor.focus();
  });
  leftBtn.addEventListener('click', () => selected !== null && moveTo(selected, selected - 1));
  rightBtn.addEventListener('click', () => selected !== null && moveTo(selected, selected + 1));
  closeHowto.addEventListener('click', () => {
    howtoOpen = false;
    drawTools();
    howtoBtn.focus();
  });
  howtoBtn.addEventListener('click', () => {
    howtoOpen = !howtoOpen;
    drawTools();
    if (howtoOpen) closeHowto.focus();
  });

  setBtn.addEventListener('click', () => {
    if (stale()) return;
    if (!readiness(scoring, ed.breaks).ok) {
      say(reason.textContent ?? '');
      return;
    }
    const s = score(scoring, ed.breaks);
    if (!s.ok) return;
    ctx.update((p) => withSetting(p, level, ed.breaks, s.total, ed.moves));
    // The first answer for this key on this device, kept pending until the server records or refuses it (AC-15).
    ctx.update((p) => withFirst(p, level, { key: level.key, answer: ed.breaks, moves: ed.moves, state: 'pending' }));
    // And, in a class, the first answer of this key in the class, also when the device answered it before (AC-70).
    const inClass = ctx.classes.current();
    if (inClass) ctx.classes.setFirst(inClass.code, level.key, ed.breaks, ed.moves);
    const sol = solutionOf(level);
    const mark = markOf(s.total, sol.optimum.total, sol.greedyTotal);
    ctx.sound.play('set');
    if (mark === 'optimal') ctx.sound.play('optimal');
    ctx.trackOnce(`level_solved:${level.id}`, 'level_solved', { level: level.id, optimal: mark === 'optimal' });
    // After every allowed setting, not only the first: a best under an old key that is no longer allowed is not a
    // solve (R1a.1-6). world_done is still sent once, by trackOnce.
    ctx.afterSolve(level.id);
    revealed = true;
    drawReveal(s.lines, s.total, mark);
    draw();
    (reveal.querySelector('h2') as HTMLElement | null)?.focus();
    void loadHistogram();
  });

  // ---- the first answer and the histogram (AC-15, AC-17, AC-18) ------------------------------------------------
  // One live region for every state of the histogram, kept in the reveal, so a change inside it is announced
  // (R1b.1-5); busy while loading. The class's histogram (AC-70) has its own, beside it.
  const histSlot = h('div', { class: 'hist-slot', 'aria-live': 'polite' });
  const classSlot = h('div', { class: 'hist-slot class-slot', 'aria-live': 'polite' });
  let histToken = 0;
  let closed = false;
  /**
   * Everyone's histogram as last drawn, for "Share" and "Save picture"; null while another view is shown (loading, not
   * available, changed) and below two answers (AC-17, D-147).
   */
  let shown: Histogram | null = null;
  const showHist = (token: number, view: HistogramView) => {
    if (token !== histToken || closed) return;
    histSlot.setAttribute('aria-busy', String(view.kind === 'loading'));
    histSlot.replaceChildren(renderHistogram(view));
    shown = view.kind === 'data' && view.histogram.count >= 2 ? view.histogram : null;
  };
  const showClass = (token: number, view: HistogramView | null) => {
    if (token !== histToken || closed) return;
    classSlot.hidden = view === null;
    classSlot.setAttribute('aria-busy', String(view?.kind === 'loading'));
    // After "You are no longer in this class." the class's rule is not said under it (Manager's observation 4).
    classSlot.replaceChildren(...(view ? [renderHistogram(view, 'class'), ...(view.kind === 'gone' ? [] : [h('p', { class: 'only-first' }, CLASS_TEXT.onlyFirst)])] : []));
  };
  // The server's answer changes only the first answer still stored; it writes nothing when that is gone (R1b.1-2).
  const setFirst = (first: FirstAnswer, state: FirstAnswer['state'], code?: string) =>
    ctx.update((p) => {
      const next = withFirst(p, level, { ...first, state, ...(code ? { code } : {}) });
      return next === p ? null : next;
    });
  const currentFirst = () => firstOf(level, ctx.progress().levels[level.id]);
  const fieldsOf = (note: ClassNote, only: boolean): ClassFields => ({ code: note.code, member: note.hash, only });
  const same = (a: { answer: readonly number[]; moves: number }, b: { answer: readonly number[]; moves: number }) =>
    a.moves === b.moves && a.answer.length === b.answer.length && a.answer.every((x, i) => x === b.answer[i]);

  /** What the class said about its first answer (S3-2): recorded, refused for good, gone, or still pending (busy, a failure). */
  function applyClass(note: ClassNote, first: ClassFirst, r: ApiResult<PostAnswer>): void {
    const mark = (state: 'recorded' | 'refused', why?: string) => ctx.classes.markFirst(note.code, level.key, first, state, why);
    if (r.kind === 'ok') {
      const b = r.body;
      if (b.class_recorded) mark('recorded');
      else if (b.class_code === 'full' || b.class_code === 'limit') mark('refused', b.class_code);
      // Removed by the instructor, or the class deleted (also just after recording): this browser forgets it (AC-70).
      if (b.class_code === 'not_member' || b.class === null) ctx.classes.forget(note.code);
    } else if (r.kind === 'changed') mark('refused', 'changed');
    else if (r.kind === 'refused') mark('refused', 'bad');
  }

  /** Posts the pending first answer, with the class's fields when it is also the class's pending first answer. */
  async function sendFirst(first: FirstAnswer, cls: { note: ClassNote; first: ClassFirst } | null): Promise<ApiResult<PostAnswer>> {
    const r = await ctx.api.post({ key: level.key, answer: first.answer, moves: first.moves, hash: ctx.device.hashFor(level.key) }, cls ? fieldsOf(cls.note, false) : undefined);
    if (r.kind === 'ok') {
      if (r.body.recorded) setFirst(first, 'recorded');
      else if (r.body.code === 'full' || r.body.code === 'limit') setFirst(first, 'refused', r.body.code);
    } else if (r.kind === 'changed') setFirst(first, 'refused', 'changed');
    else if (r.kind === 'refused') setFirst(first, 'refused', 'bad');
    if (cls) applyClass(cls.note, cls.first, r);
    return r;
  }

  /** Posts the class's pending first answer alone (`class_only`): the device answered this level before (AC-70). */
  async function sendClassOnly(note: ClassNote, first: ClassFirst): Promise<ApiResult<PostAnswer>> {
    const r = await ctx.api.post({ key: level.key, answer: first.answer, moves: first.moves, hash: ctx.device.hashFor(level.key) }, fieldsOf(note, true));
    applyClass(note, first, r);
    return r;
  }

  /** The class's pending first answer, with the class, while this browser is still in it. */
  const pendingClass = () => {
    const note = ctx.classes.current();
    const first = note ? ctx.classes.first(level.key) : null;
    return note && first?.state === 'pending' ? { note, first } : null;
  };

  /** Sends what is pending again (the reveal's "Try again" back to the setting, AC-15 and AC-70). */
  async function sendPending(): Promise<void> {
    const first = currentFirst();
    const cls = pendingClass();
    const together = !!cls && first?.state === 'pending' && same(first, cls.first);
    if (first?.state === 'pending') await sendFirst(first, together ? cls : null);
    const left = together ? null : pendingClass();
    if (left) await sendClassOnly(left.note, left.first);
  }

  /** The class's view from a POST that carried the class's fields. */
  function classViewOf(b: PostAnswer, retry: () => void): HistogramView {
    if (b.class_code === 'not_member' || b.class === null) return { kind: 'gone' };
    if (!b.class) return { kind: 'unavailable', retry };
    const you = b.class_recorded ? b.score : null;
    const note = b.class_code === 'busy' || b.class_code === 'full' || b.class_code === 'limit' ? b.class_code : null;
    return { kind: 'data', histogram: b.class, you, betterThan: you === null ? null : betterThan(you, b.class.scores), note };
  }

  /** Everyone's view from a histogram read without a fresh POST of the player's own answer. */
  function readView(hist: Histogram): HistogramView {
    const mine = currentFirst();
    const s = mine?.state === 'recorded' ? score(scoring, mine.answer) : null;
    const you = s?.ok ? s.total : null;
    // With answers left out of the listing (omitted > 0), the player's own may be among them: the histogram is then
    // drawn as it comes, as the first reveal draws the POST's, so both reveals count the same (R1b.F1-1).
    const histogram = you === null || hist.omitted > 0 ? hist : withOwn(hist, you);
    return { kind: 'data', histogram, you, betterThan: you === null ? null : betterThan(you, histogram.scores), note: null };
  }

  /** The class's view from a GET: the class's first answer recorded earlier is "You". */
  function classReadView(hist: Histogram): HistogramView {
    const first = ctx.classes.first(level.key);
    const s = first?.state === 'recorded' ? score(scoring, first.answer) : null;
    const you = s?.ok ? s.total : null;
    const histogram = you === null || hist.omitted > 0 ? hist : withOwn(hist, you);
    return { kind: 'data', histogram, you, betterThan: you === null ? null : betterThan(you, histogram.scores), note: null };
  }

  /**
   * The histograms' part of the reveal: a pending first answer is sent (again), with the class's fields when it is the
   * class's too; a class's first answer of its own is sent `class_only`; whatever is still missing is read.
   */
  async function loadHistogram(): Promise<void> {
    const token = ++histToken;
    const retry = () => void loadHistogram();
    showHist(token, { kind: 'loading' });
    const inClass = ctx.classes.current();
    showClass(token, inClass ? { kind: 'loading' } : null);
    let everyone = false;
    let cls = !inClass;
    const first = currentFirst();
    const pc = pendingClass();
    if (first?.state === 'pending') {
      const together = !!pc && same(first, pc.first);
      const r = await sendFirst(first, together ? pc : null);
      if (r.kind === 'ok') {
        const b = r.body;
        const note = b.recorded ? null : b.code === 'busy' || b.code === 'full' || b.code === 'limit' ? b.code : null;
        showHist(token, { kind: 'data', histogram: b, you: b.recorded ? b.score : null, betterThan: b.recorded ? b.betterThan : null, note });
        everyone = true;
        if (together) {
          showClass(token, classViewOf(b, retry));
          cls = true;
        }
      } else if (r.kind === 'changed' || r.kind === 'unavailable') {
        const view: HistogramView = r.kind === 'changed' ? { kind: 'changed' } : { kind: 'unavailable', retry };
        showHist(token, view);
        everyone = true;
        if (together) {
          showClass(token, view);
          cls = true;
        }
      }
      // refused for good (400): the histograms are still worth reading
    }
    const alone = cls ? null : pendingClass();
    if (alone) {
      const r = await sendClassOnly(alone.note, alone.first);
      if (r.kind === 'ok') {
        showClass(token, classViewOf(r.body, retry));
        cls = true;
        if (!everyone) {
          showHist(token, readView(r.body));
          everyone = true;
        }
      } else if (r.kind === 'changed' || r.kind === 'unavailable') {
        showClass(token, r.kind === 'changed' ? { kind: 'changed' } : { kind: 'unavailable', retry });
        cls = true;
      }
    }
    const still = ctx.classes.current();
    if (!cls && (!still || still.code !== inClass?.code)) {
      showClass(token, ctx.classes.farewell() === 'gone' ? { kind: 'gone' } : null);
      cls = true;
    }
    if (everyone && cls) return;
    const g = await ctx.api.get(level.key, cls ? undefined : still?.code);
    if (g.kind === 'ok') {
      if (!everyone) showHist(token, readView(g.body));
      if (!cls && still) {
        if (g.body.class) showClass(token, classReadView(g.body.class));
        else if (g.body.class_code === 'not_found') {
          // The class was deleted: this browser forgets it (AC-70).
          ctx.classes.forget(still.code);
          showClass(token, { kind: 'gone' });
        } else showClass(token, { kind: 'unavailable', retry });
      }
    } else {
      const view: HistogramView = g.kind === 'changed' ? { kind: 'changed' } : { kind: 'unavailable', retry };
      if (!everyone) showHist(token, view);
      if (!cls) showClass(token, view);
    }
  }

  // ---- the reveal (AC-13, AC-14) -------------------------------------------------------------------------------
  function drawReveal(mine: readonly AnyLine[], myTotal: number, mark: Mark) {
    const sol = solutionOf(level);
    const best = linesOf(scoring, sol.optimum.answer);
    const keyOf = (l: AnyLine) => `${l.from}-${l.to}`;
    const mineKeys = new Set(mine.map(keyOf));
    const bestKeys = new Set(best.map(keyOf));
    const setting = (title: string, lines: readonly AnyLine[], other: Set<string>, sum: number) => {
      const rowsEls = lines.map((l) => {
        const row: Row = { kind: l.to === n ? 'last' : 'set', words: Array.from({ length: l.to - l.from }, (_, i) => l.from + i), line: l };
        return rowEl(level, row, { handles: false, diff: !other.has(keyOf(l)) });
      });
      const sr = h('ol', { class: 'sr-only' },
        ...lines.map((l, i) => h('li', {}, `Line ${i + 1}: ${lineText(scoring, l.from, l.to)} (${stateWords(l)})${other.has(keyOf(l)) ? '' : ', differs from the other setting'}`)));
      const fig = h('figure', { class: 'setting' },
        h('figcaption', {}, h('span', {}, title), h('span', { class: 'sum' }, `Total ${fmt(sum)}`)),
        h('div', { class: 'page small-page', 'aria-hidden': 'true' }, h('div', { class: 'editor static' }, ...rowsEls)),
        sr,
      );
      const small = fig.querySelector('.page') as HTMLElement;
      columnStyle(small, small.firstElementChild as HTMLElement, scoring);
      return fig;
    };
    const differ = mine.some((l) => !bestKeys.has(keyOf(l)));
    const next = nextLevel(level);
    const tryAgain = h('button', { type: 'button', class: 'button' }, 'Try again');
    const nextBtn = h('a', { class: 'button primary', href: next ? `#/level/${next.id}` : '#/' }, 'Next level');
    tryAgain.addEventListener('click', () => {
      revealed = false;
      draw();
      editor.focus();
      // A first answer still pending is sent again (AC-15), and the class's (AC-70).
      void sendPending();
    });
    const icon = mark === 'optimal' ? '★' : mark === 'better' ? '▲' : '●';
    const verdict =
      mark === 'optimal'
        ? `You found the best setting: ${fmt(myTotal)}. Greedy filling scores ${fmt(sol.greedyTotal)}.`
        : mark === 'better'
          ? `Your total is ${fmt(myTotal)}. The best possible is ${fmt(sol.optimum.total)}, and greedy filling scores ${fmt(sol.greedyTotal)}.`
          : `Your total is ${fmt(myTotal)}, no better than greedy filling (${fmt(sol.greedyTotal)}). The best possible is ${fmt(sol.optimum.total)}.`;
    reveal.replaceChildren(
      h('h2', { id: 'reveal-title', tabindex: '-1' }, h('span', { class: `mark mark-${mark} big-mark` }, h('span', { class: 'mark-icon', 'aria-hidden': 'true' }, icon), ` ${MARK_TEXT[mark]}`)),
      h('p', { class: 'verdict' }, verdict, badness ? ' The scores are demerits.' : '', ' ', h('span', { class: 'greedy' }, `Greedy: ${fmt(sol.greedyTotal)}`)),
      h('div', { class: 'compare' }, setting('Your setting', mine, bestKeys, myTotal), setting('The best setting', best, mineKeys, sol.optimum.total)),
      differ ? h('p', { class: 'legend' }, h('span', { class: 'diff-mark', 'aria-hidden': 'true' }, '≠'), ' marks the lines where the two settings differ.') : h('p', { class: 'legend' }, 'Your lines are the best lines.'),
      renderDpPanel(level, { fmt, stateWords }),
      histSlot,
      h('p', { class: 'only-first' }, HIST.onlyFirst),
      classSlot,
      renderShare(() => shareFacts(mine, myTotal)),
      h('div', { class: 'buttons' }, tryAgain, nextBtn),
    );
  }

  /** The facts "Share" and "Save picture" use (AC-72, AC-73): never a break position or a word of the paragraph. */
  function shareFacts(mine: readonly AnyLine[], myTotal: number): ShareFacts {
    const sol = solutionOf(level);
    return {
      what: `World ${level.world}, level ${level.number}`,
      link: levelLink(level.id),
      score: myTotal,
      optimum: sol.optimum.total,
      unit: badness ? 'demerits' : null,
      fullness: [fullnessOf(mine, scoring.width)],
      // "Better than" and the "You" bin are those of the score shared, by AC-16's rule against everyone's answers: after
      // "Try again", the setting on screen, not the first answer counted (R6.1-3, AC-72, AC-73).
      histogram: shown ? { optimum: shown.optimum, greedy: shown.greedy, scores: shown.scores, you: myTotal, betterThan: betterThan(myTotal, shown.scores) } : null,
    };
  }

  draw();
  return {
    sync: () => {
      refresh();
    },
    destroy: () => {
      drag = null;
      closed = true;
    },
  };
}

/**
 * A histogram read at a later reveal that does not hold the player's recorded score (an older copy from a cache on the
 * way) gets it added here, so "You" never sits on a bin that leaves the player out and "Better than" counts them
 * (R1b.1-1 b).
 */
export function withOwn(hist: Histogram, you: number): Histogram {
  if (hist.scores.some((s) => s.score === you)) return hist;
  const scores = [...hist.scores, { score: you, count: 1 }].sort((a, b) => a.score - b.score);
  return { ...hist, scores, count: hist.count + 1 };
}

const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameState = (a: { breaks: readonly number[]; moves: number; history: readonly (readonly number[])[] }, b: EditorState) =>
  a.moves === b.moves && sameList(a.breaks, b.breaks) && a.history.length === b.history.length && a.history.every((h, i) => sameList(h, b.history[i]));
