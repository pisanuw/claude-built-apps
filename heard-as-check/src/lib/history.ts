/**
 * A person's documents and saved runs in the app's schema (AC-57 to AC-60),
 * the database half; src/core/history.ts is the pure half. Row level security
 * keeps every call to the signed-in person's rows. The store is made for one
 * person and every call also names them (`user_id`): supabase-js reads the
 * token when each request goes out, so after a change of person on the tab a
 * call of the last person's finds, changes and adds nothing of the next
 * person's (R6.1-1, DECISIONS.md D-139).
 *
 * A run is written with a plain insert, never an upsert (acceptance/m1.md,
 * D-23: a saved run is a record), and only when the person chooses "Save to
 * history". Lists are paged by 20 and no request carries more than 50 ids in
 * one `in` filter (AC-58). The transcript text is read only for a comparison
 * (AC-59), and only of the two runs compared. DECISIONS.md D-125.
 */
import { KEPT_RUNS, MAX_IN_IDS, MAX_TEXT_BYTES, PAGE_SIZE, textBytes, type DocumentRow, type RunInput, type RunRow, type SavedFault } from '../core/history';

/** The columns of a run a list reads: neither its owner, nor its faults (up to 200 kB) or transcript text, which only a comparison reads (R5.1-7). */
export const RUN_COLUMNS =
  'id,document_id,created_at,source,file_sha256,file_bytes,pages,pages_read,pdfjs_version,chromium_version,verapdf_profile,verapdf_version,verapdf_compliant,verdict,error_count,warning_count,quirk_count,transcript_sha256,transcript_lines,is_baseline';
export const DOCUMENT_COLUMNS = 'id,name,keep_text,created_at';

export interface Page<T> {
  rows: T[];
  /** Whether a further page exists. */
  more: boolean;
}

export interface HistoryStore {
  /** The person's documents, newest first, 20 at a time. */
  documents(page: number): Promise<Page<DocumentRow>>;
  /** Each listed document's latest run (at most 50 ids per request). */
  latestRuns(documentIds: string[]): Promise<Map<string, RunRow>>;
  /** A document's runs, newest first, 20 at a time, with the run saved before the page's last one (for "Transcript changed"). */
  runs(documentId: string, page: number): Promise<Page<RunRow> & { before: RunRow | null }>;
  /** A document of the person's by its exact name, or null. */
  findDocument(name: string): Promise<DocumentRow | null>;
  createDocument(name: string): Promise<DocumentRow>;
  addRun(run: RunInput): Promise<RunRow>;
  setBaseline(runId: string): Promise<void>;
  /** A document's baseline, wherever it is in the list (AC-59: "Compare with the baseline"). */
  baseline(documentId: string): Promise<RunRow | null>;
  /** The faults and the kept transcript text (null where none was kept) of the runs compared: at most 50 ids, two in practice. */
  details(runIds: string[]): Promise<Map<string, { faults: SavedFault[]; transcript: string | null }>>;
  /** "Keep transcript text" (AC-61): on, later saved runs keep their text; off, the database sets every run's text to null. */
  setKeepText(documentId: string, on: boolean): Promise<void>;
  renameDocument(documentId: string, name: string): Promise<DocumentRow>;
  /** Deletes a document and, by the cascade, its runs. */
  deleteDocument(documentId: string): Promise<void>;
}

/** The words the page shows when the database refuses (the caps of AC-9 say their own). */
export const HISTORY_FAILED = 'Could not load your documents. Try again.';
export const SAVE_FAILED = 'Could not save this run. Try again.';
export const RUN_GONE = 'That run is no longer saved.';
export const TEXT_TOO_LONG = 'This transcript is over 1 MB, so its text cannot be kept. The run is saved without it.';
export const NAME_TAKEN = 'You already have a document with that name.';
export const DOCUMENT_GONE = 'That document is no longer saved.';

export class HistoryError extends Error {
  override name = 'HistoryError';
}

