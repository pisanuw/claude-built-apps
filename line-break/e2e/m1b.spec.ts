/**
 * Milestone 1b in Chromium, at 375 x 667 (touch) and 1280 x 800, with a fake of `/api/answers` that runs the
 * function's own logic (e2e/helpers.ts): AC-15 (the first answer's request, and CR-6's clauses: storage that can be
 * read but not written; progress removed while a tab is open), AC-17 (the histogram, and the first player) and AC-18
 * (slow, down, 409 and an answer not recorded).
 */
import { expect, test } from '@playwright/test';
import { MemoryStore } from '../test/helpers/memory-store';
import { fakeAnswers, LEVELS, optimumOf, setOptimum, settled, tapWord, watchErrors, type FakeAnswers } from './helpers';

const isPhone = (name: string) => name === 'phone';
// The finger-drag sweeps take minutes each: the tests of this file may run on several workers at once (each test
// opens its own page; `fake` is set for each test in its own worker).
test.describe.configure({ mode: 'parallel' });
let fake: FakeAnswers;
test.beforeEach(async ({ context }) => {
  fake = await fakeAnswers(context);
});

test('AC-15: the first "Set it" posts the key, answer, moves and hash only, with no cookie or token; a later one posts nothing', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  const errors = watchErrors(page);
  const bodies: { body: unknown; headers: Record<string, string> }[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/answers') && r.method() === 'POST') bodies.push({ body: r.postDataJSON(), headers: r.headers() });
  });
  await page.goto('/#/level/w1-01');
  await setOptimum(page, 'w1-01', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.histogram')).toContainText('Better than');
  expect(bodies).toHaveLength(1);
  const body = bodies[0].body as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(['answer', 'hash', 'key', 'moves']);
  expect(body).toMatchObject({ key: 'w1-01.a0c831bc', answer: [...optimumOf('w1-01')], moves: 5 });
  expect(body.hash).toMatch(/^[0-9a-f]{64}$/);
  expect(Object.keys(bodies[0].headers).filter((h) => ['authorization', 'cookie', 'apikey'].includes(h))).toEqual([]);
  const device = await page.evaluate(() => localStorage.getItem('line-break:device'));
  expect(device).toMatch(/^[0-9a-f]{32}$/);
  expect(JSON.stringify(body)).not.toContain(device);
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.histogram')).toContainText('Better than');
  expect(bodies).toHaveLength(1);
  expect(fake.calls.filter((c) => c.startsWith('GET'))).toEqual(['GET /api/answers?level=w1-01.a0c831bc']);
  errors.expectNone();
});

test('AC-17: the first player of a paragraph is told so', async ({ page }, info) => {
  fake.store = new MemoryStore();
  await page.goto('/#/level/w1-03');
  await setOptimum(page, 'w1-03', isPhone(info.project.name));
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.histogram')).toContainText('You are the first to set this paragraph.');
});

test('AC-18: slow, then down with "Try again", then 409, and an answer not recorded; the reveal is drawn at once each time', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  fake.delayMs = 1500;
  await page.goto('/#/level/w1-02');
  await setOptimum(page, 'w1-02', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.reveal h2')).toHaveText('★ Optimal');
  await expect(page.locator('.reveal .compare figure')).toHaveCount(2);
  await expect(page.locator('.histogram')).toContainText("Loading other players' results");
  await expect(page.locator('.histogram')).toContainText('Better than', { timeout: 10_000 });
  // down: 503, then "Try again" reads again once it is back
  fake.delayMs = 0;
  fake.status = 503;
  await page.getByRole('button', { name: 'Try again' }).last().click(); // the level's own
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.histogram')).toContainText("Other players' results are not available right now.");
  await expect(page.locator('.histogram')).not.toContainText('fake');
  fake.status = null;
  await page.getByRole('button', { name: "Try again: load other players' results" }).click();
  await expect(page.locator('.histogram')).toContainText('Better than');
  // 409
  fake.status = 409;
  await page.getByRole('button', { name: 'Try again' }).last().click();
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.histogram')).toContainText('This level has changed. Reload the page to get the new one.');
  // an answer not recorded: busy, on another level
  fake.status = null;
  fake.store.refuse = 'busy';
  await page.goto('/#/level/w1-04');
  await setOptimum(page, 'w1-04', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.histogram')).toContainText('Your setting is not counted yet; it will be sent again.');
  await expect(page.locator('.score-bars li')).toHaveCount(10);
  const first = await page.evaluate(() => JSON.parse(localStorage.getItem('line-break:progress') ?? 'null').levels['w1-04'].first.state);
  expect(first).toBe('pending');
});

test('AC-15 (CR-6, R1a.2-1): with storage readable but not writable, the page keeps its progress and sends each event once', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  const errors = watchErrors(page);
  await page.goto('/#/level/w1-02');
  await tapWord(page, 3, touch); // an item stored earlier
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    (window as unknown as { hintwise: unknown; sent: unknown[] }).sent = sent;
    (window as unknown as { hintwise: unknown }).hintwise = { track: (name: string, props: unknown) => sent.push([name, props]) };
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'line-break:progress') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return real.call(this, key, value);
    };
  });
  await page.goto('about:blank');
  await page.goto('/#/level/w1-01');
  await setOptimum(page, 'w1-01', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'Set it' }).click();
  await page.getByRole('link', { name: 'Levels' }).click();
  await expect(page.locator('.level-link').first()).toContainText('Optimal · best 85');
  await expect(page.locator('.level-link').nth(1)).toContainText('Not set yet');
  await page.locator('.level-link').first().click();
  await expect(page.locator('.tally')).toContainText('Moves: 5');
  const sent = await page.evaluate(() => (window as unknown as { sent: unknown[] }).sent);
  expect(sent).toEqual([
    ['level_start', { level: 'w1-01' }],
    ['level_solved', { level: 'w1-01', optimal: true }],
  ]);
  errors.expectNone();
});

