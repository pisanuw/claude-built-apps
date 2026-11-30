// @vitest-environment jsdom
/**
 * AC-49: the Differences tab under jsdom (faults by page in two labelled
 * groups, each with its class in plain words, severity, page, heard text,
 * intended text and why it matters; the tabs operable by keyboard), and the
 * faults in the Markdown report. Playwright repeats the keyboard path in a
 * real browser (e2e/walkthrough.spec.ts).
 */
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { FAULT_CLASSES, NO_TAGS_TO_COMPARE } from '../src/core/faults';
import { checkPayload, type Payload } from '../src/core/payload';
import { buildResult, toJson, toMarkdown } from '../src/core/report';
import { NO_DIFFERENCES } from '../src/core/text';
import { buildTranscript } from '../src/core/transcript';
import { NOT_INTENDED, NOTHING_HEARD } from '../src/ui/differences';
import { resultView } from '../src/ui/result';

const cap = (name: string): Payload => checkPayload(JSON.parse(fs.readFileSync(`test/captures/${name}.json`, 'utf8')));

/** A capture with faults of both kinds: untagged-text.pdf with a word lost from its heard text. */
function mixed(): Payload {
  const p = cap('untagged-text');
  for (const h of p.heard) if (h.n === 'End of the document.') h.n = 'End of the';
  return p;
}

const view = (payload: Payload, fileName = 'x.pdf') => {
  const v = resultView(document, { payload, fileName });
  document.body.replaceChildren(v.el);
  return v;
};
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

afterEach(() => document.body.replaceChildren());

