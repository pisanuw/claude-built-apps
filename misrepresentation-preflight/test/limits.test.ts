import { parse } from 'node-html-parser';
import { describe, expect, it } from 'vitest';
import { cutPage, MAX_DEPTH, MAX_TAGS, removeAll } from '../src/core/limits';
import { extractFacts, PARTIAL_NOTE } from '../src/core/extract';
import { markdownReport } from '../src/core/report';
import { facts } from './helpers';

// A generous bound, so that a slow machine does not fail the test.
const BOUND_MS = 5_000;

/** A page of n products, as a store's listing page has them. */
const listing = (n: number) =>
  `<html><head><title>All products</title></head><body><ul>${Array.from({ length: n }, (_, i) => `<li><div><a href="/products/p-${i}"><img src="/${i}.jpg" alt=""></a><h3>Product ${i}</h3><span class="price">$${i}.00</span><p>In stock.</p></div></li>`).join('')}</ul><footer>Email us: hi@shop.com</footer></body></html>`;

describe('page limits', () => {
  it('leaves an ordinary page as it is, even a very long listing', () => {
    const page = listing(2500);
    expect(cutPage(page)).toEqual({ html: page, cut: false });
    const f = extractFacts(page, 'https://shop.com/collections/all', 200);
    expect(f.partial).toBeUndefined();
    expect(f.emails).toEqual(['hi@shop.com']);
  });

  it('cuts at the first tag past the tag limit, counting end tags and comments', () => {
    expect(cutPage('<p>1</p><!-- c --><p>2</p>', { maxTags: 3 })).toEqual({ html: '<p>1</p><!-- c -->', cut: true });
    expect(cutPage('<p>1</p><!-- c --><p>2</p>', { maxTags: 5 }).cut).toBe(false);
    expect(cutPage('1 < 2 <3 << 4 <', { maxTags: 0 }).cut).toBe(false);
  });

  it('cuts at the first element past the depth limit', () => {
    expect(cutPage('<b>a</b><div><div><i>x</i></div></div><p>y</p>', { maxDepth: 2 })).toEqual({ html: '<b>a</b><div><div>', cut: true });
    expect(cutPage('<div><div><i>x</i></div></div>', { maxDepth: 3 }).cut).toBe(false);
  });

  it('cuts where the depths add up past their limit', () => {
    // Depths in page order: p 1, its text 2, p 1, its text 2.
    expect(cutPage('<p>1</p><p>2</p>', { maxDepthSum: 3 })).toEqual({ html: '<p>1</p>', cut: true });
    expect(cutPage('<p>1</p><p>2</p>', { maxDepthSum: 6 }).cut).toBe(false);
  });

  it('sees nesting that end tags of other elements do not close', () => {
    const page = '<div><span>x</div>'.repeat(MAX_DEPTH);
    expect(cutPage(page).cut).toBe(true);
  });

  it('removes the same elements as the parser’s own remove(), and returns the outer ones in order', () => {
    const page = '<i>1</i><p>a<i>2<b>x</b><i>3</i></i>b</p><div><p><i>4</i></p></div>';
    const one = parse(page);
    for (const el of one.querySelectorAll('i, b')) el.remove();
    const other = parse(page);
    expect(removeAll(other, 'i, b').map((el) => el.toString())).toEqual(['<i>1</i>', '<i>2<b>x</b><i>3</i></i>', '<i>4</i>']);
    expect(other.toString()).toBe(one.toString());
    expect(removeAll(other, 'i')).toEqual([]);
  });
});

describe('pages past a limit', () => {
  const start = '<html><head><title>Shop</title></head><body><p>Email us: hi@shop.com</p>';
  it.each([
    ['deeply nested', start + '<div>'.repeat(30_000)],
    ['very many elements', start + '<script>1</script>'.repeat(MAX_TAGS)],
  ])('a page with %s is read in part, quickly, and says so', (_name, page) => {
    const t = performance.now();
    const f = extractFacts(page, 'https://shop.com/', 200);
    const ms = performance.now() - t;
    expect(f.partial).toBe(PARTIAL_NOTE);
    expect(f.title).toBe('Shop');
    expect(f.emails).toEqual(['hi@shop.com']);
    expect(ms).toBeLessThan(BOUND_MS);
  }, 120_000);

  it('the Markdown report says which page was read in part', () => {
    const report = markdownReport({
      site: 'https://shop.com/', checkedAt: '2026-12-24T10:00:00.000Z', errors: [], skippedByRobots: [], readDespiteRobots: [], findings: [],
      pages: [facts('https://shop.com/', { kind: 'home', partial: PARTIAL_NOTE }), facts('https://shop.com/a')],
    });
    expect(report).toContain(`https://shop.com/. ${PARTIAL_NOTE}`);
    expect(report.split(PARTIAL_NOTE)).toHaveLength(2);
  });
});
