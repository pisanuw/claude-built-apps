/**
 * A case (SPEC section 4, `#/case/<id>`; AC-5 to AC-9): the start words, the AI's sentence, the numbered lines as
 * toggle buttons, "Retrain" and "Start over", the message after each retrain, and the result once solved.
 */
import { firstSentence, nextCase, type Case } from '../core/cases';
import { judge } from '../core/judge';
import { CASE_TEXT, caseLabel, resultLine } from '../core/messages';
import { el } from './dom';

const sameSet = (a: ReadonlySet<number>, b: ReadonlySet<number>) => a.size === b.size && [...a].every((n) => b.has(n));

export interface CaseView {
  /** The page's heading, which takes the focus when a route opens. */
  heading: HTMLElement;
}

export function renderCase(main: HTMLElement, c: Case): CaseView {
  const first = firstSentence(c);
  const crossed = new Set<number>();
  /** The lines crossed out when the AI was last trained. */
  let trained = new Set<number>();

  const heading = el('h1', { id: 'case-heading', tabindex: '-1' }, CASE_TEXT.heading);
  const sentence = el('p', { class: 'sentence', 'data-testid': 'sentence' }, first);
  const message = el('p', { class: 'message', 'data-testid': 'message' });
  const lineButtons = c.lines.map((text, i) =>
    el(
      'button',
      { type: 'button', class: 'line', 'aria-pressed': 'false', 'data-line': String(i + 1) },
      el('span', { class: 'line-number' }, `${i + 1}`),
      el('span', { class: 'line-text' }, text),
      // The pressed state tells a screen reader; the word is for the eye.
      el('span', { class: 'line-tag', 'aria-hidden': 'true' }, CASE_TEXT.crossedOut),
    ),
  );
  const retrain = el('button', { type: 'button', class: 'primary', 'aria-disabled': 'true' }, CASE_TEXT.retrain);
  const startOver = el('button', { type: 'button', class: 'secondary' }, CASE_TEXT.startOver);
  const resultText = el('p', { class: 'result-line', 'data-testid': 'result-line' });
  const next = nextCase(c.id);
  const result = el(
    'section',
    { class: 'result', 'aria-label': 'Solved', hidden: true },
    resultText,
    el('p', { class: 'why' }, el('span', { class: 'why-label' }, CASE_TEXT.whyLabel), ' ', el('span', { 'data-testid': 'why' }, c.why)),
    el('a', { class: 'button-link', href: `#/case/${next.id}` }, CASE_TEXT.nextCase),
  );

  const drawRetrain = () => retrain.setAttribute('aria-disabled', String(sameSet(crossed, trained)));
  const drawLine = (button: HTMLButtonElement, n: number) => {
    const out = crossed.has(n);
    button.setAttribute('aria-pressed', String(out));
    button.classList.toggle('crossed', out);
  };

  lineButtons.forEach((button, i) =>
    button.addEventListener('click', () => {
      const n = i + 1;
      if (crossed.has(n)) crossed.delete(n);
      else crossed.add(n);
      drawLine(button, n);
      drawRetrain();
    }),
  );

  retrain.addEventListener('click', () => {
    if (retrain.getAttribute('aria-disabled') === 'true') return;
    const j = judge(c.lines, c.start, crossed, first);
    trained = new Set(crossed);
    sentence.textContent = j.completion.text;
    message.textContent = j.message;
    result.hidden = !j.solved;
    if (j.solved) resultText.textContent = resultLine(crossed.size, c.best);
    drawRetrain();
  });

  startOver.addEventListener('click', () => {
    crossed.clear();
    trained = new Set();
    lineButtons.forEach((button, i) => drawLine(button, i + 1));
    sentence.textContent = first;
    message.textContent = '';
    result.hidden = true;
    drawRetrain();
  });

  main.replaceChildren(
    el('p', { class: 'case-label' }, caseLabel(c.id)),
    heading,
    el('p', { class: 'intro' }, CASE_TEXT.intro),
    el(
      'section',
      { class: 'ai', 'aria-label': 'What the AI said' },
      el('p', { class: 'prompt' }, `${CASE_TEXT.startWords} `, el('strong', { class: 'start', 'data-testid': 'start' }, c.start), `, ${CASE_TEXT.itSaid}`),
      // One polite region: the new sentence and its message are read after "Retrain".
      el('div', { class: 'answer', 'aria-live': 'polite', 'aria-atomic': 'true' }, sentence, message),
    ),
    el('p', { class: 'task' }, CASE_TEXT.task),
    el('ol', { class: 'lines', 'aria-label': CASE_TEXT.linesLabel }, ...lineButtons.map((b) => el('li', {}, b))),
    el('div', { class: 'actions' }, retrain, startOver),
    result,
  );
  return { heading };
}
