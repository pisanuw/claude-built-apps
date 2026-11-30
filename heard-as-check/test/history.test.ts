// @vitest-environment jsdom
/**
 * AC-57 to AC-60: "Save to history", a document's runs, compare and baseline,
 * on the page and in the store; and the rule that a change of person (A signs
 * out, B signs in) leaves nothing of A's in B's view or B's next save.
 */
import fs from 'node:fs';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkPayload } from '../src/core/payload';
import { buildResult } from '../src/core/report';
import { buildTranscript, transcriptText } from '../src/core/transcript';
import { compareRuns, countsText, describeRuns, FAULTS_BUDGET, runInput, savedFaults, viewerNotice, type RunRow } from '../src/core/history';
import { PINNED_SINCE, PINNED_VIEWER } from '../src/core/viewer';
import type { AuthClient } from '../src/lib/auth';
import type { CheckApi, JobView } from '../src/lib/check';
import { memoryHistory, refusal, RUN_COLUMNS, supabaseHistory, type Db, type HistoryStore } from '../src/lib/history';
import { mount } from '../src/ui/app';
import { comparisonView, documentsCard, NO_DOCUMENTS, NO_RUNS, sha256Hex } from '../src/ui/history';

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
  for (let i = 0; i < 400 && !cond(); i++) await new Promise((r) => setTimeout(r, 0));
  expect(cond()).toBe(true);
};
const cap = (name: string) => checkPayload(JSON.parse(fs.readFileSync(`test/captures/${name}.json`, 'utf8')));
const capText = (name: string) => fs.readFileSync(`test/captures/${name}.json`, 'utf8');
const fakeApi = (result: string): CheckApi => {
  let k = 0;
  const jobs: Partial<JobView>[] = [{ stage: 'reading' }, { status: 'done', stage: null }];
  return {
    health: vi.fn(async () => ({ capture: true, payloadVersion: 1 })),
    submit: vi.fn(async () => ({ id: 'j' })),
    job: vi.fn(async () => ({ id: 'j', status: 'running', stage: 'reading', failure: null, ...jobs[Math.min(k++, 1)] }) as JobView),
    result: vi.fn(async () => result),
    cancel: vi.fn(async () => {}),
  };
};

/** A memory store whose every method is a spy, so a test sees each call. */
function spied(store: HistoryStore = memoryHistory()) {
  for (const k of Object.keys(store) as (keyof HistoryStore)[]) {
    const fn = store[k] as (...a: unknown[]) => unknown;
    (store as unknown as Record<string, unknown>)[k] = vi.fn((...a: unknown[]) => fn(...a));
  }
  return store as HistoryStore & { [K in keyof HistoryStore]: ReturnType<typeof vi.fn> } & { dump?: () => { documents: unknown[]; runs: RunRow[] } };
}
const writes = (s: ReturnType<typeof spied>) => [s.createDocument, s.addRun, s.setBaseline].reduce((n, f) => n + f.mock.calls.length, 0);

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app') as HTMLElement;
});
afterEach(() => {
  document.body.innerHTML = '';
});

