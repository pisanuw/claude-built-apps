/**
 * The mount's routes, below /heard-as-check in the hub:
 *   GET    /api/health              no token: capture, versions, payloadVersion (AC-23)
 *   POST   /api/jobs                the PDF as the body (at most 10 MB); 202 and the job's id
 *   GET    /api/jobs/:id            the owner's job: status, stage, failure
 *   GET    /api/jobs/:id/result     the owner's result (JSON bytes), kept a minute after it is first sent (AC-22, D-134)
 *   DELETE /api/jobs/:id            cancels the job, or drops its result
 *   POST   /api/ci/runs?document=<name>[&failOn=warning]   a CI check with an API key (AC-66, M6)
 *   GET    /api/ci/runs/:id         the CI check's state, then its answer (AC-66, AC-67)
 *   DELETE /api/ci/runs/:id         drops it
 * Every route but health needs a valid Supabase token (AC-16), and the CI
 * routes an API key instead (AC-70: each is refused on the other's routes);
 * only the app's origin gets CORS permission; another person's job is a 404
 * (AC-26).
 */
import { createWriteStream, closeSync, openSync, readSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthUnavailable, bearer, type Verify } from './auth.ts';
import { apiKey, ciOwner, DbRefused, engineAnswer, failOnOf, KeyRefused, saidByDb, validDocument, type CiDb } from './ci.ts';
import { LIMITS, PAYLOAD_VERSION } from './config.ts';
import { JobRefused, type Job, type Jobs } from './jobs.ts';
import type { Logger } from './log.ts';
import { MESSAGES } from './messages.ts';
import type { Quota } from './quota.ts';

/** The hub's lock for heavy jobs, as backend-hub/src/hub.ts gives it. */
export interface HeavyLock {
  acquire(owner: string): Promise<{ ok: true; release: () => void } | { ok: false; reason: string }>;
  holder(): string | null;
}

export interface SelfTestView {
  ok: boolean;
  reason: string;
  checkedAt: string | null;
  ms: number | null;
  sandbox: { processes: number; seccomp: number; namespaced: number } | null;
}

export interface ServerDeps {
  allowedOrigins: string[];
  verify: Verify;
  jobs: Jobs;
  quota: Quota;
  heavy: HeavyLock;
  log: Logger;
  versions: { pdfjs: string; chromium: string; verapdf: string };
  /** The self-test's state now: jobs are taken only once it has passed. */
  selfTest: () => SelfTestView;
  basePath?: string;
  /** The `ci_*` functions (AC-66); without them the CI routes answer 503. */
  ci?: CiDb;
  uploadBytes?: number;
  bodyMs?: number;
  uploadsAtOnce?: number;
}

class HttpError extends Error {
  readonly status: number;
  readonly reason: string;
  readonly headers: Record<string, string>;
  constructor(status: number, message: string, reason: string, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.reason = reason;
    this.headers = headers;
  }
}

