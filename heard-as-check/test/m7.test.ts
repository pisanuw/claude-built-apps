// @vitest-environment jsdom
/**
 * Milestone 7 on the page: the carried R3.F-3 (nothing after the clean-up)
 * and R6.2-2 (a stopped "Delete all my data" is said to the person when they
 * come back; the key clean-up reads its errors), AC-74's ended session in
 * words, and AC-76's two app events with nothing of the file in them.
 */
import fs from 'node:fs';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkPayload, UNREADABLE_RESULT } from '../src/core/payload';
import { buildResult } from '../src/core/report';
import { buildTranscript } from '../src/core/transcript';
import { VERDICTS } from '../src/core/verdict';
import { SESSION_ENDED } from '../src/core/text';
import type { AuthClient } from '../src/lib/auth';
import type { CheckApi, JobView } from '../src/lib/check';
import { checkDoneProps, pageTrack } from '../src/lib/analytics';
import { DELETE_STOPPED, DeleteStopped, memoryData, sessionNotes, stoppedNotice, supabaseData, type DataStore, type StoppedNotes } from '../src/lib/data';
import { HISTORY_FAILED, memoryHistory, refusal, SIGN_IN_AGAIN, sessionEnded } from '../src/lib/history';
import { KEY_CREATE_FAILED, KEY_PERSON_CHANGED, KEYS_FAILED, keyRefusal, memoryKeys, supabaseKeys } from '../src/lib/keys';
import { mount, shellOf } from '../src/ui/app';
import { dataCard } from '../src/ui/account';
import { saveForm } from '../src/ui/history';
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
  return { client: { auth } as unknown as AuthClient, emit: (e: AuthChangeEvent, s: Session | null) => ((current = s), listener?.(e, s)) };
}
const ann = { id: 'u1', email: 'ann@example.com' } as User;
const bob = { id: 'u2', email: 'bob@example.com' } as User;
const annSession = { access_token: 'tok-ann', user: ann } as Session;
const bobSession = { access_token: 'tok-bob', user: bob } as Session;
const until = async (cond: () => boolean) => {
  for (let i = 0; i < 400 && !cond(); i++) await new Promise((r) => setTimeout(r, 0));
  expect(cond()).toBe(true);
};
const text = (name: string) => fs.readFileSync(`test/captures/${name}.json`, 'utf8');
const resultOf = (name: string, fileName = `${name}.pdf`) => {
  const p = checkPayload(JSON.parse(text(name)));
  return buildResult(p, buildTranscript(p), fileName);
};
const open = (d: Element | null) => {
  const det = d as HTMLDetailsElement;
  det.open = true;
  det.dispatchEvent(new Event('toggle'));
};
const submit = (form: Element | null) => form!.dispatchEvent(new Event('submit', { cancelable: true }));

function fakeApi(result: string) {
  let k = 0;
  const jobs: Partial<JobView>[] = [{ stage: 'reading' }, { status: 'done', stage: null }];
  return {
    health: vi.fn(async () => ({ capture: true, payloadVersion: 1 })),
    submit: vi.fn(async () => ({ id: 'j' })),
    job: vi.fn(async () => ({ id: 'j', status: 'running', stage: 'reading', failure: null, ...jobs[Math.min(k++, jobs.length - 1)] }) as JobView),
    result: vi.fn(async () => result),
    cancel: vi.fn(async () => {}),
  } satisfies CheckApi;
}
/** An in-memory sessionStorage. */
function memoryStorage() {
  const m = new Map<string, string>();
  return { m, s: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } };
}

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app') as HTMLElement;
});
afterEach(() => {
  document.body.innerHTML = '';
  delete (window as { hintwise?: unknown }).hintwise;
});

