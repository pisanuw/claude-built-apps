import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { imgAltRule } from '../src/engine/rules/imgAlt.js';
import { htmlLangRule } from '../src/engine/rules/htmlLang.js';
import { docTitleRule } from '../src/engine/rules/docTitle.js';
import { formLabelRule } from '../src/engine/rules/formLabel.js';
import { headingOrderRule } from '../src/engine/rules/headingOrder.js';
import { linkTextRule } from '../src/engine/rules/linkText.js';
import { buttonNameRule } from '../src/engine/rules/buttonName.js';
import { viewportZoomRule } from '../src/engine/rules/viewportZoom.js';
import { duplicateIdRule } from '../src/engine/rules/duplicateId.js';
import { positiveTabindexRule } from '../src/engine/rules/positiveTabindex.js';
import { contrastRule, textSize } from '../src/engine/rules/contrast.js';

function doc(html: string): Document {
  return new JSDOM(html).window.document;
}

describe('imgAltRule', () => {
  it('flags an image with no alt attribute', () => {
    const issues = imgAltRule.evaluate(doc('<img src="a.png">'));
    expect(issues).toHaveLength(1);
    expect(issues[0].ruleId).toBe('img-alt');
  });

  it('passes images with alt, including empty decorative alt', () => {
    expect(imgAltRule.evaluate(doc('<img src="a.png" alt="A cat">'))).toHaveLength(0);
    expect(imgAltRule.evaluate(doc('<img src="a.png" alt="">'))).toHaveLength(0);
  });

  it('ignores images hidden from the accessibility tree', () => {
    expect(imgAltRule.evaluate(doc('<img src="a.png" aria-hidden="true">'))).toHaveLength(0);
  });
});

describe('htmlLangRule', () => {
  it('flags a document with no lang', () => {
    expect(htmlLangRule.evaluate(doc('<html><body></body></html>'))).toHaveLength(1);
  });
  it('passes a document with a lang', () => {
    expect(htmlLangRule.evaluate(doc('<html lang="en"><body></body></html>'))).toHaveLength(0);
  });
});

describe('docTitleRule', () => {
  it('flags a missing title', () => {
    expect(docTitleRule.evaluate(doc('<head></head>'))).toHaveLength(1);
  });
  it('flags an empty title', () => {
    expect(docTitleRule.evaluate(doc('<head><title>   </title></head>'))).toHaveLength(1);
  });
  it('passes a real title', () => {
    expect(docTitleRule.evaluate(doc('<head><title>Hello</title></head>'))).toHaveLength(0);
  });
});

describe('formLabelRule', () => {
  it('flags an unlabeled text input', () => {
    expect(formLabelRule.evaluate(doc('<input type="text">'))).toHaveLength(1);
  });
  it('passes an input with aria-label', () => {
    expect(formLabelRule.evaluate(doc('<input aria-label="Email">'))).toHaveLength(0);
  });
  it('passes an input associated via label[for]', () => {
    const d = doc('<label for="e">Email</label><input id="e">');
    expect(formLabelRule.evaluate(d)).toHaveLength(0);
  });
  it('passes an input wrapped in a label with text', () => {
    expect(formLabelRule.evaluate(doc('<label>Email <input></label>'))).toHaveLength(0);
  });
  it('ignores hidden and submit inputs', () => {
    expect(formLabelRule.evaluate(doc('<input type="hidden"><input type="submit">'))).toHaveLength(
      0,
    );
  });
});

describe('headingOrderRule', () => {
  it('flags a page with no headings', () => {
    const issues = headingOrderRule.evaluate(doc('<body><p>hi</p></body>'));
    expect(issues.length).toBeGreaterThanOrEqual(1);
  });
  it('flags a missing h1', () => {
    const issues = headingOrderRule.evaluate(doc('<body><h2>Sub</h2></body>'));
    expect(issues.some((i) => i.impact.includes('no <h1>'))).toBe(true);
  });
  it('flags a skipped heading level', () => {
    const issues = headingOrderRule.evaluate(doc('<body><h1>A</h1><h3>C</h3></body>'));
    expect(issues.some((i) => i.impact.includes('jumps'))).toBe(true);
  });
  it('passes a well-formed outline', () => {
    const issues = headingOrderRule.evaluate(
      doc('<body><h1>A</h1><h2>B</h2><h3>C</h3><h2>D</h2></body>'),
    );
    expect(issues).toHaveLength(0);
  });
});

