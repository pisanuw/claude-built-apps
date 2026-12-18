// @vitest-environment jsdom
/**
 * Milestone 5 under jsdom, with the real Data API calls (src/lib/api.ts on supabase-js) answered by test/pglite-rest.ts
 * over migrations 0001 and 0002: "Add my own puzzle" with the hashes made in the page (AC-46), a puzzle of 30 pairs for
 * 30 players and the 31st (AC-47), "Add more pairs" and "Make more inputs" (AC-48), "Preview as a player" (AC-49), an
 * own puzzle in the order list, the change of person, and review R4.1-3 (the result of "Add to the season" beside it).
 */
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { answerHash } from '../src/core/answers';
import { CODE_MESSAGES, messageFor, ownAddedSentence, pairsAddedSentence, partialPairsSentence, pickedSentence, repeatsSentence, stagesMismatchSentence, TEXT, usedSentence } from '../src/core/messages';
import { forwardSlots } from '../src/core/plan';
import { formatInZone } from '../src/core/zones';
import { localText } from '../src/core/schedule';
import { ApiError, codeOfError as codeOf, SupabaseApi, type Api } from '../src/lib/api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { mountApp, type AppDeps, type Person } from '../src/ui/app';
import { topUp } from '../src/ui/inputs';
import { uploadRows } from '../src/core/upload';
import { orderKeys, previewsHeld } from '../src/ui/setup';
import { S, uid } from './db';
import { PgRest, tokenFor } from './pglite-rest';

vi.setConfig({ testTimeout: 90_000 });

let rest: PgRest;
const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rest.db.query<R>(sql, params)).rows;

beforeAll(async () => {
  rest = await PgRest.start();
}, 60_000);

let next = 0xe500;
/** Every body the page sends through the Data API (AC-46: no plain answer in any of them). */
let bodies: string[] = [];
const apiOf = (p: Person): Api => {
  const inner = rest.fetch();
  return new SupabaseApi(
    createClient('https://auth.hintwise.org', 'anon-key', {
      ...CLIENT_OPTIONS,
      auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, storageKey: `tps-m5-${p.id}` },
      global: {
        fetch: (...args: Parameters<typeof fetch>) => {
          const init = args[1];
          bodies.push(`${String(args[0])} ${typeof init?.body === 'string' ? init.body : ''}`);
          return inner(...args);
        },
        headers: { Authorization: `Bearer ${tokenFor(p.id)}` },
      },
    }),
  );
};

