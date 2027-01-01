/**
 * `#/nobody`, "The one nobody knows" (SPEC AC-33): F2's stop rule and two lines (the Collatz problem), run from any
 * start from 1 to 1,000,000 that the visitor types. Every such start stops within a few hundred turns, so the page
 * runs it at once with the game's own interpreter; nothing is stored. The bound on what computers have checked is the
 * newest published figure (build/DECISIONS.md, D-37).
 */
import { run } from '../core/interpret';
import { NOBODY } from '../core/messages';
import { numberWords } from '../core/numbers';
import type { Program } from '../core/program';
import { lineWords, otherwiseWords, stopWords } from '../core/render';
import { el } from './dom';
import { jarPicture, jarWords, sizeFor } from './jar';

/** F2 without its start: stop when red is 1; if red is even, halve it; otherwise triple it and add 1. */
export const COLLATZ: Omit<Program, 'start'> = {
  stop: { jar: 'red', op: 'eq', k: 1 },
  lines: [{ if: { jar: 'red', op: 'even' }, do: [{ op: 'halve', jar: 'red' }] }],
  otherwise: [{ op: 'triple', jar: 'red' }],
};

/** The start a visitor typed, or null when it is not a whole number from 1 to 1,000,000 ("1,000" with commas is one). */
export function startOf(text: string): number | null {
  const t = text.trim();
  if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(t)) return null;
  const n = Number(t.replace(/,/g, ''));
  return n >= 1 && n <= 1_000_000 ? n : null;
}

/** The run from `n`: the turns until red is 1, and the highest value red reached. */
export function collatz(n: number): { turns: number; highest: bigint } {
  const r = run({ ...COLLATZ, start: [n] });
  return { turns: r.stoppedAt ?? r.positions.length - 1, highest: r.positions.reduce((m, p) => (p[0] > m ? p[0] : m), 0n) };
}

export function nobodyScreen(): HTMLElement {
  const box = el('input', { type: 'text', id: 'nobody-start', inputmode: 'numeric', autocomplete: 'off', value: '27', class: 'nobody-box' }) as HTMLInputElement;
  const said = el('p', { class: 'nobody-result', role: 'status' });
  const problem = el('p', { class: 'nobody-problem', role: 'alert' });
  // The jar with the start in it: a picture only, drawn again for each start that is run.
  const picture = (n: number) => jarPicture(BigInt(n), sizeFor([n]));
  const jar = el('div', { class: 'jar jar-red' }, picture(27));
  const go = () => {
    const n = startOf(box.value);
    said.textContent = '';
    problem.textContent = '';
    if (n === null) {
      problem.textContent = NOBODY.badInput;
      return;
    }
    jar.replaceChildren(picture(n));
    if (n === 1) {
      said.textContent = NOBODY.already;
      return;
    }
    const r = collatz(n);
    said.textContent = NOBODY.stopped(r.turns, numberWords(r.highest).text);
  };
  const p: Program = { ...COLLATZ, start: [27] };
  return el(
    'section',
    { class: 'nobody', 'aria-labelledby': 'nobody-heading' },
    el('h2', { id: 'nobody-heading', tabindex: '-1' }, NOBODY.title),
    el('p', {}, NOBODY.intro),
    el(
      'div',
      { class: 'duo' },
      el('div', { class: 'card' }, el('ol', { class: 'program' }, ...[stopWords(p), lineWords(p.lines[0], 1), otherwiseWords(p)].map((s) => el('li', {}, ...jarWords(s))))),
      el(
        'div',
        { class: 'table' },
        jar,
        el(
          'form',
          { class: 'nobody-form', novalidate: true, onsubmit: (e: Event) => (e.preventDefault(), go()) },
          el('label', { for: 'nobody-start' }, NOBODY.label),
          box,
          el('button', { type: 'submit' }, NOBODY.run),
        ),
        problem,
        said,
      ),
    ),
    el(
      'p',
      { class: 'nobody-bound' },
      NOBODY.checkedBefore,
      el('span', { class: 'power' }, '2', el('span', { class: 'visually-hidden' }, ' to the power '), el('sup', {}, '71')),
      NOBODY.checkedAfter,
      ' ',
      el('a', { href: NOBODY.sourceUrl, rel: 'noopener', target: '_blank' }, NOBODY.source),
      '.',
    ),
  );
}