test('AC-15 (CR-6, R1a.2-2): progress removed in another tab is never written back', async ({ context, page }, info) => {
  const touch = isPhone(info.project.name);
  // a tracker in every tab, as the deploy adds: an event is marked as sent only when a tracker took it (D-194)
  await context.addInitScript(() => {
    (window as unknown as { hintwise: unknown }).hintwise = { track: () => undefined };
  });
  await page.goto('/#/level/w1-01');
  await setOptimum(page, 'w1-01', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await page.getByRole('link', { name: 'Levels' }).click();
  await expect(page.locator('.level-link').first()).toContainText('Optimal · best 85');
  const other = await context.newPage();
  await other.goto('/#/about');
  await other.evaluate(() => localStorage.removeItem('line-break:progress'));
  await expect(page.locator('.level-link').first()).toContainText('Not set yet');
  await page.locator('.level-link').nth(1).click();
  await tapWord(page, 3, touch);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('line-break:progress') ?? 'null'));
  expect(Object.keys(stored.levels)).toEqual(['w1-02']);
  expect(stored.tracked).toEqual(['level_start:w1-02']);
});

test('AC-15 (CR-6, R1b.1-2): an answer to the first answer that arrives after another tab removed the progress writes nothing back', async ({ context, page }, info) => {
  fake.delayMs = 1500;
  await page.goto('/#/level/w1-01');
  await setOptimum(page, 'w1-01', isPhone(info.project.name));
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.histogram')).toContainText("Loading other players' results");
  const other = await context.newPage();
  await other.goto('/#/about');
  await other.evaluate(() => localStorage.removeItem('line-break:progress'));
  await expect(page.locator('.histogram')).toContainText('Better than', { timeout: 10_000 });
  expect(await page.evaluate(() => localStorage.getItem('line-break:progress'))).toBeNull();
  await page.getByRole('link', { name: 'Levels' }).click();
  await expect(page.locator('.level-link').first()).toContainText('Not set yet');
  await page.locator('.level-link').first().click();
  await expect(page.locator('.tally')).toContainText('Moves: 0');
});

test('AC-17 (R1b.1-1): an answer not counted, with one other player counted, is never told it is the first', async ({ page }, info) => {
  fake.store = new MemoryStore();
  fake.store.seed('w1-03.20bb14bd', 'f'.repeat(64), [...optimumOf('w1-03')], 9);
  fake.store.refuse = 'busy';
  await page.goto('/#/level/w1-03');
  await setOptimum(page, 'w1-03', isPhone(info.project.name));
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.histogram')).toContainText('Your setting is not counted yet; it will be sent again.');
  await expect(page.locator('.histogram')).toContainText('1 answer counted');
  await expect(page.locator('.histogram')).not.toContainText('You are the first');
});