describe('R3.F-3: after the page\'s clean-up nothing more is drawn or opened (amends D-110)', () => {
  it('a click on an example after the clean-up draws nothing and makes no address; the shown result goes, its addresses freed', async () => {
    const made: string[] = [];
    const revoked: string[] = [];
    const loadSample = vi.fn(async (name: string): Promise<Sample> => ({ name, fileName: `${name}.pdf`, recordedAt: '2026-11-29', payload: JSON.parse(text('basic')) }));
    const end = mount(root, { client: null, loadSample, result: { objectUrl: () => (made.push('blob:z'), 'blob:z'), revokeUrl: (u) => void revoked.push(u) } });
    const example = root.querySelector('[data-sample="no-alt"]') as HTMLButtonElement;
    example.click();
    await until(() => root.querySelector('#result-heading') !== null);
    open(root.querySelector('details.downloads'));
    expect(made).toHaveLength(2);
    end();
    // The result shown before the clean-up is gone with its two addresses, so no dead link is left.
    expect(root.querySelector('#result-area')!.childElementCount).toBe(0);
    expect(revoked).toEqual(['blob:z', 'blob:z']);
    example.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(loadSample).toHaveBeenCalledTimes(1);
    expect(root.querySelector('#result-heading')).toBeNull();
    expect(made).toHaveLength(2);
  });

  it('the nearest case still works: before the clean-up a second example replaces the first and frees its addresses', async () => {
    const revoked: string[] = [];
    let n = 0;
    mount(root, { client: null, loadSample: async (name) => ({ name, fileName: `${name}.pdf`, recordedAt: '2026-11-29', payload: JSON.parse(text('basic')) }), result: { objectUrl: () => `blob:${++n}`, revokeUrl: (u) => void revoked.push(u) } });
    (root.querySelector('[data-sample="no-alt"]') as HTMLButtonElement).click();
    await until(() => root.querySelector('#result-heading')?.textContent === 'Example: A figure with no description');
    open(root.querySelector('details.downloads'));
    (root.querySelector('[data-sample="good-table"]') as HTMLButtonElement).click();
    await until(() => root.querySelector('#result-heading')?.textContent === 'Example: A table tagged with header cells');
    expect(revoked).toEqual(['blob:1', 'blob:2']);
  });
});