describe('linkTextRule', () => {
  it('flags an empty link as critical', () => {
    const issues = linkTextRule.evaluate(doc('<a href="/x"></a>'));
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('critical');
  });
  it('flags generic link text', () => {
    const issues = linkTextRule.evaluate(doc('<a href="/x">click here</a>'));
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('moderate');
  });
  it('passes descriptive link text', () => {
    expect(linkTextRule.evaluate(doc('<a href="/x">Download the syllabus</a>'))).toHaveLength(0);
  });
  it('uses aria-label as the accessible name', () => {
    expect(
      linkTextRule.evaluate(doc('<a href="/x" aria-label="Open menu"><svg></svg></a>')),
    ).toHaveLength(0);
  });
  it('passes a link whose image has alt text (the logo link)', () => {
    expect(
      linkTextRule.evaluate(doc('<a href="/"><img src="logo.png" alt="Citylights home"></a>')),
    ).toHaveLength(0);
  });
  it('passes an image with alt nested deeper inside the link', () => {
    expect(
      linkTextRule.evaluate(doc('<a href="/"><span><img src="l.png" alt="Home"></span></a>')),
    ).toHaveLength(0);
  });
  it('still flags an image link whose image has empty alt, as critical', () => {
    const issues = linkTextRule.evaluate(doc('<a href="/"><img src="logo.png" alt=""></a>'));
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('critical');
    expect(issues[0].impact).toMatch(/image inside it has no alt text/);
  });
  it('still flags an image link whose image has no alt, or only spaces', () => {
    expect(linkTextRule.evaluate(doc('<a href="/"><img src="logo.png"></a>'))).toHaveLength(1);
    expect(linkTextRule.evaluate(doc('<a href="/"><img src="l.png" alt="   "></a>'))).toHaveLength(1);
  });
  // RAL.1-1: an image hidden from screen readers gives no name (Chromium names these links "").
  it('still flags a link whose only image is hidden from screen readers', () => {
    for (const html of [
      '<a href="/"><img src="l.png" alt="Home" aria-hidden="true"></a>',
      '<a href="/"><span aria-hidden="true"><img src="l.png" alt="Home"></span></a>',
      '<a href="/"><img src="l.png" alt="Home" hidden></a>',
      '<a href="/"><img src="l.png" alt="Home" role="presentation"></a>',
      '<a href="/"><img src="l.png" alt="Home" role="none"></a>',
      '<a href="/"><img src="l.png" alt="Home" style="display:none"></a>',
      '<a href="/"><img src="l.png" alt="Home" style="visibility: hidden"></a>',
    ]) {
      const issues = linkTextRule.evaluate(doc(html));
      expect(issues, html).toHaveLength(1);
      expect(issues[0].severity, html).toBe('critical');
    }
  });
  // RAL.1-4: aria-hidden text gives no name either.
  it('flags a link whose only content is aria-hidden', () => {
    expect(linkTextRule.evaluate(doc('<a href="/next"><span aria-hidden="true">→</span></a>'))).toHaveLength(1);
    expect(
      linkTextRule.evaluate(doc('<a href="/"><svg aria-hidden="true"><title>Home</title></svg></a>')),
    ).toHaveLength(1);
    // Visible text next to a hidden icon still names it.
    expect(
      linkTextRule.evaluate(doc('<a href="/n"><span aria-hidden="true">→</span><span>Next page</span></a>')),
    ).toHaveLength(0);
  });
  // RAL.2-1: once alt is present it is the image's name, even empty; title only when there is no alt.
  it('does not let title name an image whose alt is empty', () => {
    for (const html of [
      '<a href="/"><img src="l.png" alt="" title="Home"></a>',
      '<a href="/"><img src="l.png" alt=" " title="Home"></a>',
      '<a href="/"><span><img src="l.png" alt="" title="Home"></span></a>',
    ]) {
      expect(linkTextRule.evaluate(doc(html)), html).toHaveLength(1);
    }
    expect(buttonNameRule.evaluate(doc('<button><img src="s.png" alt="" title="Search"></button>'))).toHaveLength(1);
    expect(linkTextRule.evaluate(doc('<a href="/"><img src="l.png" title="Home"></a>'))).toHaveLength(0);
    expect(linkTextRule.evaluate(doc('<a href="/"><img src="l.png" alt="" aria-label="Home"></a>'))).toHaveLength(0);
  });
  // RAL.2-7: the image has alt text, but it is hidden.
  it('says the image is hidden, not that it lacks alt text, when its alt is hidden', () => {
    for (const html of [
      '<a href="/"><img src="l.png" alt="Home" aria-hidden="true"></a>',
      '<a href="/"><img src="l.png" alt="Home" role="presentation"></a>',
    ]) {
      const [issue] = linkTextRule.evaluate(doc(html));
      expect(issue.impact, html).toMatch(/has alt text, but the image is hidden from screen readers/);
      expect(issue.suggestedFix, html).toMatch(/^Remove what hides the image/);
    }
    const [noAlt] = linkTextRule.evaluate(doc('<a href="/"><img src="l.png"></a>'));
    expect(noAlt.impact).toMatch(/has no alt text/);
    expect(noAlt.suggestedFix).toMatch(/^Write link text/);
  });
  // RAL.2-3: the declaration the browser uses decides whether the image is hidden.
  it('reads the last display declaration', () => {
    expect(linkTextRule.evaluate(doc('<a href="/"><img alt="Home" style="display:block;display:none"></a>'))).toHaveLength(1);
    expect(linkTextRule.evaluate(doc('<a href="/"><img alt="Home" style="display:none;display:block"></a>'))).toHaveLength(0);
  });
  it('names a link from an image\'s aria-label, aria-labelledby or title, and an svg role="img"', () => {
    for (const html of [
      '<a href="/"><img src="l.png" alt="" aria-label="Home"></a>',
      '<span id="u">Home</span><a href="/"><img src="l.png" aria-labelledby="u"></a>',
      '<a href="/"><img src="l.png" title="Home"></a>',
      '<a href="/"><svg role="img" aria-label="Home"></svg></a>',
      '<a href="/"><svg role="img"><title>Home</title></svg></a>',
      '<a href="/"><picture><source srcset="a.webp"><img src="l.png" alt="Home"></picture></a>',
    ]) {
      expect(linkTextRule.evaluate(doc(html)), html).toHaveLength(0);
    }
    expect(linkTextRule.evaluate(doc('<a href="/"><svg role="img"></svg></a>'))).toHaveLength(1);
  });
  it('judges the image alt like link text ("more" is still generic)', () => {
    const issues = linkTextRule.evaluate(doc('<a href="/x"><img src="m.png" alt="More"></a>'));
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('moderate');
  });
});

