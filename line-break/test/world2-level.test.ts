// @vitest-environment jsdom
/**
 * World 2 in jsdom: AC-44 (each line's badness and gauge, its state in words in text and in the live region, "Set it"
 * with the tolerance rule, the first level's explanation), AC-45 (the reveal, the histogram, the mark and
 * `/api/answers` with demerits as the score) and AC-46/AC-47 ("Show how it was found", "Step" and "Back").
 */
import { afterEach, describe, expect, it } from 'vitest';
import { LEVELS, solutionOf } from '../src/levels';
import { dpTable, lineOf, linesOf } from '../src/core/model';
import { lineOf as badLine } from '../src/core/badness';
import type { BadnessLevel } from '../src/core/badness';
import { handle } from '../src/server/api';
import { gaugeOf, numText, spaceAdjust, stateWords } from '../src/ui/level';
import { all, clickWord, control, FakeApi, FakeStorage, flush, live, mount, rowsOfPage, type Page } from './helpers/page';
import { MemoryStore } from './helpers/memory-store';

const W1 = LEVELS[8];
const B1 = W1.scoring as BadnessLevel;
const SOL = solutionOf(W1);
let page: Page;
afterEach(() => page?.app.destroy());

const reason = () => document.getElementById('lb-reason')?.textContent ?? '';
const setBtn = () => control('Set it');

describe('AC-44: a World 2 level in progress', () => {
  it('explains stretch, shrink, badness and demerits with the formula on the first World 2 level', () => {
    page = mount('#/level/w2-01');
    const howto = document.getElementById('howto')?.textContent ?? '';
    for (const s of ['Stretch and shrink', 'stretch by 232', 'shrink by 116', 'Badness = 100 × |r|³', 'at most 10,000', 'tolerance, 200 here', 'too loose', 'overfull', 'Demerits = (10 + badness)²', 'Lowest total of demerits wins'])
      expect(howto).toContain(s);
    expect(document.querySelector('.play .editor')?.classList.contains('serif')).toBe(true);
    expect(document.querySelector('.play .editor')?.getAttribute('aria-label')).toContain('column 22.55 em wide');
  });

  it('gives later levels the formula in short and their own tolerance', () => {
    page = mount('#/level/w2-02');
    const howto = document.getElementById('howto')?.textContent ?? '';
    expect(howto).toContain('Badness = 100 × r³');
    expect(howto).toContain('tolerance is 1,500');
    expect(howto).not.toContain('Stretch and shrink.');
  });

  it('shows each set line’s badness and a gauge with the tolerance marked, and says its state in text and in the live region', () => {
    page = mount('#/level/w2-01');
    const k = SOL.optimum.answer[0];
    clickWord(k - 1);
    const line = badLine(B1, 0, k, 0);
    const row = rowsOfPage()[0];
    expect(row.querySelector('.gauge')).not.toBeNull();
    expect(row.querySelectorAll('.gauge .tol')).toHaveLength(2);
    expect(row.querySelector('.cost')?.textContent).toBe(`b ${line.badness}`);
    const words = stateWords(line);
    expect(words).toMatch(new RegExp(`^(decent|tight|loose|very loose), badness ${line.badness}, demerits `));
    expect(live()).toContain(`Line 1 now ends with “${B1.words[k - 1]}”: ${words}.`);
    expect(document.getElementById('lb-lines')?.textContent).toContain(words);
    // The spaces are stretched or shrunk by the line's ratio (AC-43's drawing).
    const adjust = spaceAdjust(B1, line);
    expect((row.querySelector('.txt') as HTMLElement).style.wordSpacing).toBe(`${(adjust / 1000).toFixed(5)}em`);
  });

  it('groups a badness of 1,000 or more by thousands, in words and in the margin (R2.1-4)', () => {
    // w2-02's greedy setting: its first line is very loose, badness 1,399, within the tolerance of 1,500.
    page = mount('#/level/w2-02');
    clickWord(6);
    const row = rowsOfPage()[0];
    expect(row.querySelector('.cost')?.textContent).toBe('b 1,399');
    expect(live()).toContain('very loose, badness 1,399, demerits ');
    expect(document.getElementById('lb-lines')?.textContent).toContain('badness 1,399');
    const glue = { width: 10, stretch: 35, shrink: 5 };
    const l = { model: 'badness' as const, width: 116, words: ['a', 'b', 'c'], widths: [40, 40, 5], glue, tolerance: 200, unitsPerEm: 1000 };
    // The last line's words are grouped too (its badness stays at most 100, since a space shrinks by r ≥ −1).
    expect(stateWords({ ...lineOf(l, 2, 3, 1), badness: 1234 } as never)).toBe('the last line, badness 1,234, demerits 100');
  });

  it('writes "loose, badness 41" for a loose line, as the spec’s example', () => {
    const glue = { width: 10, stretch: 35, shrink: 5 };
    const l = { model: 'badness' as const, width: 116, words: ['a', 'b', 'c'], widths: [40, 40, 5], glue, tolerance: 200, unitsPerEm: 1000 };
    // r = 26 / 35 = 0.743: 100 x 0.4099 = 40.99, rounded 41
    expect(stateWords(lineOf(l, 0, 2, 0))).toBe('loose, badness 41, demerits 2,601');
    expect(stateWords(lineOf({ ...l, width: 80 }, 0, 2, 0))).toBe('overfull');
    expect(stateWords(lineOf({ ...l, tolerance: 40 }, 0, 2, 0))).toBe('too loose, badness 41');
    expect(stateWords(lineOf({ ...l, width: 86, tolerance: 40 }, 0, 2, 0))).toBe('too tight, badness 51');
    expect(stateWords(lineOf(l, 2, 3, 1))).toBe('the last line, badness 0, demerits 100');
  });

  it('marks a too-loose line, keeps "Set it" off with the reason, and announces it', () => {
    page = mount('#/level/w2-01');
    clickWord(0); // "It" alone: no space to stretch, badness 10,000
    expect(live()).toContain('Line 1 now ends with “It”: too loose, badness 10,000.');
    expect(rowsOfPage()[0].classList.contains('row-bad')).toBe(true);
    expect(rowsOfPage()[0].querySelector('.cost')?.textContent).toContain('too loose');
    expect(setBtn().getAttribute('aria-disabled')).toBe('true');
    expect(reason()).toBe('Line 1 is too loose: badness 10,000 is over the tolerance.');
    expect(document.querySelector('.total')?.textContent).toContain('(a line is not allowed)');
  });

  it('marks an overfull line and hatches the words past the edge', () => {
    page = mount('#/level/w2-01');
    let k = 1;
    while (lineOf(B1, 0, k, 0).state !== 'over') k++;
    clickWord(k - 1);
    const row = rowsOfPage()[0];
    expect(row.classList.contains('row-over')).toBe(true);
    expect(row.querySelector('.cost')?.textContent).toContain('overfull');
    expect(row.querySelectorAll('.w.past').length).toBeGreaterThan(0);
    expect(reason()).toBe('Line 1 is overfull: even with its spaces shrunk all the way it crosses the edge.');
    expect(live()).toContain(': overfull.');
  });

  it('enables "Set it" for an allowed setting and totals the demerits', () => {
    page = mount('#/level/w2-01');
    for (const k of SOL.greedyAnswer) clickWord(k - 1);
    expect(setBtn().getAttribute('aria-disabled')).toBe('false');
    expect(document.querySelector('.total')?.textContent).toBe(`Total so far: ${numText(SOL.greedyTotal)} demerits`);
  });

  it('places the gauge from overfull to too loose, the tolerance marked on both sides', () => {
    const g = gaugeOf(B1, 0);
    expect(g.at).toBe(0.5);
    expect(g.tight).toBeCloseTo(0.05);
    expect(g.loose).toBeCloseTo(0.9);
    expect(gaugeOf(B1, 99).at).toBeCloseTo(1);
    expect(gaugeOf(B1, -5).at).toBeCloseTo(0.05);
    expect(gaugeOf({ ...B1, tolerance: 50 }, 0).tight).toBeGreaterThan(0.05);
  });
});