/** An expired or refused session (AC-74): trying again cannot help, signing in again does. */
export const SIGN_IN_AGAIN = 'Your session has ended. Sign in again.';
/** PostgREST's answer to a token it no longer takes (401: PGRST301 to PGRST303, "JWT expired"). */
export const sessionEnded = (e: { code?: string; message?: string } | null | undefined): boolean =>
  !!e && (/^PGRST30[1-3]$/.test(e.code ?? '') || /\bJWT\b.*\b(expired|invalid)\b|\bjwt expired\b/i.test(e.message ?? ''));

/** Said when the database refused a run for its text (over 1 MB as it counts it): nothing was saved. */
export const TEXT_REFUSED = 'This run was not saved: its transcript is over 1 MB. Try again.';
/** The database refused the whole insert for its text (23514 on `transcript`): the save form sends it again without the text. */
export class TextRefused extends HistoryError {
  override name = 'TextRefused';
  constructor() {
    super(TEXT_REFUSED);
  }
}

export interface PgError {
  message: string;
  hint?: string | null;
  code?: string;
}

/** A database refusal as words for the person: a cap's own message (the 21st document), else the general one. */
export function refusal(e: PgError | null, general: string): HistoryError {
  if (sessionEnded(e)) return new HistoryError(SIGN_IN_AGAIN);
  if (e && (e.hint === 'documents-cap' || /up to 20 documents/.test(e.message))) return new HistoryError('You can keep up to 20 documents.');
  // A text over 1 MB (the column's check, AC-9): said plainly (AC-61).
  // The insert was refused as a whole, so the words say nothing was saved (Manager's M6 note 2); the form retries without the text.
  if (e && e.code === '23514' && /transcript/.test(e.message)) return new TextRefused();
  // set_baseline on a run that is gone (trimmed, or deleted in another tab): trying again cannot help (acceptance/m5.md, note 3).
  if (e && (e.hint === 'run-not-found' || e.code === 'P0002')) return new HistoryError(RUN_GONE);
  return new HistoryError(general);
}

/** The few calls of supabase-js this store uses, so a test can stand in for it. */
export interface Db {
  from(table: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ error: PgError | null }>;
}

