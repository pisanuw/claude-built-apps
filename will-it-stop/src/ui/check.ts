/**
 * "Check it yourself" (SPEC AC-12): go forward, back, or to any turn typed in a labelled box. For `stops`, up to the
 * stop turn; for `circle`, up to turn J (the second of the two equal turns, also past 1,000); for `grows` and
 * `trapped`, up to turn 1,000 or the turn where a jar first passes 10^30, whichever comes first. Each turn gives the
 * jars and the line that runs next; for `circle` the two equal turns are marked and can be jumped to; for `grows` and
 * `trapped`, whether the invariant holds, and for `grows` the weighted total. Big numbers in short form.
 */
import { holdsBig, lineAt, run, type Position } from '../core/interpret';
import { numberWords } from '../core/numbers';
import { JARS, type Program } from '../core/program';
import { invariantHoldsBig, type Verdict } from '../core/referee';
import { lineWords, otherwiseWords } from '../core/render';
import { CHECK } from '../core/messages';
import { el, clear } from './dom';

export const CHECK_LIMIT = 1000;

/** The last turn "Check it yourself" can show, or null for a verdict with nothing to check. */
export function lastCheckTurn(v: Verdict): number | null {
  switch (v.kind) {
    case 'stops':
      return v.turns;
    case 'circle':
      return v.second;
    case 'grows':
    case 'trapped':
      return v.passedAt === null ? Math.min(CHECK_LIMIT, v.lastTurn) : Math.min(CHECK_LIMIT, v.passedAt);
    case 'unknown':
      return null;
  }
}

/** A number in short form when it is long, with its accessible name (SPEC section 2, "Large numbers"). */
export function bigNumber(v: bigint): HTMLElement {
  const w = numberWords(v);
  if (w.text === w.label) return el('span', { class: 'num' }, w.text);
  return el('span', { class: 'num' }, el('span', { 'aria-hidden': 'true' }, w.text), el('span', { class: 'visually-hidden' }, w.label));
}

const jarsLine = (pos: Position): HTMLElement =>
  el('p', { class: 'check-jars' }, 'Jars: ', ...pos.flatMap((v, i) => [i ? ', ' : '', `${JARS[i]} `, bigNumber(v)]), '.');

export function checkPanel(p: Program, v: Verdict, idPrefix: string): HTMLElement {
  const last = lastCheckTurn(v)!;
  const positions = run(p, last).positions;
  const top = Math.min(last, positions.length - 1);
  let turn = 0;

  const view = el('div', { class: 'check-turn', 'aria-live': 'polite' });
  const back = el('button', { type: 'button', class: 'check-back', onclick: () => go(turn - 1) }, CHECK.back);
  const forward = el('button', { type: 'button', class: 'check-forward', onclick: () => go(turn + 1) }, CHECK.forward);
  const box = el('input', { type: 'number', id: `${idPrefix}-turn`, min: 0, max: top, step: 1, inputmode: 'numeric', class: 'check-box' });
  const problem = el('p', { class: 'check-problem', role: 'alert' });
  const form = el(
    'form',
    // novalidate: the browser's own range check would block the submit, and the panel's message would never show.
    { class: 'check-go', novalidate: true, onsubmit: (e: Event) => (e.preventDefault(), goTyped()) },
    el('label', { for: `${idPrefix}-turn` }, CHECK.turnLabel),
    box,
    el('button', { type: 'submit' }, CHECK.go),
  );
  const jumps: HTMLElement[] = [];
  if (v.kind === 'circle')
    jumps.push(
      el('button', { type: 'button', class: 'check-jump', onclick: () => go(v.first) }, CHECK.jump(v.first)),
      el('button', { type: 'button', class: 'check-jump', onclick: () => go(v.second) }, CHECK.jump(v.second)),
    );

  function goTyped() {
    const text = box.value.trim();
    const n = /^\d+$/.test(text) ? Number(text) : NaN;
    if (!Number.isInteger(n) || n > top) {
      problem.textContent = CHECK.range(top);
      return;
    }
    go(n);
  }

  function go(t: number) {
    if (t < 0 || t > top) return;
    turn = t;
    problem.textContent = '';
    draw();
  }

  function draw() {
    clear(view);
    const pos = positions[turn];
    const heading = el('h4', { class: 'check-heading', tabindex: '-1' }, turn === 0 ? CHECK.start : CHECK.turn(turn));
    view.append(heading, jarsLine(pos));
    if (v.kind === 'circle' && (turn === v.first || turn === v.second)) {
      view.classList.add('is-marked');
      view.append(el('p', { class: 'check-mark' }, turn === v.first ? CHECK.sameLater(v.second) : CHECK.sameEarlier(v.first)));
    } else view.classList.remove('is-marked');
    if (holdsBig(p.stop, pos)) view.append(el('p', { class: 'check-next' }, CHECK.stopsHere));
    else {
      const line = lineAt(p, pos);
      const words = line < p.lines.length ? lineWords(p.lines[line], line + 1) : otherwiseWords(p);
      view.append(el('p', { class: 'check-next' }, CHECK.next(words)));
    }
    if (v.kind === 'grows' || v.kind === 'trapped')
      view.append(el('p', { class: 'check-invariant' }, invariantHoldsBig(v.invariant, pos) ? CHECK.holds : CHECK.fails));
    if (v.kind === 'grows') {
      const total = pos.reduce((s, x, i) => s + x * BigInt(v.weights[i]), 0n);
      view.append(el('p', { class: 'check-total' }, CHECK.total, bigNumber(total)));
    }
    if (turn === top) view.append(el('p', { class: 'check-last' }, CHECK.lastTurn));
    // A focused Back or Forward that turns itself off would drop the focus to the page: it goes to the turn's heading
    // instead (not to the other button, where a second Enter would step back the other way) (R1b.1-2).
    const active = view.ownerDocument.activeElement;
    const dropped = (active === back && turn === 0) || (active === forward && turn === top);
    (back as HTMLButtonElement).disabled = turn === 0;
    (forward as HTMLButtonElement).disabled = turn === top;
    if (dropped) heading.focus();
  }

  draw();
  return el(
    'section',
    { class: 'check', 'aria-label': CHECK.title },
    el('div', { class: 'check-controls' }, back, forward, ...jumps),
    form,
    problem,
    view,
  );
}
