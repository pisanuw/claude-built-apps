import { describe, expect, it } from 'vitest';
import { findLoginForm, findVideos, firstInside, inOneTag, isWordPress, readPage } from '../src/core/html';
import { findPrices } from '../src/core/price';
import type { StepId } from '../src/core/types';
import { ok, site, step } from './helpers';

/**
 * The readers that look for something in a page's text or raw HTML: they find
 * what they found before they were made linear, and a page built against them
 * does not hold the function.
 */

describe('what the readers find', () => {
  it('WordPress, from its paths or its generator tag', () => {
    const is = (html: string) => isWordPress(readPage(html));
    expect(is('<img src="/WP-content/a.png">')).toBe(true);
    expect(is('<script src="/wp-includes/a.js"></script>')).toBe(true);
    expect(is('<meta name="generator" content="WordPress 6.8">')).toBe(true);
    expect(is('<META content="x"\nNAME="Generator" CONTENT="wordpress">')).toBe(true);
    expect(is('<meta content="WordPress" name="generator">')).toBe(false);
    expect(is('<meta name="generator"><p>WordPress</p>')).toBe(false);
    expect(is('<meta name="description" content="WordPress">')).toBe(false);
  });

  it('words inside one tag, in order, with something between them', () => {
    expect(inOneTag('<meta a b>', '<meta', 'a', 'b')).toBe(true);
    expect(inOneTag('<metaa b>', '<meta', 'a', 'b')).toBe(false);
    expect(inOneTag('<p>x</p>', '<meta', 'a')).toBe(false);
  });

  it.each([
    ['1234,567 $', ['234,567 $']],
    ['1,234,567.89 €', ['1,234,567.89 €']],
    ['12345 kr', ['12345 kr']],
    ['1.2.3 $', ['2.3 $']],
    ['$5 €', ['$5']],
    ['5 $6 $7', ['$6', '$7']],
    ['$1 2 € $3 4 €', ['$1', '2 €', '$3', '4 €']],
    ['$' + '1'.repeat(20) + ' and 7 USD', ['$' + '1'.repeat(20), '7 USD']],
  ])('prices in "%s"', (text, raw) => {
    expect(findPrices(text).map((p) => p.raw)).toEqual(raw);
  });

  it('the first match inside each element, not the element itself', () => {
    const { root } = readPage('<div><i>1</i><div><b><i>2</i></b></div></div><div>none</div><i>3</i>');
    const divs = root.querySelectorAll('div');
    const inside = firstInside(root, divs, 'i, div');
    expect(divs.map((d) => inside.get(d))).toEqual(divs.map((d) => d.querySelector('i, div') ?? undefined));
    expect(firstInside(root, [], 'i').size).toBe(0);
  });

  it('the first form with a password field, and players with no video inside', () => {
    const doc = readPage(
      '<form><input name="s"></form><form action="/in"><p><input type="password" name="pw"></p></form>' +
        '<div class="tutor-video-player"><p></p></div><div class="tutor-video-player"><p><video src="a.mp4"></video></p></div>',
    );
    expect(findLoginForm(doc, 'https://a.com/')).toMatchObject({ action: 'https://a.com/in', passField: 'pw' });
    expect(findVideos(doc).map((v) => [v.provider, v.absent ?? false])).toEqual([['html5', false], ['other', true]]);
  });
});

describe('pages built against a reader', () => {
  // A clock is used here because the point is time, and nothing else shows it.
  // Each page takes a second at most. The bound is far above that, for a busy
  // machine, and far below what a reader that is not linear needs.
  const BOUND_MS = 10_000;

  it.each<[string, StepId, string]>([
    ['tags that never end', 'home', '<meta generator '.repeat(100_000)],
    ['one tag that never ends', 'home', '<meta ' + 'generator '.repeat(200_000)],
    ['a long list of prices', 'price', '$1 '.repeat(600_000)],
    ['one long number', 'price', '1'.repeat(1_000_000)],
    ['one long number in groups', 'price', '1' + ',111'.repeat(500_000)],
  ])('%s', async (_name, id, body) => {
    const page = `<html><head><title>Academy</title></head><body><p>Now $79</p>${body}`;
    const t = performance.now();
    const { result } = await step(id, site({ '/': ok(page), '/courses/c/': ok(page) }), { expectedPrice: '$79' });
    const ms = performance.now() - t;
    // Not cut: it is the reader that has to be quick here, not the page limits.
    expect(result.status).toBe(id === 'home' ? 'warn' : 'pass');
    expect(result.detail ?? '').not.toContain('Only the first part');
    expect(ms).toBeLessThan(BOUND_MS);
  }, 60_000);
});
