/**
 * An `AnswerStore` in memory with the database functions' rules that the handler sees (record_answer and
 * level_answers of SPEC section 5): a repeat is `added: false`; a 21st different answer of one hash on one key is
 * `limit`; each hash's earliest answer is the one counted, grouped by answer, most frequent first. `refuse` makes
 * every record answer a code (`busy`, `full`, ...), `down` makes every call fail as an unreachable database, and
 * `omitted` lists only the first N distinct answers. World 4's set key (record_answer with steps, set_answers) keeps
 * the same rules for repeats and `limit`, and lists each hash's 3 newest rows, newest first, with a player number by
 * each hash's newest row; `listAtMost` lists at most that many rows. Used by test/api.test.ts and the Playwright fakes.
 */
import { StoreUnavailable, type AnswerStore } from '../../src/server/answers';

interface Row {
  key: string;
  hash: string;
  answer: unknown;
  moves: number | null;
  steps?: number | null;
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
  seed(key: string, hash: string, answer: unknown, moves: number | null = 5, steps: number | null = null): void {
    this.rows.push({ key, hash, answer, moves, steps, at: this.clock++ });
  }

  async recordSet(key: string, hash: string, answers: readonly (readonly number[])[], steps: number) {
    this.calls.push(`record ${key}`);
    if (this.down) throw new StoreUnavailable('down');
    const text = JSON.stringify(answers);
    const mine = this.rows.filter((r) => r.key === key && r.hash === hash);
    if (mine.some((r) => JSON.stringify(r.answer) === text)) return { ok: true as const, added: false };
    if (this.refuse) return { ok: false as const, error: this.refuse };
    if (mine.length >= 20) return { ok: false as const, error: 'limit' };
    this.seed(key, hash, answers.map((a) => [...a]), null, steps);
    return { ok: true as const, added: true };
  }

  async setAnswers(key: string, maxRows: number | null) {
    this.calls.push(`read ${key}`);
    if (this.down) throw new StoreUnavailable('down');
    const byHash = new Map<string, Row[]>();
    for (const r of [...this.rows].sort((a, b) => b.at - a.at)) if (r.key === key) byHash.set(r.hash, [...(byHash.get(r.hash) ?? []), r]);
    const kept = [...byHash.values()].flatMap((rs) => rs.slice(0, 3));
    const order = [...byHash.entries()].sort((a, b) => b[1][0].at - a[1][0].at).map(([h]) => h);
    const player = new Map(order.map((h, i) => [h, i + 1]));
    kept.sort((a, b) => b.at - a.at);
    const cap = Math.min(maxRows ?? 5000, 5000, this.listAtMost ?? Infinity);
    const listed = kept.slice(0, cap);
    return { ok: true as const, omitted: kept.length - listed.length, rows: listed.map((r) => ({ player: player.get(r.hash) as number, answer: r.answer, steps: r.steps ?? null })) };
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
