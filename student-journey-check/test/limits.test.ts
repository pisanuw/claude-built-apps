import { parse } from 'node-html-parser';
import { describe, expect, it } from 'vitest';
import { isWordPress, priceText, readPage } from '../src/core/html';
import { cutPage, MAX_DEPTH, MAX_DEPTH_SUM, MAX_TAGS, readWithout } from '../src/core/limits';
import { PARTIAL_NOTE } from '../src/core/steps';
import type { StepId } from '../src/core/types';
import { LOGIN_FORM, ok, site, SITE, step, wp } from './helpers';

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
  /** A course archive with the price in its footer. With `close` off, each card's badge has no end tag. */
  const cards = (n: number, close: boolean) =>
    wp(`<ul>${Array.from({ length: n }, (_, i) => `<li class="card"><div><a href="/courses/c-${i}/"><img src="/${i}.jpg"></a><span class="badge">New${close ? '</span>' : ''}<h3>Course ${i}</h3></div></li>`).join('')}</ul><footer>All courses: $79</footer>`);

  it.each([180, 250])('reads a page of %i cards whole when every card has one end tag missing', async (n) => {
    const page = cards(n, false);
    expect(cutPage(page)).toEqual({ html: page, cut: false });
    const run = async (html: string) => {
      const { result } = await step('price', site({ '/courses/c/': ok(html) }), { expectedPrice: '$79' });
      return { ...result, ms: 0 };
    };
    expect(await run(page)).toEqual(await run(cards(n, true)));
    expect(await run(page)).toMatchObject({ status: 'pass', headline: 'New customers see the price you expect ($79).' });
    expect((await run(page)).detail).toBeUndefined();
  });
});

describe('pages past a limit', () => {
  const start = '<html><head><title>Academy</title></head><body><del>$90</del> <b>$79</b>';
  const pages: Array<[string, string]> = [
    ['deeply nested', start + '<div>'.repeat(30_000)],
    ['very many elements', start + '<script>1</script>'.repeat(MAX_TAGS)],
    ['deeply nested old prices', start + '<del>'.repeat(30_000)],
  ];

  it.each(pages)('a page with %s is read in part, and the step says so', async (_name, page) => {
    const { result } = await step('price', site({ '/courses/c/': ok(page) }), { expectedPrice: '$79' });
    // The result keeps its status; only the detail says the page was cut.
    expect(result).toMatchObject({ status: 'pass', detail: PARTIAL_NOTE });
  }, 120_000);

  it('reads prices only from the part before the cut', async () => {
    const page = `${start}${'<p>x</p>'.repeat(MAX_TAGS)}<b>$55</b>`;
    expect(priceText(readPage(page)).current).not.toContain('$55');
    const { result } = await step('price', site({ '/courses/c/': ok(page) }), { expectedPrice: '$55' });
    expect(result).toMatchObject({ status: 'warn', headline: 'The price could not be checked: only the first part of this page was read.', detail: PARTIAL_NOTE });
    expect(result.advice).toBeUndefined();
  });

  it('adds the note after a detail the step already has', async () => {
    const { result } = await step('course', site({ '/courses/c/': ok(start + '<p>x</p>'.repeat(MAX_TAGS)) }));
    expect(result.detail).toBe(`No lesson links were found in the part of the page that was read. ${PARTIAL_NOTE}`);
  });

  it('a page longer than the transport reads says so too', async () => {
    const { result } = await step('price', site({ '/courses/c/': { ...ok(start), capped: true } }), { expectedPrice: '$79' });
    expect(result).toMatchObject({ status: 'pass', detail: PARTIAL_NOTE });
  });
});

describe('what is not found on a page read only in part', () => {
  const paths = { dashboardPath: '/d/', lessonPath: '/l/', quizPath: '/q/', certificatePath: '/z/', loginPath: '/in/' };
  const where: Record<StepId, string> = { home: '/', login: '/in/', dashboard: '/d/', course: '/courses/c/', lesson: '/l/', quiz: '/q/', certificate: '/z/', price: '/courses/c/' };
  const run = async (id: StepId, body: string, capped: boolean, config = {}) =>
    (await step(id, site({ [where[id]]: { ...ok(`<html><head><title>Academy</title></head><body>${body}</body></html>`), capped } }), { ...paths, ...config })).result;

  // Each row: the step, a page without what the step looks for, its answer when
  // the page was read whole, and its answer when it was read only in part.
  it.each<[StepId, string, string, string, Record<string, string>?]>([
    ['login', '', 'fail', 'The login form'],
    ['dashboard', '', 'warn', 'The student dashboard'],
    ['dashboard', LOGIN_FORM, 'fail', 'The student dashboard'],
    ['dashboard', '<div class="tutor-dashboard">', 'warn', 'Whether “Yoga” is on the dashboard', { courseTitle: 'Yoga' }],
    ['course', 'Add to Cart', 'warn', 'Whether the test student is enrolled'],
    ['course', '', 'warn', 'Whether the course title “Yoga” is on the page', { courseTitle: 'Yoga' }],
    ['lesson', '', 'pass', 'The lesson’s video'],
    ['lesson', '<video></video>', 'fail', 'The lesson’s video'],
    ['lesson', '<div class="tutor-video-player"></div>', 'fail', 'The lesson’s video'],
    ['quiz', '', 'warn', 'The quiz’s Start button'],
    ['certificate', '', 'warn', 'The certificate'],
    ['price', '', 'fail', 'The price', { expectedPrice: '$79' }],
    ['price', '$5', 'fail', 'The price', { expectedPrice: '$79' }],
    ['price', '<del>$79</del> $5', 'fail', 'The price', { expectedPrice: '$79' }],
  ])('%s with “%s”: "%s" on a whole page, never a fault of the site on a part', async (id, body, status, what, config) => {
    const whole = await run(id, body, false, config);
    expect(whole.status).toBe(status);
    expect(whole.headline).not.toContain('could not be checked');
    const part = await run(id, body, true, config);
    expect(part).toMatchObject({ status: 'warn', headline: `${what} could not be checked: only the first part of this page was read.`, detail: PARTIAL_NOTE });
    expect(part.advice).toBeUndefined();
  });

  it('the home page makes no claim about WordPress or Tutor LMS', async () => {
    expect((await run('home', '', true)).detail).toBe(`Whether it is a WordPress site could not be checked. ${PARTIAL_NOTE}`);
    expect((await run('home', '<img src="/wp-content/a.png">', true)).detail).toBe(PARTIAL_NOTE);
    expect((await run('home', '<img src="/wp-content/a.png">', false)).detail).toContain('Tutor LMS is not visible');
  });

  it('what is found still counts', async () => {
    const critical = await run('course', 'There has been a critical error on this website.', true);
    expect(critical).toMatchObject({ status: 'fail', detail: PARTIAL_NOTE });
    const denied = await run('lesson', 'You need to enroll in this course.', true);
    expect(denied.status).toBe('fail');
    const video = await run('lesson', '<iframe src="https://www.youtube.com/embed/"></iframe><video></video>', true);
    expect(video).toMatchObject({ status: 'fail', headline: 'The lesson opens, but its video will not play.' });
  });
});

