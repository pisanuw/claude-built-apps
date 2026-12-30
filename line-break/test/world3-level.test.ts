// @vitest-environment jsdom
/**
 * World 3 in jsdom: AC-57 (hyphenation points drawn as marks, break positions by tap, drag and keyboard, announced as
 * "hyphen point in <word>", a line ending there drawn with its hyphen, each penalty term a named amount beside its
 * line), AC-58 (a note for each new term with its number, "Rules of this level") and AC-59 (the reveal, the function's
 * check and "Show how it was found" with each row's fitness class and hyphen state).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { LEVELS, levelById, solutionOf } from '../src/levels';
import { bareWord, dpTable, isHyphenPoint, lineText, linesOf, wordAround } from '../src/core/model';
import { rowsOf, wordInNextRow } from '../src/core/editor';
import { TERM_ORDER, type PenaltyLevel } from '../src/core/penalties';
import { handle } from '../src/server/api';
import { newTerms, numText, stateWords, TERM_NAMES } from '../src/ui/level';
import { all, clickWord, control, FakeApi, FakeStorage, flush, key, live, mount, pointer, rowsOfPage, stubLayout, word, type Page } from './helpers/page';
import { MemoryStore } from './helpers/memory-store';

const L1 = levelById('w3-01')!;
const S1 = L1.scoring as PenaltyLevel;
const SOL1 = solutionOf(L1);
// w3-01's "vul|ner|a|ble": part 5 is "vul", and position 6 (after it) is a hyphenation point.
const VUL = 5;
let page: Page;
afterEach(() => page?.app.destroy());

const setBtn = () => control('Set it');
const editor = () => document.querySelector('.play .editor') as HTMLElement;

describe('AC-57: hyphenation points in the editor', () => {
  it('draws each hyphenation point as a small mark inside its word, and every part as a tap target', () => {
    page = mount('#/level/w3-01');
    expect(editor().classList.contains('penalties')).toBe(true);
    const points = S1.hyphenAt.filter(Boolean).length;
    expect(all('.play .editor .hp')).toHaveLength(points);
    expect(all('.play .editor .w')).toHaveLength(S1.words.length);
    expect(all('.hp').every((m) => m.getAttribute('aria-hidden') === 'true')).toBe(true);
    // The parts of a word are drawn with no space between them, and words with one.
    const txt = rowsOfPage()[0].querySelector('.txt')?.textContent ?? '';
    expect(txt.startsWith('In my younger and more')).toBe(true);
    expect(document.querySelector('.play .editor')?.textContent).toContain('vulnerable');
    expect(S1.words.slice(VUL, VUL + 4)).toEqual(['vul', 'ner', 'a', 'ble']);
    // Unset rows wrap between words only, never at a hyphenation point.
    for (const r of rowsOf(S1, [])) expect(isHyphenPoint(S1, r.words[r.words.length - 1] + 1)).toBe(false);
  });

  it('a tap on the part before a mark ends the line there, drawn with its hyphen counted in the width', () => {
    page = mount('#/level/w3-01');
    clickWord(VUL);
    const lines = linesOf(S1, [VUL + 1]);
    expect(lines[0]).toMatchObject({ hyphen: true, natural: S1.widths.slice(0, VUL + 1).reduce((a, b) => a + b, 0) + VUL * 232 + 393 });
    const row = rowsOfPage()[0];
    expect(row.querySelector('.tail .hy')?.textContent).toBe('-');
    expect(row.querySelector('.tail .end')?.getAttribute('data-k')).toBe(String(VUL + 1));
    expect(live()).toContain('Line 1 now ends with “vul-” (hyphen point in “vulnerable”):');
    expect(document.getElementById('lb-lines')?.textContent).toContain('Line 1: In my younger and more vul- (');
    expect(document.getElementById('lb-lines')?.textContent).toContain('Not yet set: nerable years');
    // A tap on the word's last part ends the line after the whole word, with no hyphen.
    clickWord(VUL);
    clickWord(VUL + 3);
    expect(rowsOfPage()[0].querySelector('.hy')).toBeNull();
    expect(live()).toContain('Line 1 now ends with “vulnerable”:');
  });

  it('the keyboard cursor stops at each part and announces a hyphenation point; Enter breaks there', () => {
    page = mount('#/level/w3-01');
    editor().focus();
    for (let i = 0; i < VUL - 1; i++) key(editor(), 'ArrowRight');
    expect(live()).toBe('more, line 1');
    // Unset, "vulnerable" wraps to the second row (rows wrap between words).
    key(editor(), 'ArrowRight');
    expect(live()).toBe('hyphen point in vulnerable, after “vul-”, line 2');
    key(editor(), 'ArrowRight');
    expect(live()).toBe('hyphen point in vulnerable, after “ner-”, line 2');
    key(editor(), 'ArrowLeft');
    key(editor(), 'Enter');
    expect(live()).toContain('Line 1 now ends with “vul-” (hyphen point in “vulnerable”)');
    expect(rowsOfPage()[0].querySelector('.hy')).not.toBeNull();
    key(editor(), 'ArrowRight');
    expect(live()).toBe('hyphen point in vulnerable, after “ner-”, line 2');
    // Up and Down measure along the row with spaces only between words.
    const rows = rowsOf(S1, [VUL + 1]);
    expect(wordInNextRow(S1, rows, VUL + 1, -1)).toBe(0);
  });

  it('R4.1-3: a hyphen point is announced by its word and part without the punctuation around them', () => {
    // The finding's two: w3-02's "cemetery," and w3-01's "“Whenever".
    for (const [id, part, whole] of [['w3-02', 'ceme-', 'cemetery'], ['w3-01', 'When-', 'Whenever']] as const) {
      page?.app.destroy();
      page = mount(`#/level/${id}`);
      const s = levelById(id)!.scoring as PenaltyLevel;
      const k = s.words.findIndex((_w, i) => isHyphenPoint(s, i + 1) && bareWord(lineText(s, i, i + 1), true) === part);
      expect(k).toBeGreaterThanOrEqual(0);
      editor().focus();
      for (let i = 0; i < k; i++) key(editor(), 'ArrowRight');
      expect(live()).toMatch(new RegExp(`^hyphen point in ${whole}, after “${part}”, line \\d+$`));
      key(editor(), 'Enter');
      expect(live()).toContain(`now ends with “${part}” (hyphen point in “${whole}”)`);
    }
    // The nearest case the old code got right: "vulnerable" has no punctuation and reads as before.
    expect(bareWord(wordAround(S1, VUL))).toBe('vulnerable');
  });

  it('R4.1-3: every hyphen point of every World 3 level is announced with letters only at the ends', () => {
    let points = 0;
    let punctuated = 0;
    for (const l of LEVELS.filter((x) => x.world === 3)) {
      const s = l.scoring as PenaltyLevel;
      for (let i = 0; i < s.words.length; i++) {
        if (!isHyphenPoint(s, i + 1)) continue;
        points++;
        const raw = wordAround(s, i);
        if (raw !== bareWord(raw)) punctuated++;
        expect(bareWord(raw)).toMatch(/^\p{L}(.*\p{L})?$/u);
        expect(bareWord(lineText(s, i, i + 1), true)).toMatch(/^\p{L}.*-$/u);
      }
    }
    expect(points).toBeGreaterThan(200);
    // The words the finding counted (31 hyphenated words carry punctuation) are among them.
    expect(punctuated).toBeGreaterThan(30);
  });

  it('bareWord trims the marks at both ends, keeps inner ones, and keeps a part\'s hyphen', () => {
    expect(bareWord('“Whenever,')).toBe('Whenever');
    expect(bareWord('anyone,”')).toBe('anyone');
    expect(bareWord('don’t.')).toBe('don’t');
    expect(bareWord('Æsop’s')).toBe('Æsop’s');
    expect(bareWord('“When-', true)).toBe('When-');
    expect(bareWord('ceme-', true)).toBe('ceme-');
    expect(bareWord('—')).toBe('—');
    // Linear: a long run of marks costs its length once (no pattern backtracking).
    expect(bareWord(`${'.'.repeat(100_000)}a${'.'.repeat(100_000)}`)).toBe('a');
  });

  it('a marker drags to a hyphenation point, as to a word', () => {
    stubLayout();
    page = mount('#/level/w3-01');
    clickWord(4); // "more": a line ending at a space
    const end = document.querySelector('.play .editor .end') as HTMLElement;
    const target = word(VUL).getBoundingClientRect();
    pointer('pointerdown', end, 0, 0);
    pointer('pointermove', editor(), target.left + 2, target.top + 5);
    pointer('pointerup', editor(), target.left + 2, target.top + 5);
    expect(page.storage.progress().levels['w3-01'].breaks).toEqual([VUL + 1]);
    expect(live()).toContain('now ends with “vul-” (hyphen point in “vulnerable”)');
  });

  it('shows each term as its own named amount beside its line, and the lines add up to the total', () => {
    // w3-05's greedy setting pays the hyphen, two hyphens in a row and uneven neighbours on its second line.
    const L5 = levelById('w3-05')!;
    const sol = solutionOf(L5);
    page = mount('#/level/w3-05');
    for (const k of sol.greedyAnswer) clickWord(k - 1);
    const lines = linesOf(L5.scoring, sol.greedyAnswer);
    const second = rowsOfPage()[1];
    const terms = all('.cost .term', second);
    expect(terms.map((t) => t.dataset.term)).toEqual(['hyphen', 'doubleHyphen', 'fitness']);
    expect(terms.map((t) => t.textContent)).toEqual(['+2,500 hyphen', '+10,000 2 hyphens', '+10,000 uneven']);
    expect(terms.map((t) => t.getAttribute('title'))).toEqual(['hyphen', 'two hyphens in a row', 'uneven neighbours']);
    expect(second.querySelector('.cost .sum')?.textContent).toBe(`= ${numText(lines[1].cost)}`);
    expect(stateWords(lines[1])).toBe(`very loose, badness 196, demerits 42,436, plus hyphen 2,500, plus two hyphens in a row 10,000, plus uneven neighbours 10,000, line total ${numText(lines[1].cost)}`);
    // Every row's last amount is its line's cost; together they make the total shown.
    const shown = rowsOfPage().map((r) => Number((r.querySelector('.cost .sum .n, .cost .c3:last-child .n')?.textContent ?? 'NaN').replace(/,/g, '')));
    expect(shown).toEqual(lines.map((l) => l.cost));
    expect(shown.reduce((a, b) => a + b, 0)).toBe(sol.greedyTotal);
    expect(document.querySelector('.total')?.textContent).toBe(`Total so far: ${numText(sol.greedyTotal)} demerits`);
    expect(setBtn().getAttribute('aria-disabled')).toBe('false');
  });
});

describe('AC-58: notes for new terms, and "Rules of this level"', () => {
  const W3 = LEVELS.filter((l) => l.world === 3);

  it.each([
    ['w3-01', 'New: hyphen.', '50² = 2,500'],
    ['w3-02', 'New: two hyphens in a row.', '10,000'],
    ['w3-03', 'New: hyphen before the last line.', '5,000'],
    ['w3-04', 'New: uneven neighbours.', 'adds 10,000 demerits; the line before the first counts as decent'],
    ['w3-05', 'New: short last line.', 'narrower than a quarter of the column adds 2,500'],
  ])('%s explains its new term with its number', (id, title, number) => {
    page = mount(`#/level/${id}`);
    const note = document.querySelector('.new-term');
    expect(note?.getAttribute('role')).toBe('note');
    expect(note?.textContent).toContain(title);
    expect(note?.textContent).toContain(number);
    expect(all('.new-term p')).toHaveLength(1);
  });

  it('only the level that brings a term in has a note', () => {
    expect(W3.map((l) => newTerms(l))).toEqual([['hyphen'], ['doubleHyphen'], ['finalHyphen'], ['fitness'], ['shortLast'], [], [], [], [], []]);
    page = mount('#/level/w3-06');
    expect(document.querySelector('.new-term')).toBeNull();
    page.app.destroy();
    page = mount('#/level/w2-01');
    expect(document.querySelector('.new-term')).toBeNull();
    expect(document.querySelector('.rules')).toBeNull();
    expect(newTerms(LEVELS[0])).toEqual([]);
  });

  it.each(W3.map((l) => [l.id, l] as const))('%s lists its numbers under "Rules of this level"', (_id, level) => {
    page = mount(`#/level/${level.id}`);
    const s = level.scoring as PenaltyLevel;
    const rules = document.querySelector('details.rules') as HTMLDetailsElement;
    expect(rules.querySelector('summary')?.textContent).toBe('Rules of this level');
    const text = rules.textContent ?? '';
    expect(text).toContain(`Column: ${String(s.width / 1000)} em (${numText(s.width)} units`);
    expect(text).toContain('A space: 232 units; it may stretch by 232 and shrink by 116. A hyphen: 393 units.');
    expect(text).toContain(`Tolerance: ${numText(s.tolerance)}`);
    for (const t of TERM_ORDER) {
      const li = rules.querySelector(`li[data-term="${t}"]`)?.textContent ?? '';
      if (s.terms[t] > 0) expect(li).toContain(numText(t === 'hyphen' ? s.terms[t] * s.terms[t] : s.terms[t]));
      else expect(li).toContain('not in this level.');
    }
    // Still readable after "Set it".
    for (const k of solutionOf(level).greedyAnswer) clickWord(k - 1);
    setBtn().click();
    expect(document.querySelector('details.rules')?.isConnected).toBe(true);
  });

  it('the first level says where the points come from', () => {
    page = mount('#/level/w3-01');
    expect(document.getElementById('howto')?.textContent).toContain('TeX’s, from its US English hyphenation patterns: at least 2 letters before a point and 3 after it');
    expect(document.getElementById('howto')?.textContent).toContain('tap the part of a word before a mark to break the word there, with a hyphen');
    expect(editor().getAttribute('aria-label')).toContain('Left and Right move between words and hyphenation points');
  });
});

describe('AC-59: the reveal, the function and the table on World 3', () => {
  it('reveals in demerits, posts the first answer, and the function scores it the same and refuses a line not allowed', async () => {
    const api = new FakeApi();
    page = mount('#/level/w3-01', new FakeStorage(), api);
    for (const k of SOL1.optimum.answer) clickWord(k - 1);
    setBtn().click();
    await flush();
    expect(document.querySelector('.reveal h2')?.textContent).toContain('Optimal');
    expect(document.querySelector('.verdict')?.textContent).toContain(`You found the best setting: ${numText(SOL1.optimum.total)}. Greedy filling scores ${numText(SOL1.greedyTotal)}. The scores are demerits.`);
    // The settings side by side are drawn with their hyphens and terms.
    expect(all('.reveal .setting .hy').length).toBeGreaterThan(0);
    expect(all('.reveal .setting .term').length).toBeGreaterThan(0);
    expect(api.posts[0]).toMatchObject({ key: L1.key, answer: SOL1.optimum.answer });
    const store = new MemoryStore();
    const res = await handle({ method: 'POST', path: '/api/answers', body: JSON.stringify(api.posts[0]) }, () => store);
    expect(JSON.parse(res.body)).toMatchObject({ recorded: true, score: SOL1.optimum.total, optimum: SOL1.optimum.total, greedy: SOL1.greedyTotal });
    const greedyBody = { ...api.posts[0], answer: SOL1.greedyAnswer, hash: 'f'.repeat(64) };
    expect(JSON.parse((await handle({ method: 'POST', path: '/api/answers', body: JSON.stringify(greedyBody) }, () => store)).body)).toMatchObject({ score: SOL1.greedyTotal, betterThan: 0 });
    // "vul-" alone on a line: badness 10,000 is over the tolerance.
    const loose = { ...api.posts[0], answer: [VUL + 1, VUL + 2], hash: 'e'.repeat(64) };
    expect((await handle({ method: 'POST', path: '/api/answers', body: JSON.stringify(loose) }, () => store)).status).toBe(400);
  });

  function reveal(id = 'w3-04') {
    const level = levelById(id)!;
    page = mount(`#/level/${id}`);
    for (const k of solutionOf(level).optimum.answer) clickWord(k - 1);
    setBtn().click();
    control('Show how it was found').click();
    return level;
  }

  it('lists each reachable position and fitness class with its hyphen state, equal to the scorer', () => {
    const level = reveal();
    const s = level.scoring as PenaltyLevel;
    const t = dpTable(s);
    const rows = all('.dp-table tbody tr');
    expect(all('.dp-table thead th').map((th) => th.textContent)).toEqual(['Position', 'Word', 'Best total', 'On the best path', 'From', 'Fitness', 'Hyphen']);
    expect(rows).toHaveLength(t?.rows.length ?? -1);
    t?.rows.forEach((r, i) => {
      expect([...rows[i].querySelectorAll('td')].map((c) => c.textContent)).toEqual([
        r.position === s.words.length ? `${r.position} (end)` : String(r.position),
        lineText(s, r.position - 1, r.position),
        numText(r.total),
        r.onPath ? '★ yes' : 'no',
        r.from === 0 ? '0 (start)' : `${r.from} (${r.fromFitness})`,
        r.fitness,
        r.hyphen ? 'yes' : 'no',
      ]);
    });
    // A position appears once for each class a line ending there can have.
    expect(new Set(t?.rows.map((r) => r.position)).size).toBeLessThan(t?.rows.length ?? 0);
    expect(t?.rows.some((r) => r.hyphen)).toBe(true);
  });

  it('steps one row at a time, announcing the class and the hyphen, the candidates with their terms', () => {
    const level = reveal();
    const s = level.scoring as PenaltyLevel;
    const t = dpTable(s);
    if (!t) throw new Error('no table');
    control('Step ▶').click();
    expect(document.querySelector('.dp-status')?.textContent).toBe(`Row 1 of ${t.rows.length}`);
    const at = t.rows.findIndex((r) => r.hyphen && r.position < s.words.length && r.candidates.some((c) => c.from > 0));
    for (let i = 0; i < at; i++) control('Step ▶').click();
    const r = t.rows[at];
    expect(document.querySelector('.dp-live')?.textContent).toContain(`Position ${r.position}, after “${lineText(s, r.position - 1, r.position)}”, a ${r.fitness} line ending in a hyphen:`);
    expect(document.querySelector('.dp-table tr.current')?.getAttribute('data-id')).toBe(`${r.position}:${r.fitness}`);
    const items = all('.dp-cands li');
    expect(items).toHaveLength(r.candidates.length);
    expect(items.some((li) => /plus hyphen 2,500/.test(li.textContent ?? ''))).toBe(true);
    const withFrom = r.candidates.findIndex((c) => c.from > 0);
    expect(items[withFrom].textContent).toContain(`(${r.candidates[withFrom].from}, ${r.candidates[withFrom].fromFitness})`);
    expect(all('.dp-text .hp').length).toBe(s.hyphenAt.filter(Boolean).length);
  });

  it('names words and parts as drawn', () => {
    expect(wordAround(S1, VUL)).toBe('vulnerable');
    expect(wordAround(S1, VUL + 3)).toBe('vulnerable');
    expect(wordAround(S1, 0)).toBe('In');
    expect(lineText(S1, 0, VUL + 1)).toBe('In my younger and more vul-');
    expect(lineText(S1, VUL + 1, VUL + 4)).toBe('nerable');
    expect(TERM_NAMES.finalHyphen.short).toBe('final hyphen');
  });
});
