/**
 * The print sheet's layout (AC-42, AC-44): pure. Twelve cards a page in 3 columns and 4 rows, on A4 or Letter; the
 * paper's default follows the region of the browser's language (Letter in the US, Canada and Mexico, A4 elsewhere);
 * a word's type starts at 28 pt and shrinks in steps, never below 11 pt, until it fits its card.
 */
export type Paper = 'a4' | 'letter';
export type PrintFormat = 'cards' | 'list';

/** Sizes in millimetres. */
export const PAPER: Record<Paper, { label: string; widthMm: number; heightMm: number }> = {
  a4: { label: 'A4', widthMm: 210, heightMm: 297 },
  letter: { label: 'Letter', widthMm: 215.9, heightMm: 279.4 },
};

export const PRINT = {
  columns: 3,
  rows: 4,
  perPage: 12,
  /** The word's type: the first size tried, and the floor. */
  startPt: 28,
  minPt: 11,
  stepPt: 2,
} as const;

const LETTER_REGIONS = new Set(['US', 'CA', 'MX']);

/** The region of a language tag ("en-US" US, "es-MX" MX, "en" US by its likely region, "fr" FR), or null. */
export function regionOf(locale: string | null | undefined): string | null {
  if (!locale) return null;
  try {
    const l = new Intl.Locale(locale);
    return l.region ?? l.maximize().region ?? null;
  } catch {
    return null;
  }
}

/** AC-42: Letter for the regions US, CA and MX, A4 elsewhere and when the region is unknown. */
export function defaultPaper(locale: string | null | undefined): Paper {
  const r = regionOf(locale);
  return r !== null && LETTER_REGIONS.has(r) ? 'letter' : 'a4';
}

/** The cards in pages of twelve: 30 cards make 12, 12 and 6; 200 make 17 pages. */
export function pages<T>(items: readonly T[], perPage: number = PRINT.perPage): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += perPage) out.push(items.slice(i, i + perPage));
  return out;
}

/** The type sizes tried, largest first: 28, 26, ..., 12, then 11. */
export const FIT_STEPS: readonly number[] = (() => {
  const s: number[] = [];
  for (let pt = PRINT.startPt; pt > PRINT.minPt; pt -= PRINT.stepPt) s.push(pt);
  s.push(PRINT.minPt);
  return s;
})();

/** The next smaller size, or null at the floor. */
export function nextSize(pt: number): number | null {
  const i = FIT_STEPS.indexOf(pt);
  return i >= 0 && i < FIT_STEPS.length - 1 ? FIT_STEPS[i + 1] : null;
}
