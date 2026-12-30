#!/usr/bin/env node
/**
 * The level compiler (AC-39, AC-55, AC-63). It reads the source texts of World 2 (scripts/levels/world2.json), World 3
 * (scripts/levels/world3.json) and World 4 (scripts/levels/world4.json, the rule's ten paragraphs, compiled as World 3) and the bundled font file, measures every word from the font's glyph advance widths
 * (no kerning, no ligatures: the page draws them the same way, AC-43), and writes the boxes, glue and penalties of each
 * paragraph, all widths integers in font units, to src/levels/compiled/world2.json and world3.json. World 3's words
 * are split at their hyphenation points, found with TeX's US English patterns (scripts/hyphenate.mjs), each point a
 * flagged penalty as wide as the font's hyphen. Nothing in it depends on the time or the machine, so a second run
 * writes the same bytes; CI runs it and fails when a file in the repository differs.
 *
 * It stops, naming the level, for: a character the font lacks, a hyphen or a dash, a word wider than the column, or a
 * source that fails AC-12's dates (first published after 1930, an author or a translator who died after 1955, or a
 * date missing). The font file and the pattern file must be the ones pinned in the sources (their SHA-256), so the
 * widths are the page's and the points are TeX's.
 *
 * Usage: node scripts/compile-levels.mjs            writes the files
 *        node scripts/compile-levels.mjs --check    exits 1 when a file would change
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { create as createFont } from 'fontkit';
import { hyphenate, parsePatterns } from './hyphenate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCES = 'scripts/levels/world2.json';
export const OUTPUT = 'src/levels/compiled/world2.json';
export const SOURCES3 = 'scripts/levels/world3.json';
export const OUTPUT3 = 'src/levels/compiled/world3.json';
/** World 4's ten paragraphs for the rule (AC-63), compiled as World 3. */
export const SOURCES4 = 'scripts/levels/world4.json';
export const OUTPUT4 = 'src/levels/compiled/world4.json';

/** AC-12's dates. */
export const LAST_PUBLISHED = 1930;
export const LAST_DIED = 1955;

