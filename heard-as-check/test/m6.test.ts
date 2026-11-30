// @vitest-environment jsdom
/**
 * Milestone 6 on the page (AC-61 to AC-65) and the carried R5.3-2, R5.3-3:
 * "Keep transcript text", export and "Delete all my data", the change of
 * person for keys and data, "What we keep", and the API keys screen, with
 * the memory stores and recording fakes of supabase-js.
 */
import fs from 'node:fs';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkPayload } from '../src/core/payload';
import { buildResult } from '../src/core/report';
import { buildTranscript } from '../src/core/transcript';
import { MAX_TEXT_BYTES, runInput, transcriptBody, type RunRow } from '../src/core/history';
import type { AuthClient } from '../src/lib/auth';
import { memoryHistory, refusal, supabaseHistory, TEXT_REFUSED, TEXT_TOO_LONG, TextRefused, type Db, type HistoryStore } from '../src/lib/history';
import { KEY_COLUMNS, KEY_PATTERN, KEY_PERSON_CHANGED, KEYS_CAP, KEYS_TOTAL_CAP, keyRefusal, memoryKeys, newKey, supabaseKeys } from '../src/lib/keys';
import { DELETE_STOPPED, EXPORT_PAGE, memoryData, supabaseData } from '../src/lib/data';
import { sha256Hex } from '../src/lib/sha256';
import { mount } from '../src/ui/app';
import { dataCard, KEY_SHOWN_ONCE, keysCard, NO_KEYS, WHAT_WE_KEEP, WORKFLOW } from '../src/ui/account';
import { documentsCard, KEEP_TEXT_LABEL, NO_DOCUMENTS, saveForm } from '../src/ui/history';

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
const until = async (cond: () => boolean) => {
  for (let i = 0; i < 400 && !cond(); i++) await new Promise((r) => setTimeout(r, 0));
  expect(cond()).toBe(true);
};
const cap = (name: string) => checkPayload(JSON.parse(fs.readFileSync(`test/captures/${name}.json`, 'utf8')));
const resultOf = (name: string) => {
  const p = cap(name);
  return buildResult(p, buildTranscript(p), `${name}.pdf`);
};
const open = (d: Element | null) => {
  const det = d as HTMLDetailsElement;
  det.open = true;
  det.dispatchEvent(new Event('toggle'));
};
const submit = (form: Element | null) => form!.dispatchEvent(new Event('submit', { cancelable: true }));

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app') as HTMLElement;
});
afterEach(() => {
  document.body.innerHTML = '';
});

async function save(store: HistoryStore, name: string, r = resultOf('no-alt')) {
  const box = saveForm(document, r, { store });
  root.append(box);
  (box.querySelector('button') as HTMLButtonElement).click();
  (box.querySelector('input') as HTMLInputElement).value = name;
  submit(box.querySelector('form'));
  await until(() => /Saved to|Could not|You can keep|over 1 MB|not saved/.test(box.querySelector('[role="status"]')!.textContent ?? ''));
  const said = box.querySelector('[role="status"]')!.textContent;
  box.remove();
  return said;
}

