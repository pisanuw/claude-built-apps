/**
 * "Show how it was found" (AC-46, AC-47): the dynamic program behind the best setting, written out. A table lists each
 * break position some allowed setting reaches, the word there, the best total up to it, the position its last line
 * starts after, and whether it lies on the optimal path; following "from" back from the end gives the best setting.
 * "Step" and "Back" go through the positions one at a time: the lines that could end there with their cost, the best
 * marked, and that line highlighted in the paragraph. Everything is a button or a focusable box, announced in a live
 * region; the table scrolls inside its own box.
 */
import { dpTable, type AnyLine, type DpTable, type TableRow } from '../core/model';
import type { Level } from '../levels';
import { h } from './dom';

export interface DpDeps {
  readonly fmt: (n: number) => string;
  readonly stateWords: (line: AnyLine) => string;
}

let panels = 0;

export function renderDpPanel(level: Level, deps: DpDeps): HTMLElement {
  const id = `dp-${++panels}`;
  const s = level.scoring;
  const n = s.words.length;
  const quote = (k: number) => `“${s.words[k - 1]}”`;
  const where = (k: number) => (k === 0 ? 'the start' : k === n ? 'the end' : `${quote(k)} (${k})`);

  const toggle = h('button', { type: 'button', class: 'button', 'aria-expanded': 'false', 'aria-controls': id }, 'Show how it was found');
  const body = h('div', { class: 'dp-body', id, hidden: '' });
  const panel = h('section', { class: 'dp', 'aria-label': 'How the best setting was found' }, toggle, body);
  let table: DpTable | null = null;
  let at = -1;

  const back = h('button', { type: 'button', class: 'button' }, '◀ Back');
  const step = h('button', { type: 'button', class: 'button primary' }, 'Step ▶');
  const status = h('span', { class: 'dp-status' });
  const live = h('p', { class: 'dp-live', 'aria-live': 'polite' });
  const text = h('p', { class: `dp-text${s.model === 'badness' ? ' serif' : ''}`, 'aria-hidden': 'true' },
    ...s.words.flatMap((w, i) => [...(i ? [' '] : []), h('span', { class: 'dw', 'data-i': String(i) }, w)]));
  const cands = h('ol', { class: 'dp-cands', 'aria-label': 'Lines that could end here' });
  const tbody = h('tbody', {});
  const box = h('div', { class: 'dp-box', tabindex: '0', role: 'region', 'aria-label': 'The table of break positions (scrolls)' },
    h('table', { class: 'dp-table' },
      h('caption', {}, 'Each place a line can end, with the cheapest way to set the words before it'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Position'), h('th', { scope: 'col' }, 'Word'), h('th', { scope: 'col' }, 'Best total'), h('th', { scope: 'col' }, 'From'), h('th', { scope: 'col' }, 'On the best path'))),
      tbody,
    ),
  );

  function build(t: DpTable) {
    body.replaceChildren(
      h('p', {}, 'The best setting is found one position at a time. For each place a line could end, try every line that could end there, add its cost to the best total up to where it starts, and keep the cheapest. At the end, follow “From” back to the start: those are the best breaks.'),
      h('div', { class: 'dp-steps buttons' }, back, step, status),
      live,
      text,
      cands,
      box,
      h('p', { class: 'dp-path' }, `Following “From” back from the end: ${t.answer.length ? t.answer.map((k) => quote(k)).join(', ') : 'no break at all'}; total ${deps.fmt(t.total)}.`),
    );
    tbody.replaceChildren(...t.rows.map((r) => rowOf(r)));
  }

  function rowOf(r: TableRow): HTMLElement {
    return h('tr', { class: r.onPath ? 'on-path' : '', 'data-k': String(r.position) },
      h('td', {}, r.position === n ? `${n} (end)` : String(r.position)),
      h('td', {}, s.words[r.position - 1]),
      h('td', { class: 'num' }, deps.fmt(r.total)),
      h('td', {}, r.from === 0 ? '0 (start)' : String(r.from)),
      h('td', {}, r.onPath ? h('span', {}, h('span', { 'aria-hidden': 'true' }, '★ '), 'yes') : 'no'),
    );
  }

  function show() {
    if (!table) return;
    const rows = table.rows;
    // A button that disables itself while it has the focus would drop the focus to the page: it moves to the table's
    // box instead, which holds the step just shown (R2.1-2).
    const focused = text.ownerDocument.activeElement;
    back.disabled = at <= 0;
    step.disabled = at >= rows.length - 1;
    if ((focused === back && back.disabled) || (focused === step && step.disabled)) box.focus();
    for (const tr of tbody.querySelectorAll<HTMLElement>('tr')) {
      const current = at >= 0 && Number(tr.dataset.k) === rows[at].position;
      tr.classList.toggle('current', current);
      if (current) tr.setAttribute('aria-current', 'true');
      else tr.removeAttribute('aria-current');
    }
    for (const w of text.querySelectorAll<HTMLElement>('.dw')) w.classList.remove('hl', 'hl-end');
    if (at < 0) {
      status.textContent = `${rows.length} positions to go through`;
      cands.replaceChildren();
      return;
    }
    const r = rows[at];
    status.textContent = `Position ${at + 1} of ${rows.length}`;
    for (const w of text.querySelectorAll<HTMLElement>('.dw')) {
      const i = Number(w.dataset.i);
      if (i >= r.from && i < r.position) w.classList.add('hl');
      if (i === r.position - 1) w.classList.add('hl-end');
    }
    cands.replaceChildren(
      ...r.candidates.map((c) =>
        h('li', { class: c.best ? 'best' : '' },
          c.best ? h('span', { class: 'best-mark' }, '★ best: ') : '',
          `from ${where(c.from)}: “${c.line.words.join(' ')}”, cost ${deps.fmt(c.line.cost)} (${deps.stateWords(c.line)}), total ${deps.fmt(c.total)}`),
      ),
    );
    const best = r.candidates.find((c) => c.best);
    const head = r.position === n ? 'The end of the paragraph' : `Position ${r.position}, after ${quote(r.position)}`;
    live.textContent = `${head}: ${r.candidates.length === 1 ? '1 line could end here' : `${r.candidates.length} lines could end here`}. Best from ${where(best?.from ?? r.from)}, cost ${deps.fmt(best?.line.cost ?? 0)}, total ${deps.fmt(r.total)}${r.onPath ? ', on the best path' : ''}.`;
    // Keep the current row in sight inside the table's own box, without scrolling the page.
    const tr = tbody.querySelector<HTMLElement>('tr.current');
    if (tr) {
      const top = tr.offsetTop;
      if (top < box.scrollTop || top + tr.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - box.clientHeight / 2);
    }
  }

  toggle.addEventListener('click', () => {
    const open = body.hidden;
    if (open && !table) {
      table = dpTable(s);
      if (table) build(table);
    }
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Hide how it was found' : 'Show how it was found';
    show();
  });
  step.addEventListener('click', () => {
    if (table && at < table.rows.length - 1) at++;
    show();
  });
  back.addEventListener('click', () => {
    if (at > 0) at--;
    show();
  });
  return panel;
}