test('AC-3 (Manager, milestone 1b): a tap on a one-letter word that ends a line removes the break; the marker is still dragged', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  const nat = (words: readonly string[], from: number, to: number) => words.slice(from, to).reduce((s, w) => s + [...w].length, 0) + (to - from - 1);
  const cases: { id: string; k: number; pre: number[] }[] = [];
  for (const level of LEVELS) {
    const { words, width } = level.scoring;
    for (let k = 1; k < words.length; k++) {
      if ([...words[k - 1]].length !== 1) continue;
      let j = 0;
      while (j < k && nat(words, j, k) > width) j++;
      cases.push({ id: level.id, k, pre: j > 0 ? [j] : [] }); // a line that fits, ending at the word
      if (nat(words, 0, k) > width) cases.push({ id: level.id, k, pre: [] }); // and an overfull one
    }
  }
  expect(cases.length).toBeGreaterThan(10);
  const failed: string[] = [];
  for (const c of cases) {
    await page.goto('/#/');
    await page.evaluate(() => localStorage.removeItem('line-break:progress'));
    await page.goto(`/#/level/${c.id}`);
    for (const x of [...c.pre, c.k]) await tapWord(page, x - 1, touch);
    const w = page.locator(`.play .editor .w[data-i="${c.k - 1}"]`);
    await expect(w).toHaveClass(/ends/);
    const b = await w.boundingBox();
    if (!b) throw new Error('no box');
    for (const dx of [b.width / 2, b.width / 2 + 1]) {
      const hit = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('.w, .end')?.className ?? null, [b.x + dx, b.y + b.height / 2]);
      if (!hit?.startsWith('w')) failed.push(`${c.id} word ${c.k} at +${dx}: ${hit}`);
    }
    if (touch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    if (await w.evaluate((e) => e.classList.contains('ends'))) failed.push(`${c.id} word ${c.k}: not removed`);
  }
  expect(failed).toEqual([]);
  // the nearest case: the marker itself, just past the word, still drags the break
  await page.goto('/#/');
  await page.evaluate(() => localStorage.removeItem('line-break:progress'));
  await page.goto('/#/level/w1-01');
  await tapWord(page, 4, touch);
  const end = page.locator('.play .editor .row').first().locator('.end');
  const e = await end.boundingBox();
  const word = await page.locator('.play .editor .w[data-i="4"]').boundingBox();
  if (!e || !word) throw new Error('no boxes');
  expect(e.x).toBeGreaterThanOrEqual(word.x + word.width - 0.5); // the target starts at the word's end
  const t = await page.locator('.play .editor .w[data-i="2"]').boundingBox();
  if (!t) throw new Error('no word');
  await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('#lb-live')).toHaveText(/^Line 1 now ends with “said”/);
});

/** Every end marker's box against every word's box in the editor: the pairs that overlap by any area. */
const coveredWords = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const words = [...document.querySelectorAll<HTMLElement>('.play .editor .w')].map((w) => ({ i: w.dataset.i, r: w.getBoundingClientRect() }));
    for (const end of document.querySelectorAll<HTMLElement>('.play .editor .end')) {
      const e = end.getBoundingClientRect();
      const own = Number(end.dataset.k) - 1; // the line's last word, which the marker follows
      for (const { i, r } of words) {
        if (Number(i) === own) continue;
        const w = Math.min(e.right, r.right) - Math.max(e.left, r.left);
        const h = Math.min(e.bottom, r.bottom) - Math.max(e.top, r.top);
        if (w > 0 && h > 0) out.push(`marker ${end.dataset.k} over word ${i} (${w.toFixed(1)} x ${h.toFixed(1)})`);
      }
    }
    return out;
  });

/** Opens a level with these breaks stored, as a reload would. */
async function openWith(page: import('@playwright/test').Page, id: string, breaks: readonly number[]) {
  const level = LEVELS.find((l) => l.id === id)!;
  await page.goto('/#/about');
  await page.evaluate(([lid, key, b]) => localStorage.setItem('line-break:progress', JSON.stringify({ v: 1, levels: { [lid as string]: { key, breaks: b, moves: (b as number[]).length, history: [] } }, tracked: [] })), [id, level.key, breaks] as const);
  await page.goto(`/#/level/${id}`);
  await page.locator('.play .editor .row').first().waitFor();
  // The boxes are measured straight after: wait for the fonts and for the layout to settle, so a late IBM Plex Serif
  // cannot move them (R3.1-13 a, R2.F2-2).
  await settled(page);
}

test('M1b-AC-3b: no end marker covers any other word, on every overfull first line that wraps and on 25 seeded settings a level', async ({ page }, info) => {
  // Over a thousand settings, each opened and settled (R2.F2-2) before it is measured: more than the default minute.
  test.setTimeout(300_000);
  const nat = (words: readonly string[], from: number, to: number) => words.slice(from, to).reduce((s, w) => s + [...w].length, 0) + (to - from - 1);
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const settings: { id: string; breaks: number[] }[] = [];
  // World 1's levels, as at milestone 1b; World 2's are swept in e2e/m2.spec.ts
  for (const level of LEVELS.filter((l) => l.world === 1)) {
    const { words, width } = level.scoring;
    // the case: every overfull first line, up to three widths (wrapping onto 2 or 3 visual lines)
    for (let k = 1; k < words.length; k++) if (nat(words, 0, k) > width && nat(words, 0, k) <= 3 * width) settings.push({ id: level.id, breaks: [k] });
    // another form: overfull lines anywhere, between fitting ones, with markers above and below them
    for (let t = 0; t < 25; t++) {
      const breaks = Array.from({ length: words.length - 1 }, (_, i) => i + 1).filter(() => rnd() < 0.18);
      settings.push({ id: level.id, breaks });
    }
    // the nearest case: the optimum, every line fitting
    settings.push({ id: level.id, breaks: [...optimumOf(level.id)] });
  }
  const covered: string[] = [];
  let wrapped = 0;
  // the project's size, and on the phone project also a smaller phone and a tablet (the font follows the width)
  const sizes = info.project.name === 'phone' ? [null, { width: 320, height: 568 }, { width: 768, height: 1024 }] : [null];
  for (const size of sizes) {
    if (size) await page.setViewportSize(size);
    for (const s of settings) {
      await openWith(page, s.id, s.breaks);
      wrapped += await page.evaluate(() => [...document.querySelectorAll('.play .editor .row-over')].filter((r) => new Set([...r.querySelectorAll('.w')].map((w) => Math.round(w.getBoundingClientRect().top))).size > 1).length);
      for (const c of await coveredWords(page)) covered.push(`${size?.width ?? 'project'} ${s.id} [${s.breaks.join(',')}]: ${c}`);
    }
  }
  expect(wrapped).toBeGreaterThan(100); // the sweep did meet rows that wrap
  expect(covered).toEqual([]);
});

