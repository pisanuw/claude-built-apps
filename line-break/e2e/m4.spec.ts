/**
 * Milestone 4 in Chromium, at 375 x 667 (touch) and 1280 x 800: AC-57 (hyphenation points as marks that take no
 * room; a break at one by tap, by the keyboard alone, announced as "hyphen point in <word>", and by dragging a marker;
 * the hyphen drawn and counted in the width, so allowed lines still end at the edge; each term a named amount),
 * AC-58 (the notes of the first five levels and "Rules of this level"), and AC-59 (a World 3 reveal with its
 * histogram, the table's classes by keyboard, and the home screen's mark). AC-42's identity test covers World 3 in
 * e2e/m2.spec.ts; AC-30 and AC-33 cover the new screens in e2e/m1a.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { linesOf } from '../src/core/model';
import type { PenaltyLevel } from '../src/core/penalties';
import { fakeAnswers, greedyOf, LEVELS, noSidewaysScroll, optimumOf, setOptimum, settled, tapWord, watchErrors } from './helpers';

const isPhone = (name: string) => name === 'phone';
const W3 = LEVELS.filter((l) => l.world === 3);
const S1 = W3[0].scoring as PenaltyLevel;
// w3-01's "vul|ner|a|ble": part 5 is "vul"; position 6, after it, is a hyphenation point.
const VUL = 5;

test.beforeEach(async ({ context }) => {
  await fakeAnswers(context);
});

/** Each drawn row: its parts' boxes, the drawn hyphen's box, relative to the text's left edge. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const editor = document.querySelector('.play .editor') as HTMLElement;
    const size = parseFloat(getComputedStyle(editor).fontSize);
    const rows = [...editor.querySelectorAll<HTMLElement>('.row')].map((row) => {
      const left = (row.querySelector('.txt') as HTMLElement).getBoundingClientRect().left;
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { left: r.left - left, width: r.width, top: r.top };
      };
      const hy = row.querySelector('.hy');
      // The hyphen is drawn inside its part's span: the part's own width is the span's less the hyphen's.
      const part = (w: HTMLElement) => {
        const b = box(w);
        const h = w.querySelector('.hy');
        return { i: Number(w.dataset.i), ...b, width: b.width - (h ? h.getBoundingClientRect().width : 0) };
      };
      return { parts: [...row.querySelectorAll<HTMLElement>('.w')].map(part), hyphen: hy ? box(hy) : null, marks: [...row.querySelectorAll('.hp')].map((m) => m.getBoundingClientRect().width) };
    });
    return { size, rows };
  });
}

test('AC-57: parts and hyphens are drawn at their compiled widths, marks take no room, and allowed lines end at the edge', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  const errors = watchErrors(page);
  for (const level of W3) {
    const s = level.scoring as PenaltyLevel;
    await page.goto(`/#/level/${level.id}`);
    await setOptimum(page, level.id, touch);
    await settled(page);
    const m = await measure(page);
    const scale = m.size / s.unitsPerEm;
    const lines = linesOf(s, optimumOf(level.id));
    expect(m.rows).toHaveLength(lines.length);
    m.rows.forEach((row, r) => {
      const line = lines[r];
      for (const w of row.marks) expect(w).toBe(0);
      for (const p of row.parts) expect([level.id, p.i, Math.abs(p.width - s.widths[p.i] * scale) <= 1]).toEqual([level.id, p.i, true]);
      const ratio = 'ratio' in line && Number.isFinite(line.ratio) ? line.ratio : 0;
      const space = (s.glue.width + (ratio < 0 ? ratio * s.glue.shrink : ratio * s.glue.stretch)) * scale;
      for (let k = 1; k < row.parts.length; k++) {
        const gap = row.parts[k].left - (row.parts[k - 1].left + row.parts[k - 1].width);
        // Inside a word, nothing between two parts; between words, the line's stretched or shrunk space.
        const want = s.hyphenAt[row.parts[k].i] ? 0 : space;
        expect([level.id, r, k, Math.abs(gap - want) <= 1]).toEqual([level.id, r, k, true]);
      }
      const last = row.parts[row.parts.length - 1];
      let end = last.left + last.width;
      if ('hyphen' in line && line.hyphen) {
        expect(row.hyphen).not.toBeNull();
        expect([level.id, r, Math.abs((row.hyphen?.width ?? 0) - s.hyphenWidth * scale) <= 1]).toEqual([level.id, r, true]);
        expect(Math.abs((row.hyphen?.left ?? 0) - end) <= 1).toBe(true);
        end = (row.hyphen?.left ?? 0) + (row.hyphen?.width ?? 0);
      } else expect(row.hyphen).toBeNull();
      if (line.state !== 'last' || ratio < 0) expect([level.id, r, Math.abs(end - s.width * scale) <= 1.5]).toEqual([level.id, r, true]);
      else expect(end).toBeLessThanOrEqual(s.width * scale + 1.5);
    });
    expect(await noSidewaysScroll(page)).toBe(true);
  }
  errors.expectNone();
});

test('AC-57: a tap on the part before a mark breaks the word there; the keyboard alone stops at each point and says so', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  await page.goto('/#/level/w3-01');
  await expect(page.locator('.play .editor .hp')).toHaveCount(S1.hyphenAt.filter(Boolean).length);
  await tapWord(page, VUL, touch);
  await expect(page.locator('.play .editor .row').first().locator('.tail .hy')).toHaveText('-');
  await expect(page.locator('#lb-live')).toContainText('Line 1 now ends with “vul-” (hyphen point in “vulnerable”)');
  await tapWord(page, VUL, touch);
  await expect(page.locator('.play .editor .hy')).toHaveCount(0);
  // The keyboard alone: Tab to the paragraph, Right to the point, Enter.
  await page.locator('.play .editor').focus();
  await page.keyboard.press('Home');
  for (let i = 0; i < VUL; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('#lb-live')).toHaveText(/^hyphen point in vulnerable, after “vul-”, line \d$/);
  await expect(page.locator('.play .editor .w.cursor')).toHaveText('vul');
  await page.keyboard.press('Enter');
  await expect(page.locator('.play .editor .row').first().locator('.hy')).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#lb-live')).toHaveText('hyphen point in vulnerable, after “ner-”, line 2');
});

test('AC-57: an end marker drags to a hyphenation point', async ({ page }) => {
  await page.goto('/#/level/w3-01');
  await page.locator('.play .editor .w[data-i="4"]').click(); // "more": the line ends at a space
  await settled(page);
  const end = await page.locator('.play .editor .end').first().boundingBox();
  const target = await page.locator(`.play .editor .w[data-i="${VUL}"]`).boundingBox();
  if (!end || !target) throw new Error('no boxes');
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
  await page.mouse.down();
  for (let t = 1; t <= 8; t++) await page.mouse.move(end.x + ((target.x + target.width / 2 - end.x) * t) / 8, end.y + ((target.y + target.height / 2 - end.y) * t) / 8);
  await page.mouse.up();
  await expect(page.locator('#lb-live')).toContainText('now ends with “vul-” (hyphen point in “vulnerable”)');
  await expect(page.locator('.play .editor .row').first().locator('.tail .end')).toHaveAttribute('data-k', String(VUL + 1));
});

test('AC-57: each term is its own named amount beside its line, and the lines add up to the total', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  await page.goto('/#/level/w3-05');
  for (const k of greedyOf('w3-05')) await tapWord(page, k - 1, touch);
  const second = page.locator('.play .editor .row').nth(1);
  await expect(second.locator('.term')).toHaveText(['+2,500 hyphen', '+10,000 2 hyphens', '+10,000 uneven']);
  for (const t of await second.locator('.term').all()) await expect(t).toBeVisible();
  const lines = linesOf(W3[4].scoring, greedyOf('w3-05'));
  const shown = await page.locator('.play .editor .row').evaluateAll((rows) => rows.map((r) => Number((r.querySelector('.cost .sum .n, .cost .c3:last-child .n')?.textContent ?? 'NaN').replace(/,/g, ''))));
  expect(shown).toEqual(lines.map((l) => l.cost));
  await expect(page.locator('.total')).toHaveText(`Total so far: ${shown.reduce((a, b) => a + b, 0).toLocaleString('en-US')} demerits`);
  expect(await noSidewaysScroll(page)).toBe(true);
  // On a phone the amounts wrap under the line, inside the page.
  const inside = await page.locator('.play .editor .term').evaluateAll((ts) => {
    const page = (document.querySelector('.play .page') as HTMLElement).getBoundingClientRect();
    return ts.every((t) => {
      const r = t.getBoundingClientRect();
      return r.left >= page.left - 0.5 && r.right <= page.right + 0.5;
    });
  });
  expect(inside).toBe(true);
});

test('AC-58: the first five levels each explain their new term with its number; every level shows its rules', async ({ page }) => {
  const notes: Record<string, string> = {
    'w3-01': 'New: hyphen.',
    'w3-02': 'New: two hyphens in a row.',
    'w3-03': 'New: hyphen before the last line.',
    'w3-04': 'New: uneven neighbours.',
    'w3-05': 'New: short last line.',
  };
  for (const level of W3) {
    await page.goto(`/#/level/${level.id}`);
    if (notes[level.id]) {
      await expect(page.locator('.new-term')).toBeVisible();
      await expect(page.locator('.new-term')).toContainText(notes[level.id]);
      await expect(page.locator('.new-term')).toContainText(/\d{1,2},\d{3}/);
    } else await expect(page.locator('.new-term')).toHaveCount(0);
    const summary = page.locator('details.rules summary');
    await expect(summary).toHaveText('Rules of this level');
    await summary.click();
    await expect(page.locator('details.rules li[data-term="hyphen"]')).toBeVisible();
    await expect(page.locator('details.rules')).toContainText(`Tolerance: ${(level.scoring as PenaltyLevel).tolerance.toLocaleString('en-US')}`);
  }
});

test('AC-59: a World 3 reveal shows its histogram and mark, the table steps by keyboard through classes, and the home screen marks it', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  await page.goto('/#/level/w3-04');
  await setOptimum(page, 'w3-04', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.reveal h2')).toHaveText('★ Optimal');
  await expect(page.locator('.score-bars li')).toHaveCount(10);
  await expect(page.locator('.score-bars li.you')).toHaveCount(1);
  await expect(page.locator('.reveal .setting .hy').first()).toBeVisible();
  const show = page.getByRole('button', { name: 'Show how it was found' });
  await show.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.dp-table thead th')).toHaveText(['Position', 'Word', 'Best total', 'On the best path', 'From', 'Fitness', 'Hyphen']);
  await page.getByRole('button', { name: 'Step ▶' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.dp-status')).toHaveText(/^Row 1 of \d+$/);
  await expect(page.locator('.dp-live')).toContainText(/a (very loose|loose|decent|tight) line/);
  const total = Number((await page.locator('.dp-status').textContent())?.split(' of ')[1]);
  for (let i = 1; i < total; i++) await page.keyboard.press('Space');
  await expect(page.locator('.dp-live')).toContainText('The end of the paragraph');
  if (touch) expect(await noSidewaysScroll(page)).toBe(true);
  await page.goto('/#/');
  await expect(page.locator('.world').nth(2).locator('.level-link').nth(3)).toContainText('Optimal');
});
