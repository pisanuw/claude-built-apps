/**
 * Milestone 2 in Chromium, at 375 x 667 (touch) and 1280 x 800: AC-42 (the browser build of the scorer and the
 * function's handler agree on every World 2 level), AC-43 (rendered widths equal the compiled ones; allowed lines end
 * at the edge, their spaces stretched or shrunk by the line's ratio; kerning and ligatures off), AC-45 (the histogram
 * of a World 2 level) and AC-47 (the table steps by keyboard and scrolls inside its own box at 375 px). AC-30 and AC-33
 * cover the new screens in e2e/m1a.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { handle } from '../src/server/api';
import { lineOf as anyLine, linesOf, naturalWidth, score, type Scoring } from '../src/core/model';
import { lineOf, type BadnessLevel } from '../src/core/badness';
import { MemoryStore } from '../test/helpers/memory-store';
import { intBetween, seeded } from '../test/helpers/random';
import { fakeAnswers, LEVELS, optimumOf, setOptimum, settled, watchErrors } from './helpers';
import type { Scored } from './scorer-entry';

const isPhone = (name: string) => name === 'phone';
const W2 = LEVELS.filter((l) => l.world === 2);
/** AC-59: AC-42's identity test includes World 3. */
const W23 = LEVELS.filter((l) => l.world === 2 || l.world === 3);

test.beforeEach(async ({ context }) => {
  await fakeAnswers(context);
});

/**
 * 1,000 seeded answers for a level: half walk the paragraph choosing at random among the next lines that are allowed
 * (most end allowed), half are random break sets of every density (most not allowed).
 */
function answersFor(level: Scoring, seed: number): number[][] {
  const rnd = seeded(seed);
  const n = level.words.length;
  const out: number[][] = [];
  for (let t = 0; t < 1000; t++) {
    const a: number[] = [];
    if (t % 2 === 0) {
      let from = 0;
      while (from < n) {
        const next: number[] = [];
        for (let to = from + 1; to <= n; to++) if (anyLine(level, from, to, 0).cost !== Infinity) next.push(to);
        const to = next.length ? next[intBetween(rnd, 0, next.length - 1)] : Math.min(n, from + intBetween(rnd, 1, 9));
        if (to < n) a.push(to);
        from = to;
      }
    } else {
      const p = [0.08, 0.12, 0.16, 0.22, 0.35][t % 5];
      for (let k = 1; k < n; k++) if (rnd() < p) a.push(k);
    }
    out.push(a);
  }
  return out;
}

test('AC-42 (and AC-59, World 3): the browser build of the scorer and the function’s handler give the same badness, line costs, totals and "not allowed"', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'one Chromium run is enough; the scorer does not depend on the viewport');
  test.setTimeout(480_000);
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, minify: false, target: 'es2022', lib: { entry: 'e2e/scorer-entry.ts', formats: ['iife'], name: 'LineBreakScorer', fileName: 'scorer' } },
  });
  const code = (Array.isArray(built) ? built[0] : built as { output: { code?: string }[] }).output[0].code ?? '';
  expect(code.length).toBeGreaterThan(1000);
  await page.goto('/#/about');
  await page.addScriptTag({ content: code });
  let allowed = 0;
  let allowed3 = 0;
  for (const [li, level] of W23.entries()) {
    const answers = answersFor(level.scoring, 9000 + li);
    const inBrowser = await page.evaluate(
      ([id, a]) => (window as unknown as { LineBreakScorer: { scoreAll: (id: string, a: number[][]) => Scored[] } }).LineBreakScorer.scoreAll(id, a),
      [level.id, answers] as const,
    );
    expect(inBrowser).toHaveLength(1000);
    // Compared in plain code, with one expect a level (CI-AC42): Playwright's expect records a step for every call, and
    // the 90,000 calls of the step-by-step form took 7 to 8 minutes; each difference is still listed with its answer.
    const differ: string[] = [];
    const same = (i: number, what: string, a: unknown, b: unknown) => {
      if (JSON.stringify(a) !== JSON.stringify(b)) differ.push(`${level.id} answer ${i} ${what}: browser ${JSON.stringify(a)}, Node ${JSON.stringify(b)}`);
    };
    for (let i = 0; i < answers.length; i++) {
      // The handler, in Node: each answer posted under its own hash to an empty store (one store a post, so the
      // histogram it reads back holds that answer alone).
      const store = new MemoryStore();
      const res = await handle({ method: 'POST', path: '/api/answers', body: JSON.stringify({ key: level.key, answer: answers[i], moves: answers[i].length, hash: (li * 10000 + i + 1).toString(16).padStart(64, '0') }) }, () => store);
      const body = JSON.parse(res.body) as { recorded?: boolean; score?: number; error?: string };
      const b = inBrowser[i];
      const node = score(level.scoring, answers[i]);
      // every line's badness: the scorer the handler runs, in Node
      const nodeLines = node.ok || node.reason === 'not_allowed' ? linesOf(level.scoring, answers[i]) : [];
      same(i, 'badness', b.badness, nodeLines.map((l) => ('badness' in l ? l.badness : -1)));
      // every line's cost, World 3's terms included (Infinity, not allowed, as -1)
      same(i, 'costs', b.costs, nodeLines.map((l) => (l.cost === Infinity ? -1 : l.cost)));
      if (b.ok) {
        if (level.world === 3) allowed3++;
        else allowed++;
        same(i, 'handler', [200, b.total], [res.status, body.score]);
        same(i, 'total', b.total, node.ok && node.total);
      } else {
        same(i, 'handler', [400, 'not_allowed'], [res.status, body.error]);
        same(i, 'allowed', false, node.ok);
        same(i, 'line', b.line, node.ok === false && node.reason === 'not_allowed' ? node.line : null);
      }
    }
    expect(differ.slice(0, 20), `${level.id}: ${differ.length} differences`).toEqual([]);
  }
  expect(allowed).toBeGreaterThan(2000);
  expect(allowed3).toBeGreaterThan(2500);
});

