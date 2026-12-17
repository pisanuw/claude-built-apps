/**
 * Bounds on the work one scan does, so the time and the size of the answer
 * grow with the size of the page and not faster (README, "Limits").
 *
 * - MAX_DEPTH: how deep elements may nest. Chromium's HTML parser stops
 *   nesting at 512 levels too, and the public pages we measured were at most
 *   26 levels deep. It keeps every walk (contrast, names, reading order)
 *   short enough for the stack.
 * - MAX_ELEMENTS and MAX_DEPTH_SUM: both the parser and jsdom spend time on
 *   each element in proportion to its depth, so a page is read up to 60,000
 *   elements, or until the depths of its elements add up to 1,500,000. The
 *   largest public page we measured had 3,828 elements (depth sum about
 *   60,000).
 * - NAME_MAX: names and label texts are cut to this many characters. Every
 *   check on a name only asks whether it is empty or one of a few generic
 *   phrases, so cutting a long name never changes a finding.
 * - MAX_REF_IDS: at most this many ids of an aria-labelledby are read.
 * - ID_MAX: an id or class quoted in a finding is cut to this many characters.
 *
 * A page past the first three limits is read up to the element where it
 * crossed one, and the report carries a note saying so (cutNote).
 */
import { parse, defaultTreeAdapter, type DefaultTreeAdapterMap, type TreeAdapter } from 'parse5';

export const MAX_DEPTH = 512;
export const MAX_ELEMENTS = 60_000;
export const MAX_DEPTH_SUM = 1_500_000;
export const NAME_MAX = 500;
export const MAX_REF_IDS = 16;
export const ID_MAX = 200;

/** Cut a string to `max` characters, ending with an ellipsis when it was cut. */
export function cut(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}\u2026`;
}

export interface PageLimits {
  maxDepth: number;
  maxElements: number;
  maxDepthSum: number;
}

export const PAGE_LIMITS: PageLimits = {
  maxDepth: MAX_DEPTH,
  maxElements: MAX_ELEMENTS,
  maxDepthSum: MAX_DEPTH_SUM,
};

export type CutReason = 'depth' | 'size';

export interface PageCut {
  /** The HTML to analyze: the page itself, or the part of it before the cut. */
  html: string;
  /** Why the page was cut, or null when it is within the limits. */
  reason: CutReason | null;
  /** Length of the page's HTML, in characters. */
  total: number;
}

type P5Node = DefaultTreeAdapterMap['node'];
type P5Map = DefaultTreeAdapterMap;

/** Thrown inside the parser to stop it at the first element past a limit. */
class LimitReached {
  constructor(
    readonly reason: CutReason,
    readonly offset: number,
  ) {}
}

/**
 * Parse with parse5 (the parser jsdom uses, with jsdom's settings) and stop
 * at the first element that crosses a limit. Returns null when the whole
 * page is within the limits.
 */
function findLimit(html: string, limits: PageLimits): LimitReached | null {
  const depths = new WeakMap<P5Node, number>();
  let elements = 0;
  let depthSum = 0;
  // Elements the parser makes up (an implied <body>) have no location; the
  // last known start offset stands in for them.
  let lastOffset = 0;

  const place = (parent: P5Node, child: P5Node): void => {
    if (!('tagName' in child)) return;
    const depth = (depths.get(parent) ?? 0) + 1;
    depths.set(child, depth);
    lastOffset = child.sourceCodeLocation?.startOffset ?? lastOffset;
    elements++;
    depthSum += depth;
    if (depth > limits.maxDepth) throw new LimitReached('depth', lastOffset);
    if (elements > limits.maxElements || depthSum > limits.maxDepthSum) {
      throw new LimitReached('size', lastOffset);
    }
  };

  const adapter: TreeAdapter<P5Map> = {
    ...defaultTreeAdapter,
    appendChild(parent, child) {
      place(parent, child);
      defaultTreeAdapter.appendChild(parent, child);
    },
    insertBefore(parent, child, reference) {
      place(parent, child);
      defaultTreeAdapter.insertBefore(parent, child, reference);
    },
    setTemplateContent(template, content) {
      // A template's content is read as its children, as jsdom builds them.
      depths.set(content, depths.get(template) ?? 0);
      defaultTreeAdapter.setTemplateContent(template, content);
    },
  };

  try {
    parse(html, { scriptingEnabled: false, sourceCodeLocationInfo: true, treeAdapter: adapter });
    return null;
  } catch (err) {
    if (err instanceof LimitReached) return err;
    throw err;
  }
}

/**
 * Apply the page limits before the page becomes a DOM.
 *
 * Building a deeply nested page costs time quadratic in its depth before any
 * rule runs (8,000 nested divs: 13 s in jsdom; 350,000 never finished). So
 * the page is first read with parse5 alone, which stops at the first element
 * past a limit, while the work is still small. A page within the limits is
 * used unchanged, so it gives exactly the findings it gave before. A page
 * past one is cut just before that element's start tag; the cut is checked
 * again, since the parser can make up elements from earlier tags.
 */
export function cutPage(html: string, limits: PageLimits = PAGE_LIMITS): PageCut {
  let text = html;
  let reason: CutReason | null = null;
  for (let pass = 0, hit = findLimit(text, limits); hit; pass++, hit = findLimit(text, limits)) {
    reason ??= hit.reason;
    // Each pass is cheap and cuts at least one character; one pass is the
    // usual case, and the page is left empty rather than read a fifth time.
    text = pass < 4 ? text.slice(0, Math.min(hit.offset, text.length - 1)) : '';
  }
  return { html: text, reason, total: html.length };
}

/** The note a report carries when the page was cut, or null when it was not. */
export function cutNote(pageCut: PageCut, limits: PageLimits = PAGE_LIMITS): string | null {
  if (!pageCut.reason) return null;
  const why =
    pageCut.reason === 'depth'
      ? `it nests elements more than ${limits.maxDepth} levels deep`
      : `it is larger than one scan reads (${limits.maxElements.toLocaleString('en-US')} elements, or their nesting depths adding up to ${limits.maxDepthSum.toLocaleString('en-US')})`;
  const share = Math.floor((100 * pageCut.html.length) / Math.max(1, pageCut.total));
  return `Only part of this page was checked: ${why}, so the scan read the first ${share}% of its HTML and left out the rest. Problems in the part left out are not in this report, so a good score here does not mean the page passes.`;
}
