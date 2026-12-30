/**
 * Milestone 5, World 4 (AC-64 to AC-67), in Chromium against `vite preview`: the rule editor and its keys, a run in
 * the Web Worker with the page responsive and "Stop", the results table and a paragraph beside the optimum, the
 * submission and World 4's histogram (`/api/answers` answered by the function's own logic over a memory store), and
 * the step limit's measurements, printed for build/DECISIONS.md (no time is asserted).
 */
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import { DP_RULE, fakeAnswers, seededSets, seededStore, watchErrors } from './helpers';
import { RULE_PARAGRAPHS, SET_KEY, SET_OPTIMUM } from '../src/levels/world4';
import { STEP_LIMIT } from '../src/rules/limits';
import { STARTER_RULE } from '../src/rules/starter';
import { runRule } from '../src/rules/run';

const isPhone = (name: string) => name === 'phone';
const LOOKAHEAD_RULE = fs.readFileSync('test/rules/lookahead.rule', 'utf8');
const LEVELS = RULE_PARAGRAPHS.map((p) => p.scoring);

/** `k` declarations, each a name with a starting value. */
const lets = (k: number) => Array.from({ length: k }, (_, i) => `let v${i} = 0;`).join(' ');

/** Writes a rule into the editor (as a paste would). */
async function writeRule(page: Page, source: string) {
  const area = page.getByLabel('Your rule');
  await area.fill(source);
}

/** A loop in the innermost of `depth` nested functions, reading `x` from breakLines, `depth` levels up (R5.2-1). */
const nestedRead = (depth: number) => {
  let inner = 'function g0() { let s = 0; while (true) { s = s + x; } }';
  for (let d = 1; d < depth; d++) inner = `function g${d}() { ${inner} return g${d - 1}(); }`;
  return `  let x = 1;\n  ${inner}\n  g${depth - 1}();`;
};

/** The longest paragraph (the first of the most parts). */
const LONGEST = LEVELS.reduce((best, l, i) => (l.words.length > LEVELS[best].words.length ? i : best), 0);
/**
 * A rule that runs `body` (to the step limit) on the longest paragraph only, and returns the optimum of every other
 * one at once (each is told by its end and its column, which no two share).
 */
const onLongest = (body: string) =>
  `function breakLines(p) {\n${RULE_PARAGRAPHS.map((r, i) => (i === LONGEST ? '' : `  if (p.n === ${r.scoring.words.length} && p.width === ${r.scoring.width}) {\n    return [${r.optimalAnswer.join(', ')}];\n  }\n`)).join('')}${body}\n}`;

test.beforeEach(async ({ context }) => {
  const fake = await fakeAnswers(context, seededStore());
  seededSets(fake.store);
});

