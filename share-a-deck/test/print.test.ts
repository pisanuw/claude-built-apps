// @vitest-environment jsdom
/** AC-42 and AC-44's rules: the paper's default, twelve cards a page, the type steps, and the fit in `src/ui/fit.ts`. */
import { describe, expect, it } from 'vitest';
import { FIT_STEPS, PAPER, PRINT, defaultPaper, nextSize, pages, regionOf } from '../src/core/print';
import { fitText } from '../src/ui/fit';

describe('AC-42 the paper and the pages', () => {
  it('defaults to Letter for the regions US, CA and MX and to A4 elsewhere', () => {
    for (const l of ['en-US', 'es-US', 'en-CA', 'fr-CA', 'es-MX', 'en', 'en-Latn-US']) expect(defaultPaper(l), l).toBe('letter');
    for (const l of ['en-GB', 'en-AU', 'fr', 'fr-FR', 'de-DE', 'es', 'es-ES', 'pt-BR', 'ja', 'zh-CN', 'ar-EG', 'tr']) expect(defaultPaper(l), l).toBe('a4');
    for (const l of [undefined, null, '', 'not a locale!!', 'x']) expect(defaultPaper(l), String(l)).toBe('a4');
    expect(regionOf('es-MX')).toBe('MX');
    expect(regionOf('en')).toBe('US');
    expect(regionOf('???')).toBeNull();
  });

  it('knows the two papers in millimetres', () => {
    expect(PAPER.a4).toEqual({ label: 'A4', widthMm: 210, heightMm: 297 });
    expect(PAPER.letter).toEqual({ label: 'Letter', widthMm: 215.9, heightMm: 279.4 });
    expect(PRINT.perPage).toBe(PRINT.columns * PRINT.rows);
    expect([PRINT.columns, PRINT.rows]).toEqual([3, 4]);
  });

  it('puts 12 cards on a page: 30 cards make 12, 12 and 6, and 200 make 17 pages', () => {
    const deck = (n: number) => Array.from({ length: n }, (_, i) => i);
    expect(pages(deck(30)).map((p) => p.length)).toEqual([12, 12, 6]);
    expect(pages(deck(200)).length).toBe(17);
    expect(pages(deck(200)).at(-1)!.length).toBe(8);
    expect(pages(deck(12)).map((p) => p.length)).toEqual([12]);
    expect(pages(deck(13)).map((p) => p.length)).toEqual([12, 1]);
    expect(pages(deck(5)).map((p) => p.length)).toEqual([5]);
    expect(pages(deck(0))).toEqual([]);
    expect(pages(deck(200)).flat()).toEqual(deck(200));
  });
});

describe('AC-44 the type shrinks from 28 pt in steps, never below 11 pt', () => {
  it('tries 28, 26, ..., 12, then 11', () => {
    expect(FIT_STEPS).toEqual([28, 26, 24, 22, 20, 18, 16, 14, 12, 11]);
    expect(nextSize(28)).toBe(26);
    expect(nextSize(12)).toBe(11);
    expect(nextSize(11)).toBeNull();
    expect(nextSize(27)).toBeNull();
  });

  /** A word whose box takes a size up to `fits` points (or with breaks, up to `fitsBroken`). */
  const word = (fits: number, fitsBroken = fits) => {
    const e = document.createElement('div');
    const over = () => parseFloat(e.style.fontSize) > (e.classList.contains('break') ? fitsBroken : fits);
    return { e, over };
  };

  it('gives each word the largest step at which it fits, all at once', () => {
    const words = [word(28), word(25), word(13), word(11.5)];
    const reads: number[] = [];
    let pass = 0;
    const over = (e: HTMLElement) => {
      reads.push(pass);
      return words.find((w) => w.e === e)!.over();
    };
    const sizes = fitText(
      words.map((w) => w.e),
      FIT_STEPS,
      'pt',
      (e) => {
        const r = over(e);
        return r;
      },
    );
    pass++;
    expect(words.map((w) => sizes.get(w.e))).toEqual([28, 24, 12, 11]);
    expect(words.map((w) => w.e.style.fontSize)).toEqual(['28pt', '24pt', '12pt', '11pt']);
    expect(words.some((w) => w.e.classList.contains('break'))).toBe(false);
    // One read of every word, then one of each word still too big: at most as many reads as steps for any word.
    expect(reads.length).toBeLessThanOrEqual(4 + 3 + 3 + 3 + 3 + 3 + 3 + 2 + 2 + 1);
  });

  it('a word that fits no step whole breaks, at the largest step that fits once broken; never below the floor', () => {
    const long = word(5, 18);
    const never = word(1, 1);
    const sizes = fitText([long.e, never.e], FIT_STEPS, 'pt', (e) => (e === long.e ? long.over() : never.over()));
    expect(sizes.get(long.e)).toBe(18);
    expect(long.e.classList.contains('break')).toBe(true);
    expect(sizes.get(never.e)).toBe(11);
    expect(never.e.style.fontSize).toBe('11pt');
    expect(never.e.classList.contains('break')).toBe(true);
  });

  it('starts again from the top on a new fit, and does nothing without steps', () => {
    const w = word(30);
    w.e.classList.add('break');
    w.e.style.fontSize = '11pt';
    expect(fitText([w.e], FIT_STEPS, 'pt', w.over).get(w.e)).toBe(28);
    expect(w.e.classList.contains('break')).toBe(false);
    expect(fitText([w.e], [], 'pt').size).toBe(0);
  });

  it('measures with the browser’s scroll sizes by default (nothing overflows in jsdom)', () => {
    const e = document.createElement('div');
    expect(fitText([e], FIT_STEPS, 'pt').get(e)).toBe(28);
  });
});
