/** The page's side of the mount (src/lib/check.ts): the health gate of AC-13, the upload, the job's stages, every failure's words. */
import { describe, expect, it, vi } from 'vitest';
import { checkApi, CheckError, matches, runCheck, type CheckApi, type JobView } from '../src/lib/check';
import { MOUNT_WORDS, SESSION_ENDED } from '../src/core/text';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const pdf = new Blob(['%PDF-1.7 x'], { type: 'application/pdf' });

describe('matches: the upload shows only for this page\'s payload version (AC-13)', () => {
  it('is true for payloadVersion 1 alone', () => {
    expect(matches({ capture: true, payloadVersion: 1 })).toBe(true);
    expect(matches({ capture: false, payloadVersion: 1 })).toBe(true);
    expect(matches({ capture: true, payloadVersion: 2 })).toBe(false);
    expect(matches({ capture: false, payloadVersion: null })).toBe(false);
    expect(matches(null)).toBe(false);
  });
});

describe('checkApi', () => {
  it('reads health without a token, and gives null for a failed or unreadable answer', async () => {
    const f = vi.fn(async () => json(200, { capture: true, payloadVersion: 1, pdfjs: '6.5.438', chromium: '158.0.8127.36' }));
    const api = checkApi('https://hub.example/heard-as-check/', f as unknown as typeof fetch);
    expect(await api.health()).toEqual({ capture: true, payloadVersion: 1, pdfjs: '6.5.438', chromium: '158.0.8127.36' });
    expect(f).toHaveBeenCalledWith('https://hub.example/heard-as-check/api/health', expect.objectContaining({ cache: 'no-store' }));
    expect((f.mock.calls[0] as unknown[])[1]).not.toHaveProperty('headers');
    expect(await checkApi('h', (async () => json(200, { capture: 'yes' })) as unknown as typeof fetch).health()).toEqual({ capture: false, payloadVersion: null, pdfjs: undefined, chromium: undefined });
    expect(await checkApi('h', (async () => json(503, {})) as unknown as typeof fetch).health()).toBeNull();
    expect(await checkApi('h', (async () => new Response('not json')) as unknown as typeof fetch).health()).toBeNull();
    expect(await checkApi('h', (async () => Promise.reject(new TypeError('offline'))) as unknown as typeof fetch).health()).toBeNull();
  });

  it('sends the file with the token, and gives the job\'s id', async () => {
    const f = vi.fn(async () => json(202, { id: 'a'.repeat(32), status: 'running' }));
    const api = checkApi('https://hub.example/heard-as-check', f as unknown as typeof fetch);
    expect(await api.submit(pdf, 'tok')).toEqual({ id: 'a'.repeat(32) });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://hub.example/heard-as-check/api/jobs');
    expect(init).toMatchObject({ method: 'POST', body: pdf, headers: { authorization: 'Bearer tok', 'content-type': 'application/pdf' } });
  });

  it('refuses a file over 10 MB before sending it, and passes on the mount\'s words for every refusal', async () => {
    const f = vi.fn();
    await expect(checkApi('h', f as unknown as typeof fetch).submit(new Blob([new Uint8Array(10 * 1024 * 1024 + 1)]), 't')).rejects.toThrow(MOUNT_WORDS.tooLargeUpload);
    expect(f).not.toHaveBeenCalled();
    // Exactly 10 MB is sent.
    const ok = vi.fn(async () => json(202, { id: 'x' }));
    await checkApi('h', ok as unknown as typeof fetch).submit(new Blob([new Uint8Array(10 * 1024 * 1024)]), 't');
    expect(ok).toHaveBeenCalled();
    const answer = (r: Response) => checkApi('h', (async () => r) as unknown as typeof fetch);
    await expect(answer(json(429, { error: 'You have used today\'s 20 checks. They reset at midnight UTC.' })).submit(pdf, 't')).rejects.toThrow('You have used today\'s 20 checks. They reset at midnight UTC.');
    await expect(answer(json(503, { error: MOUNT_WORDS.busy }, { 'retry-after': '60' })).submit(pdf, 't')).rejects.toThrow(MOUNT_WORDS.busy);
    await expect(answer(new Response('', { status: 503 })).submit(pdf, 't')).rejects.toThrow(MOUNT_WORDS.unavailable);
    await expect(answer(json(400, { error: 'This does not look like a PDF.' })).submit(pdf, 't')).rejects.toThrow('This does not look like a PDF.');
    await expect(answer(json(500, { error: 7 })).submit(pdf, 't')).rejects.toThrow(MOUNT_WORDS.internal);
    await expect(answer(json(202, { id: 7 })).submit(pdf, 't')).rejects.toThrow(MOUNT_WORDS.internal);
    // An ended session is the page's words (section 4, Result), not the mount's.
    const e = await answer(json(401, { error: 'Sign in to use the checker.' })).submit(pdf, 't').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(CheckError);
    expect((e as CheckError).message).toBe(SESSION_ENDED);
    expect((e as CheckError).status).toBe(401);
    await expect(checkApi('h', (async () => Promise.reject(new TypeError('offline'))) as unknown as typeof fetch).submit(pdf, 't')).rejects.toThrow(MOUNT_WORDS.network);
  });

  it('reads a job, its result, cancels it; a lost job says it was interrupted', async () => {
    const calls: string[] = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/result')) return new Response('{"payloadVersion":1}', { status: 200 });
      if (init?.method === 'DELETE') return new Response(null, { status: 204 });
      if (url.endsWith('/lost')) return new Response('', { status: 404 });
      return json(200, { id: 'j', status: 'running', stage: 'reading', failure: null });
    });
    const api = checkApi('h', f as unknown as typeof fetch);
    expect((await api.job('j', 't')).stage).toBe('reading');
    expect(await api.result('j', 't')).toBe('{"payloadVersion":1}');
    await api.cancel('j', 't');
    await expect(api.job('lost', 't')).rejects.toThrow(MOUNT_WORDS.interrupted);
    expect(calls).toEqual(['GET h/api/jobs/j', 'GET h/api/jobs/j/result', 'DELETE h/api/jobs/j', 'GET h/api/jobs/lost']);
    await expect(checkApi('h', (async () => json(409, { error: 'The check has not finished.' })) as unknown as typeof fetch).result('j', 't')).rejects.toThrow('The check has not finished.');
    await expect(checkApi('h', (async () => Promise.reject(new Error('x'))) as unknown as typeof fetch).cancel('j', 't')).resolves.toBeUndefined();
  });
});

