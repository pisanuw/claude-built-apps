/**
 * The streak board (SPEC AC-31 to AC-33): the season's board as a table, read from `season_board` (the database ranks;
 * src/core/board.ts is the reference the tests hold it to), with the organiser's share link and CSV download; and the
 * shared board at `#/s/<code>`, which anyone with the link may open without signing in (`shared_board`).
 */
import { boardCsv, csvFileName } from '../core/board';
import { messageFor, TEXT } from '../core/messages';
import { formatInZone } from '../core/zones';
import type { Answer, Api, Board, BoardEntry } from '../lib/api';
import type { Ctx } from './context';
import { h } from './dom';
import { alertLine, isRefusal, statusLine } from './parts';

export interface BoardDeps {
  download(name: string, text: string): void;
  copy(text: string): Promise<void>;
  shareLink(code: string): string;
}

/** The board's table: caption, header cells with `scope`, the signed-in player's row marked "(you)" in words. */
export function boardTable(caption: string, daysLabel: string, rows: readonly BoardEntry[], showTimes: boolean, tz: string): HTMLElement {
  const head = ['Rank', 'Player', daysLabel, 'Current streak', 'Longest streak', 'Stages solved', ...(showTimes ? ['Last solved'] : [])];
  const table = h(
    'table',
    { class: 'board' },
    h('caption', {}, caption),
    h('thead', {}, h('tr', {}, ...head.map((t) => h('th', { scope: 'col' }, t)))),
  );
  const body = h('tbody');
  for (const r of rows) {
    const cells: (string | Node)[] = [String(r.rank), r.mine ? `${r.nickname} (you)` : r.nickname, String(r.days_solved), String(r.current_streak), String(r.longest_streak), String(r.stages_solved)];
    if (showTimes) cells.push(r.last_solved ? formatInZone(r.last_solved, tz) : '');
    body.append(h('tr', r.mine ? { class: 'mine' } : {}, ...cells.map((c, i) => (i === 1 ? h('th', { scope: 'row' }, c) : h('td', {}, c)))));
  }
  table.append(body);
  // The table scrolls inside its own region on a narrow screen, never the page (AC-51 later; R1.1-5 now).
  return h('div', { class: 'board-scroll', role: 'region', 'aria-label': caption, tabindex: 0 }, table);
}

/** The words above or instead of the table: no players, no solves (AC-31). */
function emptyState(rows: readonly BoardEntry[]): string | null {
  if (rows.length === 0) return TEXT.noPlayers;
  return rows.every((r) => r.stages_solved === 0) ? TEXT.noSolvesYet : null;
}

/**
 * The board section of a season page: drawn at once with "Loading the board...", then the table or its state. Its
 * own "Try again" reads it again without redrawing the page.
 */
export function boardSection(ctx: Ctx, v: number, a: Api, seasonId: string, deps: BoardDeps): HTMLElement {
  const section = h('section', { 'aria-labelledby': 'board-heading', class: 'board-section' }, h('h3', { id: 'board-heading' }, 'Board'));
  const body = h('div', { class: 'board-body' });
  section.append(body);
  const load = async () => {
    body.replaceChildren(statusLine(TEXT.loadingBoard));
    let b: Answer<Board>;
    try {
      b = await a.seasonBoard(seasonId);
    } catch {
      if (ctx.live(v)) body.replaceChildren(ctx.retry(TEXT.boardFailed, () => void load()));
      return;
    }
    if (!ctx.live(v)) return;
    if (isRefusal(b)) {
      body.replaceChildren(alertLine(messageFor(b.code)));
      return;
    }
    const nodes: Node[] = [];
    const empty = emptyState(b.rows);
    if (empty) nodes.push(h('p', { class: 'board-empty' }, empty));
    if (b.rows.length > 0) nodes.push(boardTable(b.season_name, b.days_label, b.rows, b.show_times, b.tz));
    nodes.push(h('p', { class: 'hint ranking-rule' }, TEXT.rankingRule));
    if (b.organiser) nodes.push(organiserTools(ctx, v, a, seasonId, b, deps));
    body.replaceChildren(...nodes);
  };
  void load();
  return section;
}

