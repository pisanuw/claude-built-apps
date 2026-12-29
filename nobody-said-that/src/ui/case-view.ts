/**
 * A case (SPEC section 4, `#/case/<id>`; AC-5 to AC-9, AC-14 to AC-18, AC-23, AC-46, AC-48 to AC-50): the start
 * words, the AI's sentence with each word a button that opens what the AI counted, the numbered lines as toggle
 * buttons, "Retrain", "Start over" and the tries, the message after each retrain, and, once solved, the result with
 * "Send to a friend", the receipt and the memory control.
 */
import { CASES, nextCase } from '../core/cases';
import { judge } from '../core/judge';
import { ACCOUNT_TEXT, CASE_TEXT, caseLabel, FRIEND_TEXT, MEMORY_TEXT, NOT_FOUND, RECEIPT_TEXT, resultLine, SHARE_TEXT, shareText, triesKept, triesLine, WORD_TEXT } from '../core/messages';
import { capitalise, generate, numbered, trace, wordsOf, type Candidate, type Step, type Trace } from '../core/model';
import { better, type Solve } from '../core/progress';
import { el } from './dom';
import { shareControls } from './share';
import { track } from './track';

const sameSet = (a: ReadonlySet<number>, b: ReadonlySet<number>) => a.size === b.size && [...a].every((n) => b.has(n));

/** The memories the control offers (AC-17). */
export const MEMORIES = [1, 2, 3, 4, 5] as const;

export interface CaseView {
  /** The page's heading, which takes the focus when a route opens. */
  heading: HTMLElement;
  /** Another person signed in or out: a save of the last person's solve is no longer shown or offered (AC-34). */
  personChanged(): void;
  /** True while the case shows a result, or holds a solve not seen saved (R5.2-2). */
  solved(): boolean;
  /** Takes the note above the case away (the home page's error line, once the sign-in module has arrived: R5.2-2). */
  clearNote(): void;
}

/**
 * What a case view plays: a case of the book (with its id and "why it was false" sentence), or a friend's notebook
 * from a link (AC-28), which has neither.
 */
export interface Puzzle {
  id?: string;
  start: string;
  lines: readonly string[];
  best: number;
  why?: string;
}

export interface CaseOptions {
  /**
   * Called on each "Retrain" that solves the case, with the lines crossed out and the tries kept (AC-22). A promise
   * answers whether the account kept it: false shows "Not saved to your account." and "Try again" (AC-33).
   */
  onSolved?: (solve: Solve) => Promise<boolean> | void;
  /** A line above the case, such as "You have solved all 24." on the home page (AC-22). */
  note?: string;
  /**
   * A button after the note: "Try again" after "Could not load your progress." (AC-33). A note with one says that
   * something failed, and is drawn in the colour of the page's other failures, not in the success colour (D-105).
   */
  noteAction?: { label: string; run: () => void };
  /** A sentence after "Not saved to your account.", read at each failure: to reload, when that is the way (R5.2-3). */
  notSavedHint?: () => string | null;
  /** A friend's notebook opened from its link: the view sends `link_opened` (AC-39). */
  fromLink?: boolean;
}

let views = 0;

