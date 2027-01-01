import { TextNode } from 'node-html-parser';
import { describe, expect, it, vi } from 'vitest';
import { blockedReason, extractFacts } from '../src/core/extract';
import { firstInside, inOneTag, labelText, readPage } from '../src/core/html';
import { addressesIn, cleanEmail, findAddresses, findEmails, findNames, nameFromCopyright } from '../src/core/identity';
import { readProducts } from '../src/core/products';
import { cleanUrl } from '../src/core/urls';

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

  it('every offer of a product and its variants, in page order, however many there are', () => {
    const node = {
      '@type': 'ProductGroup',
      offers: [{ price: 1 }, null, { offers: [{ price: 2 }, { price: 3 }] }],
      hasVariant: [{ offers: { price: 4 }, hasVariant: [{ offers: [{ price: 5 }] }] }, null, 'x', { offers: [{ lowPrice: '6' }] }],
    };
    const { root } = readPage('');
    expect(readProducts(root, [node, node]).structuredPrices).toEqual([1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6]);
    const many = Array.from({ length: 300_000 }, () => ({ price: 7 }));
    expect(readProducts(root, [{ '@type': 'Product', offers: { offers: many } }]).structuredPrices).toHaveLength(300_000);
    expect(readProducts(root, [{ '@type': 'Product', hasVariant: [{ offers: many }] }]).structuredPrices).toHaveLength(300_000);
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

  it('the sale price of a WooCommerce product, only when it is in an ins in a p.price', () => {
    const amount = (n: number) => `<span><bdi class="a woocommerce-Price-amount">$${n}</bdi></span>`;
    const price = (html: string) => readProducts(readPage(html).root, []).offers[0]?.price;
    const sale = `<p class="x price"><del>${amount(90)}</del> <ins>${amount(70)}</ins></p>`;
    expect(price(sale)).toBe(70);
    // The first one in page order, past an ins with no amount in it.
    expect(price(`<p class="price"><ins>new</ins></p>${sale}<p class="price"><ins>${amount(60)}</ins></p>`)).toBe(70);
    expect(price(`<p class="price"><del>${amount(90)}</del><b><ins><i><ins>${amount(65)}</ins></i></ins></b></p>`)).toBe(65);
    // An ins around the p.price, in another kind of price, or an amount that is the ins itself: the first amount counts.
    expect(price(`<ins><p class="price">${amount(90)}${amount(70)}</p></ins>`)).toBe(90);
    expect(price(`<div class="price">${amount(90)}<ins>${amount(70)}</ins></div>`)).toBe(90);
    expect(price(`<p class="price">${amount(90)}<ins class="woocommerce-Price-amount">$70</ins></p>`)).toBe(90);
    expect(price(`<ins>${amount(50)}</ins><p><ins>${amount(60)}</ins></p><p class="price">${amount(90)}</p>`)).toBe(90);
  });

  it('the text of an element that several price selectors match once', () => {
    const text = vi.spyOn(TextNode.prototype, 'text', 'get');
    const { root } = readPage('<div class="price product-price product__price">Ask us</div><div class="price">$5</div>');
    text.mockClear();
    expect(readProducts(root, []).offers).toMatchObject([{ price: 5 }]);
    expect(text).toHaveBeenCalledTimes(2);
    text.mockRestore();
  });

  it('a link without its tracking parameters, the others as they were', () => {
    const clean = (query: string) => cleanUrl(`https://shop.com/a${query}`);
    // Nothing to drop: the query is not touched.
    for (const query of ['', '?', '?a', '?a=&b', '?a=b+c&a=b%20c&%7E=~', '?&&a=1']) expect(clean(query)).toBe(`https://shop.com/a${query}`);
    expect(clean('?utm_source=x&a=2&b&a=1&fbclid=1&UTM_X&c=d%20e+f&é=%26#top')).toBe('https://shop.com/a?a=2&b=&a=1&c=d+e+f&%C3%A9=%26');
    expect(clean('?gclid=1&gclid=2')).toBe('https://shop.com/a');
  });

  it('a street written as one word, up to 60 letters before its ending', () => {
    const found = (text: string) => findAddresses(readPage(`<address>${text}</address>`).root, [], []).map((a) => a.text);
    for (const street of ['Hauptstraße 5', 'Königstraße 12', 'Übergasse 1', 'Bürgermeisterschmidtstrasse 101', 'Schlossplatz 2', 'Steinweg 7', 'Auweg 5', 'Crééweg 5', `B${'a'.repeat(60)}allee 3`]) expect(found(street)).toEqual([street]);
    for (const other of ['Weg 5', 'Xweg 5', 'Hauptstraße', `B${'a'.repeat(61)}allee 3`]) expect(found(other)).toEqual([]);
  });

  it('an address with a percent sign that starts no escape', () => {
    expect(cleanEmail('100%@shop.com')).toBe('100%@shop.com');
    expect(cleanEmail('mailto:hi@shop.com?subject=50% off')).toBe('hi@shop.com');
    expect(cleanEmail('mailto:hi%40shop.com')).toBe('hi@shop.com');
    // An odd percent sign after the address does not keep the address from being decoded.
    for (const link of ['mailto:hi%40shop.com?subject=50% off', 'mailto:%20hi@shop.com?subject=50% off', 'mailto:hi%40shop.com%3Fsubject=x?body=%', 'MAILTO:Hi%40Shop.com?cc=%E9', 'mailto%3Ahi@shop.com?a=%']) expect(cleanEmail(link)).toBe('hi@shop.com');
    expect(cleanEmail('mailto:hi@shop.com%3Fsubject=Hello')).toBe('hi@shop.com');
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

describe('time in proportion to the page', () => {
  /**
   * The time of `work` on an input of four times the size, over the time of four
   * runs on the small one: about 1 when the time follows the size, about 4 when
   * it follows its square. The best of a few rounds, so that a busy machine does
   * not count, and no limit in seconds.
   */
  const growth = <T>(make: (size: number) => T, work: (input: T) => unknown, size: number) => {
    const small = make(size);
    const large = make(size * 4);
    const time = (run: () => void) => {
      const t = performance.now();
      run();
      return performance.now() - t;
    };
    const best = { small: Infinity, large: Infinity };
    for (let round = 0; round < 7; round++) {
      best.small = Math.min(best.small, time(() => [1, 2, 3, 4].forEach(() => work(small))));
      best.large = Math.min(best.large, time(() => work(large)));
    }
    return best.large / best.small;
  };

  it('a link', () => {
    const make = (n: number) => `https://shop.com/?${Array.from({ length: n }, (_, i) => `utm_${i}=1`).join('&')}`;
    expect(cleanUrl(make(3))).toBe('https://shop.com/');
    expect(growth(make, (url) => cleanUrl(url), 1_500)).toBeLessThan(2);
  }, 60_000);

  it('an address block', () => {
    const make = (n: number) => readPage(`<address>${'aé'.repeat(n)}</address>`).root;
    expect(growth(make, (root) => findAddresses(root, [], []), 8_000)).toBeLessThan(2);
  }, 60_000);

  it('a sale price', () => {
    const make = (n: number) => readPage('<ins>'.repeat(n) + '<b class="woocommerce-Price-amount">x</b>'.repeat(300) + '</ins>'.repeat(n)).root;
    expect(growth(make, (root) => readProducts(root, []), 150)).toBeLessThan(2);
  }, 60_000);

  it('product data with variants', () => {
    const make = (n: number) => {
      let node: Record<string, unknown> = { '@type': 'Product', offers: Array.from({ length: n * 30 }, () => ({})) };
      for (let i = 0; i < n; i++) node = { '@type': 'Product', hasVariant: [node] };
      return [node];
    };
    const { root } = readPage('');
    expect(growth(make, (ld) => readProducts(root, ld), 200)).toBeLessThan(2);
  }, 60_000);
});