describe('old prices', () => {
  it('reads an old price once when one crossed-out element sits in another', () => {
    expect(priceText(readPage('<p><del><span class="regular-price">$90</span></del> $79</p>'))).toEqual({ current: '$79', old: '$90' });
  });
});

describe('a page the transport stopped inside a tag', () => {
  const paths = { lessonPath: '/l/', dashboardPath: '/d/', loginPath: '/in/' };
  // The parser treats an open tag at the end differently inside an open <body>, so both are tried.
  const STARTS = ['<html><head><title>Academy</title></head><body><p>Hello</p>', '<p>Hello</p>'];
  const run = async (id: StepId, path: string, body: string, capped = true) => step(id, site({ [path]: { ...ok(body), capped } }), paths);
  /** The answer at every length of `tag`, from its "<" up to the character before its ">". */
  const atEachCut = async (id: StepId, path: string, before: string, tag: string) => {
    const answers = new Set<string>();
    for (const start of STARTS) {
      for (let n = 0; n < tag.length; n++) {
        const { result, state } = await run(id, path, start + before + tag.slice(0, n));
        answers.add(JSON.stringify([result.status, result.headline, result.detail, state.lessonUrl]));
      }
    }
    return [...answers].map((a) => JSON.parse(a) as unknown[]);
  };
  const noVideo = ['warn', 'The lesson’s video could not be checked: only the first part of this page was read.', PARTIAL_NOTE, null];

  it.each([
    '<iframe class="video" width="560" src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="A < B, <b" allowfullscreen>',
    '<IFRAME class=player data-src=https://www.youtube.com/embed/dQw4w9WgXcQ>',
    '<div class="tutor-video" data-plyr-provider="vimeo" data-plyr-embed-id="76979871">',
  ])('gives no failing video step, wherever in the tag it stopped: %s', async (tag) => {
    expect(await atEachCut('lesson', '/l/', '', tag)).toEqual([noVideo]);
    // The same start of a tag on a page that was read whole is the site's own mistake.
    expect((await run('lesson', '/l/', STARTS[1] + tag.slice(0, tag.search(/dQw4| data-plyr-embed/)), false)).result.status).toBe('fail');
  });

  it('keeps the videos before that tag, and a broken one still fails', async () => {
    const tag = '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ">';
    expect((await atEachCut('lesson', '/l/', `${tag}</iframe>`, tag)).map((a) => a[0])).toEqual(['pass']);
    expect((await atEachCut('lesson', '/l/', '<iframe src="https://www.youtube.com/embed/"></iframe>', tag)).map((a) => a[0])).toEqual(['fail']);
  });

  it('follows no lesson link with half an address', async () => {
    const before = '<a href="/lessons/one">1</a> You enrolled in this course';
    const answers = await atEachCut('course', '/courses/c/', before, '<a href="/lessons/second-lesson">');
    expect(answers.map((a) => a[3])).toEqual([`${SITE}/lessons/one`]);
    expect((await atEachCut('course', '/courses/c/', 'You enrolled in this course', '<a href="/lessons/second-lesson">')).map((a) => a[3])).toEqual([null]);
  });

  it('keeps text with a "<" that starts no tag, and what the raw HTML shows', () => {
    expect(readPage('<p>1 < 2 <3', true).text).toBe('1 < 2 <3');
    expect(readPage('1 < 2', true)).toMatchObject({ text: '1 < 2', cut: true });
    expect(readPage('<p>a</p></p', true).text).toBe('a');
    expect(readPage('<p>a</p><!-- b', true).text).toBe('a');
    expect(readPage('<p>a</p><!', true).text).toBe('a');
    expect(readPage('<iframe src="x', true).root.querySelector('iframe')).toBeNull();
    expect(readPage('<p>a</p><', true).text).toBe('a');
    const doc = readPage('<p>a</p><link href="/wp-content/x', true);
    expect(doc).toMatchObject({ text: 'a', html: '<p>a</p><link href="/wp-content/x', cut: true });
    expect(isWordPress(doc)).toBe(true);
    expect(readPage('<p>a</p>', true).cut).toBe(true);
    expect(readPage('<p>a</p>').cut).toBe(false);
  });
});
