// Replies with the person's own key (AC-21, AC-22, AC-24): the key is kept in this browser and sent only to
// api.anthropic.com, by the Anthropic browser library, which is loaded with import() the first time this path is used,
// so no other visit downloads it (the template's llm.ts pattern; shared knowledge, 2026-12-23).
import type * as Sdk from '@anthropic-ai/sdk';
import { readReplies, requestBody, type ReplyInput } from './replies';

/** The platform's name for the own key in localStorage (docs/platform.md section 3; the template's BYOK_KEY). */
export const KEY_STORAGE = 'hintwise.anthropicKey';

/** This browser's localStorage, or a store that lives in memory when the browser refuses it (a key is then kept only
 * until the page closes, and "Keep my key" still works for this visit). */
export function browserStorage(win: { localStorage: Storage }): Storage {
  try {
    const s = win.localStorage;
    if (s) return s;
  } catch {
    // Access denied (blocked site data): fall through.
  }
  const map = new Map<string, string>();
  const memory: Storage = {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  };
  inMemory.add(memory);
  return memory;
}

const inMemory = new WeakSet<Storage>();
/** True for the store `browserStorage()` makes when the browser refuses its own: it lasts for this visit only. */
export const isMemoryStorage = (s: Storage): boolean => inMemory.has(s);

/** One character that may come around a pasted key: a quote, a space or a zero-width character. */
const AROUND_KEY = /["'`‘’“”«»\s\u200b-\u200d\u2060\ufeff]/;

/**
 * A pasted key as it is sent: spaces and quotes around it taken off (a key copied from a document or a chat often has
 * them), or null when what is left is empty or has a character no key has (anything but printable ASCII), which an
 * HTTP header cannot carry, so no request would be made (R2.1-4).
 */
export function cleanKey(typed: string): string | null {
  // Zero-width characters at either end (a copy from a chat or a document) go too (review round 2's note). Walked from
  // each end one character at a time, so the time grows with the length only: an end-anchored pattern was quadratic in
  // a long run of spaces inside the value (review-m2-r3's note; D-54).
  let a = 0;
  let b = typed.length;
  while (a < b && AROUND_KEY.test(typed[a])) a++;
  while (b > a && AROUND_KEY.test(typed[b - 1])) b--;
  const key = typed.slice(a, b);
  return key && /^[\x21-\x7e]+$/.test(key) ? key : null;
}

/** The key field takes at most this many characters (an Anthropic key is about 110): a paste is cut there (D-54). */
export const KEY_MAX = 500;

/** The kept key, or null. Read at every press, so a key forgotten in another tab is not used (AC-21). */
export function readKey(storage: Storage): string | null {
  try {
    const v = storage.getItem(KEY_STORAGE);
    return v && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

/** Keeps the key in this browser; false when the browser refuses to store it. */
export function keepKey(storage: Storage, key: string): boolean {
  try {
    storage.setItem(KEY_STORAGE, key.trim());
    return true;
  } catch {
    return false;
  }
}

export function forgetKey(storage: Storage): void {
  try {
    storage.removeItem(KEY_STORAGE);
  } catch {
    // Nothing was kept.
  }
}

/**
 * Why no replies came: each has its own sentence (AC-24), except a cancel, which says nothing. `model` and `refused` are
 * CR-6's (a 404, and any other 4xx but 408 and 409); `check`, `off` and `cap` are the free path's (AC-26, AC-28, AC-29).
 */
export type Why = 'key' | 'limit' | 'model' | 'refused' | 'connection' | 'unreadable' | 'declined' | 'other' | 'check' | 'off' | 'cap' | 'cancelled';
/** A failure; a cap carries the time the gateway says it resets (`resets_at`, AC-29), when it gave a readable one. */
export type Outcome = { kind: 'replies'; replies: string[] } | { kind: 'failed'; why: Why; resetsAt?: string };

export type SdkModule = typeof Sdk;

export interface OwnKeyDeps {
  /** Loads the library; the default is `import('@anthropic-ai/sdk')`, a chunk of its own. */
  loadSdk?: () => Promise<SdkModule>;
  /** Tests answer from a stand-in; the browser's own fetch otherwise. */
  fetch?: typeof fetch;
  /** The library's retries (its default, 2, in the app). */
  maxRetries?: number;
}

const loadSdk = (): Promise<SdkModule> => import('@anthropic-ai/sdk');

/** Sorts an error of the library into the sentences of AC-24, by the library's own error classes. */
export function classify(e: unknown, sdk: SdkModule, signal?: AbortSignal): Why {
  if (signal?.aborted || e instanceof sdk.APIUserAbortError) return 'cancelled';
  if (e instanceof sdk.APIConnectionError) return 'connection';
  if (e instanceof sdk.AuthenticationError || e instanceof sdk.PermissionDeniedError) return 'key';
  if (e instanceof sdk.RateLimitError || e instanceof sdk.PaymentRequiredError) return 'limit';
  // Anthropic answers a credit balance that is too low with 400 and this sentence (D-30).
  if (e instanceof sdk.BadRequestError && /credit balance/i.test(e.message)) return 'limit';
  // CR-6: a failure that comes back the same on every try does not say "Try again in a moment". A 404: the key cannot
  // use the app's model. Any other 4xx but 408 and 409, which a later try may pass: the request was refused.
  if (e instanceof sdk.APIError && typeof e.status == 'number' && e.status >= 400 && e.status < 500) {
    if (e.status == 404) return 'model';
    if (e.status != 408 && e.status != 409) return 'refused';
  }
  return 'other';
}

/** One request for replies with the person's own key. Never throws. */
export async function askOwnKey(key: string, input: ReplyInput, signal: AbortSignal, deps: OwnKeyDeps = {}): Promise<Outcome> {
  let sdk: SdkModule;
  try {
    sdk = await (deps.loadSdk ?? loadSdk)();
  } catch {
    // The library's chunk did not load: the connection is the likely cause.
    return { kind: 'failed', why: signal.aborted ? 'cancelled' : 'connection' };
  }
  if (signal.aborted) return { kind: 'failed', why: 'cancelled' };
  const client = new sdk.default({
    apiKey: key,
    dangerouslyAllowBrowser: true,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
    ...(deps.maxRetries !== undefined ? { maxRetries: deps.maxRetries } : {}),
  });
  try {
    const answer = await client.messages.create(requestBody(input), { signal });
    const read = readReplies(answer);
    return read.kind == 'replies' ? read : { kind: 'failed', why: read.kind };
  } catch (e) {
    return { kind: 'failed', why: classify(e, sdk, signal) };
  }
}
