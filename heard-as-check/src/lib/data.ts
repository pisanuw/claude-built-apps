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

/** The three tables in the order "Delete all my data" empties them, with the words for each. */
export const DELETE_STEPS = [
  ['api_keys', 'API keys'],
  ['runs', 'saved runs'],
  ['documents', 'documents'],
] as const;
export type DeleteStep = (typeof DELETE_STEPS)[number][0];

/** "Delete all my data" stopped before a step because the person changed: `done` lists the tables already emptied. */
export class DeleteStopped extends HistoryError {
  override name = 'DeleteStopped';
  readonly done: DeleteStep[];
  constructor(done: DeleteStep[]) {
    super(DELETE_STOPPED);
    this.done = done;
  }
}

const listWords = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/**
 * The notice shown to the person the next time they are signed in on this tab (R6.2-2): what the stopped
 * delete removed and what it left, and the way forward.
 */
export function stoppedNotice(done: readonly string[]): string {
  const deleted = DELETE_STEPS.filter(([t]) => done.includes(t)).map(([, w]) => w);
  const kept = DELETE_STEPS.filter(([t]) => !done.includes(t)).map(([, w]) => w);
  const gone = deleted.length ? `Your ${listWords(deleted)} are deleted; your` : 'Nothing was deleted: your';
  return `Your last “Delete all my data” stopped when you signed out. ${gone} ${listWords(kept)} are still saved. Delete again below to finish.`;
}

/**
 * Where the page keeps a stopped delete's note until the person is next signed in on this tab: sessionStorage,
 * so the note survives the reload of a Google sign-in, and only the person's own id and the emptied tables'
 * names are kept. A blocked store keeps nothing, and the page works without it.
 */
export interface StoppedNotes {
  /** The note for this person, removed as it is read (it is shown once). */
  take(userId: string): DeleteStep[] | null;
  keep(userId: string, done: readonly DeleteStep[]): void;
}

const NOTE_KEY = (id: string) => `hac-delete-stopped:${id}`;

export function sessionNotes(storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = () => sessionStorage): StoppedNotes {
  return {
    take(userId) {
      try {
        const s = storage();
        const raw = s?.getItem(NOTE_KEY(userId)) ?? null;
        if (raw === null) return null;
        s?.removeItem(NOTE_KEY(userId));
        const got = JSON.parse(raw) as unknown;
        return Array.isArray(got) ? DELETE_STEPS.map(([t]) => t).filter((t) => got.includes(t)) : [];
      } catch {
        return null;
      }
    },
    keep(userId, done) {
      try {
        storage()?.setItem(NOTE_KEY(userId), JSON.stringify(done));
      } catch {
        /* a blocked store: the note is not kept */
      }
    },
  };
}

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
      const done: DeleteStep[] = [];
      for (const [table] of DELETE_STEPS) {
        if (!current()) throw new DeleteStopped(done);
        const { error } = await db.from(table).delete().eq('user_id', userId);
        if (error) throw refusal(error, DELETE_FAILED);
        done.push(table);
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

