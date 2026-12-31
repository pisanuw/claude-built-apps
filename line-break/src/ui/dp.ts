/**
 * "Show how it was found" (AC-46, AC-47): the dynamic program behind the best setting, written out. A table lists each
 * break position some allowed setting reaches, the word there, the best total up to it, the position its last line
 * starts after, and whether it lies on the optimal path; following "from" back from the end gives the best setting.
 * "Step" and "Back" go through the positions one at a time: the lines that could end there with their cost, the best
 * marked, and that line highlighted in the paragraph. Everything is a button or a focusable box, announced in a live
 * region; the table scrolls inside its own box.
 *
 * In World 3 (AC-59) a row is a position and the fitness class of the line ending there, since the next line's
 * fitness term depends on it: the table adds the class, whether the line ends at a hyphenation point, and the class of
 * the row it came from.
 */
import { dpTable, isHyphenPoint, isPenalties, lineText, type AnyLine, type DpTable, type TableRow } from '../core/model';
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
  const w3 = isPenalties(s);
  // A position by the part before it, with its hyphen at a hyphenation point.
  const quote = (k: number) => `“${lineText(s, k - 1, k)}”`;
  // Where a line starts: the start, or a position (in World 3 with the class of the line that ends there).
  const where = (k: number, fit?: string) => (k === 0 ? 'the start' : `${quote(k)} (${k}${fit ? `, ${fit}` : ''})`);

  const toggle = h('button', { type: 'button', class: 'button', 'aria-expanded': 'false', 'aria-controls': id }, 'Show how it was found');
  const body = h('div', { class: 'dp-body', id, hidden: '' });
  const panel = h('section', { class: 'dp', 'aria-label': 'How the best setting was found' }, toggle, body);
  let table: DpTable | null = null;
  let at = -1;

  const back = h('button', { type: 'button', class: 'button' }, '◀ Back');
  const step = h('button', { type: 'button', class: 'button primary' }, 'Step ▶');
  const status = h('span', { class: 'dp-status' });
  const live = h('p', { class: 'dp-live', 'aria-live': 'polite' });
  const text = h('p', { class: `dp-text${s.model !== 'mono' ? ' serif' : ''}`, 'aria-hidden': 'true' },
    ...s.words.flatMap((w, i) => [...(i ? [isHyphenPoint(s, i) ? h('span', { class: 'hp' }) : ' '] : []), h('span', { class: 'dw', 'data-i': String(i) }, w)]));
  const cands = h('ol', { class: 'dp-cands', 'aria-label': 'Lines that could end here' });
  const tbody = h('tbody', {});
  const box = h('div', { class: 'dp-box', tabindex: '0', role: 'region', 'aria-label': 'The table of break positions (scrolls)' },
    h('table', { class: 'dp-table' },
      h('caption', {}, 'Each place a line can end, with the cheapest way to set the words before it'),
      h('thead', {}, h('tr', {},
        h('th', { scope: 'col' }, 'Position'),
        h('th', { scope: 'col' }, 'Word'),
        h('th', { scope: 'col' }, 'Best total'),
        h('th', { scope: 'col' }, 'On the best path'),
        h('th', { scope: 'col' }, 'From'),
        // World 3's two columns last, so a phone shows the position, its word, its total and the path first (M4-O1).
        ...(w3 ? [h('th', { scope: 'col' }, 'Fitness'), h('th', { scope: 'col' }, 'Hyphen')] : []))),
      tbody,
    ),
  );

  function build(t: DpTable) {
    body.replaceChildren(
      h('p', {}, 'The best setting is found one position at a time. For each place a line could end, try every line that could end there, add its cost to the best total up to where it starts, and keep the cheapest. At the end, follow “From” back to the start: those are the best breaks.'),
      ...(w3 ? [h('p', {}, 'Here a line’s cost can depend on the line before it (two hyphens in a row, uneven neighbours), so each place is kept once for each fitness class a line ending there can have: the next line is priced after each of them.')] : []),
      h('div', { class: 'dp-steps buttons' }, back, step, status),
      live,
      text,
      cands,
      box,
      h('p', { class: 'dp-path' }, `Following “From” back from the end: ${t.answer.length ? t.answer.map((k) => quote(k)).join(', ') : 'no break at all'}; total ${deps.fmt(t.total)}.`),
    );
    tbody.replaceChildren(...t.rows.map((r) => rowOf(r)));
  }

  const idOf = (r: TableRow) => (w3 ? `${r.position}:${r.fitness}` : String(r.position));
  function rowOf(r: TableRow): HTMLElement {
    return h('tr', { class: r.onPath ? 'on-path' : '', 'data-k': String(r.position), 'data-id': idOf(r) },
      h('td', {}, r.position === n ? `${n} (end)` : String(r.position)),
      h('td', {}, w3 ? lineText(s, r.position - 1, r.position) : s.words[r.position - 1]),
      h('td', { class: 'num' }, deps.fmt(r.total)),
      h('td', {}, r.onPath ? h('span', {}, h('span', { 'aria-hidden': 'true' }, '★ '), 'yes') : 'no'),
      h('td', {}, r.from === 0 ? '0 (start)' : w3 ? `${r.from} (${r.fromFitness})` : String(r.from)),
      ...(w3 ? [h('td', {}, r.fitness ?? ''), h('td', {}, r.hyphen ? 'yes' : 'no')] : []),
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
      const current = at >= 0 && tr.dataset.id === idOf(rows[at]);
      tr.classList.toggle('current', current);
      if (current) tr.setAttribute('aria-current', 'true');
      else tr.removeAttribute('aria-current');
    }
    for (const w of text.querySelectorAll<HTMLElement>('.dw')) w.classList.remove('hl', 'hl-end');
    if (at < 0) {
      status.textContent = `${rows.length} ${w3 ? 'rows' : 'positions'} to go through`;
      cands.replaceChildren();
      return;
    }
    const r = rows[at];
    status.textContent = `${w3 ? 'Row' : 'Position'} ${at + 1} of ${rows.length}`;
    for (const w of text.querySelectorAll<HTMLElement>('.dw')) {
      const i = Number(w.dataset.i);
      if (i >= r.from && i < r.position) w.classList.add('hl');
      if (i === r.position - 1) w.classList.add('hl-end');
    }
    cands.replaceChildren(
      ...r.candidates.map((c) =>
        h('li', { class: c.best ? 'best' : '' },
          c.best ? h('span', { class: 'best-mark' }, '★ best: ') : '',
          `from ${where(c.from, w3 && c.from > 0 ? c.fromFitness : undefined)}: “${lineText(s, c.from, r.position)}”, cost ${deps.fmt(c.line.cost)} (${deps.stateWords(c.line)}), total ${deps.fmt(c.total)}`),
      ),
    );
    const best = r.candidates.find((c) => c.best);
    const head = `${r.position === n ? 'The end of the paragraph' : `Position ${r.position}, after ${quote(r.position)}`}${w3 ? `, a ${r.fitness} line${r.hyphen ? ' ending in a hyphen' : ''}` : ''}`;
    const fromFit = w3 && (best?.from ?? r.from) > 0 ? (best?.fromFitness ?? r.fromFitness) : undefined;
    live.textContent = `${head}: ${r.candidates.length === 1 ? '1 line could end here' : `${r.candidates.length} lines could end here`}. Best from ${where(best?.from ?? r.from, fromFit)}, cost ${deps.fmt(best?.line.cost ?? 0)}, total ${deps.fmt(r.total)}${r.onPath ? ', on the best path' : ''}.`;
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