describe('AC-61: "Keep transcript text"', () => {
  it('on: each saved run keeps its text, for the latest 5 runs at most; off: every run\'s text is null', async () => {
    const store = memoryHistory();
    const d = await store.createDocument('Report');
    await save(store, 'Report');
    expect(store.dump().runs[0].transcript).toBeNull();
    // The switch on the document's page.
    const card = documentsCard(document, store);
    root.append(card.el);
    open(card.el);
    await until(() => root.querySelector('.documents button') !== null);
    (root.querySelector('.documents button') as HTMLButtonElement).click();
    await until(() => root.querySelector('.document-settings') !== null);
    const sw = root.querySelector('.document-settings input[role="switch"]') as HTMLInputElement;
    expect(sw.closest('label')!.textContent!.trim()).toBe(KEEP_TEXT_LABEL);
    expect(sw.checked).toBe(false);
    sw.checked = true;
    sw.dispatchEvent(new Event('change'));
    await until(() => root.querySelector('.document-settings [role="status"]')!.textContent!.includes('kept from the next saved run'));
    expect(sw.getAttribute('aria-checked')).toBe('true');
    const r = resultOf('no-alt');
    for (let i = 0; i < 7; i++) await save(store, 'Report', r);
    const runs = store.dump().runs.filter((x) => x.document_id === d.id);
    expect(runs).toHaveLength(8);
    // The latest 5 keep the text, exactly the transcript the run's sha256 is of.
    expect(runs.slice(-5).every((x) => x.transcript === transcriptBody(r))).toBe(true);
    expect(runs.slice(0, 3).every((x) => x.transcript === null)).toBe(true);
    expect(await sha256Hex(runs.at(-1)!.transcript!)).toBe(runs.at(-1)!.transcript_sha256);
    sw.checked = false;
    sw.dispatchEvent(new Event('change'));
    await until(() => root.querySelector('.document-settings [role="status"]')!.textContent!.includes('is removed'));
    expect(store.dump().runs.every((x) => x.transcript === null)).toBe(true);
    // Another document is untouched by this one's switch (the nearest case).
    await store.createDocument('Other');
    await store.setKeepText((await store.findDocument('Other'))!.id, true);
    await save(store, 'Other', r);
    expect(store.dump().runs.at(-1)!.transcript).toBe(transcriptBody(r));
  });

  it('a text the database refuses (23514) is sent again without it, and the words are true; other refusals are not retried', async () => {
    const store = memoryHistory();
    const d = await store.createDocument('Edge');
    await store.setKeepText(d.id, true);
    const add = store.addRun.bind(store);
    const sent: (string | null | undefined)[] = [];
    store.addRun = async (run) => {
      sent.push(run.transcript);
      if (run.transcript !== undefined) throw new TextRefused();
      return add(run);
    };
    expect(await save(store, 'Edge')).toBe(`Saved to "Edge". ${TEXT_TOO_LONG}`);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toBeTypeOf('string');
    expect(sent[1]).toBeUndefined();
    expect(store.dump().runs).toHaveLength(1);
    expect(store.dump().runs[0].transcript).toBeNull();
    // Refused without any text to drop: said as it is, nothing sent again.
    sent.length = 0;
    await store.setKeepText(d.id, false);
    store.addRun = async (run) => {
      sent.push(run.transcript);
      throw new TextRefused();
    };
    expect(await save(store, 'Edge')).toBe(TEXT_REFUSED);
    expect(sent).toEqual([undefined]);
  });

  it('a text over 1 MB saves the run without it and says so; the 21st document is refused in plain words', async () => {
    const store = memoryHistory();
    const d = await store.createDocument('Big');
    await store.setKeepText(d.id, true);
    const r = resultOf('no-alt');
    const big = { ...r, transcript: { ...r.transcript, lines: Array.from({ length: 12_000 }, (_, i) => ({ n: i + 1, page: 1, text: 'x'.repeat(100) })) } };
    expect(new TextEncoder().encode(transcriptBody(big)).length).toBeGreaterThan(MAX_TEXT_BYTES);
    expect(await save(store, 'Big', big)).toBe(`Saved to "Big". ${TEXT_TOO_LONG}`);
    expect(store.dump().runs.at(-1)!.transcript).toBeNull();
    for (let i = 1; i < 20; i++) await store.createDocument(`D${i}`);
    expect(await save(store, 'The 21st')).toBe('You can keep up to 20 documents.');
    // The database's own words for both refusals (AC-9).
    // A 23514 refused the whole insert: its words say nothing was saved (Manager's M6 note 2).
    expect(refusal({ message: 'new row for relation "runs" violates check constraint "runs_transcript_check"', code: '23514' }, 'x').message).toBe(TEXT_REFUSED);
    expect(refusal({ message: 'You can keep up to 20 documents.', hint: 'documents-cap', code: 'P0001' }, 'x').message).toBe('You can keep up to 20 documents.');
    // Another check violation is not said as the text's.
    expect(refusal({ message: 'violates check constraint "runs_faults_check"', code: '23514' }, 'general').message).toBe('general');
  });

  it('the Data API calls: the switch, rename and delete on documents; a run inserted with its text', async () => {
    const calls: { table: string; op: string; args: unknown[] }[] = [];
    const chain = (table: string, result: { data?: unknown; error?: unknown } = { data: null, error: null }): unknown => {
      const q: Record<string, unknown> = {};
      for (const op of ['select', 'insert', 'update', 'delete', 'eq', 'in', 'order', 'range', 'limit', 'single', 'is', 'not']) {
        q[op] = (...args: unknown[]) => (calls.push({ table, op, args }), q);
      }
      q.then = (res: (v: unknown) => unknown) => res(result);
      return q;
    };
    let next: { data?: unknown; error?: unknown } = { data: null, error: null };
    const db: Db = { from: (t: string) => chain(t, next), rpc: async () => ({ error: null }) };
    const s = supabaseHistory(db, 'u1');
    await s.setKeepText('d1', true);
    // One statement, by the document and its owner: the trigger clears the kept text in the same one (R6.1-1).
    expect(calls).toEqual([
      { table: 'documents', op: 'update', args: [{ keep_text: true }] },
      { table: 'documents', op: 'eq', args: ['user_id', 'u1'] },
      { table: 'documents', op: 'eq', args: ['id', 'd1'] },
    ]);
    calls.length = 0;
    next = { data: { id: 'd1', name: 'New' }, error: null };
    expect(await s.renameDocument('d1', 'New')).toEqual({ id: 'd1', name: 'New' });
    expect(calls[0]).toEqual({ table: 'documents', op: 'update', args: [{ name: 'New' }] });
    next = { data: null, error: { message: 'dup', code: '23505' } };
    await expect(s.renameDocument('d1', 'Taken')).rejects.toThrow('You already have a document with that name.');
    next = { data: null, error: { message: 'none', code: 'PGRST116' } };
    await expect(s.renameDocument('d1', 'X')).rejects.toThrow('That document is no longer saved.');
    next = { data: null, error: null };
    calls.length = 0;
    await s.deleteDocument('d1');
    expect(calls.map((c) => [c.op, ...c.args])).toEqual([['delete'], ['eq', 'user_id', 'u1'], ['eq', 'id', 'd1']]);
    calls.length = 0;
    next = { data: { id: 'r' }, error: null };
    const run = { ...runInput(resultOf('basic'), 'd1', 'a'.repeat(64)), transcript: 'text' };
    await s.addRun(run);
    expect(calls[0]).toMatchObject({ table: 'runs', op: 'insert', args: [expect.objectContaining({ transcript: 'text', user_id: 'u1' })] });
    next = { data: null, error: { message: 'x' } };
    await expect(s.setKeepText('d1', false)).rejects.toThrow('Could not change that setting. Try again.');
    await expect(s.deleteDocument('d1')).rejects.toThrow('Could not delete the document. Try again.');
  });

  it('rename and delete on the document\'s page', async () => {
    const store = memoryHistory();
    await store.createDocument('Report');
    await store.createDocument('Taken');
    await save(store, 'Report');
    const card = documentsCard(document, store);
    root.append(card.el);
    open(card.el);
    await until(() => root.querySelectorAll('.documents button').length === 2);
    ([...root.querySelectorAll('.documents button')].find((b) => b.textContent === 'Report') as HTMLButtonElement).click();
    await until(() => root.querySelector('.document .rename') !== null);
    const input = root.querySelector('.document .rename input') as HTMLInputElement;
    input.value = 'Taken';
    submit(root.querySelector('.document .rename form'));
    await until(() => root.querySelector('.document-settings [role="status"]')!.textContent === 'You already have a document with that name.');
    input.value = '  ';
    submit(root.querySelector('.document .rename form'));
    expect(root.querySelector('.document-settings [role="status"]')!.textContent).toBe('Give the document a name.');
    input.value = 'Report v2';
    submit(root.querySelector('.document .rename form'));
    await until(() => root.querySelector('.document h3')?.textContent === 'Report v2');
    await until(() => [...root.querySelectorAll('.documents button')].some((b) => b.textContent === 'Report v2'));
    (root.querySelector('.document .delete-document button') as HTMLButtonElement).click();
    await until(() => root.querySelector('.document')!.textContent === 'The document and its runs are deleted.');
    expect(store.dump().documents.map((d) => d.name)).toEqual(['Taken']);
    expect(store.dump().runs).toEqual([]);
  });
});