test('M1b-AC-3b: after an overshoot, a tap anywhere on the word that ends the best first line places the break; the marker still drags', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  // Manager's cases: overshoot at word k, then tap word i (0-based) at its centre and 1 to 6 px below it
  const cases: [string, number, number][] = [['w1-01', 9, 4], ['w1-02', 11, 5], ['w1-05', 11, 6], ['w1-06', 11, 4], ['w1-07', 11, optimumOf('w1-07')[0] - 1], ['w1-04', 9, 4], ['w1-03', 11, optimumOf('w1-03')[0] - 1]];
  const missed: string[] = [];
  for (const [id, k, i] of cases) {
    for (const dy of [0, 2, 4, 6, -4]) {
      await openWith(page, id, [k]);
      const w = page.locator(`.play .editor .w[data-i="${i}"]`);
      const b = await w.boundingBox();
      if (!b) throw new Error('no box');
      const y = b.y + b.height / 2 + dy;
      if (touch) await page.touchscreen.tap(b.x + b.width / 2, y);
      else await page.mouse.click(b.x + b.width / 2, y);
      if (!(await w.evaluate((e) => e.classList.contains('ends')))) missed.push(`${id} word ${i} at ${dy} px: ${await page.locator('#lb-live').textContent()}`);
    }
  }
  expect(missed).toEqual([]);
  // the marker of a wrapped row is still hit at its centre and dragged back
  await openWith(page, 'w1-05', [11]);
  const end = page.locator('.play .editor .row').first().locator('.end');
  const e = await end.boundingBox();
  if (!e) throw new Error('no marker');
  expect(e.height).toBeGreaterThanOrEqual(22);
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.end'), [e.x + e.width / 2, e.y + e.height / 2])).toBe(true);
  const t = await page.locator('.play .editor .w[data-i="6"]').boundingBox();
  if (!t) throw new Error('no word');
  await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('#lb-live')).toHaveText(/^Line 1 now ends with “I”/);
});

/**
 * AC-4 with a finger (Manager's re-check 2, D-59): touches sent through CDP with a contact radius, so that Chromium's
 * touch adjustment acts as it does for a finger. At 320, 375 and 1280 px.
 * - The case: re-check 1's seven overshoot cases (an overfull first line that wraps), the marker dragged two words left.
 * - The nearest case: each level's optimum, the first line's marker (a row that fits) dragged one word left and one right.
 * - Another form: the marker of a middle line, between two set lines, dragged one word left.
 * Each drag starts at nine points of the marker's box (its corners 2 px in, its edges' middles and its centre) with
 * contact radius 1, 8, 12, 16 and 20, moves in 8 steps to the target word's centre, and must move the break there.
 * By default a sample of that grid (`sweepGrid`, D-75); `LB_FULL_SWEEPS=1` runs all of it.
 */
type Cdp = import('@playwright/test').CDPSession;
const touchAt = (cdp: Cdp, type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number, r: number) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, radiusX: r, radiusY: r, force: 1, id: 1 }] });
const breaksNow = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (Object.values(JSON.parse(localStorage.getItem('line-break:progress') ?? '{"levels":{}}').levels)[0] as { breaks: number[] } | undefined)?.breaks ?? []);
const SIZES = [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 1280, height: 800 }];
const RADII = [1, 8, 12, 16, 20];
/** The nine start points on a marker's box, as fractions of its half-size: the centre, the corners, the edges' middles. */
const NINE = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]];

/**
 * The finger sweeps' grid (D-75). Every drag costs about 0.3 s (eight touch moves, a frame each), and the full grids
 * (every radius from every point) took about 60 minutes of CI time, past the line-break job's 30-minute limit. So by
 * default each case (and each direction) is dragged at every radius twice, from start points that rotate through all
 * nine, starting at a different point for each case: every case and direction still starts at every point, every
 * radius is tried, and each (radius, point) pair is reached across the cases. `LB_FULL_SWEEPS=1 npm run e2e` runs the
 * full grid, for a fix to the marker or its drag (run it before such a change is reviewed).
 */
