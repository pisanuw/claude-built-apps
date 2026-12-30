// @vitest-environment jsdom
/**
 * Milestone 1b in jsdom: AC-15 (the first answer posted, kept pending, sent again; never a later one; the device id),
 * AC-17 (the histogram and its parts) and AC-18 (its states: loading, not available, the level changed, an answer not
 * recorded), with a fake `/api/answers` (test/helpers/page.ts FakeApi). The page's HTTP client and the device id are
 * tested at the end.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEVELS, solutionOf } from '../src/levels';
import { binsOf } from '../src/core/histogram';
import { sha256Hex } from '../src/core/sha256';
import { httpAnswersApi, type ApiResult, type Histogram, type PostAnswer } from '../src/lib/answers-api';
import { DEVICE_KEY, localDevice, newDeviceId, playerHash } from '../src/lib/device';
import { STORAGE_KEY } from '../src/lib/store';
import { moveBuckets, TEXT } from '../src/ui/histogram';
import { all, clickWord, control, FakeApi, FakeStorage, flush, go, mount, type Page } from './helpers/page';

const L1 = LEVELS[0];
const SOL1 = solutionOf(L1);
const OPT1 = SOL1.optimum.answer; // 85
const GREEDY1 = SOL1.greedyAnswer; // 179
const DEVICE = 'd'.repeat(32);
let page: Page;

afterEach(() => {
  page?.app.destroy();
});

const hist = (over: Partial<Histogram> = {}): Histogram => {
  const scores = over.scores ?? [{ score: 85, count: 2 }, { score: 109, count: 3 }, { score: 179, count: 5 }];
  return {
    optimum: 85,
    greedy: 179,
    bins: binsOf(85, 179, scores),
    scores,
    count: scores.reduce((s, x) => s + x.count, 0),
    moves: [{ moves: 5, count: 4 }, { moves: 9, count: 6 }],
    omitted: 0,
    drawn: scores.length,
    ...over,
  };
};
const posted = (over: Partial<PostAnswer> = {}): ApiResult<PostAnswer> => ({ kind: 'ok', body: { ...hist(), recorded: true, score: 85, betterThan: 80, ...over } });

/** Opens w1-01 with an API that waits for the test, places `answer` and presses "Set it". */
function setAnswer(answer: readonly number[], p?: Page) {
  if (!p) {
    const api = new FakeApi();
    api.auto = null;
    page = mount('#/level/w1-01', new FakeStorage(), api);
  }
  for (const k of answer) clickWord(k - 1);
  control('Set it').click();
}
const histText = () => document.querySelector('.histogram')?.textContent ?? '';
const stored = () => page.storage.progress();
const tryAgainLevel = () => all('.reveal .buttons button').find((b) => b.textContent === 'Try again') as HTMLElement;

