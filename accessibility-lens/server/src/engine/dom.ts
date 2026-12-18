/**
 * Small DOM helpers shared across rules. Pure functions over DOM nodes.
 */
import { lastValue } from './color.js';
import { cut, ID_MAX, NAME_MAX } from './limits.js';

const SNIPPET_MAX = 160;

/** Produce a short, readable selector hint for an element. */
export function describeElement(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const id = el.getAttribute('id');
  if (id) return `${tag}#${cut(id, ID_MAX)}`;
  const cls = el.getAttribute('class');
  if (cls) {
    const first = cls.trim().split(/\s+/)[0];
    if (first) return `${tag}.${cut(first, ID_MAX)}`;
  }
  return tag;
}

// Whitespace the HTML serializer writes as it is in text and attribute
// values: every \s except U+00A0, which it writes as &nbsp;.
const PLAIN_SPACE_RUN = /[^\S\u00a0]+/g;
// In comments and raw-text elements the serializer writes everything as it
// is, U+00A0 included.
const ANY_SPACE_RUN = /\s+/g;
// Elements whose text the serializer writes unescaped (scripting is off).
const RAW_TEXT = new Set(['style', 'script', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext']);
const HTML_NS = 'http://www.w3.org/1999/xhtml';
// How many non-space characters of one text or attribute value a snippet can
// need: a little more than the snippet holds.
const SNIPPET_KEEP = SNIPPET_MAX + 8;

/**
 * A value with runs of whitespace made one space, cut after SNIPPET_KEEP
 * non-space characters, and how many non-space characters it kept. Where the
 * serializer escapes (`escaped`: text and attribute values), a no-break space
 * is written as `&nbsp;`, so it is kept and counts as non-space; elsewhere
 * (comments, raw text) it is whitespace like any other. Read in slices, each
 * looked at once, so a long value costs one pass.
 */
function snippetPiece(value: string, escaped: boolean): { text: string; solid: number } {
  const run = escaped ? PLAIN_SPACE_RUN : ANY_SPACE_RUN;
  let text = '';
  let solid = 0;
  for (let i = 0; i < value.length && solid < SNIPPET_KEEP; i += 1024) {
    let part = value.slice(i, i + 1024).replace(run, ' ');
    if (part.startsWith(' ') && text.endsWith(' ')) part = part.slice(1);
    let end = 0;
    while (end < part.length && solid < SNIPPET_KEEP) {
      if (part[end] !== ' ') solid++;
      end++;
    }
    text += part.slice(0, end);
  }
  return { text, solid };
}

/** True when the serializer writes this text node's data unescaped. */
function isRawText(node: Node): boolean {
  if (node.nodeType !== 3) return true; // a comment
  const parent = node.parentNode as Element | null;
  return !!parent && parent.nodeType === 1 && parent.namespaceURI === HTML_NS && RAW_TEXT.has(parent.localName);
}

const pieceCache = new WeakMap<Node, { text: string; solid: number }>();
const attrCache = new WeakMap<Element, Array<{ name: string; text: string; solid: number }>>();

function nodePiece(node: Node): { text: string; solid: number } {
  let piece = pieceCache.get(node);
  if (!piece) {
    piece = snippetPiece((node as CharacterData).data ?? '', !isRawText(node));
    pieceCache.set(node, piece);
  }
  return piece;
}

function attrPieces(el: Element): Array<{ name: string; text: string; solid: number }> {
  let pieces = attrCache.get(el);
  if (!pieces) {
    pieces = Array.from(el.attributes, (a) => ({ name: a.name, ...snippetPiece(a.value, true) }));
    attrCache.set(el, pieces);
  }
  return pieces;
}

/**
 * A copy of `node` with just enough of its content for the snippet: copying
 * stops once `budget.left` non-space characters (tag and attribute names,
 * attribute values, text) have been copied. Everything the serializer writes
 * before that point is the same as for the whole element, so the snippet is
 * the same, and an element with a large subtree costs no more than a small one.
 */
function snippetCopy(node: Node, budget: { left: number }): Node | null {
  if (budget.left <= 0) return null;
  const doc = node.ownerDocument!;
  if (node.nodeType === 3 /* TEXT_NODE */ || node.nodeType === 8 /* COMMENT_NODE */) {
    const piece = nodePiece(node);
    budget.left -= piece.solid;
    return node.nodeType === 3 ? doc.createTextNode(piece.text) : doc.createComment(piece.text);
  }
  if (node.nodeType !== 1 /* ELEMENT_NODE */) return node.cloneNode(false);
  const el = node as Element;
  const copy = el.cloneNode(false) as Element;
  budget.left -= el.tagName.length;
  // Attr.value keeps each attribute's place, name and namespace; one past
  // the budget is emptied, since nothing after that point is shown.
  const pieces = attrPieces(el);
  const attrs = copy.attributes;
  for (let i = 0; i < attrs.length; i++) {
    const piece = pieces[i];
    if (budget.left <= 0) {
      attrs[i].value = '';
      continue;
    }
    budget.left -= piece.name.length + piece.solid;
    attrs[i].value = piece.text;
  }
  const source: Node = el.tagName.toLowerCase() === 'template' && 'content' in el
    ? (el as HTMLTemplateElement).content
    : el;
  const target: Node = source === el ? copy : (copy as HTMLTemplateElement).content;
  for (let child = source.firstChild; child && budget.left > 0; child = child.nextSibling) {
    const part = snippetCopy(child, budget);
    if (part) target.appendChild(part);
  }
  return copy;
}

/** Return the element's outer HTML, collapsed and truncated for display. */
export function snippetOf(el: Element): string {
  const copy = snippetCopy(el, { left: SNIPPET_KEEP }) as Element;
  const raw = copy.outerHTML ?? '';
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= SNIPPET_MAX) return collapsed;
  return `${collapsed.slice(0, SNIPPET_MAX - 1)}\u2026`;
}

/** Visible text content of an element, normalized. */
export function visibleText(el: Element): string {
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim();
}

const hasTextCache = new WeakMap<Node, boolean>();

/**
 * True when the element holds any non-space text (the same as
 * `visibleText(el) !== ''`), computed once per element from its children.
 */
export function hasText(el: Element): boolean {
  const known = hasTextCache.get(el);
  if (known !== undefined) return known;
  let found = false;
  for (let child = el.firstChild; child && !found; child = child.nextSibling) {
    if (child.nodeType === 3) found = /\S/.test((child as Text).data);
    else if (child.nodeType === 1) found = hasText(child as Element);
  }
  hasTextCache.set(el, found);
  return found;
}

// A name is kept to NAME_MAX characters; while it is built, a little more is
// kept so that trimming the ends cannot hide that it was longer.
const NAME_KEEP = NAME_MAX + 3;

/** Append `piece` to a whitespace-collapsed text, keeping NAME_KEEP characters. */
function append(text: string, piece: string): string {
  if (text.length >= NAME_KEEP || !piece) return text;
  // A long piece only needs its start, but a run of whitespace collapses, so
  // read it in slices until enough is kept.
  let out = text;
  for (let i = 0; i < piece.length && out.length < NAME_KEEP; i += 4096) {
    out = (out + piece.slice(i, i + 4096)).replace(/\s+/g, ' ');
  }
  return out.slice(0, NAME_KEEP);
}

/** Trim a collapsed name and cut it to NAME_MAX characters. */
function finishName(text: string): string {
  return cut(text.trim(), NAME_MAX);
}

const textCache = new WeakMap<Node, string>();

/** An element's text content, collapsed and kept to NAME_KEEP characters, once per element. */
function shortText(el: Element): string {
  const known = textCache.get(el);
  if (known !== undefined) return known;
  let text = '';
  for (let child = el.firstChild; child && text.length < NAME_KEEP; child = child.nextSibling) {
    if (child.nodeType === 3) text = append(text, (child as Text).data);
    else if (child.nodeType === 1) text = append(text, shortText(child as Element));
  }
  textCache.set(el, text);
  return text;
}

/** The first `max` characters of an element's visible text (max at most NAME_MAX). */
export function textStart(el: Element, max: number): string {
  return shortText(el).trim().slice(0, max);
}

/**
 * The name an element gets from its content (accname "name from content"):
 * its text, with each descendant image contributing its own name (aria-
 * labelledby, aria-label, alt, an svg's <title>, then title when an img has
 * no alt at all). So a link that wraps `<img alt="Home">` is named "Home".
 * Content that is hidden from assistive technology gives no name: an
 * aria-hidden or `hidden` subtree, an inline display:none or
 * visibility:hidden (the declaration the browser uses), and a decorative
 * image (role presentation or none). An image with empty alt, or with
 * neither alt nor title, gives nothing.
 */
export function nameFromContent(el: Element, doc: Document = el.ownerDocument): string {
  return finishName(collectContent(el, doc));
}

const excludedCache = new WeakMap<Element, boolean>();

/** True when an element and its subtree are left out of an accessible name. */
export function isExcludedFromName(el: Element): boolean {
  if (el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('hidden')) return true;
  const style = el.getAttribute('style');
  if (!style) return false;
  const known = excludedCache.get(el);
  if (known !== undefined) return known;
  const display = lastValue(style, 'display')?.toLowerCase();
  const visibility = lastValue(style, 'visibility')?.toLowerCase();
  const excluded = /^none\b/.test(display ?? '') || /^(hidden|collapse)\b/.test(visibility ?? '');
  excludedCache.set(el, excluded);
  return excluded;
}

function isImage(el: Element): boolean {
  return el.tagName.toLowerCase() === 'img' || el.getAttribute('role') === 'img';
}

/** The name of an image (img, or any element with role="img"), or '' when it has none. */
function imageName(el: Element, doc: Document): string {
  const role = el.getAttribute('role');
  if (role === 'presentation' || role === 'none') return '';
  const byRef = referencedText(el, doc);
  if (byRef) return byRef;
  const ariaLabel = el.getAttribute('aria-label')?.trim();
  if (ariaLabel) return ariaLabel;
  const tag = el.tagName.toLowerCase();
  if (tag === 'img') {
    // Once alt is present it is the name, even when empty (a decorative
    // image); title is used only when an img has no alt at all.
    const alt = el.getAttribute('alt');
    if (alt !== null) return alt.trim();
  }
  if (tag === 'svg') {
    let title: Element | null = el.firstElementChild;
    while (title && title.tagName.toLowerCase() !== 'title') title = title.nextElementSibling;
    const text = title ? shortText(title).trim() : '';
    if (text) return text;
  }
  return el.getAttribute('title')?.trim() ?? '';
}

/**
 * Text of the elements an aria-labelledby attribute points at, collapsed and
 * cut to NAME_MAX. Each element's text is worked out once (shortText), so a
 * repeated id costs nothing more, and reading stops once the name is full.
 */
function referencedText(el: Element, doc: Document): string {
  const labelledBy = el.getAttribute('aria-labelledby');
  if (!labelledBy) return '';
  let text = '';
  for (const [id] of labelledBy.matchAll(/\S+/g)) {
    if (text.length >= NAME_KEEP) break;
    const target = doc.getElementById(id);
    text = append(text, ' ');
    if (target) text = append(text, shortText(target));
  }
  return finishName(text);
}

const contentCache = new WeakMap<Element, string>();

/**
 * The text an element's children give a name, collapsed and kept to
 * NAME_KEEP characters. Each element is worked out once from its children,
 * so nested named elements cost no more than the page's size. Recursion is
 * bounded by MAX_DEPTH (analyzeHtml cuts deeper elements first).
 */
function collectContent(el: Element, doc: Document): string {
  const known = contentCache.get(el);
  if (known !== undefined) return known;
  let text = '';
  for (let node = el.firstChild; node && text.length < NAME_KEEP; node = node.nextSibling) {
    if (node.nodeType === 3 /* TEXT_NODE */) {
      text = append(text, (node as Text).data);
    } else if (node.nodeType === 1 /* ELEMENT_NODE */) {
      const child = node as Element;
      if (isExcludedFromName(child)) continue;
      if (isImage(child)) {
        // An image's children are not read; it contributes its own name.
        const name = imageName(child, doc);
        if (name) text = append(append(append(text, ' '), name), ' ');
      } else {
        text = append(text, collectContent(child, doc));
      }
    }
  }
  contentCache.set(el, text);
  return text;
}

/** A trimmed attribute value cut to NAME_MAX, or '' when it is blank. */
function attrName(value: string | null): string {
  return value ? cut(value.trim(), NAME_MAX) : '';
}

/**
 * The accessible name of an element, computed with a pragmatic subset of the
 * WAI accessible-name algorithm: aria-label, then aria-labelledby target text,
 * then alt/title, then content (text plus the alt text of images inside).
 * Cut to NAME_MAX characters.
 */
export function accessibleName(el: Element, doc: Document): string {
  const ariaLabel = attrName(el.getAttribute('aria-label'));
  if (ariaLabel) return ariaLabel;

  const byRef = referencedText(el, doc);
  if (byRef) return byRef;

  const alt = attrName(el.getAttribute('alt'));
  if (alt) return alt;

  const title = attrName(el.getAttribute('title'));
  if (title) return title;

  return nameFromContent(el, doc);
}

/** True when an element is explicitly hidden from the accessibility tree. */
export function isHiddenFromA11y(el: Element): boolean {
  if (el.getAttribute('aria-hidden') === 'true') return true;
  if (el.hasAttribute('hidden')) return true;
  const role = el.getAttribute('role');
  if (role === 'presentation' || role === 'none') return true;
  return false;
}