describe('R6.2-2: a stopped "Delete all my data" is said to the person when they come back', () => {
  it('the store says which tables it emptied before it stopped', async () => {
    let person = 'ann';
    const sent: string[] = [];
    const db = {
      from(table: string) {
        const q = {
          delete: () => q,
          eq: () => q,
          then(res: (v: { error: null }) => unknown) {
            sent.push(table);
            // The person changes while the first table's delete is on its way.
            person = 'bob';
            res({ error: null });
          },
        };
        return q;
      },
    };
    const e = await supabaseData(db, 'ann').deleteAll(() => person === 'ann').then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(DeleteStopped);
    expect((e as DeleteStopped).message).toBe(DELETE_STOPPED);
    expect((e as DeleteStopped).done).toEqual(['api_keys']);
    expect(sent).toEqual(['api_keys']);
    // The nearest case: the person stays, every table is emptied and nothing is thrown.
    person = 'ann';
    const all: string[] = [];
    const db2 = { from: (t: string) => ({ delete: () => ({ eq: async () => (all.push(t), { error: null }) }) }) };
    await supabaseData(db2, 'ann').deleteAll(() => true);
    expect(all).toEqual(['api_keys', 'runs', 'documents']);
  });

  it('the notice names what was deleted and what is still saved, in plain words with the way forward', () => {
    expect(stoppedNotice(['api_keys'])).toBe('Your last “Delete all my data” stopped when you signed out. Your API keys are deleted; your saved runs and documents are still saved. Delete again below to finish.');
    expect(stoppedNotice(['api_keys', 'runs'])).toBe('Your last “Delete all my data” stopped when you signed out. Your API keys and saved runs are deleted; your documents are still saved. Delete again below to finish.');
    expect(stoppedNotice([])).toBe('Your last “Delete all my data” stopped when you signed out. Nothing was deleted: your API keys, saved runs and documents are still saved. Delete again below to finish.');
  });

  it('the note is kept per person in sessionStorage, read once, and a blocked store keeps nothing and breaks nothing', () => {
    const { m, s } = memoryStorage();
    const notes = sessionNotes(() => s);
    notes.keep('u1', ['api_keys']);
    expect([...m.keys()]).toEqual(['hac-delete-stopped:u1']);
    expect(notes.take('u2')).toBeNull();
    expect(notes.take('u1')).toEqual(['api_keys']);
    expect(notes.take('u1')).toBeNull();
    // Another form of the same input: a stored value that is not a list, or names an unknown table.
    m.set('hac-delete-stopped:u1', '"api_keys"');
    expect(notes.take('u1')).toEqual([]);
    m.set('hac-delete-stopped:u1', '["runs","users"]');
    expect(notes.take('u1')).toEqual(['runs']);
    m.set('hac-delete-stopped:u1', '{');
    expect(notes.take('u1')).toBeNull();
    const blocked = sessionNotes(() => {
      throw new Error('SecurityError');
    });
    expect(() => blocked.keep('u1', ['api_keys'])).not.toThrow();
    expect(blocked.take('u1')).toBeNull();
    expect(sessionNotes(() => null).take('u1')).toBeNull();
  });

  it('on the page: Ann\'s delete stops when Bob signs in; Bob sees nothing of it; Ann, back on the tab, is told, and the card is open', async () => {
    const { s } = memoryStorage();
    const notes: StoppedNotes = sessionNotes(() => s);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const annData: DataStore = {
      exportAll: vi.fn(),
      async deleteAll(current = () => true) {
        await held;
        if (!current()) throw new DeleteStopped(['api_keys']);
      },
    };
    const bobData = memoryData(memoryHistory(), memoryKeys());
    const a = fakeAuth(annSession);
    mount(root, { client: a.client, api: null, data: (u) => (u.id === ann.id ? annData : bobData), notes });
    await until(() => root.querySelector('details.data') !== null);
    const card = root.querySelector('details.data') as HTMLDetailsElement;
    (card.querySelector('input') as HTMLInputElement).value = 'DELETE';
    submit(card.querySelector('form.delete-all'));
    a.emit('SIGNED_OUT', null);
    a.emit('SIGNED_IN', bobSession);
    await until(() => root.querySelector('details.data') !== null && root.querySelector('details.data') !== card);
    release();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(root.textContent).not.toContain('stopped when you signed out');
    expect((root.querySelector('details.data') as HTMLDetailsElement).open).toBe(false);
    a.emit('SIGNED_OUT', null);
    a.emit('SIGNED_IN', annSession);
    await until(() => root.querySelector('details.data') !== null);
    const back = root.querySelector('details.data') as HTMLDetailsElement;
    expect(back.open).toBe(true);
    expect(back.querySelector('[role="status"]')!.textContent).toBe(stoppedNotice(['api_keys']));
    expect(back.querySelector('[role="status"]')!.className).toBe('notice');
    // Shown once: the next visit of Ann's on this tab has no notice.
    a.emit('SIGNED_OUT', null);
    a.emit('SIGNED_IN', annSession);
    await until(() => root.querySelector('details.data') !== null);
    expect(root.querySelector('details.data')!.textContent).not.toContain('stopped when you signed out');
  });

  it('a delete that fails for another reason keeps no note; one that finishes says so', async () => {
    const onStopped = vi.fn();
    const failing: DataStore = { exportAll: vi.fn(), deleteAll: async () => Promise.reject(new Error('boom')) };
    const card = dataCard(document, failing, { onStopped });
    root.append(card);
    (card.querySelector('input') as HTMLInputElement).value = 'DELETE';
    submit(card.querySelector('form'));
    await until(() => card.querySelector('[role="status"]')!.textContent === 'Could not delete your data. Try again.');
    expect(onStopped).not.toHaveBeenCalled();
  });

  it('the key clean-up reads both calls\' errors: both refused says "Could not create the key"; one refused still says no key was made', async () => {
    const make = (revokeError: unknown, deleteError: unknown) => {
      const db = {
        from: () => {
          let op = '';
          const q: Record<string, unknown> = {
            insert: () => ((op = 'insert'), q),
            update: () => ((op = 'update'), q),
            delete: () => ((op = 'delete'), q),
            select: () => q,
            eq: () => q,
            single: async () => ({ data: { id: 'k9', label: 'l', prefix: 'hac_AAAA', created_at: 'x', last_used_at: null, revoked_at: null, user_id: 'u2' }, error: null }),
            then: (res: (v: unknown) => unknown) => res({ error: op === 'update' ? revokeError : deleteError }),
          };
          return q;
        },
      };
      return supabaseKeys(db, 'u1', () => `hac_${'A'.repeat(32)}`);
    };
    await expect(make({ message: 'no' }, { message: 'no' }).create('l')).rejects.toThrow(KEY_CREATE_FAILED);
    await expect(make({ message: 'no' }, null).create('l')).rejects.toThrow(KEY_PERSON_CHANGED);
    await expect(make(null, { message: 'no' }).create('l')).rejects.toThrow(KEY_PERSON_CHANGED);
    await expect(make(null, null).create('l')).rejects.toThrow(KEY_PERSON_CHANGED);
  });
});

