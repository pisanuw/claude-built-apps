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
  it('judges the image alt like link text ("more" is still generic)', () => {
    const issues = linkTextRule.evaluate(doc('<a href="/x"><img src="m.png" alt="More"></a>'));
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('moderate');
  });
});

describe('buttonNameRule', () => {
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
  it('fails 3.03:1 just under the large size (23px, not bold)', () => {
    const issues = contrastRule.evaluate(doc(`<p style="color:${MID};font-size:23px">Text</p>`));
    expect(issues).toHaveLength(1);
    expect(issues[0].impact).toMatch(/4\.5:1 minimum for text of this size/);
    expect(issues[0].suggestedFix).toMatch(/at least 4\.5:1/);
  });
  it('passes 3.03:1 for 18.66px bold text (inline weight, or a bold tag)', () => {
    expect(
      contrastRule.evaluate(doc(`<p style="color:${MID};font-size:18.66px;font-weight:700">B</p>`)),
    ).toHaveLength(0);
    expect(
      contrastRule.evaluate(doc(`<strong style="color:${MID};font-size:19px">B</strong>`)),
    ).toHaveLength(0);
    expect(
      contrastRule.evaluate(doc(`<h3 style="color:${MID};font-size:19px">Heading</h3>`)),
    ).toHaveLength(0);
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
    expect(textSize(el('<p>x</p>'))).toBe('unknown');
  });
});
