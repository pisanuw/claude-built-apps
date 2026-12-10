import type { Issue, Rule } from '../types.js';
import { describeElement, snippetOf, visibleText, isHiddenFromA11y } from '../dom.js';
import { parseColor, contrastRatio, lastValue, styleValue, type Rgb } from '../color.js';

// WCAG 1.4.3 minimums: 4.5:1 for text, 3:1 for large-scale text.
const AA_NORMAL = 4.5;
const AA_LARGE = 3;

// Large-scale text is at least 18pt, or 14pt bold. In CSS px (1pt = 4/3 px)
// that is 24px, or 18.67px bold; 18.66px is the figure usually quoted, and a
// hair of tolerance does no harm here.
const LARGE_PX = 24;
const LARGE_BOLD_PX = 18.66;

// Elements that take their font size (or weight) from their parent unless an
// inline style, a class or an id says otherwise. Every other element (p, div,
// td, small, sub, sup, code, font, h1-h6, th...) may get its size or weight
// from a browser default or a stylesheet the scan cannot read; b and strong
// keep the size but set their own weight.
const SIZE_INHERITING = new Set(['span', 'a', 'b', 'strong', 'em', 'i', 'u', 'mark']);
const WEIGHT_INHERITING = new Set(['span', 'a', 'em', 'i', 'u', 'mark']);

/**
 * WCAG 1.4.3 Contrast (Minimum). Best-effort: we can only see colors set via
 * inline style attributes, since resolving a full stylesheet cascade requires
 * a real browser. We walk text-bearing elements that set an inline color and
 * find the nearest ancestor inline background to compare against, defaulting
 * to white. See ASSUMPTIONS.md for why this is intentionally limited.
 *
 * The threshold follows the text size only when the scan knows the size of
 * all the element's text (textSize): large-scale text gets 3:1, other text
 * 4.5:1. When the size or the weight could come from a stylesheet or a
 * browser default, which the scan cannot read, 4.5:1 applies, and a ratio of
 * 3:1 or more says it passes if the text is large (or bold).
 */
export const contrastRule: Rule = {
  id: 'contrast',
  title: 'Low color contrast (inline styles)',
  wcagCriterion: '1.4.3 Contrast (Minimum)',
  wcagLevel: 'AA',
  defaultSeverity: 'serious',
  profiles: ['low-vision', 'color-blindness'],

  evaluate(doc: Document): Issue[] {
    const issues: Issue[] = [];
    const elements = Array.from(doc.querySelectorAll('[style]'));

    for (const el of elements) {
      const fg = checkedColor(el);
      if (!fg) continue;
      // Only meaningful if the element actually renders text.
      if (!visibleText(el)) continue;

      const bg = resolveBackground(el);
      const ratio = contrastRatio(fg, bg);
      const size = textSize(el);
      const minimum = size === 'large' ? AA_LARGE : AA_NORMAL;
      if (ratio >= minimum) continue;

      const shown = ratio.toFixed(2);
      let impact: string;
      if (size === 'large') {
        impact = `Text contrast is about ${shown}:1, below the 3:1 minimum for large text. Low-vision and color-blind readers may not be able to read it.`;
      } else if (size === 'normal') {
        impact = `Text contrast is about ${shown}:1, below the 4.5:1 minimum for text of this size. Low-vision and color-blind readers may not be able to read it.`;
      } else {
        impact = `Text contrast is about ${shown}:1, below the 4.5:1 minimum. Low-vision and color-blind readers may not be able to read it.`;
        if (ratio >= AA_LARGE) {
          impact +=
            size === 'unknown-weight'
              ? ' If this text is bold (headings and table headers are by default), the minimum is 3:1 and it passes; its weight is not set inline, so this scan cannot tell.'
              : ' If this text is large (at least 24px, or 18.66px bold), the minimum is 3:1 and it passes; its size is not set inline, so this scan cannot tell.';
        }
      }

      issues.push({
        ruleId: this.id,
        title: this.title,
        severity: this.defaultSeverity,
        wcagCriterion: this.wcagCriterion,
        wcagLevel: this.wcagLevel,
        profiles: this.profiles,
        impact,
        selector: describeElement(el),
        snippet: snippetOf(el),
        suggestedFix: `Increase contrast to at least ${minimum}:1. Darken the text or lighten the background; ${shown}:1 is currently failing.`,
      });
    }
    return issues;
  },
};

export type TextSize = 'large' | 'normal' | 'unknown-size' | 'unknown-weight';

/** Font size in px (null: unknown) and weight (null: unknown) of a run of text. */
interface Font {
  px: number | null;
  bold: boolean | null;
}

