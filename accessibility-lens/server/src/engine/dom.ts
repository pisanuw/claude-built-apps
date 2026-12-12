/**
 * Small DOM helpers shared across rules. Pure functions over DOM nodes.
 */
import { lastValue } from './color.js';

const SNIPPET_MAX = 160;

/** Produce a short, readable selector hint for an element. */
export function describeElement(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const id = el.getAttribute('id');
  if (id) return `${tag}#${id}`;
  const cls = el.getAttribute('class');
  if (cls) {
    const first = cls.trim().split(/\s+/)[0];
    if (first) return `${tag}.${first}`;
  }
  return tag;
}

/** Return the element's outer HTML, collapsed and truncated for display. */
export function snippetOf(el: Element): string {
  const raw = el.outerHTML ?? '';
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= SNIPPET_MAX) return collapsed;
  return `${collapsed.slice(0, SNIPPET_MAX - 1)}\u2026`;
}

/** Visible text content of an element, normalized. */
export function visibleText(el: Element): string {
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim();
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
  return collectContent(el, doc).replace(/\s+/g, ' ').trim();
}

/** True when an element and its subtree are left out of an accessible name. */
export function isExcludedFromName(el: Element): boolean {
  if (el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('hidden')) return true;
  const style = el.getAttribute('style') ?? '';
  const display = lastValue(style, 'display')?.toLowerCase();
  const visibility = lastValue(style, 'visibility')?.toLowerCase();
  return /^none\b/.test(display ?? '') || /^(hidden|collapse)\b/.test(visibility ?? '');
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
    const title = Array.from(el.children).find((c) => c.tagName.toLowerCase() === 'title');
    const text = title?.textContent?.replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  return el.getAttribute('title')?.trim() ?? '';
}

/** Text of the elements an aria-labelledby attribute points at. */
function referencedText(el: Element, doc: Document): string {
  const labelledBy = el.getAttribute('aria-labelledby');
  if (!labelledBy) return '';
  return labelledBy
    .split(/\s+/)
    .map((id) => doc.getElementById(id)?.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function collectContent(el: Element, doc: Document): string {
  let text = '';
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3 /* TEXT_NODE */) {
      text += node.textContent ?? '';
    } else if (node.nodeType === 1 /* ELEMENT_NODE */) {
      const child = node as Element;
      if (isExcludedFromName(child)) continue;
      if (isImage(child)) {
        // An image's children are not read; it contributes its own name.
        const name = imageName(child, doc);
        if (name) text += ` ${name} `;
      } else {
        text += collectContent(child, doc);
      }
    }
  }
  return text;
}

/**
 * The accessible name of an element, computed with a pragmatic subset of the
 * WAI accessible-name algorithm: aria-label, then aria-labelledby target text,
 * then alt/title, then content (text plus the alt text of images inside).
 */
export function accessibleName(el: Element, doc: Document): string {
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();

  const byRef = referencedText(el, doc);
  if (byRef) return byRef;

  const alt = el.getAttribute('alt');
  if (alt !== null && alt.trim()) return alt.trim();

  const title = el.getAttribute('title');
  if (title && title.trim()) return title.trim();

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
