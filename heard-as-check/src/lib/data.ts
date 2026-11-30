/**
 * "Export my data" and "Delete all my data" (AC-62). The export is one JSON
 * file with the person's documents, their runs (every column the person may
 * read, kept text included) and their API keys' labels and dates, never a
 * key's hash (the browser cannot read it) nor its prefix. "Delete all my
 * data" deletes every row of the person's in the app's three tables; the
 * account stays (its deletion is the template's "Delete my account").
 * Row level security keeps every call to the signed-in person's rows; the
 * store is also made for one person and every read and delete names them
 * (`user_id`), because supabase-js reads the token when each request goes
 * out: after a change of person on the tab, the last person's "Delete all my
 * data" deletes nothing of the next person's, and stops at the next step
 * (R6.1-1, DECISIONS.md D-139).
 */
import type { DocumentRow, RunRow, SavedFault } from '../core/history';
import { HistoryError, refusal, type MemoryHistory } from './history';
import type { KeyRow, KeysStore } from './keys';

export const EXPORT_FAILED = 'Could not export your data. Try again.';
export const DELETE_FAILED = 'Could not delete your data. Try again.';
export const EXPORT_NAME = 'heard-as-check-data.json';

export interface ExportFile {
  app: 'Heard-As Check';
  schema: 1;
  exportedAt: string;
  documents: DocumentRow[];
  runs: (RunRow & { seq?: number; faults: SavedFault[]; transcript: string | null })[];
  apiKeys: { label: string; created_at: string; last_used_at: string | null; revoked_at: string | null }[];
}

export interface DataStore {
  exportAll(): Promise<ExportFile>;
  /** Deletes the person's rows, table by table; stops with an error before a step once `current()` is false. */
  deleteAll(current?: () => boolean): Promise<void>;
}

/** Said when "Delete all my data" stopped because the person changed on the tab. */
export const DELETE_STOPPED = 'You signed out before your data was all deleted. Sign in again and delete it again.';

/** The run columns an export reads: the list's, with the faults, the kept text and the order (`seq`). */
export const EXPORT_RUN_COLUMNS =
  'id,seq,document_id,created_at,source,file_sha256,file_bytes,pages,pages_read,pdfjs_version,chromium_version,verapdf_profile,verapdf_version,verapdf_compliant,verdict,error_count,warning_count,quirk_count,transcript_sha256,transcript_lines,transcript,faults,is_baseline';
/** Runs are read 50 at a time (each holds up to 200 kB of faults and 1 MB of text), each page after the last one's `seq` (R6.1-7). */
export const EXPORT_PAGE = 50;

const keyDates = (k: KeyRow) => ({ label: k.label, created_at: k.created_at, last_used_at: k.last_used_at, revoked_at: k.revoked_at });

export interface DataDb {
  from(table: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export function supabaseData(db: DataDb, userId: string, now: () => Date = () => new Date()): DataStore {
  const read = async <T>(q: PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> => {
    const { data, error } = await q;
    if (error) throw refusal(error, EXPORT_FAILED);
    return data ?? [];
  };
  return {
    async exportAll() {
      const documents = await read<DocumentRow>(db.from('documents').select('id,name,keep_text,created_at').eq('user_id', userId).order('created_at', { ascending: true }));
      const runs: ExportFile['runs'] = [];
      // Keyset pages: a run saved or trimmed meanwhile moves no other run between pages.
      for (let last: number | null = null; ; ) {
        let q = db.from('runs').select(EXPORT_RUN_COLUMNS).eq('user_id', userId);
        if (last !== null) q = q.gt('seq', last);
        const got = await read<ExportFile['runs'][number]>(q.order('seq', { ascending: true }).limit(EXPORT_PAGE));
        runs.push(...got);
        if (got.length < EXPORT_PAGE) break;
        last = got[got.length - 1].seq ?? null;
        if (last === null) break;
      }
      const keys = await read<KeyRow>(db.from('api_keys').select('label,created_at,last_used_at,revoked_at').eq('user_id', userId).order('created_at', { ascending: true }));
      return { app: 'Heard-As Check', schema: 1, exportedAt: now().toISOString(), documents, runs, apiKeys: keys.map(keyDates) };
    },
    async deleteAll(current = () => true) {
      // PostgREST deletes only with a filter: the person's own rows, by name, on top of row level security.
      for (const table of ['api_keys', 'runs', 'documents']) {
        if (!current()) throw new HistoryError(DELETE_STOPPED);
        const { error } = await db.from(table).delete().eq('user_id', userId);
        if (error) throw refusal(error, DELETE_FAILED);
      }
    },
  };
}

/** The same in memory, over the memory stores (preview, tests). */
export function memoryData(history: MemoryHistory, keys: KeysStore & { rows: KeyRow[]; clear(): void }, now: () => Date = () => new Date()): DataStore {
  return {
    async exportAll() {
      const d = history.dump();
      return { app: 'Heard-As Check', schema: 1, exportedAt: now().toISOString(), documents: d.documents, runs: d.runs, apiKeys: keys.rows.map(keyDates) };
    },
    async deleteAll() {
      history.clear();
      keys.clear();
    },
  };
}