const FULL_SWEEPS = process.env.LB_FULL_SWEEPS === '1';
function sweepGrid(radii: readonly number[], offset: number): [number, number[]][] {
  if (FULL_SWEEPS) return radii.flatMap((r) => NINE.map((p): [number, number[]] => [r, p]));
  return Array.from({ length: radii.length * 2 }, (_, t): [number, number[]] => [radii[t % radii.length], NINE[(offset + t) % NINE.length]]);
}

for (const size of SIZES) test(`AC-4 (re-check 2) at ${size.width} px: a touch drag from anywhere on the end marker, with a contact radius up to 20 px, moves the break`, async ({ browser }, info) => {
  test.skip(!isPhone(info.project.name), 'the sizes are set here; one project runs them');
  test.setTimeout(900_000);
  const failed: string[] = [];
  let tried = 0;
  // Every (radius, point) pair the sample reaches at this size (R2.F3-1): D-75's claim, checked, not inferred from the
  // order of the cases.
  const pairs = new Set<string>();
  {
    const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: size.width < 1000 });
    await fakeAnswers(context);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    // [level, stored breaks, the break to drag, where it should end up, label]
    const cases: [string, number[], number, number, string][] = [];
    for (const [id, k] of [['w1-01', 9], ['w1-02', 11], ['w1-05', 11], ['w1-06', 11], ['w1-07', 11], ['w1-04', 9], ['w1-03', 11]] as const) cases.push([id, [k], k, k - 2, 'wrapped']);
    for (const l of LEVELS.filter((x) => x.world === 1)) {
      const o = [...optimumOf(l.id)];
      cases.push([l.id, o, o[0], o[0] - 1, 'fits, left'], [l.id, o, o[0], o[0] + 1, 'fits, right']);
      if (o.length >= 3) cases.push([l.id, o, o[1], o[1] - 1, 'middle line']);
    }
    // World 2 (milestone 2): the first line of each optimum, in IBM Plex Serif, dragged one word left
    for (const l of LEVELS.filter((x) => x.world === 2)) {
      const o = [...optimumOf(l.id)];
      cases.push([l.id, o, o[0], o[0] - 1, 'world 2, left']);
    }
    for (const [ci, [id, breaks, from, to, label]] of cases.entries()) {
      await openWith(page, id, breaks);
      // The boxes, once: an Undo after each drag puts the break, and so the marker, back where it was.
      const box = await page.locator(`.play .editor .end[data-k="${from}"]`).boundingBox();
      const target = await page.locator(`.play .editor .w[data-i="${to - 1}"]`).boundingBox();
      if (!box || !target) throw new Error(`${id}: no marker or word`);
      // every marker of the setting is whole inside the page's clip (its padding box, which overflow: hidden cuts at;
      // not the border box), none of it cut off by the page's edge (R2.F1-2)
      for (const c of await page.evaluate(() => {
        const pg = document.querySelector<HTMLElement>('.play .page')!;
        const pr = pg.getBoundingClientRect();
        const cs = getComputedStyle(pg);
        const left = pr.left + parseFloat(cs.borderLeftWidth);
        const right = pr.right - parseFloat(cs.borderRightWidth);
        return [...document.querySelectorAll<HTMLElement>('.play .editor .end')]
          .map((e) => [e.dataset.k, e.getBoundingClientRect()] as const)
          .filter(([, r]) => r.left < left - 0.01 || r.right > right + 0.01)
          .map(([k, r]) => `marker ${k} spans ${r.left.toFixed(2)} to ${r.right.toFixed(2)}, the clip ${left.toFixed(2)} to ${right.toFixed(2)}`);
      })) failed.push(`${size.width} ${id} ${label}: ${c}`);
      const want = JSON.stringify(breaks.map((b) => (b === from ? to : b)));
      for (const [r, [fx, fy]] of sweepGrid(RADII, ci * 4)) {
        tried++;
        pairs.add(`r${r} (${fx},${fy})`);
        const x0 = box.x + box.width / 2 + fx * (box.width / 2 - 2);
        const y0 = box.y + box.height / 2 + fy * (box.height / 2 - 2);
        const tx = target.x + target.width / 2;
        const ty = target.y + target.height / 2;
        await touchAt(cdp, 'touchStart', x0, y0, r);
        for (let s = 1; s <= 8; s++) await touchAt(cdp, 'touchMove', x0 + ((tx - x0) * s) / 8, y0 + ((ty - y0) * s) / 8, r);
        await touchAt(cdp, 'touchEnd', 0, 0, r);
        // The breaks now; when they are right, Undo (pressed in the page) and the breaks after it.
        const [now, back] = await page.evaluate((w) => {
          const read = () => JSON.stringify((Object.values(JSON.parse(localStorage.getItem('line-break:progress') ?? '{"levels":{}}').levels)[0] as { breaks: number[] } | undefined)?.breaks ?? []);
          const n = read();
          if (n !== w) return [n, ''];
          ([...document.querySelectorAll('button')].find((b) => b.textContent === 'Undo') as HTMLButtonElement).click();
          return [n, read()];
        }, want);
        if (now !== want) failed.push(`${size.width} ${id} ${label} r${r} at (${fx},${fy}): ${now}`);
        if (back !== JSON.stringify(breaks)) await openWith(page, id, breaks);
      }
    }
    await context.close();
  }
  expect(failed).toEqual([]);
  expect(tried).toBe(FULL_SWEEPS ? 1755 : 390); // 39 cases (31 of World 1, 8 of World 2); 5 radii at 9 points, or each radius twice
  expect(pairs.size).toBe(RADII.length * NINE.length);
});