describe('AC-62: "Export my data" and "Delete all my data"', () => {
  it('exports one JSON file with documents, runs and key labels and dates, never a key\'s hash or prefix', async () => {
    const h = memoryHistory();
    const k = memoryKeys();
    await save(h, 'Report');
    const made = await k.create('ci for repo');
    const files: { name: string; text: string }[] = [];
    const card = dataCard(document, memoryData(h, k), { download: (name, text) => files.push({ name, text }) });
    root.append(card);
    (card.querySelector('button') as HTMLButtonElement).click();
    await until(() => files.length === 1);
    expect(files[0].name).toBe('heard-as-check-data.json');
    const j = JSON.parse(files[0].text);
    expect(j).toMatchObject({ app: 'Heard-As Check', schema: 1, documents: [{ name: 'Report' }], apiKeys: [{ label: 'ci for repo', last_used_at: null, revoked_at: null }] });
    expect(j.runs).toHaveLength(1);
    expect(j.runs[0].faults.length).toBeGreaterThan(0);
    expect(Object.keys(j.apiKeys[0]).sort()).toEqual(['created_at', 'label', 'last_used_at', 'revoked_at']);
    expect(files[0].text).not.toContain(made.key);
    expect(files[0].text).not.toContain(k.hashes.get(made.row.id)!);
    expect(files[0].text).not.toContain('key_hash');
    expect(card.querySelector('[role="status"]')!.textContent).toBe('Exported 1 documents, 1 runs and 1 API keys to heard-as-check-data.json.');
  });

  it('deletes every row only after DELETE is typed; the account stays and the screens show their empty states', async () => {
    const a = fakeAuth({ access_token: 't', user: ann } as Session);
    const h = memoryHistory();
    const k = memoryKeys();
    await save(h, 'Report');
    await k.create('ci');
    mount(root, { client: a.client, api: null, history: () => h, keys: () => k, data: () => memoryData(h, k) });
    await until(() => root.querySelector('details.data') !== null);
    open(root.querySelector('details.history'));
    open(root.querySelector('details.keys'));
    await until(() => root.querySelector('.documents') !== null && root.querySelector('ul.keys') !== null);
    const form = root.querySelector('form.delete-all')!;
    (form.querySelector('input') as HTMLInputElement).value = 'delete';
    submit(form);
    expect(root.querySelector('details.data [role="status"]')!.textContent).toBe('Type DELETE in capitals to confirm.');
    expect(h.dump().documents).toHaveLength(1);
    (form.querySelector('input') as HTMLInputElement).value = 'DELETE';
    submit(form);
    await until(() => root.querySelector('details.data [role="status"]')!.textContent === 'All your documents, runs and API keys are deleted. Your account stays.');
    expect(h.dump()).toEqual({ documents: [], runs: [] });
    expect(k.rows).toEqual([]);
    await until(() => root.querySelector('details.history')!.textContent!.includes(NO_DOCUMENTS));
    await until(() => root.querySelector('details.keys .key-list')!.textContent === NO_KEYS);
    // The person is still signed in: the sign-out was never called.
    expect((a.client.auth.signOut as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
  });

  it('the Data API calls: runs read 50 at a time after the last seq, with their text; every read and delete names the person', async () => {
    const calls: string[] = [];
    let runPages = 0;
    const db = {
      from: (table: string) => {
        const q: Record<string, unknown> = {};
        let op = '';
        for (const o of ['select', 'delete', 'order', 'limit', 'gt', 'eq']) q[o] = (...args: unknown[]) => ((op ||= o), calls.push(`${table}.${o}(${JSON.stringify(args)})`), q);
        q.then = (res: (v: unknown) => unknown) => {
          if (table === 'runs' && op === 'select') {
            runPages++;
            const base = runPages === 1 ? 0 : 100;
            return res({ data: Array.from({ length: runPages === 1 ? EXPORT_PAGE : 3 }, (_, i) => ({ id: `r${base + i}`, seq: base + i + 1 })), error: null });
          }
          return res({ data: [], error: null });
        };
        return q;
      },
    };
    const file = await supabaseData(db, 'u1').exportAll();
    expect(file.runs).toHaveLength(EXPORT_PAGE + 3);
    // Keyset pages (R6.1-7): the first from the start, the next after the first's last seq.
    expect(calls.filter((c) => c.startsWith('runs.gt'))).toEqual([`runs.gt(["seq",${EXPORT_PAGE}])`]);
    expect(calls.filter((c) => c.startsWith('runs.limit'))).toEqual([`runs.limit([${EXPORT_PAGE}])`, `runs.limit([${EXPORT_PAGE}])`]);
    expect(calls.find((c) => c.startsWith('runs.select'))).toContain('transcript');
    // The keys: label and dates only.
    expect(calls).toContain('api_keys.select(["label,created_at,last_used_at,revoked_at"])');
    for (const t of ['documents', 'runs', 'api_keys']) expect(calls).toContain(`${t}.eq(["user_id","u1"])`);
    calls.length = 0;
    await supabaseData(db, 'u1').deleteAll();
    expect(calls).toEqual(['api_keys.delete([])', 'api_keys.eq(["user_id","u1"])', 'runs.delete([])', 'runs.eq(["user_id","u1"])', 'documents.delete([])', 'documents.eq(["user_id","u1"])']);
    const failing = { from: () => ({ delete: () => ({ eq: () => Promise.resolve({ error: { message: 'x' } }) }) }) };
    await expect(supabaseData(failing, 'u1').deleteAll()).rejects.toThrow('Could not delete your data. Try again.');
  });

  // The Reviewer's probe (R6.1-1), kept as a test: the first delete goes out as Ann; she signs out and Bob signs in on the tab while it is on the way.
  async function deleteAllWhilePersonChanges(current?: (person: string) => boolean) {
    let person = 'ann';
    const rows: Record<string, { user: string }[]> = {
      api_keys: [{ user: 'ann' }, { user: 'bob' }],
      runs: [{ user: 'ann' }, { user: 'bob' }],
      documents: [{ user: 'ann' }, { user: 'bob' }],
    };
    const sent: string[] = [];
    let releaseFirst: () => void = () => {};
    const first = new Promise<void>((r) => (releaseFirst = r));
    const db = {
      from(table: string) {
        const filters: string[] = [];
        const q = {
          delete: () => q,
          not: (col: string, op: string, v: unknown) => (filters.push(`${col} ${op} not ${String(v)}`), q),
          eq: (col: string, v: unknown) => (filters.push(`${col} = ${String(v)}`), q),
          then(res: (v: { error: null }) => unknown) {
            // The token is the one signed in when the request goes out (supabase-js reads it per request).
            const as = person;
            sent.push(`${table} as ${as} [${filters.join(', ')}]`);
            const go = () => {
              // Row level security: only the token's own rows, and the filters.
              const byUser = filters.find((f) => f.startsWith('user_id = '))?.slice('user_id = '.length);
              rows[table] = rows[table].filter((r) => !(r.user === as && (byUser === undefined || r.user === byUser)));
              res({ error: null });
            };
            if (table === 'api_keys') void first.then(go);
            else go();
          },
        };
        return q;
      },
    };
    const done = supabaseData(db, 'ann').deleteAll(current && (() => current(person)));
    await new Promise((r) => setTimeout(r, 0));
    person = 'bob';
    releaseFirst();
    const outcome = await done.then(() => 'done', (e: Error) => e.message);
    return { rows, sent, outcome };
  }

  it('R6.1-1: a change of person during "Delete all my data" deletes nothing of the next person\'s', async () => {
    // Even with no check between the steps, the filter names Ann: Bob's token deletes none of his rows.
    const blind = await deleteAllWhilePersonChanges();
    for (const t of ['api_keys', 'runs', 'documents']) expect(blind.rows[t].some((r) => r.user === 'bob')).toBe(true);
    expect(blind.sent.every((x) => x.endsWith('[user_id = ann]'))).toBe(true);
    // As the page runs it: the change of person is seen before the second step, which is never sent.
    const page = await deleteAllWhilePersonChanges((p) => p === 'ann');
    expect(page.sent).toEqual(['api_keys as ann [user_id = ann]']);
    expect(page.outcome).toBe(DELETE_STOPPED);
    expect(page.rows).toEqual({ api_keys: [{ user: 'bob' }], runs: [{ user: 'ann' }, { user: 'bob' }], documents: [{ user: 'ann' }, { user: 'bob' }] });
  });

});

describe('AC-63: a change of person on the same tab', () => {
  it('B sees no document, run or key label of A\'s, and B\'s key and data calls go to B\'s stores', async () => {
    const stores = new Map<string, { h: ReturnType<typeof memoryHistory>; k: ReturnType<typeof memoryKeys> }>();
    const of = (u: User) => {
      if (!stores.has(u.id)) stores.set(u.id, { h: memoryHistory(), k: memoryKeys() });
      return stores.get(u.id)!;
    };
    const a = fakeAuth({ access_token: 'tok-ann', user: ann } as Session);
    await of(ann).h.createDocument("Ann's report");
    await of(ann).k.create("Ann's repo key");
    mount(root, { client: a.client, api: null, history: (u) => of(u).h, keys: (u) => of(u).k, data: (u) => memoryData(of(u).h, of(u).k) });
    await until(() => root.querySelector('details.keys') !== null);
    open(root.querySelector('details.history'));
    open(root.querySelector('details.keys'));
    await until(() => root.textContent!.includes("Ann's report") && root.textContent!.includes("Ann's repo key"));
    a.emit('SIGNED_OUT', null);
    await until(() => root.querySelector('details.keys') === null);
    expect(root.textContent).not.toContain("Ann's");
    a.emit('SIGNED_IN', { access_token: 'tok-bob', user: bob } as Session);
    await until(() => root.querySelector('details.keys') !== null);
    open(root.querySelector('details.history'));
    open(root.querySelector('details.keys'));
    await until(() => root.querySelector('details.history')!.textContent!.includes(NO_DOCUMENTS) && root.querySelector('.key-list')!.textContent === NO_KEYS);
    expect(root.textContent).not.toContain("Ann's");
    // Bob's new key goes to Bob's store only.
    (root.querySelector('.key-form input') as HTMLInputElement).value = "Bob's key";
    submit(root.querySelector('.key-form'));
    await until(() => root.querySelector('.new-key input') !== null);
    expect(of(bob).k.rows.map((r) => r.label)).toEqual(["Bob's key"]);
    expect(of(ann).k.rows.map((r) => r.label)).toEqual(["Ann's repo key"]);
  });

  it('a key list that answers after the person has left draws nothing for the next', async () => {
    let release: (() => void) | null = null;
    const slow = memoryKeys();
    await slow.create("Ann's late key");
    const list = slow.list.bind(slow);
    slow.list = () => new Promise((r) => (release = () => r(list())));
    let here = true;
    const view = keysCard(document, slow, () => here);
    root.append(view.el);
    open(view.el);
    here = false;
    release!();
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    expect(root.textContent).not.toContain("Ann's late key");
  });
});

describe('AC-64: "What we keep"', () => {
  it('says each thing the criterion names, for visitors too', () => {
    mount(root, { client: null });
    const text = root.querySelector('details.what-we-keep')!.textContent!;
    for (const s of [
      'processed on a HintWise server at Render in Oregon, US, and deleted when the check ends',
      'stays in memory at most 10 minutes',
      'Nothing is saved unless you press Save',
      'the file’s sha256 and size',
      'the pdf.js, Chromium and veraPDF versions',
      'the transcript’s sha256 and line count',
      'at most 60 characters',
      'It holds no file and no transcript text',
      '“Keep transcript text”',
      'CI runs are always saved, because the baseline needs them',
      'stored in Supabase, US East',
      '“Export my data”',
      '“Delete all my data”',
      'Do not upload files that hold student records or other personal data you are not allowed to share.',
    ])
      expect(text, s).toContain(s);
    expect(WHAT_WE_KEEP.length).toBe(9);
  });
});

describe('AC-65: API keys', () => {
  it('a key is hac_ and 32 letters or digits, drawn evenly, and never the same twice', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const k = newKey();
      expect(k).toMatch(KEY_PATTERN);
      seen.add(k);
    }
    expect(seen.size).toBe(200);
    // Bytes of 248 and above are drawn again, so a stream of 255 never decides a character.
    let calls = 0;
    const k = newKey((b) => (b.fill(calls++ === 0 ? 255 : 0), b));
    expect(k).toBe(`hac_${'A'.repeat(32)}`);
    expect(calls).toBe(2);
  });

  it('shown once on creation; the list has label, first 8 characters, created and last used; revoke, then delete the revoked key', async () => {
    const k = memoryKeys();
    const view = keysCard(document, k);
    root.append(view.el);
    open(view.el);
    await until(() => root.querySelector('.key-list')!.textContent === NO_KEYS);
    submit(root.querySelector('.key-form'));
    expect(root.querySelector('details.keys > div > [role="status"]')!.textContent).toMatch(/^Give the key a label/);
    (root.querySelector('.key-form input') as HTMLInputElement).value = 'my-repo';
    submit(root.querySelector('.key-form'));
    await until(() => root.querySelector('.new-key input') !== null && root.querySelector('ul.keys') !== null);
    const key = (root.querySelector('.new-key input') as HTMLInputElement).value;
    expect(key).toMatch(KEY_PATTERN);
    expect(root.querySelector('.new-key')!.textContent).toContain(KEY_SHOWN_ONCE);
    // Only its sha256 is stored.
    expect(k.hashes.get(k.rows[0].id)).toBe(await sha256Hex(key));
    expect(JSON.stringify(k.rows)).not.toContain(key);
    const li = root.querySelector('ul.keys li')!;
    expect(li.textContent).toContain(`my-repo: ${key.slice(0, 8)}…`);
    expect(li.textContent).toMatch(/Created \d{4}-\d\d-\d\d \d\d:\d\d UTC; last used never\./);
    // The key is shown in one place only, and goes when it is put away.
    expect(document.body.innerHTML.split(key.slice(4)).length - 1).toBe(0);
    expect((root.querySelector('.new-key input') as HTMLInputElement).value).toBe(key);
    ([...root.querySelectorAll('.new-key button')].find((b) => b.textContent === 'I have copied it') as HTMLButtonElement).click();
    expect(root.querySelector('.new-key')!.childElementCount).toBe(0);
    // Revoke, then delete.
    (li.querySelector('button') as HTMLButtonElement).click();
    await until(() => root.querySelector('ul.keys li')?.textContent?.includes('revoked') === true);
    expect(root.querySelector('ul.keys li button')!.textContent).toBe('Delete the revoked key my-repo');
    (root.querySelector('ul.keys li button') as HTMLButtonElement).click();
    await until(() => root.querySelector('.key-list')!.textContent === NO_KEYS);
    expect(k.rows).toEqual([]);
  });

  it('at most 5 active keys, and 50 in all, in plain words', async () => {
    const k = memoryKeys();
    for (let i = 0; i < 5; i++) await k.create(`k${i}`);
    await expect(k.create('sixth')).rejects.toThrow(KEYS_CAP);
    await k.revoke(k.rows[0].id);
    await expect(k.create('sixth')).resolves.toMatchObject({ row: { label: 'sixth' } });
    expect(keyRefusal({ message: 'You can have up to 5 active API keys.', hint: 'keys-cap' }, 'x').message).toBe(KEYS_CAP);
    expect(keyRefusal({ message: 'You have 50 API keys, revoked ones included. Delete some revoked keys first.', hint: 'keys-total-cap' }, 'x').message).toBe(KEYS_TOTAL_CAP);
    expect(keyRefusal({ message: 'other' }, 'general').message).toBe('general');
    const many = memoryKeys();
    for (let i = 0; i < 50; i++) {
      await many.create(`k${i}`);
      await many.revoke(many.rows[i].id);
    }
    await expect(many.create('51st')).rejects.toThrow(KEYS_TOTAL_CAP);
    // The screen offers what the message asks for: a revoked key can be deleted (D-25's condition).
    await many.remove(many.rows[0].id);
    await expect(many.create('51st')).resolves.toBeTruthy();
    // An active key cannot be deleted without revoking it first.
    await many.remove(many.rows.at(-1)!.id);
    expect(many.rows.at(-1)!.label).toBe('51st');
  });

  it('the Data API: the key in no URL, only its hash and first 8 characters inserted, key_hash never read', async () => {
    const calls: { op: string; args: unknown[] }[] = [];
    let result: { data: unknown; error: unknown } = { data: { id: 'k1', label: 'l', prefix: 'hac_AAAA', user_id: 'u1' }, error: null };
    const db = {
      from: (table: string) => {
        expect(table).toBe('api_keys');
        const q: Record<string, unknown> = {};
        for (const o of ['select', 'insert', 'update', 'delete', 'eq', 'is', 'not', 'order', 'limit', 'single']) q[o] = (...args: unknown[]) => (calls.push({ op: o, args }), q);
        q.then = (res: (v: unknown) => unknown) => res(result);
        return q;
      },
    };
    const key = `hac_${'Z9'.repeat(16)}`;
    const s = supabaseKeys(db, 'u1', () => key);
    const made = await s.create('label');
    expect(made.key).toBe(key);
    expect(made.row).toEqual({ id: 'k1', label: 'l', prefix: 'hac_AAAA' });
    expect(calls[0]).toEqual({ op: 'insert', args: [{ label: 'label', prefix: 'hac_Z9Z9', key_hash: await sha256Hex(key) }] });
    expect(calls[1]).toEqual({ op: 'select', args: [`${KEY_COLUMNS},user_id`] });
    expect(KEY_COLUMNS).not.toContain('key_hash');
    expect(JSON.stringify(calls)).not.toContain(key);
    calls.length = 0;
    result = { data: [], error: null };
    await s.list();
    await s.revoke('k1');
    await s.remove('k1');
    expect(calls.map((c) => c.op)).toEqual(['select', 'eq', 'order', 'limit', 'update', 'eq', 'eq', 'is', 'delete', 'eq', 'eq', 'not']);
    expect(calls.filter((c) => c.op === 'eq' && c.args[0] === 'user_id')).toHaveLength(3);
    // R6.1-1: a key that landed with the next person (signed in on the tab meanwhile) is revoked, deleted and never shown.
    calls.length = 0;
    result = { data: { id: 'k2', label: 'l', prefix: 'hac_Z9Z9', user_id: 'u2' }, error: null };
    await expect(s.create('label')).rejects.toThrow(KEY_PERSON_CHANGED);
    expect(calls.slice(3).map((c) => [c.op, ...c.args.slice(0, 2)])).toEqual([
      ['update', expect.objectContaining({ revoked_at: expect.any(String) })],
      ['eq', 'id', 'k2'],
      ['eq', 'user_id', 'u2'],
      ['delete'],
      ['eq', 'id', 'k2'],
      ['eq', 'user_id', 'u2'],
    ]);
    result = { data: null, error: { message: 'You can have up to 5 active API keys.', hint: 'keys-cap' } };
    await expect(s.create('x')).rejects.toThrow(KEYS_CAP);
    result = { data: null, error: { message: 'boom' } };
    await expect(s.list()).rejects.toThrow('Could not load your API keys. Try again.');
  });

  it('the screen has the script\'s link and the sample workflow to copy (AC-68, AC-69)', async () => {
    const view = keysCard(document, memoryKeys());
    root.append(view.el);
    expect(root.querySelector('a[href="ci/heard-as-check-ci.mjs"]')).not.toBeNull();
    expect(root.querySelector('a[href="ci/heard-as-check.yml"]')).not.toBeNull();
    expect(root.querySelector('pre.workflow')!.textContent).toBe(WORKFLOW);
    expect(WORKFLOW).toBe(fs.readFileSync('public/ci/heard-as-check.yml', 'utf8'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => undefined) }, configurable: true });
    ([...root.querySelectorAll('button')].find((b) => b.textContent === 'Copy workflow') as HTMLButtonElement).click();
    await until(() => root.querySelector('.ci-howto [role="status"]')!.textContent === 'Copied.');
  });
});

