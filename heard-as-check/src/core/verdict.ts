/**
 * The verdict (AC-52 to AC-54) and the "Not covered" list (AC-56). Pure: no DOM.
 *
 * The verdict is one of six fixed sentences. "Fails the reading" means at least
 * one counted fault (not a viewer quirk) of severity error; a warning never
 * fails the reading, and is listed beside the verdict (AC-53). When veraPDF
 * gave no result, the verdict says the validator did not run, whatever else
 * holds (AC-54); otherwise a PDF with no tags is "No tags found". No sentence
 * here says that a file is compliant, conformant or certified (AC-52).
 * DECISIONS.md D-122 (the verdict) and D-124 (Not covered).
 */
import type { Fault, Findings } from './faults';
import { NO_TREE_LANGUAGE } from './faults';
import type { Payload } from './payload';
import { topLanguage } from './transcript';
import { scriptOf, scriptsOfLanguage } from './words';

export const VERDICTS = [
  'Passes the validator, reads as intended',
  'Passes the validator, fails the reading',
  'Fails the validator, reads as intended',
  'Fails the validator and the reading',
  'No tags found',
  'The validator did not run; reading shown',
] as const;
export type Verdict = (typeof VERDICTS)[number];

/** The faults that count: every fault that is not a viewer quirk. */
export const counted = (faults: readonly Fault[] | null): Fault[] => (faults ?? []).filter((f) => !f.quirk);

export function verdictOf(payload: Pick<Payload, 'tagged' | 'verapdf'>, faults: readonly Fault[] | null): Verdict {
  if (!payload.verapdf) return VERDICTS[5];
  if (!payload.tagged) return VERDICTS[4];
  const readingFails = counted(faults).some((f) => f.severity === 'error');
  if (payload.verapdf.compliant) return readingFails ? VERDICTS[1] : VERDICTS[0];
  return readingFails ? VERDICTS[3] : VERDICTS[2];
}

/** The counts a saved run keeps and the verdict line shows (AC-57). */
export function countsOf(faults: readonly Fault[] | null, quirks: number): { errors: number; warnings: number; quirks: number } {
  const c = counted(faults);
  return { errors: c.filter((f) => f.severity === 'error').length, warnings: c.filter((f) => f.severity === 'warning').length, quirks };
}

// ---- Not covered (AC-56) --------------------------------------------------------------

/** What no result covers, in this order (AC-56). */
export const NOT_COVERED_ALWAYS = [
  'Acrobat, Chrome\'s built-in PDF viewer and Firefox\'s own accessibility layer: this reading is pdf.js in Chromium only.',
  'Real screen readers: no NVDA, JAWS or VoiceOver run is made; the transcript is simulated from what the viewer exposes.',
  'Viewer bugs that depend on element size, such as mozilla/pdf.js#22597, where Firefox reports "Table not found" for a table whose elements measure zero size while Chromium still exposes the whole table.',
  'Forms, spoken math and text in images (OCR).',
  'Conformance or certification: this is an evaluation, not a claim about the file.',
] as const;

/** While the job does not read marked-content properties (AC-12 part 3; D-18). */
export const NOT_COVERED_MARKED =
  'ActualText and Lang set on marked content inside the page\'s content (rather than on a structure element) are not read, so a right-to-left run they correct may still get the reversed-rtl warning, and a language they set is not seen.';

/** D-116's limits (as amended, and narrowed by D-126), for a file that holds Hebrew or Arabic text (acceptance/m4.md, conditions at 4512f00 and 347e522). */
export const NOT_COVERED_RTL_WORDS =
  'Word order inside a line that holds Hebrew or Arabic is not compared, since the viewer reorders such text itself; and where such a line is cut into strings otherwise than it is heard, digits or letters exchanged inside one of its words, in any script, are not found.';
/** D-116's limit for a page whose right-to-left lines are drawn as several strings (a word or a glyph per string). */
export const NOT_COVERED_RTL_ORDER =
  'On a page whose Hebrew or Arabic lines are drawn as several strings, a word or a glyph per string, the order of those lines is not compared, and on a line drawn one glyph per string, digits or letters exchanged inside a word, in any script on that line, are not found.';

/** AC-44 with CR-7's words, when the structure tree declares no language at all. */
export const NOT_COVERED_NO_LANGUAGE = NO_TREE_LANGUAGE;
/** When the tree declares a language somewhere, but not over all of the text (acceptance/m4.md, minor note 1). */
export const NOT_COVERED_SOME_LANGUAGE = 'Some text has no language in force in the structure tree, so its script is not compared with a language.';

/** A text whose Lang the engine does not know: its script is not compared (acceptance/m4.md, notes for M5). */
export const NOT_COVERED_UNKNOWN_LANGUAGE = (tags: string[]) =>
  `The script of text in ${tags.length === 1 ? 'the language' : 'the languages'} ${tags.join(', ')} is not compared with ${tags.length === 1 ? 'that language' : 'those languages'}: the check does not know ${tags.length === 1 ? 'its' : 'their'} script.`;

const RTL = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;

/** Whether the file draws Hebrew or Arabic text, and whether it draws any of it in pieces: a string of one word or less. */
export function rtlDrawing(payload: Pick<Payload, 'runs'>): { rtl: boolean; pieces: boolean } {
  let rtl = false;
  for (const r of payload.runs) {
    if (!RTL.test(r.text)) continue;
    rtl = true;
    if (r.text.trim().split(/\s+/).length < 2) return { rtl, pieces: true };
  }
  return { rtl, pieces: false };
}

/** Whether the structure tree declares a language anywhere. */
export function treeDeclaresLanguage(payload: Pick<Payload, 'structTrees'>): boolean {
  for (const sp of payload.structTrees) {
    if (topLanguage(sp.tree)) return true;
    const stack = sp.tree ? [sp.tree] : [];
    while (stack.length) {
      const n = stack.pop()!;
      if (n.lang) return true;
      for (const k of n.k) if (k && (k as { r?: string }).r !== undefined) stack.push(k as typeof n);
    }
  }
  return false;
}

/**
 * The "Not covered" list of one result (AC-56): what no result covers, then
 * what this file's check could not cover. The language sentence says "declares
 * no language" only when the tree declares none (AC-44, CR-7); otherwise it
 * says that some text has none in force.
 */
export function notCoveredOf(payload: Pick<Payload, 'structTrees' | 'runs' | 'tagged'>, findings: Pick<Findings, 'notCovered' | 'intended'> | null, markedContentRead: boolean): string[] {
  const out: string[] = [...NOT_COVERED_ALWAYS];
  if (!markedContentRead) out.push(NOT_COVERED_MARKED);
  if (!payload.tagged || !findings) return out;
  const rtl = rtlDrawing(payload);
  if (rtl.rtl) out.push(NOT_COVERED_RTL_WORDS);
  if (rtl.pieces) out.push(NOT_COVERED_RTL_ORDER);
  for (const n of findings.notCovered) {
    if (n === NO_TREE_LANGUAGE) out.push(treeDeclaresLanguage(payload) ? NOT_COVERED_SOME_LANGUAGE : NOT_COVERED_NO_LANGUAGE);
    else out.push(n);
  }
  // A language the check does not know: the text in it is not compared with a script (AC-44 does not name it).
  const unknown = new Set<string>();
  for (const el of findings.intended.elements) {
    if (el.langInForce && scriptsOfLanguage(el.langInForce) === null && scriptOf(el.stored)) unknown.add(el.langInForce);
  }
  if (unknown.size) out.push(NOT_COVERED_UNKNOWN_LANGUAGE([...unknown].slice(0, 5)));
  return [...new Set(out)];
}