const choose = () => {
  const input = root.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [new File([new Uint8Array(10)], 'invoice.pdf', { type: 'application/pdf' })], configurable: true });
  input.dispatchEvent(new Event('change'));
};
const fill = (name: string) => {
  (root.querySelector('.save button') as HTMLButtonElement).click();
  const input = root.querySelector('.save-form input') as HTMLInputElement;
  input.value = name;
  root.querySelector('.save-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
};
const status = () => root.querySelector('.save [role="status"]')!.textContent;

async function checked(name = 'untagged-text', store = spied()) {
  const a = fakeAuth(annSession);
  mount(root, { client: a.client, api: fakeApi(capText(name)), sleep: async () => {}, history: () => store });
  await until(() => root.querySelector('input[type="file"]') !== null);
  choose();
  await until(() => root.querySelector('.result .verdict') !== null);
  return { store, auth: a };
}

describe('AC-57: nothing is written until "Save to history" and a name', () => {
  it('a check\'s result shows the button; no call reaches the store before Save; a bad name is refused without a call', async () => {
    const { store } = await checked();
    expect(root.querySelector('.save button')!.textContent).toBe('Save to history');
    expect(writes(store)).toBe(0);
    expect(store.findDocument).not.toHaveBeenCalled();
    (root.querySelector('.save button') as HTMLButtonElement).click();
    expect(writes(store)).toBe(0);
    fill('   ');
    expect(status()).toBe('Give the document a name.');
    fill('x'.repeat(81));
    expect(status()).toBe('A document name has at most 80 characters.');
    expect(store.findDocument).not.toHaveBeenCalled();
    expect(writes(store)).toBe(0);
  });

  it('Save writes one document and one run holding exactly AC-57\'s facts, and no file or transcript text', async () => {
    const { store } = await checked();
    fill(' acme/invoice  template.pdf ');
    await until(() => /Saved to/.test(status() ?? ''));
    expect(status()).toBe('Saved to "acme/invoice template.pdf".');
    expect(store.createDocument).toHaveBeenCalledWith('acme/invoice template.pdf');
    const run = store.addRun.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(run).sort()).toEqual(
      ['document_id', 'source', 'file_sha256', 'file_bytes', 'pages', 'pages_read', 'pdfjs_version', 'chromium_version', 'verapdf_profile', 'verapdf_version', 'verapdf_compliant', 'verdict', 'error_count', 'warning_count', 'quirk_count', 'transcript_sha256', 'transcript_lines', 'faults'].sort(),
    );
    const p = cap('untagged-text');
    const r = buildResult(p, buildTranscript(p), 'invoice.pdf');
    expect(run).toMatchObject({
      source: 'web',
      file_sha256: p.file.sha256,
      file_bytes: p.file.bytes,
      pages: 1,
      pages_read: 1,
      pdfjs_version: '6.5.438',
      chromium_version: '158.0.8127.36',
      verapdf_profile: 'PDF/UA-1 validation profile',
      verapdf_version: 'veraPDF 1.30.4',
      verapdf_compliant: false,
      verdict: 'Fails the validator and the reading',
      error_count: 1,
      warning_count: 0,
      quirk_count: 1,
      transcript_sha256: await sha256Hex(transcriptText(r.transcript.lines)),
      transcript_lines: r.transcript.lines.length,
    });
    expect(run.faults).toEqual([{ class: 'untagged-content', kind: 'file', key: 'untagged-content|none|9 to 5', severity: 'error', page: 1, heard: '9 to 5', intended: '' }]);
    expect(JSON.stringify(run)).not.toContain('Opening hours');
    expect(run).not.toHaveProperty('transcript');
    // A second save of another check to the same name uses the document, and the first run stays the baseline.
    const dump = (store as unknown as { dump(): { documents: unknown[]; runs: RunRow[] } }).dump();
    expect(dump.documents).toHaveLength(1);
    expect(dump.runs.map((x) => x.is_baseline)).toEqual([true]);
  });

  it('R5.1-6: after a save the open documents list and document show the new run, and the same result can be saved again', async () => {
    const { store } = await checked();
    const det = root.querySelector('details.history') as HTMLDetailsElement;
    det.open = true;
    det.dispatchEvent(new Event('toggle'));
    await until(() => root.querySelector('.history p')?.textContent === NO_DOCUMENTS);
    fill('Report');
    await until(() => status() === 'Saved to "Report".');
    await until(() => root.querySelector('.documents button') !== null);
    const again = root.querySelector('.save button') as HTMLButtonElement;
    expect(again.textContent).toBe('Save to another document');
    expect(again.hidden).toBe(false);
    (root.querySelector('.documents button') as HTMLButtonElement).click();
    await until(() => root.querySelectorAll('.runs li').length === 1);
    expect((root.querySelector('.save-form input') as HTMLInputElement).value).toBe('');
    fill('Report');
    await until(() => store.addRun.mock.calls.length === 2);
    await until(() => root.querySelectorAll('.runs li').length === 2);
    expect(store.createDocument).toHaveBeenCalledTimes(1);
  });

  it('a recorded example has no Save button; a refusal of the database is said in plain words', async () => {
    const store = spied();
    store.createDocument.mockImplementation(async () => {
      throw refusal({ message: 'You can keep up to 20 documents.', hint: 'documents-cap' }, 'x');
    });
    const a = fakeAuth(annSession);
    mount(root, { client: a.client, api: fakeApi(capText('basic')), sleep: async () => {}, history: () => store, loadSample: async () => ({ name: 'good-table', fileName: 'good-table.pdf', recordedAt: '2026-11-29', payload: JSON.parse(capText('good-table')) }) });
    await until(() => root.querySelector('input[type="file"]') !== null);
    (root.querySelector('[data-sample="good-table"]') as HTMLButtonElement).click();
    await until(() => root.querySelector('.result.example') !== null);
    expect(root.querySelector('.save')).toBeNull();
    choose();
    await until(() => root.querySelector('.save') !== null);
    fill('Report');
    await until(() => status() === 'You can keep up to 20 documents.');
  });

  it('the faults kept fit the column\'s 200 kB; quirks are not kept; the count says how many when cut', () => {
    const p = cap('untagged-text');
    const r = buildResult(p, buildTranscript(p), 'x.pdf');
    const many = { ...r, faults: Array.from({ length: 3000 }, (_, k) => ({ ...r.faults![0], key: `untagged-content|none|${'x'.repeat(50)}${k}`, heard: 'א'.repeat(60), intended: 'ב'.repeat(60) })) };
    const s = savedFaults(many);
    expect(s.of).toBe(3000);
    expect(s.kept).toBeLessThan(3000);
    expect(new TextEncoder().encode(JSON.stringify(s.faults)).length).toBeLessThan(FAULTS_BUDGET);
    // Postgres's text of the same JSON adds a space after each colon and comma: still under 200 kB.
    expect(new TextEncoder().encode(JSON.stringify(s.faults).replace(/([:,])/g, '$1 ')).length).toBeLessThan(200 * 1024);
    const withQuirk = { ...r, faults: [...r.faults!, { ...r.faults![0], quirk: true, quirkId: 'actualtext-not-applied' }] };
    expect(savedFaults(withQuirk).of).toBe(1);
    expect(runInput(withQuirk, 'd', 'a'.repeat(64)).faults).toHaveLength(1);
  });
});

