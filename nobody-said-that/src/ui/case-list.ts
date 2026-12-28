/**
 * The case list, `#/cases` (AC-21, AC-22): the 24 cases by chapter, each a link to `#/case/<id>` marked "Not solved
 * yet", "Solved" or "Perfect", with the record kept in this browser, and "Solved N of 24" above. It is drawn from the
 * store each time, and drawn again when another tab of the browser changes the progress.
 */
import { BOOK, CASES } from '../core/cases';
import { ACCOUNT_TEXT, caseLabel, LIST_TEXT } from '../core/messages';
import { markOf, type Mark, type Progress } from '../core/progress';
import { el } from './dom';

/** Where the list reads the progress: this browser's, or the account's with its loading and error states (AC-33). */
export interface ListSource {
  state(): 'loading' | 'ready' | 'error';
  read(): Progress;
  retry(): void;
  subscribe(listener: () => void): () => void;
  /** True when "Try again" has already failed to load the sign-in module: the line then says to reload (R5.2-3). */
  reloadAdvised?(): boolean;
}

/** AC-33's "Could not load your progress.", and, once trying again has failed to load the sign-in module, to reload. */
export function loadFailedText(source: Pick<ListSource, 'reloadAdvised'>): string {
  return source.reloadAdvised?.() ? `${ACCOUNT_TEXT.loadFailed} ${ACCOUNT_TEXT.reload}` : ACCOUNT_TEXT.loadFailed;
}

const MARK_TEXT: Record<Mark, string> = { unsolved: LIST_TEXT.unsolved, solved: LIST_TEXT.solved, perfect: LIST_TEXT.perfect };

function listBody(progress: Progress): HTMLElement[] {
  const solved = CASES.filter((c) => progress[c.id]).length;
  const parts: HTMLElement[] = [el('p', { class: 'solved-count', 'data-testid': 'solved-count' }, LIST_TEXT.solvedCount(solved, CASES.length))];
  for (const chapter of BOOK.chapters) {
    const headingId = `chapter-${chapter.number}`;
    const items = CASES.filter((c) => c.chapter === chapter.number).map((c) => {
      const mark = markOf(progress, c);
      const solve = progress[c.id];
      return el(
        'li',
        {},
        el(
          'a',
          { class: `case-link ${mark}`, href: `#/case/${c.id}`, 'data-case': c.id },
          el('span', { class: 'case-link-title' }, el('span', { class: 'case-link-name' }, caseLabel(c.id)), ' ', el('span', { class: 'case-link-start' }, `${c.start} …`)),
          el(
            'span',
            { class: 'case-link-status' },
            el('span', { class: 'case-link-mark', 'data-testid': 'mark' }, MARK_TEXT[mark]),
            solve ? ' ' : null,
            solve ? el('span', { class: 'case-link-record', 'data-testid': 'record' }, LIST_TEXT.record(solve.lines, c.best, solve.tries)) : null,
          ),
        ),
      );
    });
    parts.push(
      el(
        'section',
        { class: 'chapter', 'aria-labelledby': headingId },
        el('h2', { id: headingId }, LIST_TEXT.chapter(chapter.number, chapter.title)),
        el('ol', { class: 'case-list' }, ...items),
      ),
    );
  }
  return parts;
}

/** "Loading your cases..." or "Could not load your progress." with "Try again" (AC-33). */
export function accountState(source: Pick<ListSource, 'state' | 'retry' | 'reloadAdvised'>): HTMLElement[] {
  if (source.state() === 'loading') return [el('p', { class: 'account-state', 'data-testid': 'account-state' }, ACCOUNT_TEXT.loading)];
  const again = el('button', { type: 'button', class: 'secondary small', 'data-retry': 'load' }, ACCOUNT_TEXT.tryAgain);
  again.addEventListener('click', () => source.retry());
  return [el('p', { class: 'account-state', 'data-testid': 'account-state' }, loadFailedText(source), ' ', again)];
}

/** Draws the list into `main` and returns its heading and a function that stops listening for changes. */
export function renderCaseList(main: HTMLElement, source: ListSource): { heading: HTMLElement; stop: () => void } {
  const heading = el('h1', { tabindex: '-1' }, LIST_TEXT.heading);
  const body = el('div', { class: 'case-book' });
  const draw = () => {
    // A redraw (another tab's write, the account's records arriving) must not drop the focus to the page's start
    // (R3.1-2): the link that had it gets it back, and so does "Try again", without a scroll.
    const active = body.ownerDocument.activeElement;
    const focused = active && body.contains(active) ? (active.getAttribute('data-case') ?? (active.hasAttribute('data-retry') ? 'retry' : null)) : null;
    body.replaceChildren(...(source.state() === 'ready' ? listBody(source.read()) : accountState(source)));
    if (focused === 'retry') (body.querySelector<HTMLElement>('[data-retry]') ?? heading).focus({ preventScroll: true });
    else if (focused) body.querySelector<HTMLElement>(`a[data-case="${focused}"]`)?.focus({ preventScroll: true });
  };
  draw();
  main.replaceChildren(heading, body);
  return { heading, stop: source.subscribe(draw) };
}