describe('AC-74: an ended session (401) is said in words with the way forward', () => {
  it('PostgREST\'s token refusals are "Your session has ended. Sign in again.", in history, keys and data', () => {
    for (const e of [{ code: 'PGRST301', message: 'JWT expired' }, { code: 'PGRST303', message: 'JWT expired' }, { message: 'JWT expired' }, { message: 'jwt expired' }, { code: 'PGRST301', message: 'No suitable key or wrong key type' }]) {
      expect(sessionEnded(e)).toBe(true);
      expect(refusal(e, HISTORY_FAILED).message).toBe(SIGN_IN_AGAIN);
      expect(keyRefusal(e, KEYS_FAILED).message).toBe(SIGN_IN_AGAIN);
    }
    // The nearest cases keep their own words.
    for (const e of [null, { code: '42501', message: 'permission denied for table runs' }, { message: 'TypeError: Failed to fetch' }, { code: 'PGRST116', message: 'JSON object requested' }]) {
      expect(sessionEnded(e)).toBe(false);
      expect(refusal(e, HISTORY_FAILED).message).toBe(HISTORY_FAILED);
    }
  });

  it('"Save to history" with an ended session says the result is still here', async () => {
    const store = memoryHistory();
    store.findDocument = async () => {
      throw refusal({ code: 'PGRST303', message: 'JWT expired' }, 'Could not save this run. Try again.');
    };
    const box = saveForm(document, resultOf('good-table'), { store });
    root.append(box);
    (box.querySelector('button') as HTMLButtonElement).click();
    (box.querySelector('input') as HTMLInputElement).value = 'Report';
    submit(box.querySelector('form'));
    await until(() => box.querySelector('[role="status"]')!.textContent === SESSION_ENDED);
  });
});

