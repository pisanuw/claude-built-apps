import { parse, type HTMLElement, type Node } from 'node-html-parser';

/**
 * How much of one page is read. This file is the same in Misrepresentation
 * Preflight and Student Journey Check.
 *
 * - MAX_TAGS: opening and closing tags and comments, counted before the page is
 *   parsed as every "<" followed by a letter, "/" or "!". A "<" inside a script,
 *   a comment or an attribute counts too, so the count can only be too high: a
 *   page may be cut early, never late. The largest of the public pages we
 *   measured had about 73,000.
 * - MAX_DEPTH: how deep elements may nest, as this parser reads the page. An
 *   element with no end tag holds everything after it, so the depth grows with
 *   the number of forgotten end tags, not with the design of the page. The
 *   deepest public page we measured had 1,633 levels.
 * - MAX_DEPTH_SUM: the depths of all elements and texts added up, which is what
 *   the work on a page follows. The highest we measured was 27.5 million.
 *
 * A page past a limit is read up to the first tag that crosses it, and the
 * result says so.
 */
export const MAX_TAGS = 120_000;
export const MAX_DEPTH = 2_500;
export const MAX_DEPTH_SUM = 30_000_000;

export interface PageCut {
  /** The page, or the part of it before the cut. */
  html: string;
  cut: boolean;
}

/** Where the first tag past `max` starts, or -1. One look at each "<", so the time grows only with the page's length. */
function tagPast(html: string, max: number): number {
  let tags = 0;
  for (let i = html.indexOf('<'); i !== -1; i = html.indexOf('<', i + 1)) {
    const next = html.charCodeAt(i + 1);
    const letter = (next | 32) >= 97 && (next | 32) <= 122;
    if ((letter || next === 47 || next === 33) && ++tags > max) return i;
  }
  return -1;
}

/**
 * Where the first element or text past a depth limit starts, or -1. The
 * parser's repair of elements with no end tag is turned off here
 * (parseNoneClosedTags), so the nesting is measured as the parser first builds
 * it. The walk is in the order of the page and stops at the first one past.
 */
function depthPast(html: string, maxDepth: number, maxDepthSum: number): number {
  const root = parse(html, { comment: false, parseNoneClosedTags: true });
  let sum = 0;
  const todo: Array<[Node, number]> = [[root, 0]];
  for (let next = todo.pop(); next; next = todo.pop()) {
    const [node, depth] = next;
    sum += depth;
    if (sum > maxDepthSum || (depth > maxDepth && node.nodeType === 1)) return node.range[0];
    for (let i = node.childNodes.length - 1; i >= 0; i--) todo.push([node.childNodes[i], depth + 1]);
  }
  return -1;
}

/** Apply the limits before the page is read. A page within them is returned unchanged. */
export function cutPage(html: string, { maxTags = MAX_TAGS, maxDepth = MAX_DEPTH, maxDepthSum = MAX_DEPTH_SUM } = {}): PageCut {
  const tag = tagPast(html, maxTags);
  const counted = tag === -1 ? html : html.slice(0, tag);
  const deep = depthPast(counted, maxDepth, maxDepthSum);
  return { html: deep === -1 ? counted : counted.slice(0, deep), cut: tag !== -1 || deep !== -1 };
}

/**
 * Run `read` on the page without the elements that match, then put them back,
 * so that a page is parsed once and not once more for each reading. `read` gets
 * the elements left out, in page order, without those inside another of them.
 */
export function readWithout<T>(root: HTMLElement, selector: string, read: (left: HTMLElement[]) => T): T {
  const matches = root.querySelectorAll(selector);
  if (!matches.length) return read([]);
  const gone = new Set<Node>(matches);
  const outer = new Set<Node>();
  const before: Array<[Node, Node[]]> = [];
  const todo: Node[] = [root];
  for (let node = todo.pop(); node; node = todo.pop()) {
    const kept: Node[] = [];
    for (const child of node.childNodes) {
      if (gone.has(child)) outer.add(child);
      else kept.push(child);
    }
    if (kept.length !== node.childNodes.length) {
      before.push([node, node.childNodes]);
      node.childNodes = kept;
    }
    for (const child of kept) if (child.nodeType === 1) todo.push(child);
  }
  try {
    return read(matches.filter((el) => outer.has(el)));
  } finally {
    for (const [node, children] of before) node.childNodes = children;
  }
}
