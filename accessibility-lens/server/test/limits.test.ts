import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { analyzeHtml } from '../src/engine/analyze.js';
import {
  accessibleName,
  describeElement,
  hasText,
  isExcludedFromName,
  snippetOf,
  textStart,
  visibleText,
} from '../src/engine/dom.js';
import { contrastRule } from '../src/engine/rules/contrast.js';
import { formLabelRule } from '../src/engine/rules/formLabel.js';
import {
  cut,
  cutNote,
  cutPage,
  findLimit,
  ID_MAX,
  MAX_DEPTH,
  NAME_MAX,
  PAGE_LIMITS,
  type PageLimits,
} from '../src/engine/limits.js';
import { lastValue, styleValue } from '../src/engine/color.js';

const T = '2026-12-17T00:00:00Z';
// Limits so large that nothing is cut: the page is analyzed whole, as before
// the limits existed.
const NO_LIMITS: PageLimits = { maxDepth: 1e9, maxElements: 1e9, maxDepthSum: 1e12 };

const page = (body: string): string =>
  `<!doctype html><html lang="en"><head><title>t</title></head><body>${body}</body></html>`;
const nest = (open: string, close: string, n: number, inner = ''): string =>
  open.repeat(n) + inner + close.repeat(n);
const doc = (html: string): Document => new JSDOM(html).window.document;

/** Elements, deepest level and depth sum of the tree jsdom builds (template content inside its template). */
function treeSize(html: string): { elements: number; maxDepth: number; depthSum: number } {
  const d = doc(html);
  let elements = 0;
  let maxDepth = 0;
  let depthSum = 0;
  const stack: Array<[Node, number]> = [[d, 0]];
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if (node.nodeType === 1) {
      elements++;
      depthSum += depth;
      maxDepth = Math.max(maxDepth, depth);
    }
    const childDepth = node.nodeType === 1 ? depth + 1 : 1;
    for (let c = node.firstChild; c; c = c.nextSibling) stack.push([c, childDepth]);
    const content = node.nodeType === 1 ? (node as HTMLTemplateElement).content : undefined;
    if (content) for (let c = content.firstChild; c; c = c.nextSibling) stack.push([c, childDepth]);
  }
  return { elements, maxDepth, depthSum };
}

/** Median of a few runs, in milliseconds. */
function time(fn: () => void, runs = 3): number {
  return timeFresh(() => undefined, fn, runs);
}

/**
 * Median of a few runs of `fn` on a fresh value from `setup` each time (the
 * name and text caches are per element), timing only `fn`.
 */
function timeFresh<S>(setup: () => S, fn: (s: S) => void, runs = 3): number {
  const t: number[] = [];
  for (let i = 0; i < runs; i++) {
    const value = setup();
    const start = performance.now();
    fn(value);
    t.push(performance.now() - start);
  }
  return t.sort((a, b) => a - b)[Math.floor(runs / 2)];
}