describe('AC-76: the two app events, with nothing of the file in them', () => {
  it('check_done carries the verdict and the counts of file faults and reading differences, quirks left out', () => {
    for (const name of ['good-table', 'no-alt', 'rtl-reversed', 'order-swap', 'basic']) {
      if (!fs.existsSync(`test/captures/${name}.json`)) continue;
      const r = resultOf(name, `secret-${name}.pdf`);
      const p = checkDoneProps(r);
      expect(Object.keys(p).sort()).toEqual(['file_faults', 'reading_differences', 'verdict']);
      expect(VERDICTS).toContain(p.verdict);
      const counted = (r.faults ?? []).filter((f) => !f.quirk);
      expect(p.file_faults).toBe(counted.filter((f) => f.kind === 'file').length);
      expect(p.reading_differences).toBe(counted.filter((f) => f.kind === 'reading').length);
      expect(JSON.stringify(p)).not.toContain('secret');
    }
    expect(checkDoneProps({ verdict: 'something else' as never, faults: null })).toEqual({ verdict: VERDICTS[5], file_faults: 0, reading_differences: 0 });
  });

  it('pageTrack sends through window.hintwise.track when the deploy\'s script is there, and never throws', () => {
    const track = vi.fn();
    (window as { hintwise?: unknown }).hintwise = { track };
    pageTrack('ci_key_created');
    expect(track).toHaveBeenCalledWith('ci_key_created', undefined);
    (window as { hintwise?: unknown }).hintwise = {
      track: () => {
        throw new Error('blocked');
      },
    };
    expect(() => pageTrack('check_done', { verdict: VERDICTS[0] })).not.toThrow();
    delete (window as { hintwise?: unknown }).hintwise;
    expect(() => pageTrack('check_done')).not.toThrow();
  });

  it('on the page: an own check sends check_done once; an example sends nothing; a new key sends ci_key_created with no props; no event holds the file name, the label or the key', async () => {
    const events: [string, unknown][] = [];
    const track = (name: string, props?: unknown) => void events.push([name, props]);
    const keys = memoryKeys(() => `hac_${'K7'.repeat(16)}`);
    mount(root, { client: fakeAuth(annSession).client, api: fakeApi(text('no-alt')), keys: () => keys, track, sleep: async () => {} });
    await until(() => root.querySelector('input[type="file"]') !== null);
    (root.querySelector('[data-sample="good-table"]') as HTMLButtonElement).click();
    await until(() => root.querySelector('#result-heading')?.textContent === 'Example: A table tagged with header cells');
    expect(events).toEqual([]);
    const input = root.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([new Uint8Array(10)], 'acme-annual-report.pdf', { type: 'application/pdf' })], configurable: true });
    input.dispatchEvent(new Event('change'));
    await until(() => events.length === 1);
    expect(events[0]).toEqual(['check_done', checkDoneProps(resultOf('no-alt'))]);
    expect(events[0][1]).toEqual({ verdict: 'Fails the validator and the reading', file_faults: 1, reading_differences: 0 });
    open(root.querySelector('details.keys'));
    (root.querySelector('.key-form input') as HTMLInputElement).value = 'acme docs repo';
    submit(root.querySelector('.key-form'));
    await until(() => events.length === 2);
    expect(events[1]).toEqual(['ci_key_created', undefined]);
    const all = JSON.stringify(events);
    for (const secret of ['acme', 'K7K7', 'hac_', 'figure']) expect(all).not.toContain(secret);
  });
});

describe('AC-71: the first words are in index.html, and mount() keeps them', () => {
  const shellHtml = /<div id="app">[\s\S]*?<\/main><\/div>/.exec(fs.readFileSync('index.html', 'utf8'))![0];
  it('the shell\'s words are the page\'s, and mount() draws around them without drawing them again', () => {
    document.body.innerHTML = shellHtml;
    root = document.getElementById('app') as HTMLElement;
    const promise = root.querySelector('main > p.promise');
    const h1 = root.querySelector('header > h1');
    expect(shellOf(root)).not.toBeNull();
    mount(root, { client: null });
    expect(root.querySelector('main > p.promise')).toBe(promise);
    expect(root.querySelector('header > h1')).toBe(h1);
    expect(root.querySelectorAll('p.promise, p.label, h1')).toHaveLength(3);
    expect([...root.querySelector('header')!.children].map((c) => c.tagName.toLowerCase())).toEqual(['h1', 'hw-theme-toggle', 'div']);
    expect([...root.querySelector('main')!.children].map((c) => c.id || c.className || c.tagName.toLowerCase()).slice(0, 5)).toEqual(['promise', 'label', 'noscript', 'intro', 'check-area']);
    expect(root.querySelector('[data-sample="no-alt"]')).not.toBeNull();
    expect(root.querySelectorAll('header, main')).toHaveLength(2);
  });

  it('a shell whose words differ, or one already drawn into, is drawn again from nothing', () => {
    document.body.innerHTML = shellHtml.replace('Simulated from', 'Simulated by');
    root = document.getElementById('app') as HTMLElement;
    expect(shellOf(root)).toBeNull();
    mount(root, { client: null });
    expect(root.querySelector('p.label')!.textContent).toBe('Simulated from pdf.js in Chromium; evaluation, not certification.');
    expect(root.querySelectorAll('p.label')).toHaveLength(1);
    // Mounted twice on the same root: one page, not two.
    mount(root, { client: null });
    expect(root.querySelectorAll('header, main')).toHaveLength(2);
    expect(root.querySelectorAll('p.promise')).toHaveLength(1);
  });
});

