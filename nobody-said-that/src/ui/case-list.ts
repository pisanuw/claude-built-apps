/**
 * The case list, `#/cases` (AC-21, AC-22): the 24 cases by chapter, each a link to `#/case/<id>` marked "Not solved
 * yet", "Solved" or "Perfect", with the record kept in this browser, and "Solved N of 24" above. It is drawn from the
 * store each time, and drawn again when another tab of the browser changes the progress.
 */
import { BOOK, CASES } from '../core/cases';
import { caseLabel, LIST_TEXT } from '../core/messages';
import { markOf, type Mark, type Progress } from '../core/progress';
import { el } from './dom';
import type { ProgressStore } from './progress-store';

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

/** Draws the list into `main` and returns its heading and a function that stops listening to other tabs. */
export function renderCaseList(main: HTMLElement, store: ProgressStore): { heading: HTMLElement; stop: () => void } {
  const heading = el('h1', { tabindex: '-1' }, LIST_TEXT.heading);
  const body = el('div', { class: 'case-book' });
  const draw = () => {
    // A redraw from another tab's write must not drop the focus to the page's start (R3.1-2): the link that had it
    // gets it back, without a scroll.
    const active = body.ownerDocument.activeElement;
    const focused = active && body.contains(active) ? active.getAttribute('data-case') : null;
    body.replaceChildren(...listBody(store.read()));
    if (focused) body.querySelector<HTMLElement>(`a[data-case="${focused}"]`)?.focus({ preventScroll: true });
  };
  draw();
  main.replaceChildren(heading, body);
  return { heading, stop: store.subscribe(draw) };
}