async function until(check: () => boolean, what = 'condition'): Promise<void> {
  for (let i = 0; i < 60_000; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const text = (id: string) => byId(id)?.textContent ?? '';
const click = (id: string) => byId<HTMLButtonElement>(id).click();
const listed = () => [...document.querySelectorAll('#setup-order li')].map((li) => (li as HTMLElement).dataset.key);
const setValue = (id: string, value: string) => {
  const el = byId<HTMLInputElement>(id);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const tick = (id: string) => {
  const el = byId<HTMLInputElement>(id);
  el.checked = true;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
/** Puts a file in a file input, as the browser's chooser does. */
function choose(id: string, content: string | Blob, name = 'pairs.csv') {
  const el = byId<HTMLInputElement>(id);
  Object.defineProperty(el, 'files', { value: [new File([content], name, { type: 'text/csv' })], configurable: true });
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

let destroyers: (() => void)[] = [];
afterEach(() => {
  for (const d of destroyers) d();
  destroyers = [];
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

function mount(first: Person, opts: { apiFor?: (p: Person) => Api; store?: Map<string, string> } = {}) {
  for (const d of destroyers) d();
  destroyers = [];
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  let cb: (p: Person | null) => void = () => undefined;
  const deps: AppDeps = {
    onPerson: (c) => {
      cb = c;
      c(first);
    },
    apiFor: opts.apiFor ?? apiOf,
    mountSignIn: null,
    zones: () => ['America/Los_Angeles', 'Europe/Madrid', 'UTC'],
    defaultZone: () => 'America/Los_Angeles',
    storage: opts.store
      ? {
          getItem: (k) => opts.store!.get(k) ?? null,
          setItem: (k, v) => void opts.store!.set(k, v),
          removeItem: (k) => void opts.store!.delete(k),
          get length() {
            return opts.store!.size;
          },
          key: (i) => [...opts.store!.keys()][i] ?? null,
        }
      : null,
  };
  const app = mountApp(root, deps);
  destroyers.push(app.destroy);
  return { setPerson: (p: Person | null) => cb(p) };
}

async function person(): Promise<Person> {
  const p: Person = { id: uid(next++), email: `m5-${next}@example.com` };
  await rest.addUser(p.id, p.email ?? undefined);
  return p;
}
async function groupOf(a: Person) {
  const r = await apiOf(a).createGroup('Own puzzles club', 'America/Los_Angeles', true);
  if (!r.ok) throw new Error(r.code);
  return r;
}
async function openSetup(g: { group_id: string; season_id: string }) {
  location.hash = `#/g/${g.group_id}/season/${g.season_id}/setup`;
  await until(() => !!byId('own-save') && !!byId('setup-save'), 'the setup page');
}
async function reopenSetup(g: { group_id: string; season_id: string }) {
  location.hash = `#/g/${g.group_id}`;
  await until(() => !!byId('seasons-heading'), 'the group page');
  await openSetup(g);
}
const ownStatus = () => text('own-status');
interface Own {
  title?: string;
  statement?: string;
  stages?: 1 | 2;
  csv?: string | Blob | null;
}
/** Fills "Add my own puzzle" and presses its button; waits for a sentence beside it. */
async function addOwn(o: Own) {
  setValue('own-title', o.title ?? 'Week 1 quiz');
  setValue('own-statement', o.statement ?? 'Add up the numbers of your input.\n\nThen multiply them.');
  tick(`own-stages-${o.stages ?? 1}`);
  if (o.csv !== null) choose('own-file', o.csv ?? 'input,answer1\n1 2,3\n');
  byId<HTMLFormElement>('upload-form').requestSubmit();
  await until(() => ownStatus() !== '' && ownStatus() !== TEXT.savingOwn, 'the sentence of "Add my own puzzle"');
}
const ownPuzzles = (seasonId: string) =>
  su<{ id: string; position: number; title: string; statement: string; stages: number; open_at: Date; close_at: Date }>(
    `select id, position, title, statement, stages, open_at, close_at from ${S}.season_puzzles where season_id = $1 and kind = 'upload' order by position`,
    [seasonId],
  );
const poolOf = (id: string) =>
  su<{ idx: number; seed: number | null; input_text: string; input_hash: string; salt: string; hash1: string; hash2: string | null }>(
    `select idx, seed, input_text, input_hash, salt, hash1, hash2 from ${S}.pool where season_puzzle_id = $1 order by idx`,
    [id],
  );
/** The sentence after "Add my own puzzle", with when the puzzle opens as stored (review R5.1-7 (a)). */
async function addedSentence(seasonId: string, title: string, position: number, inputs: number) {
  const [row] = await su<{ open_at: Date }>(`select open_at from ${S}.season_puzzles where season_id = $1 and title = $2`, [seasonId, title]);
  return ownAddedSentence(title, position, inputs, formatInZone(row.open_at.toISOString(), 'America/Los_Angeles'));
}
const csvOf = (pairs: [string, ...string[]][], stages: 1 | 2 = 1) => `input,answer1${stages === 2 ? ',answer2' : ''}\n${pairs.map((p) => p.map((f) => `"${f.replace(/"/g, '""')}"`).join(',')).join('\n')}\n`;
/** Opens an own puzzle now, so players can get its inputs. */
const openNow = (id: string) => su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [id]);
async function joined(code: string, nick: string): Promise<Person> {
  const p = await person();
  const r = await apiOf(p).joinGroup(code, nick, true);
  if (!r.ok) throw new Error(r.code);
  return p;
}

describe('AC-46: "Add my own puzzle" hashes the answers in the page and sends no plain answer', () => {
  it('inserts the season puzzle and its pool rows (input text and hashes, no seed), at the end of the season, and says so beside the button', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    const answers = [
      ['quokka', 'Wombat Seven'],
      ['numbat', 'echidna 12'],
      ['dingo', 'bilby'],
    ];
    const inputs = ['3 1 4\n1 5 9\n', 'naïve, "quoted" 😀', 'x'];
    bodies = [];
    await addOwn({ title: 'Week 1 quiz', stages: 2, csv: csvOf(inputs.map((inp, i) => [inp, ...answers[i]] as [string, string, string]), 2) });
    const [sp] = await ownPuzzles(g.season_id);
    expect(ownStatus()).toBe(await addedSentence(g.season_id, 'Week 1 quiz', 2, 3));
    expect(ownStatus()).toMatch(/It opens \w{3} \d{1,2} \w{3,4}, \d\d:\d\d \(America\/Los_Angeles\)\.$/);
    expect(document.activeElement?.id).toBe('own-save');
    expect([sp.position, sp.title, sp.stages, sp.statement]).toEqual([2, 'Week 1 quiz', 2, 'Add up the numbers of your input.\n\nThen multiply them.']);
    // The next slot of the stored schedule after Lantern Row (D-96).
    const [lr] = await su<{ open_at: Date; close_at: Date }>(`select open_at, close_at from ${S}.season_puzzles where season_id = $1 and position = 1`, [g.season_id]);
    const tz = 'America/Los_Angeles';
    const expected = forwardSlots({ tz, firstOpen: localText(tz, lr.open_at.toISOString()), cadence: 'daily', windowHours: Math.round((lr.close_at.getTime() - lr.open_at.getTime()) / 3_600_000) }, Math.max(Date.now(), lr.open_at.getTime()), 1)[0];
    expect([sp.open_at.toISOString(), sp.close_at.toISOString()]).toEqual([expected.open_at, expected.close_at]);
    // The pool: idx 0 to 2 in file order, the text, its hash (0001's check recomputes it), a salt each, both hashes.
    const pool = await poolOf(sp.id);
    expect(pool.map((r) => [r.idx, r.seed, r.input_text])).toEqual(inputs.map((inp, i) => [i, null, inp]));
    for (const [i, r] of pool.entries()) {
      expect(r.hash1).toBe(await answerHash(r.salt, 1, answers[i][0]));
      expect(r.hash2).toBe(await answerHash(r.salt, 2, answers[i][1]));
    }
    // No request body holds a plain answer, as written or as normalise reads it.
    expect(bodies.some((b) => b.includes('/rest/v1/pool'))).toBe(true);
    for (const ans of answers.flat()) for (const form of [ans, ans.toLowerCase()]) expect(bodies.filter((b) => b.includes(form))).toEqual([]);
    // In the order list, as an own puzzle, after Lantern Row; and in the season's own list with its count.
    expect(listed()).toEqual(['p01', `u-${sp.id}`]);
    expect(text(`order-title-u-${sp.id}`)).toBe('Week 1 quiz (Your own puzzle)');
    expect(text(`own-used-${sp.id}`)).toBe(usedSentence(0, 3));
    // The form is empty again.
    expect(byId<HTMLInputElement>('own-title').value).toBe('');
    expect(byId<HTMLTextAreaElement>('own-statement').value).toBe('');
  });

  it('a statement with <script> and <img onerror> is shown as text on the player\'s page and runs nothing; " 007 " and "7" are one answer', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    const nasty = 'Read this: <script>window.__tpsRan = 1</script>\n<img src=x onerror="window.__tpsRan = 2">\nThe end.';
    await addOwn({ title: 'Tricky', statement: nasty, csv: csvOf([['only input', '7']]) });
    const [sp] = await ownPuzzles(g.season_id);
    await openNow(sp.id);
    const p = await joined(g.join_code, 'Pat');
    mount(p);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/2`;
    await until(() => !!byId('puzzle-statement'), 'the puzzle page');
    const shown = byId('puzzle-statement');
    expect(shown.textContent).toBe(nasty);
    expect(shown.querySelector('script, img')).toBeNull();
    expect(shown.innerHTML).toContain('&lt;script&gt;');
    expect((window as unknown as { __tpsRan?: number }).__tpsRan).toBeUndefined();
    expect(byId<HTMLTextAreaElement>('puzzle-input').value).toBe('only input');
    expect(text('stage-heading')).toBe('Stage 1');
    setValue('answer', ' 007 ');
    (document.querySelector('form.answer-form') as HTMLFormElement).requestSubmit();
    await until(() => text('answer-result') === TEXT.oneStageDone, 'the answer judged');
    expect(document.querySelector('p.done')?.textContent).toBe(TEXT.puzzleDone);
  });

  it('the page refuses before sending anything: no title, no statement, no file, a file over 2 MB, a bad file, stages that differ from the file', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    bodies = [];
    const cases: [Own, string][] = [
      [{ title: '   ' }, CODE_MESSAGES.bad_title],
      [{ statement: 'x'.repeat(4001) }, CODE_MESSAGES.bad_statement],
      [{ csv: null }, TEXT.chooseFile],
      [{ csv: new Blob(['a'.repeat(2_097_153)]) }, TEXT.fileTooBig],
      [{ csv: 'input,answer1\na,1\nb,2\nc,\n' }, 'Line 4: the answer is empty.'],
      [{ stages: 2, csv: 'input,answer1\na,1\n' }, stagesMismatchSentence(1, 2)],
    ];
    const reads = vi.spyOn(FileReader.prototype, 'readAsText');
    for (const [o, sentence] of cases) {
      Object.defineProperty(byId('own-file'), 'files', { value: [], configurable: true });
      reads.mockClear();
      await addOwn(o);
      expect(ownStatus()).toBe(sentence);
      expect(byId<HTMLButtonElement>('own-save').disabled).toBe(false);
      // A file over 2 MB is refused by its size, before it is read into the page.
      if (sentence === TEXT.fileTooBig) expect(reads).not.toHaveBeenCalled();
    }
    reads.mockRestore();
    expect(await ownPuzzles(g.season_id)).toEqual([]);
    expect(bodies.filter((b) => b.includes('/rest/v1/season_puzzles') || b.includes('/rest/v1/pool'))).toEqual([]);
  });

  it('a row repeated with the same answer is left out and said; a pool insert that fails part way keeps the puzzle with the first pairs and says which', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    let inserts = 0;
    const flaky = new Proxy(real, {
      get(t, k, r) {
        if (k === 'insertPool')
          return async (rows: Parameters<Api['insertPool']>[0]) => {
            inserts += 1;
            if (inserts === 3) throw new Error('lost');
            return t.insertPool(rows);
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(a, { apiFor: () => flaky });
    await openSetup(g);
    await addOwn({ title: 'Repeats', csv: 'input,answer1\na,1\nb,2\na, 01\n' });
    expect(ownStatus()).toBe(`${await addedSentence(g.season_id, 'Repeats', 2, 2)} ${repeatsSentence(1)}`);
    const pairs = Array.from({ length: 60 }, (_, i) => [`in ${i}`, `${i}`] as [string, string]);
    await addOwn({ title: 'Half', csv: csvOf(pairs) });
    expect(ownStatus()).toBe(`${await addedSentence(g.season_id, 'Half', 3, 50)} ${partialPairsSentence(50, 60, 51)}`);
    const half = (await ownPuzzles(g.season_id)).find((x) => x.title === 'Half');
    expect((await poolOf(half!.id)).map((r) => r.input_text)).toEqual(pairs.slice(0, 50).map((p) => p[0]));
  });

  it('a puzzle refused by the database (here: the season already has 30 puzzles) leaves nothing and says why', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    // 29 more rows straight into the table: the page drew one, so it does not know the season is full.
    await su(
      `insert into ${S}.season_puzzles (season_id, user_id, position, kind, puzzle_key, title, stages, open_at, close_at)
       select $1, $2, n, 'library', 'k' || n, 'P' || n, 2, now() + n * interval '1 day', now() + n * interval '1 day' + interval '1 hour' from generate_series(2, 30) n`,
      [g.season_id, a.id],
    );
    await addOwn({ title: 'One too many' });
    // The 30-puzzle trigger refuses it: nothing is stored, the page is read again (review R5.1-6 (a)) and says so.
    expect(ownStatus()).toBe(`${CODE_MESSAGES.too_many_puzzles} ${TEXT.chooseFileAgain}`);
    // What was typed stays across that redraw.
    expect(byId<HTMLInputElement>('own-title').value).toBe('One too many');
    expect(await ownPuzzles(g.season_id)).toEqual([]);
    await reopenSetup(g);
    await addOwn({ title: 'Still too many' });
    expect(ownStatus()).toBe(CODE_MESSAGES.too_many_puzzles);
  });
});

describe('AC-47: an uploaded puzzle of 30 pairs and 30 players', () => {
  it('gives every player a different pair, accepts each player\'s own answer and no other player\'s (equal answers listed), refuses the 31st, and the organiser sees "30 of 30 inputs used"', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    // Pairs 28 and 29 have the same answer: the one exception the criterion allows, listed here.
    const answerOf = (i: number) => (i === 29 ? 'answer-28' : `answer-${i}`);
    const pairs = Array.from({ length: 30 }, (_, i) => [`input number ${i}\n${'#'.repeat(i)}`, answerOf(i)] as [string, string]);
    await addOwn({ title: 'Thirty', csv: csvOf(pairs) });
    const [sp] = await ownPuzzles(g.season_id);
    await openNow(sp.id);
    const players: { p: Person; input: string }[] = [];
    for (let i = 0; i < 30; i++) {
      const p = await joined(g.join_code, `Player ${i}`);
      const r = await apiOf(p).assignInput(sp.id);
      if (!r.ok || r.kind !== 'text') throw new Error('no text input');
      players.push({ p, input: r.input });
    }
    const idx = await su<{ idx: number }>(`select p.idx from ${S}.assignments a join ${S}.pool p on p.id = a.pool_id where a.season_puzzle_id = $1`, [sp.id]);
    expect(new Set(idx.map((r) => r.idx)).size).toBe(30);
    expect(new Set(players.map((x) => x.input)).size).toBe(30);
    const own = (input: string) => pairs.find((x) => x[0] === input)![1];
    const equal = new Set(['answer-28']);
    for (const [i, { p, input }] of players.entries()) {
      const other = own(players[(i + 1) % 30].input);
      const tryOther = await apiOf(p).recordAnswer(sp.id, 1, other);
      if (!tryOther.ok) throw new Error(tryOther.code);
      // Another player's answer is refused, except where the two pairs share it.
      expect(tryOther.correct, `player ${i} with another's answer`).toBe(other === own(input) && equal.has(other));
      if (tryOther.correct) continue;
      const mine = await apiOf(p).recordAnswer(sp.id, 1, own(input));
      expect(mine.ok && mine.correct, `player ${i}'s own answer`).toBe(true);
    }
    // The 31st player: no input left, in the page's words.
    const late = await joined(g.join_code, 'Latecomer');
    mount(late);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/2`;
    await until(() => !!document.querySelector('p.refusal'), 'the refusal');
    expect(document.querySelector('p.refusal')?.textContent).toBe('There are no inputs left for this puzzle. Ask your organiser to add more.');
    // The organiser's page, from pool_status.
    mount(a);
    await openSetup(g);
    expect(text(`own-used-${sp.id}`)).toBe('30 of 30 inputs used');
  });
});

describe('AC-48: more inputs for a running puzzle', () => {
  it('"Add more pairs" appends with the next idx; players keep their input and a later player gets a new one; the same input twice is refused', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    await addOwn({ title: 'Growing', stages: 2, csv: csvOf([['first', '1', 'one'], ['second', '2', 'two']], 2) });
    const [sp] = await ownPuzzles(g.season_id);
    await openNow(sp.id);
    const p1 = await joined(g.join_code, 'Ann');
    const p2 = await joined(g.join_code, 'Bob');
    const in1 = await apiOf(p1).assignInput(sp.id);
    const in2 = await apiOf(p2).assignInput(sp.id);
    await reopenSetup(g);
    expect(text(`own-used-${sp.id}`)).toBe(usedSentence(2, 2));
    // A file of one stage for a puzzle of two: refused beside the button.
    choose(`own-more-file-${sp.id}`, 'input,answer1\nthird,3\n');
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`) === stagesMismatchSentence(1, 2), 'the stages refusal');
    // Two new pairs.
    choose(`own-more-file-${sp.id}`, csvOf([['third', '3', 'three'], ['fourth', '4', 'four']], 2));
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`) === pairsAddedSentence(2, 'Growing'), 'the pairs added');
    expect(document.activeElement?.id).toBe(`own-more-${sp.id}`);
    expect(text(`own-used-${sp.id}`)).toBe(usedSentence(2, 4));
    expect((await poolOf(sp.id)).map((r) => [r.idx, r.input_text])).toEqual([
      [0, 'first'],
      [1, 'second'],
      [2, 'third'],
      [3, 'fourth'],
    ]);
    // The players who had an input keep it; a later player gets one of the new ones, and its answers work.
    expect(await apiOf(p1).assignInput(sp.id)).toEqual(in1);
    expect(await apiOf(p2).assignInput(sp.id)).toEqual(in2);
    const p3 = await joined(g.join_code, 'Cy');
    expect(await apiOf(p3).assignInput(sp.id)).toEqual({ ok: true, kind: 'text', input: 'third' });
    expect(await apiOf(p3).recordAnswer(sp.id, 1, '3')).toMatchObject({ ok: true, correct: true });
    expect(await apiOf(p3).recordAnswer(sp.id, 2, 'THREE')).toMatchObject({ ok: true, correct: true });
    // The same input again, with another answer: the database's unique key on the input's hash refuses it, and
    // nothing of that file is added (the new pair beside it neither: one batch).
    choose(`own-more-file-${sp.id}`, csvOf([['fifth', '5', 'five'], ['second', '9', 'nine']], 2));
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`).startsWith(CODE_MESSAGES.input_taken), 'the refusal');
    expect(text(`own-more-status-${sp.id}`)).toBe(`${CODE_MESSAGES.input_taken} ${partialPairsSentence(0, 2, null)}`);
    expect((await poolOf(sp.id)).length).toBe(4);
    // Another form: the same input with the same answer, also refused by the database.
    choose(`own-more-file-${sp.id}`, csvOf([['first', '1', 'one']], 2));
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`).startsWith(CODE_MESSAGES.input_taken), 'the second refusal');
    // And within one file, parseUpload refuses the same input with a different answer before anything is sent.
    bodies = [];
    choose(`own-more-file-${sp.id}`, csvOf([['sixth', '6', 'six'], ['sixth', '7', 'seven']], 2));
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`) === 'Line 3: this input is also on line 2, with a different answer.', 'the file refusal');
    expect(bodies).toEqual([]);
    expect((await poolOf(sp.id)).length).toBe(4);
  });

  it('"Make more inputs" for a library puzzle: new rows after the last idx, the player keeps their seed, a later one gets another', async () => {
    const a = await person();
    const g = await groupOf(a);
    const lr = g.season_puzzle_id;
    // Lantern Row's first 100 inputs, as the group page makes them.
    expect(await topUp(apiOf(a), [lr], 100, () => true)).toEqual({ failed: false, stopped: false });
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [lr]);
    mount(a);
    const p1 = await joined(g.join_code, 'Dee');
    const first = await apiOf(p1).assignInput(lr);
    await openSetup(g);
    setValue('setup-max-players', '120');
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Make more inputs')!.click();
    await until(() => text('inputs-ready') === 'Inputs ready: 120 for each puzzle', 'the new inputs');
    const idx = await su<{ idx: number }>(`select idx from ${S}.pool where season_puzzle_id = $1 order by idx`, [lr]);
    expect(idx.map((r) => r.idx)).toEqual([...Array(120).keys()]);
    expect(await apiOf(p1).assignInput(lr)).toEqual(first);
    const p2 = await joined(g.join_code, 'Eve');
    const second = await apiOf(p2).assignInput(lr);
    expect(second.ok && first.ok && second.kind === 'seed' && first.kind === 'seed' && second.seed !== first.seed).toBe(true);
  });
});

