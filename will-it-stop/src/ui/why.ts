/**
 * `#/why`, "Why can't a computer just tell you?" (SPEC AC-32): the visitor is the referee, Contrary asks about
 * itself, and either answer turns out wrong. Then why that means no program can judge every program (Turing, 1936),
 * and how this game's referee gets round it. Fixed text and two buttons; nothing is stored.
 */
import { WHY } from '../core/messages';
import { el } from './dom';

export function whyScreen(): HTMLElement {
  const outcome = el('p', { class: 'why-outcome', role: 'status' });
  const lesson = el('div', { class: 'why-lesson', hidden: true }, ...WHY.lesson.map((s) => el('p', {}, s)));
  const answer = (said: 'stop' | 'never') => {
    outcome.textContent = said === 'stop' ? WHY.saidStop : WHY.saidNever;
    lesson.hidden = false;
  };
  return el(
    'section',
    { class: 'why', 'aria-labelledby': 'why-heading' },
    el('h2', { id: 'why-heading', tabindex: '-1' }, WHY.title),
    el('p', { class: 'why-question' }, WHY.question),
    el('div', { class: 'card' }, el('p', { class: 'why-program-label' }, `${WHY.programLabel}:`), el('ol', { class: 'program' }, ...WHY.program.map((s) => el('li', {}, s)))),
    el(
      'div',
      { class: 'table' },
      el(
        'div',
        { class: 'sides' },
        el('button', { type: 'button', class: 'side', onclick: () => answer('stop') }, WHY.stop),
        el('button', { type: 'button', class: 'side', onclick: () => answer('never') }, WHY.never),
      ),
    ),
    outcome,
    lesson,
  );
}