/**
 * Whether all of the element's text is large-scale, from inline styles only.
 *
 * - The element's own font: the nearest inline font-size (px or pt) on the
 *   element or an ancestor, reached only through elements that inherit their
 *   size (SIZE_INHERITING, with no class or id). The `font` shorthand, a unit
 *   other than px or pt, or any other element on the way makes the size
 *   unknown. The weight is found the same way from inline font-weight; a
 *   weight that comes only from the tag (h1-h6, th, b, strong) is unknown.
 * - Its text: every text run inside it, except inside descendants that set
 *   their own inline color (those are checked on their own). A descendant
 *   with another inline size, or one that may be sized by a stylesheet or a
 *   default (small, sub, sup, font, code, a class...), changes the answer.
 *
 * 'large' only when every run is large; 'normal' when some run is known not
 * to be; otherwise 'unknown-size' or 'unknown-weight' (the threshold is then
 * 4.5:1, with a note).
 */
export function textSize(el: Element): TextSize {
  const own: Font = { px: walkUp(el, sizeOf), bold: walkUp(el, weightOf) };
  const results = new Set<TextSize>();
  classifyRuns(el, own, results);
  if (results.size === 0) results.add(classify(own));
  for (const r of ['normal', 'unknown-size', 'unknown-weight'] as const) if (results.has(r)) return r;
  return 'large';
}

function classify(f: Font): TextSize {
  if (f.px === null) return 'unknown-size';
  if (f.px >= LARGE_PX) return 'large';
  if (f.px < LARGE_BOLD_PX) return 'normal';
  if (f.bold === null) return 'unknown-weight';
  return f.bold ? 'large' : 'normal';
}

function classifyRuns(el: Element, font: Font, out: Set<TextSize>): void {
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3 /* TEXT_NODE */) {
      if ((node.textContent ?? '').trim()) out.add(classify(font));
      continue;
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) continue;
    const child = node as Element;
    // A descendant that this rule checks on its own (its colour reads to a
    // value) is left out. Any other descendant's text counts here, even with
    // a colour declaration: inherit, currentColor or an unreadable colour, or
    // an aria-hidden child, would otherwise be checked by nobody.
    if (checkedColor(child)) continue;
    const px = sizeOf(child);
    const bold = weightOf(child);
    classifyRuns(child, { px: px === INHERIT ? font.px : px, bold: bold === INHERIT ? font.bold : bold }, out);
  }
}

const INHERIT = Symbol('inherit');
type Step<T> = T | null | typeof INHERIT;

/** Walk from the element up while each step says "inherit"; the first other answer wins. */
function walkUp<T>(el: Element, step: (node: Element) => Step<T>): T | null {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const r = step(node);
    if (r !== INHERIT) return r;
  }
  return null;
}

function inherits(node: Element, tags: Set<string>): boolean {
  return tags.has(node.tagName.toLowerCase()) && !node.hasAttribute('class') && !node.hasAttribute('id');
}

/** This element's font size in px, null when unknown, INHERIT when it takes its parent's. */
function sizeOf(node: Element): Step<number> {
  const style = node.getAttribute('style') ?? '';
  if (lastValue(style, 'font')) return null; // the shorthand: not parsed
  const raw = lastValue(style, 'font-size');
  if (raw) {
    const m = clean(raw).match(/^(\d+(?:\.\d+)?|\.\d+)(px|pt)$/);
    if (!m) return null; // set, but in a unit we cannot resolve
    const value = Number(m[1]);
    return m[2] === 'pt' ? (value * 4) / 3 : value;
  }
  return inherits(node, SIZE_INHERITING) ? INHERIT : null;
}

/** This element's boldness, null when unknown, INHERIT when it takes its parent's. */
function weightOf(node: Element): Step<boolean> {
  const style = node.getAttribute('style') ?? '';
  if (lastValue(style, 'font')) return null;
  const raw = lastValue(style, 'font-weight');
  if (raw) {
    const w = clean(raw);
    if (w === 'bold' || w === 'bolder') return true;
    const n = Number(w);
    return Number.isFinite(n) && n >= 700;
  }
  return inherits(node, WEIGHT_INHERITING) ? INHERIT : null;
}

/**
 * The text colour this rule checks an element for: its inline colour, read
 * as the browser does (the last declaration), when it reads to a value and
 * the element is not hidden from assistive technology. Null when the rule
 * does not check the element on its own.
 */
function checkedColor(el: Element): Rgb | null {
  if (isHiddenFromA11y(el)) return null;
  return parseColor(lastValue(el.getAttribute('style') ?? '', 'color')?.replace(/!\s*important\s*$/i, ''));
}

/** A declaration value, lowercased, without `!important`. */
function clean(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/!\s*important\s*$/, '')
    .trim();
}

/** Nearest inline background-color up the tree, defaulting to white. */
function resolveBackground(el: Element): { r: number; g: number; b: number } {
  let node: Element | null = el;
  while (node) {
    const style = node.getAttribute('style');
    if (style) {
      const bg = parseColor(styleValue(style, 'background-color') ?? styleValue(style, 'background'));
      if (bg) return bg;
    }
    node = node.parentElement;
  }
  return { r: 255, g: 255, b: 255 };
}