describe('AC-48: "Add more pairs" when something fails, and at the 500', () => {
  it('a lost request says so beside the button; a page that could not be read again reads first; more than 500 inputs are refused in the page', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    const lose = new Set<string>();
    const flaky = new Proxy(real, {
      get(t, k, r) {
        const fn = Reflect.get(t, k, r) as unknown;
        if (typeof fn !== 'function') return fn;
        return async (...args: unknown[]) => {
          if (lose.delete(String(k))) throw new Error('lost');
          return (fn as (...x: unknown[]) => unknown).apply(t, args);
        };
      },
    });
    mount(a, { apiFor: () => flaky });
    await openSetup(g);
    const pairs = Array.from({ length: 499 }, (_, i) => [`input ${i}`, `${i}`] as [string, string]);
    await addOwn({ title: 'Almost full', csv: csvOf(pairs) });
    const [sp] = await ownPuzzles(g.season_id);
    expect(text(`own-used-${sp.id}`)).toBe(usedSentence(0, 499));
    // Two more would make 501: refused before anything is sent.
    bodies = [];
    choose(`own-more-file-${sp.id}`, csvOf([['new a', '1'], ['new b', '2']]));
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`) === CODE_MESSAGES.too_many_inputs, 'the 500 refusal');
    expect(bodies.filter((b) => b.includes('/rest/v1/pool'))).toEqual([]);
    // The count's request lost: the general sentence, and nothing added.
    lose.add('poolStatus');
    choose(`own-more-file-${sp.id}`, csvOf([['new a', '1']]));
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`) === CODE_MESSAGES.network, 'the lost request');
    expect(byId<HTMLButtonElement>(`own-more-${sp.id}`).disabled).toBe(false);
    // Added, but the page could not be read again: the sentence stays beside the button, and the next press reads first.
    lose.add('group');
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`) === pairsAddedSentence(1, 'Almost full'), 'added');
    expect((await poolOf(sp.id)).length).toBe(500);
    click(`own-more-${sp.id}`);
    await until(() => text('setup-status') === TEXT.readAgainRows, 'read again');
    expect(text(`own-used-${sp.id}`)).toBe(usedSentence(0, 500));
  });
});

describe('AC-49: "Preview as a player"', () => {
  it('shows the statement and the first pair\'s input; "Show the answer" reveals its answers from the file, which are never sent; after a reload the pairs need the file again', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    const csv = csvOf([['the first input\n2 3', 'platypus', 'Kookaburra'], ['second', 'b', 'c']], 2);
    await addOwn({ title: 'Preview me', stages: 2, statement: 'Count the <b>things</b>.\nTwice.', csv });
    const [sp] = await ownPuzzles(g.season_id);
    expect(previewsHeld()).toBe(1);
    bodies = [];
    click(`own-preview-${sp.id}`);
    await until(() => !!byId(`own-preview-statement-${sp.id}`), 'the preview');
    expect(byId(`own-preview-${sp.id}`).getAttribute('aria-expanded')).toBe('true');
    expect(text(`own-preview-statement-${sp.id}`)).toBe('Count the <b>things</b>.\nTwice.');
    expect(byId(`own-preview-statement-${sp.id}`).querySelector('b')).toBeNull();
    expect(byId<HTMLTextAreaElement>(`own-preview-input-${sp.id}`).value).toBe('the first input\n2 3');
    expect(byId(`own-preview-answers-${sp.id}`).hidden).toBe(true);
    expect(text(`own-preview-reveal-${sp.id}`)).toBe('Show the answer');
    click(`own-preview-reveal-${sp.id}`);
    expect(byId(`own-preview-answers-${sp.id}`).hidden).toBe(false);
    expect(text(`own-preview-answers-${sp.id}`)).toBe('Stage 1: platypusStage 2: Kookaburra');
    expect(text(`own-preview-reveal-${sp.id}`)).toBe(TEXT.hideAnswer);
    // One request: the statement; nothing of the pair goes out.
    expect(bodies.length).toBe(1);
    expect(bodies[0]).toContain('puzzle_statement');
    for (const s of ['platypus', 'kookaburra', 'the first input']) expect(bodies.join(' ').toLowerCase()).not.toContain(s);
    click(`own-preview-${sp.id}`);
    expect(byId(`own-preview-box-${sp.id}`).hidden).toBe(true);

    // A reload of the page (a new page, nothing in memory): the statement, and the pairs need the file again.
    destroyers.forEach((d) => d());
    mount(a);
    await openSetup(g);
    expect(previewsHeld()).toBe(0);
    click(`own-preview-${sp.id}`);
    await until(() => !!byId(`own-preview-need-${sp.id}`), 'the need-the-file sentence');
    expect(text(`own-preview-need-${sp.id}`)).toBe('Previews of the pairs need the file again.');
    expect(text(`own-preview-statement-${sp.id}`)).toBe('Count the <b>things</b>.\nTwice.');
    bodies = [];
    choose(`own-preview-file-${sp.id}`, csv);
    await until(() => !!byId(`own-preview-input-${sp.id}`), 'the pair from the file chosen again');
    expect(byId<HTMLTextAreaElement>(`own-preview-input-${sp.id}`).value).toBe('the first input\n2 3');
    expect(bodies).toEqual([]);
  });

  it('a statement that cannot be read says so with "Try again"; a bad file chosen again says why', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    let lose = 0;
    const flaky = new Proxy(real, {
      get(t, k, r) {
        if (k === 'puzzleStatement')
          return async (id: string) => {
            if (lose > 0) {
              lose -= 1;
              throw new Error('lost');
            }
            return t.puzzleStatement(id);
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(a, { apiFor: () => flaky });
    await openSetup(g);
    await addOwn({ title: 'Flaky' });
    const [sp] = await ownPuzzles(g.season_id);
    destroyers.forEach((d) => d());
    mount(a, { apiFor: () => flaky });
    await openSetup(g);
    lose = 1;
    click(`own-preview-${sp.id}`);
    await until(() => text(`own-preview-box-${sp.id}`).startsWith(TEXT.statementFailed), 'the failure');
    (byId(`own-preview-box-${sp.id}`).querySelector('button') as HTMLButtonElement).click();
    await until(() => !!byId(`own-preview-need-${sp.id}`), 'the preview after Try again');
    choose(`own-preview-file-${sp.id}`, 'not a csv');
    await until(() => byId(`own-preview-box-${sp.id}`).textContent?.includes('Line 1: the first line must be') ?? false, 'the file refusal');
  });
});

describe('milestone 5: an own puzzle in the order list', () => {
  it('in a season under way the opened puzzles keep their place (D-87), also before an own puzzle (Manager\'s m5 note)', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    await addOwn({ title: 'After the open one' });
    const [sp] = await ownPuzzles(g.season_id);
    // Lantern Row is open from the start: moving the own puzzle above it is saved with Lantern Row first, and said.
    click(`order-up-u-${sp.id}`);
    tick('setup-ai-allowed');
    byId<HTMLFormElement>('setup-form').requestSubmit();
    await until(() => text('setup-status').startsWith(TEXT.saved), 'saved');
    expect(text('setup-status')).toBe(`${TEXT.saved} ${TEXT.openedFirst}`);
    expect(listed()).toEqual(['p01', `u-${sp.id}`]);
  });

  it('moves like a library puzzle and is saved at its new position; left out and saved, it is removed with its inputs', async () => {
    const a = await person();
    const g = await groupOf(a);
    // A season not yet under way: Lantern Row opens tomorrow.
    await su(`update ${S}.season_puzzles set open_at = now() + interval '1 day', close_at = now() + interval '2 days' where id = $1`, [g.season_puzzle_id]);
    mount(a);
    await openSetup(g);
    await addOwn({ title: 'Mine' });
    const [sp] = await ownPuzzles(g.season_id);
    const tok = `u-${sp.id}`;
    click(`order-up-${tok}`);
    expect(listed()).toEqual([tok, 'p01']);
    expect(text('setup-picks-status')).toBe(pickedSentence('Mine', 1));
    tick('setup-ai-allowed');
    byId<HTMLFormElement>('setup-form').requestSubmit();
    await until(() => text('setup-status') !== '' && text('setup-status') !== TEXT.saving && text('setup-status') !== TEXT.preparing, 'saved');
    expect(text('setup-status')).toBe(TEXT.saved);
    const rows = await su<{ position: number; kind: string; open_at: Date }>(`select position, kind, open_at from ${S}.season_puzzles where season_id = $1 order by position`, [g.season_id]);
    expect(rows.map((r) => r.kind)).toEqual(['upload', 'library']);
    // Position order is opening order again.
    expect(rows[0].open_at.getTime()).toBeLessThan(rows[1].open_at.getTime());
    // Left out and saved: removed, with its inputs.
    click(`order-remove-${tok}`);
    byId<HTMLFormElement>('setup-form').requestSubmit();
    await until(() => text('setup-status') === TEXT.saved, 'saved again');
    expect(await ownPuzzles(g.season_id)).toEqual([]);
    expect(await poolOf(sp.id)).toEqual([]);
  });

  it('once a player holds one of its inputs it cannot be removed (already_claimed, said as "cannot be removed")', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    await addOwn({ title: 'Claimed' });
    const [sp] = await ownPuzzles(g.season_id);
    await openNow(sp.id);
    const p = await joined(g.join_code, 'Fay');
    await apiOf(p).assignInput(sp.id);
    await reopenSetup(g);
    click(`order-remove-u-${sp.id}`);
    tick('setup-ai-allowed');
    byId<HTMLFormElement>('setup-form').requestSubmit();
    await until(() => text('setup-status').endsWith(TEXT.claimedNoRemove), 'the refusal');
    expect(text('setup-status')).toBe(`Claimed: ${TEXT.claimedNoRemove}`);
    expect((await ownPuzzles(g.season_id)).length).toBe(1);
  });

  it('an order changed and not saved keeps its change across "Add my own puzzle", with the new puzzle at its end', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    click('pick-add-p03');
    click('order-up-p03');
    expect(listed()).toEqual(['p03', 'p01']);
    await addOwn({ title: 'Added during' });
    const [sp] = await ownPuzzles(g.season_id);
    expect(listed()).toEqual(['p03', 'p01', `u-${sp.id}`]);
    // The nearest case: nothing changed in the order, so the order drawn from the database holds it.
    await addOwn({ title: 'Second own' });
    const all = await ownPuzzles(g.season_id);
    expect(listed()).toEqual(['p03', 'p01', ...all.map((x) => `u-${x.id}`)]);
    expect(all.map((x) => x.position)).toEqual([2, 3]);
  });

  it('orderKeys keeps a u-<id> only for an own puzzle of this season', () => {
    expect(orderKeys('p01,u-a,u-b,u-a,p99', new Set(['a']))).toEqual(['p01', 'u-a']);
    expect(orderKeys('u-a,p02')).toEqual(['p02']);
  });

  it('after a failed redraw the next "Add my own puzzle" reads the season again first', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    let loseGroup = 0;
    const flaky = new Proxy(real, {
      get(t, k, r) {
        if (k === 'group')
          return async (id: string) => {
            if (loseGroup > 0) {
              loseGroup -= 1;
              throw new Error('lost');
            }
            return t.group(id);
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(a, { apiFor: () => flaky });
    await openSetup(g);
    loseGroup = 1;
    await addOwn({ title: 'Kept page' });
    // Added, but the page could not be read again: it stays, with the sentence beside the button.
    expect(ownStatus()).toBe(await addedSentence(g.season_id, 'Kept page', 2, 1));
    expect((await ownPuzzles(g.season_id)).length).toBe(1);
    setValue('own-title', 'Next');
    setValue('own-statement', 'S');
    choose('own-file', 'input,answer1\nq,1\n');
    byId<HTMLFormElement>('upload-form').requestSubmit();
    await until(() => text('setup-status') === TEXT.readAgainRows, 'the page read again');
    expect((await ownPuzzles(g.season_id)).length).toBe(1);
  });
});

describe('milestone 5: a change of person', () => {
  it('A signs out and B signs in: none of A\'s pairs, puzzles or typing reaches B', async () => {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    const h = mount(a);
    await openSetup(g);
    await addOwn({ title: 'Secret quiz', csv: csvOf([['secret input', 'secret answer']]) });
    setValue('own-title', 'Half typed by A');
    expect(previewsHeld()).toBe(1);
    h.setPerson(null);
    expect(previewsHeld()).toBe(0);
    h.setPerson(b);
    await until(() => document.body.textContent?.includes(TEXT.noGroups) ?? false, "B's home");
    // B opens A's setup address: refused, and nothing of A's puzzle or typing is drawn.
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/setup`;
    await until(() => !!document.querySelector('p[role="alert"]'), 'the refusal');
    for (const s of ['Secret quiz', 'secret input', 'secret answer', 'Half typed by A']) expect(document.body.textContent).not.toContain(s);
    expect(byId('own-title')).toBeNull();
    // B's own season: an empty form, and no preview held.
    const gb = await groupOf(b);
    await openSetup(gb);
    expect(byId<HTMLInputElement>('own-title').value).toBe('');
    expect(text('setup-own')).toContain(TEXT.noOwn);
    expect(previewsHeld()).toBe(0);
    expect(messageFor('not_allowed')).toBeTruthy();
  });
});

