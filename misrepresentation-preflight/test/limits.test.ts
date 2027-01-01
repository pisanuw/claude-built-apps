import { parse } from 'node-html-parser';
import { describe, expect, it } from 'vitest';
import { cutPage, MAX_DEPTH, MAX_DEPTH_SUM, MAX_TAGS, readWithout } from '../src/core/limits';
import { extractFacts, PARTIAL_NOTE } from '../src/core/extract';
import { markdownReport } from '../src/core/report';
import { runChecks } from '../src/core/checks';
import { fetchFacts } from '../src/server/http';
import { cleanStore, facts } from './helpers';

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

  // One page for each limit, past that limit alone. What is cut is checked, not
  // the time: the limits bound the work, and a clock fails at random on a busy
  // machine.
  it.each([
    ['tags', '<p>x</p>'.repeat(MAX_TAGS / 2 + 1)],
    ['depth', '<div>'.repeat(MAX_DEPTH + 1)],
    ['sum of depths', '<div>'.repeat(MAX_DEPTH - 1) + '<br>'.repeat(MAX_DEPTH_SUM / MAX_DEPTH)],
  ])('cuts a page past the default limit on its %s, to one within all of them', (_name, page) => {
    const first = cutPage(page);
    expect(first.cut).toBe(true);
    expect(first.html.length).toBeGreaterThan(page.length / 5);
    expect(page.startsWith(first.html)).toBe(true);
    expect(cutPage(first.html)).toEqual({ html: first.html, cut: false });
  });

  it('reads the page without some elements as if they were removed, and puts them back', () => {
    const page = '<i>1</i><p>a<i>2<b>x</b><i>3</i></i>b</p><div><p><i>4</i></p></div>';
    const removed = parse(page);
    for (const el of removed.querySelectorAll('i, b')) el.remove();
    const root = parse(page);
    const left = readWithout(root, 'i, b', (outer) => [root.toString(), ...outer.map((el) => el.toString())]);
    expect(left).toEqual([removed.toString(), '<i>1</i>', '<i>2<b>x</b><i>3</i></i>', '<i>4</i>']);
    expect(root.toString()).toBe(page);
    expect(readWithout(root, 'u', (outer) => outer)).toEqual([]);
    expect(() =>
      readWithout(root, 'i', () => {
        throw new Error('stop');
      }),
    ).toThrow('stop');
    expect(root.toString()).toBe(page);
  });
});

describe('small mistakes on ordinary pages', () => {
  /** A shop's home page. With `close` off, each card's badge has no end tag. */
  const shop = (cards: number, close: boolean) =>
    `<html><head><title>Fern</title></head><body><ul>${Array.from({ length: cards }, (_, i) => `<li class="card"><div><a href="/products/p-${i}"><img src="/${i}.jpg"></a><span class="badge">New${close ? '</span>' : ''}<h3>Product ${i}</h3><span class="price">$${i}.00</span></div></li>`).join('')}</ul><footer><a href="/pages/returns">Returns policy</a> <a href="/pages/shipping">Shipping</a> Email hi@fern-shop.com. © 2026 Fern Shop</footer></body></html>`;

  it.each([180, 250])('reads a shop of %i cards whole when every card has one end tag missing', (cards) => {
    const page = shop(cards, false);
    expect(cutPage(page)).toEqual({ html: page, cut: false });
    // The facts are those of the same page with its end tags in place, footer included.
    const f = extractFacts(page, 'https://fern-shop.com/', 200);
    expect(f).toEqual(extractFacts(shop(cards, true), 'https://fern-shop.com/', 200));
    expect(f.partial).toBeUndefined();
    expect(f.emails).toEqual(['hi@fern-shop.com']);
    expect(f.names).toEqual([{ name: 'Fern Shop', source: 'copyright line' }]);
    expect(f.links).toHaveLength(cards + 2);
    expect(f.links.at(-1)).toEqual({ url: 'https://fern-shop.com/pages/shipping', text: 'Shipping' });
  });
});

