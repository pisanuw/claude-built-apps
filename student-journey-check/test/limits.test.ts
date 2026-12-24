import { parse } from 'node-html-parser';
import { describe, expect, it } from 'vitest';
import { priceText, readPage } from '../src/core/html';
import { cutPage, MAX_DEPTH, MAX_TAGS, removeAll } from '../src/core/limits';
import { PARTIAL_NOTE } from '../src/core/steps';
import { ok, site, step, wp } from './helpers';

// A generous bound, so that a slow machine does not fail the test.
const BOUND_MS = 5_000;

/** A page of n courses, as a course archive has them. */
const archive = (n: number) =>
  wp(`<ul>${Array.from({ length: n }, (_, i) => `<li><div><a href="/courses/c-${i}/"><img src="/${i}.jpg" alt=""></a><h3>Course ${i}</h3><del>$90</del> <span class="price">$79</span><p>Open now.</p></div></li>`).join('')}</ul>`);

describe('page limits', () => {
  it('leaves an ordinary page as it is, even a very long archive', () => {
    const page = archive(2500);
    expect(cutPage(page)).toEqual({ html: page, cut: false });
    expect(readPage(page).cut).toBe(false);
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
  const start = '<html><head><title>Academy</title></head><body><del>$90</del> <b>$79</b>';
  const pages: Array<[string, string]> = [
    ['deeply nested', start + '<div>'.repeat(30_000)],
    ['very many elements', start + '<script>1</script>'.repeat(MAX_TAGS)],
    ['deeply nested old prices', start + '<del>'.repeat(30_000)],
  ];

  it.each(pages)('a page with %s is read in part, quickly, and the step says so', async (_name, page) => {
    const t = performance.now();
    const { result } = await step('price', site({ '/courses/c/': ok(page) }), { expectedPrice: '$79' });
    const ms = performance.now() - t;
    // The result keeps its status; only the detail says the page was cut.
    expect(result).toMatchObject({ status: 'pass', detail: PARTIAL_NOTE });
    expect(ms).toBeLessThan(BOUND_MS);
  }, 120_000);

  it('reads prices only from the part before the cut', async () => {
    const page = `${start}${'<p>x</p>'.repeat(MAX_TAGS)}<b>$55</b>`;
    expect(priceText(readPage(page)).current).not.toContain('$55');
    const { result } = await step('price', site({ '/courses/c/': ok(page) }), { expectedPrice: '$55' });
    expect(result.status).toBe('fail');
    expect(result.detail).toBe(PARTIAL_NOTE);
  });

  it('adds the note after a detail the step already has', async () => {
    const { result } = await step('course', site({ '/courses/c/': ok(start + '<p>x</p>'.repeat(MAX_TAGS)) }));
    expect(result.detail).toBe(`No lesson links were found on the course page. ${PARTIAL_NOTE}`);
  });
});

describe('old prices', () => {
  it('reads an old price once when one crossed-out element sits in another', () => {
    expect(priceText(readPage('<p><del><span class="regular-price">$90</span></del> $79</p>'))).toEqual({ current: '$79', old: '$90' });
  });
});
