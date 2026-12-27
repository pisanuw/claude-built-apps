/**
 * A case (SPEC section 4, `#/case/<id>`; AC-5 to AC-9, AC-14 to AC-18, AC-46): the start words, the AI's sentence
 * with each word a button that opens what the AI counted, the numbered lines as toggle buttons, "Retrain", "Start
 * over" and the tries, the message after each retrain, and, once solved, the result, the receipt and the memory
 * control.
 */
import { nextCase, type Case } from '../core/cases';
import { judge } from '../core/judge';
import { CASE_TEXT, caseLabel, MEMORY_TEXT, RECEIPT_TEXT, resultLine, triesLine, WORD_TEXT } from '../core/messages';
import { capitalise, generate, numbered, trace, wordsOf, type Candidate, type Step, type Trace } from '../core/model';
import { el } from './dom';

const sameSet = (a: ReadonlySet<number>, b: ReadonlySet<number>) => a.size === b.size && [...a].every((n) => b.has(n));

/** The memories the control offers (AC-17). */
export const MEMORIES = [1, 2, 3, 4, 5] as const;

export interface CaseView {
  /** The page's heading, which takes the focus when a route opens. */
  heading: HTMLElement;
}

let views = 0;

export function renderCase(main: HTMLElement, c: Case): CaseView {
  const id = `case-${++views}`;
  const win = main.ownerDocument.defaultView;
  const startCount = wordsOf(c.start).length;
  const firstTrace = trace(numbered(c.lines), c.start);
  const crossed = new Set<number>();
  /** The lines crossed out when the AI was last trained. */
  let trained = new Set<number>();
  /** What the AI last said, with every pick (AC-14 reads the lines it was last trained on). */
  let current: Trace = firstTrace;
  let tries = 0;

  const heading = el('h1', { id: 'case-heading', tabindex: '-1' }, CASE_TEXT.heading);
  const sentence = el('p', { class: 'sentence', 'data-testid': 'sentence' });
  const hint = el('p', { class: 'hint', 'data-testid': 'hint' }, WORD_TEXT.hint);
  const panel = el('div', { class: 'panel', id: `${id}-panel`, role: 'region', 'aria-label': WORD_TEXT.panelLabel, tabindex: '-1', hidden: true });
  const message = el('p', { class: 'message', 'data-testid': 'message' });
  // The polite region holds the AI's current sentence as one text from the first draw, just before the visible
  // sentence, whose words are buttons named "Why "fly"?" (R2.1-4, CR-2 (a)). After each "Retrain" it holds the
  // sentence, the message and the tries, which change on every press, so a retrain with the same outcome is read
  // again (R1.1-4, D-27); after "Start over", the first sentence again (R2.1-3, CR-2 (b)).
  const announce = el(
    'div',
    { class: 'visually-hidden', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-testid': 'announce' },
    firstTrace.completion.text,
  );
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
  const triesText = el('p', { class: 'tries', 'data-testid': 'tries' }, triesLine(0));
  const resultText = el('p', { class: 'result-line', 'data-testid': 'result-line' });
  const next = nextCase(c.id);
  const resultHead = el(
    'div',
    { class: 'result-head' },
    resultText,
    el('p', { class: 'why' }, el('span', { class: 'why-label' }, CASE_TEXT.whyLabel), ' ', el('span', { 'data-testid': 'why' }, c.why)),
    el('a', { class: 'button-link', href: `#/case/${next.id}` }, CASE_TEXT.nextCase),
  );
  const result = el('section', { class: 'result', 'aria-label': 'Solved', hidden: true }, resultHead, receipt(firstTrace, startCount, id), memoryControl(c, id));

  // ---- The sentence, its words as buttons, and the word panel (AC-14) ----

  let openWord: HTMLButtonElement | null = null;

  const closePanel = (focusWord: boolean) => {
    if (!openWord) return;
    const word = openWord;
    openWord = null;
    panel.hidden = true;
    panel.replaceChildren();
    word.setAttribute('aria-expanded', 'false');
    if (focusWord) word.focus();
  };

  const openPanel = (word: HTMLButtonElement, step: Step) => {
    if (openWord) closePanel(false);
    openWord = word;
    word.setAttribute('aria-expanded', 'true');
    panel.replaceChildren(...panelContent(step, word.getAttribute('aria-label') as string));
    const close = el('button', { type: 'button', class: 'secondary small' }, WORD_TEXT.close);
    close.addEventListener('click', () => closePanel(true));
    panel.append(close);
    panel.hidden = false;
    panel.focus();
  };

  const drawSentence = () => {
    closePanel(false);
    const { completion, steps } = current;
    if (completion.ending === 'unknown') {
      // S3-7 (b): the AI counted nothing, so its words are plain text and there is nothing to press.
      sentence.replaceChildren(completion.text);
      hint.hidden = true;
      return;
    }
    hint.hidden = false;
    const shown = [...completion.words];
    shown[0] = capitalise(shown[0]);
    const parts: (Node | string)[] = [shown.slice(0, startCount).join(' ')];
    const wordButton = (text: string, label: string, step: Step) => {
      const b = el('button', { type: 'button', class: 'word', 'aria-label': label, 'aria-expanded': 'false', 'aria-controls': panel.id }, text);
      b.addEventListener('click', () => (openWord === b ? closePanel(true) : openPanel(b, step)));
      return b;
    };
    steps.forEach((step, k) => {
      const last = k === steps.length - 1;
      if (!last) {
        const text = shown[startCount + k];
        parts.push(' ', wordButton(text, WORD_TEXT.why(text), step));
      } else {
        const mark = completion.ending === 'cut' ? '…' : '.';
        parts.push(wordButton(mark, WORD_TEXT.whyStop, step));
      }
    });
    sentence.replaceChildren(...parts);
  };

  const sectionAi = el(
    'section',
    { class: 'ai', 'aria-label': 'What the AI said' },
    el('p', { class: 'prompt' }, `${CASE_TEXT.startWords} `, el('strong', { class: 'start', 'data-testid': 'start' }, c.start), `, ${CASE_TEXT.itSaid}`),
    announce,
    sentence,
    hint,
    panel,
    message,
  );
  // Escape closes the panel wherever the focus is in this part of the page, and gives the focus back to the word.
  sectionAi.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openWord) {
      e.preventDefault();
      closePanel(true);
    }
  });

  // ---- The lines, "Retrain" and "Start over" ----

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
    const j = judge(c.lines, c.start, crossed);
    tries++;
    trained = new Set(crossed);
    current = trace(numbered(c.lines, crossed), c.start);
    drawSentence();
    message.textContent = j.message;
    triesText.textContent = triesLine(tries);
    announce.textContent = `${j.completion.text} ${j.message} ${triesLine(tries)}.`;
    result.hidden = !j.solved;
    if (j.solved) {
      resultText.textContent = resultLine(crossed.size, c.best, tries);
      bringIntoView(resultHead, win);
    }
    drawRetrain();
  });

  startOver.addEventListener('click', () => {
    crossed.clear();
    trained = new Set();
    current = firstTrace;
    lineButtons.forEach((button, i) => drawLine(button, i + 1));
    drawSentence();
    message.textContent = '';
    announce.textContent = WORD_TEXT.startedOver(firstTrace.completion.text);
    result.hidden = true;
    drawRetrain();
  });

  drawSentence();
  // One column on a phone. From 960 px wide, two (D-42): the AI and the result at the left, the notebook and its
  // buttons at the right, so the result's head is in view at 1280 by 800 whatever the fonts (AC-46).
  main.replaceChildren(
    el(
      'div',
      { class: 'case' },
      el('p', { class: 'case-label' }, caseLabel(c.id)),
      heading,
      el('p', { class: 'intro' }, CASE_TEXT.intro),
      sectionAi,
      el(
        'div',
        { class: 'notebook' },
        el('p', { class: 'task' }, CASE_TEXT.task),
        el('ol', { class: 'lines', 'aria-label': CASE_TEXT.linesLabel }, ...lineButtons.map((b) => el('li', {}, b))),
        el('div', { class: 'actions' }, retrain, startOver, triesText),
      ),
      result,
    ),
  );
  return { heading };
}

