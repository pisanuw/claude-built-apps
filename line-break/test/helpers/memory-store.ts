/**
 * An `AnswerStore` in memory with the database functions' rules that the handler sees (record_answer and
 * level_answers of SPEC section 5): a repeat is `added: false`; a 21st different answer of one hash on one key is
 * `limit`; each hash's earliest answer is the one counted, grouped by answer, most frequent first. `refuse` makes
 * every record answer a code (`busy`, `full`, ...), `down` makes every call fail as an unreachable database, and
 * `omitted` lists only the first N distinct answers. Used by test/api.test.ts and the Playwright fakes.
 */
import { StoreUnavailable, type AnswerStore } from '../../src/server/answers';

interface Row {
  key: string;
  hash: string;
  answer: unknown;
  moves: number | null;
  at: number;
}

export class MemoryStore implements AnswerStore {
  rows: Row[] = [];
  refuse: string | null = null;
  down = false;
  /** When set, level_answers lists at most this many distinct answers and counts the rest in omitted. */
  listAtMost: number | null = null;
  calls: string[] = [];
  private clock = 0;

  /** Writes a row as a direct call to the database could, with no check. */
  seed(key: string, hash: string, answer: unknown, moves: number | null = 5): void {
    this.rows.push({ key, hash, answer, moves, at: this.clock++ });
  }

  async record(key: string, hash: string, answer: readonly number[], moves: number) {
    this.calls.push(`record ${key}`);
    if (this.down) throw new StoreUnavailable('down');
    const text = JSON.stringify(answer);
    const mine = this.rows.filter((r) => r.key === key && r.hash === hash);
    if (mine.some((r) => JSON.stringify(r.answer) === text)) return { ok: true as const, added: false };
    if (this.refuse) return { ok: false as const, error: this.refuse };
    if (mine.length >= 20) return { ok: false as const, error: 'limit' };
    this.seed(key, hash, [...answer], moves);
    return { ok: true as const, added: true };
  }

  async levelAnswers(key: string) {
    this.calls.push(`read ${key}`);
    if (this.down) throw new StoreUnavailable('down');
    const first = new Map<string, Row>();
    for (const r of [...this.rows].sort((a, b) => a.at - b.at)) if (r.key === key && !first.has(r.hash)) first.set(r.hash, r);
    const groups = new Map<string, { answer: unknown; count: number }>();
    const moves = new Map<number | null, number>();
    for (const r of first.values()) {
      const t = JSON.stringify(r.answer);
      const g = groups.get(t) ?? { answer: r.answer, count: 0 };
      g.count++;
      groups.set(t, g);
      moves.set(r.moves, (moves.get(r.moves) ?? 0) + 1);
    }
    const all = [...groups.entries()].sort((a, b) => b[1].count - a[1].count || (a[0] < b[0] ? -1 : 1)).map(([, g]) => g);
    const listed = this.listAtMost === null ? all : all.slice(0, this.listAtMost);
    const total = first.size;
    return {
      ok: true as const,
      total,
      omitted: total - listed.reduce((s, g) => s + g.count, 0),
      answers: listed,
      moves: [...moves.entries()].map(([m, count]) => ({ moves: m, count })).sort((a, b) => (a.moves ?? -1) - (b.moves ?? -1)),
    };
  }
}
