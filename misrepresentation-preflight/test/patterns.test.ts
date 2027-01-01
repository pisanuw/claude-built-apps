import { TextNode } from 'node-html-parser';
import { describe, expect, it, vi } from 'vitest';
import { blockedReason, extractFacts } from '../src/core/extract';
import { firstInside, inOneTag, labelText, readPage } from '../src/core/html';
import { addressesIn, cleanEmail, findAddresses, findEmails, findNames, nameFromCopyright } from '../src/core/identity';
import { readProducts } from '../src/core/products';

/**
 * The readers that look for something in a page's text or raw HTML: they find
 * what they found before they were made linear, and a page built against them
 * does not hold the function.
 */

describe('what the readers find', () => {
  it('addresses in a line, also when they touch', () => {
    const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi;
    for (const line of [
      'Write to Hi@Shop.co.uk, or sales+eu@shop.com.', 'a@b.com_c@d.com', 'a@b.com.c@d.com', 'a@@b.com', '@b.com', 'a@b', 'a@b c@d.org', 'x@y.z@w.com', 'é@b.com', 'éa@b.com', '',
    ]) {
      expect(addressesIn(line)).toEqual(line.match(EMAIL) ?? []);
    }
    expect(addressesIn('a@b.com_c@d.com')).toEqual(['a@b.com', '_c@d.com']);
  });

  it('a name in a copyright line, without the marks after it', () => {
    expect(nameFromCopyright('© 2026 Oak, Ash and Co., .')).toBe('Oak, Ash and Co');
    expect(nameFromCopyright('© 2026, Juniper & Pine. Powered by Shopify')).toBe('Juniper & Pine');
  });

  it('words inside one tag, in order', () => {
    expect(inOneTag('<a><FORM id="x" action="/password">', '<form', 'action="/password"')).toBe(true);
    expect(inOneTag('<form id="x"><p action="/password">', '<form', 'action="/password"')).toBe(false);
    expect(inOneTag('<formaction="/password">', '<form', 'action="/password"')).toBe(false);
    expect(inOneTag('action="/password" <form >', '<form', 'action="/password"')).toBe(false);
    expect(blockedReason('<form method="post"\n action="/Password">', '', 'https://s.com/')).toMatch(/password/);
  });

  it('the text of a label, or its start when it is longer than a label can be', () => {
    const { root } = readPage('<a>One &amp; two<br><b>three</b><script>4 &amp; 5</script></a><button>' + 'word '.repeat(20_000) + '</button>');
    const [a] = root.querySelectorAll('a');
    expect(labelText(a)).toBe('One & two\nthree4 &amp; 5');
    expect(labelText(a)).toBe(a.text);
    const [button] = root.querySelectorAll('button');
    expect(labelText(button)).toBe(button.text.slice(0, 50_000));
  });

  it.each([
    ['white space', ' '.repeat(45_000)],
    ['an inline script', `<script>${'a = b; '.repeat(6_000)}</script>`],
  ])('a price after %s, and a button and a link after white space', (_name, before) => {
    const space = ' '.repeat(45_000);
    const f = extractFacts(
      `<p class="price">${before}$79.00</p><div class="related"><span class="price">$5.00</span></div><button>${space}Add to cart</button><a href="/returns">${space}Returns policy</a>`,
      'https://shop.com/products/oak',
      200,
    );
    expect(f.offers).toEqual([{ source: 'page text', price: 79, currency: 'USD', availability: 'in stock' }]);
    expect(f.links).toEqual([{ url: 'https://shop.com/returns', text: 'Returns policy' }]);
  });

  it('the text of an element that several price selectors match once', () => {
    const text = vi.spyOn(TextNode.prototype, 'text', 'get');
    const { root } = readPage('<div class="price product-price product__price">Ask us</div><div class="price">$5</div>');
    text.mockClear();
    expect(readProducts(root, []).offers).toMatchObject([{ price: 5 }]);
    expect(text).toHaveBeenCalledTimes(2);
    text.mockRestore();
  });

  it('an address with a percent sign that starts no escape', () => {
    expect(cleanEmail('100%@shop.com')).toBe('100%@shop.com');
    expect(cleanEmail('mailto:hi@shop.com?subject=50% off')).toBe('hi@shop.com');
    expect(cleanEmail('mailto:hi%40shop.com')).toBe('hi@shop.com');
    const { root, lines } = readPage('<a href="mailto:Hi@shop.com?body=%">Write</a><p>100%@shop.com</p>');
    expect(findEmails(root, lines)).toEqual(['hi@shop.com', '100%@shop.com']);
  });

  it('the first match inside each element, not the element itself', () => {
    const { root } = readPage('<div><i>1</i><div><b><i>2</i></b></div></div><div>none</div><i>3</i>');
    const divs = root.querySelectorAll('div');
    const inside = firstInside(root, divs, 'i, div');
    expect(divs.map((d) => inside.get(d))).toEqual(divs.map((d) => d.querySelector('i, div') ?? undefined));
    expect(firstInside(root, [], 'i').size).toBe(0);
  });

  it('product data in a page’s markup, one product inside another included', () => {
    const { root } = readPage(
      '<div itemtype="https://schema.org/Product"><b itemprop="name">Oak <i>table</i></b><meta itemprop="priceCurrency" content="EUR"><link itemprop="availability" href="https://schema.org/InStock">' +
        '<div itemtype="https://schema.org/Product"><b itemprop="name">Leg</b><span itemprop="price">12.50</span></div></div><div itemtype="https://schema.org/Product"></div>',
    );
    const { offers, structuredPrices, productSchemaCount } = readProducts(root, []);
    expect(offers).toMatchObject([
      { name: 'Oak table', price: 12.5, currency: 'EUR', availability: 'in stock' },
      { name: 'Leg', price: 12.5, currency: undefined, availability: undefined },
      { name: undefined, price: undefined },
    ]);
    expect(structuredPrices).toEqual([12.5, 12.5]);
    expect(productSchemaCount).toBe(3);
  });

  it('each address and name once, with the line breaks of an address block', () => {
    const { root, lines } = readPage('<address>Oak Shop<br>12 High Street<p>Leeds LS1 4AP</p></address>');
    const store = { '@type': 'Store', name: 'Oak', address: ['1 Main Street 12345', '1 Main Street 12345'] };
    expect(findAddresses(root, lines, [store])).toMatchObject([
      { text: '1 Main Street 12345', source: 'structured data' },
      { text: 'Oak Shop 12 High Street Leeds LS1 4AP', postcode: 'LS14AP', source: 'address block' },
      { text: '12 High Street', source: 'page text' },
    ]);
    expect(findNames(root, [], [], [store, store])).toEqual([{ name: 'Oak', source: 'structured data' }]);
  });
});