describe('AC-15: the first answer', () => {
  it('posts the key, the answer, the move count and the player hash, and nothing else, at the first "Set it"', async () => {
    setAnswer(OPT1);
    expect(page.api.posts).toEqual([{ key: L1.key, answer: [...OPT1], moves: 5, hash: sha256Hex(`${DEVICE}:${L1.key}`) }]);
    expect(Object.keys(page.api.posts[0]).sort()).toEqual(['answer', 'hash', 'key', 'moves']);
    expect(JSON.stringify(page.api.posts)).not.toContain(DEVICE); // the device id itself is never sent
    expect(stored().levels['w1-01'].first).toEqual({ key: L1.key, answer: OPT1, moves: 5, state: 'pending' });
    expect(document.querySelector('.reveal')?.textContent).toContain('Only your first answer counts in the histogram.');
    page.api.answer(posted());
    await flush();
    expect(stored().levels['w1-01'].first.state).toBe('recorded');
  });

  it('never posts a later answer: the next reveal reads the histogram, with the first answer marked', async () => {
    setAnswer(GREEDY1);
    page.api.answer(posted({ score: 179, betterThan: 0 }));
    await flush();
    tryAgainLevel().click();
    expect(page.api.posts).toHaveLength(1); // recorded: nothing to send again
    for (const k of GREEDY1) clickWord(k - 1);
    for (const k of OPT1) clickWord(k - 1);
    control('Set it').click();
    expect(page.api.posts).toHaveLength(1);
    expect(page.api.gets).toEqual([L1.key]);
    page.api.answer({ kind: 'ok', body: hist() });
    await flush();
    // "You" is the counted first answer (179), not the better one just set
    expect(document.querySelector('.score-bars li.you .range')?.textContent).toBe('170 to 181');
    expect(histText()).toContain('Better than 0% of players');
    expect(stored().levels['w1-01'].best.total).toBe(85);
  });

  it.each([
    ['not available', { kind: 'unavailable' } as ApiResult<PostAnswer>],
    ['busy', posted({ recorded: false, code: 'busy' })],
  ])('keeps the first answer pending when %s, and sends it again on the histogram’s "Try again", the level’s "Try again" and the next reveal', async (_n, first) => {
    setAnswer(OPT1);
    page.api.answer(first);
    await flush();
    expect(stored().levels['w1-01'].first.state).toBe('pending');
    const retry = all('.histogram button').find((b) => b.textContent === 'Try again');
    if (retry) {
      retry.click();
      expect(page.api.posts).toHaveLength(2);
      page.api.answer(first);
      await flush();
    }
    const before = page.api.posts.length;
    tryAgainLevel().click();
    expect(page.api.posts).toHaveLength(before + 1);
    page.api.answer(first);
    await flush();
    clickWord(OPT1[0] - 1); // a different answer now
    clickWord(OPT1[0] - 2);
    control('Set it').click();
    expect(page.api.posts).toHaveLength(before + 2);
    expect(page.api.posts.every((p) => p.answer.join() === OPT1.join() && p.moves === 5)).toBe(true); // always the first
    page.api.answer(posted());
    await flush();
    expect(stored().levels['w1-01'].first.state).toBe('recorded');
  });

  it.each([
    ['400', { kind: 'refused' } as ApiResult<PostAnswer>, 'bad'],
    ['409', { kind: 'changed' } as ApiResult<PostAnswer>, 'changed'],
    ['full', posted({ recorded: false, code: 'full' }), 'full'],
    ['limit', posted({ recorded: false, code: 'limit' }), 'limit'],
  ])('stops sending the first answer once it is refused for good (%s)', async (_n, r, code) => {
    setAnswer(OPT1);
    page.api.answer(r);
    await flush();
    if (code === 'bad') {
      expect(page.api.gets).toEqual([L1.key]); // the histogram is still read
      page.api.answer({ kind: 'ok', body: hist() });
      await flush();
    }
    expect(stored().levels['w1-01'].first).toMatchObject({ state: 'refused', code });
    tryAgainLevel().click();
    control('Set it').click();
    expect(page.api.posts).toHaveLength(1);
  });

  it('keeps another tab’s first answer first, and starts afresh for a new level key', async () => {
    const storage = new FakeStorage();
    storage.map.set(STORAGE_KEY, JSON.stringify({ v: 1, levels: { 'w1-01': { key: L1.key, breaks: [], moves: 2, history: [], first: { key: L1.key, answer: GREEDY1, moves: 9, state: 'pending' } } }, tracked: [] }));
    const api = new FakeApi();
    api.auto = null;
    page = mount('#/level/w1-01', storage, api);
    setAnswer(OPT1, page);
    expect(api.posts.map((p) => [p.answer, p.moves])).toEqual([[[...GREEDY1], 9]]);
    page.app.destroy();
    // a first answer under an old key does not count for the new one
    storage.map.set(STORAGE_KEY, JSON.stringify({ v: 1, levels: { 'w1-01': { key: 'w1-01.00000000', breaks: [], moves: 0, history: [], first: { key: 'w1-01.00000000', answer: GREEDY1, moves: 9, state: 'recorded' } } }, tracked: [] }));
    const api2 = new FakeApi();
    api2.auto = null;
    page = mount('#/level/w1-01', storage, api2);
    setAnswer(OPT1, page);
    expect(api2.posts.map((p) => p.answer)).toEqual([[...OPT1]]);
  });

  it('says on About what an anonymous answer holds, how long it is kept, who sees it, and that the browser keeps the device id', async () => {
    page = mount('#/about');
    const text = document.body.textContent ?? '';
    const { STORED } = await import('../src/ui/about');
    for (const s of Object.values(STORED)) expect(text).toContain(s);
    expect(STORED.answers).toMatch(/break positions/);
    expect(STORED.answers).toMatch(/move count/);
    expect(STORED.answers).toMatch(/no end date/);
    expect(STORED.answers).toMatch(/cannot be picked out/);
    expect(STORED.answers).toMatch(/Anyone sees them grouped/);
    expect(STORED.answers).toMatch(/whoever administers the database/);
    expect(STORED.device).toMatch(/device id/);
    expect(STORED.device).toMatch(/never sent/);
    expect(STORED.processors).toMatch(/Supabase \(US East\) holds the visit counts, the anonymous answers/);
  });
});

