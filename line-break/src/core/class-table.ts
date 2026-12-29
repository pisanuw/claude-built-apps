/**
 * The instructor's table (AC-71): nicknames against levels, each cell a member's first score in the class, computed
 * here from the breaks `class_results` returns (never a stored score). For a level, the row under its current key, else
 * one under an old key treated as AC-14 says (scored again when its answer is still allowed there, otherwise "This
 * level has changed"); for World 4, the total of the member's newest result for the set key, which is their best,
 * because the page posts a class result only when it beats the best the class recorded (AC-70). And the same table as
 * CSV, with any cell a spreadsheet would read as a formula escaped.
 */
import { idOfKey } from './key';
import { score } from './model';
import { nicknameOf } from './nicknames';
import { solutionOf, type Level } from '../levels';

export type Cell =
  | { readonly kind: 'none' }
  | { readonly kind: 'score'; readonly total: number; readonly optimal: boolean; readonly steps?: number }
  | { readonly kind: 'changed' };

export interface LevelRowIn {
  readonly level_key: string;
  readonly answer: unknown;
  readonly created_at: string;
}
export interface RunRowIn extends LevelRowIn {
  readonly steps: number | null;
}
export interface MemberIn {
  readonly member_id: string;
  readonly adjective: number;
  readonly noun: number;
  readonly joined_at: string;
  readonly levels: readonly LevelRowIn[];
  readonly runs: readonly RunRowIn[];
}

/** World 4 as the table needs it: the set key, the scorer of ten answers and the summed optimum. */
export interface World4Facts {
  readonly key: string;
  readonly total: (answer: unknown) => number | null;
  readonly optimum: number;
}

const NONE: Cell = { kind: 'none' };

/** A level's cell from a member's rows. */
export function levelCell(level: Level, rows: readonly LevelRowIn[]): Cell {
  const optimum = solutionOf(level).optimum.total;
  const current = rows.find((r) => r.level_key === level.key);
  if (current) {
    const s = score(level.scoring, current.answer);
    // A row under the current key that is not an allowed setting was written straight to the database: not counted.
    return s.ok ? { kind: 'score', total: s.total, optimal: s.total === optimum } : NONE;
  }
  const old = rows.filter((r) => r.level_key !== level.key && r.level_key.includes('.') && idOfKey(r.level_key) === level.id).sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  if (!old.length) return NONE;
  const s = score(level.scoring, old[0].answer);
  return s.ok ? { kind: 'score', total: s.total, optimal: s.total === optimum } : { kind: 'changed' };
}

/** World 4's cell: the newest result under the set key, else the newest under an old set key, scored again. */
export function worldFourCell(w4: World4Facts, runs: readonly RunRowIn[]): Cell {
  const sets = runs.filter((r) => r.level_key.startsWith('w4-set.'));
  const pick = sets.find((r) => r.level_key === w4.key) ?? [...sets].sort((a, b) => (a.created_at > b.created_at ? -1 : a.created_at < b.created_at ? 1 : 0))[0];
  if (!pick) return NONE;
  const total = w4.total(pick.answer);
  if (total === null) return pick.level_key === w4.key ? NONE : { kind: 'changed' };
  return { kind: 'score', total, optimal: total === w4.optimum, ...(pick.steps !== null ? { steps: pick.steps } : {}) };
}

export interface ClassTable {
  /** The columns: the levels any member has a result for, in the levels' order, then World 4 when anyone has one. */
  readonly levels: readonly Level[];
  readonly world4: boolean;
  readonly rows: readonly { readonly memberId: string; readonly nickname: string; readonly joined: string; readonly cells: readonly Cell[]; readonly world4: Cell }[];
}

export function classTable(members: readonly MemberIn[], levels: readonly Level[], w4: World4Facts): ClassTable {
  const rows = members.map((m) => ({
    memberId: m.member_id,
    nickname: nicknameOf(m.adjective, m.noun) ?? 'Unknown',
    joined: m.joined_at,
    all: levels.map((l) => levelCell(l, m.levels)),
    world4: worldFourCell(w4, m.runs),
  }));
  const used = levels.map((_, i) => rows.some((r) => r.all[i].kind !== 'none'));
  return {
    levels: levels.filter((_, i) => used[i]),
    world4: rows.some((r) => r.world4.kind !== 'none'),
    rows: rows.map((r) => ({ memberId: r.memberId, nickname: r.nickname, joined: r.joined, cells: r.all.filter((_, i) => used[i]), world4: r.world4 })),
  };
}

const num = (n: number) => n.toLocaleString('en-US');

/** A cell in words, as the table shows it. */
export function cellText(c: Cell, grouped = true): string {
  if (c.kind === 'none') return '';
  if (c.kind === 'changed') return 'This level has changed';
  const n = grouped ? num(c.total) : String(c.total);
  const steps = c.steps !== undefined ? ` in ${grouped ? num(c.steps) : String(c.steps)} steps` : '';
  return `${n}${steps}${c.optimal ? ' (Optimal)' : ''}`;
}

/**
 * One CSV field: a value a spreadsheet would read as a formula (starting with =, +, -, @, a tab or a carriage return)
 * gets a leading apostrophe, and a field holding a quote, a comma, a line break or that apostrophe is quoted.
 */
export function csvField(value: string): string {
  const v = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n']/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((r) => r.map(csvField).join(',')).join('\r\n') + '\r\n';
}

/** The table as CSV rows: the nickname, when they joined, then each column. */
export function tableCsv(t: ClassTable): string {
  const head = ['Nickname', 'Joined (UTC)', ...t.levels.map((l) => `${l.id} ${l.title}`), ...(t.world4 ? ['World 4'] : [])];
  const body = t.rows.map((r) => [r.nickname, r.joined.replace('T', ' ').slice(0, 16), ...r.cells.map((c) => cellText(c, false)), ...(t.world4 ? [cellText(r.world4, false)] : [])]);
  return toCsv([head, ...body]);
}