export function supabaseHistory(db: Db, userId: string): HistoryStore {
  const mine = (q: any) => q.eq('user_id', userId); // eslint-disable-line @typescript-eslint/no-explicit-any
  const rows = async <T>(q: PromiseLike<{ data: T[] | null; error: PgError | null }>, general = HISTORY_FAILED): Promise<T[]> => {
    const { data, error } = await q;
    if (error) throw refusal(error, general);
    return data ?? [];
  };
  return {
    async documents(page) {
      const from = page * PAGE_SIZE;
      const got = await rows<DocumentRow>(mine(db.from('documents').select(DOCUMENT_COLUMNS)).order('created_at', { ascending: false }).range(from, from + PAGE_SIZE));
      return { rows: got.slice(0, PAGE_SIZE), more: got.length > PAGE_SIZE };
    },
    async latestRuns(ids) {
      const out = new Map<string, RunRow>();
      // One small request per document (a page holds at most 20); the `in` filter would bring every run of each.
      for (let k = 0; k < ids.length; k += MAX_IN_IDS) {
        const part = ids.slice(k, k + MAX_IN_IDS);
        const found = await Promise.all(part.map((id) => rows<RunRow>(mine(db.from('runs').select(RUN_COLUMNS)).eq('document_id', id).order('seq', { ascending: false }).limit(1))));
        found.forEach((r, i) => r[0] && out.set(part[i], r[0]));
      }
      return out;
    },
    async runs(documentId, page) {
      const from = page * PAGE_SIZE;
      // One row past the page: the run saved before the page's last one.
      const got = await rows<RunRow>(mine(db.from('runs').select(RUN_COLUMNS)).eq('document_id', documentId).order('seq', { ascending: false }).range(from, from + PAGE_SIZE));
      return { rows: got.slice(0, PAGE_SIZE), more: got.length > PAGE_SIZE, before: got[PAGE_SIZE] ?? null };
    },
    async findDocument(name) {
      const got = await rows<DocumentRow>(mine(db.from('documents').select(DOCUMENT_COLUMNS)).eq('name', name).limit(1), SAVE_FAILED);
      return got[0] ?? null;
    },
    async createDocument(name) {
      const { data, error } = await db.from('documents').insert({ name, user_id: userId }).select(DOCUMENT_COLUMNS).single();
      // Made meanwhile in another tab: the person's own document of that name is used.
      if (error?.code === '23505') {
        const got = await rows<DocumentRow>(mine(db.from('documents').select(DOCUMENT_COLUMNS)).eq('name', name).limit(1), SAVE_FAILED);
        if (got[0]) return got[0];
      }
      if (error) throw refusal(error, SAVE_FAILED);
      return data as DocumentRow;
    },
    async addRun(run) {
      const { data, error } = await db.from('runs').insert({ ...run, user_id: userId }).select(RUN_COLUMNS).single();
      if (error) throw refusal(error, SAVE_FAILED);
      return data as RunRow;
    },
    async setBaseline(runId) {
      const { error } = await db.rpc('set_baseline', { p_run_id: runId });
      if (error) throw refusal(error, 'Could not set the baseline. Try again.');
    },
    async baseline(documentId) {
      const got = await rows<RunRow>(mine(db.from('runs').select(RUN_COLUMNS)).eq('document_id', documentId).eq('is_baseline', true).limit(1));
      return got[0] ?? null;
    },
    async details(ids) {
      if (ids.length > MAX_IN_IDS) throw new HistoryError(HISTORY_FAILED);
      const got = await rows<{ id: string; faults: SavedFault[] | null; transcript: string | null }>(mine(db.from('runs').select('id,faults,transcript')).in('id', ids));
      return new Map(got.map((r) => [r.id, { faults: r.faults ?? [], transcript: r.transcript }]));
    },
    async setKeepText(documentId, on) {
      const { error } = await mine(db.from('documents').update({ keep_text: on })).eq('id', documentId);
      if (error) throw refusal(error, 'Could not change that setting. Try again.');
    },
    async renameDocument(documentId, name) {
      const { data, error } = await mine(db.from('documents').update({ name })).eq('id', documentId).select(DOCUMENT_COLUMNS).single();
      if (error?.code === '23505') throw new HistoryError(NAME_TAKEN);
      if (error?.code === 'PGRST116') throw new HistoryError(DOCUMENT_GONE);
      if (error) throw refusal(error, 'Could not rename the document. Try again.');
      return data as DocumentRow;
    },
    async deleteDocument(documentId) {
      const { error } = await mine(db.from('documents').delete()).eq('id', documentId);
      if (error) throw refusal(error, 'Could not delete the document. Try again.');
    },
  };
}

/**
 * The same store in memory, for `vite preview`, the Playwright walkthrough and
 * the tests: one person's rows, with the database's rules that the page relies
 * on (the 20-document cap, a document's first run is its baseline, one
 * baseline per document, at most 50 runs, newest first).
 */
export type MemoryHistory = HistoryStore & {
  dump(): { documents: DocumentRow[]; runs: (RunRow & { faults: SavedFault[]; transcript: string | null })[] };
  clear(): void;
};