describe('buttonNameRule', () => {
  it('is named by an image\'s alt, but not by a hidden image', () => {
    expect(buttonNameRule.evaluate(doc('<button><img src="s.png" alt="Search"></button>'))).toHaveLength(0);
    expect(
      buttonNameRule.evaluate(doc('<button><img src="s.png" alt="Search" aria-hidden="true"></button>')),
    ).toHaveLength(1);
    expect(buttonNameRule.evaluate(doc('<button><img src="s.png" alt=""></button>'))).toHaveLength(1);
  });
  it('flags an icon-only button', () => {
    expect(buttonNameRule.evaluate(doc('<button><svg></svg></button>'))).toHaveLength(1);
  });
  it('passes a button with text', () => {
    expect(buttonNameRule.evaluate(doc('<button>Save</button>'))).toHaveLength(0);
  });
  it('passes a button with aria-label', () => {
    expect(buttonNameRule.evaluate(doc('<button aria-label="Close"></button>'))).toHaveLength(0);
  });
  it('handles input buttons via value', () => {
    expect(buttonNameRule.evaluate(doc('<input type="submit" value="Go">'))).toHaveLength(0);
    expect(buttonNameRule.evaluate(doc('<input type="button">'))).toHaveLength(1);
  });
});

describe('viewportZoomRule', () => {
  it('flags user-scalable=no', () => {
    const d = doc('<meta name="viewport" content="width=device-width, user-scalable=no">');
    expect(viewportZoomRule.evaluate(d)).toHaveLength(1);
  });
  it('flags maximum-scale=1', () => {
    const d = doc('<meta name="viewport" content="width=device-width, maximum-scale=1.0">');
    expect(viewportZoomRule.evaluate(d)).toHaveLength(1);
  });
  it('passes a permissive viewport', () => {
    const d = doc('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(viewportZoomRule.evaluate(d)).toHaveLength(0);
  });
  it('passes when there is no viewport meta', () => {
    expect(viewportZoomRule.evaluate(doc('<head></head>'))).toHaveLength(0);
  });
});

describe('duplicateIdRule', () => {
  it('flags duplicate ids', () => {
    const issues = duplicateIdRule.evaluate(doc('<div id="x"></div><div id="x"></div>'));
    expect(issues).toHaveLength(1);
    expect(issues[0].snippet).toContain('2');
  });
  it('never maps to the obsolete 4.1.1 Parsing', () => {
    const pages = [
      '<div id="x"></div><div id="x"></div>',
      '<label for="x">A</label><input id="x"><input id="x">',
      '<p id="h">Hint</p><p id="h">Other</p><input aria-describedby="h">',
    ];
    for (const html of pages) {
      for (const issue of duplicateIdRule.evaluate(doc(html))) {
        expect(issue.wcagCriterion).not.toMatch(/4\.1\.1|Parsing/);
      }
    }
  });
  it('reports an unreferenced duplicate as a minor best practice', () => {
    const [issue] = duplicateIdRule.evaluate(doc('<div id="x"></div><div id="x"></div>'));
    expect(issue.wcagLevel).toBe('best-practice');
    expect(issue.wcagCriterion).toMatch(/^Best practice/);
    expect(issue.severity).toBe('minor');
  });
  it('maps a duplicate that a label for points at to 4.1.2', () => {
    const [issue] = duplicateIdRule.evaluate(
      doc('<label for="email">Email</label><input id="email"><input id="email">'),
    );
    expect(issue.wcagCriterion).toBe('4.1.2 Name, Role, Value');
    expect(issue.wcagLevel).toBe('A');
    expect(issue.severity).toBe('moderate');
    expect(issue.impact).toMatch(/label for/);
  });
  it('maps a duplicate that aria-labelledby points at (one of several tokens) to 4.1.2', () => {
    const [issue] = duplicateIdRule.evaluate(
      doc('<span id="a">A</span><span id="t">T</span><span id="t">U</span><div aria-labelledby="a  t"></div>'),
    );
    expect(issue.wcagCriterion).toBe('4.1.2 Name, Role, Value');
    expect(issue.impact).toMatch(/aria-labelledby/);
  });
  it('maps a duplicate that aria-describedby or table headers point at to 1.3.1', () => {
    const [byAria] = duplicateIdRule.evaluate(
      doc('<p id="h">Hint</p><p id="h">Other</p><input aria-describedby="h">'),
    );
    expect(byAria.wcagCriterion).toBe('1.3.1 Info and Relationships');
    const [byHeaders] = duplicateIdRule.evaluate(
      doc('<table><tr><th id="c">C</th><th id="c">D</th></tr><tr><td headers="c">1</td></tr></table>'),
    );
    expect(byHeaders.wcagCriterion).toBe('1.3.1 Info and Relationships');
  });
  it('prefers 4.1.2 when both a name and another relationship point at the id', () => {
    const [issue] = duplicateIdRule.evaluate(
      doc('<span id="t">T</span><span id="t">U</span><b aria-labelledby="t"></b><i aria-controls="t"></i>'),
    );
    expect(issue.wcagCriterion).toBe('4.1.2 Name, Role, Value');
  });
  it('ignores for= on elements other than label, and list= on elements other than input', () => {
    const [issue] = duplicateIdRule.evaluate(
      doc('<output for="x"></output><div list="x"></div><div id="x"></div><div id="x"></div>'),
    );
    expect(issue.wcagLevel).toBe('best-practice');
  });
  it('says a fragment link on the page reaches only the first one (RAL.1-5), still as a best practice', () => {
    const [issue] = duplicateIdRule.evaluate(
      doc('<a href="#main">Skip to content</a><div id="main"></div><main id="main"></main>'),
    );
    expect(issue.wcagLevel).toBe('best-practice');
    expect(issue.impact).toMatch(/the link to "#main" on this page reaches only the first one/);
    expect(issue.impact).not.toMatch(/Nothing on the page refers to it/);
    const [viaArea] = duplicateIdRule.evaluate(
      doc('<map><area href="#a%20b"></map><div id="a b"></div><div id="a b"></div>'),
    );
    expect(viaArea.impact).toMatch(/link to "#a b"/);
    const [bad] = duplicateIdRule.evaluate(doc('<a href="#%E0%A4%A"></a><a href="#"></a><i id="x"></i><i id="x"></i>'));
    expect(bad.impact).toMatch(/Nothing on the page refers to it/);
  });
  it('does not count a reference to a different id', () => {
    const [issue] = duplicateIdRule.evaluate(
      doc('<label for="y">Y</label><input id="y"><div id="x"></div><div id="x"></div>'),
    );
    expect(issue.wcagLevel).toBe('best-practice');
  });
  it('passes unique ids', () => {
    expect(duplicateIdRule.evaluate(doc('<div id="a"></div><div id="b"></div>'))).toHaveLength(0);
  });
});

describe('positiveTabindexRule', () => {
  it('flags a positive tabindex', () => {
    expect(positiveTabindexRule.evaluate(doc('<div tabindex="3"></div>'))).toHaveLength(1);
  });
  it('passes tabindex 0 and -1', () => {
    expect(positiveTabindexRule.evaluate(doc('<div tabindex="0"></div>'))).toHaveLength(0);
    expect(positiveTabindexRule.evaluate(doc('<div tabindex="-1"></div>'))).toHaveLength(0);
  });
  it('ignores non-numeric tabindex', () => {
    expect(positiveTabindexRule.evaluate(doc('<div tabindex="abc"></div>'))).toHaveLength(0);
  });
});

describe('contrastRule', () => {
  it('flags low-contrast inline text', () => {
    const issues = contrastRule.evaluate(doc('<p style="color:#bbbbbb">Faint text</p>'));
    expect(issues).toHaveLength(1);
    expect(issues[0].ruleId).toBe('contrast');
  });
  it('passes high-contrast inline text', () => {
    expect(contrastRule.evaluate(doc('<p style="color:#111111">Dark text</p>'))).toHaveLength(0);
  });
  it('uses an inline ancestor background when present', () => {
    const d = doc('<div style="background-color:#000000"><span style="color:#222">Hi</span></div>');
    const issues = contrastRule.evaluate(d);
    // Dark text on dark bg should fail.
    expect(issues).toHaveLength(1);
  });
  it('ignores elements with a color but no text', () => {
    expect(contrastRule.evaluate(doc('<span style="color:#bbb"></span>'))).toHaveLength(0);
  });

  // #949494 on white is about 3.03:1: passes for large text, fails for other text.
  const MID = '#949494';
  it('passes 3.03:1 for large text (24px)', () => {
    expect(
      contrastRule.evaluate(doc(`<h1 style="color:${MID};font-size:24px">Big heading</h1>`)),
    ).toHaveLength(0);
  });
  it('passes 3.03:1 for large text given in pt (18pt)', () => {
    expect(contrastRule.evaluate(doc(`<p style="color:${MID};font-size:18pt">Big</p>`))).toHaveLength(0);
  });
  it('fails 3.03:1 just under the large size (23px, normal weight)', () => {
    const issues = contrastRule.evaluate(
      doc(`<p style="color:${MID};font-size:23px;font-weight:400">Text</p>`),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].impact).toMatch(/4\.5:1 minimum for text of this size/);
    expect(issues[0].suggestedFix).toMatch(/at least 4\.5:1/);
  });
  it('passes 3.03:1 for 18.66px text made bold by an inline weight', () => {
    expect(
      contrastRule.evaluate(doc(`<p style="color:${MID};font-size:18.66px;font-weight:700">B</p>`)),
    ).toHaveLength(0);
    expect(
      contrastRule.evaluate(
        doc(`<div style="font-weight:700"><span style="color:${MID};font-size:19px">B</span></div>`),
      ),
    ).toHaveLength(0);
  });
  // RAL.1-3: a weight that comes only from the tag may be undone by a stylesheet.
  it('treats a weight from the tag alone as unknown: 4.5:1 with the bold note', () => {
    for (const html of [
      `<h3 style="color:${MID};font-size:19px">Heading</h3>`,
      `<style>h2{font-weight:400}</style><h2 style="color:${MID};font-size:20px">Light heading</h2>`,
      `<style>th{font-weight:normal}</style><table><tr><th style="color:${MID};font-size:20px">Col</th></tr></table>`,
      `<strong style="color:${MID};font-size:19px">B</strong>`,
      `<strong><span style="color:${MID};font-size:19px">B</span></strong>`,
      `<div style="font-weight:700"><h3 style="color:${MID};font-size:19px">Restyled heading?</h3></div>`,
      `<p style="color:${MID};font-size:23px">No weight set</p>`,
    ]) {
      const issues = contrastRule.evaluate(doc(html));
      expect(issues, html).toHaveLength(1);
      expect(issues[0].impact, html).toMatch(/If this text is bold .* its weight is not set inline/);
    }
  });
  it('fails 3.03:1 for 19px text whose inline weight is normal, even in a heading', () => {
    expect(
      contrastRule.evaluate(doc(`<h3 style="color:${MID};font-size:19px;font-weight:normal">H</h3>`)),
    ).toHaveLength(1);
    expect(
      contrastRule.evaluate(doc(`<p style="color:${MID};font-size:19px;font-weight:600">P</p>`)),
    ).toHaveLength(1);
  });
  it('takes the size and weight from an inline-styled ancestor', () => {
    const d = doc(
      `<div style="font-size:20px;font-weight:bold"><span style="color:${MID}">Inherited</span></div>`,
    );
    expect(contrastRule.evaluate(d)).toHaveLength(0);
  });
  it('reads !important values', () => {
    expect(
      contrastRule.evaluate(doc(`<p style="color:${MID};font-size:30px !important">Big</p>`)),
    ).toHaveLength(0);
  });
  it('fails large text below 3:1, and says the large-text minimum', () => {
    const issues = contrastRule.evaluate(doc('<h1 style="color:#bbbbbb;font-size:32px">Faint</h1>'));
    expect(issues).toHaveLength(1);
    expect(issues[0].impact).toMatch(/below the 3:1 minimum for large text/);
    expect(issues[0].suggestedFix).toMatch(/at least 3:1/);
  });
  it('uses 4.5:1 when the size is not set inline, and says it passes if large', () => {
    const issues = contrastRule.evaluate(doc(`<h1 style="color:${MID}">Big heading</h1>`));
    expect(issues).toHaveLength(1);
    expect(issues[0].impact).toMatch(/If this text is large .* it passes/);
  });
  it('treats relative units as unknown size (em, rem, %)', () => {
    for (const size of ['2em', '2rem', '200%', 'xx-large']) {
      const issues = contrastRule.evaluate(
        doc(`<p style="color:${MID};font-size:${size}">Big?</p>`),
      );
      expect(issues).toHaveLength(1);
      expect(issues[0].impact).toMatch(/cannot tell/);
    }
  });
  it('gives no large-text note when the ratio is below 3:1 and the size is unknown', () => {
    const [issue] = contrastRule.evaluate(doc('<p style="color:#cccccc">faint</p>'));
    expect(issue.impact).not.toMatch(/If this text is large/);
  });
});

