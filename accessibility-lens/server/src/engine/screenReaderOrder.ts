import type { ReadingOrderNode } from './types.js';
import { accessibleName, visibleText, isHiddenFromA11y } from './dom.js';

/**
 * Reconstruct the linear sequence a screen reader would encounter. This is one
 * of the most illuminating outputs for students: it strips away visual layout
 * and shows the page as a stream of announced roles and text.
 *
 * It is a pragmatic linearization, not a full accessibility-tree
 * implementation: we walk the DOM in document order and emit a node for each
 * element that a screen reader would meaningfully announce.
 */
export function buildReadingOrder(doc: Document): ReadingOrderNode[] {
  const body = doc.body;
  if (!body) return [];
  const nodes: ReadingOrderNode[] = [];
  walk(body, doc, nodes);
  return nodes;
}

const LANDMARK_ROLES: Record<string, string> = {
  header: 'banner',
  nav: 'navigation',
  main: 'main',
  footer: 'contentinfo',
  aside: 'complementary',
  form: 'form',
  section: 'region',
};

// Children are read with firstChild/nextSibling: in jsdom, Array.from on a
// live collection looks up named items for every index, which made a page of
// many siblings take time quadratic in their number.
function walk(el: Element, doc: Document, out: ReadingOrderNode[]): void {
  for (let child = el.firstElementChild; child; child = child.nextElementSibling) {
    visit(child, doc, out);
  }
}

/** Emit the node(s) one element contributes, descending where needed. */
function visit(child: Element, doc: Document, out: ReadingOrderNode[]): void {
  if (isHiddenFromA11y(child)) return;
  const tag = child.tagName.toLowerCase();

  if (/^h[1-6]$/.test(tag)) {
    out.push({ role: 'heading', level: Number(tag.charAt(1)), text: visibleText(child) });
    return; // heading text already captured
  }

  if (tag === 'a' && child.hasAttribute('href')) {
    out.push({ role: 'link', text: accessibleName(child, doc) || '(empty link)' });
    return;
  }

  if (tag === 'button' || child.getAttribute('role') === 'button') {
    out.push({ role: 'button', text: accessibleName(child, doc) || '(unnamed button)' });
    return;
  }

  if (tag === 'img') {
    const alt = child.getAttribute('alt');
    if (alt === '') return; // decorative, skipped by screen readers
    out.push({ role: 'image', text: alt?.trim() || '(undescribed image)' });
    return;
  }

  if (tag === 'input' || tag === 'select' || tag === 'textarea') {
    const type = (child.getAttribute('type') ?? 'text').toLowerCase();
    if (type === 'hidden') return;
    out.push({ role: `form field (${type})`, text: accessibleName(child, doc) || '(unlabeled)' });
    return;
  }

  if (LANDMARK_ROLES[tag]) {
    out.push({ role: `landmark: ${LANDMARK_ROLES[tag]}`, text: '' });
    walk(child, doc, out);
    return;
  }

  if (tag === 'li') {
    out.push({ role: 'list item', text: directText(child) });
    walk(child, doc, out);
    return;
  }

  if (tag === 'p') {
    // Read the paragraph straight through, as a screen reader does: its
    // text runs, with each link, button, image or field announced in place
    // between them. (Emitting the whole paragraph text and then each link
    // again listed every link twice.)
    const pending = { text: '' };
    readInline(child, doc, out, pending);
    flushText(out, pending);
    return;
  }

  walk(child, doc, out);
}

/** Elements announced as their own item when they sit inside a paragraph. */
function isAnnouncedInline(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  return (
    (tag === 'a' && el.hasAttribute('href')) ||
    tag === 'button' ||
    el.getAttribute('role') === 'button' ||
    tag === 'img' ||
    tag === 'input' ||
    tag === 'select' ||
    tag === 'textarea'
  );
}

/** Headings, list items and landmarks: announced as items, even inside a paragraph. */
function isStructural(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  return /^h[1-6]$/.test(tag) || tag === 'li' || Object.hasOwn(LANDMARK_ROLES, tag);
}

function readInline(
  el: Element,
  doc: Document,
  out: ReadingOrderNode[],
  pending: { text: string },
): void {
  for (let node = el.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 3 /* TEXT_NODE */) {
      pending.text += node.textContent ?? '';
      continue;
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) continue;
    const child = node as Element;
    // aria-hidden and hidden remove content; role="presentation"/"none" only
    // removes a wrapper's role, so its text is still read.
    if (child.getAttribute('aria-hidden') === 'true' || child.hasAttribute('hidden')) continue;
    if (isStructural(child)) {
      // Without a doctype a <table> does not close an open <p>, so a layout
      // table can put headings, lists and landmarks inside a paragraph
      // (TR-AL-1). They are announced as on their own, not run into the text.
      flushText(out, pending);
      visit(child, doc, out);
      continue;
    }
    if (isAnnouncedInline(child)) {
      // Split the text only when the element is announced: a decorative
      // image or a hidden input is not, and the sentence reads on.
      const items: ReadingOrderNode[] = [];
      visit(child, doc, items);
      if (items.length) {
        flushText(out, pending);
        out.push(...items);
      }
      continue;
    }
    readInline(child, doc, out, pending);
  }
}

function flushText(out: ReadingOrderNode[], pending: { text: string }): void {
  const text = pending.text.replace(/\s+/g, ' ').trim();
  if (text) out.push({ role: 'text', text });
  pending.text = '';
}

/** Text owned directly by the element, excluding nested block content. */
function directText(el: Element): string {
  let text = '';
  for (let node = el.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 3 /* TEXT_NODE */) text += node.textContent ?? '';
  }
  return text.replace(/\s+/g, ' ').trim();
}