function fakeApi(jobs: Partial<JobView>[], result = '{}'): CheckApi & { cancelled: number } {
  let k = 0;
  const api = {
    cancelled: 0,
    health: async () => ({ capture: true, payloadVersion: 1 }),
    submit: async () => ({ id: 'j' }),
    job: async () => ({ id: 'j', status: 'running', stage: 'reading', failure: null, ...jobs[Math.min(k++, jobs.length - 1)] }) as JobView,
    result: async () => result,
    cancel: async () => {
      api.cancelled++;
    },
  };
  return api;
}

describe('runCheck', () => {
  it('announces uploading, reading, validating once each, in order, and returns the result', async () => {
    const stages: string[] = [];
    const api = fakeApi([{ stage: 'reading' }, { stage: 'reading' }, { stage: 'validating' }, { status: 'done', stage: null }], '{"r":1}');
    const sleep = vi.fn(async () => {});
    expect(await runCheck(api, pdf, async () => 't', { onStage: (s) => stages.push(s), sleep })).toBe('{"r":1}');
    expect(stages).toEqual(['uploading', 'reading', 'validating']);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it('a failed job ends with its own words; a job without them with the internal error', async () => {
    await expect(runCheck(fakeApi([{ status: 'failed', failure: { reason: 'tree-cap', message: 'This file is too large to read.' } }]), pdf, async () => 't', { onStage: () => {}, sleep: async () => {} })).rejects.toThrow('This file is too large to read.');
    await expect(runCheck(fakeApi([{ status: 'failed', failure: null }]), pdf, async () => 't', { onStage: () => {}, sleep: async () => {} })).rejects.toThrow(MOUNT_WORDS.internal);
  });

  it('cancelling deletes the job and says so', async () => {
    const api = fakeApi([{ stage: 'reading' }]);
    const ac = new AbortController();
    const p = runCheck(api, pdf, async () => 't', { onStage: () => {}, signal: ac.signal, sleep: async () => ac.abort() });
    await expect(p).rejects.toThrow(MOUNT_WORDS.cancelled);
    expect(api.cancelled).toBe(1);
  });

  it('an ended session stops before anything is sent', async () => {
    const api = fakeApi([{ status: 'done' }]);
    const submit = vi.spyOn(api, 'submit');
    await expect(runCheck(api, pdf, async () => null, { onStage: () => {} })).rejects.toThrow(SESSION_ENDED);
    expect(submit).not.toHaveBeenCalled();
  });

  it('R3.1-6: a poll that fails on the network or with a 5xx is tried again; a check that gives up deletes its job with the last token', async () => {
    const flaky = (errors: CheckError[]) => {
      const api = fakeApi([{ status: 'done' }], 'ok');
      const job = api.job;
      let k = 0;
      api.job = async (id, t) => {
        if (k < errors.length) throw errors[k++];
        return job(id, t);
      };
      return Object.assign(api, { cancel: vi.fn(async () => {}) });
    };
    // One blip, then three more: still under the retries.
    const a = flaky([new CheckError(MOUNT_WORDS.network, 0), new CheckError('x', 503), new CheckError('x', 500)]);
    expect(await runCheck(a, pdf, async () => 't', { onStage: () => {}, sleep: async () => {} })).toBe('ok');
    expect(a.cancel).not.toHaveBeenCalled();
    // Four in a row: it gives up, and deletes the job.
    const b = flaky([0, 0, 0, 0].map(() => new CheckError(MOUNT_WORDS.network, 0)));
    await expect(runCheck(b, pdf, async () => 't', { onStage: () => {}, sleep: async () => {} })).rejects.toThrow(MOUNT_WORDS.network);
    expect(b.cancel).toHaveBeenCalledWith('j', 't');
    // A 404 (the job lost to a restart) is not tried again.
    const c = flaky([new CheckError(MOUNT_WORDS.interrupted, 404)]);
    await expect(runCheck(c, pdf, async () => 't', { onStage: () => {}, sleep: async () => {} })).rejects.toThrow(MOUNT_WORDS.interrupted);
    expect(c.cancel).toHaveBeenCalledTimes(1);
  });

  it('R3.2-4: a blip while a finished result downloads is tried again; four in a row give up and delete; a 409 is not retried', async () => {
    const withResult = (outcomes: (string | CheckError)[]) => {
      const api = Object.assign(fakeApi([{ status: 'done' }]), { cancel: vi.fn(async () => {}) });
      let k = 0;
      api.result = async () => {
        const o = outcomes[Math.min(k++, outcomes.length - 1)];
        if (o instanceof CheckError) throw o;
        return o;
      };
      return api;
    };
    const one = withResult([new CheckError(MOUNT_WORDS.network, 0), 'the result']);
    expect(await runCheck(one, pdf, async () => 't', { onStage: () => {}, sleep: async () => {} })).toBe('the result');
    expect(one.cancel).not.toHaveBeenCalled();
    const four = withResult([new CheckError('x', 502)]);
    await expect(runCheck(four, pdf, async () => 't', { onStage: () => {}, sleep: async () => {} })).rejects.toThrow('x');
    expect(four.cancel).toHaveBeenCalledWith('j', 't');
    const conflict = withResult([new CheckError('The check has not finished.', 409), 'never']);
    await expect(runCheck(conflict, pdf, async () => 't', { onStage: () => {}, sleep: async () => {} })).rejects.toThrow('The check has not finished.');
  });

  it('R3.2-4 (round 3): a body cut off while it arrives is tried again, for the result and for a poll; a whole body that is not JSON is not (D-109)', async () => {
    const broken = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode('{"partial":'));
            c.error(new TypeError('network error'));
          },
        }),
        { status: 200 },
      );
    const hub = (plan: { job: (() => Response)[]; result: (() => Response)[] }) => {
      const calls: string[] = [];
      let j = 0;
      let r = 0;
      const f = async (url: string, init: RequestInit = {}) => {
        const m = init.method ?? 'GET';
        calls.push(`${m} ${url.replace(/^h/, '')}`);
        if (m === 'POST') return json(202, { id: 'j' });
        if (m === 'DELETE') return new Response(null, { status: 204 });
        if (url.endsWith('/result')) return plan.result[Math.min(r++, plan.result.length - 1)]();
        return plan.job[Math.min(j++, plan.job.length - 1)]();
      };
      return { api: checkApi('h', f as unknown as typeof fetch), calls };
    };
    const done = () => json(200, { status: 'done' });
    const ok = () => new Response('the result', { status: 200 });
    const run = (api: CheckApi) => runCheck(api, pdf, async () => 't', { onStage: () => {}, sleep: async () => {} });
    const a = hub({ job: [done], result: [broken, ok] });
    expect(await run(a.api)).toBe('the result');
    expect(a.calls).toEqual(['POST /api/jobs', 'GET /api/jobs/j', 'GET /api/jobs/j/result', 'GET /api/jobs/j/result']);
    const b = hub({ job: [broken, done], result: [ok] });
    expect(await run(b.api)).toBe('the result');
    expect(b.calls.filter((c) => c === 'GET /api/jobs/j').length).toBe(2);
    expect(b.calls).not.toContain('DELETE /api/jobs/j');
    const c = hub({ job: [done], result: [broken] });
    await expect(run(c.api)).rejects.toThrow(MOUNT_WORDS.network);
    expect(c.calls.filter((x) => x === 'GET /api/jobs/j/result').length).toBe(4);
    expect(c.calls.at(-1)).toBe('DELETE /api/jobs/j');
    const d = hub({ job: [() => new Response('{"status":', { status: 200 }), done], result: [ok] });
    await expect(run(d.api)).rejects.toThrow(MOUNT_WORDS.internal);
    expect(d.calls.filter((x) => x === 'GET /api/jobs/j').length).toBe(1);
    expect(d.calls.at(-1)).toBe('DELETE /api/jobs/j');
  });

  it('a job that ended on the mount (failed, or done and fetched) is not deleted', async () => {
    const failed = Object.assign(fakeApi([{ status: 'failed', failure: { reason: 'r', message: 'm' } }]), { cancel: vi.fn(async () => {}) });
    await expect(runCheck(failed, pdf, async () => 't', { onStage: () => {}, sleep: async () => {} })).rejects.toThrow('m');
    expect(failed.cancel).not.toHaveBeenCalled();
    const done = Object.assign(fakeApi([{ status: 'done' }], 'x'), { cancel: vi.fn(async () => {}) });
    await runCheck(done, pdf, async () => 't', { onStage: () => {} });
    expect(done.cancel).not.toHaveBeenCalled();
  });

  it('R3.1-4 and R3.1-6: a session that ends during the check, or a cancel after it ended, deletes the job with the last token used', async () => {
    const api = Object.assign(fakeApi([{ stage: 'reading' }]), { cancel: vi.fn(async () => {}) });
    let calls = 0;
    const token = async () => (++calls <= 2 ? 'tok-1' : null);
    await expect(runCheck(api, pdf, token, { onStage: () => {}, sleep: async () => {} })).rejects.toThrow(SESSION_ENDED);
    expect(api.cancel).toHaveBeenCalledWith('j', 'tok-1');
    const ac = new AbortController();
    const api2 = Object.assign(fakeApi([{ stage: 'reading' }]), { cancel: vi.fn(async () => {}) });
    let n = 0;
    const p = runCheck(api2, pdf, async () => (++n <= 2 ? 'tok-2' : null), { onStage: () => {}, signal: ac.signal, sleep: async () => ac.abort() });
    await expect(p).rejects.toThrow(MOUNT_WORDS.cancelled);
    expect(api2.cancel).toHaveBeenCalledWith('j', 'tok-2');
  });

  it('R3.1-4: an abort while the result downloads gives no result, and deletes the job', async () => {
    const ac = new AbortController();
    const api = Object.assign(fakeApi([{ status: 'done' }], 'the result'), { cancel: vi.fn(async () => {}) });
    api.result = async () => {
      ac.abort();
      return 'the result';
    };
    await expect(runCheck(api, pdf, async () => 't', { onStage: () => {}, signal: ac.signal })).rejects.toThrow(MOUNT_WORDS.cancelled);
    expect(api.cancel).toHaveBeenCalledWith('j', 't');
  });

  it('waits a second between polls by default', async () => {
    vi.useFakeTimers();
    try {
      const p = runCheck(fakeApi([{ stage: 'reading' }, { status: 'done' }], 'x'), pdf, async () => 't', { onStage: () => {} });
      await vi.advanceTimersByTimeAsync(1000);
      expect(await p).toBe('x');
    } finally {
      vi.useRealTimers();
    }
  });
});