/**
 * The panel's content for one pick: what the AI looked at, every candidate with its count, most frequent first, the
 * chosen one marked, and the tie or the cut. It names no line number (AC-14).
 */
function panelContent(step: Step, title: string): HTMLElement[] {
  // Every case and link has two start words, so the AI always looked at one word or more.
  const lookedAt = WORD_TEXT.after(step.context.join(' '));
  // At a cut, the top candidate was not written, so nothing is marked chosen.
  const isChosen = (cand: Candidate) => !step.cut && cand === step.chosen;
  const list = el(
    'ul',
    { class: 'candidates', 'data-testid': 'candidates' },
    ...step.candidates.map((cand) =>
      el(
        'li',
        { class: isChosen(cand) ? 'chosen' : undefined },
        el('span', { class: 'cand-word' }, cand.word ?? WORD_TEXT.endOfSentence),
        ' ',
        el('span', { class: 'cand-count' }, WORD_TEXT.times(cand.count)),
        isChosen(cand) ? ' ' : null,
        isChosen(cand) ? el('strong', { class: 'cand-chosen' }, `(${WORD_TEXT.chosen})`) : null,
      ),
    ),
  );
  const note = step.cut ? WORD_TEXT.stopped : step.tie ? WORD_TEXT.tie : null;
  const parts: HTMLElement[] = [el('p', { class: 'panel-title' }, title), el('p', { 'data-testid': 'panel-context' }, lookedAt), list];
  if (note) parts.push(el('p', { class: 'panel-note', 'data-testid': 'panel-note' }, note));
  return parts;
}