/**
 * R1b.F3-1 (D-72): a finger's drag from the marker in each direction, not only along the line. For each case the
 * targets are the word one to the left and one to the right of the break, and the word on the visual line just above
 * and just below the marker's word that is nearest the marker sideways (a drag that starts mostly up or down, which
 * the page took as a scroll at 6a756f7). Each drag starts at nine points of the marker's box with contact radius 1, 4,
 * 8, 12, 16 and 20, at 320, 375 and 1280 px, and must move the break there without scrolling the page.
 * - The case: three wrapped overshoots (up to the word that ends the best first line) and three rows that fit (down
 *   to the word below).
 * - On milestone 2, the same for World 2: three overfull first lines that wrap and three first lines that fit.
 */
const DIRECTION_CASES: [string, number, string][] = [
  ['w1-01', 9, 'wrapped'], ['w1-05', 11, 'wrapped'], ['w1-03', 11, 'wrapped'],
  ['w1-01', 5, 'fits'], ['w1-05', 6, 'fits'], ['w1-04', 5, 'fits'],
  // World 2 (milestone 2), in IBM Plex Serif: overfull first lines that wrap, whose markers the page cut at 320 to
  // 540 px before R2.F1-2's rule, and the first line of three optima, which fit
  ['w2-01', 21, 'world 2, wrapped'], ['w2-05', 20, 'world 2, wrapped'], ['w2-08', 14, 'world 2, wrapped'],
  ...(['w2-02', 'w2-04', 'w2-07'] as const).map((id): [string, number, string] => [id, optimumOf(id)[0], 'world 2, fits']),
];
const DIRECTION_RADII = [1, 4, 8, 12, 16, 20];
/** Drags a sweep makes for each case and direction: the full grid, or each radius twice (D-75). */
const PER_DIRECTION = FULL_SWEEPS ? DIRECTION_RADII.length * NINE.length : DIRECTION_RADII.length * 2;