describe('AC-17: the histogram', () => {
  it('shows the bins as bars with ranges and counts, "You" on the counted answer’s bin, better than, the count and a table', async () => {
    setAnswer(OPT1);
    page.api.answer(posted({ score: 109, betterThan: 50 }));
    await flush();
    const rows = all('.score-bars li');
    expect(rows.map((r) => r.querySelector('.range')?.textContent)).toEqual(['85', '86 to 97', '98 to 109', '110 to 121', '122 to 133', '134 to 145', '146 to 157', '158 to 169', '170 to 181', 'over 181']);
    expect(rows.map((r) => r.querySelector('.count')?.textContent)).toEqual(['2', '0', '3', '0', '0', '0', '0', '0', '5', '0']);
    expect(all('.score-bars li.you').map((r) => r.querySelector('.range')?.textContent)).toEqual(['98 to 109']);
    expect(document.querySelector('.score-bars li.you .you-label')?.textContent).toBe('You');
    expect(histText()).toContain('Better than 50% of players');
    expect(histText()).toContain('10 answers counted');
    const cells = all('.bins-table tbody tr').map((r) => [...r.children].map((c) => c.textContent));
    expect(cells[2]).toEqual(['98 to 109', '3', 'You']);
    expect(cells[8]).toEqual(['170 to 181', '5', '']);
    expect(document.querySelector('.moves-chart figcaption')?.textContent).toContain("Moves are counted by each player's browser.");
    expect(all('.move-bars li .range').map((r) => r.textContent)).toEqual(['5', '9']);
    expect(histText()).not.toContain('Drawn from');
  });

  it('says how many settings it was drawn from when answers were left out', async () => {
    setAnswer(OPT1);
    page.api.answer(posted({ omitted: 40, drawn: 3 }));
    await flush();
    expect(histText()).toContain('Drawn from the 3 most common settings.');
  });

  it('counts the player the same at both reveals when answers were left out (R1b.F1-1)', async () => {
    // The recorded optimum (85) is not among the listed answers: it may be one of the 7 left out.
    const body = hist({ scores: [{ score: 109, count: 20 }, { score: 179, count: 20 }], omitted: 7, drawn: 2 });
    setAnswer(OPT1);
    page.api.answer(posted({ ...body, score: 85, betterThan: 100 }));
    await flush();
    const first = { text: histText(), counted: /(\d+) answers counted/.exec(histText())?.[1], better: /Better than (\d+)%/.exec(histText())?.[1] };
    expect(first.counted).toBe('40');
    expect(first.better).toBe('100');
    tryAgainLevel().click();
    control('Set it').click();
    expect(page.api.gets).toEqual([L1.key]);
    page.api.answer({ kind: 'ok', body });
    await flush();
    expect(/(\d+) answers counted/.exec(histText())?.[1]).toBe(first.counted);
    expect(/Better than (\d+)%/.exec(histText())?.[1]).toBe(first.better);
  });

  it('says "You are the first" with only the player’s own answer, and not with two', async () => {
    setAnswer(OPT1);
    page.api.answer(posted(hist({ scores: [{ score: 85, count: 1 }] })));
    await flush();
    expect(histText()).toContain('You are the first to set this paragraph.');
    expect(all('.score-bars')).toHaveLength(0);
    page.app.destroy();
    setAnswer(OPT1);
    page.api.answer(posted(hist({ scores: [{ score: 85, count: 1 }, { score: 179, count: 1 }] })));
    await flush();
    expect(histText()).not.toContain('You are the first');
    expect(all('.score-bars li')).toHaveLength(10);
  });

  it.each([
    ['busy', posted({ recorded: false, code: 'busy', ...hist({ scores: [{ score: 179, count: 1 }] }) })],
    ['full', posted({ recorded: false, code: 'full', ...hist({ scores: [{ score: 179, count: 1 }] }) })],
    ['limit', posted({ recorded: false, code: 'limit', ...hist({ scores: [{ score: 179, count: 1 }] }) })],
  ])('never says "You are the first" when the player’s answer is not counted (%s) and another is (R1b.1-1 a)', async (code, r) => {
    setAnswer(OPT1);
    page.api.answer(r);
    await flush();
    expect(histText()).not.toContain('You are the first');
    expect(histText()).toContain(TEXT[code as 'busy' | 'full' | 'limit']);
    expect(histText()).toContain('1 answer counted');
  });

  it('with nothing counted and the player’s answer not counted, says 0 answers counted; a 400 then reads the histogram', async () => {
    setAnswer(OPT1);
    page.api.answer(posted({ recorded: false, code: 'busy', ...hist({ scores: [] }) }));
    await flush();
    expect(histText()).toContain('0 answers counted');
    expect(histText()).not.toContain('You are the first');
    page.app.destroy();
    setAnswer(OPT1);
    page.api.answer({ kind: 'refused' });
    await flush();
    page.api.answer({ kind: 'ok', body: hist({ scores: [{ score: 179, count: 1 }] }) });
    await flush();
    expect(histText()).not.toContain('You are the first');
    expect(histText()).toContain('1 answer counted');
  });

  it('adds the player’s recorded answer to a later reveal’s histogram that does not hold it (R1b.1-1 b)', async () => {
    setAnswer(OPT1);
    page.api.answer(posted());
    await flush();
    tryAgainLevel().click();
    control('Set it').click();
    page.api.answer({ kind: 'ok', body: hist({ scores: [{ score: 179, count: 1 }] }) }); // an older copy, without the player
    await flush();
    expect(histText()).not.toContain('You are the first');
    expect(histText()).toContain('Better than 50% of players');
    expect(histText()).toContain('2 answers counted');
    expect(all('.score-bars li.you .count').map((c) => c.textContent)).toEqual(['1']);
    // the nearest case: a copy that holds the player's score is drawn as it comes
    tryAgainLevel().click();
    control('Set it').click();
    page.api.answer({ kind: 'ok', body: hist({ scores: [{ score: 85, count: 1 }] }) });
    await flush();
    expect(histText()).toContain('You are the first to set this paragraph.');
  });

  it('buckets the moves: each count up to 8 of them, else 8 ranges', () => {
    expect(moveBuckets([{ moves: 9, count: 1 }, { moves: 5, count: 2 }])).toEqual([{ label: '5', count: 2 }, { label: '9', count: 1 }]);
    const many = Array.from({ length: 20 }, (_, i) => ({ moves: 5 + i * 3, count: 1 }));
    const b = moveBuckets(many);
    expect(b).toHaveLength(8);
    expect(b[0].label).toBe('5 to 12');
    expect(b.reduce((s, x) => s + x.count, 0)).toBe(20);
    expect(moveBuckets([])).toEqual([]);
  });
});