describe('depth limit', () => {
  // <html> is level 1 and <body> level 2, so n nested elements in the body
  // reach level n + 2.
  const under = MAX_DEPTH - 2;

  it('a page nested just under the limit gives the same report as with no limits', () => {
    for (const [open, close, inner, n] of [
      ['<span style="color:#949494">x', '</span>', '', under],
      ['<div role="button">', '</div>', 'x', under],
      // Two levels per repeat.
      ['<a href="/y"><i>', '</i></a>', 'x', under / 2],
    ] as const) {
      const html = page(nest(open, close, n, inner));
      const limited = analyzeHtml(html, 'u', T);
      expect(limited.cut).toBeNull();
      expect(limited).toEqual(analyzeHtml(html, 'u', T, { limits: NO_LIMITS }));
    }
  });

  it('keeps every finding of 510 nested low-contrast spans', () => {
    const report = analyzeHtml(page(nest('<span style="color:#949494">x', '</span>', under)), 'u', T);
    expect(report.issues.filter((i) => i.ruleId === 'contrast')).toHaveLength(under);
  });

  it('cuts a page nested past the limit and says so', () => {
    const report = analyzeHtml(page(nest('<span style="color:#949494">x', '</span>', 3000)), 'u', T);
    expect(report.cut).toMatch(/^Only part of this page was checked: it nests elements more than 512 levels deep/);
    expect(report.cut).toMatch(/a good score here does not mean the page passes/);
    expect(report.issues.filter((i) => i.ruleId === 'contrast')).toHaveLength(under);
  });

  it('a link around a cut page still reads as a link', () => {
    const report = analyzeHtml(page(`<a href="/x">${nest('<span>', '</span>', 6000, 'x')}</a>`), 'u', T);
    expect(report.cut).not.toBeNull();
    expect(report.readingOrder[0].role).toBe('link');
  });

  it('two pages past the limit by different amounts take about the same time', () => {
    const small = page(nest('<div>', '</div>', 2000, 'x'));
    const large = page(nest('<div>', '</div>', 16000, 'x'));
    analyzeHtml(small, 'u', T);
    const ratio = time(() => analyzeHtml(large, 'u', T)) / time(() => analyzeHtml(small, 'u', T));
    expect(ratio).toBeLessThan(4);
  });

  // The depth comes from the parser's own stack, so markup the parser
  // rearranges is measured as it is built (RSC.1-1).
  for (const [name, unit] of [
    ['misnested formatting around blocks', '<b><s><div></b>'],
    ['unclosed templates', '<template>'],
    ['templates holding blocks', `<template>${'<div>'.repeat(40)}`],
    ['forms closed inside blocks', '<form><div></form>'],
  ] as const) {
    it(`cuts ${name} at the depth limit, in about the same time at two sizes`, () => {
      const small = page(unit.repeat(1200));
      const large = page(unit.repeat(4800));
      for (const html of [small, large]) {
        const report = analyzeHtml(html, 'u', T);
        expect(report.cut).toMatch(/more than 512 levels deep/);
      }
      const ratio = time(() => analyzeHtml(large, 'u', T)) / time(() => analyzeHtml(small, 'u', T));
      expect(ratio).toBeLessThan(4);
    });
  }
});

