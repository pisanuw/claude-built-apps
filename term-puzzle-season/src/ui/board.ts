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
function emptyState(rows: readonly BoardEntry[], visitor = false): string | null {
  // A visitor of the shared link has no code to share (Manager's observation 3 at m3).
  if (rows.length === 0) return visitor ? TEXT.noPlayersShared : TEXT.noPlayers;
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
  // With a byte order mark, so Excel reads the file as UTF-8 and an accented nickname arrives whole (Manager's note at m5).
  csv.addEventListener('click', () => deps.download(csvFileName(b.season_name), `\uFEFF${boardCsv(b.rows)}`));
  const toggle = h('input', { type: 'checkbox', id: 'share-on' });
  const status = h('p', { id: 'share-status', role: 'status', 'aria-live': 'polite' });
  const linkBox = h('div', { class: 'share-link' });
  const retryBox = h('div', { class: 'actions share-retry' });
  // What the database last said of the share code; the switch is drawn only from an answer, never from a lost one
  // (review R3.1-1). Each read or change takes a number, and an answer that is not the latest one's is dropped.
  let known: string | null = null;
  let gen = 0;
  const showLink = (code: string | null) => {
    toggle.indeterminate = false;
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
  /** Not known: the switch shows neither on nor off, cannot be used, and "Try again" reads the database again. */
  const unknown = (said: string) => {
    toggle.checked = false;
    toggle.indeterminate = true;
    toggle.disabled = true;
    linkBox.replaceChildren();
    status.textContent = said;
    const again = h('button', { type: 'button', id: 'share-retry' }, 'Try again');
    again.addEventListener('click', () => void read(TEXT.shareChecking, ''));
    retryBox.replaceChildren(again);
  };
  /** Reads the share code; `during` is said while it is asked and `after` once it has answered. */
  const read = async (during: string, after: string) => {
    const g = ++gen;
    toggle.disabled = true;
    retryBox.replaceChildren();
    status.textContent = during;
    try {
      const r = await a.shareCodeOf(seasonId);
      if (!ctx.live(v) || g !== gen) return;
      if (isRefusal(r)) {
        unknown(messageFor(r.code));
        return;
      }
      known = r.share_code;
      showLink(known);
      toggle.disabled = false;
      status.textContent = after;
    } catch {
      if (ctx.live(v) && g === gen) unknown(TEXT.shareUnknown);
    }
  };
  const change = async (on: boolean, rotate: boolean, control: HTMLInputElement | HTMLButtonElement) => {
    const g = ++gen;
    toggle.disabled = true;
    control.disabled = true;
    // The link's buttons too, so a "New link" cannot cross a change of the switch on its way (round 2, other notes).
    for (const b of linkBox.querySelectorAll('button')) b.disabled = true;
    try {
      const r = await a.setShare(seasonId, on, rotate);
      if (!ctx.live(v) || g !== gen) return;
      if (isRefusal(r)) {
        // Refused: nothing changed, so the switch and the link go back to what was known, with the reason.
        showLink(known);
        status.textContent = messageFor(r.code);
      } else {
        known = r.share_code;
        showLink(known);
        status.textContent = '';
      }
      toggle.disabled = false;
      control.disabled = false;
    } catch {
      // Lost on the way: the change may or may not have been made, so the database is asked again before the switch
      // is drawn (after a failed "New link" it stays on, with whichever link works).
      if (ctx.live(v) && g === gen) void read(messageFor('network'), messageFor('network'));
    }
  };
  toggle.addEventListener('change', () => void change(toggle.checked, false, toggle));
  box.append(h('div', { class: 'check' }, toggle, h('label', { for: 'share-on' }, 'Share this board')), h('p', { class: 'hint' }, TEXT.shareHint), linkBox, status, retryBox, h('div', { class: 'actions' }, csv));
  void read(TEXT.shareChecking, '');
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
    const empty = emptyState(r.rows, true);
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