describe('textSize', () => {
  it('classifies inline sizes', () => {
    const el = (html: string): Element => doc(html).body.firstElementChild!;
    expect(textSize(el('<p style="font-size:24px">x</p>'))).toBe('large');
    expect(textSize(el('<p style="font-size:14px">x</p>'))).toBe('normal');
    expect(textSize(el('<p style="font-size:14pt;font-weight:bolder">x</p>'))).toBe('large');
    expect(textSize(el('<p style="font-size:.5px">x</p>'))).toBe('normal');
    expect(textSize(el('<p>x</p>'))).toBe('unknown-size');
    expect(textSize(el('<p style="font-size:20px">x</p>'))).toBe('unknown-weight');
    expect(textSize(el('<p style="font-size:20px;font-weight:300">x</p>'))).toBe('normal');
  });
  it('is large only when all of the text is, and normal when a run is known to be small', () => {
    const el = (html: string): Element => doc(html).body.querySelector('[style*="color"]')!;
    expect(textSize(el('<div style="color:#000;font-size:24px">A<br><span style="font-size:12px">b</span></div>'))).toBe('normal');
    expect(textSize(el('<div style="color:#000;font-size:24px">A <span style="font-size:30px">B</span></div>'))).toBe('large');
    expect(textSize(el('<div style="color:#000;font-size:24px">A <small>b</small></div>'))).toBe('unknown-size');
    // Text in a descendant with its own colour is checked on its own.
    expect(textSize(el('<div style="color:#000;font-size:24px">A <span style="color:#111;font-size:12px">b</span></div>'))).toBe('large');
  });
});