describe('review R4.1-3: "Add to the season" says what it did beside the button', () => {
  it('shows "In this season: puzzle N." under the puzzle, and the refusal there too; the list\'s live region still says each sentence once', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    // Lantern Row is in the season from the start.
    expect(byId('pick-in-p01').hidden).toBe(false);
    expect(text('pick-in-p01')).toBe('In this season: puzzle 1.');
    expect(byId('pick-in-p06').hidden).toBe(true);
    click('pick-add-p06');
    expect(text('pick-in-p06')).toBe('In this season: puzzle 2.');
    expect(byId('pick-in-p06').hidden).toBe(false);
    expect(text('setup-picks-status')).toBe(pickedSentence('Vault Clock', 2));
    // The line is not a live region: the list's region is the one a screen reader hears.
    expect(byId('pick-in-p06').getAttribute('aria-live')).toBeNull();
    click('pick-add-p06');
    expect(text('pick-in-p06')).toBe('That puzzle is already in this season. It is puzzle 2.');
    expect(text('setup-picks-status')).toBe(CODE_MESSAGES.puzzle_taken);
    // Moves keep the line current; "Remove" hides it.
    click('order-up-p06');
    expect(text('pick-in-p06')).toBe('In this season: puzzle 1.');
    expect(text('pick-in-p01')).toBe('In this season: puzzle 2.');
    click('order-remove-p06');
    expect(byId('pick-in-p06').hidden).toBe(true);
    expect(text('pick-in-p01')).toBe('In this season: puzzle 1.');
  });
});

describe('Manager\'s observation 1 at m4: after "Save season" the focus is on the button and its sentence beside it', () => {
  it('on success, on a failure, and on the read before a save from a page that could not be read', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    const lose = new Set<string>();
    const flaky = new Proxy(real, {
      get(t, k, r) {
        const fn = Reflect.get(t, k, r) as unknown;
        if (typeof fn !== 'function') return fn;
        return async (...args: unknown[]) => {
          if (lose.delete(String(k))) throw new Error('lost');
          return (fn as (...x: unknown[]) => unknown).apply(t, args);
        };
      },
    });
    mount(a, { apiFor: () => flaky });
    await openSetup(g);
    tick('setup-ai-allowed');
    byId<HTMLFormElement>('setup-form').requestSubmit();
    await until(() => text('setup-status') === TEXT.saved, 'saved');
    expect(document.activeElement?.id).toBe('setup-save');
    // A failure: drawn again with the general sentence, the focus on the button.
    setValue('setup-name', 'Renamed');
    lose.add('updateSeason');
    byId<HTMLFormElement>('setup-form').requestSubmit();
    await until(() => text('setup-status') === CODE_MESSAGES.network, 'the failure');
    expect(document.activeElement?.id).toBe('setup-save');
    expect(byId<HTMLInputElement>('setup-name').value).toBe('Renamed');
    // The nearest case kept: a page opened afresh says nothing and leaves the focus alone.
    await reopenSetup(g);
    expect(text('setup-status')).toBe('');
    expect(document.activeElement?.id).not.toBe('setup-save');
  });
});

// ---- Round 2 (review build/review-m5-r1.md, CR-6) ----

/** An Api whose named calls are lost (before they reach the database) as many times as asked, or after they ran. */
function flakyApi(p: Person) {
  const real = apiOf(p);
  const before = new Map<string, number>();
  const after = new Map<string, number>();
  const hold = new Map<string, Promise<void>>();
  const holdAfter = new Map<string, Promise<void>>();
  const api = new Proxy(real, {
    get(t, k, r) {
      const fn = Reflect.get(t, k, r) as unknown;
      if (typeof fn !== 'function') return fn;
      return async (...args: unknown[]) => {
        const key = String(k);
        const held = hold.get(key);
        if (held) await held;
        if ((before.get(key) ?? 0) > 0) {
          before.set(key, (before.get(key) ?? 0) - 1);
          throw new Error('lost on the way');
        }
        const result = await (fn as (...x: unknown[]) => Promise<unknown>).apply(t, args);
        const heldAfter = holdAfter.get(key);
        if (heldAfter) await heldAfter;
        if ((after.get(key) ?? 0) > 0) {
          after.set(key, (after.get(key) ?? 0) - 1);
          throw new Error('the answer was lost');
        }
        return result;
      };
    },
  });
  return {
    api,
    loseBefore: (k: keyof Api, n = 1) => void before.set(k, n),
    loseAfter: (k: keyof Api, n = 1) => void after.set(k, n),
    hold: (k: keyof Api) => {
      let release = () => undefined as void;
      hold.set(k, new Promise<void>((r) => (release = r)));
      return () => {
        hold.delete(k);
        release();
      };
    },
    /** Holds the named call's answer after the call has run (review R5.1-10: the row is stored, the reply waits). */
    holdAfter: (k: keyof Api) => {
      let release = () => undefined as void;
      holdAfter.set(k, new Promise<void>((r) => (release = r)));
      return () => {
        holdAfter.delete(k);
        release();
      };
    },
  };
}
const saveSeason = async (want: string = TEXT.saved) => {
  byId<HTMLFormElement>('setup-form').requestSubmit();
  const busy: string[] = ['', TEXT.saving, TEXT.preparing, TEXT.loadingSetup];
  await until(() => !busy.includes(text('setup-status')), 'the season saved');
  expect(text('setup-status')).toBe(want);
};
const NOT_UTF8 = (line: number) =>
  `Line ${line}: the file is not saved as UTF-8, so some of its characters cannot be read. Save it as UTF-8 ("CSV UTF-8" in Excel; Google Sheets' CSV download already is) and choose it again.`;
