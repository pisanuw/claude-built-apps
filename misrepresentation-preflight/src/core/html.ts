import { parse, TextNode, type HTMLElement, type Node } from 'node-html-parser';
import { cutPage, readWithout } from './limits';

/**
 * A page as the checker reads it: the HTML the store's server sends, with no
 * scripts run. Google's reviewers see the rendered page, but almost every
 * store builder puts policies, contact details and product data in the HTML
 * itself, which is what this reads.
 */
export interface Doc {
  root: HTMLElement;
  /** Visible text, one block element per line, whitespace collapsed inside lines. */
  lines: string[];
  /** Footer text only (empty when the page has no footer element). */
  footerLines: string[];
  title: string;
  /** The HTML that was read: the page, or its first part when it was past a limit (limits.ts). */
  html: string;
  cut: boolean;
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  hellip: '…', ndash: '–', mdash: '—', euro: '€', pound: '£', yen: '¥', copy: '©', reg: '®', trade: '™', middot: '·',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function textLines(el: HTMLElement): string[] {
  return decodeEntities(el.structuredText)
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export function readPage(page: string): Doc {
  const { html, cut } = cutPage(page);
  const root = parse(html, { comment: false });
  const { lines, footerLines } = readWithout(root, 'head, script, style, noscript, template, svg, select', () => {
    const footer = root.querySelector('footer');
    return { lines: textLines(root), footerLines: footer ? textLines(footer) : [] };
  });
  const titleEl = root.querySelector('title');
  return {
    root,
    lines,
    footerLines,
    title: titleEl ? decodeEntities(titleEl.text).replace(/\s+/g, ' ').trim() : '',
    html,
    cut,
  };
}

/** Split lines into sentences, so one claim's evidence is one sentence, not a whole policy. */
export function sentences(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    for (const s of line.split(/(?<=[.!?])\s+(?=[A-Z0-9“"(])/)) {
      const t = s.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

/** Shorten evidence text for the report. */
export function clip(text: string, max = 220): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/** Every JSON-LD block on the page, flattened (@graph and arrays opened up). Bad JSON is skipped. */
export function jsonLd(root: HTMLElement): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const visit = (v: unknown, depth: number): void => {
    if (depth > 4 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      for (const x of v) visit(x, depth + 1);
      return;
    }
    const o = v as Record<string, unknown>;
    if (Array.isArray(o['@graph'])) visit(o['@graph'], depth + 1);
    if (o['@type'] !== undefined) out.push(o);
  };
  for (const s of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      visit(JSON.parse(s.rawText.trim()), 0);
    } catch {
      // A broken block is invisible to Google too; the check for it lives elsewhere.
    }
  }
  return out;
}

/** True when the JSON-LD node's @type is (or includes) one of the given types. */
export function hasType(node: Record<string, unknown>, ...types: string[]): boolean {
  const t = node['@type'];
  const list = Array.isArray(t) ? t : [t];
  return list.some((x) => typeof x === 'string' && types.includes(x.replace(/^https?:\/\/schema\.org\//, '')));
}

export function meta(root: HTMLElement, key: string): string | undefined {
  const el = root.querySelector(`meta[property="${key}"]`) ?? root.querySelector(`meta[name="${key}"]`);
  const v = el?.getAttribute('content');
  return v ? decodeEntities(v).trim() : undefined;
}

/**
 * True when the words stand in this order with no ">" between them, each at
 * least one character after the last: /first[^>]+second[^>]+third/i. Each part
 * of the page is looked at once, which that pattern does not do. Words are
 * given in lower case.
 */
export function inOneTag(html: string, first: string, ...rest: string[]): boolean {
  return html
    .toLowerCase()
    .split('>')
    .some((part) => {
      let at = part.indexOf(first);
      let end = at + first.length;
      for (const word of rest) {
        if (at === -1) return false;
        at = part.indexOf(word, end + 1);
        end = at + word.length;
      }
      return at !== -1;
    });
}

/**
 * For each of the given elements, the first match inside it (what its own
 * querySelector would find), from one search of the page.
 */
export function firstInside(root: HTMLElement, elements: HTMLElement[], selector: string): Map<Node, HTMLElement> {
  const wanted = new Set<Node>(elements);
  const found = new Map<Node, HTMLElement>();
  if (!wanted.size) return found;
  for (const match of root.querySelectorAll(selector)) {
    // An element that has its match got it for everything around it too.
    for (let el: Node | null = match.parentNode; el && !found.has(el); el = el.parentNode) if (wanted.has(el)) found.set(el, match);
  }
  return found;
}

/**
 * How much of an element's text is read for a label, price or name, when `read`
 * characters and elements were read for the labels of this page before it.
 *
 * White space and inline scripts in the element count, so a real price can have
 * thousands of characters before or after it (we measured up to 8,565 in all).
 * The same text can be part of several labels, so the page has one budget for all
 * of them. The longest page we read has 3 million characters: an ordinary page
 * stays in the first step, and no page we know of gets to the third.
 */
function maxLabel(read: number): number {
  if (read < 5_000_000) return 50_000;
  return read < 30_000_000 ? 5_000 : 500;
}

export type LabelReader = (el: HTMLElement) => string;

/**
 * A reader of labels for one page: an element's text (its .text), or the start
 * of it when it is longer than maxLabel allows. Everything that reads labels of
 * the same page shares one reader, and so one budget.
 */
export function labelReader(): LabelReader {
  let read = 0;
  return (el) => {
    const max = maxLabel(read);
    let text = '';
    const todo: Node[] = [el];
    for (let node = todo.pop(); node && text.length < max; node = todo.pop()) {
      // Each node counts too: an element can hold very many with no text in them.
      read += 1;
      if (node.nodeType === 3) {
        const raw = node.rawText;
        read += Math.min(raw.length, max);
        text += (raw.length > max ? new TextNode(raw.slice(0, max), node.parentNode) : node).text;
      } else if (/^br$/i.test(node.rawTagName)) text += '\n';
      else for (let i = node.childNodes.length - 1; i >= 0; i--) todo.push(node.childNodes[i]);
    }
    return text;
  };
}