describe('AC-18: the histogram’s states', () => {
  it('shows the setting, the optimum, the costs and the mark at once, with "Loading" in the histogram’s place', () => {
    setAnswer(OPT1); // the fake answers nothing yet: slow
    expect(document.querySelector('.reveal h2')?.textContent).toContain('Optimal');
    expect(all('.reveal .setting')).toHaveLength(2);
    expect(document.querySelector('.reveal .verdict')?.textContent).toContain('Greedy filling scores 179');
    expect(histText()).toContain("Loading other players' results");
    expect(document.querySelector('.hist-slot')?.getAttribute('aria-busy')).toBe('true');
  });

  it('keeps one live region in the page for every state, so each is announced (R1b.1-5)', async () => {
    setAnswer(OPT1);
    const slot = document.querySelector('.hist-slot') as HTMLElement;
    expect(slot.getAttribute('aria-live')).toBe('polite');
    expect(slot.textContent).toContain("Loading other players' results");
    page.api.answer({ kind: 'unavailable' });
    await flush();
    expect(document.querySelector('.hist-slot')).toBe(slot);
    expect([slot.getAttribute('aria-live'), slot.getAttribute('aria-busy')]).toEqual(['polite', 'false']);
    expect(slot.textContent).toContain(TEXT.unavailable);
    expect(all('[aria-live]', slot)).toHaveLength(0); // no region inside the region
    control("Try again: load other players' results").click();
    expect(slot.getAttribute('aria-busy')).toBe('true');
    page.api.answer(posted());
    await flush();
    expect(document.querySelector('.hist-slot')).toBe(slot);
    expect(slot.textContent).toContain('Better than 80% of players');
    // a new reveal of the level keeps the same region
    tryAgainLevel().click();
    control('Set it').click();
    expect(document.querySelector('.hist-slot')).toBe(slot);
  });

  it('on failure says results are not available, with "Try again" that reads again; a 409 says the level changed', async () => {
    setAnswer(OPT1);
    page.api.answer(posted());
    await flush();
    tryAgainLevel().click();
    control('Set it').click();
    page.api.answer({ kind: 'unavailable' });
    await flush();
    expect(histText()).toContain("Other players' results are not available right now.");
    const retry = control("Try again: load other players' results");
    expect(retry.textContent).toBe('Try again');
    retry.click();
    expect(histText()).toContain("Loading other players' results");
    expect(page.api.gets).toHaveLength(2);
    page.api.answer({ kind: 'changed' });
    await flush();
    expect(histText()).toContain('This level has changed. Reload the page to get the new one.');
    // a POST answering 409 says the same
    page.app.destroy();
    setAnswer(OPT1);
    page.api.answer({ kind: 'changed' });
    await flush();
    expect(histText()).toContain(TEXT.changed);
  });

  it.each([
    ['busy', 'Your setting is not counted yet; it will be sent again.'],
    ['full', 'This level has as many results as it can hold. Your setting still counts for you.'],
    ['limit', 'This browser has sent too many settings for this level; this one is not counted.'],
  ] as const)('shows the histogram with the note for an answer not recorded (%s), and no "You"', async (code, words) => {
    setAnswer(OPT1);
    page.api.answer(posted({ recorded: false, code }));
    await flush();
    expect(histText()).toContain(words);
    expect(all('.score-bars li')).toHaveLength(10);
    expect(all('.score-bars li.you')).toHaveLength(0);
    expect(histText()).not.toContain('Better than');
  });

  it('never shows the server’s own words, and ignores an answer that comes after the player left', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: 'Internal: connection refused at 10.0.0.1' }), { status: 503 }));
    const api = httpAnswersApi(f as unknown as typeof fetch);
    const r = await api.post({ key: L1.key, answer: [5], moves: 1, hash: 'a'.repeat(64) });
    expect(r).toEqual({ kind: 'unavailable' });
    setAnswer(OPT1);
    go('#/');
    page.api.answer(posted());
    await flush();
    expect(document.querySelector('.histogram')).toBeNull();
  });
});