describe('the store against the Data API (supabase-js), with a recording fake', () => {
  function fakeDb(rows: Record<string, unknown[]> = {}, error: { message: string; code?: string; hint?: string } | null = null) {
    const calls: { table: string; ops: [string, unknown[]][] }[] = [];
    const rpc = vi.fn(async () => ({ error }));
    const from = (table: string) => {
      const rec = { table, ops: [] as [string, unknown[]][] };
      calls.push(rec);
      const q: Record<string, unknown> = {};
      for (const op of ['select', 'order', 'range', 'eq', 'limit', 'in', 'insert', 'upsert', 'single', 'update', 'delete']) {
        q[op] = (...a: unknown[]) => {
          rec.ops.push([op, a]);
          return q;
        };
      }
      q.then = (ok: (v: unknown) => unknown) => {
        const single = rec.ops.some(([o]) => o === 'single');
        const data = rows[table] ?? [];
        return Promise.resolve(ok(error ? { data: null, error } : { data: single ? data[0] ?? null : data, error: null }));
      };
      return q;
    };
    return { db: { from, rpc } as unknown as Db, calls, rpc };
  }
  const run = (k: number): RunRow => ({ ...runInput(buildResult(cap('basic'), buildTranscript(cap('basic')), 'b.pdf'), 'd1', 'a'.repeat(64)), id: `r${k}`, created_at: `2026-11-30T10:${String(k).padStart(2, '0')}:00Z`, source: 'web', is_baseline: k === 0 });

  it('writes a run with a plain insert, never an upsert, and reads no owner and no transcript text', async () => {
    const f = fakeDb({ runs: [run(1)], documents: [{ id: 'd1', name: 'A', created_at: 'x' }] });
    const s = supabaseHistory(f.db, 'u1');
    await s.addRun(runInput(buildResult(cap('basic'), buildTranscript(cap('basic')), 'b.pdf'), 'd1', 'a'.repeat(64)));
    await s.createDocument('A');
    const ops = f.calls.flatMap((c) => c.ops.map(([o]) => `${c.table}.${o}`));
    expect(ops).toContain('runs.insert');
    expect(ops).toContain('documents.insert');
    expect(ops.some((o) => o.endsWith('.upsert'))).toBe(false);
    // Each write names the person the store is for (R6.1-1): the database refuses a row of another token's.
    expect(f.calls.flatMap((c) => c.ops).filter(([o]) => o === 'insert').map(([, a]) => (a[0] as { user_id: string }).user_id)).toEqual(['u1', 'u1']);
    await s.documents(0);
    await s.runs('d1', 0);
    await s.findDocument('A');
    await s.details(['r1']);
    await s.baseline('d1');
    await s.latestRuns(['d1']);
    for (const c of f.calls.filter((c) => c.ops.some(([o]) => o === 'select') && !c.ops.some(([o]) => o === 'insert'))) expect(c.ops).toContainEqual(['eq', ['user_id', 'u1']]);
    expect(RUN_COLUMNS.split(',')).not.toContain('transcript');
    expect(RUN_COLUMNS.split(',')).not.toContain('user_id');
  });

  it('pages lists by 20 (one row more, for the next page and the run before), and no request carries more than 50 ids in one in filter', async () => {
    const f = fakeDb({ documents: Array.from({ length: 21 }, (_, k) => ({ id: `d${k}`, name: `D${k}`, created_at: 'x' })), runs: Array.from({ length: 21 }, (_, k) => run(k)) });
    const s = supabaseHistory(f.db, 'u1');
    const docs = await s.documents(1);
    expect(docs).toMatchObject({ more: true });
    expect(docs.rows).toHaveLength(20);
    expect(f.calls[0].ops).toContainEqual(['range', [20, 40]]);
    const runs = await s.runs('d1', 0);
    expect(runs.rows).toHaveLength(20);
    expect(runs.before!.id).toBe('r20');
    await s.latestRuns(Array.from({ length: 20 }, (_, k) => `d${k}`));
    await s.details(['r1', 'r2']);
    for (const c of f.calls) for (const [op, a] of c.ops) if (op === 'in') expect((a[1] as unknown[]).length).toBeLessThanOrEqual(50);
    await expect(s.details(Array.from({ length: 51 }, (_, k) => `r${k}`))).rejects.toThrow();
  });

  it('a list reads no faults; only a comparison reads the two runs\' faults and text; the baseline is one row (R5.1-7, R5.1-2)', async () => {
    expect(RUN_COLUMNS.split(',')).not.toContain('faults');
    const f = fakeDb({ runs: [{ id: 'r1', faults: [{ key: 'k' }], transcript: 'line' }, { id: 'r2', faults: null, transcript: null }] });
    const s = supabaseHistory(f.db, 'u1');
    const got = await s.details(['r1', 'r2']);
    expect(got.get('r1')).toEqual({ faults: [{ key: 'k' }], transcript: 'line' });
    expect(got.get('r2')).toEqual({ faults: [], transcript: null });
    expect(f.calls[0].ops).toContainEqual(['select', ['id,faults,transcript']]);
    const b = fakeDb({ runs: [run(0)] });
    expect((await supabaseHistory(b.db, 'u1').baseline('d1'))!.id).toBe('r0');
    expect(b.calls[0].ops).toContainEqual(['eq', ['is_baseline', true]]);
    expect((await supabaseHistory(fakeDb({ runs: [] }).db, 'u1').baseline('d1'))).toBeNull();
    // set_baseline on a run that is gone: trying again cannot help (acceptance/m5.md, note 3).
    await expect(supabaseHistory(fakeDb({}, { message: 'gone', code: 'P0002' }).db, 'u1').setBaseline('r')).rejects.toThrow('That run is no longer saved.');
    await expect(supabaseHistory(fakeDb({}, { message: 'gone', hint: 'run-not-found' }).db, 'u1').setBaseline('r')).rejects.toThrow('That run is no longer saved.');
    await expect(memoryHistory().setBaseline('nope')).rejects.toThrow('That run is no longer saved.');
    // The memory store's lists carry no faults either.
    const m = memoryHistory();
    const d = await m.createDocument('A');
    const added = await m.addRun(runInput(buildResult(cap('no-alt'), buildTranscript(cap('no-alt')), 'a.pdf'), d.id, 'a'.repeat(64)));
    expect('faults' in added).toBe(false);
    expect('faults' in (await m.runs(d.id, 0)).rows[0]).toBe(false);
    expect((await m.details([added.id])).get(added.id)!.faults.length).toBeGreaterThan(0);
    await expect(m.details(Array.from({ length: 51 }, (_, k) => `r${k}`))).rejects.toThrow();
  });

  it('set_baseline is the database\'s function; a refusal says the cap\'s words or the general ones; a name taken meanwhile is used', async () => {
    const f = fakeDb();
    await supabaseHistory(f.db, 'u1').setBaseline('r9');
    expect(f.rpc).toHaveBeenCalledWith('set_baseline', { p_run_id: 'r9' });
    await expect(supabaseHistory(fakeDb({}, { message: 'You can keep up to 20 documents.', hint: 'documents-cap' }).db, 'u1').createDocument('x')).rejects.toThrow('You can keep up to 20 documents.');
    await expect(supabaseHistory(fakeDb({}, { message: 'boom' }).db, 'u1').documents(0)).rejects.toThrow('Could not load your documents. Try again.');
    await expect(supabaseHistory(fakeDb({}, { message: 'no' }).db, 'u1').setBaseline('r')).rejects.toThrow('Could not set the baseline. Try again.');
    // 23505 on insert: the person's own document of that name, found again.
    const g = fakeDb({ documents: [{ id: 'd7', name: 'A', created_at: 'x' }] });
    let first = true;
    const from = g.db.from.bind(g.db);
    (g.db as { from: Db['from'] }).from = (t: string) => {
      const q = from(t);
      if (first && t === 'documents') {
        first = false;
        q.then = (ok: (v: unknown) => unknown) => Promise.resolve(ok({ data: null, error: { message: 'dup', code: '23505' } }));
      }
      return q;
    };
    expect(await supabaseHistory(g.db, 'u1').createDocument('A')).toEqual({ id: 'd7', name: 'A', created_at: 'x' });
  });
});

