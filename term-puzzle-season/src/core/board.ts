/**
 * The streak board's rules (SPEC section 4, "Score"; AC-29, AC-30), written a second time in TypeScript from the
 * section's words, independently of `board_rows` in migration 0002: the tests run both on the same rows and expect the
 * same table. The page shows the database's board; this reference exists to check it. Also the board's CSV (AC-33).
 */

export interface BoardPuzzle {
  id: string;
  position: number;
  open_at: string;
  close_at: string;
}
export interface BoardMember {
  id: string;
  nickname: string;
  joined_at: string;
}
export interface BoardSolve {
  member_id: string;
  season_puzzle_id: string;
  stage: number;
  solved_at: string;
}
export interface BoardRow {
  rank: number;
  member_id: string;
  nickname: string;
  days_solved: number;
  current_streak: number;
  longest_streak: number;
  stages_solved: number;
  last_solved: string | null;
}

type Cell = 'S' | 'M' | 'O';

/** The puzzles considered for one player at `t`, each scored, missed or open, in position order. */
function cellsOf(member: BoardMember, puzzles: readonly BoardPuzzle[], solved1: ReadonlySet<string>, t: number): Cell[] {
  const joined = Date.parse(member.joined_at);
  return [...puzzles]
    .sort((a, b) => a.position - b.position)
    .filter((p) => Date.parse(p.open_at) <= t && Date.parse(p.close_at) > joined)
    .map((p): Cell => (solved1.has(`${member.id}|${p.id}`) ? 'S' : Date.parse(p.close_at) <= t ? 'M' : 'O'));
}

/** Longest and current runs of S, where an M ends a run and an O is passed over. */
export function streaks(cells: readonly Cell[]): { longest: number; current: number } {
  let run = 0;
  let longest = 0;
  for (const c of cells) {
    if (c === 'O') continue;
    run = c === 'S' ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return { longest, current: run };
}

const byName = (a: string, b: string) => {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  if (la !== lb) return la < lb ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

/** The board at `t` (ms): days solved, then longest streak, then stages solved; equal players share the lowest rank. */
export function rankBoard(puzzles: readonly BoardPuzzle[], members: readonly BoardMember[], solves: readonly BoardSolve[], t: number): BoardRow[] {
  const ids = new Set(puzzles.map((p) => p.id));
  const own = solves.filter((s) => ids.has(s.season_puzzle_id));
  const solved1 = new Set(own.filter((s) => s.stage === 1).map((s) => `${s.member_id}|${s.season_puzzle_id}`));
  const rows = members.map((m) => {
    const cells = cellsOf(m, puzzles, solved1, t);
    const { longest, current } = streaks(cells);
    const mine = own.filter((s) => s.member_id === m.id);
    const last = mine.reduce<string | null>((x, s) => (x === null || Date.parse(s.solved_at) > Date.parse(x) ? s.solved_at : x), null);
    return { rank: 0, member_id: m.id, nickname: m.nickname, days_solved: cells.filter((c) => c === 'S').length, current_streak: current, longest_streak: longest, stages_solved: mine.length, last_solved: last };
  });
  const key = (r: BoardRow) => [r.days_solved, r.longest_streak, r.stages_solved];
  const better = (a: BoardRow, b: BoardRow) => {
    const [x, y] = [key(a), key(b)];
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return y[i] - x[i];
    return 0;
  };
  rows.sort((a, b) => better(a, b) || byName(a.nickname, b.nickname));
  rows.forEach((r, i) => (r.rank = i > 0 && better(rows[i - 1], r) === 0 ? rows[i - 1].rank : i + 1));
  return rows;
}

/** "Days solved" for a daily season, "Weeks solved" for a weekly one (AC-31). */
export function daysLabel(cadence: string): string {
  return cadence === 'weekly' ? 'Weeks solved' : 'Days solved';
}

// ---- CSV (AC-33) ---------------------------------------------------------------------------------------------------

export const CSV_HEADER = ['rank', 'player', 'days_solved', 'current_streak', 'longest_streak', 'stages_solved', 'last_solved_utc'] as const;

/** One cell by RFC 4180: quoted when it holds a comma, a quote, a CR or an LF, with quotes doubled. */
export function csvCell(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A player's name as a spreadsheet must not run it: a leading `=`, `+`, `-` or `@` gets a single quote first. */
export function safeName(name: string): string {
  return /^[=+\-@]/.test(name) ? `'${name}` : name;
}

export interface CsvRow {
  rank: number;
  nickname: string;
  days_solved: number;
  current_streak: number;
  longest_streak: number;
  stages_solved: number;
  last_solved?: string | null;
}

/** The board as CSV, in board order, with CRLF line ends; no email or id of anyone. */
export function boardCsv(rows: readonly CsvRow[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const r of rows) {
    const last = r.last_solved ? new Date(r.last_solved).toISOString() : '';
    lines.push([String(r.rank), csvCell(safeName(r.nickname)), String(r.days_solved), String(r.current_streak), String(r.longest_streak), String(r.stages_solved), last].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** The file name: "<season name>-board.csv", with characters a file system refuses replaced. */
export function csvFileName(seasonName: string): string {
  const clean = [...seasonName].map((c) => (c.charCodeAt(0) < 0x20 || '\\/:*?"<>|'.includes(c) ? '-' : c)).join('').trim() || 'season';
  return `${clean}-board.csv`;
}

/** A CSV text read back into rows of cells (RFC 4180), for the tests and for nothing else in the page. */
export function parseCsv(raw: string): string[][] {
  // A byte order mark at the start (the downloaded file has one, for Excel) is not part of the first cell.
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    out.push(row);
  }
  return out;
}