/** The organiser's share switch, the link with "Copy link" and "New link", and "Download CSV" (AC-32, AC-33). */
function organiserTools(ctx: Ctx, v: number, a: Api, seasonId: string, b: Board, deps: BoardDeps): HTMLElement {
  const box = h('div', { class: 'board-tools' });
  const csv = h('button', { type: 'button', id: 'board-csv' }, 'Download CSV');
  csv.addEventListener('click', () => deps.download(csvFileName(b.season_name), boardCsv(b.rows)));
  const toggle = h('input', { type: 'checkbox', id: 'share-on' });
  const status = h('p', { id: 'share-status', role: 'status', 'aria-live': 'polite' });
  const linkBox = h('div', { class: 'share-link' });
  const showLink = (code: string | null) => {
    toggle.checked = code !== null;
    if (!code) {
      linkBox.replaceChildren();
      return;
    }
    const link = deps.shareLink(code);
    const copyB = h('button', { type: 'button' }, 'Copy link');
    copyB.addEventListener('click', () => {
      deps.copy(link).then(
        () => (status.textContent = TEXT.copied),
        () => (status.textContent = TEXT.copyFailed),
      );
    });
    const rotate = h('button', { type: 'button', id: 'share-new' }, 'New link');
    rotate.addEventListener('click', () => void change(true, true, rotate));
    linkBox.replaceChildren(h('p', {}, h('a', { href: link, id: 'share-url' }, link)), h('div', { class: 'actions' }, copyB, rotate), h('p', { class: 'hint' }, TEXT.newLinkHint));
  };
  const change = async (on: boolean, rotate: boolean, control: HTMLInputElement | HTMLButtonElement) => {
    control.disabled = true;
    try {
      const r = await a.setShare(seasonId, on, rotate);
      if (!ctx.live(v)) return;
      if (isRefusal(r)) status.textContent = messageFor(r.code);
      else {
        status.textContent = '';
        showLink(r.share_code);
      }
    } catch {
      if (ctx.live(v)) {
        status.textContent = messageFor('network');
        toggle.checked = !on;
      }
    }
    control.disabled = false;
  };
  toggle.addEventListener('change', () => void change(toggle.checked, false, toggle));
  box.append(h('div', { class: 'check' }, toggle, h('label', { for: 'share-on' }, 'Share this board')), h('p', { class: 'hint' }, TEXT.shareHint), linkBox, status, h('div', { class: 'actions' }, csv));
  void (async () => {
    try {
      const r = await a.shareCodeOf(seasonId);
      if (ctx.live(v) && !isRefusal(r)) showLink(r.share_code);
    } catch {
      /* the switch stays off; turning it on asks again */
    }
  })();
  return box;
}

/** The shared board (`#/s/<code>`, screen 6): the board only, with no sign-in; a bad code says "This link does not work." */
export async function showShared(ctx: Ctx, v: number, a: Api, code: string): Promise<void> {
  ctx.show(statusLine(TEXT.loadingBoard));
  try {
    const r = await a.sharedBoard(code);
    if (!ctx.live(v)) return;
    if (isRefusal(r)) {
      ctx.show(alertLine(TEXT.badLink));
      return;
    }
    const empty = emptyState(r.rows);
    ctx.show(
      h('h2', {}, r.season_name),
      h('p', { class: 'role' }, `A season of ${r.group_name}.`),
      h('p', { class: 'policy-sentence' }, r.policy_sentence),
      ...(empty ? [h('p', { class: 'board-empty' }, empty)] : []),
      ...(r.rows.length > 0 ? [boardTable(r.season_name, r.days_label, r.rows, false, 'UTC')] : []),
      h('p', { class: 'hint ranking-rule' }, TEXT.rankingRule),
    );
  } catch {
    if (ctx.live(v)) ctx.show(ctx.retry(TEXT.boardFailed, ctx.render));
  }
}
