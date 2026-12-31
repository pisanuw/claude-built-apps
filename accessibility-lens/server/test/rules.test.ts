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
import { contrastRule } from '../src/engine/rules/contrast.js';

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
  it('reads the last visibility declaration', () => {
    expect(
      linkTextRule.evaluate(doc('<a href="/"><span style="visibility:visible;visibility:hidden">Home</span></a>')),
    ).toHaveLength(1);
    expect(
      linkTextRule.evaluate(doc('<a href="/"><span style="visibility:hidden;visibility:visible">Home</span></a>')),
    ).toHaveLength(0);
  });
  // RAL.3-4: an unclosed comment runs to the end of the style, as in CSS.
  it('ignores a declaration inside an unclosed comment', () => {
    expect(
      linkTextRule.evaluate(doc('<a href="/"><img alt="Home" style="display:none;/*x;display:inline"></a>')),
    ).toHaveLength(1);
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

  // #949494 on white is about 3.03:1: it would pass as large text, and fails as other text.
  const MID = '#949494';
  it('uses 4.5:1 for all text, large or not', () => {
    for (const html of [
      `<h1 style="color:${MID};font-size:32px">Big heading</h1>`,
      `<p style="color:${MID};font-size:18pt">Big</p>`,
      `<p style="color:${MID};font-size:20px;font-weight:bold">Bold</p>`,
      `<p style="color:${MID};font-size:12px">Small</p>`,
    ]) {
      const issues = contrastRule.evaluate(doc(html));
      expect(issues, html).toHaveLength(1);
      expect(issues[0].impact, html).toMatch(/below the 4\.5:1 minimum\./);
      expect(issues[0].suggestedFix, html).toMatch(/at least 4\.5:1/);
    }
  });
  it('says large text would pass when the ratio is 3:1 or more', () => {
    const [issue] = contrastRule.evaluate(doc(`<p style="color:${MID}">Body</p>`));
    expect(issue.impact).toMatch(/If this text is large \(at least 24px, or 18\.66px bold\), the minimum is 3:1 and it passes/);
  });
  it('gives no large-text note when the ratio is below 3:1', () => {
    const [issue] = contrastRule.evaluate(doc('<h1 style="color:#bbbbbb;font-size:32px">Faint</h1>'));
    expect(issue.impact).not.toMatch(/If this text is large/);
  });
});
