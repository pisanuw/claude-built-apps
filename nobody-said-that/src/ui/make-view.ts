/**
 * Make your own, `#/make` (AC-24 to AC-27): a box for a notebook, the rules it must pass, what the AI says that is in
 * none of its lines, the fewest lines a friend must cross out, and "Make a link". The notebook stays in this tab
 * (`sessionStorage`, so it survives a reload) and in the link; nothing is sent to HintWise (section 5).
 */
import { caseById } from '../core/cases';
import { linkFor } from '../core/link';
import { MAKE_TEXT } from '../core/messages';
import { checkNotebook, thingsNobodySaid, type Untold } from '../core/notebook';
import { fewest } from '../core/solver';
import { el } from './dom';
import { reveal, shareControls } from './share';
import { track } from './track';

/** Where the notebook being written is kept for this tab (AC-24; milestone 5 clears it on "Sign out", AC-34). */
export const DRAFT_KEY = 'nobody-said-that.draft';

/** The example: case 01's lines, the Penguins (AC-24). */
export const exampleText = () => caseById('01')!.lines.join('\n');

function readDraft(win: Window): string {
  try {
    return win.sessionStorage.getItem(DRAFT_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeDraft(win: Window, text: string): void {
  try {
    if (text === '') win.sessionStorage.removeItem(DRAFT_KEY);
    else win.sessionStorage.setItem(DRAFT_KEY, text);
  } catch {
    // A blocked store: the draft lasts as long as the page.
  }
}

let views = 0;

export function renderMake(main: HTMLElement): { heading: HTMLElement } {
  const id = `make-${++views}`;
  const win = main.ownerDocument.defaultView ?? window;
  const heading = el('h1', { tabindex: '-1' }, MAKE_TEXT.heading);
  const box = el('textarea', { id: `${id}-box`, class: 'notebook-box', rows: '8', spellcheck: 'true', 'data-testid': 'notebook-box' });
  box.value = readDraft(win);
  const example = el('button', { type: 'button', class: 'secondary' }, MAKE_TEXT.example);
  const problems = el('ul', { class: 'problems', 'data-testid': 'problems', hidden: true });
  const untoldList = el('ul', { class: 'untold-list', 'data-testid': 'untold' });
  const untoldNote = el('p', { class: 'untold-note', 'data-testid': 'untold-note' });
  const untold = el('section', { class: 'untold', 'aria-labelledby': `${id}-untold`, hidden: true }, el('h2', { id: `${id}-untold` }, MAKE_TEXT.untoldHeading), untoldList, untoldNote);
  const fewestText = el('p', { class: 'fewest', 'data-testid': 'fewest' });
  // Each choice is read from a polite region that is on the page from the first draw, never inside a hidden part, and
  // that names the sentence, so its text changes at every choice, two with the same number included (AC-53, R4.1-2).
  // The focus stays on the sentence's button.
  const announce = el('p', { class: 'visually-hidden', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-testid': 'make-announce' });

  /** The valid lines on screen, and the sentence chosen from them. */
  let lines: string[] = [];
  let chosen: Untold | null = null;
  const share = shareControls(`${id}-share`, MAKE_TEXT.makeLink, () => linkFor(chosen!.start, lines), () => chosen !== null && box.isConnected, () =>
    track(win, 'link_made', { case: 'own' }),
  );
  const chosenArea = el('div', { class: 'chosen', hidden: true }, fewestText, el('p', { class: 'result-actions' }, share.button), share.status, share.fallback);

  const choose = (item: Untold, button: HTMLButtonElement) => {
    // The same sentence again is not a new choice: nothing changes.
    if (chosen === item) return;
    chosen = item;
    for (const b of untoldList.querySelectorAll('button.untold-item')) b.setAttribute('aria-pressed', String(b === button));
    const { best } = fewest(lines, item.start);
    share.reset();
    fewestText.textContent = best === 'more than 4' ? MAKE_TEXT.tangled : MAKE_TEXT.fewest(best);
    share.button.hidden = best === 'more than 4';
    // The answer goes right under the sentence pressed, and the page then moves the least that shows all of it, so
    // the player sees it where they pressed, on a phone and on a laptop window (AC-52).
    button.after(chosenArea);
    chosenArea.hidden = false;
    reveal(chosenArea, win);
    announce.textContent = MAKE_TEXT.chosen(item.sentence, fewestText.textContent);
  };

  const compute = () => {
    chosen = null;
    chosenArea.hidden = true;
    share.reset();
    // A region that still named the last choice would say something the page no longer shows.
    announce.textContent = '';
    // Back to its place below the list, hidden, until a sentence is chosen.
    announce.before(chosenArea);
    const check = checkNotebook(box.value);
    // Nothing below is computed until every line passes (AC-24).
    problems.replaceChildren(...(check.ok ? [] : check.problems.map((p) => el('li', {}, p))));
    problems.hidden = check.ok || check.problems.length === 0;
    untold.hidden = !check.ok;
    if (!check.ok) {
      lines = [];
      untoldList.replaceChildren();
      return;
    }
    lines = check.lines;
    const found = thingsNobodySaid(lines);
    untoldList.replaceChildren(
      ...found.map((item) => {
        const b = el('button', { type: 'button', class: 'untold-item', 'aria-pressed': 'false' }, item.sentence);
        b.addEventListener('click', () => choose(item, b));
        return el('li', {}, b);
      }),
    );
    untoldNote.textContent = found.length > 0 ? MAKE_TEXT.untoldNote : MAKE_TEXT.none;
  };

  // "Show me an example" fills an empty box. With lines in it, the page asks first, and "Keep my lines" (the first
  // button, which takes the focus) leaves them as they are (AC-54).
  const keep = el('button', { type: 'button', class: 'secondary' }, MAKE_TEXT.keepLines);
  const replace = el('button', { type: 'button', class: 'secondary' }, MAKE_TEXT.replaceLines);
  const ask = el(
    'div',
    { class: 'replace-ask', role: 'group', 'aria-labelledby': `${id}-ask`, 'data-testid': 'replace-ask', hidden: true },
    el('p', { id: `${id}-ask` }, MAKE_TEXT.replaceAsk),
    el('p', { class: 'result-actions' }, keep, replace),
  );
  const showExample = () => {
    ask.hidden = true;
    box.value = exampleText();
    writeDraft(win, box.value);
    compute();
  };
  box.addEventListener('input', () => {
    ask.hidden = true;
    writeDraft(win, box.value);
    compute();
  });
  example.addEventListener('click', () => {
    if (box.value.trim() === '') {
      showExample();
      return;
    }
    ask.hidden = false;
    keep.focus();
  });
  keep.addEventListener('click', () => {
    ask.hidden = true;
    example.focus();
  });
  replace.addEventListener('click', () => {
    showExample();
    example.focus();
  });
  ask.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      ask.hidden = true;
      example.focus();
    }
  });
  compute();

  main.replaceChildren(
    el(
      'div',
      { class: 'make' },
      heading,
      el('p', { class: 'intro' }, MAKE_TEXT.instruction),
      el('p', { class: 'box-field' }, el('label', { for: box.id }, MAKE_TEXT.boxLabel), box),
      el('p', {}, example),
      ask,
      problems,
      untold,
      chosenArea,
      announce,
    ),
  );
  return { heading };
}