/** Hyphens and dashes: none may appear in a word (World 3's hyphens come only from its hyphenation points). */
const DASHES = /[\u002D\u00AD\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/u;

export class CompileError extends Error {}

const name = (level) => `${level.id ?? '(no id)'} “${level.title ?? '(no title)'}”`;
const hex = (cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;

/** AC-12's date rules for one source: the first failure, in words, or null. */
export function dateProblem(source) {
  if (!source || typeof source !== 'object') return 'the source is missing';
  const year = (v) => Number.isInteger(v);
  if (!year(source.published)) return 'the year of first publication is missing';
  if (!year(source.authorDied)) return 'the author’s year of death is missing';
  if (source.translator !== undefined && !year(source.translatorDied)) return 'the translator’s year of death is missing';
  if (source.published > LAST_PUBLISHED) return `it was first published in ${source.published}, after ${LAST_PUBLISHED}`;
  if (source.authorDied > LAST_DIED) return `its author died in ${source.authorDied}, after ${LAST_DIED}`;
  if (source.translator !== undefined && source.translatorDied > LAST_DIED) return `its translator died in ${source.translatorDied}, after ${LAST_DIED}`;
  if (typeof source.author !== 'string' || !source.author || typeof source.work !== 'string' || !source.work) return 'the author or the work is missing';
  return null;
}

/** A word's width: the sum of its glyphs' advance widths, each glyph taken alone (no kerning, no ligature). */
export function wordWidth(font, word, level) {
  let sum = 0;
  for (const ch of word) {
    const cp = ch.codePointAt(0);
    if (!font.hasGlyphForCodePoint(cp)) throw new CompileError(`${name(level)}: the font has no glyph for “${ch}” (${hex(cp)}) in “${word}”.`);
    sum += font.glyphForCodePoint(cp).advanceWidth;
  }
  return sum;
}

/** One level: its checks, then its items. */
export function compileLevel(font, glue, level) {
  if (typeof level.text !== 'string' || !level.text.trim()) throw new CompileError(`${name(level)}: the text is missing.`);
  if (!Number.isInteger(level.width) || level.width <= 0) throw new CompileError(`${name(level)}: the column width must be a whole number of font units.`);
  if (!Number.isInteger(level.tolerance) || level.tolerance < 0) throw new CompileError(`${name(level)}: the tolerance must be a whole number.`);
  const problem = dateProblem(level.source);
  if (problem) throw new CompileError(`${name(level)}: the source fails AC-12’s dates: ${problem}.`);
  const words = level.text.trim().split(/\s+/u);
  const items = [];
  words.forEach((word, i) => {
    if (DASHES.test(word)) throw new CompileError(`${name(level)}: “${word}” holds a hyphen or a dash.`);
    const width = wordWidth(font, word, level);
    if (width > level.width) throw new CompileError(`${name(level)}: “${word}” (${width} units) is wider than the column (${level.width}).`);
    if (i > 0) items.push({ type: 'glue', width: glue.width, stretch: glue.stretch, shrink: glue.shrink });
    items.push({ type: 'box', width, text: word });
  });
  // The paragraph's end: a forced break. The last line's unlimited stretch is the model's rule (section 3).
  items.push({ type: 'penalty', width: 0, penalty: -10000 });
  return {
    id: level.id,
    title: level.title,
    edition: level.edition,
    width: level.width,
    tolerance: level.tolerance,
    text: words.join(' '),
    source: level.source,
    items,
  };
}

/**
 * The glue of every space: the font's space, which may stretch by its own width and shrink by half of it, so that at
 * badness 100 a space is twice or half as wide (D-49; TeX's text fonts stretch by a half and shrink by a third, too
 * little for columns this narrow without hyphens).
 */
export function glueOf(font) {
  const width = font.glyphForCodePoint(0x20).advanceWidth;
  return { width, stretch: width, shrink: Math.floor(width / 2) };
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Compiles the sources with the font file's bytes. Pure apart from its arguments. */
export function compile(sources, fontBytes) {
  const digest = sha256(fontBytes);
  if (digest !== sources.font.sha256) throw new CompileError(`The font file ${sources.font.file} is not the pinned one (SHA-256 ${digest}, pinned ${sources.font.sha256}).`);
  const font = createFont(fontBytes);
  const glue = glueOf(font);
  const ids = new Set();
  const levels = sources.levels.map((level) => {
    if (typeof level.id !== 'string' || !/^w2-(0[1-9]|[1-9][0-9])$/u.test(level.id) || ids.has(level.id)) throw new CompileError(`${name(level)}: the id must be a new w2-01 to w2-99.`);
    ids.add(level.id);
    return compileLevel(font, glue, level);
  });
  return {
    note: 'Written by scripts/compile-levels.mjs from scripts/levels/world2.json. Do not edit by hand.',
    font: { file: sources.font.file, sha256: digest, family: font.familyName, unitsPerEm: font.unitsPerEm },
    glue,
    levels,
  };
}

/** JSON with two-space indents, each item on a line of its own, and a final newline. */
export function serialise(data) {
  const marked = { ...data, levels: data.levels.map((level, i) => ({ ...level, items: `@items:${i}` })) };
  const text = JSON.stringify(marked, null, 2).replace(/"@items:(\d+)"/gu, (_, i) =>
    `[\n${data.levels[Number(i)].items.map((item) => `        ${JSON.stringify(item)}`).join(',\n')}\n      ]`,
  );
  return `${text}\n`;
}

/** Compiles from the repository's files; returns the text that belongs in OUTPUT. */
export function compileRepository(root = ROOT) {
  const sources = JSON.parse(readFileSync(resolve(root, SOURCES), 'utf8'));
  const fontBytes = readFileSync(resolve(root, sources.font.file));
  return serialise(compile(sources, fontBytes));
}

/** The numbers of World 3's five terms (SPEC section 3), each a whole number, 0 when the level does not use it. */
export const TERM_NAMES = ['hyphen', 'doubleHyphen', 'finalHyphen', 'fitness', 'shortLast'];

/**
 * One World 3 level: World 2's checks, then each word split at its hyphenation points. A part is a box; between two
 * words is the glue; between two parts of a word, a flagged penalty as wide as the hyphen, whose value is the level's
 * hyphen penalty.
 */
export function compileLevel3(font, glue, hyphenWidth, dict, level) {
  const terms = level.terms;
  if (!terms || typeof terms !== 'object' || Object.keys(terms).sort().join() !== [...TERM_NAMES].sort().join() || TERM_NAMES.some((t) => !Number.isInteger(terms[t]) || terms[t] < 0))
    throw new CompileError(`${name(level)}: the terms must be ${TERM_NAMES.join(', ')}, each a whole number of 0 or more.`);
  const base = compileLevel(font, glue, level);
  const items = [];
  for (const item of base.items) {
    if (item.type !== 'box') {
      items.push(item);
      continue;
    }
    hyphenate(dict, item.text).forEach((part, i) => {
      if (i > 0) items.push({ type: 'penalty', width: hyphenWidth, penalty: terms.hyphen, flagged: true });
      items.push({ type: 'box', width: wordWidth(font, part, level), text: part });
    });
  }
  const { items: _unused, ...rest } = base;
  return { ...rest, terms: Object.fromEntries(TERM_NAMES.map((t) => [t, terms[t]])), items };
}

/**
 * World 3's sources with the font file's and the pattern file's bytes. Pure apart from its arguments. World 4's
 * paragraphs are compiled the same way (`world` 4: ids w4-01 to w4-99).
 */
export function compileWorld3(sources, fontBytes, patternBytes, world = 3) {
  const digest = sha256(fontBytes);
  if (digest !== sources.font.sha256) throw new CompileError(`The font file ${sources.font.file} is not the pinned one (SHA-256 ${digest}, pinned ${sources.font.sha256}).`);
  const patternDigest = sha256(patternBytes);
  if (patternDigest !== sources.patterns.sha256) throw new CompileError(`The pattern file ${sources.patterns.file} is not the pinned one (SHA-256 ${patternDigest}, pinned ${sources.patterns.sha256}).`);
  const font = createFont(fontBytes);
  if (!font.hasGlyphForCodePoint(0x2d)) throw new CompileError('The font has no hyphen (U+002D).');
  const glue = glueOf(font);
  const hyphenWidth = font.glyphForCodePoint(0x2d).advanceWidth;
  const dict = parsePatterns(Buffer.from(patternBytes).toString('utf8'));
  const ids = new Set();
  const levels = sources.levels.map((level) => {
    if (typeof level.id !== 'string' || !new RegExp(`^w${world}-(0[1-9]|[1-9][0-9])$`, 'u').test(level.id) || ids.has(level.id))
      throw new CompileError(`${name(level)}: the id must be a new w${world}-01 to w${world}-99.`);
    ids.add(level.id);
    return compileLevel3(font, glue, hyphenWidth, dict, level);
  });
  return {
    note: `Written by scripts/compile-levels.mjs from scripts/levels/world${world}.json. Do not edit by hand.`,
    font: { file: sources.font.file, sha256: digest, family: font.familyName, unitsPerEm: font.unitsPerEm },
    patterns: { file: sources.patterns.file, sha256: patternDigest },
    glue,
    hyphen: { text: '-', width: hyphenWidth },
    levels,
  };
}

/** Compiles World 3 from the repository's files; returns the text that belongs in OUTPUT3. */
export function compileRepository3(root = ROOT) {
  const sources = JSON.parse(readFileSync(resolve(root, SOURCES3), 'utf8'));
  const fontBytes = readFileSync(resolve(root, sources.font.file));
  const patternBytes = readFileSync(resolve(root, sources.patterns.file));
  return serialise(compileWorld3(sources, fontBytes, patternBytes));
}

/** Compiles World 4's paragraphs from the repository's files; returns the text that belongs in OUTPUT4. */
export function compileRepository4(root = ROOT) {
  const sources = JSON.parse(readFileSync(resolve(root, SOURCES4), 'utf8'));
  const fontBytes = readFileSync(resolve(root, sources.font.file));
  const patternBytes = readFileSync(resolve(root, sources.patterns.file));
  return serialise(compileWorld3(sources, fontBytes, patternBytes, 4));
}

function main(argv) {
  let texts;
  try {
    texts = [
      [OUTPUT, compileRepository()],
      [OUTPUT3, compileRepository3()],
      [OUTPUT4, compileRepository4()],
    ];
  } catch (e) {
    if (e instanceof CompileError) {
      process.stderr.write(`compile-levels: ${e.message}\n`);
      return 1;
    }
    throw e;
  }
  let code = 0;
  for (const [file, text] of texts) {
    const out = resolve(ROOT, file);
    if (argv.includes('--check')) {
      let old = '';
      try {
        old = readFileSync(out, 'utf8');
      } catch {
        // no file yet: it differs
      }
      if (old !== text) {
        process.stderr.write(`compile-levels: ${file} is not what the sources compile to. Run node scripts/compile-levels.mjs.\n`);
        code = 1;
      } else process.stdout.write(`compile-levels: ${file} is up to date.\n`);
      continue;
    }
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, text);
    process.stdout.write(`compile-levels: wrote ${file}.\n`);
  }
  return code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