export function memoryHistory(now: () => Date = () => new Date()): MemoryHistory {
  const docs: DocumentRow[] = [];
  const runs: (RunRow & { faults: SavedFault[]; seq: number; transcript: string | null })[] = [];
  let seq = 0;
  let clock = 0;
  const stamp = () => new Date(now().getTime() + clock++).toISOString();
  const uuid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `id-${++seq}-${Math.random().toString(16).slice(2)}`);
  // A list read, as the Data API's: no faults and no transcript text (R5.1-7).
  const strip = ({ seq: _s, transcript: _t, faults: _f, ...r }: RunRow & { seq: number; transcript: string | null }): RunRow => structuredClone(r);
  const ofDoc = (id: string) => runs.filter((r) => r.document_id === id).sort((a, b) => b.seq - a.seq);
  return {
    async documents(page) {
      const all = [...docs].reverse();
      return { rows: structuredClone(all.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE)), more: all.length > (page + 1) * PAGE_SIZE };
    },
    async latestRuns(ids) {
      if (ids.length > MAX_IN_IDS) throw new HistoryError(HISTORY_FAILED);
      const out = new Map<string, RunRow>();
      for (const id of ids) {
        const r = ofDoc(id)[0];
        if (r) out.set(id, strip(r));
      }
      return out;
    },
    async runs(documentId, page) {
      const all = ofDoc(documentId);
      const from = page * PAGE_SIZE;
      return { rows: all.slice(from, from + PAGE_SIZE).map(strip), more: all.length > from + PAGE_SIZE, before: all[from + PAGE_SIZE] ? strip(all[from + PAGE_SIZE]) : null };
    },
    async findDocument(name) {
      const d = docs.find((x) => x.name === name);
      return d ? structuredClone(d) : null;
    },
    async createDocument(name) {
      if (docs.length >= 20) throw new HistoryError('You can keep up to 20 documents.');
      const d = { id: uuid(), name, keep_text: false, created_at: stamp() };
      docs.push(d);
      return structuredClone(d);
    },
    async addRun(input) {
      const doc = docs.find((d) => d.id === input.document_id);
      if (!doc) throw new HistoryError(SAVE_FAILED);
      // The column's check, and the trigger that keeps text only when the document does (migration 0001).
      if (input.transcript && textBytes(input.transcript) > MAX_TEXT_BYTES) throw new TextRefused();
      const first = !runs.some((r) => r.document_id === input.document_id && r.is_baseline);
      const { transcript, ...rest } = structuredClone(input);
      const r = { ...rest, id: uuid(), created_at: stamp(), is_baseline: first, seq: ++seq, transcript: doc.keep_text ? (transcript ?? null) : null };
      runs.push(r);
      const mine = ofDoc(input.document_id);
      if (mine.length > 50) {
        const drop = [...mine].reverse().find((x) => !x.is_baseline);
        if (drop) runs.splice(runs.indexOf(drop), 1);
      }
      // Text only on the latest 5.
      ofDoc(input.document_id).slice(KEPT_RUNS).forEach((x) => (x.transcript = null));
      return strip(r);
    },
    async setBaseline(runId) {
      const r = runs.find((x) => x.id === runId);
      if (!r) throw new HistoryError(RUN_GONE);
      for (const x of runs) if (x.document_id === r.document_id) x.is_baseline = x.id === runId;
    },
    async baseline(documentId) {
      const r = ofDoc(documentId).find((x) => x.is_baseline);
      return r ? strip(r) : null;
    },
    async details(ids) {
      if (ids.length > MAX_IN_IDS) throw new HistoryError(HISTORY_FAILED);
      const out = new Map<string, { faults: SavedFault[]; transcript: string | null }>();
      for (const id of ids) {
        const r = runs.find((x) => x.id === id);
        if (r) out.set(id, { faults: structuredClone(r.faults ?? []), transcript: r.transcript });
      }
      return out;
    },
    async setKeepText(documentId, on) {
      const d = docs.find((x) => x.id === documentId);
      if (!d) return;
      d.keep_text = on;
      if (!on) for (const r of runs) if (r.document_id === documentId) r.transcript = null;
    },
    async renameDocument(documentId, name) {
      const d = docs.find((x) => x.id === documentId);
      if (!d) throw new HistoryError(DOCUMENT_GONE);
      if (docs.some((x) => x.name === name && x.id !== documentId)) throw new HistoryError(NAME_TAKEN);
      d.name = name;
      return structuredClone(d);
    },
    async deleteDocument(documentId) {
      const i = docs.findIndex((x) => x.id === documentId);
      if (i >= 0) docs.splice(i, 1);
      for (let k = runs.length - 1; k >= 0; k--) if (runs[k].document_id === documentId) runs.splice(k, 1);
    },
    dump() {
      return { documents: structuredClone(docs), runs: runs.map(({ seq: _s, ...r }) => structuredClone(r)) };
    },
    clear() {
      docs.splice(0);
      runs.splice(0);
    },
  };
}