describe('Manager\'s M7 note (acceptance/m3.md): each transcript line of the file\'s words reads in its own language and direction', () => {
  it('lang-span: the Arabic line has lang="ar", the English ones lang="en", structure lines none; every text line dir="auto"', async () => {
    const { lineLanguages } = await import('../src/ui/result');
    const lines = fs.readFileSync('test/golden/lang-span.transcript.txt', 'utf8').trimEnd().split('\n').map((text) => ({ text, page: 1 }));
    const got = lineLanguages(lines).map((x, i) => [lines[i].text, x?.lang ?? null, x?.dir ?? null]);
    expect(got).toEqual([
      ['Language in the structure tree: en', null, null],
      ['Structure:', null, null],
      ['heading level 1', null, null],
      ['paragraph', null, null],
      ['paragraph', null, null],
      ['Text:', null, null],
      ['A word in Arabic', 'en', 'auto'],
      ['The Arabic word', 'en', 'auto'],
      ['[language: ar]', null, null],
      ['سلام', 'ar', 'auto'],
      ['[language: en]', null, null],
      ['means peace.', 'en', 'auto'],
      ['End of the document.', 'en', 'auto'],
    ]);
  });

  it('no language in the tree: text lines get dir="auto" and no lang; a span\'s closing "none" line and an odd code set none; a new page starts from the Start language', async () => {
    const { lineLanguages } = await import('../src/ui/result');
    const text = ['Language in the structure tree: none', 'Structure:', 'paragraph', 'Text:', 'A', '[language: he]', 'שלום', '[language: none in the structure tree]', 'B', '[language: x y]', 'C', 'Structure:', 'paragraph', 'Text:', 'D'];
    const got = lineLanguages(text.map((t, i) => ({ text: t, page: i < 11 ? 1 : 2 })));
    expect(got.map((x) => (x ? x.lang : '-'))).toEqual(['-', '-', '-', '-', null, '-', 'he', '-', null, '-', null, '-', '-', '-', null]);
    // On the page: the Hebrew example's lines.
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    mount(root, { client: null });
    (root.querySelector('[data-sample="rtl-reversed"]') as HTMLButtonElement).click();
    await until(() => root.querySelector('.transcript .line') !== null);
    const he = [...root.querySelectorAll<HTMLElement>('.transcript .line')].find((e) => /[֐-׿]/.test(e.textContent ?? ''));
    expect(he?.dir).toBe('auto');
    expect(he?.getAttribute('lang')).toBe('he');
  });
});

