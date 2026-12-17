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
  ID_MAX,
  MAX_DEPTH,
  MAX_REF_IDS,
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

  it('a link around nesting past the limit no longer ends in an error', () => {
    const report = analyzeHtml(page(`<a href="/x">${nest('<span>', '</span>', 6000, 'x')}</a>`), 'u', T);
    expect(report.cut).not.toBeNull();
    expect(report.readingOrder[0].role).toBe('link');
  });

  it('time does not grow with how far past the limit a page goes', () => {
    const small = page(nest('<div>', '</div>', 2000, 'x'));
    const large = page(nest('<div>', '</div>', 16000, 'x'));
    analyzeHtml(small, 'u', T);
    const ratio = time(() => analyzeHtml(large, 'u', T)) / time(() => analyzeHtml(small, 'u', T));
    // Both are cut at the same element. With no limit, eight times the depth
    // costs about 64 times as much.
    expect(ratio).toBeLessThan(4);
  });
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

  it('the depth sum limit cuts a wide page deep down', () => {
    const limits: PageLimits = { maxDepth: MAX_DEPTH, maxElements: 1e9, maxDepthSum: 5000 };
    const html = page(nest('<div>', '</div>', 100, '<span>x</span>'.repeat(200)));
    const cutReport = analyzeHtml(html, 'u', T, { limits });
    expect(cutReport.cut).toMatch(/nesting depths adding up to 5,000/);
    const whole = analyzeHtml(html, 'u', T, { limits: { ...limits, maxDepthSum: 1e9 } });
    expect(whole.cut).toBeNull();
  });

  it('time does not grow with how far past the element limit a page goes', () => {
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
    const html = page(`<template>${nest('<div>', '</div>', 20, 'x')}</template>`);
    expect(cutPage(html, { maxDepth: 10, maxElements: 1e9, maxDepthSum: 1e9 }).reason).toBe('depth');
    expect(cutPage(html, { maxDepth: 30, maxElements: 1e9, maxDepthSum: 1e9 }).reason).toBeNull();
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

  it('reads at most MAX_REF_IDS ids of aria-labelledby, and a repeated id as often as it is named', () => {
    const targets = Array.from({ length: 20 }, (_, i) => `<span id="t${i}">w${i}</span>`).join('');
    const ids = Array.from({ length: 20 }, (_, i) => `t${i}`).join(' ');
    const d = doc(page(`${targets}<button aria-labelledby="${ids}"></button><button aria-labelledby="t1 t1"></button>`));
    const [many, twice] = Array.from(d.querySelectorAll('button'));
    const name = accessibleName(many, d);
    expect(name.split(' ')).toHaveLength(MAX_REF_IDS);
    expect(name.endsWith(`w${MAX_REF_IDS - 1}`)).toBe(true);
    expect(accessibleName(twice, d)).toBe('w1 w1');
  });

  it('a long aria-labelledby target gives a short name for every control', () => {
    const html = page(
      `<div id="t">${'y'.repeat(100_000)}</div>` + `<button aria-labelledby="${'t '.repeat(100)}"></button>`.repeat(40),
    );
    const report = analyzeHtml(html, 'u', T);
    const buttons = report.readingOrder.filter((n) => n.role === 'button');
    expect(buttons).toHaveLength(40);
    for (const b of buttons) expect(b.text).toHaveLength(NAME_MAX);
    expect(JSON.stringify(report).length).toBeLessThan(200_000);
  });

  it('name work grows with the page, not with the nesting of named controls', () => {
    const run = (n: number): number =>
      timeFresh(
        () => doc(page(nest('<div role="button">', '</div>', n, '<span>x</span>'))),
        (d) => {
          for (const b of Array.from(d.querySelectorAll('[role="button"]'))) accessibleName(b, d);
        },
      );
    run(100);
    // Four times the depth: about 4 times the work now, 16 times before.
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
        ].join(''),
      ),
    );
    for (const id of ['short', 'long', 'spaces', 'svg', 'tpl', 'list', 'attr', 'cmt', 'script']) {
      const el = d.getElementById(id)!;
      expect(snippetOf(el), id).toBe(reference(el));
    }
    for (const el of Array.from(d.querySelectorAll('span, use, li'))) expect(snippetOf(el)).toBe(reference(el));
  });

  it('costs the same for an element with a large subtree as for a small one', () => {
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
  it('contrast work grows with the page, not with the nesting of styled elements', () => {
    const run = (n: number): number =>
      timeFresh(
        () => doc(page(nest('<span style="color:#949494">x', '</span>', n))),
        (d) => contrastRule.evaluate(d),
      );
    run(100);
    expect(run(480) / run(120)).toBeLessThan(10);
  });

  it('many controls in one label read the label once', () => {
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
