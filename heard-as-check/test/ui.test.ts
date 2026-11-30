// @vitest-environment jsdom
/**
 * Milestone 3's page under jsdom: AC-13 (the upload box only for this page's
 * payload version; the raw reading with "pdf.js <version> in Chromium
 * <version>"), AC-27 (a recorded example for a visitor, asking the capture
 * service nothing), AC-34 (the two downloads), AC-35 (the cut, the pages,
 * "Copy transcript") and AC-36 (the stage words in one polite live region).
 * Playwright repeats AC-27, AC-35 and AC-36 in a real browser (e2e/).
 */
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthClient } from '../src/lib/auth';
import type { CheckApi, JobView } from '../src/lib/check';
import { mount } from '../src/ui/app';
import { resultView, shownText } from '../src/ui/result';
import { uploadScreen } from '../src/ui/check';
import { EXAMPLE_FAILED, MOUNT_WORDS, NOT_AVAILABLE, NO_TAG_TEXT_NOTE, READING_SHOWN, checkDone, SESSION_ENDED, SIMULATED_LABEL, STAGE_WORDS } from '../src/core/text';
import { checkPayload, UNREADABLE_RESULT, type HeardRecord, type Payload } from '../src/core/payload';
import type { Sample } from '../src/samples';

type Listener = (event: AuthChangeEvent, session: Session | null) => void;
function fakeAuth(session: Session | null) {
  let listener: Listener | null = null;
  let current = session;
  const auth = {
    signInWithOAuth: vi.fn(async () => ({ data: {}, error: null })),
    verifyOtp: vi.fn(async () => ({ data: {}, error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    getSession: vi.fn(async () => ({ data: { session: current }, error: null })),
    onAuthStateChange: vi.fn((cb: Listener) => {
      listener = cb;
      return { data: { subscription: { id: 's', callback: cb, unsubscribe: vi.fn() } } };
    }),
  };
  return {
    client: { auth } as unknown as AuthClient,
    emit: (e: AuthChangeEvent, s: Session | null) => {
      current = s;
      listener?.(e, s);
    },
  };
}
const ann = { id: 'u1', email: 'ann@example.com' } as User;
const bob = { id: 'u2', email: 'bob@example.com' } as User;
const annSession = { access_token: 'tok-ann', user: ann } as Session;
const bobSession = { access_token: 'tok-bob', user: bob } as Session;
const until = async (cond: () => boolean) => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 0));
  expect(cond()).toBe(true);
};

const basicText = fs.readFileSync('test/captures/basic.json', 'utf8');
const basic = checkPayload(JSON.parse(basicText));
const pdfFile = (name = 'basic.pdf', bytes = 10) => new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });

function fakeApi(o: { version?: number | null; jobs?: Partial<JobView>[]; result?: string; submitError?: Error } = {}) {
  let k = 0;
  const jobs = o.jobs ?? [{ stage: 'reading' }, { stage: 'validating' }, { status: 'done', stage: null }];
  const api = {
    health: vi.fn(async () => (o.version === undefined ? { capture: true, payloadVersion: 1 } : o.version === null ? null : { capture: true, payloadVersion: o.version })),
    submit: vi.fn(async () => {
      if (o.submitError) throw o.submitError;
      return { id: 'j' };
    }),
    job: vi.fn(async () => ({ id: 'j', status: 'running', stage: 'reading', failure: null, ...jobs[Math.min(k++, jobs.length - 1)] }) as JobView),
    result: vi.fn(async () => o.result ?? basicText),
    cancel: vi.fn(async () => {}),
  };
  return api satisfies CheckApi;
}

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app') as HTMLElement;
});
afterEach(() => {
  document.body.innerHTML = '';
});

const live = () => root.querySelector('#check-status') as HTMLElement;
const choose = (file: File) => {
  const input = root.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
};