describe('element limits', () => {
  const small: PageLimits = { maxDepth: MAX_DEPTH, maxElements: 200, maxDepthSum: 1e9 };

  it('a page just under the element limit is not cut', () => {
    // html, head, title, body: 4 elements, then the spans.
    const html = page('<span style="color:#949494">x</span>'.repeat(196));
    const report = analyzeHtml(html, 'u', T, { limits: small });
    expect(report.cut).toBeNull();
    expect(report).toEqual(analyzeHtml(html, 'u', T, { limits: NO_LIMITS }));
  });

  it('a page over it is read up to the limit, with a note', () => {
    const html = page('<span style="color:#949494">x</span>'.repeat(400));
    const report = analyzeHtml(html, 'u', T, { limits: small });
    expect(report.issues.filter((i) => i.ruleId === 'contrast')).toHaveLength(196);
    expect(report.cut).toMatch(/it is larger than one scan reads \(200 elements/);
    expect(report.cut).toMatch(/read the first \d+% of its HTML/);
  });

  it('says a finding near the cut may be caused by the cut (RSC.1-4)', () => {
    // html, head, title, body, a: 5 elements; the span holding the text is cut.
    const html = page('<a href="/x"><span>Home</span></a>');
    const report = analyzeHtml(html, 'u', T, { limits: { maxDepth: MAX_DEPTH, maxElements: 5, maxDepthSum: 1e9 } });
    expect(report.issues.some((i) => i.ruleId === 'link-text')).toBe(true);
    expect(report.cut).toMatch(
      /A finding about the last elements read, or about a label or id that sits in the part left out, may be caused by the cut\.$/,
    );
    expect(analyzeHtml(html, 'u', T).issues.some((i) => i.ruleId === 'link-text')).toBe(false);
  });

  it('the depth sum limit cuts a wide page deep down', () => {
    const limits: PageLimits = { maxDepth: MAX_DEPTH, maxElements: 1e9, maxDepthSum: 5000 };
    const html = page(nest('<div>', '</div>', 100, '<span>x</span>'.repeat(200)));
    const cutReport = analyzeHtml(html, 'u', T, { limits });
    expect(cutReport.cut).toMatch(/nesting depths adding up to 5,000/);
    const whole = analyzeHtml(html, 'u', T, { limits: { ...limits, maxDepthSum: 1e9 } });
    expect(whole.cut).toBeNull();
  });

  it('two pages past the element limit by different amounts take about the same time', () => {
    const limits: PageLimits = { maxDepth: MAX_DEPTH, maxElements: 2000, maxDepthSum: 1e9 };
    const small = page('<p><a href="/a">Read the docs</a></p>'.repeat(4000));
    const large = page('<p><a href="/a">Read the docs</a></p>'.repeat(32000));
    analyzeHtml(small, 'u', T, { limits });
    const ratio =
      time(() => analyzeHtml(large, 'u', T, { limits })) / time(() => analyzeHtml(small, 'u', T, { limits }));
    expect(ratio).toBeLessThan(4);
  });

  it('the default limits match the documented numbers', () => {
    expect(PAGE_LIMITS).toEqual({ maxDepth: 512, maxElements: 60_000, maxDepthSum: 1_500_000 });
  });
});

describe('cutPage', () => {
  it('returns the page unchanged when it is within the limits', () => {
    const html = page('<p>hi</p>');
    expect(cutPage(html)).toEqual({ html, reason: null, total: html.length });
    expect(cutNote(cutPage(html))).toBeNull();
  });

  it('cuts just before the first element past the limit', () => {
    const html = page('<b>1</b><i>2</i><u>3</u>');
    const result = cutPage(html, { maxDepth: 10, maxElements: 5, maxDepthSum: 1e9 });
    expect(result.reason).toBe('size');
    expect(result.html.endsWith('<b>1</b>')).toBe(true);
  });

  it('counts template content as nested in its template', () => {
    // html 1, body 2, template 3, then the divs: 23 levels in all.
    const html = page(`<template>${nest('<div>', '</div>', 20, 'x')}</template>`);
    const at = (maxDepth: number) => cutPage(html, { maxDepth, maxElements: 1e9, maxDepthSum: 1e9 }).reason;
    expect(at(22)).toBe('depth');
    expect(at(23)).toBeNull();
    // Content after a template is not counted inside it.
    const two = page(`<template>${'<div>'.repeat(9)}</template><template>${'<div>'.repeat(9)}</template>`);
    expect(cutPage(two, { maxDepth: 12, maxElements: 1e9, maxDepthSum: 1e9 }).reason).toBeNull();
    expect(cutPage(two, { maxDepth: 11, maxElements: 1e9, maxDepthSum: 1e9 }).reason).toBe('depth');
    // Each check alone sees the template's content.
    for (const checks of ['early', 'tree'] as const) {
      expect(findLimit(html, { maxDepth: 22, maxElements: 1e9, maxDepthSum: 1e9 }, { checks })?.reason).toBe('depth');
      expect(findLimit(html, { maxDepth: 23, maxElements: 1e9, maxDepthSum: 1e9 }, { checks })).toBeNull();
    }
  });

  it('the depth sum limit holds at exactly the limit', () => {
    // html 1, head 2, title 3, body 2: 8; three divs in the body: 3 each.
    const html = page('<div></div><div></div><div></div>');
    const at = (maxDepthSum: number) => cutPage(html, { maxDepth: 100, maxElements: 1e9, maxDepthSum }).reason;
    expect(at(17)).toBeNull();
    expect(at(16)).toBe('size');
    // The early check alone, at the same boundary.
    const early = (maxDepthSum: number) =>
      findLimit(html, { maxDepth: 100, maxElements: 1e9, maxDepthSum }, { checks: 'early' })?.reason ?? null;
    expect(early(17)).toBeNull();
    expect(early(16)).toBe('size');
  });

  it('the early check counts an element the parser moves only once', () => {
    const html = page('<b><p>x</b>y</p>'.repeat(5));
    const { elements } = treeSize(html);
    const early = (maxElements: number) =>
      findLimit(html, { maxDepth: 100, maxElements, maxDepthSum: 1e9 }, { checks: 'early' })?.reason ?? null;
    expect(early(elements)).toBeNull();
    expect(early(elements - 1)).toBe('size');
  });

  it('comments do not move a cut point', () => {
    const plain = page('<i>1</i><i>2</i><i>3</i><i>4</i>');
    const commented = page('<!--a--><i>1</i><!--b--><i>2</i><!--c--><i>3</i><!--d--><i>4</i>');
    const limits = { maxDepth: 100, maxElements: 6, maxDepthSum: 1e9 };
    expect(cutPage(plain, limits).html.endsWith('<i>2</i>')).toBe(true);
    expect(cutPage(commented, limits).html.endsWith('<i>2</i><!--c-->')).toBe(true);
  });

  // A block that the parser moves (a formatting end tag across it) carries all
  // its children with it; no limit counts comments or text (RSC.2-1).
  for (const [name, unit, around] of [
    ['comments', '<!---->', (x: string) => `<b><s><div>${x}</b>`],
    ['text between comments', 'x<!---->', (x: string) => `<b><s><div>${x}</b>`],
    ['bogus comments', '<?x>', (x: string) => `<b><s><div>${x}</b>`],
    ['comments in a template', '<!---->', (x: string) => `<template><b><s><div>${x}</b></template>`],
    ['comments in a table', '<!---->', (x: string) => `<table><b><s><div>${x}</b></table>`],
    ['comments before the page', '<!---->', (x: string) => `${x}<p>`],
  ] as const) {
    it(`reads a moved block of many ${name} in time in step with its size`, () => {
      const small = page(around(unit.repeat(20_000)));
      const large = page(around(unit.repeat(160_000)));
      cutPage(small);
      const ratio = time(() => cutPage(large)) / time(() => cutPage(small));
      // Eight times the page: about 8 when linear, about 64 when quadratic.
      expect(ratio).toBeLessThan(24);
    });
  }

  it('the early check counts elements the parser moves in front of a table', () => {
    // Text-level elements between table rows are placed before the table.
    const html = page(`<table><tr><td>x</td></tr>${'<i>y</i>'.repeat(50)}<tr><td>z</td></tr></table>`);
    const limits = { maxDepth: 100, maxElements: 30, maxDepthSum: 1e9 };
    expect(findLimit(html, limits, { checks: 'early' })?.reason).toBe('size');
    expect(findLimit(html, { ...limits, maxElements: 1e9 }, { checks: 'early' })).toBeNull();
  });

  it('checks a cut again when the parser rebuilds the cut page differently', () => {
    // Each form closed inside a block stays in the tree, so the tree is
    // deeper than the parser's stack.
    const html = page('<form><div></form>'.repeat(10));
    const limits = { maxDepth: 9, maxElements: 1e9, maxDepthSum: 1e9 };
    const result = cutPage(html, limits);
    expect(result.reason).toBe('depth');
    expect(result.html.length).toBeGreaterThan(0);
    expect(treeSize(result.html).maxDepth).toBeLessThanOrEqual(9);
  });

  it('never leaves a page past a limit, on a seeded mix of misnested markup', () => {
    let seed = 2026;
    const rnd = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor(seed / 65536) % n;
    };
    const tokens = [
      '<b>', '</b>', '<i>', '</i>', '<s>', '</s>', '<a href=x>', '</a>', '<div>', '</div>', '<p>', '</p>',
      '<template>', '</template>', '<table>', '<tr>', '<td>', '</table>', '<span>', '</span>', 'x', ' ',
      '<img>', '<select>', '<option>', '</select>', '<svg>', '</svg>', '<li>', '<ul>', '</ul>', '<font>',
      '</font>', '<nobr>', '<h2>', '</h2>', '<button>', '</button>', '<form>', '</form>', '<input>',
      '<!-- c -->', '<math>', '<mi>', '</math>', '<textarea>', '</textarea>', '<noscript>', '</noscript>',
    ];
    let cutCount = 0;
    for (let i = 0; i < 2500; i++) {
      const html =
        (rnd(2) ? '<!doctype html>' : '') + Array.from({ length: 5 + rnd(120) }, () => tokens[rnd(tokens.length)]).join('');
      const limits = { maxDepth: 4 + rnd(12), maxElements: 8 + rnd(60), maxDepthSum: 30 + rnd(400) };
      const result = cutPage(html, limits);
      if (result.reason) cutCount++;
      const size = treeSize(result.html);
      const within =
        size.maxDepth <= limits.maxDepth && size.elements <= limits.maxElements && size.depthSum <= limits.maxDepthSum;
      expect(within, `${JSON.stringify(limits)} ${html}`).toBe(true);
    }
    expect(cutCount).toBeGreaterThan(1000);
  });
});

