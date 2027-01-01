// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { analyze } from '../src/core/analyze';
import { parseHar } from '../src/core/har';
import { sampleHarText } from '../src/core/sample';
import { initApp } from '../src/ui/app';

const app = (): HTMLElement => document.getElementById('app')!;
const text = (sel: string): string => app().querySelector(sel)!.textContent!.replace(/\s+/g, ' ').trim();
const { entries } = parseHar(sampleHarText());
const { findings } = analyze(entries);
const css = readFileSync('src/ui/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rulesIn = (selector: string): string =>
  [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].filter(([, s]) => s.split(',').some((x) => x.trim() === selector)).map((m) => m[2]).join(';');

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  initApp(app());
});

describe('the first screen', () => {
  it("shows the sample session's own numbers, and says it is the sample", () => {
    const rank = findings.findIndex((f) => f.detector === 'repeated-calls');
    expect(text('#preview figcaption strong')).toBe(`Sample session: ${entries.length} requests, ${findings.length} findings`);
    expect(text('.preview-note .note')).toMatch(new RegExp(`^Finding ${rank + 1} of ${findings.length}, ~.+ avoidable$`));
    expect(text('.preview-fix')).toBe(`Fix: ${findings[rank].remediation}`);
    expect(app().querySelectorAll('#preview svg title')).toHaveLength(entries.length);
    expect(app().querySelectorAll('#preview svg .wf-hl')).toHaveLength(findings[rank].entries.length);
  });

  it('says what a HAR file is, and keeps the privacy statement', () => {
    expect(text('.intro')).toMatch(/^A HAR file is your browser’s own record of every request a page made\./);
    expect(text('.privacy')).toMatch(/parsed in your browser and never uploaded anywhere/);
  });
});

describe('the report', () => {
  beforeEach(() => app().querySelector<HTMLButtonElement>('#sample-btn')!.click());

  it('takes the place of the preview and names its file', () => {
    expect(app().classList.contains('has-report')).toBe(true);
    expect(text('.report-title')).toBe('Report on sample-session.har');
    expect(text('.privacy')).toMatch(/never uploaded anywhere/);
  });

  it('numbers the findings in order, each with its strip, one tick for each request', () => {
    const rows = [...app().querySelectorAll('.finding')];
    expect(rows.map((r) => r.querySelector('.rank')!.textContent)).toEqual(findings.map((_, i) => String(i + 1)));
    expect(rows.map((r) => r.querySelectorAll('.strip-tick').length)).toEqual(findings.map((f) => f.entries.length));
  });

  it('sets header values as code, without the backticks', () => {
    expect(text('.finding .fix code')).toBe('Cache-Control: public, max-age=31536000, immutable');
    expect(app().querySelector('#findings')!.textContent).not.toContain('`');
  });
});

/** A HAR of `n` plain API calls, one after another, as a browser would save it. */
const har = (n: number, over: (i: number) => object = () => ({})): string =>
  JSON.stringify({
    log: {
      entries: Array.from({ length: n }, (_, i) => ({
        startedDateTime: new Date(Date.UTC(2027, 0, 1) + i * 100).toISOString(),
        time: 20,
        timings: { send: 1, wait: 15, receive: 4 },
        request: { method: 'GET', url: `https://a.test/page-${String.fromCharCode(97 + (i % 26))}-${i}`, httpVersion: 'h2', headers: [] },
        response: { status: 200, httpVersion: 'h2', headers: [], content: { size: 400, mimeType: 'text/html' }, _transferSize: 300 },
        ...over(i),
      })),
    },
  });
/** jsdom's File cannot be read as text, so a file here is what the page uses of one. */
const choose = async (name: string, read: () => Promise<string>, size = 1000): Promise<void> => {
  const input = app().querySelector<HTMLInputElement>('#file-input')!;
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name, size, text: read }] });
  input.dispatchEvent(new Event('change'));
  await new Promise((done) => setTimeout(done));
};
const open = (name: string, body: string): Promise<void> => choose(name, () => Promise.resolve(body));

describe('the drop box by keyboard', () => {
  const press = (key: string, repeat = false): KeyboardEvent => {
    const e = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
    app().querySelector('#dropzone')!.dispatchEvent(e);
    return e;
  };

  it('opens the chooser on Space and on Enter without also scrolling the page', () => {
    const click = vi.spyOn(app().querySelector<HTMLInputElement>('#file-input')!, 'click').mockImplementation(() => {});
    expect(press(' ').defaultPrevented).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);
    expect(press('Enter').defaultPrevented).toBe(true);
    expect(click).toHaveBeenCalledTimes(2);
  });

  it('opens one chooser while the key is held, and leaves every other key alone', () => {
    const click = vi.spyOn(app().querySelector<HTMLInputElement>('#file-input')!, 'click').mockImplementation(() => {});
    expect(press(' ', true).defaultPrevented).toBe(true);
    for (const key of ['Tab', 'PageDown', 'ArrowDown', 'a']) expect(press(key).defaultPrevented, key).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });
});