/** AC-16: each word of the first (false) sentence after the start words, with the lines it came from. */
function receipt(first: Trace, startCount: number, id: string): HTMLElement {
  const items = first.steps
    .filter((s) => s.chosen.word !== null && !s.cut)
    .map((s, k) => el('li', {}, RECEIPT_TEXT.item(first.completion.words[startCount + k], s.context.join(' '), s.chosen.lines)));
  return el(
    'section',
    { class: 'receipt', 'aria-labelledby': `${id}-receipt` },
    el('h2', { id: `${id}-receipt` }, RECEIPT_TEXT.heading),
    el('p', {}, `${RECEIPT_TEXT.intro} `, el('span', { class: 'receipt-sentence' }, first.completion.text)),
    el('ul', { class: 'receipt-list', 'data-testid': 'receipt' }, ...items),
  );
}

/** AC-17: what the AI says from the whole notebook with a memory of 1 to 5 words. The puzzle is not touched. */
function memoryControl(c: Case, id: string): HTMLElement {
  const select = el('select', { id: `${id}-memory`, 'data-testid': 'memory' }, ...MEMORIES.map((m) => el('option', { value: String(m), selected: m === 2 }, MEMORY_TEXT.option(m))));
  const said = el('span', { class: 'memory-sentence', 'data-testid': 'memory-sentence' });
  const intro = el('span', {});
  const draw = () => {
    const m = Number(select.value);
    intro.textContent = `${MEMORY_TEXT.said(m)} `;
    said.textContent = generate(c.lines, c.start, m).text;
  };
  select.addEventListener('change', draw);
  draw();
  return el(
    'details',
    { class: 'memory' },
    el('summary', {}, MEMORY_TEXT.summary),
    el('p', { class: 'memory-field' }, el('label', { for: select.id }, MEMORY_TEXT.label), ' ', select),
    el('p', { 'aria-live': 'polite' }, intro, said),
  );
}

/**
 * AC-46: when the result's head (its first line, why it was false, "Next case") is not wholly in view after
 * "Retrain" (a phone), scroll the least that shows it; the focus stays on "Retrain". When it is in view already,
 * nothing moves.
 */
function bringIntoView(head: HTMLElement, win: Window | null): void {
  if (!win) return;
  // The whole head, not only its first line: "Why it was false:" and "Next case" must show too (R2.1-2).
  const r = head.getBoundingClientRect();
  if (r.top >= 0 && r.bottom <= win.innerHeight) return;
  head.scrollIntoView({ block: 'nearest' });
}
