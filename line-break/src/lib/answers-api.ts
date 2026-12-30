/**
 * The page's side of `/api/answers` (AC-15, AC-17, AC-18; World 4's submission, AC-67): one POST for a first answer, one GET for the histogram,
 * each with a time limit. The answer is sorted into what the reveal needs to know: the body of a 200; `changed` for
 * 409 (the level has changed); `refused` for 400 (refused for good); `unavailable` for anything else (503, a network
 * error, a time-out, a body that is not JSON). No session token and no header but the content type is sent, signed in
 * or not; the server's error text is never shown.
 */
import type { Histogram, PostAnswer } from '../server/answers';
import type { SetHistogram, SetPostAnswer } from '../server/sets';

export type { Histogram, PostAnswer, SetHistogram, SetPostAnswer };

export interface FirstAnswerBody {
  readonly key: string;
  readonly answer: readonly number[];
  readonly moves: number;
  readonly hash: string;
}

/** World 4's submission (AC-67): the set key, the ten answers, the run's steps and the player hash; never the rule. */
export interface SetSubmissionBody {
  readonly key: string;
  readonly answer: readonly (readonly number[])[];
  readonly steps: number;
  readonly hash: string;
}

/** The text posted for a submission: these four fields and no other. */
export const setSubmissionJson = (body: SetSubmissionBody): string => JSON.stringify({ key: body.key, answer: body.answer, steps: body.steps, hash: body.hash });

export type ApiResult<T> =
  | { readonly kind: 'ok'; readonly body: T }
  | { readonly kind: 'changed' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'unavailable' };

export interface AnswersApi {
  post(body: FirstAnswerBody): Promise<ApiResult<PostAnswer>>;
  get(levelKey: string): Promise<ApiResult<Histogram>>;
  /** World 4: a submission, and the set key's histogram. */
  submitSet(body: SetSubmissionBody): Promise<ApiResult<SetPostAnswer>>;
  getSet(setKey: string): Promise<ApiResult<SetHistogram>>;
}

export const API_TIMEOUT_MS = 10_000;

export function httpAnswersApi(f: typeof fetch = (...a) => fetch(...a), timeoutMs = API_TIMEOUT_MS): AnswersApi {
  async function send<T>(url: string, init: RequestInit): Promise<ApiResult<T>> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      const res = await f(url, { ...init, signal: abort.signal, credentials: 'omit', cache: 'no-store' });
      if (res.status === 409) return { kind: 'changed' };
      if (res.status === 400) return { kind: 'refused' };
      if (res.status !== 200) return { kind: 'unavailable' };
      const body = (await res.json()) as T;
      if (!body || typeof body !== 'object') return { kind: 'unavailable' };
      return { kind: 'ok', body };
    } catch {
      return { kind: 'unavailable' };
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    post: (body) =>
      send<PostAnswer>('/api/answers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: body.key, answer: body.answer, moves: body.moves, hash: body.hash }),
      }),
    get: (levelKey) => send<Histogram>(`/api/answers?level=${encodeURIComponent(levelKey)}`, { method: 'GET' }),
    submitSet: (body) => send<SetPostAnswer>('/api/answers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: setSubmissionJson(body) }),
    getSet: (setKey) => send<SetHistogram>(`/api/answers?level=${encodeURIComponent(setKey)}`, { method: 'GET' }),
  };
}