// RAL.1-2: probes from the round 1 review. Each failed WCAG 1.4.3 in Chromium
// (computed size and weight) and was flagged on main, but passed at c5dca00.
// RAL.2-2: a descendant's text is left out of its parent's check only when the rule checks the descendant itself.
describe('contrastRule: text in a descendant the rule does not check counts for the parent', () => {
  const MID = '#949494';
  const parent = (child: string) => `<div style="color:${MID};font-size:24px">Price ${child}</div>`;
  for (const child of [
    '<span style="color:inherit;font-size:12px">per month</span>',
    '<span style="color:currentColor;font-size:12px">per month</span>',
    '<span style="color:unset;font-size:12px">per month</span>',
    '<small style="color:inherit">per month</small>',
    '<span style="color:#94949;font-size:12px">per month</span>',
    '<span style="color:var(--muted);font-size:12px">per month</span>',
    '<span style="color:hsl(0,0%,58%);font-size:12px">per month</span>',
    '<span style="color:darkgray;font-size:12px">per month</span>',
    `<span aria-hidden="true" style="color:${MID};font-size:12px">per month</span>`,
    `<span role="presentation" style="color:${MID};font-size:12px">per month</span>`,
  ]) {
    it(`flags the parent: ${child}`, () => {
      const issues = contrastRule.evaluate(doc(parent(child)));
      expect(issues).toHaveLength(1);
      expect(issues[0].selector).toBe('div');
      expect(issues[0].suggestedFix).toMatch(/at least 4\.5:1/);
    });
  }
  it('still leaves out a descendant it checks on its own (a readable colour)', () => {
    const issues = contrastRule.evaluate(doc(parent(`<span style="color:#111;font-size:12px">per month</span>`)));
    expect(issues).toHaveLength(0);
  });
  it('reads an !important colour', () => {
    expect(contrastRule.evaluate(doc(`<p style="color:${MID} !important;font-size:12px">x</p>`))).toHaveLength(1);
  });
});