describe('name limits', () => {
  it('cuts a long name, and a long name is never taken for a generic one', () => {
    const d = doc(page(`<a href="/a">${'x'.repeat(2000)}</a><a href="/b" aria-label="${'y'.repeat(900)}">z</a>`));
    const [a, b] = Array.from(d.querySelectorAll('a'));
    expect(accessibleName(a, d)).toBe(`${'x'.repeat(NAME_MAX - 1)}\u2026`);
    expect(accessibleName(b, d)).toHaveLength(NAME_MAX);
    const report = analyzeHtml(page(`<h1>h</h1><a href="/a">${'x'.repeat(2000)}</a>`), 'u', T);
    expect(report.issues.filter((i) => i.ruleId === 'link-text')).toHaveLength(0);
    expect(report.readingOrder.find((n) => n.role === 'link')?.text).toHaveLength(NAME_MAX);
  });

  it('a name just under the limit is whole, with whitespace collapsed as before', () => {
    const text = `  ${'a '.repeat(240)}  end  `;
    const d = doc(page(`<button>${text}<img src="i" alt="Logo"></button>`));
    const name = accessibleName(d.querySelector('button')!, d);
    expect(name).toBe(`${'a '.repeat(240)}end Logo`);
    expect(name.length).toBeLessThanOrEqual(NAME_MAX);
  });

  it('a long name made of many children is cut without reading them all', () => {
    const d = doc(page(`<button>${'<span>word </span>'.repeat(5000)}</button>`));
    expect(accessibleName(d.querySelector('button')!, d)).toHaveLength(NAME_MAX);
  });

  it('reads every id of aria-labelledby, and a repeated id as often as it is named', () => {
    const targets = Array.from({ length: 20 }, (_, i) => `<span id="t${i}">w${i}</span>`).join('');
    const ids = Array.from({ length: 20 }, (_, i) => `t${i}`).join(' ');
    const d = doc(page(`${targets}<button aria-labelledby="${ids}"></button><button aria-labelledby="t1 t1"></button>`));
    const [many, twice] = Array.from(d.querySelectorAll('button'));
    expect(accessibleName(many, d)).toBe(Array.from({ length: 20 }, (_, i) => `w${i}`).join(' '));
    expect(accessibleName(twice, d)).toBe('w1 w1');
  });

  it('a button named by its 17th aria-labelledby id has a name (RSC.1-5)', () => {
    const missing = Array.from({ length: 16 }, (_, i) => `n${i}`).join(' ');
    const report = analyzeHtml(
      page(`<h1>h</h1><button aria-labelledby="${missing} t"></button><span id="t">Save</span>`),
      'u',
      T,
    );
    expect(report.issues.filter((i) => i.ruleId === 'button-name')).toHaveLength(0);
    expect(report.readingOrder.find((n) => n.role === 'button')?.text).toBe('Save');
    expect(report.score).toBe(100);
  });

  it('a name from a long target is cut for every control that uses it', () => {
    const html = page(
      `<div id="t">${'y'.repeat(100_000)}</div>` + `<button aria-labelledby="${'t '.repeat(100)}"></button>`.repeat(40),
    );
    const report = analyzeHtml(html, 'u', T);
    const buttons = report.readingOrder.filter((n) => n.role === 'button');
    expect(buttons).toHaveLength(40);
    for (const b of buttons) expect(b.text).toHaveLength(NAME_MAX);
    expect(JSON.stringify(report).length).toBeLessThan(200_000);
  });

  it('name work for nested named controls grows in step with the page', () => {
    const run = (n: number): number =>
      timeFresh(
        () => doc(page(nest('<div role="button">', '</div>', n, '<span>x</span>'))),
        (d) => {
          for (const b of Array.from(d.querySelectorAll('[role="button"]'))) accessibleName(b, d);
        },
      );
    run(100);
    expect(run(480) / run(120)).toBeLessThan(10);
  });

  it('textStart gives the start of the visible text', () => {
    const d = doc(page('<h2>  Hello   <b>big</b>\n world  </h2>'));
    const h = d.querySelector('h2')!;
    expect(textStart(h, 40)).toBe(visibleText(h).slice(0, 40));
    expect(textStart(h, 5)).toBe('Hello');
  });
});