/** The drawn editor: each word's box, the column's left edge and the scale (px per font unit). */
async function measure(page: Page) {
  return page.evaluate(() => {
    const editor = document.querySelector('.play .editor') as HTMLElement;
    const size = parseFloat(getComputedStyle(editor).fontSize);
    const rows = [...editor.querySelectorAll<HTMLElement>('.row')].map((row) => {
      const txt = row.querySelector('.txt') as HTMLElement;
      const left = txt.getBoundingClientRect().left;
      return {
        cls: row.className,
        words: [...row.querySelectorAll<HTMLElement>('.w')].map((w) => {
          const r = w.getBoundingClientRect();
          return { i: Number(w.dataset.i), left: r.left - left, width: r.width };
        }),
      };
    });
    const cs = getComputedStyle(editor);
    return { size, rows, kerning: cs.fontKerning, ligatures: cs.fontVariantLigatures, features: cs.fontFeatureSettings, family: cs.fontFamily, fontReady: document.fonts.check(`${size}px "IBM Plex Serif"`) };
  });
}

test('AC-43: rendered words match their compiled widths; allowed set lines end at the edge, spaces stretched or shrunk by the ratio', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  const errors = watchErrors(page);
  for (const level of W2) {
    const b = level.scoring as BadnessLevel;
    await page.goto(`/#/level/${level.id}`);
    await setOptimum(page, level.id, touch);
    await page.evaluate(() => document.fonts.ready);
    const m = await measure(page);
    expect(m.fontReady).toBe(true);
    expect(m.family).toContain('IBM Plex Serif');
    expect(m.kerning).toBe('none');
    expect(m.ligatures).toBe('none');
    const scale = m.size / b.unitsPerEm;
    const lines = linesOf(b, optimumOf(level.id));
    expect(m.rows).toHaveLength(lines.length);
    m.rows.forEach((row, r) => {
      const line = lines[r];
      for (const w of row.words) expect([level.id, w.i, Math.abs(w.width - b.widths[w.i] * scale) <= 1]).toEqual([level.id, w.i, true]);
      // The line's ratio (0 for a last line at its natural width; a last line may shrink).
      const ratio = 'ratio' in line && Number.isFinite(line.ratio) ? line.ratio : 0;
      const space = (b.glue.width + (ratio < 0 ? ratio * b.glue.shrink : ratio * b.glue.stretch)) * scale;
      for (let k = 1; k < row.words.length; k++) {
        const gap = row.words[k].left - (row.words[k - 1].left + row.words[k - 1].width);
        expect([level.id, r, k, Math.abs(gap - space) <= 1]).toEqual([level.id, r, k, true]);
      }
      const last = row.words[row.words.length - 1];
      if (line.state !== 'last' || ratio < 0) expect([level.id, r, Math.abs(last.left + last.width - b.width * scale) <= 1.5]).toEqual([level.id, r, true]);
      else expect(last.left + last.width).toBeLessThanOrEqual(b.width * scale + 1.5);
    });
  }
  errors.expectNone();
});

