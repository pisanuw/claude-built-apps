/**
 * The page's side of the capture mount (heard-as-check-worker/src/server.ts,
 * DECISIONS.md D-37): health without a token, then the upload, the job's
 * stages and its result with the person's Supabase token. Every failure ends
 * as a CheckError carrying the words to show: the mount's own (they are the
 * spec's), or the page's for a network failure and an ended session.
 */
import { PAYLOAD_VERSION } from '../core/payload';
import { MOUNT_WORDS, SESSION_ENDED, UPLOAD_BYTES } from '../core/text';

export interface Health {
  capture: boolean;
  payloadVersion: number | null;
  pdfjs?: string;
  chromium?: string;
}

export interface JobView {
  id: string;
  status: 'running' | 'done' | 'failed' | string;
  stage: 'reading' | 'validating' | null;
  failure: { reason: string; message: string } | null;
}

export class CheckError extends Error {
  override name = 'CheckError';
  readonly status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

export interface CheckApi {
  health(): Promise<Health | null>;
  submit(file: Blob, token: string): Promise<{ id: string }>;
  job(id: string, token: string): Promise<JobView>;
  result(id: string, token: string): Promise<string>;
  cancel(id: string, token: string): Promise<void>;
}

/** True when the mount reads the files this page sends and returns the payload this page reads (AC-13). */
export function matches(h: Health | null): boolean {
  return h !== null && h.payloadVersion === PAYLOAD_VERSION;
}

async function failure(r: Response): Promise<CheckError> {
  if (r.status === 401) return new CheckError(SESSION_ENDED, 401);
  let message = '';
  try {
    const body = (await r.json()) as { error?: unknown };
    if (typeof body.error === 'string') message = body.error.slice(0, 300);
  } catch {
    /* no body */
  }
  if (!message) message = r.status === 503 ? MOUNT_WORDS.unavailable : r.status === 404 ? MOUNT_WORDS.interrupted : MOUNT_WORDS.internal;
  return new CheckError(message, r.status);
}

export function checkApi(base: string, fetchFn: typeof fetch = (...a) => fetch(...a)): CheckApi {
  const root = base.replace(/\/+$/, '');
  const call = async (path: string, init: RequestInit = {}): Promise<Response> => {
    try {
      return await fetchFn(`${root}${path}`, { cache: 'no-store', ...init });
    } catch {
      throw new CheckError(MOUNT_WORDS.network, 0);
    }
  };
  // A body cut off after the headers is a blip on the network too, tried again like a failed fetch (R3.2-4, D-109).
  const body = async (r: Response): Promise<string> => {
    try {
      return await r.text();
    } catch {
      throw new CheckError(MOUNT_WORDS.network, 0);
    }
  };
  const auth = (token: string) => ({ authorization: `Bearer ${token}` });
  return {
    async health() {
      try {
        const r = await call('/api/health');
        if (!r.ok) return null;
        const b = (await r.json()) as Record<string, unknown>;
        return {
          capture: b.capture === true,
          payloadVersion: typeof b.payloadVersion === 'number' ? b.payloadVersion : null,
          pdfjs: typeof b.pdfjs === 'string' ? b.pdfjs : undefined,
          chromium: typeof b.chromium === 'string' ? b.chromium : undefined,
        };
      } catch {
        return null;
      }
    },
    async submit(file, token) {
      if (file.size > UPLOAD_BYTES) throw new CheckError(MOUNT_WORDS.tooLargeUpload, 413);
      const r = await call('/api/jobs', { method: 'POST', body: file, headers: { ...auth(token), 'content-type': 'application/pdf' } });
      if (r.status !== 202) throw await failure(r);
      const b = (await r.json()) as { id?: unknown };
      if (typeof b.id !== 'string') throw new CheckError(MOUNT_WORDS.internal, r.status);
      return { id: b.id };
    },
    async job(id, token) {
      const r = await call(`/api/jobs/${encodeURIComponent(id)}`, { headers: auth(token) });
      if (!r.ok) throw await failure(r);
      const t = await body(r);
      try {
        return JSON.parse(t) as JobView;
      } catch {
        // A whole body that is not JSON is no blip: it is not tried again.
        throw new CheckError(MOUNT_WORDS.internal, r.status);
      }
    },
    async result(id, token) {
      const r = await call(`/api/jobs/${encodeURIComponent(id)}/result`, { headers: auth(token) });
      if (!r.ok) throw await failure(r);
      return body(r);
    },
    async cancel(id, token) {
      await call(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE', headers: auth(token) }).catch(() => undefined);
    },
  };
}

export type Stage = 'uploading' | 'reading' | 'validating';

export interface RunOptions {
  onStage: (stage: Stage) => void;
  /** Ends the check: the person cancelled, or the screen it belongs to is gone (a change of person, R3.1-4). */
  signal?: AbortSignal;
  /** Waits between polls of the job (a real wait in the page; tests pass their own). */
  sleep?: (ms: number) => Promise<void>;
  pollMs?: number;
}

/** A poll that fails on the network or with a 5xx is tried again this many times before the check gives up (R3.1-6). */
export const POLL_RETRIES = 3;

/**
 * One check: upload, follow the job's stages, fetch the result's text.
 * The signal is checked after every wait, the result's download included;
 * when it ends the check, the job is deleted and the check ends with "The
 * check was cancelled.". The token is asked for before each call, so a
 * refreshed session is used. Whenever the check ends without the job having
 * ended on the mount (cancelled, a failed poll, an ended session), the job
 * is deleted, best effort, with the last token used: the template's sign-out
 * is local, so that token still works (knowledge, 2026-11-23; R3.1-4, R3.1-6).
 */
export async function runCheck(api: CheckApi, file: Blob, token: () => Promise<string | null>, o: RunOptions): Promise<string> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pollMs = o.pollMs ?? 1000;
  let last: string | null = null;
  const need = async () => {
    const t = await token();
    if (!t) throw new CheckError(SESSION_ENDED, 401);
    last = t;
    return t;
  };
  const stop = () => {
    if (o.signal?.aborted) throw new CheckError(MOUNT_WORDS.cancelled);
  };
  o.onStage('uploading');
  const { id } = await api.submit(file, await need());
  let ended = false;
  try {
    let stage: Stage = 'uploading';
    // A call that fails on the network (status 0) or with a 5xx is tried again, a poll period apart (R3.1-6, R3.2-4).
    const retried = async <T>(call: () => Promise<T>): Promise<T> => {
      for (let fails = 0; ; ) {
        try {
          return await call();
        } catch (e) {
          if (e instanceof CheckError && (e.status === 0 || e.status >= 500) && ++fails <= POLL_RETRIES) {
            await sleep(pollMs);
            stop();
            continue;
          }
          throw e;
        }
      }
    };
    for (;;) {
      stop();
      const j: JobView = await retried(async () => api.job(id, await need()));
      stop();
      if (j.status === 'done') {
        const text = await retried(async () => api.result(id, await need()));
        stop();
        ended = true;
        return text;
      }
      if (j.status !== 'running') {
        ended = true;
        throw new CheckError(j.failure?.message || MOUNT_WORDS.internal);
      }
      const now: Stage = j.stage === 'validating' ? 'validating' : 'reading';
      if (now !== stage) o.onStage((stage = now));
      await sleep(pollMs);
    }
  } catch (e) {
    if (!ended && last) await api.cancel(id, last);
    throw e;
  }
}