describe('isExcludedFromName', () => {
  it('answers without a style, and keeps its answer per element', () => {
    const d = doc(page('<span>a</span><span style="display:none">b</span><span style="visibility:collapse">c</span>'));
    const [plain, none, collapse] = Array.from(d.querySelectorAll('span'));
    expect(isExcludedFromName(plain)).toBe(false);
    expect(isExcludedFromName(none)).toBe(true);
    expect(isExcludedFromName(collapse)).toBe(true);
    expect(isExcludedFromName(none)).toBe(true);
  });
});

describe('hasText', () => {
  it('matches visibleText being non-empty', () => {
    const d = doc(page('<div id="a"> \n <span> </span><!-- c --></div><div id="b"><i></i><b>&nbsp;x</b></div><div id="c">&nbsp;</div>'));
    for (const id of ['a', 'b', 'c']) {
      const el = d.getElementById(id)!;
      expect(hasText(el)).toBe(visibleText(el) !== '');
    }
  });
});

describe('snippetOf', () => {
  const reference = (el: Element): string => {
    const collapsed = el.outerHTML.replace(/\s+/g, ' ').trim();
    return collapsed.length <= 160 ? collapsed : `${collapsed.slice(0, 159)}\u2026`;
  };

  it('gives the same snippet as the whole outer HTML', () => {
    const d = doc(
      page(
        [
          '<p id="short" class="a  b">Hi <b>there</b></p>',
          `<div id="long" style="color:red;   background : blue">${'<span title="t &amp; &quot;q&quot;">word&nbsp;\u00a0 </span>\n\n'.repeat(40)}</div>`,
          `<section id="spaces">${' '.repeat(5000)}<i>${'\n'.repeat(3000)}x</i>${'y'.repeat(400)}</section>`,
          `<svg id="svg"><use xlink:href="#a" xml:lang="en"></use><title>T</title></svg>`,
          `<div id="tpl"><template><p>in template ${'z'.repeat(300)}</p></template></div>`,
          `<ul id="list">${'<li>&lt;item&gt;</li>'.repeat(30)}</ul>`,
          `<div id="attr" data-x="${'  a  '.repeat(200)}">x</div>`,
          `<div id="cmt"><!-- ${'c '.repeat(200)} -->x</div>`,
          `<div id="script"><script>if (a < b) { x = "&amp;" }</script>${'q'.repeat(200)}</div>`,
          `<p id="nbcmt" style="color:#bbb"><!--${'\u00a0'.repeat(300)}-->visible text here</p>`,
          `<p id="nbscript" style="color:#bbb">text<script>${'\u00a0'.repeat(300)}</script>after the script</p>`,
          `<p id="nbstyle" style="color:#bbb">text<style>${'\u00a0'.repeat(300)}</style>after the style</p>`,
          `<p id="nbtext">${'\u00a0'.repeat(300)}tail</p>`,
          `<p id="nbattr" title="${'\u00a0'.repeat(300)}">tail</p>`,
        ].join(''),
      ),
    );
    for (const id of ['short', 'long', 'spaces', 'svg', 'tpl', 'list', 'attr', 'cmt', 'script', 'nbcmt', 'nbscript', 'nbstyle', 'nbtext', 'nbattr']) {
      const el = d.getElementById(id)!;
      expect(snippetOf(el), id).toBe(reference(el));
    }
    for (const el of Array.from(d.querySelectorAll('span, use, li'))) expect(snippetOf(el)).toBe(reference(el));
  });

  it('reads no-break spaces in text, comments and raw text in time in step with their length', () => {
    for (const wrap of [
      (x: string) => `<p id="r">${x}</p>`,
      (x: string) => `<p id="r"><!--${x}--></p>`,
      (x: string) => `<p id="r"><script>${x}</script></p>`,
    ]) {
      const small = doc(page(wrap('\u00a0'.repeat(250_000)))).getElementById('r')!;
      const large = doc(page(wrap('\u00a0'.repeat(2_000_000)))).getElementById('r')!;
      const ratio = timeFresh(() => doc(page(wrap('\u00a0'.repeat(2_000_000)))).getElementById('r')!, (el) => snippetOf(el), 1) /
        timeFresh(() => doc(page(wrap('\u00a0'.repeat(250_000)))).getElementById('r')!, (el) => snippetOf(el), 1);
      expect(snippetOf(large).length).toBeLessThanOrEqual(160);
      expect(snippetOf(small).length).toBeLessThanOrEqual(160);
      expect(ratio).toBeLessThan(24);
    }
  });

  it('takes about the same time for an element with a large subtree as for a small one', () => {
    const smallDoc = doc(page(`<div id="r">${'<span>x</span>'.repeat(2000)}</div>`));
    const largeDoc = doc(page(`<div id="r">${'<span>x</span>'.repeat(64000)}</div>`));
    const small = smallDoc.getElementById('r')!;
    const large = largeDoc.getElementById('r')!;
    expect(snippetOf(large)).toBe(snippetOf(small));
    const ratio = time(() => { for (let i = 0; i < 200; i++) snippetOf(large); }) /
      time(() => { for (let i = 0; i < 200; i++) snippetOf(small); });
    expect(ratio).toBeLessThan(4);
  });
});