describe('the page’s client for /api/answers', () => {
  const reply = (status: number, body: unknown) => vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

  it('posts exactly the four fields as JSON, with no credentials and no header but the content type', async () => {
    const f = reply(200, { recorded: true });
    await httpAnswersApi(f as unknown as typeof fetch).post({ key: L1.key, answer: [5, 9], moves: 3, hash: 'b'.repeat(64), extra: 1 } as never);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/answers');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
    expect(init.credentials).toBe('omit');
    expect(JSON.parse(init.body as string)).toEqual({ key: L1.key, answer: [5, 9], moves: 3, hash: 'b'.repeat(64) });
    await httpAnswersApi(f as unknown as typeof fetch).get('w1-01.a0c831bc');
    expect((f.mock.calls[1] as unknown as [string])[0]).toBe('/api/answers?level=w1-01.a0c831bc');
  });

  it('sorts the answers: 200, 409, 400, other statuses, network errors, a time-out and a body that is not JSON', async () => {
    const run = (f: unknown, ms?: number) => httpAnswersApi(f as typeof fetch, ms).get(L1.key);
    expect(await run(reply(200, { count: 1 }))).toEqual({ kind: 'ok', body: { count: 1 } });
    expect(await run(reply(409, {}))).toEqual({ kind: 'changed' });
    expect(await run(reply(400, {}))).toEqual({ kind: 'refused' });
    expect(await run(reply(503, {}))).toEqual({ kind: 'unavailable' });
    expect(await run(reply(500, {}))).toEqual({ kind: 'unavailable' });
    expect(await run(reply(200, '<html>'))).toEqual({ kind: 'unavailable' });
    expect(await run(reply(200, 'null'))).toEqual({ kind: 'unavailable' });
    expect(await run(vi.fn(async () => { throw new TypeError('offline'); }))).toEqual({ kind: 'unavailable' });
    const hang = vi.fn((_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))));
    expect(await run(hang, 10)).toEqual({ kind: 'unavailable' });
  });
});