describe('AC-58: a document\'s runs and the Documents page', () => {
  const base = (k: number, over: Partial<RunRow> = {}): RunRow => ({
    ...runInput(buildResult(cap('basic'), buildTranscript(cap('basic')), 'b.pdf'), 'd', 'a'.repeat(64)),
    id: `r${k}`,
    created_at: `2026-11-${String(10 + k).padStart(2, '0')}T09:30:00Z`,
    source: 'web',
    is_baseline: false,
    ...over,
  });

  it('describes each run: date, source, short hash, counts, "Transcript changed" and "Viewer changed from X to Y" against the run before', () => {
    const older = base(1, { pdfjs_version: '6.4.0', transcript_sha256: 'b'.repeat(64) });
    const lines = describeRuns([base(3, { source: 'ci' }), base(2)], older);
    expect(lines.map((l) => [l.date, l.source, l.hash, l.counts, l.transcriptChanged, l.viewerChanged])).toEqual([
      ['2026-11-13 09:30 UTC', 'CI', base(3).file_sha256.slice(0, 12), '0 errors, 0 warnings, 1 viewer quirk', false, null],
      ['2026-11-12 09:30 UTC', 'web', base(2).file_sha256.slice(0, 12), '0 errors, 0 warnings, 1 viewer quirk', true, 'Viewer changed from pdf.js 6.4.0 in Chromium 158.0.8127.36 to pdf.js 6.5.438 in Chromium 158.0.8127.36'],
    ]);
    expect(describeRuns([base(1)], null)[0]).toMatchObject({ transcriptChanged: false, viewerChanged: null });
    expect(countsText({ error_count: 2, warning_count: 1, quirk_count: 0 })).toBe('2 errors, 1 warning, 0 viewer quirks');
  });

  it('the viewer-changed notice names the old pair, the pinned one and the day it was pinned; none for a run on the pinned pair', () => {
    expect(viewerNotice({ pdfjs_version: '6.4.0', chromium_version: '150.0' }, PINNED_VIEWER, PINNED_SINCE)).toBe(
      `The viewer changed from pdf.js 6.4.0 in Chromium 150.0 to pdf.js 6.5.438 in Chromium 158.0.8127.36 on ${PINNED_SINCE}. Check your files again to see what a reader is given now.`,
    );
    expect(viewerNotice({ pdfjs_version: '6.5.438', chromium_version: '158.0.8127.36' }, PINNED_VIEWER, PINNED_SINCE)).toBeNull();
  });

  async function openDocs(store: HistoryStore) {
    const a = fakeAuth(annSession);
    mount(root, { client: a.client, api: null, history: () => store });
    await until(() => root.querySelector('details.history') !== null);
    const d = root.querySelector('details.history') as HTMLDetailsElement;
    d.open = true;
    d.dispatchEvent(new Event('toggle'));
    return a;
  }

  it('the empty states: no documents, then a document with no runs', async () => {
    const store = memoryHistory();
    await openDocs(store);
    await until(() => root.querySelector('details.history')!.textContent!.includes(NO_DOCUMENTS));
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    await store.createDocument('Empty one');
    await openDocs(store);
    await until(() => root.querySelector('.documents button') !== null);
    expect(root.querySelector('.documents li')!.textContent).toContain(NO_RUNS);
    (root.querySelector('.documents button') as HTMLButtonElement).click();
    await until(() => root.querySelector('.document h3') !== null);
    expect(root.querySelector('.document')!.textContent).toContain(`Empty one${NO_RUNS}`); expect(root.querySelector('.document .document-settings')).not.toBeNull();
  });

  it('lists documents 20 at a time with the notice for an older pair, and a document\'s runs newest first, 20 at a time', async () => {
    const store = memoryHistory();
    const docs = [];
    // 20 documents, the cap (the Data API's paging past 20 is tested above).
    for (let k = 0; k < 20; k++) docs.push(await store.createDocument(`Doc ${k}`));
    await expect(store.createDocument('Doc 20')).rejects.toThrow('You can keep up to 20 documents.');
    const input = runInput(buildResult(cap('basic'), buildTranscript(cap('basic')), 'b.pdf'), docs[19].id, 'a'.repeat(64));
    await store.addRun({ ...input, pdfjs_version: '6.4.0' });
    for (let k = 1; k < 23; k++) await store.addRun({ ...input, transcript_sha256: (k % 2 ? 'b' : 'a').repeat(64), error_count: k });
    await openDocs(store);
    await until(() => root.querySelectorAll('.documents li').length === 20);
    expect(root.querySelector('.documents li')!.textContent).toContain('Doc 19');
    expect(root.querySelector('.documents li')!.textContent).toContain('Last run: Passes the validator, reads as intended; 22 errors, 0 warnings');
    expect([...root.querySelectorAll('.history .history-actions button')].map((b) => b.textContent)).toEqual([]);
    // The newest document's latest run is on the pinned pair: no notice. Its first run was not, but only the latest counts.
    expect(root.querySelector('.history > div > .notice')).toBeNull();
    (root.querySelector('.documents button') as HTMLButtonElement).click();
    await until(() => root.querySelectorAll('.runs li').length === 20);
    const items = [...root.querySelectorAll('.runs li')];
    expect(items[0].textContent).toContain('22 errors');
    expect(items[0].querySelector('.run-flags')!.textContent).toBe('Transcript changed');
    // The 20th run on the page is compared with the 21st, which is on the next page.
    expect(items[19].textContent).toContain('3 errors');
    expect(items[19].querySelector('.run-flags')!.textContent).toBe('Transcript changed');
    const next = [...root.querySelectorAll('.document .history-actions button')].find((b) => b.textContent === 'Next 20') as HTMLButtonElement;
    next.click();
    await until(() => root.querySelectorAll('.runs li').length === 3);
    const last = [...root.querySelectorAll('.runs li')].at(-1)!;
    expect(last.textContent).toContain('Baseline');
    const second = [...root.querySelectorAll('.runs li')].at(-2)!;
    expect(second.querySelector('.run-flags')!.textContent).toContain('Viewer changed from pdf.js 6.4.0 in Chromium 158.0.8127.36 to pdf.js 6.5.438 in Chromium 158.0.8127.36');
    // Next page of documents, then the notice for a document whose latest run is on an older pair.
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    const old = memoryHistory();
    const d = await old.createDocument('Old');
    await old.addRun({ ...input, document_id: d.id, pdfjs_version: '6.4.0' });
    await openDocs(old);
    await until(() => root.querySelector('.history .notice') !== null);
    expect(root.querySelector('.history .notice')!.textContent).toBe(`The viewer changed from pdf.js 6.4.0 in Chromium 158.0.8127.36 to pdf.js 6.5.438 in Chromium 158.0.8127.36 on ${PINNED_SINCE}. Check your files again to see what a reader is given now.`);
  });

  it('a failed load says so in plain words', async () => {
    const store = spied();
    store.documents.mockRejectedValue(new Error('network'));
    await openDocs(store);
    await until(() => root.querySelector('.history [role="alert"]') !== null);
    expect(root.querySelector('.history [role="alert"]')!.textContent).toBe('Could not load your documents. Try again.');
  });
});