const SEMICOLONS = "Line 1: the file has semicolons between its fields. Save it with commas between the fields (Google Sheets' CSV download has them) and choose it again.";
const cp1252 = (t: string) => new Blob([Uint8Array.from([...t].map((c) => c.charCodeAt(0)))]);
const excelUtf8 = (t: string) => new Blob([new Uint8Array([0xef, 0xbb, 0xbf]), new TextEncoder().encode(t)]);
const writes = () => bodies.filter((b) => /\/rest\/v1\/(season_puzzles|pool)(\?| |$)/.test(b) && !b.includes('select='));

describe('review R5.1-1: "Save season" never deletes an own puzzle the order it saves did not know', () => {
  async function failedSave(store: Map<string, string>) {
    const a = await person();
    const g = await groupOf(a);
    const f = flakyApi(a);
    mount(a, { apiFor: () => f.api, store });
    await openSetup(g);
    click('pick-add-p03');
    tick('setup-ai-allowed');
    f.loseBefore('insertPuzzles');
    await saveSeason(CODE_MESSAGES.network);
    return { a, g, f };
  }

  it('way 1, one tab: a save that failed, then "Add my own puzzle", then the page opened again from the tab\'s record, then "Save season"', async () => {
    const store = new Map<string, string>();
    const { g } = await failedSave(store);
    await addOwn({ title: 'My quiz', csv: csvOf([['q1', '1'], ['q2', '2']]) });
    const [sp] = await ownPuzzles(g.season_id);
    await reopenSetup(g);
    await until(() => text('setup-status') === TEXT.unfinishedSave, 'the unfinished-save sentence');
    // The record's order did not know My quiz: it is put back at the end.
    expect(listed()).toEqual(['p01', 'p03', `u-${sp.id}`]);
    await saveSeason();
    expect((await ownPuzzles(g.season_id)).map((x) => x.title)).toEqual(['My quiz']);
    expect((await poolOf(sp.id)).length).toBe(2);
  });

  it('way 2, another tab: an order changed here and not saved; an own puzzle added elsewhere; a row action here; "Save season"', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    click('pick-add-p03');
    // Another tab adds an own puzzle.
    const other = apiOf(a);
    const lr = (await su<{ open_at: Date }>(`select open_at from ${S}.season_puzzles where season_id = $1`, [g.season_id]))[0];
    const id = await other.insertUploadPuzzle({ season_id: g.season_id, position: 2, kind: 'upload', title: 'From elsewhere', statement: 'S', stages: 1, open_at: new Date(lr.open_at.getTime() + 86_400_000).toISOString(), close_at: new Date(lr.open_at.getTime() + 2 * 86_400_000).toISOString() });
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Make more inputs')!.click();
    await until(() => !!byId(`own-used-${id}`), 'the redraw with the other tab\'s puzzle');
    expect(listed()).toEqual(['p01', 'p03', `u-${id}`]);
    tick('setup-ai-allowed');
    await saveSeason();
    expect((await ownPuzzles(g.season_id)).map((x) => x.title)).toEqual(['From elsewhere']);
  });

  it('way 3, a failed read: the redraw after "Add my own puzzle" is lost with an order changed; the next "Save season" reads first and keeps it', async () => {
    const a = await person();
    const g = await groupOf(a);
    const f = flakyApi(a);
    mount(a, { apiFor: () => f.api });
    await openSetup(g);
    click('pick-add-p03');
    f.loseBefore('group');
    await addOwn({ title: 'Kept anyway' });
    const [sp] = await ownPuzzles(g.season_id);
    tick('setup-ai-allowed');
    await saveSeason(TEXT.readAgain);
    expect(listed()).toEqual(['p01', 'p03', `u-${sp.id}`]);
    await saveSeason();
    expect((await ownPuzzles(g.season_id)).length).toBe(1);
  });

  it('the nearest case kept: an own puzzle removed with "Remove" stays removed across a redraw and a reload, and is deleted on "Save season"; another form: of two, only the one added later comes back', async () => {
    const store = new Map<string, string>();
    const a = await person();
    const g = await groupOf(a);
    const f = flakyApi(a);
    mount(a, { apiFor: () => f.api, store });
    await openSetup(g);
    await addOwn({ title: 'First own' });
    const [first] = await ownPuzzles(g.season_id);
    click(`order-remove-u-${first.id}`);
    // A redraw (a row action): still removed.
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Make more inputs')!.click();
    await until(() => !document.querySelector('#inputs-status')?.textContent?.includes('Making'), 'the redraw');
    await until(() => !listed().includes(`u-${first.id}`) && !!byId(`own-used-${first.id}`), 'still removed');
    // A failed save keeps the record; a second own puzzle is added; a reload from the record.
    tick('setup-ai-allowed');
    f.loseBefore('updateSeason');
    await saveSeason(CODE_MESSAGES.network);
    await addOwn({ title: 'Second own' });
    const all = await ownPuzzles(g.season_id);
    const second = all.find((x) => x.title === 'Second own')!;
    await reopenSetup(g);
    await until(() => text('setup-status') === TEXT.unfinishedSave, 'the unfinished-save sentence');
    expect(listed()).toEqual(['p01', `u-${second.id}`]);
    await saveSeason();
    expect((await ownPuzzles(g.season_id)).map((x) => x.title)).toEqual(['Second own']);
  });
});