test('AC-45: a World 2 reveal shows its histogram of demerits and the mark', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  await page.goto('/#/level/w2-01');
  await setOptimum(page, 'w2-01', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.reveal h2')).toHaveText('★ Optimal');
  await expect(page.locator('.score-bars li')).toHaveCount(10);
  await expect(page.locator('.score-bars li.you')).toHaveCount(1);
  await page.goto('/#/');
  await expect(page.locator('.world').nth(1).locator('.level-link').first()).toContainText('Optimal');
});

test('AC-47: "Step" and "Back" by keyboard, announced, and at 375 px the table scrolls inside its own box', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  await page.goto('/#/level/w2-06');
  await setOptimum(page, 'w2-06', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  const show = page.getByRole('button', { name: 'Show how it was found' });
  await show.focus();
  await page.keyboard.press('Enter');
  const step = page.getByRole('button', { name: 'Step ▶' });
  await step.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.dp-status')).toHaveText(/^Position 1 of \d+$/);
  await expect(page.locator('.dp-live')).toContainText('could end here');
  const total = Number((await page.locator('.dp-status').textContent())?.split(' of ')[1]);
  for (let i = 1; i < total; i++) await page.keyboard.press('Space');
  await expect(page.locator('.dp-status')).toHaveText(`Position ${total} of ${total}`);
  await expect(page.locator('.dp-live')).toContainText('The end of the paragraph');
  await page.getByRole('button', { name: '◀ Back' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.dp-status')).toHaveText(`Position ${total - 1} of ${total}`);
  const box = await page.locator('.dp-box').evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, top: el.scrollTop, overflow: getComputedStyle(el).overflowY }));
  expect(box.overflow).toBe('auto');
  if (isPhone(info.project.name)) {
    expect(box.sh).toBeGreaterThan(box.ch);
    expect(box.top).toBeGreaterThan(0); // it scrolled to the current row inside its own box
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    // the current row is in sight within the box
    const inSight = await page.locator('.dp-table tr.current').evaluate((tr) => {
      const b = (tr.closest('.dp-box') as HTMLElement).getBoundingClientRect();
      const r = tr.getBoundingClientRect();
      return r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
    });
    expect(inSight).toBe(true);
  }
});

/**
 * Also R2.F1-2: every end marker of every setting lies inside the page's clip (its padding box, which `overflow: hidden`
 * cuts at; not the border box), at 320, 360, 375, 414 and 540 px on the phone project and at 1280 on the desktop one.
 * The page is never scrolled into view first: `scrollIntoView` would scroll `.page` sideways and hide a cut marker.
 */
test('M1b-AC-3b on World 2: no end marker covers any other word or is cut by the page, on overfull first lines that wrap and on 10 seeded settings a level', async ({ page }, info) => {
  test.setTimeout(900_000);
  const covered: string[] = [];
  const cut: string[] = [];
  let wrapped = 0;
  let markers = 0;
  for (const width of isPhone(info.project.name) ? [320, 360, 375, 414, 540] : [1280]) {
    await page.setViewportSize({ width, height: 800 });
    let seed = 23;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (const level of W2) {
      const b = level.scoring as BadnessLevel;
      const settings: number[][] = [];
      for (let k = 1; k < b.words.length; k++) if (lineOf(b, 0, k, 0).state === 'over' && naturalWidth(b, 0, k) <= 2.5 * b.width) settings.push([k]);
      for (let t = 0; t < 10; t++) settings.push(Array.from({ length: b.words.length - 1 }, (_, i) => i + 1).filter(() => rnd() < 0.12));
      for (const breaks of settings) {
        await page.goto('/#/about');
        await page.evaluate(([lid, key, br]) => localStorage.setItem('line-break:progress', JSON.stringify({ v: 1, levels: { [lid as string]: { key, breaks: br, moves: (br as number[]).length, history: [] } }, tracked: [] })), [level.id, level.key, breaks] as const);
        await page.goto(`/#/level/${level.id}`);
        await page.locator('.play .editor .row').first().waitFor();
        await settled(page); // the fonts and a settled layout before any box is read (R2.F2-2)
        const r = await page.evaluate(() => {
          const out: string[] = [];
          const cutOff: string[] = [];
          const pg = document.querySelector<HTMLElement>('.play .page')!;
          const pr = pg.getBoundingClientRect();
          const cs = getComputedStyle(pg);
          const clip = { left: pr.left + parseFloat(cs.borderLeftWidth), right: pr.right - parseFloat(cs.borderRightWidth) };
          const scrolled = pg.scrollLeft;
          const rows = [...document.querySelectorAll('.play .editor .row-over')].filter((row) => new Set([...row.querySelectorAll('.w')].map((w) => Math.round(w.getBoundingClientRect().top))).size > 1).length;
          const words = [...document.querySelectorAll<HTMLElement>('.play .editor .w')].map((w) => ({ i: w.dataset.i, r: w.getBoundingClientRect() }));
          const ends = document.querySelectorAll<HTMLElement>('.play .editor .end');
          for (const end of ends) {
            const e = end.getBoundingClientRect();
            if (e.left < clip.left - 0.01 || e.right > clip.right + 0.01) cutOff.push(`marker ${end.dataset.k} spans ${e.left.toFixed(2)} to ${e.right.toFixed(2)}, the clip ${clip.left.toFixed(2)} to ${clip.right.toFixed(2)}`);
            const own = end.closest('.tail')?.querySelector<HTMLElement>('.w')?.dataset.i;
            for (const w of words) {
              if (w.i === own) continue;
              const x = Math.min(e.right, w.r.right) - Math.max(e.left, w.r.left);
              const y = Math.min(e.bottom, w.r.bottom) - Math.max(e.top, w.r.top);
              if (x > 0 && y > 0) out.push(`marker ${end.dataset.k} covers word ${w.i}`);
            }
          }
          if (scrolled) cutOff.push(`the page is scrolled sideways by ${scrolled}`);
          return { rows, out, cutOff, markers: ends.length };
        });
        wrapped += r.rows;
        markers += r.markers;
        for (const c of r.out) covered.push(`${width} ${level.id} [${breaks.join(',')}]: ${c}`);
        for (const c of r.cutOff) cut.push(`${width} ${level.id} [${breaks.join(',')}]: ${c}`);
      }
    }
  }
  expect(wrapped).toBeGreaterThan(10);
  expect(markers).toBeGreaterThan(400);
  expect(covered).toEqual([]);
  expect(cut).toEqual([]);
});