describe('AC-59 and AC-60: compare two runs; the baseline', () => {
  const row = (k: number, faults: RunRow['faults'], over: Partial<RunRow> = {}): RunRow => ({
    ...runInput(buildResult(cap('basic'), buildTranscript(cap('basic')), 'b.pdf'), 'd', 'a'.repeat(64)),
    faults,
    id: `r${k}`,
    created_at: `2026-11-1${k}T00:00:00Z`,
    source: 'web',
    is_baseline: false,
    ...over,
  });
  const f = (key: string) => ({ class: 'missing-alt' as const, kind: 'file' as const, key, severity: 'error' as const, page: 1, heard: 'figure, no description', intended: 'figure, no description' });

  it('faults new, fixed and unchanged, counted per key as multisets, the older run as the base', () => {
    const a = row(1, [f('k1'), f('k2')]);
    const b = row(2, [f('k1'), f('k1'), f('k3')]);
    for (const c of [compareRuns(a, b), compareRuns(b, a)]) {
      expect(c.older.id).toBe('r1');
      expect(c.new.map((x) => x.key)).toEqual(['k1', 'k3']);
      expect(c.fixed.map((x) => x.key)).toEqual(['k2']);
      expect(c.unchanged.map((x) => x.key)).toEqual(['k1']);
      expect(c.sameFileNote).toBeNull();
    }
  });

  it('the same file read by another pair says why the reading changed; the transcript difference only when both kept their text', () => {
    const a = row(1, [], { pdfjs_version: '6.4.0' });
    const b = row(2, []);
    const c = compareRuns(a, b);
    expect(c.sameFileNote).toBe('The file is the same. The reading changed because the viewer changed from pdf.js 6.4.0 in Chromium 158.0.8127.36 to pdf.js 6.5.438 in Chromium 158.0.8127.36.');
    expect(compareRuns(row(1, [], { file_sha256: 'c'.repeat(64), pdfjs_version: '6.4.0' }), b).sameFileNote).toBeNull();
    const withText = comparisonView(document, c, 'heading level 1\nold line', 'heading level 1\nnew line');
    const div = document.createElement('div');
    div.append(withText);
    expect([...div.querySelectorAll('.transcript li')].map((li) => li.textContent)).toEqual(['Removed: old line', 'Added: new line']);
    const same = document.createElement('div');
    same.append(comparisonView(document, c, 'a', 'a'));
    expect(same.querySelector('.transcript li')!.textContent).toBe('The two transcripts are the same.');
    const none = document.createElement('div');
    none.append(comparisonView(document, c, null, 'a'));
    expect(none.textContent).toContain('The transcript difference is shown only when both runs kept their transcript text.');
    expect(none.querySelector('.transcript')).toBeNull();
  });

  it('on the page: choose two runs, compare; "Use this run as the baseline" calls set_baseline and makes it the only one', async () => {
    const store = spied();
    const d = await store.createDocument('Report');
    const r1 = runInput(buildResult(cap('no-alt'), buildTranscript(cap('no-alt')), 'a.pdf'), d.id, 'a'.repeat(64));
    const r2 = runInput(buildResult(cap('two-figures-no-alt'), buildTranscript(cap('two-figures-no-alt')), 'a.pdf'), d.id, 'b'.repeat(64));
    await store.addRun(r1);
    await store.addRun(r2);
    const a = fakeAuth(annSession);
    mount(root, { client: a.client, api: null, history: () => store });
    await until(() => root.querySelector('details.history') !== null);
    const det = root.querySelector('details.history') as HTMLDetailsElement;
    det.open = true;
    det.dispatchEvent(new Event('toggle'));
    await until(() => root.querySelector('.documents button') !== null);
    (root.querySelector('.documents button') as HTMLButtonElement).click();
    await until(() => root.querySelectorAll('.runs li').length === 2);
    // The first saved run is the baseline until another is chosen.
    expect(root.querySelectorAll('.runs li')[1].textContent).toContain('Baseline');
    const compare = [...root.querySelectorAll('.document button')].find((b) => b.textContent === 'Compare the two chosen runs') as HTMLButtonElement;
    compare.click();
    expect(root.querySelector('.document [role="status"]')!.textContent).toBe('Choose exactly two runs to compare. They may be on different pages.');
    for (const box of root.querySelectorAll<HTMLInputElement>('.compare-pick')) {
      box.checked = true;
      box.dispatchEvent(new Event('change'));
    }
    compare.click();
    await until(() => root.querySelector('.comparison h4') !== null);
    const groups = [...root.querySelectorAll('.comparison h5')].map((h) => h.textContent);
    // AC-48's pair: the second figure without a description is the one new fault.
    expect(groups).toEqual(['New (1)', 'Fixed (0)', 'Unchanged (1)']);
    expect(store.details).toHaveBeenCalledTimes(1);
    // Comparing writes nothing: the document and its two runs only.
    expect(writes(store)).toBe(3);
    // Baseline: the newer run.
    const use = root.querySelector('.runs li button') as HTMLButtonElement;
    expect(use.textContent).toBe('Use this run as the baseline');
    use.click();
    await until(() => root.querySelectorAll('.runs li')[0]?.textContent?.includes('Baseline') === true);
    expect(store.setBaseline).toHaveBeenCalledTimes(1);
    const dump = (store as unknown as { dump(): { runs: RunRow[] } }).dump();
    expect(dump.runs.filter((x) => x.is_baseline).map((x) => x.transcript_sha256)).toEqual(['b'.repeat(64)]);
  });

  const openDoc = async (store: HistoryStore) => {
    const a = fakeAuth(annSession);
    mount(root, { client: a.client, api: null, history: () => store });
    await until(() => root.querySelector('details.history') !== null);
    const det = root.querySelector('details.history') as HTMLDetailsElement;
    det.open = true;
    det.dispatchEvent(new Event('toggle'));
    await until(() => root.querySelector('.documents button') !== null);
    ([...root.querySelectorAll('.documents button')].find((b) => b.textContent === 'Report') as HTMLButtonElement).click();
    await until(() => root.querySelectorAll('.runs li').length > 0);
  };
  const button = (text: string, scope = root) => [...scope.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;
  const tick = (li: Element) => {
    const box = li.querySelector('.compare-pick') as HTMLInputElement;
    box.checked = !box.checked;
    box.dispatchEvent(new Event('change'));
    return box;
  };
  async function manyRuns(n: number) {
    const store = spied();
    const d = await store.createDocument('Report');
    // The first run, the baseline, has the one figure without a description; the rest have two.
    await store.addRun(runInput(buildResult(cap('no-alt'), buildTranscript(cap('no-alt')), 'a.pdf'), d.id, 'a'.repeat(64)));
    const two = runInput(buildResult(cap('two-figures-no-alt'), buildTranscript(cap('two-figures-no-alt')), 'a.pdf'), d.id, 'b'.repeat(64));
    for (let k = 1; k < n; k++) await store.addRun(two);
    return store;
  }

  it('R5.1-2: the chosen runs are kept across pages, so the newest and the baseline 25 runs back can be compared', async () => {
    const store = await manyRuns(25);
    await openDoc(store);
    await until(() => root.querySelectorAll('.runs li').length === 20);
    tick(root.querySelectorAll('.runs li')[0]);
    expect(root.querySelector('.chosen-count')!.textContent).toBe('1 chosen');
    button('Next 20').click();
    await until(() => root.querySelectorAll('.runs li').length === 5);
    const baseline = [...root.querySelectorAll('.runs li')].at(-1)!;
    expect(baseline.textContent).toContain('Baseline');
    expect(root.querySelector('.chosen-count')!.textContent).toBe('1 chosen');
    tick(baseline);
    // A third is refused while two are chosen.
    expect(tick(root.querySelectorAll('.runs li')[0]).checked).toBe(false);
    expect(root.querySelector('.document [role="status"]')!.textContent).toBe('Two runs are chosen. Clear one to choose another.');
    // Back on the first page, the newest is still ticked.
    button('Previous 20').click();
    await until(() => root.querySelectorAll('.runs li').length === 20);
    expect((root.querySelectorAll('.runs li')[0].querySelector('.compare-pick') as HTMLInputElement).checked).toBe(true);
    expect(root.querySelector('.chosen-count')!.textContent).toBe('2 chosen');
    button('Compare the two chosen runs').click();
    await until(() => root.querySelector('.comparison h4') !== null);
    expect([...root.querySelectorAll('.comparison h5')].map((h) => h.textContent)).toEqual(['New (1)', 'Fixed (0)', 'Unchanged (1)']);
    expect(store.details).toHaveBeenCalledTimes(1);
    expect((store.details.mock.calls[0][0] as string[]).length).toBe(2);
    expect(writes(store)).toBe(26);
  });

  it('"Compare with the baseline" compares a run with the baseline in one step, wherever it is in the list', async () => {
    const store = await manyRuns(25);
    await openDoc(store);
    await until(() => root.querySelectorAll('.runs li').length === 20);
    button('Compare with the baseline', root.querySelectorAll('.runs li')[0] as HTMLElement).click();
    await until(() => root.querySelector('.comparison h4') !== null);
    expect(store.baseline).toHaveBeenCalledTimes(1);
    expect([...root.querySelectorAll('.comparison h5')].map((h) => h.textContent)).toEqual(['New (1)', 'Fixed (0)', 'Unchanged (1)']);
    // The baseline itself has no such button; a failed load or a missing baseline is said in words.
    store.baseline.mockResolvedValueOnce(null);
    button('Compare with the baseline', root.querySelectorAll('.runs li')[1] as HTMLElement).click();
    await until(() => root.querySelector('.document [role="status"]')!.textContent === 'This document has no baseline.');
    store.baseline.mockRejectedValueOnce(new Error('network'));
    button('Compare with the baseline', root.querySelectorAll('.runs li')[1] as HTMLElement).click();
    await until(() => root.querySelector('.document [role="status"]')!.textContent === 'Could not load your documents. Try again.');
    store.details.mockRejectedValueOnce(new Error('network'));
    button('Compare with the baseline', root.querySelectorAll('.runs li')[1] as HTMLElement).click();
    await until(() => store.details.mock.calls.length === 2);
    await until(() => root.querySelector('.document [role="status"]')!.textContent === 'Could not load your documents. Try again.');
    expect(writes(store)).toBe(26);
  });

  const card = async (store: HistoryStore) => {
    const c = documentsCard(document, store);
    root.append(c.el);
    (c.el as HTMLDetailsElement).open = true;
    c.el.dispatchEvent(new Event('toggle'));
    await until(() => c.el.querySelector('.documents button') !== null);
    return c;
  };
  const openNamed = (name: string) => ([...root.querySelectorAll('.documents button')].find((b) => b.textContent === name) as HTMLButtonElement).click();

  it('R5.2-2: a chosen run trimmed by the 51st save is not compared as a run with no faults; it leaves the count, and the chosen runs can be cleared', async () => {
    const store = spied();
    const d = await store.createDocument('Report');
    const res = buildResult(cap('no-alt'), buildTranscript(cap('no-alt')), 'n.pdf');
    for (let k = 0; k < 50; k++) await store.addRun(runInput(res, d.id, 'a'.repeat(64)));
    const c = await card(store);
    openNamed('Report');
    await until(() => root.querySelectorAll('.runs li').length === 20);
    tick(root.querySelectorAll('.runs li')[0]);
    button('Next 20').click();
    await until(() => store.runs.mock.calls.length === 2 && root.querySelectorAll('.runs li').length === 20);
    button('Next 20').click();
    await until(() => root.querySelectorAll('.runs li').length === 10);
    const page3 = [...root.querySelectorAll('.runs li')];
    // The oldest run that is not the baseline: the next save trims it (migration 0001; the memory store does the same).
    const doomed = page3.at(-2)!.getAttribute('data-run');
    tick(page3.at(-2)!);
    expect(root.querySelector('.chosen-count')!.textContent).toBe('2 chosen');
    await store.addRun(runInput(res, d.id, 'a'.repeat(64)));
    const before = store.runs.mock.calls.length;
    c.refresh();
    await until(() => store.runs.mock.calls.length === before + 1 && root.querySelectorAll('.runs li').length === 10);
    expect(root.querySelector(`.runs li[data-run="${doomed}"]`)).toBeNull();
    expect(root.querySelector('.chosen-count')!.textContent).toBe('2 chosen');
    button('Compare the two chosen runs').click();
    await until(() => root.querySelector('.document [role="status"]')!.textContent === 'That run is no longer saved.');
    expect(root.querySelector('.comparison')!.textContent).toBe('');
    expect(root.querySelector('.chosen-count')!.textContent).toBe('1 chosen');
    // The run still saved stays chosen; "Clear chosen runs" drops it, and the button hides.
    const clear = button('Clear chosen runs');
    expect(clear.hidden).toBe(false);
    clear.click();
    expect(root.querySelector('.chosen-count')!.textContent).toBe('0 chosen');
    expect(clear.hidden).toBe(true);
    button('Previous 20').click();
    await until(() => root.querySelectorAll('.runs li').length === 20);
    expect([...root.querySelectorAll<HTMLInputElement>('.compare-pick')].some((b) => b.checked)).toBe(false);
    // "Compare with the baseline" goes the same way when the run is gone meanwhile.
    store.details.mockResolvedValueOnce(new Map());
    button('Compare with the baseline', root.querySelectorAll('.runs li')[0] as HTMLElement).click();
    await until(() => root.querySelector('.document [role="status"]')!.textContent === 'That run is no longer saved.');
    expect(root.querySelector('.comparison')!.textContent).toBe('');
  });

  it('R5.2-3: a late answer for a document opened earlier is not drawn over the one opened since, nor its late failure', async () => {
    const base = memoryHistory();
    const runs = base.runs;
    const store = spied(base);
    const a = await store.createDocument('Report');
    const b = await store.createDocument('Other');
    await store.addRun(runInput(buildResult(cap('no-alt'), buildTranscript(cap('no-alt')), 'a.pdf'), a.id, 'a'.repeat(64)));
    await store.addRun(runInput(buildResult(cap('basic'), buildTranscript(cap('basic')), 'b.pdf'), b.id, 'b'.repeat(64)));
    await card(store);
    let release!: () => void;
    const late = new Promise<void>((r) => (release = r));
    store.runs.mockImplementationOnce(async (id: string, page: number) => {
      await late;
      return runs(id, page);
    });
    openNamed('Report');
    openNamed('Other');
    await until(() => root.querySelector('.document h3')?.textContent === 'Other' && root.querySelectorAll('.runs li').length === 1);
    tick(root.querySelectorAll('.runs li')[0]);
    release();
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector('.document h3')!.textContent).toBe('Other');
    expect(root.querySelector('.chosen-count')!.textContent).toBe('1 chosen');
    // A late failure is dropped the same way.
    let fail!: () => void;
    const failing = new Promise<void>((r) => (fail = r));
    store.runs.mockImplementationOnce(async () => {
      await failing;
      throw new Error('network');
    });
    openNamed('Report');
    openNamed('Other');
    await until(() => root.querySelectorAll('.runs li').length === 1);
    fail();
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector('.document [role="alert"]')).toBeNull();
    expect(root.querySelector('.document h3')!.textContent).toBe('Other');
  });

  it('a baseline that is gone says so; another document drops the chosen runs', async () => {
    const store = await manyRuns(2);
    await store.createDocument('Other');
    await openDoc(store);
    await until(() => root.querySelectorAll('.runs li').length === 2);
    tick(root.querySelectorAll('.runs li')[0]);
    store.setBaseline.mockRejectedValueOnce(new (await import('../src/lib/history')).HistoryError('That run is no longer saved.'));
    button('Use this run as the baseline').click();
    await until(() => root.querySelector('.document [role="status"]')!.textContent === 'That run is no longer saved.');
    const docButtons = [...root.querySelectorAll('.documents button')] as HTMLButtonElement[];
    docButtons.find((b) => b.textContent === 'Other')!.click();
    await until(() => root.querySelector('.document h3')?.textContent === 'Other');
    docButtons.find((b) => b.textContent === 'Report')!.click();
    await until(() => root.querySelectorAll('.runs li').length === 2);
    expect(root.querySelector('.chosen-count')!.textContent).toBe('0 chosen');
  });
});