describe('CR-6 and review R5.1-2: the page reads every file as UTF-8 and refuses one that is not, and one with semicolons', () => {
  it('a Windows-1252 file and a semicolon file chosen in the page: each sentence beside the file, and nothing written', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    bodies = [];
    await addOwn({ title: 'Legacy', csv: cp1252('input,answer1\r\n"Paris 21°C, café crème",café\r\n"naïve",42\r\n') });
    expect(ownStatus()).toBe(NOT_UTF8(2));
    // Beside the file: the status line follows the file's chooser and its button.
    expect(byId('own-file').nextElementSibling?.id).toBe('own-save');
    expect(byId('own-save').nextElementSibling?.id).toBe('own-status');
    await addOwn({ title: 'Semicolons', csv: excelUtf8('input;answer1\r\n"a;b";1\r\n') });
    expect(ownStatus()).toBe(SEMICOLONS);
    expect(writes()).toEqual([]);
    expect(await ownPuzzles(g.season_id)).toEqual([]);
    // "Add more pairs" refuses them the same way.
    await addOwn({ title: 'Plain', csv: 'input,answer1\nx,1\n' });
    const [sp] = await ownPuzzles(g.season_id);
    choose(`own-more-file-${sp.id}`, cp1252('input,answer1\ncrème,1\n'));
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`) === NOT_UTF8(2), 'the refusal of Add more pairs');
  });

  it('Excel\'s "CSV UTF-8" file (a byte order mark, \\r\\n) is accepted as written, and a player\'s "café" is right', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    await addOwn({ title: 'Accents', csv: excelUtf8('input,answer1\r\n"Paris 21°C, café crème",café\r\n') });
    const [sp] = await ownPuzzles(g.season_id);
    expect((await poolOf(sp.id)).map((r) => r.input_text)).toEqual(['Paris 21°C, café crème']);
    await openNow(sp.id);
    const p = await joined(g.join_code, 'Zoé');
    expect(await apiOf(p).assignInput(sp.id)).toEqual({ ok: true, kind: 'text', input: 'Paris 21°C, café crème' });
    expect(await apiOf(p).recordAnswer(sp.id, 1, '  café ')).toMatchObject({ ok: true, correct: true });
  });
});

describe('review R5.1-3: "Save season" keeps what was typed under "Add my own puzzle"', () => {
  it('the title, statement and stages stay; the file must be chosen again, and the page says so beside it', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    setValue('own-title', 'Half-written');
    setValue('own-statement', 'x'.repeat(1280));
    tick('own-stages-2');
    choose('own-file', 'input,answer1,answer2\na,1,2\n');
    tick('setup-ai-allowed');
    await saveSeason();
    expect(byId<HTMLInputElement>('own-title').value).toBe('Half-written');
    expect(byId<HTMLTextAreaElement>('own-statement').value).toBe('x'.repeat(1280));
    expect(byId<HTMLInputElement>('own-stages-2').checked).toBe(true);
    await until(() => ownStatus() === TEXT.chooseFileAgain, 'the file note');
    expect(await ownPuzzles(g.season_id)).toEqual([]);
    // The nearest case: with no file chosen, nothing is said there.
    await reopenSetup(g);
    tick('setup-ai-allowed');
    await saveSeason();
    expect(ownStatus()).toBe('');
  });
});

describe('review R5.1-6: no own puzzle is left with no inputs', () => {
  it('(a) a lost answer to the puzzle\'s insert, and the season cannot be read either: the page is read again, the puzzle shows, and a second press takes the next place', async () => {
    const a = await person();
    const g = await groupOf(a);
    const f = flakyApi(a);
    mount(a, { apiFor: () => f.api });
    await openSetup(g);
    f.loseAfter('insertUploadPuzzle');
    // The read that looks for the puzzle just made (review R5.2-2) is lost too: the page cannot know it, so it says so.
    f.loseBefore('puzzles');
    await addOwn({ title: 'Lost reply' });
    const [lost] = await ownPuzzles(g.season_id);
    await until(() => ownStatus() === `${CODE_MESSAGES.network} ${TEXT.chooseFileAgain}`, 'the redraw');
    expect(text(`own-used-${lost.id}`)).toBe(usedSentence(0, 0));
    expect(byId<HTMLInputElement>('own-title').value).toBe('Lost reply');
    await addOwn({ title: 'Lost reply' });
    expect((await ownPuzzles(g.season_id)).map((x) => x.position)).toEqual([2, 3]);
    expect(codeOf({ code: '23505', message: 'duplicate key value violates unique constraint "season_puzzles_position_key"' })).toBe('position_taken');
  });

  it('review R5.2-2: a lost answer to the puzzle\'s insert, with the season read again: the pairs go into the puzzle just made, and no second puzzle is made', async () => {
    const a = await person();
    const g = await groupOf(a);
    const f = flakyApi(a);
    mount(a, { apiFor: () => f.api });
    await openSetup(g);
    f.loseAfter('insertUploadPuzzle');
    await addOwn({ title: 'Lost reply', csv: 'input,answer1\nfirst,1\nsecond,2\n' });
    const [made] = await ownPuzzles(g.season_id);
    expect(ownStatus()).toBe(await addedSentence(g.season_id, 'Lost reply', 2, 2));
    expect((await ownPuzzles(g.season_id)).map((x) => [x.position, x.title])).toEqual([[2, 'Lost reply']]);
    expect((await poolOf(made.id)).map((r) => r.input_text)).toEqual(['first', 'second']);
    expect(text(`own-used-${made.id}`)).toBe(usedSentence(0, 2));
  });

  it('review R5.2-2, another form: the place was taken by another tab\'s puzzle of another title; it is not taken for this one', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    let steal = true;
    const api = new Proxy(real, {
      get(t, k, r) {
        if (k === 'insertUploadPuzzle' && steal)
          return async (row: Parameters<Api['insertUploadPuzzle']>[0]) => {
            steal = false;
            // Another tab stores its own puzzle at that place first; this insert then meets the unique key.
            await real.insertUploadPuzzle({ ...row, title: 'Other tab' });
            return real.insertUploadPuzzle(row);
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(a, { apiFor: () => api });
    await openSetup(g);
    await addOwn({ title: 'Mine', csv: 'input,answer1\nx,1\n' });
    const [other] = await ownPuzzles(g.season_id);
    await until(() => ownStatus() === `${CODE_MESSAGES.position_taken} ${TEXT.chooseFileAgain}`, 'the redraw');
    expect(other.title).toBe('Other tab');
    expect(await poolOf(other.id)).toEqual([]);
  });

  /**
   * Reviews R6.1-1 and R6.1-6, acceptance/m6.md D-109 (Manager's two-tab probe): another tab of the same organiser stores
   * an own puzzle with the same title at the same place, with the same times, just before this press's insert. Then this
   * insert is either refused by the database (`refused`) or its reply is lost (`lost`, the insert never reaching it).
   */
  function otherTabFirst(a: Person, o: { pairs: [string, string][]; then: 'refused' | 'lost'; refusePool?: boolean; change?: (row: Parameters<Api['insertUploadPuzzle']>[0]) => Partial<Parameters<Api['insertUploadPuzzle']>[0]> }) {
    const real = apiOf(a);
    let first = true;
    let other: string | null = null;
    const api = new Proxy(real, {
      get(t, k, r) {
        if (k === 'insertUploadPuzzle' && first)
          return async (row: Parameters<Api['insertUploadPuzzle']>[0]) => {
            first = false;
            other = await real.insertUploadPuzzle({ ...row, statement: 'The other tab\'s statement.', ...(o.change?.(row) ?? {}) });
            if (o.pairs.length > 0) {
              const pairs = o.pairs.map(([input, answer], i) => ({ line: i + 2, input, answers: [answer] }));
              await real.insertPool(await uploadRows(other, pairs, 1, 0));
            }
            if (o.then === 'lost') throw new Error('the reply was lost');
            return real.insertUploadPuzzle(row);
          };
        if (k === 'insertPool' && o.refusePool)
          return async () => {
            throw new ApiError('too_many_uploads', 'too_many_uploads');
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    return { api, other: () => other };
  }

  it('review R6.1-1 (probe P1): the place is taken by another tab\'s puzzle of the same title with its pairs; it is not taken for this one, nothing of it is deleted, and the page says the place is taken', async () => {
    const a = await person();
    const g = await groupOf(a);
    const o = otherTabFirst(a, { pairs: [['other-1', '1'], ['other-2', '2']], then: 'refused' });
    mount(a, { apiFor: () => o.api });
    await openSetup(g);
    await addOwn({ title: 'Bird count', csv: 'input,answer1\nmine-1,7\n' });
    await until(() => ownStatus() === `${CODE_MESSAGES.position_taken} ${TEXT.chooseFileAgain}`, 'the redraw');
    const rows = await ownPuzzles(g.season_id);
    expect(rows.map((x) => [x.id, x.title, x.statement])).toEqual([[o.other(), 'Bird count', 'The other tab\'s statement.']]);
    expect((await poolOf(rows[0].id)).map((r) => r.input_text)).toEqual(['other-1', 'other-2']);
    expect(text(`own-used-${rows[0].id}`)).toBe(usedSentence(0, 2));
  });

  it('review R6.1-1: the same, with the other tab\'s puzzle open and a player holding one of its inputs: the player keeps it', async () => {
    const a = await person();
    const g = await groupOf(a);
    let otherId = '';
    let player: Person | null = null;
    let held: unknown = null;
    const real = apiOf(a);
    let first = true;
    const api = new Proxy(real, {
      get(t, k, r) {
        if (k === 'insertUploadPuzzle' && first)
          return async (row: Parameters<Api['insertUploadPuzzle']>[0]) => {
            first = false;
            otherId = await real.insertUploadPuzzle(row);
            await real.insertPool(await uploadRows(otherId, [{ line: 2, input: 'other-1', answers: ['1'] }], 1, 0));
            await openNow(otherId);
            player = await joined(g.join_code, 'Holder');
            held = await apiOf(player).assignInput(otherId);
            // Back at its stored place and times, so the row this press looks for matches in every field.
            await su(`update ${S}.season_puzzles set open_at = $2, close_at = $3 where id = $1`, [otherId, row.open_at, row.close_at]);
            return real.insertUploadPuzzle(row);
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(a, { apiFor: () => api });
    await openSetup(g);
    await addOwn({ title: 'Bird count', csv: 'input,answer1\nmine-1,7\n' });
    await until(() => ownStatus() === `${CODE_MESSAGES.position_taken} ${TEXT.chooseFileAgain}`, 'the redraw');
    expect(held).toEqual({ ok: true, kind: 'text', input: 'other-1' });
    expect((await ownPuzzles(g.season_id)).map((x) => x.id)).toEqual([otherId]);
    expect(await su(`select count(*)::int as n from ${S}.assignments where season_puzzle_id = $1`, [otherId])).toEqual([{ n: 1 }]);
  });

  it('review R6.1-1: a refused insert never adopts, even an empty puzzle of the same title at that place', async () => {
    const a = await person();
    const g = await groupOf(a);
    const o = otherTabFirst(a, { pairs: [], then: 'refused' });
    mount(a, { apiFor: () => o.api });
    await openSetup(g);
    await addOwn({ title: 'Bird count', csv: 'input,answer1\nmine-1,7\n' });
    await until(() => ownStatus() === `${CODE_MESSAGES.position_taken} ${TEXT.chooseFileAgain}`, 'the redraw');
    const rows = await ownPuzzles(g.season_id);
    expect(rows.map((x) => x.id)).toEqual([o.other()]);
    expect(await poolOf(rows[0].id)).toEqual([]);
  });

  it('review R6.1-6: a lost reply, and at that place another tab\'s puzzle of the same title that holds pairs: it is not taken, and nothing of it is deleted', async () => {
    const a = await person();
    const g = await groupOf(a);
    const o = otherTabFirst(a, { pairs: [['other-1', '1']], then: 'lost' });
    mount(a, { apiFor: () => o.api });
    await openSetup(g);
    await addOwn({ title: 'Bird count', csv: 'input,answer1\nmine-1,7\n' });
    await until(() => ownStatus() === `${CODE_MESSAGES.network} ${TEXT.chooseFileAgain}`, 'the redraw');
    const rows = await ownPuzzles(g.season_id);
    expect(rows.map((x) => x.id)).toEqual([o.other()]);
    expect((await poolOf(rows[0].id)).map((r) => r.input_text)).toEqual(['other-1']);
  });

  it('review R6.1-6: a lost reply, and another tab\'s empty puzzle of the same title there: the pairs go into it (it cannot be told from this press\'s own)', async () => {
    const a = await person();
    const g = await groupOf(a);
    const o = otherTabFirst(a, { pairs: [], then: 'lost' });
    mount(a, { apiFor: () => o.api });
    await openSetup(g);
    await addOwn({ title: 'Bird count', csv: 'input,answer1\nmine-1,7\n' });
    const want = await addedSentence(g.season_id, 'Bird count', 2, 1);
    await until(() => ownStatus() === want, 'the redraw');
    const rows = await ownPuzzles(g.season_id);
    expect(rows.map((x) => x.id)).toEqual([o.other()]);
    expect((await poolOf(rows[0].id)).map((r) => r.input_text)).toEqual(['mine-1']);
  });

  it('review R6.1-6, R5.1-6 (b): a lost reply, the puzzle found, and its first batch refused: while it is still empty it is taken out, so no own puzzle opens with no inputs', async () => {
    const a = await person();
    const g = await groupOf(a);
    const o = otherTabFirst(a, { pairs: [], then: 'lost', refusePool: true });
    mount(a, { apiFor: () => o.api });
    await openSetup(g);
    await addOwn({ title: 'Bird count', csv: 'input,answer1\nmine-1,7\n' });
    expect(ownStatus()).toBe(`${CODE_MESSAGES.too_many_uploads} ${TEXT.ownNothingAdded}`);
    expect(await ownPuzzles(g.season_id)).toEqual([]);
  });

  it('review R6.1-6: the same, but another tab put pairs into that puzzle meanwhile: it is kept with them, and the page says so', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    let first = true;
    let other = '';
    const api = new Proxy(real, {
      get(t, k, r) {
        if (k === 'insertUploadPuzzle' && first)
          return async (row: Parameters<Api['insertUploadPuzzle']>[0]) => {
            first = false;
            other = await real.insertUploadPuzzle(row);
            throw new Error('the reply was lost');
          };
        if (k === 'insertPool')
          return async () => {
            // The other tab's pairs land first; this press's batch then meets them.
            await real.insertPool(await uploadRows(other, [{ line: 2, input: 'other-1', answers: ['1'] }], 1, 0));
            throw new ApiError('input_taken', 'input_taken');
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(a, { apiFor: () => api });
    await openSetup(g);
    await addOwn({ title: 'Bird count', csv: 'input,answer1\nmine-1,7\n' });
    await until(() => !!byId(`own-used-${other}`), 'the redraw');
    expect((await poolOf(other)).map((r) => r.input_text)).toEqual(['other-1']);
    expect(ownStatus()).toBe(`${CODE_MESSAGES.input_taken} ${partialPairsSentence(0, 1, null)} ${TEXT.ownAdoptedKept}`);
  });

  it('review R6.2-3: a lost reply, and another tab\'s empty puzzle with the same title at that place but other stages: it is not taken', async () => {
    const a = await person();
    const g = await groupOf(a);
    const o = otherTabFirst(a, { pairs: [], then: 'lost', change: () => ({ stages: 2 }) });
    mount(a, { apiFor: () => o.api });
    await openSetup(g);
    await addOwn({ title: 'Bird count', stages: 1, csv: 'input,answer1\nmine-1,7\n' });
    await until(() => ownStatus() === `${CODE_MESSAGES.network} ${TEXT.chooseFileAgain}`, 'the redraw');
    const rows = await ownPuzzles(g.season_id);
    expect(rows.map((x) => [x.id, x.stages])).toEqual([[o.other(), 2]]);
    expect(await poolOf(o.other() ?? '')).toEqual([]);
  });

  it('review R6.2-3: the same with other times (opening an hour later, or closing an hour later): it is not taken', async () => {
    const hour = 3_600_000;
    const later = (iso: string) => new Date(Date.parse(iso) + hour).toISOString();
    for (const change of [(row: Parameters<Api['insertUploadPuzzle']>[0]) => ({ open_at: later(row.open_at) }), (row: Parameters<Api['insertUploadPuzzle']>[0]) => ({ close_at: later(row.close_at) })]) {
      const a = await person();
      const g = await groupOf(a);
      const o = otherTabFirst(a, { pairs: [], then: 'lost', change });
      mount(a, { apiFor: () => o.api });
      await openSetup(g);
      await addOwn({ title: 'Bird count', csv: 'input,answer1\nmine-1,7\n' });
      await until(() => ownStatus() === `${CODE_MESSAGES.network} ${TEXT.chooseFileAgain}`, 'the redraw');
      expect((await ownPuzzles(g.season_id)).map((x) => x.id)).toEqual([o.other()]);
      expect(await poolOf(o.other() ?? '')).toEqual([]);
    }
  });

  it('review R6.2-1 (probe Q1): a lost reply, the stored puzzle found, and its pairs\' read lost too: it is neither taken nor deleted, the page says it is stored there, and no second puzzle is made by that press', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    let made = '';
    let loseStatus = true;
    const api = new Proxy(real, {
      get(t, k, r) {
        if (k === 'insertUploadPuzzle')
          return async (row: Parameters<Api['insertUploadPuzzle']>[0]) => {
            const id = await real.insertUploadPuzzle(row);
            if (!made) {
              made = id;
              throw new ApiError('network', 'Failed to fetch');
            }
            return id;
          };
        if (k === 'poolStatus')
          return async (id: string) => {
            if (loseStatus && id === made) {
              loseStatus = false;
              throw new ApiError('network', 'Failed to fetch');
            }
            return real.poolStatus(id);
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(a, { apiFor: () => api });
    await openSetup(g);
    await addOwn({ title: 'Lost twice', csv: 'input,answer1\nfirst,1\n' });
    await until(() => !!byId(`own-used-${made}`), 'the redraw');
    expect(ownStatus()).toBe(`${CODE_MESSAGES.network} ${TEXT.ownAdoptedKept}`);
    expect(text(`own-used-${made}`)).toBe(usedSentence(0, 0));
    expect((await ownPuzzles(g.season_id)).map((x) => [x.id, x.position])).toEqual([[made, 2]]);
    // What was typed stays, so the organiser can add the pairs to it with "Add more pairs" rather than press again.
    expect(byId<HTMLInputElement>('own-title').value).toBe('Lost twice');
  });

  it('review R6.2-2 (a) (probe Q2): this press made the puzzle, another tab that found it put a pair in first, and this press\'s batch fails: it is read again and kept with that pair', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    let made = '';
    let first = true;
    const api = new Proxy(real, {
      get(t, k, r) {
        if (k === 'insertUploadPuzzle') return async (row: Parameters<Api['insertUploadPuzzle']>[0]) => (made = await real.insertUploadPuzzle(row));
        if (k === 'insertPool')
          return async (batch: Parameters<Api['insertPool']>[0]) => {
            if (first) {
              first = false;
              // The other tab (which took this puzzle after its own lost reply) stores its pair at idx 0 first.
              await real.insertPool(await uploadRows(made, [{ line: 2, input: 'other-1', answers: ['1'] }], 1, 0));
            }
            return real.insertPool(batch);
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(a, { apiFor: () => api });
    await openSetup(g);
    await addOwn({ title: 'Bird count', csv: 'input,answer1\nmine-1,7\n' });
    await until(() => !!byId(`own-used-${made}`), 'the redraw');
    expect(ownStatus().endsWith(TEXT.ownAdoptedKept)).toBe(true);
    expect((await ownPuzzles(g.season_id)).map((x) => x.id)).toEqual([made]);
    expect((await poolOf(made)).map((x) => x.input_text)).toEqual(['other-1']);
  });

  it('review R6.1-1: the named case of R5.2-2 with the insert answered by "network" (an ApiError) is still adopted', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    const api = new Proxy(real, {
      get(t, k, r) {
        if (k === 'insertUploadPuzzle')
          return async (row: Parameters<Api['insertUploadPuzzle']>[0]) => {
            await real.insertUploadPuzzle(row);
            throw new ApiError('network', 'Failed to fetch');
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(a, { apiFor: () => api });
    await openSetup(g);
    await addOwn({ title: 'Lost reply', csv: 'input,answer1\nfirst,1\n' });
    const [made] = await ownPuzzles(g.season_id);
    expect(ownStatus()).toBe(await addedSentence(g.season_id, 'Lost reply', 2, 1));
    expect((await poolOf(made.id)).map((r) => r.input_text)).toEqual(['first']);
  });

  it('(b) a first batch refused: the puzzle just made is taken out, and the page says nothing was added; when that fails, the puzzle shows', async () => {
    const a = await person();
    const g = await groupOf(a);
    const real = apiOf(a);
    let refuse = 0;
    let loseDelete = 0;
    const api = new Proxy(real, {
      get(t, k, r) {
        if (k === 'insertPool' && refuse > 0)
          return async () => {
            refuse -= 1;
            throw new ApiError('too_many_uploads', 'too_many_uploads');
          };
        if (k === 'deletePuzzle' && loseDelete > 0)
          return async () => {
            loseDelete -= 1;
            throw new Error('lost');
          };
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(a, { apiFor: () => api });
    await openSetup(g);
    const held = previewsHeld();
    refuse = 2;
    await addOwn({ title: 'Sixty-first' });
    expect(ownStatus()).toBe(`${CODE_MESSAGES.too_many_uploads} ${TEXT.ownNothingAdded}`);
    expect(await ownPuzzles(g.season_id)).toEqual([]);
    expect(previewsHeld()).toBe(held);
    // Pressed again with the same file (still chosen): the same, and still no puzzle.
    byId<HTMLFormElement>('upload-form').requestSubmit();
    await until(() => !byId<HTMLButtonElement>('own-save').disabled && ownStatus() !== TEXT.savingOwn, 'the second press');
    expect(ownStatus()).toBe(`${CODE_MESSAGES.too_many_uploads} ${TEXT.ownNothingAdded}`);
    expect(await ownPuzzles(g.season_id)).toEqual([]);
    // The deletion lost too: the puzzle is shown, with 0 inputs, and the sentence says which pairs are stored.
    refuse = 1;
    loseDelete = 1;
    await addOwn({ title: 'Stayed' });
    const [kept] = await ownPuzzles(g.season_id);
    await until(() => !!byId(`own-used-${kept.id}`), 'the redraw');
    expect(ownStatus()).toBe(`${await addedSentence(g.season_id, 'Stayed', 2, 0)} ${CODE_MESSAGES.too_many_uploads} ${partialPairsSentence(0, 1, null)} ${TEXT.ownEmptyKept}`);
  });
});

describe('review R5.1-7: the times an own puzzle gets', () => {
  it('(b) puzzle 1 held open for 2,520 hours: the own puzzle takes the cadence\'s window, not the refusal', async () => {
    const a = await person();
    const g = await groupOf(a);
    await su(`update ${S}.season_puzzles set close_at = open_at + interval '2520 hours' where id = $1`, [g.season_puzzle_id]);
    mount(a);
    await openSetup(g);
    await addOwn({ title: 'After a long warm-up' });
    const [sp] = await ownPuzzles(g.season_id);
    expect(sp.close_at.getTime() - sp.open_at.getTime()).toBe(24 * 3_600_000);
    expect(ownStatus()).toBe(await addedSentence(g.season_id, 'After a long warm-up', 2, 1));
  });

  it('review R5.1-10 (setup.ts:536): the slot comes after every stored puzzle, not only after now', async () => {
    const a = await person();
    const g = await groupOf(a);
    // Lantern Row in 3 days at 09:00 Los Angeles time.
    const d3 = forwardSlots({ tz: 'America/Los_Angeles', firstOpen: localText('America/Los_Angeles', new Date(Date.now() + 3 * 86_400_000).toISOString()).slice(0, 11) + '09:00', cadence: 'daily', windowHours: 24 }, Date.now(), 1)[0];
    await su(`update ${S}.season_puzzles set open_at = $2, close_at = $3 where id = $1`, [g.season_puzzle_id, d3.open_at, d3.close_at]);
    mount(a);
    await openSetup(g);
    await addOwn({ title: 'Later still' });
    const [sp] = await ownPuzzles(g.season_id);
    const next = forwardSlots({ tz: 'America/Los_Angeles', firstOpen: localText('America/Los_Angeles', d3.open_at), cadence: 'daily', windowHours: 24 }, Date.parse(d3.open_at), 1)[0];
    expect(sp.open_at.toISOString()).toBe(next.open_at);
  });
});

describe('review R5.1-10: the lines that had no test', () => {
  it('setup.ts:609: "Add more pairs" numbers from pool_status read again, after pairs another tab added', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    await addOwn({ title: 'Two tabs', csv: csvOf([['a', '1'], ['b', '2']]) });
    const [sp] = await ownPuzzles(g.season_id);
    // Another tab adds one pair (idx 2) after this page was drawn.
    const { uploadRows } = await import('../src/core/upload');
    await apiOf(a).insertPool(await uploadRows(sp.id, [{ line: 2, input: 'c', answers: ['3'] }], 1, 2));
    choose(`own-more-file-${sp.id}`, csvOf([['d', '4']]));
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`) === pairsAddedSentence(1, 'Two tabs'), 'added');
    expect((await poolOf(sp.id)).map((r) => [r.idx, r.input_text])).toEqual([
      [0, 'a'],
      [1, 'b'],
      [2, 'c'],
      [3, 'd'],
    ]);
  });

  it('setup.ts:557: a pair is not kept for the preview when the person changed while the upload ran', async () => {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    const f = flakyApi(a);
    const h = mount(a, { apiFor: (p) => (p.id === a.id ? f.api : apiOf(p)) });
    await openSetup(g);
    // The batch is stored and its reply held (review R5.1-10, m5 r2: as the reviewer's probe QH), then the person changes.
    const release = f.holdAfter('insertPool');
    setValue('own-title', 'Interrupted');
    setValue('own-statement', 'S');
    choose('own-file', 'input,answer1\nsecret,1\n');
    byId<HTMLFormElement>('upload-form').requestSubmit();
    await until(() => ownStatus() === TEXT.savingOwn, 'saving');
    let stored = 0;
    for (let i = 0; i < 2000 && stored === 0; i++) {
      const [sp] = await ownPuzzles(g.season_id);
      stored = sp ? (await poolOf(sp.id)).length : 0;
      if (stored === 0) await new Promise((r) => setTimeout(r, 0));
    }
    expect(stored).toBe(1);
    h.setPerson(b);
    release();
    await until(() => document.body.textContent?.includes(TEXT.noGroups) ?? false, "B's home");
    for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 0));
    expect(previewsHeld()).toBe(0);
  });

  it('setup.ts:613: "Add more pairs" into a puzzle that had inputs does not make its pairs the preview\'s "first pair"', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    await addOwn({ title: 'Had inputs', csv: csvOf([['first', '1']]) });
    const [sp] = await ownPuzzles(g.season_id);
    destroyers.forEach((d) => d());
    mount(a);
    await openSetup(g);
    expect(previewsHeld()).toBe(0);
    choose(`own-more-file-${sp.id}`, csvOf([['second', '2']]));
    click(`own-more-${sp.id}`);
    await until(() => text(`own-more-status-${sp.id}`) === pairsAddedSentence(1, 'Had inputs'), 'added');
    expect(previewsHeld()).toBe(0);
    click(`own-preview-${sp.id}`);
    await until(() => !!byId(`own-preview-need-${sp.id}`), 'the preview asks for the file');
    // Another form of the preview's file check: a file of two stages for a puzzle of one is refused there.
    choose(`own-preview-file-${sp.id}`, 'input,answer1,answer2\nfirst,1,2\n');
    await until(() => byId(`own-preview-box-${sp.id}`).textContent?.includes(stagesMismatchSentence(2, 1)) ?? false, 'the stages refusal');
  });

  it('setup.ts:533: a season of 30 puzzles is refused in the page, with no write', async () => {
    const a = await person();
    const g = await groupOf(a);
    await su(
      `insert into ${S}.season_puzzles (season_id, user_id, position, kind, puzzle_key, title, stages, open_at, close_at)
       select $1, $2, n, 'library', 'k' || n, 'P' || n, 2, now() + n * interval '1 day', now() + n * interval '1 day' + interval '1 hour' from generate_series(2, 30) n`,
      [g.season_id, a.id],
    );
    mount(a);
    await openSetup(g);
    bodies = [];
    await addOwn({ title: 'Thirty-first' });
    expect(ownStatus()).toBe(CODE_MESSAGES.too_many_puzzles);
    expect(writes()).toEqual([]);
  });

  it('app.ts: a finished own puzzle shows no stage heading; a refused puzzle_statement is the page\'s failure, not an empty statement', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    await addOwn({ title: 'Done soon', csv: csvOf([['in', '5'], ['in two', '6']]) });
    const [sp] = await ownPuzzles(g.season_id);
    await openNow(sp.id);
    const p = await joined(g.join_code, 'Finisher');
    await apiOf(p).assignInput(sp.id);
    await apiOf(p).recordAnswer(sp.id, 1, '5');
    mount(p);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/2`;
    await until(() => !!document.querySelector('p.done'), 'the finished page');
    expect(byId('puzzle-statement')).not.toBeNull();
    expect(document.querySelectorAll('main h3[id^="stage"]').length).toBe(0);
    // puzzle_statement refused: the page says it could not load the puzzle.
    const q = await joined(g.join_code, 'Refused');
    const refusing = new Proxy(apiOf(q), {
      get(t, k, r) {
        if (k === 'puzzleStatement') return async () => ({ ok: false, code: 'not_member' });
        return Reflect.get(t, k, r) as unknown;
      },
    });
    mount(q, { apiFor: () => refusing });
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/2`;
    await until(() => document.body.textContent?.includes(TEXT.puzzleFailed) ?? false, 'the failure');
    expect(byId('puzzle-statement')).toBeNull();
  });
});

