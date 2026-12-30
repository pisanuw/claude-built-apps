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
  /**
   * The account's lines under the heading (a failed load, save or removal with "Try again", the full-list message), one
   * line per `key`: a line replaces only the line of its own key, and `note(key)` with nothing takes that line away, so
   * a second message never wipes another pattern's "Try again" (R4.2-3).
   */
  note(key: string, ...nodes: (Node | string)[]): void;
  /** Takes away every line, or only those whose key starts with `prefix`. */
  clearNotes(prefix?: string): void;
  /**
   * The question about the patterns kept in this browser (AC-55): with a number, it asks; null takes it away. The
   * question's words are in a status line, announced; its two buttons sit outside it.
   */
  question(n: number | null): void;
}

/** The question of AC-55, word for word, with N. */
export function questionText(n: number): string {
  return `This browser has patterns that are not in your account: ${n.toLocaleString('en-US')}. Add them to your account?`;
}

export function createList(on: { run(form: string): void; remove(form: string): void; add?(): void; keep?(): void }): PatternList {
  const heading = el('h2', { id: 'list-heading', tabindex: -1 }, 'Patterns you tried');
  const kept = el('p', { class: 'not-kept', hidden: true });
  const accountNote = el('p', { class: 'account-note', role: 'status' });
  const body = el('div', { class: 'list-body' });
  const status = el('p', { class: 'list-status', role: 'status' });
  // The question's line is always there (empty when nothing is asked), so its words are announced when they come.
  const askLine = el('p', { class: 'browser-question', role: 'status', id: 'browser-question' });
  const addB = el('button', { type: 'button', class: 'primary' }, 'Add them');
  const keepB = el('button', { type: 'button', class: 'secondary' }, 'Keep them on this browser');
  const askActions = el('div', { class: 'browser-question-actions', role: 'group', 'aria-labelledby': 'browser-question', hidden: true }, addB, keepB);
  addB.addEventListener('click', () => on.add?.());
  keepB.addEventListener('click', () => on.keep?.());
  const root = el('section', { class: 'tried', 'aria-labelledby': 'list-heading' }, heading, kept, accountNote, askLine, askActions, body, status);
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
    note(key, ...nodes) {
      const old = [...accountNote.children].find((c) => (c as HTMLElement).dataset.note === key);
      if (nodes.length === 0) {
        old?.remove();
        return;
      }
      // A line handed in whole (a "not saved" line the page keeps, to take away on its answer) is the line itself.
      const only = nodes.length === 1 && nodes[0] instanceof HTMLElement ? (nodes[0] as HTMLElement) : null;
      const line = only ?? el('span', {}, ...nodes);
      line.classList.add('note-line');
      line.dataset.note = key;
      if (old) old.replaceWith(line);
      else accountNote.append(line);
    },
    clearNotes(prefix = '') {
      for (const c of [...accountNote.children]) if (((c as HTMLElement).dataset.note ?? '').startsWith(prefix)) c.remove();
    },
    question(n) {
      if (n === null) {
        askLine.replaceChildren();
        askActions.hidden = true;
        return;
      }
      const text = questionText(n);
      // The same words are not said again at every redraw of the list.
      if (askLine.textContent !== text) askLine.replaceChildren(document.createTextNode(text));
      askActions.hidden = false;
    },
  };
}
