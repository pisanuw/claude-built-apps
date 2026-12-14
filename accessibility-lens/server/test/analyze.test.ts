import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { analyzeHtml } from '../src/engine/analyze.js';
import { buildReadingOrder } from '../src/engine/screenReaderOrder.js';
import { accessibleName, describeElement, snippetOf } from '../src/engine/dom.js';

const CLEAN_PAGE = `<!doctype html><html lang="en"><head><title>Clean</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body><h1>Welcome</h1><h2>About</h2><p>Hello world</p>
<img src="x.png" alt="A diagram"><a href="/docs">Read the documentation</a></body></html>`;

const MESSY_PAGE = `<!doctype html><html><head></head>
<body><h2>Sub</h2><img src="x.png"><a href="/x">click here</a>
<input type="text"><button><svg></svg></button>
<p style="color:#cccccc">faint</p></body></html>`;

describe('analyzeHtml', () => {
  it('reports no issues on a clean page', () => {
    const report = analyzeHtml(CLEAN_PAGE, 'https://example.com', '2026-05-21T00:00:00Z');
    expect(report.issues).toHaveLength(0);
    expect(report.score).toBe(100);
    expect(report.pageTitle).toBe('Clean');
    expect(report.lang).toBe('en');
  });

  it('finds multiple issues on a messy page and lowers the score', () => {
    const report = analyzeHtml(MESSY_PAGE, 'https://example.com', '2026-05-21T00:00:00Z');
    expect(report.issues.length).toBeGreaterThan(3);
    expect(report.score).toBeLessThan(100);
    const ruleIds = new Set(report.issues.map((i) => i.ruleId));
    expect(ruleIds).toContain('img-alt');
    expect(ruleIds).toContain('form-label');
    expect(ruleIds).toContain('button-name');
  });

  it('sorts issues by severity descending', () => {
    const report = analyzeHtml(MESSY_PAGE, 'https://example.com', '2026-05-21T00:00:00Z');
    const order = ['critical', 'serious', 'moderate', 'minor'];
    const indices = report.issues.map((i) => order.indexOf(i.severity));
    const sorted = [...indices].sort((a, b) => a - b);
    expect(indices).toEqual(sorted);
  });

  it('produces a per-profile score for every profile', () => {
    const report = analyzeHtml(MESSY_PAGE, 'https://example.com', '2026-05-21T00:00:00Z');
    expect(report.profileScores).toHaveLength(4);
    for (const ps of report.profileScores) {
      expect(ps.score).toBeGreaterThanOrEqual(0);
      expect(ps.score).toBeLessThanOrEqual(100);
    }
  });

  it('summary counts add up to the number of issues', () => {
    const report = analyzeHtml(MESSY_PAGE, 'https://example.com', '2026-05-21T00:00:00Z');
    const total = Object.values(report.summary).reduce((a, b) => a + b, 0);
    expect(total).toBe(report.issues.length);
  });

  it('honors an injected subset of rules', () => {
    const report = analyzeHtml(MESSY_PAGE, 'https://example.com', '2026-05-21T00:00:00Z', {
      rules: [],
    });
    expect(report.issues).toHaveLength(0);
  });
});