// ---- Milestone 6: the findings carried from milestone 5 (build/review-index.md) and Manager's wording notes ----

/** An Api whose insertPool waits for a gate and is then refused, and whose deletePuzzle can be lost, counted. */
function gatedApi(p: Person, opts: { loseDelete: boolean }) {
  const real = apiOf(p);
  let open = () => undefined as void;
  const gate = new Promise<void>((r) => (open = r));
  let deletes = 0;
  const api = new Proxy(real, {
    get(t, k, r) {
      if (k === 'insertPool')
        return async () => {
          await gate;
          throw new ApiError('too_many_uploads', 'too_many_uploads');
        };
      if (k === 'deletePuzzle')
        return async (id: string) => {
          deletes += 1;
          if (opts.loseDelete) throw new Error('lost');
          return real.deletePuzzle(id);
        };
      return Reflect.get(t, k, r) as unknown;
    },
  });
  return { api, open: () => open(), deletes: () => deletes };
}

describe('milestone 6: review R5.2-3 and R5.2-5, an upload that stores no pair while the organiser has left the page', () => {
  it('R5.2-3: the empty puzzle is still deleted after the page was left; the group page stays on screen', async () => {
    const a = await person();
    const g = await groupOf(a);
    const x = gatedApi(a, { loseDelete: false });
    mount(a, { apiFor: () => x.api });
    await openSetup(g);
    setValue('own-title', 'Left behind');
    setValue('own-statement', 'S');
    choose('own-file', 'input,answer1\nx,1\n');
    byId<HTMLFormElement>('upload-form').requestSubmit();
    await until(() => ownStatus() === TEXT.savingOwn, 'saving');
    for (let i = 0; i < 2000 && (await ownPuzzles(g.season_id)).length === 0; i++) await new Promise((r) => setTimeout(r, 0));
    expect((await ownPuzzles(g.season_id)).length).toBe(1);
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!byId('seasons-heading'), 'the group page');
    x.open();
    await until(() => x.deletes() === 1, 'the deletion');
    for (let i = 0; i < 2000 && (await ownPuzzles(g.season_id)).length > 0; i++) await new Promise((r) => setTimeout(r, 0));
    expect(await ownPuzzles(g.season_id)).toEqual([]);
    expect(byId('seasons-heading')).not.toBeNull();
    expect(byId('own-save')).toBeNull();
  });

  it('R5.2-5 (setup.ts, the live check before the redraw): the deletion lost after the page was left draws no setup page over the group page', async () => {
    const a = await person();
    const g = await groupOf(a);
    const x = gatedApi(a, { loseDelete: true });
    mount(a, { apiFor: () => x.api });
    await openSetup(g);
    setValue('own-title', 'Stays empty');
    setValue('own-statement', 'S');
    choose('own-file', 'input,answer1\nx,1\n');
    byId<HTMLFormElement>('upload-form').requestSubmit();
    await until(() => ownStatus() === TEXT.savingOwn, 'saving');
    for (let i = 0; i < 2000 && (await ownPuzzles(g.season_id)).length === 0; i++) await new Promise((r) => setTimeout(r, 0));
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!byId('seasons-heading'), 'the group page');
    x.open();
    await until(() => x.deletes() === 1, 'the deletion tried');
    // A redraw would read the season (several requests): give it far more turns than it needs, then look.
    for (let i = 0; i < 400; i++) await new Promise((r) => setTimeout(r, 0));
    expect(byId('own-save')).toBeNull();
    expect(byId('seasons-heading')).not.toBeNull();
    // The nearest case kept: on the page, the same loss redraws it with the empty puzzle and the way out.
    expect((await ownPuzzles(g.season_id)).map((p) => p.title)).toEqual(['Stays empty']);
  });
});