describe('AC-45: the reveal, the histogram and /api/answers on World 2', () => {
  it('reveals with demerits as the score, posts the first answer, and the function scores it the same', async () => {
    const api = new FakeApi();
    page = mount('#/level/w2-01', new FakeStorage(), api);
    for (const k of SOL.optimum.answer) clickWord(k - 1);
    setBtn().click();
    await flush();
    expect(document.querySelector('.reveal h2')?.textContent).toContain('Optimal');
    expect(document.querySelector('.verdict')?.textContent).toContain(`You found the best setting: ${numText(SOL.optimum.total)}. Greedy filling scores ${numText(SOL.greedyTotal)}. The scores are demerits.`);
    expect(all('figure figcaption').map((f) => f.textContent)).toEqual([`Your settingTotal ${numText(SOL.optimum.total)}`, `The best settingTotal ${numText(SOL.optimum.total)}`]);
    expect(api.posts).toHaveLength(1);
    expect(api.posts[0]).toMatchObject({ key: W1.key, answer: SOL.optimum.answer });
    expect(page.storage.progress().levels['w2-01'].best).toEqual({ key: W1.key, answer: SOL.optimum.answer, total: SOL.optimum.total, moves: 4 });
    // The function, on the same body, records and scores it in demerits.
    const store = new MemoryStore();
    const res = await handle({ method: 'POST', path: '/api/answers', body: JSON.stringify(api.posts[0]) }, () => store);
    const body = JSON.parse(res.body);
    expect(body).toMatchObject({ recorded: true, score: SOL.optimum.total, optimum: SOL.optimum.total, greedy: SOL.greedyTotal });
    const greedyBody = { ...api.posts[0], answer: SOL.greedyAnswer, hash: 'f'.repeat(64) };
    expect(JSON.parse((await handle({ method: 'POST', path: '/api/answers', body: JSON.stringify(greedyBody) }, () => store)).body)).toMatchObject({ score: SOL.greedyTotal, betterThan: 0 });
    // A setting with a too-loose line is refused as not allowed.
    const loose = { ...api.posts[0], answer: [1], hash: 'e'.repeat(64) };
    expect((await handle({ method: 'POST', path: '/api/answers', body: JSON.stringify(loose) }, () => store)).status).toBe(400);
  });
});