/** A result's "sent" mark, from a 'finish' listener: a throw there would be an uncaught exception, which ends the hub. */
export function fetchedSafely(fetched: () => void): void {
  try {
    fetched();
  } catch {
    /* the result stays until the sweep's ten minutes */
  }
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

const JOB_ROUTE = /^\/api\/jobs\/([0-9a-f]{32})(\/result)?$/;
const CI_RUN_ROUTE = /^\/api\/ci\/runs\/([0-9a-f]{32})$/;

/** The request's URL. A target that is not a URL's path (`/\`, `//`) names no route: 404, not an internal error. */
function urlOf(target: string | undefined): URL {
  try {
    return new URL(target ?? '/', 'http://mount');
  } catch {
    throw new HttpError(404, 'Not found.', 'not-found');
  }
}

/** True when the client has already gone, before its body was read. */
function gone(req: IncomingMessage): boolean {
  return req.destroyed || req.readableAborted || (req.socket?.destroyed === true && !req.complete);
}

/** Writes the body to `file` (0600), at most `limit` bytes, within `limitMs`; 413 at once when longer. Never in memory. */
export function receiveBody(req: IncomingMessage, file: string, limit: number, limitMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    if (gone(req)) return reject(new HttpError(400, MESSAGES.cutShort, 'cut-short'));
    const out = createWriteStream(file, { flags: 'wx', mode: 0o600 });
    let size = 0;
    let settled = false;
    let ended = false;
    const timer = setTimeout(() => fail(new HttpError(408, MESSAGES.tooSlow, 'too-slow', { connection: 'close' })), limitMs);
    const fail = (e: HttpError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.removeAllListeners('data');
      req.pause();
      const done = () => {
        rmSync(file, { force: true });
        reject(e);
      };
      if (out.closed) done();
      else {
        out.once('close', done);
        out.destroy();
      }
    };
    out.on('error', () => fail(new HttpError(500, MESSAGES.internal, 'internal')));
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) return fail(new HttpError(413, MESSAGES.tooLargeUpload, 'too-large', { connection: 'close' }));
      if (!out.write(c)) {
        req.pause();
        out.once('drain', () => req.resume());
      }
    });
    req.on('end', () => {
      ended = true;
      // A write error after the request's end reaches this callback before the 'error' event (knowledge, 2026-11-22).
      out.end((err?: Error | null) => {
        if (err) return fail(new HttpError(500, MESSAGES.internal, 'internal'));
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(size);
      });
    });
    req.on('close', () => {
      if (!ended) fail(new HttpError(400, MESSAGES.cutShort, 'cut-short'));
    });
    req.on('error', () => fail(new HttpError(400, MESSAGES.cutShort, 'cut-short')));
  });
}

/** True when the file starts with `%PDF-` (AC-17). */
export function startsAsPdf(file: string): boolean {
  const fd = openSync(file, 'r');
  try {
    const b = Buffer.alloc(5);
    return readSync(fd, b, 0, 5, 0) === 5 && b.toString('latin1') === '%PDF-';
  } finally {
    closeSync(fd);
  }
}

export function publicJob(job: Job) {
  return {
    id: job.id,
    status: job.status,
    stage: job.stage,
    createdAt: new Date(job.createdAt).toISOString(),
    finishedAt: job.finishedAt === null ? null : new Date(job.finishedAt).toISOString(),
    failure: job.failure,
    result: job.result !== null,
  };
}