describe('milestone 6: Manager\'s wording notes at m5', () => {
  it('a claimed library puzzle replaced by another is "cannot be replaced"; left out, it is "cannot be removed"', async () => {
    const a = await person();
    const g = await groupOf(a);
    expect(await topUp(apiOf(a), [g.season_puzzle_id], 3, () => true)).toEqual({ failed: false, stopped: false });
    const p = await joined(g.join_code, 'Gil');
    expect((await apiOf(p).assignInput(g.season_puzzle_id)).ok).toBe(true);
    mount(a);
    await openSetup(g);
    // Bakery Queue joins the season first, and is saved.
    click('pick-add-p02');
    tick('setup-ai-allowed');
    await saveSeason();
    // Removed: Lantern Row only left out.
    click('order-remove-p01');
    byId<HTMLFormElement>('setup-form').requestSubmit();
    await until(() => text('setup-status').startsWith('Lantern Row: '), 'the refusal of the removal');
    expect(text('setup-status')).toBe(`Lantern Row: ${TEXT.claimedNoRemove}`);
    // Replaced: Lantern Row out and Seed Trays in, so the plan gives Lantern Row's row to Seed Trays.
    await reopenSetup(g);
    click('order-remove-p01');
    click('pick-add-p03');
    byId<HTMLFormElement>('setup-form').requestSubmit();
    await until(() => text('setup-status').startsWith('Lantern Row: '), 'the refusal of the replacement');
    expect(text('setup-status')).toBe(`Lantern Row: ${CODE_MESSAGES.already_claimed}`);
  });

  it('"Only 0 of the 2 pairs" is no longer said: nothing stored says so plainly; one or more stored is as before', () => {
    expect(partialPairsSentence(0, 2, null)).toBe('None of the 2 pairs were saved.');
    expect(partialPairsSentence(0, 1, null)).toBe('The pair was not saved.');
    expect(partialPairsSentence(1, 3, 2)).toBe('Only 1 of the 3 pairs were saved (up to line 2 of the file). Add the others with "Add more pairs".');
  });
});