describe('AC-15: the device id', () => {
  it('is 128 random bits from crypto.getRandomValues, kept in this browser, and makes one hash a level key', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    const id = newDeviceId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(spy).toHaveBeenCalledWith(expect.any(Uint8Array));
    expect((spy.mock.calls[0][0] as Uint8Array).length).toBe(16);
    spy.mockRestore();
    expect(newDeviceId((b) => b.fill(255))).toBe('f'.repeat(32));
    const storage = new FakeStorage();
    const device = localDevice(() => storage as unknown as Storage);
    const first = device.id();
    expect(storage.map.get(DEVICE_KEY)).toBe(first);
    expect(localDevice(() => storage as unknown as Storage).id()).toBe(first); // kept across pages
    expect(device.hashFor(L1.key)).toBe(playerHash(first, L1.key));
    expect(device.hashFor(L1.key)).not.toBe(device.hashFor(LEVELS[1].key));
    expect(device.hashFor(L1.key)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('makes a new id when the stored one is removed or not one, and keeps one for the page when storage cannot be used', () => {
    const storage = new FakeStorage();
    let n = 0;
    const make = () => String(++n).repeat(32).slice(0, 32);
    const device = localDevice(() => storage as unknown as Storage, make);
    expect(device.id()).toBe('1'.repeat(32));
    storage.map.delete(DEVICE_KEY);
    expect(device.id()).toBe('2'.repeat(32));
    storage.map.set(DEVICE_KEY, 'not an id');
    expect(device.id()).toBe('3'.repeat(32));
    storage.readOnly = true;
    storage.map.delete(DEVICE_KEY);
    expect(device.id()).toBe('4'.repeat(32));
    expect(device.id()).toBe('4'.repeat(32)); // the write failed: the page keeps its id
    storage.throwing = true;
    const blocked = localDevice(() => storage as unknown as Storage, make);
    expect(blocked.id()).toBe(blocked.id());
    expect(localDevice(() => null, make).id()).toMatch(/^[0-9]+$/);
  });
});

describe('AC-15 (CR-6), R1b.1-2: the progress removed while the first answer’s POST is out', () => {
  const held = () => {
    const api = new FakeApi();
    api.auto = null;
    page = mount('#/level/w1-01', new FakeStorage(), api);
    for (const k of OPT1) clickWord(k - 1);
    control('Set it').click(); // the POST is out
    expect(page.api.posts).toHaveLength(1);
  };

  it('writes nothing back when the answer arrives after another tab removed the progress (with the event)', async () => {
    held();
    page.storage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    page.api.answer(posted());
    await flush();
    expect(page.storage.map.get(STORAGE_KEY)).toBeUndefined();
    go('#/level/w1-01');
    expect(page.main.textContent).toContain('Moves: 0');
  });

  it('writes nothing back when the site’s data was cleared with no event, nor for a refusal', async () => {
    held();
    page.storage.map.clear();
    page.api.answer({ kind: 'changed' });
    await flush();
    expect(page.storage.map.size).toBe(0);
  });

  it('keeps the recorded state when nothing was removed (the nearest case)', async () => {
    held();
    page.api.answer(posted());
    await flush();
    expect(stored().levels['w1-01'].first.state).toBe('recorded');
  });

  it('leaves a new first answer, set after the removal, pending for its own POST', async () => {
    held();
    page.storage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    tryAgainLevel().click(); // back to the editor, which now shows the stored (empty) state
    clickWord(0);
    clickWord(0);
    for (const k of OPT1) clickWord(k - 1);
    control('Set it').click();
    expect(stored().levels['w1-01'].first).toMatchObject({ answer: OPT1, moves: 7, state: 'pending' });
    expect(page.api.posts).toHaveLength(2);
    page.api.answer(posted()); // the old POST's answer (moves 5): not this first answer
    await flush();
    expect(stored().levels['w1-01'].first.state).toBe('pending');
    page.api.answer(posted());
    await flush();
    expect(stored().levels['w1-01'].first).toMatchObject({ moves: 7, state: 'recorded' });
    expect(stored().levels['w1-01'].breaks).toEqual([...OPT1]);
  });
});
