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
import { localText } from '../src/core/schedule';
import { SupabaseApi, type Api } from '../src/lib/api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { mountApp, type AppDeps, type Person } from '../src/ui/app';
import { topUp } from '../src/ui/inputs';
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

function mount(first: Person, opts: { apiFor?: (p: Person) => Api } = {}) {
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
    storage: null,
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
    expect(ownStatus()).toBe(ownAddedSentence('Week 1 quiz', 2, 3));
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
    expect(ownStatus()).toBe(`${ownAddedSentence('Repeats', 2, 2)} ${repeatsSentence(1)}`);
    const pairs = Array.from({ length: 60 }, (_, i) => [`in ${i}`, `${i}`] as [string, string]);
    await addOwn({ title: 'Half', csv: csvOf(pairs) });
    expect(ownStatus()).toBe(`${ownAddedSentence('Half', 3, 50)} ${partialPairsSentence(50, 60, 51)}`);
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
    // The unique position or the 30-puzzle trigger refuses it; either way nothing is stored and the page says so.
    expect([CODE_MESSAGES.too_many_puzzles, CODE_MESSAGES.network]).toContain(ownStatus());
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

  it('once a player holds one of its inputs it cannot be removed (already_claimed)', async () => {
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
    await until(() => text('setup-status').endsWith(CODE_MESSAGES.already_claimed), 'the refusal');
    expect(text('setup-status')).toBe(`Claimed: ${CODE_MESSAGES.already_claimed}`);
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
    expect(ownStatus()).toBe(ownAddedSentence('Kept page', 2, 1));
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