test('AC-65: #/rules shows the editor with the starter and line numbers, the reference, three closed hints, Run and Reset; Tab indents, Escape then Tab leaves', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#/rules');
  await expect(page.getByRole('heading', { level: 1, name: 'World 4: Write the rule' })).toBeVisible();
  const area = page.getByLabel('Your rule');
  await expect(area).toHaveValue(STARTER_RULE);
  await expect(page.locator('.gutter')).toHaveText(new RegExp(`^1\\n2\\n3[\\s\\S]*\\n${STARTER_RULE.split('\n').length}$`));
  await expect(page.locator('details.hint')).toHaveCount(3);
  for (const d of await page.locator('details.hint, details.reference').all()) expect(await d.evaluate((e) => (e as HTMLDetailsElement).open)).toBe(false);
  await expect(page.getByText('p.line(i, j)', { exact: true })).toBeHidden();
  await page.locator('summary', { hasText: 'The reference: p and a line' }).click();
  await expect(page.getByText('p.line(i, j)', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset to the starter' })).toBeVisible();
  // Tab indents (two spaces) where the caret is.
  await area.focus();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Tab');
  await expect(area).toBeFocused();
  expect((await area.inputValue()).startsWith('  // Greedy')).toBe(true);
  // R5.1-10: the indent is typed as the browser types, so undo takes it back; then Tab again.
  await page.keyboard.press('Control+z');
  await expect(area).toHaveValue(STARTER_RULE);
  await page.keyboard.press('Tab');
  expect((await area.inputValue()).startsWith('  // Greedy')).toBe(true);
  // Escape, then Tab, leaves the editor for the next control.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await expect(area).not.toBeFocused();
  // Kept on the device: a reload shows the changed rule.
  await page.reload();
  expect((await page.getByLabel('Your rule').inputValue()).startsWith('  // Greedy')).toBe(true);
  // "Reset to the starter" after one confirmation.
  await page.getByRole('button', { name: 'Reset to the starter' }).click();
  await page.getByRole('button', { name: 'Yes, use the starter' }).click();
  await expect(page.getByLabel('Your rule')).toHaveValue(STARTER_RULE);
  errors.expectNone();
});

test('AC-65: a refused form is said with its line and column, and nothing runs', async ({ page }) => {
  await page.goto('/#/rules');
  await writeRule(page, 'function breakLines(p) {\n  return eval(1);\n}');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.rule-error')).toHaveText('Line 2, column 10: `eval` is not part of the rule language.');
  await expect(page.locator('.results-empty')).toBeVisible();
});

test('AC-66: Run sets the ten paragraphs in a worker; the table shows demerits, optimum, steps and the result, then the totals; a row shows the paragraph beside the optimum', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('/#/rules');
  const expected = runRule(STARTER_RULE, LEVELS, STEP_LIMIT);
  const worker = page.waitForEvent('worker');
  await page.getByRole('button', { name: 'Run' }).click();
  await worker;
  await expect(page.locator('.run-status')).toHaveText('Done: 10 of 10 paragraphs allowed.');
  const rows = page.locator('table.results tbody tr');
  await expect(rows).toHaveCount(10);
  for (let i = 0; i < 10; i++) {
    const r = expected[i];
    if (!r.ok) throw new Error('the starter is allowed');
    const cells = rows.nth(i).locator('td');
    await expect(cells.nth(0)).toHaveText(r.total.toLocaleString('en-US'));
    await expect(cells.nth(1)).toHaveText(RULE_PARAGRAPHS[i].optimum.toLocaleString('en-US'));
    await expect(cells.nth(2)).toHaveText(r.steps.toLocaleString('en-US'));
    await expect(cells.nth(3)).toHaveText(r.total === RULE_PARAGRAPHS[i].optimum ? '★ Optimal' : `${(r.total - RULE_PARAGRAPHS[i].optimum).toLocaleString('en-US')} over the optimum`);
  }
  const total = expected.reduce((s, r) => s + (r.ok ? r.total : 0), 0);
  await expect(page.locator('table.results tfoot td').first()).toHaveText(total.toLocaleString('en-US'));
  await expect(page.locator('table.results tfoot td').nth(1)).toHaveText(SET_OPTIMUM.toLocaleString('en-US'));
  // A row: the paragraph set by the rule beside the optimal setting.
  await page.getByRole('button', { name: '7. The family of Dashwood' }).click();
  await expect(page.getByRole('heading', { level: 3, name: '7. The family of Dashwood' })).toBeFocused();
  await expect(page.locator('.rule-view figure.setting')).toHaveCount(2);
  await expect(page.locator('.rule-view figcaption').first()).toContainText('Set by your rule');
  await expect(page.locator('.rule-view figcaption').nth(1)).toContainText(`The best setting${'Total '}${RULE_PARAGRAPHS[6].optimum.toLocaleString('en-US')}`);
  await expect(page.locator('.rule-view .row-diff').first()).toBeVisible();
  // At 375 px the table scrolls inside its own box; the page does not scroll sideways.
  if (isPhone(info.project.name)) expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  errors.expectNone();
});

test('AC-66: the page stays responsive while a rule loops, and Stop ends the worker', async ({ page }) => {
  await page.goto('/#/rules');
  await writeRule(page, 'function breakLines(p) {\n  let k = 0;\n  while (true) {\n    k += 1;\n  }\n}');
  const workerStarted = page.waitForEvent('worker');
  await page.getByRole('button', { name: 'Run' }).click();
  const worker = await workerStarted;
  await expect(page.locator('.run-status')).toHaveText(/^Running paragraph [0-9]+ of 10\.$/);
  // A press is handled while the worker loops: a hint opens.
  await page.locator('summary', { hasText: 'Hint 1' }).click();
  await expect(page.locator('details.hint').first()).toHaveJSProperty('open', true);
  const closed = new Promise<void>((resolve) => worker.once('close', () => resolve()));
  await page.getByRole('button', { name: 'Stop' }).click();
  await closed;
  await expect(page.locator('.run-status')).toHaveText('Stopped.');
  await expect(page.getByRole('button', { name: 'Run' })).toBeVisible();
  await expect(page.locator('table.results tbody tr td.result').last()).toHaveText('Not run');
});