// RAL.2-3: size and weight come from the declaration the browser uses.
describe('contrastRule: the last declaration of a property wins', () => {
  const MID = '#949494';
  for (const html of [
    `<p style="color:${MID};font-size:24px;font-size:1rem">Body</p>`,
    `<p style="color:${MID};font-size:24px;font-size:clamp(14px,2vw,16px)">Body</p>`,
    `<p style="color:${MID};font-size:24px;font-size:12px">Body</p>`,
    `<div style="font-size:24px;font-size:1rem"><span style="color:${MID}">Body</span></div>`,
    `<p style="color:${MID};font-size:20px;font-weight:bold;font-weight:normal">Body</p>`,
    `<span style="color:${MID};font-size:20px;font-weight:700;font-weight:400">Body</span>`,
    `<div style="color:${MID};font-size:24px">Price <span style="/* small */font-size:12px">per month</span></div>`,
    `<p style="color:${MID};font-size:12px !important;font-size:24px">Body</p>`,
  ]) {
    it(`flags: ${html}`, () => {
      expect(contrastRule.evaluate(doc(html))).toHaveLength(1);
    });
  }
  it('still passes when the last declaration is the large one', () => {
    expect(contrastRule.evaluate(doc(`<p style="color:${MID};font-size:1rem;font-size:24px">Big</p>`))).toHaveLength(0);
    expect(
      contrastRule.evaluate(doc(`<span style="color:${MID};font-size:20px;font-weight:400;font-weight:700">Bold</span>`)),
    ).toHaveLength(0);
  });
});

