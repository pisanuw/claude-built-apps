/**
 * Milestone 1b in Chromium, at 375 x 667 (touch) and 1280 x 800, with a fake of `/api/answers` that runs the
 * function's own logic (e2e/helpers.ts): AC-15 (the first answer's request, and CR-6's clauses: storage that can be
 * read but not written; progress removed while a tab is open), AC-17 (the histogram, and the first player) and AC-18
 * (slow, down, 409 and an answer not recorded).
 */
import { expect, test } from '@playwright/test';
import { MemoryStore } from '../test/helpers/memory-store';
import { fakeAnswers, LEVELS, optimumOf, setOptimum, tapWord, watchErrors, type FakeAnswers } from './helpers';

const isPhone = (name: string) => name === 'phone';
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
