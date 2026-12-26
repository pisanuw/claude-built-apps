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
}

export function createList(on: { run(form: string): void; remove(form: string): void }): PatternList {
  const heading = el('h2', { id: 'list-heading', tabindex: -1 }, 'Patterns you tried');
  const kept = el('p', { class: 'not-kept', hidden: true });
  const body = el('div', { class: 'list-body' });
  const status = el('p', { class: 'list-status', role: 'status' });
  const root = el('section', { class: 'tried', 'aria-labelledby': 'list-heading' }, heading, kept, body, status);

  const render: PatternList['render'] = (list) => {
    // Which of our buttons had the focus, so the new one can have it back.
    const active = document.activeElement as HTMLElement | null;
    const keep = active && body.contains(active) ? { form: active.dataset.form, act: active.dataset.act } : null;
    if (list.length === 0) {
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
  };
}
