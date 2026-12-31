/**
 * The goals panel (AC-23): the six goals of SPEC section 3, "N of 6 solved", each solved goal with the pattern that
 * solves it, a "Hint" button on each unsolved one, and a status line that names a goal when it is solved. Built once and
 * updated in place, so an open hint and the focus survive every run.
 */
import { GOALS, type GoalId } from '../core/goals';
import { el } from './dom';

export interface GoalsPanel {
  root: HTMLElement;
  /** Shows `solved`; with `announce`, the status line names the goals that were not solved before. */
  update(solved: ReadonlyMap<GoalId, string>, announce: boolean): void;
}

/** `solved` hears each goal the player solves (one announced as new), for the game's events (AC-39). */
export function createGoals(on: { solved?: (goal: GoalId) => void } = {}): GoalsPanel {
  const count = el('p', { class: 'goal-count' });
  const status = el('p', { class: 'goal-status', role: 'status' });
  const heading = el('h2', { id: 'goals-heading', tabindex: -1 }, 'Goals');
  const rows = GOALS.map((g) => {
    const state = el('span', { class: 'goal-state' });
    const hint = el('p', { class: 'hint', id: `hint-${g.id}`, hidden: true }, g.hint);
    const hintButton = el('button', { type: 'button', class: 'secondary hint-button', 'aria-expanded': 'false', 'aria-controls': `hint-${g.id}`, 'aria-label': `Hint: ${g.words}` }, 'Hint');
    hintButton.addEventListener('click', () => {
      hint.hidden = !hint.hidden;
      hintButton.setAttribute('aria-expanded', String(!hint.hidden));
    });
    const li = el('li', { class: 'goal', 'data-goal': g.id }, el('p', { class: 'goal-words' }, el('strong', {}, g.words), ' ', state), hintButton, hint);
    return { g, li, state, hint, hintButton };
  });
  const root = el('section', { class: 'goals', 'aria-labelledby': 'goals-heading' }, heading, count, el('ol', { class: 'goal-list' }, ...rows.map((r) => r.li)), status);
  let before = new Set<GoalId>();

  return {
    root,
    update(solved, announce) {
      const newly: string[] = [];
      const ids: GoalId[] = [];
      for (const r of rows) {
        const by = solved.get(r.g.id);
        r.li.classList.toggle('solved', by !== undefined);
        if (by !== undefined) {
          r.state.textContent = `Solved with ${by}.`;
          if (r.li.contains(document.activeElement)) heading.focus({ preventScroll: true });
          r.hintButton.hidden = true;
          r.hint.hidden = true;
          r.hintButton.setAttribute('aria-expanded', 'false');
          if (!before.has(r.g.id)) {
            newly.push(r.g.words);
            ids.push(r.g.id);
          }
        } else {
          r.state.textContent = 'Not solved yet.';
          r.hintButton.hidden = false;
        }
      }
      count.textContent = `${solved.size} of 6 solved`;
      if (announce && newly.length > 0) {
        status.textContent = `Goal solved: ${newly.join('; ')}.`;
        for (const id of ids) on.solved?.(id);
      }
      before = new Set(solved.keys());
    },
  };
}
