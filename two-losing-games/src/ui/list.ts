/**
 * "Patterns you tried" (AC-20): the list's strategy forms, highest exact drift first, each with its drift and verdict,
 * a button that runs it and a "Remove" button. After "Remove" the focus goes to the list's heading and a status line
 * names the pattern removed (S2-8), so a held Enter removes one entry, not a run of them.
 */
import { exactForPattern } from '../core/drift';
import { byDrift } from '../core/list';
import { formatDrift, verdictOf } from '../core/verdict';
import { el } from './dom';

export const EMPTY_LIST = 'Nothing yet. Play game A to start.';

export interface PatternList {
  root: HTMLElement;
  render(list: readonly string[]): void;
  /** Puts `text` in the list's status line. */
  say(text: string): void;
  /** Moves the focus to the list's heading. */
  focusHeading(): void;
  /** Shows or hides the line that the browser is not keeping the list. */
  notKept(text: string | null): void;
  /** While the account's list loads, `text` stands in place of the list (AC-31); null shows the list again. */
  loading(text: string | null): void;
  /** The account's message under the heading (a failed load or removal, with "Try again"); nothing clears it. */
  note(...nodes: (Node | string)[]): void;
}

export function createList(on: { run(form: string): void; remove(form: string): void }): PatternList {
  const heading = el('h2', { id: 'list-heading', tabindex: -1 }, 'Patterns you tried');
  const kept = el('p', { class: 'not-kept', hidden: true });
  const accountNote = el('p', { class: 'account-note', role: 'status' });
  const body = el('div', { class: 'list-body' });
  const status = el('p', { class: 'list-status', role: 'status' });
  const root = el('section', { class: 'tried', 'aria-labelledby': 'list-heading' }, heading, kept, accountNote, body, status);
  let waiting: string | null = null;
  let last: readonly string[] = [];

  const render: PatternList['render'] = (list) => {
    last = list;
    // Which of our buttons had the focus, so the new one can have it back.
    const active = document.activeElement as HTMLElement | null;
    const keep = active && body.contains(active) ? { form: active.dataset.form, act: active.dataset.act } : null;
    if (waiting !== null) {
      body.replaceChildren(el('p', { class: 'loading' }, waiting));
    } else if (list.length === 0) {
      body.replaceChildren(el('p', { class: 'empty' }, EMPTY_LIST));
    } else {
      body.replaceChildren(
        el(
          'ol',
          { class: 'tried-list' },
          ...byDrift(list).map((form) => {
            const drift = exactForPattern(form).drift;
            const runB = el('button', { type: 'button', class: 'secondary tried-run', 'aria-label': `Run ${form}`, 'data-form': form, 'data-act': 'run' }, form);
            const removeB = el('button', { type: 'button', class: 'secondary tried-remove', 'aria-label': `Remove ${form}`, 'data-form': form, 'data-act': 'remove' }, 'Remove');
            runB.addEventListener('click', () => on.run(form));
            removeB.addEventListener('click', () => on.remove(form));
            return el('li', { 'data-form': form }, runB, el('span', { class: 'tried-drift' }, formatDrift(drift)), el('span', { class: 'tried-verdict' }, verdictOf(drift)), removeB);
          }),
        ),
      );
    }
    if (keep) {
      const again = body.querySelector(`button[data-form="${keep.form}"][data-act="${keep.act}"]`) as HTMLElement | null;
      // Its row is gone (another tab removed it): the heading, as after a Remove here (R2.2-1).
      (again ?? heading).focus({ preventScroll: true });
    }
  };

  return {
    root,
    render,
    say(text) {
      status.replaceChildren(document.createTextNode(text));
    },
    focusHeading() {
      heading.focus({ preventScroll: true });
    },
    notKept(text) {
      kept.textContent = text ?? '';
      kept.hidden = text === null;
    },
    loading(text) {
      waiting = text;
      render(last);
    },
    note(...nodes) {
      accountNote.replaceChildren(...nodes);
    },
  };
}
