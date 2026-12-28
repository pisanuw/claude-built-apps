/**
 * How it works and privacy, `#/how` (AC-38): the counting rule, worked through case 1 (the Penguins) step by step from
 * the model's own trace, so the page cannot say a count the AI does not make; what large chatbots share with it and
 * what they do not; and "What is kept", SPEC section 5's P-1 to P-7 word for word, as on `#/data`.
 */
import { CASES } from '../core/cases';
import { DATA_TEXT, HOW_TEXT, PRIVACY, WORD_TEXT } from '../core/messages';
import { numbered, trace, type Step } from '../core/model';
import { el } from './dom';

/** "\"fly\" 2 times and \"swim\" 1 time": every candidate of a step, most frequent first, as the word panel lists them. */
export function counted(step: Step): string {
  const parts = step.candidates.map((c) => HOW_TEXT.candidate(c.word, WORD_TEXT.times(c.count)));
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** One sentence for each step of the AI's first sentence on case 1, with the tie said where there is one. */
export function exampleSteps(): { sentence: string; steps: string[]; lines: readonly string[]; start: string } {
  const c = CASES[0];
  const t = trace(numbered(c.lines), c.start);
  const steps = t.steps.map((step) => {
    const context = step.context.join(' ');
    const text = step.chosen.word === null ? HOW_TEXT.stop(context, counted(step)) : HOW_TEXT.step(context, counted(step), `"${step.chosen.word}"`);
    return step.tie ? `${text} ${WORD_TEXT.tie}` : text;
  });
  return { sentence: t.completion.text, steps, lines: c.lines, start: c.start };
}

export function renderHow(main: HTMLElement): { heading: HTMLElement } {
  const heading = el('h1', { tabindex: '-1' }, HOW_TEXT.heading);
  const ex = exampleSteps();
  main.replaceChildren(
    el(
      'div',
      { class: 'how' },
      heading,
      el('p', { class: 'how-rule', 'data-testid': 'how-rule' }, HOW_TEXT.rule),
      el('p', {}, HOW_TEXT.tie),
      el(
        'section',
        { class: 'how-example', 'aria-labelledby': 'how-example-heading' },
        el('h2', { id: 'how-example-heading' }, CASES[0].start),
        el('p', {}, HOW_TEXT.exampleIntro),
        el('ol', { class: 'how-lines', 'data-testid': 'how-lines' }, ...ex.lines.map((line) => el('li', {}, line))),
        el('p', {}, HOW_TEXT.exampleAsk(ex.start)),
        el('ol', { class: 'how-steps', 'data-testid': 'how-steps' }, ...ex.steps.map((s) => el('li', {}, s))),
        el('p', { 'data-testid': 'how-said' }, HOW_TEXT.exampleSaid(ex.sentence)),
        el('p', {}, HOW_TEXT.exampleFix),
        el('p', {}, el('a', { class: 'button-link', href: `#/case/${CASES[0].id}` }, HOW_TEXT.play)),
      ),
      el(
        'section',
        { class: 'how-big', 'aria-labelledby': 'how-big-heading' },
        el('h2', { id: 'how-big-heading' }, HOW_TEXT.bigHeading),
        el('p', {}, HOW_TEXT.bigger, ' ', HOW_TEXT.likely),
        el('p', {}, HOW_TEXT.bigNote),
      ),
      el(
        'section',
        { class: 'kept', 'aria-labelledby': 'how-kept-heading', 'data-testid': 'kept' },
        el('h2', { id: 'how-kept-heading' }, HOW_TEXT.privacyHeading),
        ...PRIVACY.map((text) => el('p', {}, text)),
        el('p', {}, el('a', { href: '#/data' }, DATA_TEXT.link), ` ${HOW_TEXT.privacyMore}`),
      ),
    ),
  );
  return { heading };
}
