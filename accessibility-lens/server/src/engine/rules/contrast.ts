import type { Issue, Rule } from '../types.js';
import { describeElement, snippetOf, visibleText, isHiddenFromA11y } from '../dom.js';
import { parseColor, contrastRatio, styleValue } from '../color.js';

// WCAG 1.4.3 minimums: 4.5:1 for text, 3:1 for large-scale text.
const AA_NORMAL = 4.5;
const AA_LARGE = 3;

// Large-scale text is at least 18pt, or 14pt bold. In CSS px (1pt = 4/3 px)
// that is 24px, or 18.67px bold; 18.66px is the figure usually quoted, and a
// hair of tolerance does no harm here.
const LARGE_PX = 24;
const LARGE_BOLD_PX = 18.66;

// Elements a browser renders bold by default.
const BOLD_TAGS = new Set(['b', 'strong', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'th']);

/**
 * WCAG 1.4.3 Contrast (Minimum). Best-effort: we can only see colors set via
 * inline style attributes, since resolving a full stylesheet cascade requires
 * a real browser. We walk text-bearing elements that set an inline color and
 * find the nearest ancestor inline background to compare against, defaulting
 * to white. See ASSUMPTIONS.md for why this is intentionally limited.
 *
 * The threshold follows the text size when the scan can see it: an inline
 * font-size in px or pt on the element or an ancestor. Large-scale text gets
 * 3:1, other text 4.5:1. When no inline size is set (it comes from a
 * stylesheet or the browser default, which the scan cannot read), 4.5:1
 * applies, and a ratio of 3:1 or more says it passes if the text is large.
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
      if (isHiddenFromA11y(el)) continue;
      const style = el.getAttribute('style') ?? '';
      const fgRaw = styleValue(style, 'color');
      if (!fgRaw) continue;
      const fg = parseColor(fgRaw);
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
            ' If this text is large (at least 24px, or 18.66px bold), the minimum is 3:1 and it passes; its size is not set inline, so this scan cannot tell.';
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

/**
 * Whether the element's text is large-scale, from inline styles only:
 * 'large' or 'normal' when an inline font-size in px or pt is found on the
 * element or an ancestor, 'unknown' otherwise (relative units such as em,
 * rem and %, keywords, and the `font` shorthand count as unknown).
 */
export function textSize(el: Element): 'large' | 'normal' | 'unknown' {
  const px = inlineFontSizePx(el);
  if (px === null) return 'unknown';
  if (px >= LARGE_PX) return 'large';
  if (px >= LARGE_BOLD_PX && isBold(el)) return 'large';
  return 'normal';
}

function inlineFontSizePx(el: Element): number | null {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const raw = styleValue(node.getAttribute('style') ?? '', 'font-size');
    if (!raw) continue;
    const m = clean(raw).match(/^(\d+(?:\.\d+)?|\.\d+)(px|pt)$/);
    if (!m) return null; // set, but in a unit we cannot resolve
    const value = Number(m[1]);
    return m[2] === 'pt' ? (value * 4) / 3 : value;
  }
  return null;
}

/**
 * Bold when the nearest inline font-weight says so (700 or more, bold,
 * bolder); with no inline font-weight, when the element or an ancestor is a
 * tag browsers render bold by default (b, strong, h1-h6, th).
 */
function isBold(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const raw = styleValue(node.getAttribute('style') ?? '', 'font-weight');
    if (!raw) continue;
    const w = clean(raw);
    if (w === 'bold' || w === 'bolder') return true;
    const n = Number(w);
    return Number.isFinite(n) && n >= 700;
  }
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (BOLD_TAGS.has(node.tagName.toLowerCase())) return true;
  }
  return false;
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