describe('the note on the marker', () => {
  /** jsdom measures nothing, so the test gives the sizes: the marker, one bar on it, and the note's two lines. */
  const sized = (note: (short: boolean) => number): string => {
    const real = Element.prototype.getBoundingClientRect;
    const box = (left: number, top: number, right: number, bottom: number): DOMRect => ({ left, top, right, bottom }) as DOMRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const at = this.closest('.preview-note');
      if (this === at) return box(0, 100, 180, 172);
      if (at) return box(12, 110, note(at.classList.contains('short')), 160);
      // The chart moves down when the note is above it, so a bar measured then is in the wrong place.
      if (this.closest('.wf-marked')) return app().querySelector('.preview-note.apart') ? box(200, 400, 220, 406) : box(200, 120, 220, 126);
      return real.call(this);
    };
    try {
      window.innerWidth += 1;
      window.dispatchEvent(new Event('resize'));
      return app().querySelector('.preview-note')!.className;
    } finally {
      Element.prototype.getBoundingClientRect = real;
    }
  };

  it('stays whole while it clears the bars, is said shorter when it does not, and goes above the chart after that', () => {
    expect(sized(() => 190)).toBe('preview-note');
    expect(sized((short) => (short ? 190 : 210))).toBe('preview-note short');
    expect(sized(() => 210)).toBe('preview-note apart');
    expect(rulesIn('.preview-note.short .count')).toMatch(/display:\s*none/);
    expect(rulesIn('.preview-note.apart')).toMatch(/position:\s*static/);
  });
});