describe('R7.1-1: a page\'s own language, and the file\'s words that read like grammar lines', () => {
  const sect = (lang: string) => ({ r: 'Root', k: [{ r: 'Document', k: [{ r: 'Sect', lang, k: [{ r: 'P', k: [] }] }] }] }) as never;
  it('(a) page 2 whose own tree says "he" labels its text lines "he"; page 1 keeps "en" (the nearest case)', async () => {
    const { lineLanguages, pageLanguages } = await import('../src/ui/result');
    const langOf = pageLanguages({ structTrees: [{ p: 1, tree: sect('en') }, { p: 2, tree: sect('he') }] });
    expect([langOf(1), langOf(2), langOf(3)]).toEqual(['en', 'he', 'en']);
    const lines = [
      { page: 1, text: 'Language in the structure tree: en' },
      { page: 1, text: 'Structure:' },
      { page: 1, text: 'paragraph' },
      { page: 1, text: 'Text:' },
      { page: 1, text: 'Hello' },
      { page: 2, text: 'Structure:' },
      { page: 2, text: 'paragraph' },
      { page: 2, text: 'Text:' },
      { page: 2, text: 'שלום' },
    ];
    expect(lineLanguages(lines, langOf).map((x) => x?.lang ?? '-')).toEqual(['-', '-', '-', '-', 'en', '-', '-', '-', 'he']);
    // Without the payload's languages (the old way), page 2 took page 1's language.
    expect(lineLanguages(lines)[8]?.lang).toBe('en');
    // No language anywhere: none.
    expect(pageLanguages({ structTrees: [] })(1)).toBeNull();
  });

  it('(b) a text line that reads "Structure:" or "Text:" is the file\'s words: it keeps the span\'s language, and so do the lines after it', async () => {
    const { lineLanguages } = await import('../src/ui/result');
    const lines = ['Language in the structure tree: en', 'Structure:', 'paragraph', 'Text:', '[language: he]', 'שלום', 'Structure:', 'Text:', 'עולם', '[language: en]', 'End.'].map((text) => ({ text, page: 1 }));
    expect(lineLanguages(lines, () => 'en').map((x) => x?.lang ?? '-')).toEqual(['-', '-', '-', '-', '-', 'he', 'he', 'he', 'he', '-', 'en']);
    // The nearest case: the next page's own "Structure:" still opens its structure section.
    const two = [...lines, { text: 'Structure:', page: 2 }, { text: 'heading level 1', page: 2 }, { text: 'Text:', page: 2 }, { text: 'Two', page: 2 }];
    expect(lineLanguages(two, () => 'en').slice(11).map((x) => x?.lang ?? '-')).toEqual(['-', '-', '-', 'en']);
  });
});