describe('pages past a limit', () => {
  const start = '<html><head><title>Shop</title></head><body><p>Email us: hi@shop.com</p>';
  it.each([
    ['deeply nested', start + '<div>'.repeat(30_000)],
    ['very many elements', start + '<script>1</script>'.repeat(MAX_TAGS)],
  ])('a page with %s is read in part and says so', (_name, page) => {
    const f = extractFacts(page, 'https://shop.com/', 200);
    expect(f.partial).toBe(PARTIAL_NOTE);
    expect(f.title).toBe('Shop');
    expect(f.emails).toEqual(['hi@shop.com']);
  }, 120_000);

  it('a page longer than the transport reads says so too', async () => {
    const answer = (capped: boolean) => async () => ({ status: 200, headers: { 'content-type': 'text/html' }, text: start, capped });
    expect(await fetchFacts('https://shop.com/', 'https://shop.com/', answer(true))).toMatchObject({ title: 'Shop', partial: PARTIAL_NOTE });
    expect(await fetchFacts('https://shop.com/', 'https://shop.com/', answer(false))).toMatchObject({ title: 'Shop', partial: undefined });
  });

  it('every finding that something is missing says a page was read in part', () => {
    const find = (partial?: string) => runChecks({ pages: [facts('https://shop.com/', { kind: 'home', partial }), facts('https://shop.com/products/a', { kind: 'product', partial })], errors: [] });
    const ids = ['pages:no-contact', 'pages:no-shipping', 'pages:no-returns', 'pages:no-address', 'data:missing', 'pages:no-terms'];
    const partly = find(PARTIAL_NOTE);
    expect(partly.map((f) => f.id)).toEqual(ids);
    // Of the two pages, only the product page counts for its missing data.
    for (const f of partly) expect(f.detail).toContain(`${f.id === 'data:missing' ? '1 page was' : '2 pages were'} read only in part, so this may be in the part that was not read`);
    for (const f of find()) expect(f.detail).not.toContain('in part');
    const [home, ...rest] = cleanStore();
    const one = runChecks({ pages: [{ ...home, partial: PARTIAL_NOTE }, ...rest.filter((p) => p.kind === 'contact' || p.kind === 'shipping')], errors: [] });
    expect(one.map((f) => f.id)).toEqual(['pages:no-returns', 'pages:no-terms']);
    expect(one[0].detail).toContain('1 page was read only in part');
    // A product page read whole says nothing of another page that was cut.
    const other = runChecks({ pages: [{ ...home, partial: PARTIAL_NOTE }, ...rest, facts('https://shop.com/products/a', { kind: 'product' })], errors: [] });
    expect(other.map((f) => f.id)).toEqual(['data:missing']);
    expect(other[0].detail).not.toContain('in part');
  });

  it('so does every finding that a Merchant Center detail is not on the store', () => {
    const [home] = cleanStore();
    const settings = { phone: '(828) 555-0199', email: 'me@other.com', businessName: 'Fern', postcode: '99999' };
    const find = (partial?: string) => runChecks({ pages: [{ ...home, partial }], errors: [], settings }).filter((f) => f.id.startsWith('contact:mc-'));
    const partly = find(PARTIAL_NOTE);
    expect(partly.map((f) => f.id).sort()).toEqual(['contact:mc-address', 'contact:mc-email', 'contact:mc-name', 'contact:mc-phone']);
    for (const f of partly) expect(f.detail).toMatch(/\. 1 page was read only in part, so this may be in the part that was not read/);
    expect(find()).toEqual(partly.map((f) => ({ ...f, detail: f.detail.replace(/ 1 page was read only in part.*$/, '') })));
  });

  it('the Markdown report says which page was read in part', () => {
    const report = markdownReport({
      site: 'https://shop.com/', checkedAt: '2026-12-24T10:00:00.000Z', errors: [], skippedByRobots: [], readDespiteRobots: [], findings: [],
      pages: [facts('https://shop.com/', { kind: 'home', partial: PARTIAL_NOTE }), facts('https://shop.com/a')],
    });
    expect(report).toContain(`https://shop.com/. ${PARTIAL_NOTE}`);
    expect(report.split(PARTIAL_NOTE)).toHaveLength(2);
  });
});