describe('the first screen of a phone', () => {
  it('has the two ways in before the sample in the page, so the keyboard meets them in the order they are seen', () => {
    const all = [...app().querySelectorAll('#dropzone, #sample-btn, #preview')].map((n) => n.id);
    expect(all).toEqual(['dropzone', 'sample-btn', 'preview']);
    expect(app().querySelectorAll('#preview :is(a, button, input, [tabindex])')).toHaveLength(0);
    // What CSS moves below the sample is never focused.
    expect(app().querySelectorAll(':is(.intro, .how, .privacy, .said) :is(a, button, input, [tabindex])')).toHaveLength(0);
  });

  it('gives the sample a later place than the ways in, which keep theirs', () => {
    const narrow = css.slice(css.indexOf('@media (max-width: 860px)'), css.indexOf('@media (max-width: 640px)'));
    expect(narrow).toMatch(/\.preview \{\s*order: 2;/);
    expect(narrow).toMatch(/\.intro,\s*\.how,\s*\.privacy \{\s*order: 3;/);
    expect(css).not.toMatch(/(?:\.dropzone|\.actions|#sample-btn)[^{}]*\{[^}]*\border:\s*-?\d/);
    expect(text('#dropzone .short')).toBe('Choose a .har file');
  });
});

describe('a file that cannot be read', () => {
  it('names the file and the reason in an alert, and goes back to the first screen', async () => {
    app().querySelector<HTMLButtonElement>('#sample-btn')!.click();
    await open('<b>notes</b>.har', '{}');
    expect(app().querySelector('#error')!.getAttribute('role')).toBe('alert');
    expect(text('#error strong')).toBe('<b>notes</b>.har was not read.');
    expect(text('#error')).toContain('has no log.entries array');
    expect(app().classList.contains('has-report')).toBe(false);
    expect(app().querySelector('#results')!.innerHTML).toBe('');
  });

  it('says so when the browser cannot open it at all, and clears it all at the next good file', async () => {
    await choose('a-folder', () => Promise.reject(new DOMException('gone', 'NotFoundError')));
    expect(text('#error')).toMatch(/^a-folder was not read\. ?The browser could not open it\./);
    expect(text('#reading')).toBe('');
    await open('good.har', har(3));
    expect(text('#error')).toBe('');
    expect(text('.report-title')).toBe('Report on good.har');
  });
});

describe('a session that is too large, and a file that is', () => {
  it('says the size of a file the browser could not open, instead of guessing at a folder', async () => {
    await choose('huge.har', () => Promise.reject(new Error('no')), 900 * 1024 * 1024);
    expect(text('#error')).toMatch(/At 900\.00 MB it may be too large: record a shorter session\.$/);
    expect(text('#error')).not.toMatch(/folder/);
  });

  it('says how many requests and megabytes a session has when reading it fails', async () => {
    const spy = vi.spyOn(Map.prototype, 'values').mockImplementationOnce(() => {
      throw new RangeError('Maximum call stack size exceeded');
    });
    try {
      await open('long.har', har(50_000));
    } finally {
      spy.mockRestore();
    }
    expect(text('#error')).toMatch(/may be too large for the page: 50000 requests \(\d+\.\d+ MB\)\. Record a shorter one/);
  });
});

describe('two files, one slow', () => {
  it('keeps the newer report, and the line about the newer file', async () => {
    const wait: ((t: string) => void)[] = [];
    const slow = (): Promise<string> => new Promise((done) => wait.push(done));
    await choose('first.har', slow);
    await choose('second.har', slow);
    wait[0](har(3));
    await new Promise((done) => setTimeout(done));
    expect(text('#reading')).toMatch(/^Reading second\.har/);
    expect(app().querySelector('.report-title')).toBeNull();
    wait[1](har(3));
    await vi.waitFor(() => expect(text('.report-title')).toBe('Report on second.har'));
    expect(text('#reading')).toBe('');
    await choose('third.har', slow);
    app().querySelector<HTMLButtonElement>('#sample-btn')!.click();
    expect(text('#reading')).toBe('');
    wait[2]('{}');
    await new Promise((done) => setTimeout(done));
    expect(text('.report-title')).toBe('Report on sample-session.har');
    expect(text('#error')).toBe('');
  });
});

describe('a file full of markup', () => {
  const X = '<img src=x onerror=alert(1)>';
  const hostile = JSON.stringify({
    log: {
      entries: [
        ...[1, 2, 3].map((i) => ({
          startedDateTime: new Date(Date.UTC(2027, 0, 1) + i * 100).toISOString(),
          time: 20,
          timings: { wait: 20 },
          request: { method: X, url: `${X} bad address`, headers: [] },
          response: { status: 500, statusText: `${X}\`${X}\``, headers: [], content: { size: 10, mimeType: 'application/json' } },
        })),
        {
          startedDateTime: new Date(Date.UTC(2027, 0, 1)).toISOString(),
          time: 20,
          timings: { wait: 20 },
          request: { method: 'GET', url: 'https://a.test/app.js', headers: [] },
          response: { status: 200, headers: [{ name: 'Cache-Control', value: `max-age=0, ${X}` }], content: { size: 900, mimeType: 'text/javascript' } },
        },
      ],
    },
  });

  it('shows it all as text, in every place that shows something of the file', async () => {
    await open(`${X}.har`, hostile);
    expect(app().querySelectorAll('img, script, [onerror]')).toHaveLength(0);
    const shown = text('#results');
    expect(text('.report-title')).toBe(`Report on ${X}.har`);
    const places = {
      title: [...app().querySelectorAll('.finding-title')],
      explanation: [...app().querySelectorAll('.finding .body > p')],
      request: [...app().querySelectorAll('.requests .req')],
      label: [...app().querySelectorAll('#waterfall .wf-label')],
      tooltip: [...app().querySelectorAll('#waterfall title')],
    };
    for (const [name, nodes] of Object.entries(places)) expect(nodes.some((n) => /<img /i.test(n.textContent!)), name).toBe(true);
    expect(app().querySelector('.finding .body code')?.textContent).toBe(X);
    expect(shown).not.toContain('&lt;');
  });
});

describe('the other states of a report', () => {
  it('says which file it is reading, and how large, until the report is there', async () => {
    let done = (_: string): void => {};
    await choose('big.har', () => new Promise<string>((resolve) => (done = resolve)), 48 * 1024 * 1024);
    expect(text('#reading')).toBe('Reading big.har (48.00 MB)…');
    done(har(3));
    await vi.waitFor(() => expect(text('#reading')).toBe(''));
    expect(text('.report-title')).toBe('Report on big.har');
  });

  it('shows a clean session as its own strip, with nothing marked', async () => {
    await open('clean.har', har(3));
    expect(text('.clean')).toMatch(/^No issues detected\./);
    expect(app().querySelectorAll('.clean .strip-tick')).toHaveLength(3);
    expect(app().querySelector('.clean .wf-hl')).toBeNull();
  });

  it('says above the waterfall what a long session leaves out, and when a finding is not among the rows drawn', async () => {
    await open('long.har', har(450, (i) => (i === 449 ? { response: { status: 500, httpVersion: 'h2', headers: [], content: {} } } : {})));
    expect(text('#omitted')).toMatch(/^50 additional rows are not drawn \(400-row cap\)/);
    expect(app().querySelector('#omitted + #waterfall')).not.toBeNull();
    Element.prototype.scrollIntoView = () => {};
    const at = findingsShown().findIndex((t) => /500/.test(t));
    app().querySelector<HTMLButtonElement>(`button[data-highlight="${at}"]`)!.click();
    expect(text('#omitted')).toMatch(/None of this finding’s requests is among the rows drawn\.$/);
  });

  it('shortens a very long chain of addresses on the page, and keeps how it ends', async () => {
    const api = (i: number): object => ({
      startedDateTime: new Date(Date.UTC(2027, 0, 1) + i * 200).toISOString(),
      time: 190,
      request: { method: 'GET', url: `https://a.test/api/step-${i}x`, httpVersion: 'h2', headers: [] },
      response: { status: 200, httpVersion: 'h2', headers: [], content: { size: 400, mimeType: 'application/json' }, _transferSize: 300 },
    });
    await open('chain.har', har(40, api));
    const shown = text('.finding:has(.req) .body > p');
    expect(shown).toMatch(/\/api\/step-7x → … 31 more … → \/api\/step-39x execute strictly in sequence/);
    expect(shown.split(' → ')).toHaveLength(10);
  });

  it('says so when no request type is ticked', async () => {
    await open('few.har', har(3));
    const box = app().querySelector<HTMLInputElement>('#type-filters input')!;
    box.click();
    expect(text('#waterfall')).toBe('Nothing to draw: no request type is ticked.');
    box.click();
    expect(app().querySelectorAll('#waterfall svg title')).toHaveLength(3);
  });

  it('goes to the first marked row when the marked rows start below the screen, else to the waterfall', () => {
    app().querySelector<HTMLButtonElement>('#sample-btn')!.click();
    const went: [Element, unknown][] = [];
    Element.prototype.scrollIntoView = function (this: Element, how?: unknown) {
      went.push([this, how]);
    };
    const button = app().querySelector<HTMLButtonElement>('button[data-highlight="1"]')!;
    button.click();
    expect(went[0][0].id).toBe('waterfall');
    const real = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return { ...real.call(this), top: 0, bottom: this.classList.contains('wf-marked') ? 5000 : 0 } as DOMRect;
    };
    try {
      button.click();
    } finally {
      Element.prototype.getBoundingClientRect = real;
    }
    expect(went[1][0]).toBe(app().querySelector('#waterfall .wf-marked'));
  });

  it('says whether the report was copied', async () => {
    app().querySelector<HTMLButtonElement>('#sample-btn')!.click();
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      app().querySelector<HTMLButtonElement>('#copy-md')!.click();
      await vi.waitFor(() => expect(text('#copy-status')).toBe('Copied'));
      expect(writeText.mock.calls[0][0]).toMatch(/^# HAR Detective report — sample-session\.har/);
      app().querySelector<HTMLButtonElement>('#copy-md')!.click();
      await vi.waitFor(() => expect(text('#copy-status')).toMatch(/did not allow copying/));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

const findingsShown = (): string[] => [...app().querySelectorAll('.finding-title')].map((n) => n.textContent!);

describe('where the page is after a file', () => {
  it('goes to the report, or to the error, only when it would be off the screen', async () => {
    const went: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      went.push(this.id || this.className);
    };
    await open('a.har', har(3));
    await open('b.har', '{}');
    expect(went).toEqual([]);
    const real = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = () => ({ top: -115, bottom: -80 }) as DOMRect;
    try {
      await open('a.har', har(3));
      await open('b.har', '{}');
    } finally {
      Element.prototype.getBoundingClientRect = real;
    }
    expect(went).toEqual(['report-title', 'error']);
  });
});

describe('a change of window size', () => {
  it('draws again for a new width, and not when only the height changed (a phone folding its address bar away)', () => {
    const first = app().querySelector('#preview svg')!;
    window.dispatchEvent(new Event('resize'));
    expect(app().querySelector('#preview svg')).toBe(first);
    const was = window.innerWidth;
    window.innerWidth = was + 100;
    window.dispatchEvent(new Event('resize'));
    expect(app().querySelector('#preview svg')).not.toBe(first);
    window.innerWidth = was;
  });
});

describe('the link preview', () => {
  const html = readFileSync('index.html', 'utf8');
  const meta = (name: string): string | undefined => html.match(new RegExp(`<meta\\s+(?:property|name)="${name}"\\s+content="([^"]*)"`))?.[1];

  it('has an address on the app\'s own site, and a picture of the size it states', () => {
    expect(meta('og:url')).toBe('https://har-detective.hintwise.org/');
    expect(meta('og:image')).toBe('https://har-detective.hintwise.org/og.png');
    expect(meta('twitter:card')).toBe('summary_large_image');
    expect(meta('og:image:alt')).toMatch(/waterfall/);
    const png = readFileSync('public/og.png');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([Number(meta('og:image:width')), Number(meta('og:image:height'))]);
  });
});