describe('AC-13: the upload box and the raw reading', () => {
  it('shows the upload box when health\'s payloadVersion is this page\'s', async () => {
    const api = fakeApi();
    mount(root, { client: fakeAuth(annSession).client, api });
    await until(() => root.querySelector('input[type="file"]') !== null);
    const input = root.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.closest('[hidden]')).toBeNull();
    expect(input.closest('label')?.textContent).toContain('Drop a tagged PDF here (up to 10 MB).');
    expect(root.textContent).not.toContain(NOT_AVAILABLE);
  });

  it('says "The checker is not available yet." with no box for another payload version, no health, or no address', async () => {
    for (const api of [fakeApi({ version: 2 }), fakeApi({ version: null }), null]) {
      document.body.innerHTML = '<div id="app"></div>';
      root = document.getElementById('app') as HTMLElement;
      mount(root, { client: fakeAuth(annSession).client, api });
      await until(() => root.querySelector('#check-area .notice') !== null);
      expect(root.querySelector('#check-area .notice')?.textContent).toBe(NOT_AVAILABLE);
      expect(root.querySelector('input[type="file"]')).toBeNull();
    }
  });

  it('a signed-in upload of basic.pdf shows the reading with "pdf.js <version> in Chromium <version>"', async () => {
    const api = fakeApi();
    const said: string[] = [];
    mount(root, {
      client: fakeAuth(annSession).client,
      api,
      sleep: async () => {
        said.push(live().textContent ?? '');
      },
    });
    await until(() => root.querySelector('input[type="file"]') !== null);
    choose(pdfFile());
    await until(() => root.querySelector('#result-heading') !== null);
    expect(api.submit).toHaveBeenCalledWith(expect.any(File), 'tok-ann');
    const result = root.querySelector('.result') as HTMLElement;
    expect(result.querySelector('#result-heading')?.textContent).toBe('Reading of basic.pdf');
    expect(result.querySelector('.viewer')?.textContent).toBe('pdf.js 6.5.438 in Chromium 158.0.8127.36');
    expect(result.textContent).toContain(SIMULATED_LABEL);
    const lines = [...result.querySelectorAll('.transcript li .line')].map((l) => l.textContent);
    expect(lines.slice(0, 3)).toEqual(['Language in the structure tree: none', 'Structure:', 'heading level 1']);
    expect(lines).toContain('Quarterly sales');
    expect(document.activeElement?.id).toBe('result-heading');
    // AC-36: the stage words in the live region, then the done sentence.
    expect(said).toEqual([STAGE_WORDS.reading, STAGE_WORDS.validating]);
    expect(live().textContent).toBe(checkDone('Passes the validator, reads as intended'));
    expect(live().getAttribute('aria-live')).toBe('polite');
  });

  it('shows each failure in words, and keeps the box for the next try', async () => {
    const cases: [ReturnType<typeof fakeApi>, string][] = [
      [fakeApi({ jobs: [{ status: 'failed', failure: { reason: 'tree-cap', message: 'This file is too large to read.' } }] }), 'This file is too large to read.'],
      [fakeApi({ submitError: new Error('boom') }), MOUNT_WORDS.internal],
      [fakeApi({ result: 'not json' }), UNREADABLE_RESULT],
    ];
    for (const [api, words] of cases) {
      document.body.innerHTML = '<div id="app"></div>';
      root = document.getElementById('app') as HTMLElement;
      mount(root, { client: fakeAuth(annSession).client, api, sleep: async () => {} });
      await until(() => root.querySelector('input[type="file"]') !== null);
      choose(pdfFile());
      await until(() => live().textContent === words);
      expect(root.textContent).toContain(words);
      expect((root.querySelector('input[type="file"]') as HTMLInputElement).disabled).toBe(false);
    }
  });

  it('refuses a file over 10 MB without sending it', async () => {
    const api = fakeApi();
    mount(root, { client: fakeAuth(annSession).client, api });
    await until(() => root.querySelector('input[type="file"]') !== null);
    choose(pdfFile('big.pdf', 10 * 1024 * 1024 + 1));
    await until(() => live().textContent === MOUNT_WORDS.tooLargeUpload);
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('cancel deletes the job and says so; an ended session says so', async () => {
    const api = fakeApi({ jobs: [{ stage: 'reading' }] });
    let release: () => void = () => {};
    mount(root, { client: fakeAuth(annSession).client, api, sleep: () => new Promise<void>((r) => (release = r)) });
    await until(() => root.querySelector('input[type="file"]') !== null);
    choose(pdfFile());
    await until(() => !(root.querySelector('.progress') as HTMLElement).hidden && api.job.mock.calls.length > 0);
    expect(root.querySelector('.counter')?.getAttribute('aria-hidden')).toBe('true');
    // A second file while one runs is ignored.
    choose(pdfFile());
    (root.querySelector('.progress button') as HTMLButtonElement).click();
    release();
    await until(() => live().textContent === MOUNT_WORDS.cancelled);
    expect(api.cancel).toHaveBeenCalledTimes(1);
    expect(api.submit).toHaveBeenCalledTimes(1);

    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    const f = fakeAuth(annSession);
    mount(root, { client: f.client, api: fakeApi() });
    await until(() => root.querySelector('input[type="file"]') !== null);
    (f.client.auth.getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ data: { session: null }, error: null });
    choose(pdfFile());
    await until(() => live().textContent === SESSION_ENDED);
  });

  it('takes a dropped file', async () => {
    const api = fakeApi();
    mount(root, { client: fakeAuth(annSession).client, api, sleep: async () => {} });
    await until(() => root.querySelector('.dropzone') !== null);
    const zone = root.querySelector('.dropzone') as HTMLElement;
    const over = new Event('dragover', { cancelable: true });
    zone.dispatchEvent(over);
    expect(zone.classList.contains('over')).toBe(true);
    zone.dispatchEvent(new Event('dragleave'));
    expect(zone.classList.contains('over')).toBe(false);
    const drop = Object.assign(new Event('drop', { cancelable: true }), { dataTransfer: { files: [pdfFile()] } });
    zone.dispatchEvent(drop);
    await until(() => root.querySelector('#result-heading') !== null);
    // A drop with no file does nothing.
    zone.dispatchEvent(Object.assign(new Event('drop', { cancelable: true }), { dataTransfer: { files: [] } }));
    expect(api.submit).toHaveBeenCalledTimes(1);
  });

  it('a change of person clears the last person\'s result, and the screen asks health again', async () => {
    const api = fakeApi();
    const f = fakeAuth(annSession);
    mount(root, { client: f.client, api, sleep: async () => {} });
    f.emit('SIGNED_IN', annSession);
    await until(() => root.querySelector('input[type="file"]') !== null);
    choose(pdfFile());
    await until(() => root.querySelector('#result-heading') !== null);
    f.emit('SIGNED_IN', bobSession);
    expect(root.querySelector('.result')).toBeNull();
    expect(api.health.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('the upload screen alone, with no live region given, still works', async () => {
    const card = uploadScreen(document, { api: fakeApi({ version: 3 }), token: async () => 't', announce: () => {}, onResult: () => {} });
    document.body.append(card);
    await until(() => card.textContent?.includes(NOT_AVAILABLE) === true);
  });
});

describe('AC-27: a recorded example for a visitor', () => {
  it('shows the result screen, "Recorded on <date> with pdf.js <version> in Chromium <version>" and the note, asking the capture service nothing', async () => {
    const api = fakeApi();
    const f = fakeAuth(null);
    mount(root, { client: f.client, api });
    const buttons = [...root.querySelectorAll('[data-sample]')] as HTMLButtonElement[];
    expect(buttons.map((b) => b.dataset.sample)).toEqual(['good-table', 'rtl-reversed', 'no-alt']);
    for (const b of buttons) {
      b.click();
      await until(() => root.querySelector(`.result.example`)?.querySelector('#result-heading')?.textContent?.includes(b.textContent ?? '?') === true);
      const res = root.querySelector('.result.example') as HTMLElement;
      expect(res.querySelector('.viewer')?.textContent).toMatch(/^Recorded on \d{4}-\d{2}-\d{2} with pdf\.js 6\.5\.438 in Chromium 158\.0\.8127\.36$/);
      expect(res.querySelector('.transcript-note')?.textContent).toBe(NO_TAG_TEXT_NOTE);
      expect(res.textContent).toContain(SIMULATED_LABEL);
    }
    expect(api.health).not.toHaveBeenCalled();
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('says "This example could not be shown." when the file cannot be loaded or read', async () => {
    for (const loadSample of [async () => Promise.reject(new Error('offline')), async () => ({ name: 'x', fileName: 'x.pdf', recordedAt: '2026-11-29', payload: { payloadVersion: 9 } }) as Sample]) {
      document.body.innerHTML = '<div id="app"></div>';
      root = document.getElementById('app') as HTMLElement;
      mount(root, { client: null, loadSample });
      (root.querySelector('[data-sample]') as HTMLButtonElement).click();
      await until(() => root.querySelector('#result-area [role="alert"]') !== null);
      expect(root.querySelector('#result-area')?.textContent).toBe(EXAMPLE_FAILED);
    }
  });

  it('an example stays when the person changes', async () => {
    const f = fakeAuth(null);
    mount(root, { client: f.client, api: fakeApi() });
    (root.querySelector('[data-sample="no-alt"]') as HTMLButtonElement).click();
    await until(() => root.querySelector('.result.example') !== null);
    f.emit('SIGNED_IN', annSession);
    expect(root.querySelector('.result.example')).not.toBeNull();
  });
});

/** A payload whose transcript has `n` text lines on page 1. */
function longPayload(n: number): Payload {
  const blocks: HeardRecord[] = [];
  const ids: string[] = [];
  for (let k = 0; k < n; k++) {
    ids.push(`b${k}`);
    blocks.push({ p: 1, i: `b${k}`, r: 'generic', c: [`s${k}`] }, { p: 1, i: `s${k}`, r: 'StaticText', n: `line ${k}`, c: [] });
  }
  return { ...basic, notes: ['Read the first 60 of 75 pages.'], heard: [{ p: 1, i: 'root', r: 'RootWebArea', c: ids }, ...blocks], structTrees: [], runs: [] };
}

describe('AC-35: the transcript on screen', () => {
  it('shows the first 5000 of more lines with "Transcript cut after 5000 lines of N.", each with its page, and copies the shown text', async () => {
    const copy = vi.fn(async () => {});
    const { el } = resultView(document, { payload: longPayload(6000), fileName: 'long.pdf' }, { copy });
    document.body.append(el);
    const total = 6000 + 3;
    expect(el.querySelector('.cut')?.textContent).toBe(`Transcript cut after 5000 lines of ${total}.`);
    const items = el.querySelectorAll('.transcript li');
    expect(items.length).toBe(5000);
    expect(items[0].querySelector('.page')?.textContent).toBe('p. 1');
    expect(el.querySelector('.notes')?.textContent).toContain('Read the first 60 of 75 pages.');
    (el.querySelector('.actions button') as HTMLButtonElement).click();
    await until(() => el.querySelector('.copy-status')?.textContent === 'Copied.');
    const copied = (copy.mock.calls[0] as unknown as [string])[0];
    expect(copied.split('\n').length).toBe(5000 + 2);
    expect(copied.startsWith('p. 1  Language in the structure tree: none\n')).toBe(true);
    expect(copied).toContain(`p. 1  line 4996\nTranscript cut after 5000 lines of ${total}.\n`);
    expect(copied).not.toContain('line 4997');
  });

  it('shows no cut line at 5000 lines or fewer, and says so when the clipboard refuses', async () => {
    const { el } = resultView(document, { payload: longPayload(5000 - 3), fileName: 'x.pdf' }, { copy: async () => Promise.reject(new Error('denied')) });
    document.body.append(el);
    expect(el.querySelector('.cut')).toBeNull();
    expect(el.querySelectorAll('.transcript li').length).toBe(5000);
    expect(shownText([{ n: 1, page: 2, text: 'a' }], 1)).toBe('p. 2  a\n');
    (el.querySelector('.actions button') as HTMLButtonElement).click();
    await until(() => (el.querySelector('.copy-status')?.textContent ?? '').startsWith('Could not copy.'));
  });
});

describe('AC-34: "Download report" gives a JSON file and a Markdown file', () => {
  it('names them <file name>.heard-as.json and .md, and their contents are the result object and its Markdown', async () => {
    const blobs: Blob[] = [];
    const { el, result } = resultView(document, { payload: basic, fileName: 'basic.pdf' }, { objectUrl: (b) => (blobs.push(b), `blob:${blobs.length}`) });
    document.body.append(el);
    const details = el.querySelector('details.downloads') as HTMLDetailsElement;
    expect(details.querySelector('summary')?.textContent).toBe('Download report');
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    details.dispatchEvent(new Event('toggle'));
    const links = [...details.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('download'))).toEqual(['basic.heard-as.json', 'basic.heard-as.md']);
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['blob:1', 'blob:2']);
    // jsdom's Blob has no text(): read it as the page would with a FileReader.
    const read = (b: Blob) => new Promise<string>((r) => {
      const fr = new FileReader();
      fr.onload = () => r(String(fr.result));
      fr.readAsText(b);
    });
    expect(blobs.map((b) => b.type)).toEqual(['application/json', 'text/markdown']);
    expect(JSON.parse(await read(blobs[0]))).toEqual(JSON.parse(JSON.stringify(result)));
    expect(await read(blobs[1])).toContain('pdf.js 6.5.438 in Chromium 158.0.8127.36');
    details.open = false;
    details.dispatchEvent(new Event('toggle'));
    expect(blobs.length).toBe(2);
  });
});

describe('R3.1-4: a check still running when the person changes draws nothing for the next', () => {
  async function heldCheck(next: (f: ReturnType<typeof fakeAuth>) => void) {
    const api = fakeApi({ jobs: [{ status: 'done', stage: null }] });
    let release: () => void = () => {};
    api.result.mockImplementation(() => new Promise<string>((r) => (release = () => r(basicText))));
    const f = fakeAuth(annSession);
    mount(root, { client: f.client, api, sleep: async () => {} });
    f.emit('SIGNED_IN', annSession);
    await until(() => root.querySelector('input[type="file"]') !== null);
    choose(pdfFile('ann-private.pdf'));
    await until(() => api.result.mock.calls.length === 1);
    next(f);
    release();
    await until(() => api.cancel.mock.calls.length === 1);
    return api;
  }

  it('signed out while the result downloads: no reading, no words, and the job is deleted with Ann\'s last token', async () => {
    const api = await heldCheck((f) => f.emit('SIGNED_OUT', null));
    expect(root.querySelector('#result-heading')).toBeNull();
    expect(root.textContent).not.toContain('ann-private.pdf');
    expect(live().textContent).toBe('');
    expect(api.cancel).toHaveBeenCalledWith('j', 'tok-ann');
  });

  it('Bob signs in while Ann\'s result downloads: Bob\'s page shows none of it', async () => {
    await heldCheck((f) => f.emit('SIGNED_IN', bobSession));
    expect(root.querySelector('#result-heading')).toBeNull();
    expect(root.textContent).not.toContain('ann-private.pdf');
    expect(live().textContent).not.toContain(READING_SHOWN);
  });

  it('the opposite case: the tab shown again (SIGNED_IN for Ann once more) does not stop Ann\'s check', async () => {
    const api = fakeApi({ jobs: [{ status: 'done', stage: null }] });
    let release: () => void = () => {};
    api.result.mockImplementation(() => new Promise<string>((r) => (release = () => r(basicText))));
    const f = fakeAuth(annSession);
    mount(root, { client: f.client, api, sleep: async () => {} });
    f.emit('SIGNED_IN', annSession);
    await until(() => root.querySelector('input[type="file"]') !== null);
    choose(pdfFile('ann-private.pdf'));
    await until(() => api.result.mock.calls.length === 1);
    f.emit('SIGNED_IN', annSession);
    release();
    await until(() => root.querySelector('#result-heading')?.textContent === 'Reading of ann-private.pdf');
    expect(api.cancel).not.toHaveBeenCalled();
    expect(live().textContent).toBe(checkDone('Passes the validator, reads as intended'));
  });
});

describe('R3.1-8: the mount is there but its self-test has not passed', () => {
  it('says "The checker is not available." with no box and a way to ask again; once it passes, the box shows', async () => {
    const api = fakeApi();
    api.health.mockResolvedValueOnce({ capture: false, payloadVersion: 1 });
    mount(root, { client: fakeAuth(annSession).client, api });
    await until(() => root.querySelector('#check-area .notice') !== null);
    expect(root.querySelector('#check-area .notice')?.textContent).toBe(MOUNT_WORDS.unavailable);
    expect(root.querySelector('input[type="file"]')).toBeNull();
    (root.querySelector('#check-area button') as HTMLButtonElement).click();
    await until(() => root.querySelector('input[type="file"]') !== null);
    expect(api.health).toHaveBeenCalledTimes(2);
  });
});

describe('R3.1-9: the last thing asked for owns the result area', () => {
  it('an example opened first but loaded last is not drawn over the one opened last', async () => {
    const waits = new Map<string, (s: Sample) => void>();
    const loadSample = (name: string) => new Promise<Sample>((r) => waits.set(name, r));
    mount(root, { client: null, loadSample });
    const sample = (name: string): Sample => ({ name, fileName: `${name}.pdf`, recordedAt: '2026-11-29', payload: JSON.parse(basicText) });
    (root.querySelector('[data-sample="good-table"]') as HTMLButtonElement).click();
    (root.querySelector('[data-sample="no-alt"]') as HTMLButtonElement).click();
    waits.get('no-alt')!(sample('no-alt'));
    await until(() => root.querySelector('#result-heading')?.textContent === 'Example: A figure with no description');
    waits.get('good-table')!(sample('good-table'));
    await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector('#result-heading')?.textContent).toBe('Example: A figure with no description');
  });

  it('an example still loading when a check\'s result arrives is not drawn over it; one example alone still is', async () => {
    let resolve: (s: Sample) => void = () => {};
    const api = fakeApi();
    mount(root, { client: fakeAuth(annSession).client, api, sleep: async () => {}, loadSample: () => new Promise<Sample>((r) => (resolve = r)) });
    await until(() => root.querySelector('input[type="file"]') !== null);
    (root.querySelector('[data-sample="no-alt"]') as HTMLButtonElement).click();
    choose(pdfFile());
    await until(() => root.querySelector('#result-heading')?.textContent === 'Reading of basic.pdf');
    resolve({ name: 'no-alt', fileName: 'no-alt.pdf', recordedAt: '2026-11-29', payload: JSON.parse(basicText) });
    await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector('#result-heading')?.textContent).toBe('Reading of basic.pdf');
    (root.querySelector('[data-sample="no-alt"]') as HTMLButtonElement).click();
    resolve({ name: 'no-alt', fileName: 'no-alt.pdf', recordedAt: '2026-11-29', payload: JSON.parse(basicText) });
    await until(() => root.querySelector('#result-heading')?.textContent === 'Example: A figure with no description');
  });
});

describe('R3.1-10: download addresses are freed when the result is replaced', () => {
  it('revokes both addresses of the old view, and none of a view never opened', async () => {
    const made: string[] = [];
    const revoked: string[] = [];
    const result = { objectUrl: () => `blob:${made.push('x')}`, revokeUrl: (u: string) => void revoked.push(u) };
    mount(root, { client: null, result });
    (root.querySelector('[data-sample="no-alt"]') as HTMLButtonElement).click();
    await until(() => root.querySelector('details.downloads') !== null);
    const d = root.querySelector('details.downloads') as HTMLDetailsElement;
    d.open = true;
    d.dispatchEvent(new Event('toggle'));
    expect(made.length).toBe(2);
    (root.querySelector('[data-sample="good-table"]') as HTMLButtonElement).click();
    await until(() => root.querySelector('#result-heading')?.textContent === 'Example: A table tagged with header cells');
    expect(revoked).toEqual(['blob:1', 'blob:2']);
    (root.querySelector('[data-sample="rtl-reversed"]') as HTMLButtonElement).click();
    await until(() => (root.querySelector('#result-heading')?.textContent ?? '').includes('Hebrew'));
    expect(revoked).toEqual(['blob:1', 'blob:2']);
  });

  it('a disposed view makes no address when its disclosure opens late', () => {
    const made: string[] = [];
    const view = resultView(document, { payload: basic, fileName: 'b.pdf' }, { objectUrl: () => `blob:${made.push('x')}`, revokeUrl: () => {} });
    view.dispose();
    const d = view.el.querySelector('details') as HTMLDetailsElement;
    d.open = true;
    d.dispatchEvent(new Event('toggle'));
    expect(made).toEqual([]);
  });
});

describe('R3.2-2: "Ask again" keeps focus and changes the words of one status line', () => {
  it('a second capture: false keeps focus on the button, in the same status line, which says "Asking…" in between; the box then takes focus', async () => {
    const api = fakeApi();
    let answer: (h: { capture: boolean; payloadVersion: number }) => void = () => {};
    api.health.mockImplementation(() => new Promise((r) => (answer = r)));
    mount(root, { client: fakeAuth(annSession).client, api });
    await until(() => api.health.mock.calls.length === 1);
    answer({ capture: false, payloadVersion: 1 });
    await until(() => root.querySelector('#check-area button') !== null);
    const status = root.querySelector('#check-area [role="status"]') as HTMLElement;
    const button = root.querySelector('#check-area button') as HTMLButtonElement;
    expect(status.textContent).toBe(MOUNT_WORDS.unavailable);
    button.focus();
    button.click();
    expect(status.textContent).toBe('Asking whether the checker is ready…');
    answer({ capture: false, payloadVersion: 1 });
    await until(() => status.textContent === MOUNT_WORDS.unavailable);
    expect(root.querySelector('#check-area [role="status"]')).toBe(status);
    expect(root.querySelectorAll('#check-area button').length).toBe(1);
    expect(document.activeElement).toBe(button);
    button.click();
    answer({ capture: true, payloadVersion: 1 });
    await until(() => root.querySelector('input[type="file"]') !== null);
    expect(document.activeElement).toBe(root.querySelector('input[type="file"]'));
  });

  it('round 3: a second ask that gets no answer keeps the button and its focus; another version moves focus to the status line (D-108)', async () => {
    const api = fakeApi();
    let answer: (h: { capture: boolean; payloadVersion: number } | null) => void = () => {};
    api.health.mockImplementation(() => new Promise((r) => (answer = r)));
    mount(root, { client: fakeAuth(annSession).client, api });
    await until(() => api.health.mock.calls.length === 1);
    answer({ capture: false, payloadVersion: 1 });
    await until(() => root.querySelector('#check-area button') !== null);
    const status = root.querySelector('#check-area [role="status"]') as HTMLElement;
    const button = root.querySelector('#check-area button') as HTMLButtonElement;
    button.focus();
    button.click();
    answer(null);
    await until(() => status.textContent === NOT_AVAILABLE);
    expect(root.querySelector('#check-area button')).toBe(button);
    expect(document.activeElement).toBe(button);
    button.click();
    answer({ capture: true, payloadVersion: 2 });
    await until(() => root.querySelector('#check-area button') === null);
    expect(status.textContent).toBe(NOT_AVAILABLE);
    expect(document.activeElement).toBe(status);
    expect(status.getAttribute('tabindex')).toBe('-1');
  });

  it('AC-74 (amends round 3): a first answer of no health offers "Ask again", and another version removes a button that had no focus without moving focus', async () => {
    const api = fakeApi();
    api.health.mockResolvedValueOnce(null);
    mount(root, { client: fakeAuth(annSession).client, api });
    await until(() => root.querySelector('#check-area [role="status"]')?.textContent === NOT_AVAILABLE);
    await until(() => root.querySelector('#check-area button')?.textContent === 'Ask again');
    // Asking again with the checker back opens the box.
    (root.querySelector('#check-area button') as HTMLButtonElement).click();
    await until(() => root.querySelector('input[type="file"]') !== null);
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    const api2 = fakeApi();
    api2.health.mockResolvedValueOnce({ capture: false, payloadVersion: 1 }).mockResolvedValueOnce({ capture: true, payloadVersion: 2 });
    mount(root, { client: fakeAuth(annSession).client, api: api2 });
    await until(() => root.querySelector('#check-area button') !== null);
    (root.querySelector('#check-area button') as HTMLButtonElement).click();
    await until(() => root.querySelector('#check-area button') === null);
    const status = root.querySelector('#check-area [role="status"]') as HTMLElement;
    expect(status.hasAttribute('tabindex')).toBe(false);
    expect(document.activeElement).not.toBe(status);
  });

  it('a first answer that opens the box moves no focus, and another version still says "The checker is not available yet."', async () => {
    mount(root, { client: fakeAuth(annSession).client, api: fakeApi() });
    await until(() => root.querySelector('input[type="file"]') !== null);
    expect(document.activeElement).not.toBe(root.querySelector('input[type="file"]'));
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    const api = fakeApi();
    api.health.mockResolvedValueOnce({ capture: false, payloadVersion: 1 }).mockResolvedValueOnce({ capture: true, payloadVersion: 2 });
    mount(root, { client: fakeAuth(annSession).client, api });
    await until(() => root.querySelector('#check-area button') !== null);
    (root.querySelector('#check-area button') as HTMLButtonElement).click();
    await until(() => root.querySelector('#check-area .notice')?.textContent === NOT_AVAILABLE);
    expect(root.querySelector('#check-area button')).toBeNull();
  });
});

describe('R3.2-5: no listener of an ended check stays on the screen\'s signal; the page\'s clean-up stops a check', () => {
  it('removes each check\'s abort listener when the check ends', async () => {
    const ac = new AbortController();
    const add = vi.spyOn(ac.signal, 'addEventListener');
    const remove = vi.spyOn(ac.signal, 'removeEventListener');
    const card = uploadScreen(document, { api: fakeApi(), token: async () => 't', announce: () => {}, onResult: () => {}, signal: ac.signal, sleep: async () => {} });
    document.body.append(card);
    await until(() => card.querySelector('input[type="file"]') !== null);
    const input = card.querySelector('input[type="file"]') as HTMLInputElement;
    for (let k = 0; k < 3; k++) {
      Object.defineProperty(input, 'files', { value: [pdfFile()], configurable: true });
      input.dispatchEvent(new Event('change'));
      await until(() => remove.mock.calls.length === k + 1);
    }
    expect(add.mock.calls.length).toBe(3);
    expect(remove.mock.calls.map((c) => c[1])).toEqual(add.mock.calls.map((c) => c[1]));
  });

  it('R3.3-3: after the clean-up, an example still loading draws nothing and makes no address, and the upload box is gone (D-110)', async () => {
    let resolve: (s: Sample) => void = () => {};
    const made: string[] = [];
    const end = mount(root, { client: null, loadSample: () => new Promise<Sample>((r) => (resolve = r)), result: { objectUrl: () => (made.push('blob:y'), 'blob:y'), revokeUrl: () => {} } });
    (root.querySelector('[data-sample="no-alt"]') as HTMLButtonElement).click();
    end();
    resolve({ name: 'no-alt', fileName: 'no-alt.pdf', recordedAt: '2026-11-29', payload: JSON.parse(basicText) });
    await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector('#result-heading')).toBeNull();
    expect(made).toEqual([]);
    expect(root.querySelector('#check-area')?.childElementCount).toBe(0);
    // Signed in: the box is gone, and a box kept from before the clean-up sends nothing.
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    const api = fakeApi();
    const cleanup = mount(root, { client: fakeAuth(annSession).client, api });
    await until(() => root.querySelector('input[type="file"]') !== null);
    const input = root.querySelector('input[type="file"]') as HTMLInputElement;
    cleanup();
    expect(root.querySelector('input[type="file"]')).toBeNull();
    Object.defineProperty(input, 'files', { value: [pdfFile()], configurable: true });
    input.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 0));
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('the clean-up mount returns aborts a running check (its job deleted) and frees the result\'s addresses', async () => {
    const api = fakeApi({ jobs: [{ stage: 'reading' }] });
    let release: () => void = () => {};
    const cleanup = mount(root, { client: fakeAuth(annSession).client, api, sleep: () => new Promise<void>((r) => (release = r)) });
    await until(() => root.querySelector('input[type="file"]') !== null);
    choose(pdfFile());
    await until(() => api.job.mock.calls.length > 0);
    cleanup();
    release();
    await until(() => api.cancel.mock.calls.length === 1);
    const revoked: string[] = [];
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    const end = mount(root, { client: null, result: { objectUrl: () => 'blob:x', revokeUrl: (u) => void revoked.push(u) } });
    (root.querySelector('[data-sample="no-alt"]') as HTMLButtonElement).click();
    await until(() => root.querySelector('details.downloads') !== null);
    const d = root.querySelector('details.downloads') as HTMLDetailsElement;
    d.open = true;
    d.dispatchEvent(new Event('toggle'));
    end();
    expect(revoked).toEqual(['blob:x', 'blob:x']);
  });
});