describe('buildReadingOrder', () => {
  it('linearizes headings, links, images, and form fields in order', () => {
    const d = new JSDOM(CLEAN_PAGE).window.document;
    const order = buildReadingOrder(d);
    const roles = order.map((n) => n.role);
    expect(roles).toContain('heading');
    expect(roles).toContain('link');
    expect(roles).toContain('image');
    const heading = order.find((n) => n.role === 'heading');
    expect(heading?.level).toBe(1);
  });

  it('skips decorative images with empty alt', () => {
    const d = new JSDOM('<body><img alt=""><img alt="real"></body>').window.document;
    const images = buildReadingOrder(d).filter((n) => n.role === 'image');
    expect(images).toHaveLength(1);
    expect(images[0].text).toBe('real');
  });

  it('emits landmark markers for semantic regions', () => {
    const d = new JSDOM('<body><nav><a href="/">Home</a></nav><main><p>Hi</p></main></body>')
      .window.document;
    const roles = buildReadingOrder(d).map((n) => n.role);
    expect(roles).toContain('landmark: navigation');
    expect(roles).toContain('landmark: main');
  });

  it('lists a paragraph with links once: its text runs with each link in place', () => {
    const d = new JSDOM(
      '<body><p>Read the <a href="/g">guide</a> before <em>you <a href="/s">start</a></em>.</p></body>',
    ).window.document;
    expect(buildReadingOrder(d)).toEqual([
      { role: 'text', text: 'Read the' },
      { role: 'link', text: 'guide' },
      { role: 'text', text: 'before you' },
      { role: 'link', text: 'start' },
      { role: 'text', text: '.' },
    ]);
  });

  it('lists a paragraph of only links as the links (the studio case)', () => {
    const d = new JSDOM(
      '<body><p><a href="/s">Open StepWise</a> <a href="/a">About this app</a></p></body>',
    ).window.document;
    expect(buildReadingOrder(d)).toEqual([
      { role: 'link', text: 'Open StepWise' },
      { role: 'link', text: 'About this app' },
    ]);
  });

  it('still lists a paragraph without links as one text line', () => {
    const d = new JSDOM('<body><p>Hello <strong>bold</strong> world</p></body>').window.document;
    expect(buildReadingOrder(d)).toEqual([{ role: 'text', text: 'Hello bold world' }]);
  });

  it('announces images, buttons and fields inside a paragraph in place, and skips hidden ones', () => {
    const d = new JSDOM(
      '<body><p>Logo <img src="l.png" alt="Lens"> <img src="d.png" alt=""><span aria-hidden="true">x</span> then <button>Go</button><input type="hidden"><input aria-label="Name"></p></body>',
    ).window.document;
    expect(buildReadingOrder(d)).toEqual([
      { role: 'text', text: 'Logo' },
      { role: 'image', text: 'Lens' },
      { role: 'text', text: 'then' },
      { role: 'button', text: 'Go' },
      { role: 'form field (text)', text: 'Name' },
    ]);
  });

  it('reads the text of a presentational wrapper inside a paragraph', () => {
    const d = new JSDOM('<body><p>Call <span role="presentation">us</span> <span hidden>never</span>today</p></body>')
      .window.document;
    expect(buildReadingOrder(d)).toEqual([{ role: 'text', text: 'Call us today' }]);
  });

  // RAL.1-6: something not announced does not split the sentence.
  it('does not split a paragraph at a decorative image or a hidden input', () => {
    const d = new JSDOM(
      '<body><p>One <img src="x" alt=""> two</p><p>Name <input type="hidden" name="t"> please</p></body>',
    ).window.document;
    expect(buildReadingOrder(d)).toEqual([
      { role: 'text', text: 'One two' },
      { role: 'text', text: 'Name please' },
    ]);
  });

  // TR-AL-1: without a doctype a <table> does not close an open <p>, so an old
  // page's whole layout table sits inside the paragraph. Its headings, list
  // items and landmarks are still announced, as they were before.
  const LAYOUT_TABLE_BODY =
    '<body bgcolor="#ffffff"><p align="center"><table width="600"><tr><td>' +
    '<nav><a href="/">Home</a></nav><h1>Welcome</h1><p>Our <a href="/c">courses</a> are here.</p>' +
    '<h2>News</h2><ul><li>One</li><li><a href="/a">Two</a></li></ul>' +
    '<footer>Contact <a href="/m">us</a></footer></td></tr></table></body></html>';
  const LAYOUT_TABLE_ORDER = [
    { role: 'landmark: navigation', text: '' },
    { role: 'link', text: 'Home' },
    { role: 'heading', level: 1, text: 'Welcome' },
    { role: 'text', text: 'Our' },
    { role: 'link', text: 'courses' },
    { role: 'text', text: 'are here.' },
    { role: 'heading', level: 2, text: 'News' },
    { role: 'list item', text: 'One' },
    { role: 'list item', text: '' },
    { role: 'link', text: 'Two' },
    { role: 'landmark: contentinfo', text: '' },
    { role: 'link', text: 'us' },
  ];

  it('announces headings, list items and landmarks inside a paragraph (no doctype, layout table)', () => {
    const d = new JSDOM(`<html>${LAYOUT_TABLE_BODY}`).window.document;
    expect(d.compatMode).toBe('BackCompat');
    expect(d.querySelector('p[align] table')).not.toBeNull();
    expect(buildReadingOrder(d)).toEqual(LAYOUT_TABLE_ORDER);
  });

  it('reads the same layout table page with a doctype the same way', () => {
    const d = new JSDOM(`<!doctype html><html>${LAYOUT_TABLE_BODY}`).window.document;
    expect(d.querySelector('p[align] table')).toBeNull();
    expect(buildReadingOrder(d)).toEqual(LAYOUT_TABLE_ORDER);
  });

  it('shows a link with only a hidden image as an empty link', () => {
    const d = new JSDOM('<body><a href="/"><img src="l.png" alt="Home" aria-hidden="true"></a></body>')
      .window.document;
    expect(buildReadingOrder(d)).toEqual([{ role: 'link', text: '(empty link)' }]);
  });

  it('names a link from the alt text of its image', () => {
    const d = new JSDOM('<body><a href="/"><img src="l.png" alt="Home"></a></body>').window.document;
    expect(buildReadingOrder(d)).toEqual([{ role: 'link', text: 'Home' }]);
  });

  it('returns empty array when there is no body', () => {
    const d = new JSDOM('<html></html>').window.document;
    // jsdom always synthesizes a body, so force the edge case explicitly.
    Object.defineProperty(d, 'body', { value: null, configurable: true });
    expect(buildReadingOrder(d)).toEqual([]);
  });
});

describe('dom helpers', () => {
  it('describeElement prefers id, then class, then tag', () => {
    const d = new JSDOM('<div id="hero"></div><span class="a b"></span><p></p>').window.document;
    expect(describeElement(d.querySelector('div')!)).toBe('div#hero');
    expect(describeElement(d.querySelector('span')!)).toBe('span.a');
    expect(describeElement(d.querySelector('p')!)).toBe('p');
  });

  it('snippetOf truncates very long markup', () => {
    const long = `<div>${'x'.repeat(500)}</div>`;
    const d = new JSDOM(long).window.document;
    const snip = snippetOf(d.querySelector('div')!);
    expect(snip.length).toBeLessThanOrEqual(160);
  });

  it('accessibleName includes the alt text of images inside, with the text around them', () => {
    const d = new JSDOM('<a href="/">Go <img alt="home"> now<img alt=""><img></a>').window.document;
    expect(accessibleName(d.querySelector('a')!, d)).toBe('Go home now');
  });

  it('accessibleName puts spaces around an image name between words (RAL.1-7)', () => {
    const d = new JSDOM('<a href="/">Go<img alt="home">now</a>').window.document;
    expect(accessibleName(d.querySelector('a')!, d)).toBe('Go home now');
  });

  it('accessibleName resolves aria-labelledby', () => {
    const d = new JSDOM('<span id="lbl">Hello</span><button aria-labelledby="lbl"></button>')
      .window.document;
    expect(accessibleName(d.querySelector('button')!, d)).toBe('Hello');
  });
});