describe('AC-49: the Differences tab', () => {
  it('lists faults by page in two labelled groups, each with its class in plain words, severity, page, the heard and intended text and why it matters', () => {
    const { el } = view(mixed());
    const panel = el.querySelector('#panel-differences')!;
    const groups = [...panel.querySelectorAll('section.fault-group:not(.quirks)')];
    expect(groups.map((g) => g.querySelector('h3')!.textContent)).toEqual(['File faults (1)', 'Reading differences (1)']);
    // Below them, the viewer quirks this file shows (AC-55).
    expect(panel.querySelector('section.quirks h3')!.textContent).toBe('Viewer quirks (not counted against your file) (1)');
    expect(groups[0].getAttribute('aria-labelledby')).toBe('group-file');
    const file = groups[0].querySelector('li.fault')!;
    expect(file.querySelector('.fault-head')!.textContent).toBe('Text outside the tags (error), page 1');
    const dd = (li: Element) => [...li.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]);
    expect(dd(file)).toEqual([
      ['Heard', '9 to 5'],
      ['Intended', NOT_INTENDED],
      ['Why it matters', FAULT_CLASSES['untagged-content'].why],
    ]);
    const reading = groups[1].querySelector('li.fault')!;
    expect(reading.querySelector('.fault-head')!.textContent).toBe('Heard differently (error), page 1');
    expect(dd(reading)).toEqual([
      ['Heard', NOTHING_HEARD],
      ['Intended', 'document.'],
      ['Why it matters', FAULT_CLASSES['heard-differs'].why],
    ]);
  });

  it('acceptance/m5.md note: untagged text that is not heard shows the text the file draws, in the tab and the Markdown', () => {
    const p = cap('untagged-text');
    for (const h of p.heard) if (['9', 'to', '5'].includes(h.n ?? '') && ['47', '51', '55', '-1000000008', '-1000000010', '-1000000012'].includes(h.i)) h.n = ' ';
    const r = buildResult(p, buildTranscript(p), 'x.pdf');
    const f = r.faults!.find((x) => x.class === 'untagged-content')!;
    expect(f).toMatchObject({ heard: '', drawn: '9 to 5' });
    const v = view(p);
    const li = v.el.querySelector('#panel-differences li.fault')!;
    expect([...li.querySelectorAll('dt')].map((d) => d.textContent)).toContain('Drawn');
    expect(li.querySelector('dt + dd')!.textContent).toBe('9 to 5');
    expect(toMarkdown(r)).toContain('drawn "9 to 5"');
    // A heard untagged run has no Drawn row: its heard text is the drawn text.
    const heard = view(cap('untagged-text')).el.querySelector('#panel-differences li.fault')!;
    expect([...heard.querySelectorAll('dt')].map((d) => d.textContent)).not.toContain('Drawn');
  });

  it('orders each group by page and says when a group is empty', () => {
    const p = cap('no-alt');
    const { el } = view(p);
    const groups = [...el.querySelectorAll('#panel-differences section.fault-group:not(.quirks)')];
    expect(groups[0].querySelector('.fault-head')!.textContent).toBe('Figure with no description (error), page 1');
    expect(groups[0].querySelector('dd')!.textContent).toBe('figure, no description');
    expect(groups[1].querySelector('h3')!.textContent).toBe('Reading differences (0)');
    expect(groups[1].textContent).toContain('None found.');
  });

  it('a reading-order fault names its two blocks with their pages, in the heard and the intended order', () => {
    const { el } = view(cap('order-swap'));
    const dds = [...el.querySelectorAll('#panel-differences dd')].map((d) => d.textContent);
    expect(dds[0]).toBe('“Then, take out the” (page 1), then “First, open the box.” (page 1)');
    expect(dds[1]).toBe('“First, open the box.” (page 1), then “Then, take out the” (page 1)');
  });

  it('shows warnings as text, and the empty state of section 4 when nothing is found', () => {
    const { el } = view(cap('rtl-reversed'));
    expect(el.querySelector('#panel-differences .fault-head')!.textContent).toBe('Right-to-left text stored reversed (warning), page 1');
    const good = view(cap('good-table')).el;
    expect(good.querySelector('#panel-differences > p.notice')!.textContent).toBe(NO_DIFFERENCES);
    // Only the viewer quirk follows the empty state: it is listed, not counted (AC-55).
    expect([...good.querySelectorAll('#panel-differences section.fault-group')].map((g) => g.className)).toEqual(['fault-group quirks']);
    expect(good.querySelector('#tab-differences')!.textContent).toBe('Differences');
  });

  it('says there is nothing to compare for a PDF with no tags', () => {
    const { el } = view({ ...cap('basic'), tagged: false });
    expect(el.querySelector('#panel-differences')!.textContent).toBe(NO_TAGS_TO_COMPARE);
    expect(el.querySelector('#panel-differences')!.textContent).toMatch(/no tags, so there is no intended reading/);
  });

  it('R4.1-4: the downloads agree with the screen for a PDF with no tags: faults and intended are null, the Markdown says there is nothing to compare, once', () => {
    const p = { ...cap('basic'), tagged: false };
    const r = buildResult(p, buildTranscript(p), 'x.pdf');
    expect(r.faults).toBeNull();
    expect(r.intended).toBeNull();
    expect(JSON.parse(toJson(r))).toMatchObject({ faults: null, intended: null });
    const md = toMarkdown(r);
    expect(md).toContain(NO_TAGS_TO_COMPARE);
    expect(md).not.toContain(NO_DIFFERENCES);
    expect(md.split(NO_TAGS_TO_COMPARE)).toHaveLength(2);
    expect(r.notes).not.toContain(NO_TAGS_TO_COMPARE);
    // A tagged file with no fault keeps section 4's sentence and an empty list.
    const good = buildResult(cap('good-table'), buildTranscript(cap('good-table')), 'x.pdf');
    expect(good.faults).toEqual([]);
    expect(toMarkdown(good)).toContain(NO_DIFFERENCES);
  });

  it('every control is reachable and operable by keyboard: the tabs follow the ARIA pattern', () => {
    const { el } = view(mixed());
    const t = el.querySelector<HTMLButtonElement>('#tab-transcript')!;
    const d = el.querySelector<HTMLButtonElement>('#tab-differences')!;
    const tp = el.querySelector<HTMLElement>('#panel-transcript')!;
    const dp = el.querySelector<HTMLElement>('#panel-differences')!;
    expect(d.textContent).toBe('Differences (2)');
    expect([t.tabIndex, d.tabIndex, tp.hidden, dp.hidden]).toEqual([0, -1, false, true]);
    t.focus();
    key(t, 'ArrowRight');
    expect(document.activeElement).toBe(d);
    expect([d.getAttribute('aria-selected'), d.tabIndex, t.tabIndex, tp.hidden, dp.hidden]).toEqual(['true', 0, -1, true, false]);
    // Four tabs: Transcript, Differences, veraPDF and Not covered (AC-51, AC-56).
    const v = el.querySelector<HTMLButtonElement>('#tab-verapdf')!;
    const n = el.querySelector<HTMLButtonElement>('#tab-not-covered')!;
    key(d, 'ArrowRight');
    expect(document.activeElement).toBe(v);
    key(v, 'ArrowRight');
    expect(document.activeElement).toBe(n);
    key(n, 'ArrowRight');
    expect(document.activeElement).toBe(t);
    key(t, 'End');
    expect(document.activeElement).toBe(n);
    key(n, 'Home');
    expect(document.activeElement).toBe(t);
    key(t, 'ArrowLeft');
    expect(document.activeElement).toBe(n);
    key(n, 'ArrowLeft');
    key(v, 'ArrowLeft');
    expect(document.activeElement).toBe(d);
    // Other keys do nothing; a click selects too.
    expect(key(d, 'a')).toBe(true);
    t.click();
    expect(tp.hidden).toBe(false);
    // The panels are focusable, so a keyboard user reaches the list after the tab.
    expect(dp.tabIndex).toBe(0);
    expect(dp.getAttribute('aria-labelledby')).toBe('tab-differences');
  });
});

describe('the faults in the reports', () => {
  it('the JSON holds each fault with key, class, kind, severity, page, heard, intended and quirk; the Markdown lists them in the two groups', () => {
    const p = mixed();
    const r = buildResult(p, buildTranscript(p), 'mixed.pdf');
    const json = JSON.parse(toJson(r)) as { faults: Record<string, unknown>[] };
    expect(Object.keys(json.faults[0])).toEqual(['key', 'class', 'kind', 'severity', 'page', 'heard', 'intended', 'quirk']);
    expect(json.faults.every((f) => f.quirk === false)).toBe(true);
    const md = toMarkdown(r);
    expect(md).toContain('## Differences');
    expect(md).toContain('### File faults\n\n- p. 1, Text outside the tags (error): heard "9 to 5"; intended nothing.');
    expect(md).toContain('### Reading differences\n\n- p. 1, Heard differently (error): heard nothing; intended "document.".');
    const none = buildResult(cap('basic'), buildTranscript(cap('basic')), 'basic.pdf');
    expect(toMarkdown(none)).toContain(`## Differences\n\n${NO_DIFFERENCES}`);
    const one = buildResult(cap('no-alt'), buildTranscript(cap('no-alt')), 'no-alt.pdf');
    expect(toMarkdown(one)).toContain('### Reading differences\n\nNone found.');
  });
});