/** Drags each case's marker in four directions from nine points at six radii; returns the failures and the count by direction. */
async function directionalSweep(page: import('@playwright/test').Page, cdp: Cdp, size: { width: number }, cases: [string, number, string][]) {
  const failed: string[] = [];
  const count: Record<string, number> = { up: 0, down: 0, left: 0, right: 0 };
  // Every (direction, radius, point) the sample reaches (R2.F3-1).
  const covered = new Set<string>();
  // The marker's row is brought to the middle of the screen by scrolling the window (World 2's overfull rows can start
  // below the fold at 320 x 568), never with scrollIntoView, which also scrolls `.page` sideways and would hide a
  // marker the page cuts (R2.F1-2).
  // It waits for the fonts and then for the marker's box to stay put over two frames: World 2's serif loads with the
  // first World 2 level, and boxes measured before it settles are stale.
  const centre = (k: number) => page.evaluate(async (k) => {
    await document.fonts.ready;
    const box = () => JSON.stringify(document.querySelector(`.play .editor .end[data-k="${k}"]`)!.getBoundingClientRect());
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    for (let last = ''; last !== box(); ) {
      last = box();
      await frame();
      await frame();
    }
    const e = document.querySelector(`.play .editor .end[data-k="${k}"]`)!.getBoundingClientRect();
    window.scrollBy(0, e.top + e.height / 2 - innerHeight / 2);
    return [window.scrollX, window.scrollY];
  }, k);
  for (const [ci, [id, k, label]] of cases.entries()) {
    await openWith(page, id, [k]);
    const at0 = await centre(k);
    const geo = await page.evaluate((k) => {
      const e = document.querySelector(`.play .editor .end[data-k="${k}"]`)!.getBoundingClientRect();
      const ws = [...document.querySelectorAll<HTMLElement>('.play .editor .w')].map((w) => {
        const r = w.getBoundingClientRect();
        return { i: Number(w.dataset.i), x: r.x + r.width / 2, y: r.y + r.height / 2, top: Math.round(r.top) };
      });
      const tops = [...new Set(ws.map((w) => w.top))].sort((a, b) => a - b);
      const li = tops.indexOf(ws.find((w) => w.i === k - 1)!.top);
      const mx = e.x + e.width / 2;
      const nearest = (t: number | undefined) => (t === undefined ? null : ws.filter((w) => w.top === t).sort((a, b) => Math.abs(a.x - mx) - Math.abs(b.x - mx))[0]);
      return {
        box: { x: e.x, y: e.y, width: e.width, height: e.height },
        targets: { up: nearest(tops[li - 1]), down: nearest(tops[li + 1]), left: ws.find((w) => w.i === k - 2) ?? null, right: ws.find((w) => w.i === k) ?? null },
      };
    }, k);
    const { box } = geo;
    let at = at0;
    for (const [di, [dir, t]] of Object.entries(geo.targets).entries()) {
      if (!t) continue;
      const want = JSON.stringify([t.i + 1]);
      for (const [r, [fx, fy]] of sweepGrid(DIRECTION_RADII, ci * 4 + di * 2)) {
        count[dir]++;
        covered.add(`${dir} r${r} (${fx},${fy})`);
        const x0 = box.x + box.width / 2 + fx * (box.width / 2 - 2);
        const y0 = box.y + box.height / 2 + fy * (box.height / 2 - 2);
        await touchAt(cdp, 'touchStart', x0, y0, r);
        for (let s = 1; s <= 8; s++) await touchAt(cdp, 'touchMove', x0 + ((t.x - x0) * s) / 8, y0 + ((t.y - y0) * s) / 8, r);
        await touchAt(cdp, 'touchEnd', 0, 0, r);
        const [now, back, scrolled] = await page.evaluate(([w, sx, sy]) => {
          const read = () => JSON.stringify((Object.values(JSON.parse(localStorage.getItem('line-break:progress') ?? '{"levels":{}}').levels)[0] as { breaks: number[] } | undefined)?.breaks ?? []);
          const n = read();
          const moved = window.scrollX !== sx || window.scrollY !== sy || document.querySelector('.play .page')!.scrollLeft !== 0;
          if (n !== w || moved) return [n, '', moved];
          ([...document.querySelectorAll('button')].find((b) => b.textContent === 'Undo') as HTMLButtonElement).click();
          return [n, read(), moved];
        }, [want, at[0], at[1]] as const);
        if (now !== want || scrolled) failed.push(`${size.width} ${id} k${k} ${label} ${dir} to word ${t.i} r${r} at (${fx},${fy}): ${now}${scrolled ? ' scrolled' : ''}`);
        if (back !== JSON.stringify([k]) || scrolled) {
          await openWith(page, id, [k]);
          at = await centre(k);
        }
      }
    }
  }
  return { failed, count, covered };
}

for (const size of SIZES) test(`R1b.F3-1 at ${size.width} px: a finger's drag from anywhere on the marker moves the break up, down, left and right, at contact radius 1 to 20`, async ({ browser }, info) => {
  test.skip(!isPhone(info.project.name), 'the sizes are set here; one project runs them');
  test.setTimeout(900_000);
  const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: size.width < 1000 });
  await fakeAnswers(context);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const { failed, count, covered } = await directionalSweep(page, cdp, size, DIRECTION_CASES);
  await context.close();
  expect(failed).toEqual([]);
  // every case is dragged left and right; up and down each from at least the cases that have a line there
  expect(count.left).toBe(12 * PER_DIRECTION);
  expect(count.right).toBe(12 * PER_DIRECTION);
  expect(count.up).toBeGreaterThanOrEqual(6 * PER_DIRECTION);
  expect(count.down).toBeGreaterThanOrEqual(6 * PER_DIRECTION);
  // and every direction reaches every (radius, point) pair, whichever cases have a line above or below (R2.F3-1)
  expect(covered.size).toBe(4 * DIRECTION_RADII.length * NINE.length);
});

/** R1b.F3-2: zoomed in, a sideways swipe that starts on the words pans the page, and a pinch on the words zooms it. */
test('R1b.F3-2: a pinch on the paragraph zooms the page, and then a sideways swipe on the words pans it; no break is placed', async ({ browser }, info) => {
  test.skip(!isPhone(info.project.name), 'the size is set here; one project runs it');
  const size = { width: 375, height: 667 };
  const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true });
  await fakeAnswers(context);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await openWith(page, 'w1-07', []);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ ...p, id: i + 1, radiusX: 10, radiusY: 10, force: 1 })) });
  const vv = () => page.evaluate(() => ({ scale: visualViewport!.scale, left: visualViewport!.pageLeft }));
  const ed = (await page.locator('.play .editor').boundingBox())!;
  const cx = size.width / 2;
  const cy = ed.y + Math.min(ed.height / 2, 60);
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.play .editor'), [cx, cy])).toBe(true);
  const pts = (d: number) => [{ x: cx - d / 2, y: cy }, { x: cx + d / 2, y: cy }];
  await send('touchStart', pts(20));
  for (let s = 1; s <= 14; s++) await send('touchMove', pts(20 + s * 10));
  await send('touchEnd', []);
  await expect.poll(async () => (await vv()).scale).toBeGreaterThan(1.2);
  // a row of the zoomed view where the screen's middle is on words of the paragraph, on both sides of the swipe
  const y = await page.evaluate(([w, h]) => {
    const v = visualViewport!;
    const onWord = (x: number, yy: number) => !!document.elementFromPoint(x / v.scale + v.offsetLeft, yy / v.scale + v.offsetTop)?.closest('.play .editor .w');
    for (let yy = 60; yy < h - 20; yy += 4) if (onWord(w / 2 - 60, yy) && onWord(w / 2 + 60, yy)) return yy;
    return null;
  }, [size.width, size.height]);
  expect(y).not.toBeNull();
  const before = await vv();
  const swipe = async (x: number, dx: number) => {
    await send('touchStart', [{ x, y: y! }]);
    for (let s = 1; s <= 10; s++) await send('touchMove', [{ x: x + (dx * s) / 10, y: y! }]);
    await send('touchEnd', []);
  };
  await swipe(size.width / 2 + 60, -120); // the finger moves left: the view moves right
  await expect.poll(async () => (await vv()).left).toBeGreaterThan(before.left + 20);
  const mid = await vv();
  await swipe(size.width / 2 - 60, 120);
  await expect.poll(async () => (await vv()).left).toBeLessThan(mid.left - 20);
  expect(await breaksNow(page)).toEqual([]);
  await context.close();
});

