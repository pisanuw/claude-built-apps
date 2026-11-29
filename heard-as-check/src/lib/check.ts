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
      return (await r.json()) as JobView;
    },
    async result(id, token) {
      const r = await call(`/api/jobs/${encodeURIComponent(id)}/result`, { headers: auth(token) });
      if (!r.ok) throw await failure(r);
      return r.text();
    },
    async cancel(id, token) {
      await call(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE', headers: auth(token) }).catch(() => undefined);
    },
  };
}

export type Stage = 'uploading' | 'reading' | 'validating';

export interface RunOptions {
  onStage: (stage: Stage) => void;
  signal?: AbortSignal;
  /** Waits between polls of the job (a real wait in the page; tests pass their own). */
  sleep?: (ms: number) => Promise<void>;
  pollMs?: number;
}

/**
 * One check: upload, follow the job's stages, fetch the result's text.
 * Cancelling (the signal) deletes the job and ends with "The check was
 * cancelled.". The token is asked for before each call, so a refreshed
 * session is used.
 */
export async function runCheck(api: CheckApi, file: Blob, token: () => Promise<string | null>, o: RunOptions): Promise<string> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const need = async () => {
    const t = await token();
    if (!t) throw new CheckError(SESSION_ENDED, 401);
    return t;
  };
  const cancelled = () => new CheckError(MOUNT_WORDS.cancelled);
  o.onStage('uploading');
  const { id } = await api.submit(file, await need());
  let last: Stage = 'uploading';
  for (;;) {
    if (o.signal?.aborted) {
      await api.cancel(id, await need());
      throw cancelled();
    }
    const j = await api.job(id, await need());
    if (j.status === 'done') return api.result(id, await need());
    if (j.status !== 'running') throw new CheckError(j.failure?.message || MOUNT_WORDS.internal);
    const stage: Stage = j.stage === 'validating' ? 'validating' : 'reading';
    if (stage !== last) o.onStage((last = stage));
    await sleep(o.pollMs ?? 1000);
  }
}