export function createHandler(d: ServerDeps) {
  const base = (d.basePath ?? '').replace(/\/+$/, '');
  const uploadBytes = d.uploadBytes ?? LIMITS.uploadBytes;
  const bodyMs = d.bodyMs ?? LIMITS.bodyMs;
  const uploadsAtOnce = d.uploadsAtOnce ?? LIMITS.uploadsAtOnce;
  let uploading = 0;

  const corsHeaders = (origin: string | undefined): Record<string, string> =>
    origin && d.allowedOrigins.includes(origin)
      ? { 'access-control-allow-origin': origin, 'access-control-expose-headers': 'location, retry-after', vary: 'Origin' }
      : { vary: 'Origin' };

  const busy = (reason = 'busy') => new HttpError(503, MESSAGES.busy, reason, { 'retry-after': '60', connection: 'close' });

  const health = () => {
    const st = d.selfTest();
    return {
      status: 'ok' as const,
      capture: st.ok,
      payloadVersion: PAYLOAD_VERSION,
      pdfjs: d.versions.pdfjs,
      chromium: d.versions.chromium,
      verapdf: d.versions.verapdf,
      selfTest: st,
      busy: d.jobs.busy() || d.heavy.holder() !== null,
      limits: { uploadBytes, maxPages: LIMITS.maxPages, perPersonPerDay: LIMITS.perPersonPerDay },
    };
  };

  /**
   * The upload of a check, web or CI: the body to a file, the checks again, the lock, the count, the job. `owner` is
   * who finds the job; `person` is whose checks are counted (the key owner's for CI, AC-25, AC-66).
   */
  async function accept(
    req: IncomingMessage,
    res: ServerResponse,
    cors: Record<string, string>,
    o: {
      owner: string;
      person: string;
      /** A CI check: its input is made under the lock (the baseline read again there, R6.1-2), and `after` saves its answer. */
      ci?: { input: () => Promise<string>; after: (job: () => string) => (answer: Buffer) => Promise<Buffer> };
      location: (id: string) => string;
      extra?: Record<string, unknown>;
    },
  ): Promise<void> {
    if (d.jobs.busy() || d.heavy.holder() !== null) throw busy();
    if (d.jobs.full()) throw busy('held-full');
    if (uploading >= uploadsAtOnce) throw busy();
    uploading++;
    const file = d.jobs.uploadPath();
    // Once the job has started, the upload is the job's: Jobs moves it, or deletes it if the job is refused.
    let handed = false;
    try {
      await receiveBody(req, file, uploadBytes, bodyMs);
      if (!startsAsPdf(file)) throw new HttpError(400, MESSAGES.notPdf, 'not-pdf');
      // Checked again: the state may have changed while the body arrived. The mount may have failed
      // closed meanwhile (R2.2-2): then nothing is moved, counted or handed to the job user.
      if (!d.selfTest().ok) throw new HttpError(503, MESSAGES.unavailable, 'unavailable');
      const q2 = d.quota.check(o.person);
      if (!q2.ok) throw new HttpError(429, q2.message, q2.reason, { 'retry-after': String(q2.retryAfter) });
      if (d.jobs.full()) throw busy('held-full');
      if (d.jobs.busy()) throw busy();
      // AC-19: the lock first, then the checker's state (the hub checks it in acquire).
      const got = await d.heavy.acquire('capture');
      if (!got.ok) throw busy(got.reason === 'checker' ? 'checker' : 'busy');
      if (d.jobs.busy()) {
        got.release();
        throw busy();
      }
      if (!d.selfTest().ok) {
        got.release();
        throw new HttpError(503, MESSAGES.unavailable, 'unavailable');
      }
      let input = '';
      if (o.ci) {
        try {
          input = await o.ci.input();
        } catch (e) {
          got.release();
          throw e;
        }
      }
      d.quota.count(o.person);
      let jobId = '';
      const job = d.jobs.start(o.owner, file, got.release, o.ci ? { verapdf: true, ci: { input, after: o.ci.after(() => jobId) } } : { verapdf: true });
      jobId = job.id;
      handed = true;
      send(res, 202, { ...publicJob(job), ...o.extra, checksLeft: d.quota.left(o.person) }, { ...cors, location: o.location(job.id) });
    } finally {
      uploading--;
      if (!handed) rmSync(file, { force: true });
    }
  }

  const badKey = () => new HttpError(401, MESSAGES.badKey, 'bad-key', { 'www-authenticate': 'Bearer' });

  /** The two CI routes (AC-66 to AC-70): an API key, never a sign-in token. */
  async function ciRoute(req: IncomingMessage, res: ServerResponse, url: URL, cors: Record<string, string>, id: string | null): Promise<string> {
    const method = req.method ?? 'GET';
    const { key } = apiKey(req.headers.authorization);
    // A web token, a key that is not well formed and no key at all get the same answer as a wrong key (AC-66, AC-70).
    if (!key) throw badKey();
    if (id === null) {
      if (method !== 'POST') throw new HttpError(405, 'Use POST.', 'other');
      const document = url.searchParams.get('document');
      if (!validDocument(document)) throw new HttpError(400, MESSAGES.badDocument, 'bad-document');
      const failOn = failOnOf(url.searchParams.get('failOn'));
      if (!failOn) throw new HttpError(400, MESSAGES.badFailOn, 'bad-fail-on');
      if (!d.ci || !d.selfTest().ok) throw new HttpError(503, MESSAGES.unavailable, 'unavailable', { connection: 'close' });
      const declared = Number(req.headers['content-length'] ?? 0);
      if (declared > uploadBytes) throw new HttpError(413, MESSAGES.tooLargeUpload, 'too-large', { connection: 'close' });
      // A busy checker asks the database nothing; the CI step tries again later (AC-68).
      if (d.jobs.busy() || d.heavy.holder() !== null) throw busy();
      const db = d.ci;
      const readBaseline = async () => {
        try {
          return await db.baseline(key, document);
        } catch (e) {
          if (e instanceof KeyRefused) throw badKey();
          if (e instanceof DbRefused && e.code === '22023') throw new HttpError(400, MESSAGES.badDocument, 'bad-document');
          throw new HttpError(503, MESSAGES.authUnavailable, 'auth-unavailable', { connection: 'close' });
        }
      };
      // The key is checked before anything is captured: a wrong key costs no capture (AC-66).
      const found = await readBaseline();
      const q = d.quota.check(found.owner);
      if (!q.ok) throw new HttpError(429, q.message, q.reason, { 'retry-after': String(q.retryAfter), connection: 'close' });
      // The baseline the run is compared with is read again under the lock, after the upload: another CI run of the
      // same document, saved while this one uploaded, is then this one's baseline (R6.1-2, D-140).
      let compared: 'none' | 'baseline' = 'none';
      const input = async () => {
        const now = await readBaseline();
        if (now.owner !== found.owner) throw badKey();
        compared = now.baseline ? 'baseline' : 'none';
        return JSON.stringify({ document, failOn, baseline: now.baseline });
      };
      // After the engine, still under the lock: the run is saved (CI runs are always saved, AC-64), then answered.
      const after = (jobId: () => string) => async (line: Buffer): Promise<Buffer> => {
        const a = engineAnswer(line);
        if (!a) throw new JobRefused(MESSAGES.unreadable, 'unreadable');
        let saved: Awaited<ReturnType<CiDb['record']>>;
        try {
          saved = await db.record(key, document, a.run);
        } catch (e) {
          if (e instanceof KeyRefused) throw new JobRefused(MESSAGES.badKey, 'bad-key');
          // Only the database's known words go on to the CI step (D-133, R6.1-5); any other refusal is "not saved".
          if (e instanceof DbRefused && e.code === 'P0001' && saidByDb(e.message)) throw new JobRefused(e.message, 'db-refused');
          throw new JobRefused(MESSAGES.notSaved, 'not-saved');
        }
        // The person changed the document's baseline on the page during the check: the answer would say the wrong thing.
        if (saved.isBaseline !== (compared === 'none')) throw new JobRefused(MESSAGES.baselineChanged, 'baseline-changed');
        return Buffer.from(JSON.stringify({ id: jobId(), ...a.result, runId: saved.runId, isBaseline: saved.isBaseline }), 'utf8');
      };
      await accept(req, res, cors, { owner: ciOwner(key), person: found.owner, ci: { input, after }, location: (jid) => `${base}/api/ci/runs/${jid}`, extra: { status: 'running' } });
      return 'ci';
    }
    const job = d.jobs.find(ciOwner(key), id);
    // An unknown id, another key's id, a web job's id and a job lost to a restart get the same answer (AC-22, AC-26).
    if (!job) throw new HttpError(404, MESSAGES.interrupted, 'not-found');
    if (method === 'DELETE') {
      d.jobs.remove(ciOwner(key), id);
      res.writeHead(204, cors);
      res.end();
      return 'ci-run';
    }
    if (method !== 'GET') throw new HttpError(405, 'Use GET or DELETE.', 'other');
    if (job.status === 'running') {
      send(res, 202, { id: job.id, status: 'running', stage: job.stage }, cors);
      return 'ci-run';
    }
    if (job.status === 'failed') {
      send(res, 422, { id: job.id, status: 'error', error: job.failure?.message ?? MESSAGES.internal, reason: job.failure?.reason ?? 'internal' }, cors);
      return 'ci-run';
    }
    const r = d.jobs.result(ciOwner(key), id);
    if (!r) throw new HttpError(404, MESSAGES.interrupted, 'not-found');
    res.writeHead(200, { ...cors, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': String(r.bytes.length) });
    res.once('finish', () => fetchedSafely(r.fetched));
    res.end(r.bytes);
    return 'ci-run';
  }

  async function route(req: IncomingMessage, res: ServerResponse, cors: Record<string, string>): Promise<string> {
    const url = urlOf(req.url);
    const method = req.method ?? 'GET';
    if (url.pathname === '/api/health') {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'Use GET.', 'other');
      send(res, 200, health(), cors);
      return 'health';
    }
    const isJobs = url.pathname === '/api/jobs';
    const m = JOB_ROUTE.exec(url.pathname);
    const isCi = url.pathname === '/api/ci/runs';
    const cm = CI_RUN_ROUTE.exec(url.pathname);
    if (!isJobs && !m && !isCi && !cm) throw new HttpError(404, 'Not found.', 'not-found');

    // AC-16: only the app's origin gets CORS permission; a page elsewhere gets none.
    if (req.headers.origin !== undefined && !cors['access-control-allow-origin']) throw new HttpError(403, MESSAGES.origin, 'origin');
    if (method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '600' });
      res.end();
      return isJobs ? 'jobs' : isCi || cm ? 'ci' : 'job';
    }
    if (isCi || cm) return ciRoute(req, res, url, cors, cm ? cm[1] : null);

    // An API key is for the two CI routes only (AC-70): here it is not a sign-in, and Supabase is not asked.
    if (apiKey(req.headers.authorization).looksLikeKey) throw new HttpError(401, MESSAGES.signIn, 'key-only', { 'www-authenticate': 'Bearer' });
    const token = bearer(req.headers.authorization);
    let userId: string | null = null;
    if (token) {
      try {
        userId = await d.verify(token);
      } catch (e) {
        if (e instanceof AuthUnavailable) throw new HttpError(503, MESSAGES.authUnavailable, 'auth-unavailable');
        throw e;
      }
    }
    if (!userId) throw new HttpError(401, MESSAGES.signIn, 'unauthorized', { 'www-authenticate': 'Bearer' });

    if (isJobs) {
      if (method !== 'POST') throw new HttpError(405, 'Use POST.', 'other');
      if (!d.selfTest().ok) throw new HttpError(503, MESSAGES.unavailable, 'unavailable', { connection: 'close' });
      const declared = Number(req.headers['content-length'] ?? 0);
      if (declared > uploadBytes) throw new HttpError(413, MESSAGES.tooLargeUpload, 'too-large', { connection: 'close' });
      const q = d.quota.check(userId);
      if (!q.ok) throw new HttpError(429, q.message, q.reason, { 'retry-after': String(q.retryAfter), connection: 'close' });
      await accept(req, res, cors, { owner: userId, person: userId, location: (id) => `${base}/api/jobs/${id}` });
      return 'jobs';
    }

    const [, id, result] = m as RegExpExecArray;
    const job = d.jobs.find(userId, id);
    // An unknown id, another person's id and a job lost to a restart get the same answer (AC-22, AC-26).
    if (!job) throw new HttpError(404, MESSAGES.interrupted, 'not-found');
    if (result) {
      if (method !== 'GET') throw new HttpError(405, 'Use GET.', 'other');
      const r = d.jobs.result(userId, id);
      if (!r) throw new HttpError(409, job.failure?.message ?? 'The check has not finished.', 'not-ready');
      res.writeHead(200, { ...cors, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': String(r.bytes.length) });
      res.once('finish', () => fetchedSafely(r.fetched));
      res.end(r.bytes);
      return 'result';
    }
    if (method === 'GET') {
      send(res, 200, publicJob(job), cors);
      return 'job';
    }
    if (method === 'DELETE') {
      d.jobs.remove(userId, id);
      res.writeHead(204, cors);
      res.end();
      return 'job';
    }
    throw new HttpError(405, 'Use GET or DELETE.', 'other');
  }

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const t0 = Date.now();
    const cors = corsHeaders(req.headers.origin);
    let routeName = 'other';
    let reason: string | undefined;
    try {
      routeName = await route(req, res, cors);
    } catch (e) {
      const err = e instanceof HttpError ? e : new HttpError(500, MESSAGES.internal, 'internal');
      reason = err.reason;
      if (!res.headersSent) send(res, err.status, { error: err.message, reason: err.reason }, { ...cors, ...err.headers });
      else res.destroy();
    }
    d.log.log('request', { method: req.method, route: routeName, code: res.statusCode, reason, ms: Date.now() - t0 });
  };
}
