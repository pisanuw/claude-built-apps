/**
 * The About page and the short introduction, as data drawn with a given
 * document: the words live in src/about.ts, this file only lays them out.
 * Kept free of the app's own helpers so it can be tested under jsdom.
 */

/** A run of text, a link inside it, or code (set in the code font, ligatures off: `-->` stays three characters). */
export type Inline = string | { href: string; text: string } | { code: string };
/** Plain text, or text with links. */
export type Rich = string | readonly Inline[];

export type Block =
  | { kind: 'p'; text: Rich }
  | { kind: 'ul' | 'ol'; items: readonly Rich[] }
  | { kind: 'h3'; text: string }
  | { kind: 'table'; label: string; head: readonly string[]; rows: readonly (readonly string[])[] };

export interface Section {
  heading: string;
  blocks: readonly Block[];
}

export interface AboutContent {
  /** The document title while the About page is shown. */
  title: string;
  /** The page's one h1. */
  heading: string;
  lede: string;
  sections: readonly Section[];
  /** The way back to the tool, at the end of the page. */
  back: { href: string; text: string };
}

export interface IntroContent {
  paragraphs: readonly Rich[];
  /** The closing link, "About <App name>". */
  about: { href: string; text: string };
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function link(doc: Document, href: string, text: string): HTMLAnchorElement {
  const a = el(doc, 'a', { href });
  a.textContent = text;
  return a;
}

function fill(doc: Document, parent: HTMLElement, rich: Rich): HTMLElement {
  for (const part of typeof rich === 'string' ? [rich] : rich) {
    if (typeof part === 'string') parent.append(part);
    else if ('code' in part) {
      const code = el(doc, 'code');
      code.textContent = part.code;
      parent.append(code);
    } else parent.append(link(doc, part.href, part.text));
  }
  return parent;
}

function block(doc: Document, b: Block): HTMLElement {
  switch (b.kind) {
    case 'p':
      return fill(doc, el(doc, 'p'), b.text);
    case 'h3': {
      const h = el(doc, 'h3');
      h.textContent = b.text;
      return h;
    }
    case 'table': {
      // A wide table scrolls inside its own named region on a phone, not the page.
      const wrap = el(doc, 'div', { class: 'about-table', role: 'region', 'aria-label': b.label, tabindex: '0' });
      const table = el(doc, 'table');
      const headRow = el(doc, 'tr');
      for (const c of b.head) {
        const th = el(doc, 'th', { scope: 'col' });
        th.textContent = c;
        headRow.append(th);
      }
      const thead = el(doc, 'thead');
      thead.append(headRow);
      const tbody = el(doc, 'tbody');
      for (const row of b.rows) {
        const tr = el(doc, 'tr');
        row.forEach((c, i) => {
          const cell = i === 0 ? el(doc, 'th', { scope: 'row' }) : el(doc, 'td');
          cell.textContent = c;
          tr.append(cell);
        });
        tbody.append(tr);
      }
      table.append(thead, tbody);
      wrap.append(table);
      return wrap;
    }
    default: {
      const list = el(doc, b.kind);
      for (const item of b.items) list.append(fill(doc, el(doc, 'li'), item));
      return list;
    }
  }
}

/** The introduction for the main page: a few sentences and the "About" link. */
export function renderIntro(doc: Document, c: IntroContent): HTMLElement {
  const section = el(doc, 'section', { class: 'intro', 'aria-label': 'Introduction' });
  for (const p of c.paragraphs) section.append(fill(doc, el(doc, 'p'), p));
  const more = el(doc, 'p', { class: 'intro-more' });
  more.append(link(doc, c.about.href, c.about.text));
  section.append(more);
  return section;
}

/** The About page: one h1, a lede, then one h2 per section. */
export function renderAbout(doc: Document, c: AboutContent): HTMLElement {
  const article = el(doc, 'article', { class: 'about', 'aria-labelledby': 'about-heading' });
  // Focused when the page is opened from a link, so a screen reader starts at the top.
  const h1 = el(doc, 'h1', { id: 'about-heading', tabindex: '-1' });
  h1.textContent = c.heading;
  const lede = el(doc, 'p', { class: 'about-lede' });
  lede.textContent = c.lede;
  article.append(h1, lede);
  for (const s of c.sections) {
    const section = el(doc, 'section');
    const h2 = el(doc, 'h2');
    h2.textContent = s.heading;
    section.append(h2, ...s.blocks.map((b) => block(doc, b)));
    article.append(section);
  }
  const back = el(doc, 'p', { class: 'about-back' });
  back.append(link(doc, c.back.href, c.back.text));
  article.append(back);
  return article;
}

/** Whether a location hash asks for the About page. */
export function isAboutHash(hash: string): boolean {
  return hash === '#about' || hash === '#/about';
}
