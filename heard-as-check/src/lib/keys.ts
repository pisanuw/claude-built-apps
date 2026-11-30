/**
 * API keys for CI (AC-65): made in the browser, shown once, and stored only
 * as their sha256 (the browser can write `key_hash` but never read it back:
 * migration 0001's column grants). The list shows label, the first 8
 * characters, created and last used; a key can be revoked, and a revoked key
 * deleted, since revoked keys count toward the 50 a person may hold
 * (acceptance/m1.md, D-25's condition for M6; D-136).
 *
 * A key is never put in a URL, an analytics event or a log line: it lives in
 * one variable until it is shown, and the page forgets it when the screen is
 * redrawn.
 */
import { sha256Hex } from './sha256';
import { SIGN_IN_AGAIN, sessionEnded } from './history';

/** `hac_` and 32 letters or digits (AC-65; `ci_key_owner` checks the same form). */
export const KEY_PATTERN = /^hac_[A-Za-z0-9]{32}$/;
export const MAX_ACTIVE_KEYS = 5;
export const MAX_LABEL = 80;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** A new key: 32 characters drawn evenly from 62 (bytes of 248 and above are drawn again, so none is likelier). */
export function newKey(random: (buf: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  let out = '';
  while (out.length < 32) {
    for (const b of random(new Uint8Array(48))) {
      if (b < 248 && out.length < 32) out += ALPHABET[b % 62];
    }
  }
  return `hac_${out}`;
}

export interface KeyRow {
  id: string;
  label: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

/** Every column the browser may read: never `key_hash`. */
export const KEY_COLUMNS = 'id,label,prefix,created_at,last_used_at,revoked_at';

export class KeyError extends Error {
  override name = 'KeyError';
}

export const KEYS_FAILED = 'Could not load your API keys. Try again.';
export const KEY_CREATE_FAILED = 'Could not create the key. Try again.';
export const KEYS_CAP = 'You can have up to 5 active API keys. Revoke one first.';
export const KEYS_TOTAL_CAP = 'You have 50 API keys, revoked ones included. Delete some revoked keys first.';

export interface KeysStore {
  list(): Promise<KeyRow[]>;
  /** Makes a key, stores its hash, and returns the key itself (shown once) with its row. */
  create(label: string): Promise<{ key: string; row: KeyRow }>;
  revoke(id: string): Promise<void>;
  /** Deletes a revoked key (an active one must be revoked first). */
  remove(id: string): Promise<void>;
}

interface PgError {
  message: string;
  hint?: string | null;
  code?: string;
}

/** A database refusal in words: the two caps say their own (AC-65, D-25). */
export function keyRefusal(e: PgError | null, general: string): KeyError {
  if (sessionEnded(e)) return new KeyError(SIGN_IN_AGAIN);
  if (e?.hint === 'keys-cap' || /up to 5 active/.test(e?.message ?? '')) return new KeyError(KEYS_CAP);
  if (e?.hint === 'keys-total-cap' || /50 API keys/.test(e?.message ?? '')) return new KeyError(KEYS_TOTAL_CAP);
  return new KeyError(general);
}

/** The label the person typed, or why it cannot be used. */
export function checkLabel(raw: string): { label: string } | { error: string } {
  const label = raw.replace(/\s+/g, ' ').trim();
  if (!label) return { error: 'Give the key a label, for example the repository it is for.' };
  if ([...label].length > MAX_LABEL) return { error: `A label has at most ${MAX_LABEL} characters.` };
  return { label };
}

/** The few calls of supabase-js this store uses. */
export interface KeysDb {
  from(table: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Said when the person changed on the tab while a key was being made: the key went to no one (R6.1-1). */
export const KEY_PERSON_CHANGED = 'You signed out while the key was being made. No key was made.';

/**
 * The person's keys. The store is made for one person and each call names
 * them (`user_id`), since supabase-js reads the token when a request goes out
 * (R6.1-1, D-139). The insert cannot name the owner (the column grant allows
 * label, prefix and key_hash only), so the row it returns is checked: a key
 * that landed with another person, who signed in on the tab meanwhile, is
 * revoked and deleted at once and never shown.
 */
export function supabaseKeys(db: KeysDb, userId: string, make: () => string = () => newKey()): KeysStore {
  return {
    async list() {
      const { data, error } = await db.from('api_keys').select(KEY_COLUMNS).eq('user_id', userId).order('created_at', { ascending: false }).limit(50);
      if (error) throw keyRefusal(error, KEYS_FAILED);
      return (data ?? []) as KeyRow[];
    },
    async create(label) {
      const key = make();
      const { data, error } = await db.from('api_keys').insert({ label, prefix: key.slice(0, 8), key_hash: await sha256Hex(key) }).select(`${KEY_COLUMNS},user_id`).single();
      if (error) throw keyRefusal(error, KEY_CREATE_FAILED);
      const { user_id: owner, ...row } = data as KeyRow & { user_id: string };
      if (owner !== userId) {
        // Whoever the token is now owns it; their own row, revoked and then deleted. Nobody holds the key itself.
        const revoked = await db.from('api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', row.id).eq('user_id', owner);
        const deleted = await db.from('api_keys').delete().eq('id', row.id).eq('user_id', owner);
        // Both refused: an active key may be left in that person's list, so the words do not say "No key was made" (R6.2-2).
        if (revoked?.error && deleted?.error) throw new KeyError(KEY_CREATE_FAILED);
        throw new KeyError(KEY_PERSON_CHANGED);
      }
      return { key, row };
    },
    async revoke(id) {
      const { error } = await db.from('api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', id).eq('user_id', userId).is('revoked_at', null);
      if (error) throw keyRefusal(error, 'Could not revoke the key. Try again.');
    },
    async remove(id) {
      const { error } = await db.from('api_keys').delete().eq('id', id).eq('user_id', userId).not('revoked_at', 'is', null);
      if (error) throw keyRefusal(error, 'Could not delete the key. Try again.');
    },
  };
}

/** The same store in memory (preview, tests), with the database's two caps. `hashes` is what the database would hold. */
export function memoryKeys(make: () => string = () => newKey(), now: () => Date = () => new Date()): KeysStore & { rows: KeyRow[]; hashes: Map<string, string>; clear(): void } {
  const rows: KeyRow[] = [];
  const hashes = new Map<string, string>();
  let n = 0;
  return {
    rows,
    hashes,
    clear() {
      rows.splice(0);
      hashes.clear();
    },
    async list() {
      return structuredClone([...rows].reverse());
    },
    async create(label) {
      if (rows.length >= 50) throw new KeyError(KEYS_TOTAL_CAP);
      if (rows.filter((r) => !r.revoked_at).length >= MAX_ACTIVE_KEYS) throw new KeyError(KEYS_CAP);
      const key = make();
      const row: KeyRow = { id: `key-${++n}`, label, prefix: key.slice(0, 8), created_at: new Date(now().getTime() + n).toISOString(), last_used_at: null, revoked_at: null };
      rows.push(row);
      hashes.set(row.id, await sha256Hex(key));
      return { key, row: structuredClone(row) };
    },
    async revoke(id) {
      const r = rows.find((x) => x.id === id);
      if (r && !r.revoked_at) r.revoked_at = now().toISOString();
    },
    async remove(id) {
      const i = rows.findIndex((x) => x.id === id && x.revoked_at);
      if (i >= 0) {
        hashes.delete(rows[i].id);
        rows.splice(i, 1);
      }
    },
  };
}