test('AC-3 and AC-4 (re-check 2): with a finger, a tap on the marker selects its break, a tap on a word toggles that word, and a vertical swipe scrolls', async ({ browser }, info) => {
  test.skip(!isPhone(info.project.name), 'the sizes are set here; one project runs them');
  test.setTimeout(300_000);
  const failed: string[] = [];
  for (const size of SIZES) {
    const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: size.width < 1000 });
    await fakeAnswers(context);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const tap = async (x: number, y: number, r: number) => {
      await touchAt(cdp, 'touchStart', x, y, r);
      await touchAt(cdp, 'touchEnd', 0, 0, r);
    };
    // A condition wait (R1b.F3-4): until the state the tap should give, then the check below reads it either way.
    const until = async (cond: () => Promise<boolean>) => expect.poll(cond, { timeout: 3_000 }).toBe(true).catch(() => undefined);
    for (const [id, k] of [['w1-01', 9], ['w1-05', 11], ['w1-05', 6], ['w1-01', 5], ['w1-03', 11]] as const) {
      for (const r of RADII) {
        // a tap on the marker's centre: the break stays and is selected (Move left is enabled), no word is toggled
        await openWith(page, id, [k]);
        const box = await page.locator(`.play .editor .end[data-k="${k}"]`).boundingBox();
        if (!box) throw new Error('no marker');
        await tap(box.x + box.width / 2, box.y + box.height / 2, r);
        await until(async () => (await page.locator('.play .editor .w.selected').count()) === 1);
        const b1 = await breaksNow(page);
        const selected = await page.locator('.play .editor .w.selected').getAttribute('data-i').catch(() => null);
        if (JSON.stringify(b1) !== JSON.stringify([k]) || selected !== String(k - 1)) failed.push(`${size.width} ${id} marker tap r${r}: ${JSON.stringify(b1)} selected ${selected}`);
        // a tap on the centre of the word before the line's last one: that word is toggled (a new break after it)
        const w = await page.locator(`.play .editor .w[data-i="${k - 2}"]`).boundingBox();
        if (!w) throw new Error('no word');
        await tap(w.x + w.width / 2, w.y + w.height / 2, r);
        await until(async () => (await breaksNow(page)).length === 2);
        const b2 = await breaksNow(page);
        if (JSON.stringify(b2) !== JSON.stringify([k - 1, k])) failed.push(`${size.width} ${id} word tap r${r}: ${JSON.stringify(b2)}`);
      }
    }
    // a vertical swipe that starts on the paragraph scrolls the page and places no break
    await page.setViewportSize({ width: size.width, height: 360 });
    await openWith(page, 'w1-07', []);
    const first = await page.locator('.play .editor .w[data-i="20"]').boundingBox();
    if (!first) throw new Error('no word');
    const y0 = await page.evaluate(() => window.scrollY);
    const x = first.x + first.width / 2;
    const y = Math.min(first.y + first.height / 2, 300);
    await touchAt(cdp, 'touchStart', x, y, 12);
    for (let s = 1; s <= 10; s++) await touchAt(cdp, 'touchMove', x, y - s * 15, 12);
    await touchAt(cdp, 'touchEnd', 0, 0, 12);
    await until(async () => (await page.evaluate(() => window.scrollY)) > y0);
    const y1 = await page.evaluate(() => window.scrollY);
    if (!(y1 > y0) || (await breaksNow(page)).length) failed.push(`${size.width} swipe: scrollY ${y0} -> ${y1}, breaks ${JSON.stringify(await breaksNow(page))}`);
    await context.close();
  }
  expect(failed).toEqual([]);
});