describe('R7.1-2: "Try again" keeps the focus on the card', () => {
  it('documents and keys: after "Try again" the focus is on the card\'s summary, not the body; the list then draws', async () => {
    const { documentsCard } = await import('../src/ui/history');
    const { keysCard } = await import('../src/ui/account');
    const store = memoryHistory();
    const real = store.documents.bind(store);
    let fail = true;
    store.documents = async (p) => {
      if (fail) throw refusal({ message: 'TypeError: Failed to fetch' }, HISTORY_FAILED);
      return real(p);
    };
    const card = documentsCard(document, store);
    root.append(card.el);
    open(card.el);
    await until(() => card.el.querySelector('.failed button') !== null);
    const again = card.el.querySelector('.failed button') as HTMLButtonElement;
    again.focus();
    fail = false;
    again.click();
    expect(document.activeElement).toBe(card.el.querySelector('summary'));
    await until(() => card.el.textContent!.includes('No documents yet.'));
    expect(document.activeElement).toBe(card.el.querySelector('summary'));
    const keys = memoryKeys();
    const list = keys.list.bind(keys);
    let k = true;
    keys.list = async () => {
      if (k) throw new Error('down');
      return list();
    };
    const view = keysCard(document, keys);
    root.append(view.el);
    open(view.el);
    await until(() => view.el.querySelector('.failed button') !== null);
    const again2 = view.el.querySelector('.failed button') as HTMLButtonElement;
    again2.focus();
    k = false;
    again2.click();
    await until(() => view.el.querySelector('.key-list')!.textContent === 'No API keys yet.');
    expect(document.activeElement).toBe(view.el.querySelector('summary'));
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('R7.1-3: small corrections', () => {
  it('(a) PGRST300 (the server\'s JWT secret missing) is not an ended session; PGRST301 to PGRST303 are', () => {
    expect(sessionEnded({ code: 'PGRST300', message: 'Server lacks JWT secret' })).toBe(false);
    expect(refusal({ code: 'PGRST300', message: 'Server lacks JWT secret' }, HISTORY_FAILED).message).toBe(HISTORY_FAILED);
    for (const code of ['PGRST301', 'PGRST302', 'PGRST303']) expect(sessionEnded({ code, message: 'x' })).toBe(true);
  });

  it('(b) a DeleteStopped that reaches a card whose person is still here says its own words; (c) the notice box is for the note only', async () => {
    const store: DataStore = { exportAll: async () => ({ app: 'Heard-As Check', schema: 1, exportedAt: 'x', documents: [], runs: [], apiKeys: [] }), deleteAll: async () => Promise.reject(new DeleteStopped(['api_keys'])) };
    const card = dataCard(document, store, { stopped: ['api_keys'], download: () => {} });
    root.append(card);
    const status = card.querySelector('[role="status"]') as HTMLElement;
    expect(status.className).toBe('notice');
    (card.querySelector('button') as HTMLButtonElement).click();
    expect(status.className).toBe('muted');
    await until(() => status.textContent!.startsWith('Exported 0 documents'));
    expect(status.className).toBe('muted');
    (card.querySelector('input') as HTMLInputElement).value = 'DELETE';
    submit(card.querySelector('form'));
    await until(() => status.textContent === DELETE_STOPPED);
  });

  it('(d) after the clean-up an unreadable answer says nothing in the live region', async () => {
    const api = fakeApi('not json');
    const end = mount(root, { client: fakeAuth(annSession).client, api, sleep: async () => {} });
    await until(() => root.querySelector('input[type="file"]') !== null);
    const input = root.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([new Uint8Array(4)], 'x.pdf', { type: 'application/pdf' })], configurable: true });
    let release: () => void = () => {};
    api.result.mockImplementation(() => new Promise<string>((r) => (release = () => r('not json'))));
    input.dispatchEvent(new Event('change'));
    await until(() => api.result.mock.calls.length === 1);
    end();
    release();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
    // Latent: the clean-up also aborts the check, so this pins the outcome rather than the one branch.
    expect(root.querySelector('#check-status')!.textContent).not.toBe(UNREADABLE_RESULT);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('AC-71 (D-155): the documents list is read at sign-in, so opening the card moves nothing later', () => {
  it('with preload the list is drawn inside the closed card; without it nothing is read until it opens (the nearest case)', async () => {
    const { documentsCard } = await import('../src/ui/history');
    const store = memoryHistory();
    await store.createDocument('Annual report');
    const spy = vi.spyOn(store, 'documents');
    const lazy = documentsCard(document, store);
    root.append(lazy.el);
    await new Promise((r) => setTimeout(r, 0));
    expect(spy).not.toHaveBeenCalled();
    const eager = documentsCard(document, store, () => true, { preload: true });
    root.append(eager.el);
    await until(() => eager.el.querySelector('.documents')?.textContent?.includes('Annual report') === true);
    expect((eager.el as HTMLDetailsElement).open).toBe(false);
    // Opening it reads nothing more and shows the list at once.
    const calls = spy.mock.calls.length;
    open(eager.el);
    expect(eager.el.querySelector('.documents')!.textContent).toContain('Annual report');
    expect(spy.mock.calls.length).toBe(calls);
  });

  it('a refresh after a save keeps the drawn list until the new one is ready (no "Loading" in between); the page preloads for the signed-in person', async () => {
    const { documentsCard } = await import('../src/ui/history');
    const store = memoryHistory();
    await store.createDocument('One');
    const card = documentsCard(document, store, () => true, { preload: true });
    root.append(card.el);
    await until(() => card.el.querySelector('.documents') !== null);
    await store.createDocument('Two');
    card.refresh();
    expect(card.el.textContent).not.toContain('Loading your documents');
    expect(card.el.querySelector('.documents')).not.toBeNull();
    await until(() => card.el.textContent!.includes('Two'));
    // In the page: signed in, the card holds the list before it is opened.
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    mount(root, { client: fakeAuth(annSession).client, api: null, history: () => store });
    await until(() => root.querySelector('details.history .documents') !== null);
    expect((root.querySelector('details.history') as HTMLDetailsElement).open).toBe(false);
  });
});