test('AC-61, AC-66: a run stops at the step limit with its message, at the same steps every time', async ({ page }) => {
  await page.goto('/#/rules');
  await writeRule(page, onLongest('  while (true) {}'));
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.run-status')).toHaveText('Done: 9 of 10 paragraphs allowed.', { timeout: 30_000 });
  const row = page.locator('table.results tbody tr').nth(LONGEST);
  await expect(row.locator('td.result')).toHaveText(`Stopped after ${STEP_LIMIT.toLocaleString('en-US')} steps, the limit for one paragraph.`);
  await expect(row.locator('td').nth(2)).toHaveText((STEP_LIMIT + 1).toLocaleString('en-US'));
});

test('AC-61 (R5.1-3): calls 1,000 deep run in the worker at the deepest nesting, and the 1,001st stops with the limit’s message', async ({ page }) => {
  await page.goto('/#/rules');
  // Each call inside 45 nested ifs; breakLines counts as the first call.
  const rec = (k: number) =>
    onLongest(`  return down(${k}, p);\n  function down(k, p) {\n${'    if (true) {\n'.repeat(45)}    if (k === 0) { return [${RULE_PARAGRAPHS[LONGEST].optimalAnswer.join(', ')}]; }\n    return down(k - 1, p);\n${'    }\n'.repeat(45)}  }`);
  await writeRule(page, rec(998));
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.run-status')).toHaveText('Done: 10 of 10 paragraphs allowed.', { timeout: 30_000 });
  await writeRule(page, rec(999));
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.run-status')).toHaveText('Done: 9 of 10 paragraphs allowed.', { timeout: 30_000 });
  await expect(page.locator('table.results tbody tr').nth(LONGEST).locator('td.result')).toHaveText(/^Stopped: calls nested more than 1,000 deep \(line \d+\)\.$/);
});

test('AC-64: the interpreter’s steps per second in the worker and the reference rule’s time (printed, not asserted)', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'measured once, on the desktop project');
  test.setTimeout(180_000);
  // Every message from the rule's worker, as the page receives it (the worker reports each paragraph's time).
  await page.addInitScript(() => {
    const W = window.Worker;
    const log: unknown[] = [];
    (window as unknown as { __workerLog: unknown[] }).__workerLog = log;
    window.Worker = class extends W {
      constructor(url: string | URL, opts?: WorkerOptions) {
        super(url, opts);
        this.addEventListener('message', (e) => log.push(e.data));
      }
    } as typeof Worker;
  });
  await page.goto('/#/rules');
  const runAndRead = async (source: string) => {
    await page.evaluate(() => ((window as unknown as { __workerLog: unknown[] }).__workerLog.length = 0));
    await writeRule(page, source);
    await page.getByRole('button', { name: 'Run' }).click();
    await expect(page.locator('.run-status')).toHaveText(/^Done/, { timeout: 60_000 });
    return page.evaluate(() => ((window as unknown as { __workerLog: { type: string; index: number; ms: number; result: { steps: number; ok: boolean; total?: number } }[] }).__workerLog).filter((m) => m.type === 'done'));
  };
  const longest = LONGEST;
  const lines: string[] = [];
  // The reference rule (test/rules/dp.rule): its time and steps on each paragraph.
  const dp = await runAndRead(DP_RULE);
  expect(dp).toHaveLength(10);
  dp.forEach((m, i) => expect(m.result.total).toBe(RULE_PARAGRAPHS[i].optimum));
  const dpMs = dp.reduce((s, m) => s + m.ms, 0);
  const dpSteps = dp.reduce((s, m) => s + m.result.steps, 0);
  lines.push(`reference rule: ${dpSteps} steps in ${dpMs.toFixed(1)} ms over ten paragraphs (${(dpSteps / dpMs / 1000).toFixed(1)} M steps/s); longest paragraph ${dp[longest].result.steps} steps in ${dp[longest].ms.toFixed(1)} ms; per paragraph ${dp.map((m) => `${m.result.steps}/${m.ms.toFixed(1)}ms`).join(' ')}`);
  // Three kinds of loop run to the limit on the longest paragraph: plain arithmetic, array work, and p.line calls.
  const kinds: [string, string][] = [
    ['arithmetic', '  let k = 0;\n  while (true) {\n    k = k + 1;\n  }'],
    ['arrays', '  const a = [0, 1, 2, 3];\n  let k = 0;\n  while (true) {\n    a[k % 4] = a[(k + 1) % 4] + 1;\n    k++;\n  }'],
    ['p.line', '  let k = 0;\n  while (true) {\n    const l = p.line(k % p.n, p.n);\n    k = k + 1 + l.fitness * 0;\n  }'],
    ['calls', '  let k = 0;\n  while (true) {\n    k = next(k);\n  }\n  function next(v) {\n    return v + 1;\n  }'],
    // R5.1-1's two kinds of heavy step: a block that clears 900 names at each entry, and a call that makes room for
    // 900 local names; and a call of a function with 300 functions inside it (they cost nothing at a call).
    ['block names', `  while (true) { continue; ${lets(900)} }`],
    ['call locals', `  while (true) { f(); }\n  function f() {\n    if (false) { ${lets(900)} }\n    return 0;\n  }`],
    ['inner functions', `  while (true) { f(); }\n  function f() {\n${Array.from({ length: 300 }, (_, i) => `    function g${i}() { return 0; }`).join('\n')}\n    return 0;\n  }`],
    // R5.2-1: a loop reading a name declared 45 and 90 functions up (each level crossed is a step, D-158).
    ['outer name 45 up', nestedRead(45)],
    ['outer name 90 up', nestedRead(90)],
  ];
  const rates: number[] = [];
  for (const [name, body] of kinds) {
    const done = await runAndRead(onLongest(body));
    const m = done[longest];
    // A block's or a call's names count together, so the stop can come a few hundred steps past the limit.
    expect(m.result.steps).toBeGreaterThan(STEP_LIMIT);
    expect(m.result.steps).toBeLessThanOrEqual(STEP_LIMIT + 1000);
    rates.push(m.result.steps / (m.ms / 1000));
    lines.push(`${name} loop: ${m.result.steps} steps in ${m.ms.toFixed(0)} ms on the longest paragraph (${(m.result.steps / m.ms / 1000).toFixed(1)} M steps/s)`);
  }
  const slowest = Math.min(...rates);
  lines.push(`slowest: ${(slowest / 1e6).toFixed(1)} M steps/s; steps in 2 s, rounded down to 100,000: ${Math.floor((2 * slowest) / 100_000) * 100_000}; STEP_LIMIT is ${STEP_LIMIT}`);
  console.log(`AC-64 measurement (${process.env.CI ? 'CI' : 'local'}):\n${lines.join('\n')}`);
});

