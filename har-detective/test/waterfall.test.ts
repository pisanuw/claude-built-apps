import { describe, expect, it } from 'vitest';
import { evidenceStrip, omittedRows, tickStep, waterfallSvg } from '../src/core/waterfall';
import { makeEntries } from './helpers';

describe('tickStep', () => {
  it('keeps the axis between 4 and 8 gridlines', () => {
    expect(tickStep(80)).toBe(10);
    expect(tickStep(1000)).toBe(200);
    expect(tickStep(6000)).toBe(1000);
    expect(tickStep(600000)).toBe(120000);
  });

  it('grows with the session, so that one entry with a wrong clock does not ask for millions of gridlines', () => {
    const years = Date.UTC(2027, 0, 1);
    expect(years / tickStep(years)).toBeLessThanOrEqual(8);
    const svg = waterfallSvg(makeEntries([{ url: 'https://a.test/1970', start: 0 }, { url: 'https://a.test/2027', start: years }]));
    expect(svg.match(/class="wf-grid"/g)!.length).toBeLessThanOrEqual(9);
  });
});

describe('waterfallSvg', () => {
  it('draws one row per entry with phase segments and tooltips', () => {
    const entries = makeEntries([
      { url: 'https://a.test/', type: 'document', start: 0, time: 100, phases: { dns: 10, connect: 20, wait: 50, receive: 20, send: 0 } },
      { url: 'https://a.test/app.js', type: 'script', start: 100, time: 60, phases: { wait: 40, receive: 19 } },
    ]);
    const svg = waterfallSvg(entries);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect((svg.match(/<title>/g) ?? []).length).toBe(2);
    expect(svg).toContain('/app.js');
    // dns + connect + wait + receive segments for the first row, and each row's type dot.
    for (const cls of ['p-dns', 'p-connect', 'p-wait', 'p-receive', 't-document', 't-script']) expect(svg).toContain(`class="${cls}"`);
    // Colours come from the page's stylesheet, so the waterfall follows the theme.
    expect(svg).not.toMatch(/(?:fill|stroke)="#/);
  });

  it('marks failed requests in red text', () => {
    const entries = makeEntries([{ url: 'https://a.test/api/x', status: 500 }, { url: 'https://a.test/ok' }]);
    const svg = waterfallSvg(entries);
    expect(svg.match(/class="wf-label failed"/g)).toHaveLength(1);
    expect(svg.match(/class="wf-label"/g)).toHaveLength(1);
  });

  it('says a row\'s type and a failure in words, not by colour alone', () => {
    const entries = makeEntries([
      { url: 'https://a.test/app.js', type: 'script' },
      { url: 'https://a.test/api/x', type: 'xhr', status: 404 },
      { url: 'https://a.test/api/y', type: 'xhr', status: 0 },
    ]);
    const svg = waterfallSvg(entries);
    expect([...svg.matchAll(/class="wf-type">([^<]+)</g)].map((m) => m[1])).toEqual(['js', 'xhr', 'xhr']);
    expect(svg).toContain('>/api/x 404</text>');
    expect(svg).toContain('>/api/y no response</text>');
    expect(svg).toContain('>/app.js</text>');
  });

  it('leaves the names out at label width 0, and keeps the first time inside the drawing', () => {
    const entries = makeEntries([{ url: 'https://a.test/a', start: 0, time: 50 }, { url: 'https://a.test/b', start: 50, time: 50 }]);
    const svg = waterfallSvg(entries, { labelWidth: 0, rowHeight: 12, width: 400, highlight: new Set([1]) });
    expect(svg).not.toMatch(/wf-label|wf-type|<circle|wf-alt/);
    expect(svg).toContain('text-anchor="start">0 ms');
    expect(svg).toContain('y="34" width="400" height="12" class="wf-hl"');
    expect(svg).toMatch(/height="8" class="p-/);
  });

  it('escapes markup in URLs', () => {
    const entries = makeEntries([{ url: 'https://a.test/p?q=<script>"x"' }]);
    const svg = waterfallSvg(entries);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });

  it('filters by type and highlights requested rows', () => {
    const entries = makeEntries([
      { url: 'https://a.test/a.js', type: 'script' },
      { url: 'https://a.test/api/x', type: 'xhr' },
    ]);
    const filtered = waterfallSvg(entries, { types: new Set(['xhr']) });
    expect(filtered).not.toContain('/a.js');
    expect(filtered).toContain('/api/x');
    const highlighted = waterfallSvg(entries, { highlight: new Set([1]) });
    expect(highlighted).toContain('class="wf-hl"');
    expect(filtered).not.toContain('class="wf-hl"');
  });

  it('puts a highlighted row, its name and its bars in one group, which gives them the colours made for the marker', () => {
    const entries = makeEntries([{ url: 'https://a.test/a' }, { url: 'https://a.test/b', status: 500 }]);
    const groups = waterfallSvg(entries, { highlight: new Set([1]) }).match(/<g class="wf-marked">.*?<\/g><\/g>/gs);
    expect(groups).toHaveLength(1);
    for (const part of ['class="wf-hl"', '>/b 500</text>', 'class="p-wait"']) expect(groups![0]).toContain(part);
    expect(waterfallSvg(entries)).not.toContain('wf-marked');
  });

  it('leaves out every second time on a narrow drawing, where two would touch, and keeps every line', () => {
    const entries = makeEntries([{ url: 'https://a.test/a', start: 0, time: 5680 }]);
    const times = (width: number): string[] => [...waterfallSvg(entries, { labelWidth: 0, width }).matchAll(/class="wf-tick"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(times(692)).toEqual(['0 ms', '1.00 s', '2.00 s', '3.00 s', '4.00 s', '5.00 s']);
    expect(times(286)).toEqual(['0 ms', '2.00 s', '4.00 s']);
    expect(waterfallSvg(entries, { labelWidth: 0, width: 286 }).match(/class="wf-grid"/g)).toHaveLength(6);
  });

  it('caps rows and reports the omission count', () => {
    const entries = makeEntries(Array.from({ length: 12 }, (_, i) => ({ url: `https://a.test/r${i}` })));
    const svg = waterfallSvg(entries, { maxRows: 5 });
    expect((svg.match(/<title>/g) ?? []).length).toBe(5);
    expect(omittedRows(entries, { maxRows: 5 })).toBe(7);
    expect(omittedRows(entries, {})).toBe(0);
  });

  it('draws a sliver for zero-duration cached entries', () => {
    const entries = makeEntries([
      { url: 'https://a.test/cached.js', fromCache: true, time: 0, phases: { send: 0, wait: 0, receive: 0 } },
    ]);
    expect(waterfallSvg(entries)).toContain('width="2" height="12" class="p-cached"');
  });
});

describe('evidenceStrip', () => {
  const ticks = (svg: string) => [...svg.matchAll(/<rect x="([\d.]+)" y="5" width="([\d.]+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);

  it('draws one tick per request at its share of the session, over one marker stroke', () => {
    const entries = makeEntries([{ start: 200, time: 100 }, { start: 500, time: 50 }]);
    const svg = evidenceStrip(entries, 1000);
    expect(ticks(svg)).toEqual([[200, 100], [500, 50]]);
    expect(svg).toContain('<rect x="188.0" y="0" width="374.0" height="20" class="wf-hl"/>');
    expect(svg).toContain('aria-hidden="true"');
  });

  it('keeps a short request visible and inside the strip, at the very end and in an empty session', () => {
    const entries = makeEntries([{ start: 1000, time: 0 }]);
    expect(ticks(evidenceStrip(entries, 1000))).toEqual([[990, 10]]);
    expect(ticks(evidenceStrip(makeEntries([{ start: 0, time: 0 }]), 0))).toEqual([[0, 10]]);
  });

  it('draws the session with nothing marked when asked', () => {
    const svg = evidenceStrip(makeEntries([{ start: 200, time: 100 }]), 1000, false);
    expect(ticks(svg)).toEqual([[200, 100]]);
    expect(svg).not.toContain('wf-hl');
  });

  it('keeps every tick up to 250 requests, and past that one, the longest, for each place', () => {
    const many = (n: number) => makeEntries(Array.from({ length: n }, () => ({ start: 400, time: 20 })));
    expect(ticks(evidenceStrip(many(250), 1000))).toHaveLength(250);
    const long = many(20_000);
    long[19_999].time = 90;
    long[0].start = 0;
    expect(ticks(evidenceStrip(long, 1000))).toEqual([[0, 20], [400, 90]]);
  });
});