// RAL.2-8: the guards no test covered.
describe('contrastRule: guards', () => {
  const MID = '#949494';
  it('a font shorthand on the way resets the weight (M5)', () => {
    const html = `<div style="font-weight:bold"><span style="font:20px serif"><span style="color:${MID};font-size:20px">Body</span></span></div>`;
    const issues = contrastRule.evaluate(doc(html));
    expect(issues).toHaveLength(1);
    expect(issues[0].impact).toMatch(/If this text is bold/);
  });
  it('a known small run outweighs an unknown one, and an unknown size outweighs an unknown weight (M8)', () => {
    const [small] = contrastRule.evaluate(
      doc(`<div style="color:${MID};font-size:24px">A <span style="font-size:12px">b</span> <small>c</small></div>`),
    );
    expect(small.impact).toMatch(/for text of this size/);
    expect(textSize(doc(`<div style="color:#000;font-size:20px">A <small>b</small></div>`).body.firstElementChild!)).toBe(
      'unknown-size',
    );
    const [unknown] = contrastRule.evaluate(doc(`<div style="color:${MID};font-size:20px">A <small>b</small></div>`));
    expect(unknown.impact).toMatch(/If this text is large/);
  });
});

describe('contrastRule: text whose size the scan cannot know is never large', () => {
  const MID = '#949494'; // 3.03:1 on white
  const flagged: Array<[string, string]> = [
    ['inline-sized child', `<div style="color:${MID};font-size:24px">Price<br><span style="font-size:12px">per month</span></div>`],
    ['table cell, inline-sized child', `<table><tr><td style="color:${MID};font-size:24px">Price<br><span style="font-size:12px">per month</span></td></tr></table>`],
    ['small child', `<p style="color:${MID};font-size:24px">Title <small>caption</small></p>`],
    ['class-sized child', `<style>.note{font-size:12px}</style><p style="color:${MID};font-size:24px">Title <span class="note">caption</span></p>`],
    ['font shorthand on the element', `<div style="font-size:24px"><span style="font:12px serif;color:${MID}">small</span></div>`],
    ['font size attribute on the way', `<div style="font-size:24px"><font size="2"><span style="color:${MID}">old mail</span></font></div>`],
    ['small element', `<div style="font-size:24px"><small style="color:${MID}">fine print</small></div>`],
    ['h6 element', `<div style="font-size:24px"><h6 style="color:${MID}">Note</h6></div>`],
    ['sub element', `<div style="font-size:24px">x<sub style="color:${MID}">2</sub></div>`],
    ['code element', `<div style="font-size:24px"><code style="color:${MID}">npm ci</code></div>`],
    ['p sized by a stylesheet', `<style>p{font-size:16px}</style><div style="font-size:24px"><p style="color:${MID}">Body text</p></div>`],
    ['relative unit on the element (RAL.1-7)', `<div style="font-size:30px"><span style="font-size:0.5em;color:${MID}">half</span></div>`],
    ['classed span on the way', `<div style="font-size:24px"><span class="tiny"><span style="color:${MID}">x</span></span></div>`],
  ];
  for (const [label, html] of flagged) {
    it(`flags it: ${label}`, () => {
      const issues = contrastRule.evaluate(doc(html));
      expect(issues).toHaveLength(1);
      expect(issues[0].suggestedFix).toMatch(/at least 4\.5:1/);
    });
  }
  it('says "for text of this size" when a run is known to be small, and "passes if large" when unknown', () => {
    expect(contrastRule.evaluate(doc(flagged[0][1]))[0].impact).toMatch(/for text of this size/);
    expect(contrastRule.evaluate(doc(flagged[2][1]))[0].impact).toMatch(/If this text is large/);
  });
  it('still passes the cases the fix was for', () => {
    for (const html of [
      `<h1 style="color:${MID};font-size:32px">Big</h1>`,
      `<span style="font-size:24px"><span style="color:${MID}">Big</span></span>`,
      `<p style="color:${MID};font-size:14pt;font-weight:bold">Big</p>`,
      `<div style="font-size:24px"><a href="/x"><em style="color:${MID}">Big link</em></a></div>`,
      `<div style="font-size:24px"><strong><span style="color:${MID}">Big and bold</span></strong></div>`,
    ]) {
      expect(contrastRule.evaluate(doc(html)), html).toHaveLength(0);
    }
  });
});