describe('pages built against a reader', () => {
  // A clock is used here because the point is time, and nothing else shows it.
  // Each page takes a fraction of a second. The bound is far above that, for a
  // busy machine, and far below what a reader that is not linear needs.
  const BOUND_MS = 10_000;
  const TEXT = 'word '.repeat(500_000);
  const inside = (tag: string, n: number, text = TEXT) => `<${tag}>`.repeat(n) + text + `</${tag.split(' ')[0]}>`.repeat(n);

  it.each([
    ['one long word', 'a'.repeat(1_000_000)],
    ['one long number', '1'.repeat(1_000_000)],
    ['a long copyright line', `<footer>© Oak${','.repeat(1_000_000)}x</footer>`],
    ['tags that never end', '<form '.repeat(110_000)],
    ['links around the whole text', Array.from({ length: 1_500 }, (_, i) => `<a href="/${i}">`).join('') + TEXT + '</a>'.repeat(1_500)],
    ['phone links around the whole text', inside('a href="tel:1"', 1_500)],
    ['address blocks around the whole text', inside('address', 1_500)],
    ['buttons around the whole text', inside('button', 1_500)],
    ['prices around the whole text', inside('div class="price product-price"', 1_500, 'no 1 '.repeat(500_000))],
  ])('%s', (_name, body) => {
    const page = `<html><head><title>Shop</title></head><body><p>Email us: hi@shop.com</p>${body}`;
    const t = performance.now();
    const f = extractFacts(page, 'https://shop.com/', 200);
    const ms = performance.now() - t;
    // Not cut: it is the reader that has to be quick here, not the page limits.
    expect(f).toMatchObject({ title: 'Shop', emails: ['hi@shop.com'], partial: undefined });
    expect(ms).toBeLessThan(BOUND_MS);
  }, 60_000);
});