export function renderCase(main: HTMLElement, c: Puzzle, options: CaseOptions = {}): CaseView {
  // A friend's notebook (AC-28): no id, no "why", no progress kept, no "Send to a friend".
  const book = c.id !== undefined ? { id: c.id, why: c.why ?? '' } : null;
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
  const resultText = el('p', { class: 'result-line', 'data-testid': 'result-line', tabindex: '-1' });
  /** The solve the result shows, for "Send to a friend": the lines crossed out and the tries at that moment. */
  let solvedWith = { lines: 0, tries: 0 };
  // Declared before the result, which it reads when the share answers.
  let resultShown = () => false;
  const share = book
    ? shareControls(`${id}-share`, SHARE_TEXT.button, () => shareText(book.id, solvedWith.lines, c.best, solvedWith.tries), () => resultShown(), () =>
        track(win, 'shared', { case: book.id }),
      )
    : null;
  const resultLinks = book
    ? [el('a', { class: 'button-link', href: `#/case/${nextCase(book.id).id}` }, CASE_TEXT.nextCase), share!.button]
    : [
        el('a', { class: 'button-link', href: '#/make' }, FRIEND_TEXT.makeYourOwn),
        el('a', { class: 'button-link secondary-link', href: `#/case/${CASES[0].id}` }, NOT_FOUND.playCaseOne),
      ];
  // A signed-in save that failed (AC-33): said under the result line, with "Try again". The region is on the page
  // from the first draw, so the failure is read when it is written.
  const saveStatus = el('div', { class: 'save-status', role: 'status', 'data-testid': 'save-status' });
  const retrySave = el('button', { type: 'button', class: 'secondary small' }, ACCOUNT_TEXT.tryAgain);
  const saveHint = el('span', {});
  let saveTry = 0;
  let unsaved: Solve | null = null;
  /**
   * The best solve of this view not seen saved yet (R5.3-4): each save sends it, so a better solve whose save failed is
   * not dropped by a worse one whose save works. `record_solve` keeps the better of the two anyway.
   */
  let best: Solve | null = null;
  /**
   * Saves a solve; `again` is "Try again", which keeps the message, and the focus on the button, until it answers. While
   * it saves, the button is marked unavailable with `aria-disabled` and a press does nothing: the `disabled` attribute
   * would make the browser take the focus off it (AC-58, CR-12).
   */
  const save = (solve: Solve, again = false) => {
    const attempt = ++saveTry;
    if (!best || better(solve, best)) best = solve;
    const sent = best;
    if (!again) saveStatus.replaceChildren();
    const answer = options.onSolved?.(sent);
    if (!answer) return;
    void answer.then((ok) => {
      if (attempt !== saveTry) return;
      retrySave.removeAttribute('aria-disabled');
      if (ok) {
        if (best === sent) best = null;
        unsaved = null;
        const hadFocus = saveStatus.contains(main.ownerDocument.activeElement);
        saveStatus.replaceChildren();
        if (hadFocus) resultText.focus();
        return;
      }
      unsaved = sent;
      const hint = options.notSavedHint?.() ?? null;
      saveHint.textContent = hint ? ` ${hint}` : '';
      if (!retrySave.isConnected) saveStatus.replaceChildren(el('p', {}, ACCOUNT_TEXT.notSaved, saveHint, ' ', retrySave));
    });
  };
  retrySave.addEventListener('click', () => {
    if (!unsaved || retrySave.getAttribute('aria-disabled') === 'true') return;
    retrySave.setAttribute('aria-disabled', 'true');
    save(unsaved, true);
  });
  const resultHead = el(
    'div',
    { class: 'result-head' },
    resultText,
    saveStatus,
    book ? el('p', { class: 'why' }, el('span', { class: 'why-label' }, CASE_TEXT.whyLabel), ' ', el('span', { 'data-testid': 'why' }, book.why)) : null,
    el('p', { class: 'result-actions' }, ...resultLinks),
    share?.status,
    share?.fallback,
  );
  const result = el(
    'section',
    { class: 'result', 'aria-label': 'Solved', hidden: true },
    resultHead,
    receipt(firstTrace, startCount, id, book ? RECEIPT_TEXT.heading : FRIEND_TEXT.receiptHeading),
    memoryControl(c, id),
  );
  resultShown = () => !result.hidden;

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
      // S3-7 (b): the AI counted nothing, so its words are plain text and there is nothing to press. The polite
      // region just before it already holds these words, so a screen reader meets them once (R2.2-1, AC-48).
      sentence.replaceChildren(completion.text);
      sentence.setAttribute('aria-hidden', 'true');
      hint.hidden = true;
      return;
    }
    sentence.removeAttribute('aria-hidden');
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
    track(win, 'retrained', { case: c.id ?? 'own' });
    trained = new Set(crossed);
    current = trace(numbered(c.lines, crossed), c.start);
    drawSentence();
    message.textContent = j.message;
    triesText.textContent = triesLine(tries);
    announce.textContent = `${j.completion.text} ${j.message} ${triesLine(tries)}.`;
    result.hidden = !j.solved;
    if (j.solved) {
      solvedWith = { lines: crossed.size, tries };
      track(win, 'solved', { case: c.id ?? 'own', perfect: crossed.size === c.best });
      resultText.textContent = resultLine(crossed.size, c.best, tries);
      share?.reset();
      save({ lines: crossed.size, tries: triesKept(tries) });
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
    // A second "Start over" in a row says "again", so the region's text changes and is read each time (R2.1-3).
    const again = announce.textContent === WORD_TEXT.startedOver(firstTrace.completion.text, false);
    announce.textContent = WORD_TEXT.startedOver(firstTrace.completion.text, again);
    result.hidden = true;
    drawRetrain();
  });

  drawSentence();
  // A case of the book opened, or a friend's notebook from its link (AC-39); a redraw for another person is not one.
  if (book) track(win, 'case_opened', { case: book.id });
  else if (options.fromLink) track(win, 'link_opened', { case: 'own' });
  // One column on a phone. From 960 px wide, two (D-42, D-46): the AI's section at the left and the notebook at the
  // right; below them, "Retrain" and "Start over" at the right and, once solved, the result beside them at the left.
  // The result's head therefore starts where "Retrain" is, however long the notebook (AC-50), and is in view at 1280
  // by 800 for the short cases whatever the fonts (AC-46).
  let note: HTMLElement | null = null;
  if (options.note) {
    note = el('p', { class: options.noteAction ? 'case-note failed' : 'case-note', 'data-testid': 'case-note' }, options.note);
    if (options.noteAction) {
      const action = options.noteAction;
      const b = el('button', { type: 'button', class: 'secondary small' }, action.label);
      b.addEventListener('click', () => action.run());
      note.append(' ', b);
    }
  }
  main.replaceChildren(
    el(
      'div',
      { class: 'case' },
      note,
      book ? null : el('p', { class: 'banner', 'data-testid': 'banner' }, FRIEND_TEXT.banner),
      el('p', { class: 'case-label' }, book ? caseLabel(book.id) : FRIEND_TEXT.label),
      heading,
      el('p', { class: 'intro' }, book ? CASE_TEXT.intro : FRIEND_TEXT.intro),
      // From 960 px the wrapper takes the 'ai' grid area and holds the sticky section inside its row (D-50).
      el('div', { class: 'ai-area' }, sectionAi),
      el(
        'div',
        { class: 'notebook' },
        el('p', { class: 'task' }, CASE_TEXT.task),
        el('ol', { class: 'lines', 'aria-label': CASE_TEXT.linesLabel }, ...lineButtons.map((b) => el('li', {}, b))),
      ),
      el('div', { class: 'actions' }, retrain, startOver, triesText),
      result,
    ),
  );
  return {
    heading,
    solved: () => resultShown() || best !== null,
    personChanged() {
      saveTry++;
      unsaved = null;
      best = null;
      saveStatus.replaceChildren();
    },
    clearNote() {
      if (!note?.isConnected) return;
      const hadFocus = note.contains(main.ownerDocument.activeElement);
      note.remove();
      if (hadFocus) heading.focus({ preventScroll: true });
    },
  };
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
function receipt(first: Trace, startCount: number, id: string, heading: string): HTMLElement {
  const items = first.steps
    .filter((s) => s.chosen.word !== null && !s.cut)
    .map((s, k) => el('li', {}, RECEIPT_TEXT.item(first.completion.words[startCount + k], s.context.join(' '), s.chosen.lines)));
  return el(
    'section',
    { class: 'receipt', 'aria-labelledby': `${id}-receipt` },
    el('h2', { id: `${id}-receipt` }, heading),
    el('p', {}, `${RECEIPT_TEXT.intro} `, el('span', { class: 'receipt-sentence' }, first.completion.text)),
    el('ul', { class: 'receipt-list', 'data-testid': 'receipt' }, ...items),
  );
}

/** AC-17: what the AI says from the whole notebook with a memory of 1 to 5 words. The puzzle is not touched. */
function memoryControl(c: Puzzle, id: string): HTMLElement {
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