describe('AC-46, AC-47: "Show how it was found"', () => {
  function reveal(hash = '#/level/w2-01', answer: readonly number[] = SOL.optimum.answer) {
    page = mount(hash);
    for (const k of answer) clickWord(k - 1);
    setBtn().click();
    control('Show how it was found').click();
  }

  it('lists each reachable position with its word, best total, from and path, equal to the scorer', () => {
    reveal();
    const t = dpTable(B1);
    const rows = all('.dp-table tbody tr');
    expect(rows).toHaveLength(t?.rows.length ?? -1);
    t?.rows.forEach((r, i) => {
      const cells = [...rows[i].querySelectorAll('td')].map((c) => c.textContent);
      expect(cells).toEqual([
        r.position === B1.words.length ? `${r.position} (end)` : String(r.position),
        B1.words[r.position - 1],
        numText(r.total),
        r.from === 0 ? '0 (start)' : String(r.from),
        r.onPath ? '★ yes' : 'no',
      ]);
    });
    expect(document.querySelector('.dp-path')?.textContent).toContain(`total ${numText(SOL.optimum.total)}`);
    expect(control('Hide how it was found').getAttribute('aria-expanded')).toBe('true');
  });

  it('steps one position at a time: the candidate lines with their costs, the best marked, the line highlighted, announced', () => {
    reveal();
    const t = dpTable(B1);
    if (!t) throw new Error('no table');
    expect(control('◀ Back').hasAttribute('disabled')).toBe(true);
    control('Step ▶').click();
    const r = t.rows[0];
    expect(document.querySelector('.dp-status')?.textContent).toBe(`Position 1 of ${t.rows.length}`);
    expect(all('.dp-cands li')).toHaveLength(r.candidates.length);
    expect(all('.dp-cands li.best')).toHaveLength(1);
    expect(document.querySelector('.dp-cands li.best')?.textContent).toContain(`cost ${numText(r.candidates.find((c) => c.best)?.line.cost ?? -1)}`);
    expect(all('.dp-text .dw.hl').map((w) => Number(w.dataset.i))).toEqual(Array.from({ length: r.position - r.from }, (_, i) => r.from + i));
    expect(document.querySelector('.dp-live')?.getAttribute('aria-live')).toBe('polite');
    expect(document.querySelector('.dp-live')?.textContent).toContain(`Position ${r.position}, after “${B1.words[r.position - 1]}”`);
    expect(document.querySelector('.dp-table tr.current')?.getAttribute('aria-current')).toBe('true');
    for (let i = 1; i < t.rows.length; i++) control('Step ▶').click();
    expect(control('Step ▶').hasAttribute('disabled')).toBe(true);
    expect(document.querySelector('.dp-live')?.textContent).toMatch(/^The end of the paragraph: .*, on the best path\.$/);
    control('◀ Back').click();
    expect(document.querySelector('.dp-status')?.textContent).toBe(`Position ${t.rows.length - 1} of ${t.rows.length}`);
    expect(document.querySelector('.dp-box')?.getAttribute('tabindex')).toBe('0');
    control('Hide how it was found').click();
    expect((document.querySelector('.dp-body') as HTMLElement).hidden).toBe(true);
  });

  it('moves the focus to the table, not to the page, when Step or Back disables itself; a held Enter then stops (R2.1-2)', () => {
    reveal();
    const t = dpTable(B1);
    if (!t) throw new Error('no table');
    const step = control('Step ▶');
    step.focus();
    // A held Enter: the focused element is pressed again and again, as a key's repeat does.
    for (let i = 0; i < t.rows.length + 5; i++) (document.activeElement as HTMLElement).click();
    expect(step.hasAttribute('disabled')).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('.dp-box'));
    expect(document.querySelector('.dp-status')?.textContent).toBe(`Position ${t.rows.length} of ${t.rows.length}`);
    const back = control('◀ Back');
    back.focus();
    for (let i = 0; i < t.rows.length + 5; i++) (document.activeElement as HTMLElement).click();
    expect(back.hasAttribute('disabled')).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('.dp-box'));
    expect(document.querySelector('.dp-status')?.textContent).toBe(`Position 1 of ${t.rows.length}`);
    // A button that stays usable keeps the focus.
    control('Step ▶').focus();
    control('Step ▶').click();
    expect(document.activeElement).toBe(control('Step ▶'));
  });

  it('works on a World 1 level too, with its costs', () => {
    const l = LEVELS[0];
    const s = solutionOf(l);
    reveal('#/level/w1-01', s.greedyAnswer);
    control('Step ▶').click();
    expect(all('.dp-table tbody tr').length).toBe(dpTable(l.scoring)?.rows.length);
    expect(document.querySelector('.dp-path')?.textContent).toContain(`total ${s.optimum.total}`);
    const lines = linesOf(l.scoring, s.optimum.answer);
    expect(lines.length).toBeGreaterThan(1);
  });
});