describe('a change of person (A signs out, B signs in): nothing of A\'s reaches B\'s view or B\'s next save', () => {
  it('B gets a store of their own, sees no document of A\'s, and B\'s save goes to B\'s store', async () => {
    const stores = new Map<string, ReturnType<typeof spied>>();
    const factory = vi.fn((u: User) => {
      if (!stores.has(u.id)) stores.set(u.id, spied());
      return stores.get(u.id)!;
    });
    const a = fakeAuth(annSession);
    mount(root, { client: a.client, api: fakeApi(capText('no-alt')), sleep: async () => {}, history: factory });
    await until(() => root.querySelector('input[type="file"]') !== null);
    choose();
    await until(() => root.querySelector('.save') !== null);
    fill("Ann's report");
    await until(() => /Saved to/.test(status() ?? ''));
    const det = root.querySelector('details.history') as HTMLDetailsElement;
    det.open = true;
    det.dispatchEvent(new Event('toggle'));
    await until(() => root.querySelector('.documents')?.textContent?.includes("Ann's report") === true);
    // Ann signs out: her result and its Save form go, and her documents.
    a.emit('SIGNED_OUT', null);
    await until(() => root.querySelector('.save') === null && root.querySelector('details.history') === null);
    expect(root.textContent).not.toContain("Ann's report");
    // Bob signs in on the same tab.
    a.emit('SIGNED_IN', bobSession);
    await until(() => root.querySelector('details.history') !== null && root.querySelector('input[type="file"]') !== null);
    const det2 = root.querySelector('details.history') as HTMLDetailsElement;
    det2.open = true;
    det2.dispatchEvent(new Event('toggle'));
    await until(() => root.querySelector('details.history')!.textContent!.includes(NO_DOCUMENTS));
    expect(root.textContent).not.toContain("Ann's report");
    choose();
    await until(() => root.querySelector('.save') !== null);
    fill("Bob's report");
    await until(() => /Saved to/.test(status() ?? ''));
    const annDump = (stores.get('u1') as unknown as { dump(): { documents: { name: string }[] } }).dump();
    const bobDump = (stores.get('u2') as unknown as { dump(): { documents: { name: string }[] } }).dump();
    expect(annDump.documents.map((d) => d.name)).toEqual(["Ann's report"]);
    expect(bobDump.documents.map((d) => d.name)).toEqual(["Bob's report"]);
    expect(factory.mock.calls.map(([u]) => u.id)).toEqual(['u1', 'u2']);
  });

  it('a save still running when the person changes writes nothing for anyone', async () => {
    let release!: () => void;
    const store = spied();
    store.findDocument.mockImplementation(() => new Promise((r) => (release = () => r(null))));
    const { auth } = await checked('basic', store);
    fill('Pending');
    await until(() => store.findDocument.mock.calls.length === 1);
    auth.emit('SIGNED_OUT', null);
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(store.createDocument).not.toHaveBeenCalled();
    expect(store.addRun).not.toHaveBeenCalled();
  });
});
