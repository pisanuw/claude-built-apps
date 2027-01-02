/**
 * AC-49 and AC-50: "We watched this together", pressed by A, and its result are the same whatever B's row on the
 * pressed title itself: absent, not seen, seen, "Can't remember", each of the four ratings, and B's answer to the
 * question (yes, no, or none). The twins are identical except for B's row on that title and what B does after A's
 * press; A's title is seen and not rated, so no list may show B's rating of it. A's answers, codes and times aside, are
 * compared byte for byte: the press, "Keep to myself", Your ratings, the queue, Both liked, my_marks and the export.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { pairUp, S, startDb, titleItem, uid, type Db } from './db';

const A = uid(1);
const B = uid(2);

type BRow = { seen: boolean; rating: number | null; skipped: boolean } | null;
type After = 'none' | 'yes' | 'no' | 'rate';
const ROWS: BRow[] = [
  null,
  { seen: false, rating: null, skipped: false },
  { seen: true, rating: null, skipped: false },
  { seen: true, rating: null, skipped: true },
  { seen: true, rating: 1, skipped: false },
  { seen: true, rating: 2, skipped: false },
  { seen: true, rating: 3, skipped: false },
  { seen: true, rating: 4, skipped: false },
];
const TWINS: { row: BRow; after: After }[] = [
  ...ROWS.map((row) => ({ row, after: 'none' as After })),
  { row: null, after: 'yes' },
  { row: null, after: 'no' },
  { row: { seen: true, rating: null, skipped: false }, after: 'yes' },
  { row: { seen: false, rating: null, skipped: false }, after: 'no' },
  { row: null, after: 'rate' },
];

function aside(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(aside);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = ['created_at', 'updated_at', 'joined_at', 'first_seen', 'last_seen', 'key'].includes(k) ? '(aside)' : aside(x);
    return out;
  }
  return v;
}

async function build(t: (typeof TWINS)[number]): Promise<Db> {
  const d = await startDb();
  await pairUp(d, A, B);
  await d.addUser(A, { name: 'Person A' });
  await d.addUser(B, { name: 'Person B' });
  // A: the pressed title (movie 1, seen, not rated), and two more of A's own
  await d.rpc(A, 'set_marks', [A, [{ media: 'movie', id: 1, seen: true, rating: null, skipped: false, title: titleItem(1) }]]);
  await d.rpc(A, 'set_marks', [A, [{ media: 'movie', id: 2, seen: true, rating: 4, skipped: false, title: titleItem(2) }]]);
  await d.rpc(A, 'import_marks', [A, [{ media: 'tv', id: 3, source: 'netflix', episodes: 6, title: titleItem(3) }]]);
  await d.rpc(B, 'set_marks', [B, [{ media: 'movie', id: 2, seen: true, rating: 4, skipped: false, title: null }]]);
  if (t.row) await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, skipped) values ($1, 'movie', 1, $2, $3, $4)`, [B, t.row.seen, t.row.rating, t.row.skipped]);
  return d;
}

async function script(d: Db, after: After): Promise<[string, unknown][]> {
  const out: [string, unknown][] = [];
  const call = async (label: string, fn: string, args: unknown[] = []) => out.push([label, aside(await d.rpc(A, fn, args))]);
  const reads = async (when: string) => {
    await call(`my_ratings ${when}`, 'my_ratings', [null, null, null, 0, 60]);
    for (const m of ['movie', 'tv']) await call(`next_to_rate ${m} ${when}`, 'next_to_rate', [m, 20]);
    await call(`both_liked ${when}`, 'both_liked', [null, 0, 60, null]);
    await call(`my_marks ${when}`, 'my_marks', [[{ media: 'movie', id: 1 }, { media: 'movie', id: 2 }, { media: 'tv', id: 3 }]]);
    await call(`export ${when}`, 'export_my_data');
    await call(`my_status ${when}`, 'my_status');
  };
  await call('press', 'set_together', [A, 'movie', 1, true]);
  // what B does next: answer the question, or rate the title; never seen by A
  if (after === 'yes' || after === 'no') {
    const r = await d.rpc(B, 'answer_together', [B, 'movie', 1, after === 'yes']);
    if (!(r as { ok: boolean }).ok) throw new Error(`B could not answer: ${JSON.stringify(r)}`);
  }
  if (after === 'rate') await d.rpc(B, 'set_marks', [B, [{ media: 'movie', id: 1, seen: true, rating: 4, skipped: false, title: null }]]);
  await reads('after the press');
  await call('press again', 'set_together', [A, 'movie', 1, true]);
  await call('take back', 'set_together', [A, 'movie', 1, false]);
  await reads('after taking back');
  await call('press a third time', 'set_together', [A, 'movie', 1, true]);
  await call('keep to myself', 'set_private', [A, 'movie', 1, true]);
  await reads('after keep to myself');
  await call('press ends keep', 'set_together', [A, 'movie', 1, true]);
  await call('answer without a question', 'answer_together', [A, 'movie', 1, true]);
  await call('not seen', 'set_marks', [A, [{ media: 'movie', id: 1, seen: false, rating: null, skipped: false, title: null }]]);
  await reads('after not seen');
  return out;
}

describe('AC-49, AC-50: A\'s press, whatever B\'s row on the title and B\'s answer', () => {
  let answers: [string, unknown][][];
  beforeAll(async () => {
    answers = [];
    for (const t of TWINS) {
      const d = await build(t);
      answers.push(await script(d, t.after));
      await d.db.close();
    }
  }, 120_000);

  it('gives A identical answers, codes and times aside', () => {
    for (let i = 1; i < answers.length; i++) expect([`twin ${i}`, answers[i]]).toEqual([`twin ${i}`, answers[0]]);
  });

  it('are real twins: the press is there, Keep to myself ends it, and not seen takes it back', () => {
    const calls = new Map(answers[0]);
    expect(calls.get('press')).toEqual({ ok: true });
    expect((calls.get('my_ratings after the press') as { items: { id: number; together: boolean }[] }).items.find((i) => i.id === 1)).toMatchObject({ together: true });
    expect((calls.get('next_to_rate movie after the press') as { items: Record<string, unknown>[] }).items).toEqual([expect.objectContaining({ id: 1, together: true, question: null })]);
    expect((calls.get('my_ratings after taking back') as { items: { id: number; together: boolean }[] }).items.find((i) => i.id === 1)).toMatchObject({ together: false });
    expect((calls.get('my_ratings after keep to myself') as { items: { id: number; together: boolean; private: boolean }[] }).items.find((i) => i.id === 1)).toMatchObject({ together: false, private: true });
    expect((calls.get('export after the press') as { together: unknown[] }).together).toEqual([{ media: 'movie', id: 1, name: 'Invented Title 1' }]);
    expect((calls.get('export after not seen') as { together: unknown[] }).together).toEqual([]);
    expect(calls.get('answer without a question')).toEqual({ ok: false, error: 'bad_input' });
  });
});
