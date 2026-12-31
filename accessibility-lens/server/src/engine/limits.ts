/**
 * Bounds on the size of the work one scan does (README, "Limits"). They bound
 * how much of a page is read, not how long reading takes: the HTML parser and
 * jsdom can still be slow on some pages within them, and the size of the
 * answer is not bounded here.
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
export class LimitReached {
  constructor(
    readonly reason: CutReason,
    readonly offset: number,
  ) {}
}

/** Where an element starts in the source, if the parser recorded it. */
function startOf(node: P5Node): number | undefined {
  return 'sourceCodeLocation' in node ? (node.sourceCodeLocation?.startOffset ?? undefined) : undefined;
}

/** A node's children, with a template's content read as its children (as jsdom builds them). */
function childrenOf(node: P5Node): P5Node[] {
  if ('content' in node && node.content) return node.content.childNodes;
  return 'childNodes' in node ? node.childNodes : [];
}

/**
 * Parse with parse5 (the parser jsdom uses, with jsdom's settings) and stop
 * at the first element that crosses a limit. Returns null when the whole
 * page is within the limits.
 *
 * Two checks. While parsing, the parser's own stack of open elements bounds
 * the depth (an element is placed one level below the innermost open element),
 * and each element is counted once, even when the parser moves it later: this
 * stops the parse early, before the parser's own work grows. The stack does
 * not always match the finished tree, so the tree is then measured exactly,
 * the way jsdom will build it.
 */
export function findLimit(
  html: string,
  limits: PageLimits,
  { checks = 'both' }: { checks?: 'both' | 'early' | 'tree' } = {},
): LimitReached | null {
  const counted = new WeakSet<P5Node>();
  let open = 0;
  let elements = 0;
  let depthSum = 0;
  // Elements the parser makes up (an implied <body>) have no location; the
  // last known start offset stands in for them.
  let lastOffset = 0;
  const offsetOf = (node: P5Node): number => (lastOffset = startOf(node) ?? lastOffset);

  const early = checks !== 'tree';
  const place = (child: P5Node): void => {
    if (!early || !('tagName' in child) || counted.has(child)) return;
    counted.add(child);
    const depth = open + 1;
    offsetOf(child);
    elements++;
    depthSum += depth;
    if (depth > limits.maxDepth) throw new LimitReached('depth', lastOffset);
    if (elements > limits.maxElements || depthSum > limits.maxDepthSum) {
      throw new LimitReached('size', lastOffset);
    }
  };

  // Comments are not kept in this pass's tree: nothing here reads them, and
  // parse5 moves a block's children one at a time (detaching each from an
  // array), so a block with very many comment children would cost time
  // quadratic in their number. Text is kept (the parser reads the last text
  // node back), but with no comments between them, neighbouring text runs
  // join into one node, as parse5 does for text. Elements are placed exactly
  // as before, so every count and cut point is unchanged.
  const adapter: TreeAdapter<P5Map> = {
    ...defaultTreeAdapter,
    appendChild(parent, child) {
      if (defaultTreeAdapter.isCommentNode(child)) return;
      place(child);
      defaultTreeAdapter.appendChild(parent, child);
    },
    insertBefore(parent, child, reference) {
      if (defaultTreeAdapter.isCommentNode(child)) return;
      place(child);
      defaultTreeAdapter.insertBefore(parent, child, reference);
    },
    // Every element pushed onto the stack has just been placed (and checked)
    // one level below the innermost open element, so the stack only needs
    // counting here, not checking.
    onItemPush() {
      open++;
    },
    onItemPop() {
      open--;
    },
  };

  let doc: P5Map['document'];
  try {
    doc = parse(html, { scriptingEnabled: false, sourceCodeLocationInfo: true, treeAdapter: adapter });
  } catch (err) {
    if (err instanceof LimitReached) return err;
    throw err;
  }
  // checks: 'early' or 'tree' runs one check alone (tests).
  return checks === 'early' ? null : measureTree(doc, limits);
}

/**
 * Walk the finished tree in document order with its true depths, and return
 * the first element past a limit. The cut goes before that element's start
 * tag (or, for an element the parser made up, the last start seen); the
 * caller checks the cut again, since the parser can move content.
 */
function measureTree(doc: P5Map['document'], limits: PageLimits): LimitReached | null {
  let elements = 0;
  let depthSum = 0;
  let latest = 0;
  const stack: Array<[P5Node, number]> = [];
  const pushChildren = (node: P5Node, depth: number): void => {
    const children = childrenOf(node);
    for (let i = children.length - 1; i >= 0; i--) stack.push([children[i], depth]);
  };
  pushChildren(doc, 1);
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if (!('tagName' in node)) continue;
    const start = startOf(node);
    if (start !== undefined) latest = start;
    elements++;
    depthSum += depth;
    const reason: CutReason | null =
      depth > limits.maxDepth
        ? 'depth'
        : elements > limits.maxElements || depthSum > limits.maxDepthSum
          ? 'size'
          : null;
    if (reason) return new LimitReached(reason, start ?? latest);
    pushChildren(node, depth + 1);
  }
  return null;
}

/**
 * Apply the page limits before the page becomes a DOM.
 *
 * The parser and jsdom both spend time on each element in proportion to its
 * depth, so the page is first read with parse5 alone, which stops at the
 * first element past a limit, while the work is still small. A page within
 * the limits is used unchanged, so it gives exactly the findings it gave
 * before. A page past one is cut just before that element's start tag; the
 * cut is checked again, since the parser can make up elements from earlier
 * tags.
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
  return `Only part of this page was checked: ${why}, so the scan read the first ${share}% of its HTML and left out the rest. Problems in the part left out are not in this report, so a good score here does not mean the page passes. A finding about the last elements read, or about a label or id that sits in the part left out, may be caused by the cut.`;
}