test('R2.F1-2: on overfull rows between 320 and 540 px, no end marker is cut off by the page’s edge or covers a word', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'the narrow widths are swept once');
  test.setTimeout(240_000);
  const problems: string[] = [];
  let markers = 0;
  for (const width of [320, 360, 414, 480, 540]) {
    await page.setViewportSize({ width, height: 800 });
    for (const level of W2) {
      const b = level.scoring as BadnessLevel;
      const settings: number[][] = [];
      for (let k = 1; k < b.words.length; k++) if (lineOf(b, 0, k, 0).state === 'over' && naturalWidth(b, 0, k) <= 2.5 * b.width) settings.push([k]);
      for (const breaks of settings) {
        await page.goto('/#/about');
        await page.evaluate(([lid, key, br]) => localStorage.setItem('line-break:progress', JSON.stringify({ v: 1, levels: { [lid as string]: { key, breaks: br, moves: (br as number[]).length, history: [] } }, tracked: [] })), [level.id, level.key, breaks] as const);
        await page.goto(`/#/level/${level.id}`);
        await page.locator('.play .editor .row').first().waitFor();
        await settled(page);
        const r = await page.evaluate(() => {
          const out: string[] = [];
          const pg = document.querySelector<HTMLElement>('.play .page') as HTMLElement;
          const edge = pg.getBoundingClientRect().left + pg.clientLeft + pg.clientWidth;
          const words = [...document.querySelectorAll<HTMLElement>('.play .editor .w')].map((w) => ({ i: w.dataset.i, r: w.getBoundingClientRect() }));
          const ends = [...document.querySelectorAll<HTMLElement>('.play .editor .row-over .end')];
          for (const end of ends) {
            const e = end.getBoundingClientRect();
            if (e.right > edge + 0.5) out.push(`marker ${end.dataset.k} ends ${(e.right - edge).toFixed(1)} px past the edge`);
            const own = end.closest('.tail')?.querySelector<HTMLElement>('.w')?.dataset.i;
            for (const w of words) {
              if (w.i === own) continue;
              const x = Math.min(e.right, w.r.right) - Math.max(e.left, w.r.left);
              const y = Math.min(e.bottom, w.r.bottom) - Math.max(e.top, w.r.top);
              if (x > 0 && y > 0) out.push(`marker ${end.dataset.k} covers word ${w.i}`);
            }
          }
          return { n: ends.length, out };
        });
        markers += r.n;
        for (const c of r.out) problems.push(`${width} px, ${level.id} [${breaks.join(',')}]: ${c}`);
      }
    }
  }
  expect(markers).toBeGreaterThan(50);
  expect(problems).toEqual([]);
});