describe('R5.3-2 and R5.3-3: the comparison on the document page', () => {
  async function page(store: HistoryStore) {
    const card = documentsCard(document, store);
    root.append(card.el);
    open(card.el);
    await until(() => root.querySelector('.documents button') !== null);
    (root.querySelector('.documents button') as HTMLButtonElement).click();
    await until(() => root.querySelector('.runs') !== null);
  }

  it('R5.3-2: "Clear chosen runs" moves focus to the Compare button and says so', async () => {
    const store = memoryHistory();
    for (let i = 0; i < 2; i++) await save(store, 'Report');
    await page(store);
    const box = root.querySelector('.compare-pick') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    const clear = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Clear chosen runs') as HTMLButtonElement;
    clear.focus();
    clear.click();
    expect(clear.hidden).toBe(true);
    expect(document.activeElement?.textContent).toBe('Compare the two chosen runs');
    expect(root.querySelector('.document [role="status"]')!.textContent).toBe('No runs are chosen.');
  });

  it('R5.3-3: a late earlier comparison does not replace the later one, and one asked before a page change is dropped', async () => {
    const store = memoryHistory();
    await save(store, 'Report', resultOf('basic'));
    await save(store, 'Report', resultOf('no-alt'));
    await save(store, 'Report', resultOf('basic'));
    const held: (() => void)[] = [];
    const details = store.details.bind(store);
    store.details = (ids) => new Promise((r) => held.push(() => r(details(ids))));
    await page(store);
    const withBase = [...root.querySelectorAll('button')].filter((b) => b.textContent === 'Compare with the baseline') as HTMLButtonElement[];
    expect(withBase).toHaveLength(2);
    // First the two basic runs, chosen and compared; then the middle one (no-alt) with the baseline, the later one asked for.
    const boxes = [...root.querySelectorAll('.compare-pick')] as HTMLInputElement[];
    for (const b of [boxes[0], boxes[2]]) {
      b.checked = true;
      b.dispatchEvent(new Event('change'));
    }
    ([...root.querySelectorAll('button')].find((b) => b.textContent === 'Compare the two chosen runs') as HTMLButtonElement).click();
    await until(() => held.length === 1);
    withBase[1].click();
    await until(() => held.length === 2);
    held[1]();
    await until(() => root.querySelector('.comparison h5') !== null);
    const later = root.querySelector('.comparison')!.textContent;
    expect(later).toContain('New (1)');
    held[0]();
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector('.comparison')!.textContent).toBe(later);
    // A comparison asked, then the document opened again (a page change): its answer is dropped.
    held.length = 0;
    withBase[0].click();
    await until(() => held.length === 1);
    (root.querySelector('.documents button') as HTMLButtonElement).click();
    await until(() => root.querySelector('.runs') !== null && root.querySelector('.comparison')!.childElementCount === 0);
    held[0]();
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector('.comparison')!.childElementCount).toBe(0);
  });
});

// RunRow is used by the helpers' types.
export type { RunRow };