describe('id limits', () => {
  it('cuts a long id in a duplicate-id finding and in a selector', () => {
    const id = 'i'.repeat(1024 * 1024);
    const report = analyzeHtml(page(`<h1>h</h1><div id="${id}">a</div><div id="${id}">b</div>`), 'u', T);
    const dup = report.issues.find((i) => i.ruleId === 'duplicate-id')!;
    expect(dup.selector).toBe(`[id="${cut(id, ID_MAX)}"]`);
    expect(JSON.stringify(report).length).toBeLessThan(10_000);
    const d = doc(page(`<b id="${'j'.repeat(500)}">x</b><i class="${'k'.repeat(500)} other">y</i>`));
    expect(describeElement(d.querySelector('b')!)).toHaveLength('b#'.length + ID_MAX);
    expect(describeElement(d.querySelector('i')!)).toHaveLength('i.'.length + ID_MAX);
  });

  it('keeps a short id whole', () => {
    const report = analyzeHtml(page('<h1>h</h1><div id="x">a</div><div id="x">b</div>'), 'u', T);
    expect(report.issues.find((i) => i.ruleId === 'duplicate-id')!.selector).toBe('[id="x"]');
  });
});

describe('contrast and label walks', () => {
  it('contrast work for nested styled elements grows in step with the page', () => {
    const run = (n: number): number =>
      timeFresh(
        () => doc(page(nest('<span style="color:#949494">x', '</span>', n))),
        (d) => contrastRule.evaluate(d),
      );
    run(100);
    expect(run(480) / run(120)).toBeLessThan(10);
  });

  it('label work for many controls in one label grows in step with the page', () => {
    const run = (n: number): number =>
      timeFresh(
        () => doc(page(`<label>${'<input>'.repeat(n)}Name</label>`)),
        (d) => expect(formLabelRule.evaluate(d)).toHaveLength(0),
      );
    run(500);
    expect(run(8000) / run(2000)).toBeLessThan(10);
  });

  it('a control in an empty label inside a label with text is labelled', () => {
    const d = doc(page('<label>Outer <span><label><input id="q"></label></span></label><label><input></label>'));
    expect(formLabelRule.evaluate(d)).toHaveLength(1);
  });
});

describe('style patterns', () => {
  it('give the same answers when reused across calls', () => {
    expect(styleValue('color: red; background:blue', 'background')).toBe('blue');
    expect(styleValue('COLOR:Red', 'color')).toBe('Red');
    expect(styleValue('background:blue', 'color')).toBeNull();
    expect(lastValue('display:block;display:none', 'display')).toBe('none');
    expect(lastValue('display:block;display:none', 'display')).toBe('none');
    expect(lastValue('display:none !important;display:block', 'display')).toBe('none !important');
  });
});