test('AC-67: Submit posts the set key, the ten answers, the steps and the hash, never the rule; the histogram shows the place; a result that is not better is not posted', async ({ page }) => {
  const errors = watchErrors(page);
  const posts: Record<string, unknown>[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/answers')) posts.push(JSON.parse(r.postData() ?? '{}') as Record<string, unknown>);
  });
  await page.goto('/#/rules');
  // Submit is not offered before a run with all ten allowed.
  await expect(page.getByRole('button', { name: 'Submit' })).toHaveAttribute('aria-disabled', 'true');
  await writeRule(page, LOOKAHEAD_RULE);
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.run-status')).toHaveText('Done: 10 of 10 paragraphs allowed.');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.locator('.set-histogram .hist-facts')).toContainText('Your place: 4 of 9');
  expect(posts).toHaveLength(1);
  const look = runRule(LOOKAHEAD_RULE, LEVELS, STEP_LIMIT);
  expect(Object.keys(posts[0]).sort()).toEqual(['answer', 'hash', 'key', 'steps']);
  expect(posts[0]).toMatchObject({ key: SET_KEY, answer: look.map((r) => (r.ok ? r.answer : null)), steps: look.reduce((s, r) => s + r.steps, 0) });
  expect(posts[0].hash).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(posts[0])).not.toContain('breakLines');
  await expect(page.locator('.set-histogram')).toContainText("Steps are counted by each player's browser.");
  await expect(page.locator('.set-histogram .score-bars li.you')).toHaveCount(1);
  // The same result again: not posted; the recorded best's place is shown.
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.locator('.submit-view')).toContainText('This run does not beat your recorded best, so it is not sent.');
  await expect(page.locator('.set-histogram .hist-facts')).toContainText('Your place: 4 of 9');
  expect(posts).toHaveLength(1);
  // A better result (the dynamic program) is posted, and placed first among the optimal by its steps.
  await writeRule(page, DP_RULE);
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.run-status')).toHaveText('Done: 10 of 10 paragraphs allowed.');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.locator('.set-histogram .hist-facts')).toContainText('Your place: 1 of 9');
  expect(posts).toHaveLength(2);
  await expect(page.locator('.set-histogram .moves-chart figcaption')).toHaveText('Steps of the optimal results, fewest first.');
  // The home screen shows the device's recorded best.
  await page.goto('/#/');
  await expect(page.locator('.rules-link')).toContainText(`Optimal · best ${SET_OPTIMUM.toLocaleString('en-US')}`);
  errors.expectNone();
});
