import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_ANSWER_BYTES,
  NOT_REACHED_APPS,
  OUTSIDE_APPS,
  OUTSIDE_TIMEOUT_MS,
  forgetOutside,
  forgetUrlOk,
  listNames,
  type OutsideApp,
} from '../src/account/outside-apps.ts';
import { isAppLabel } from '../src/signin/validate.ts';

const AM = OUTSIDE_APPS[0];
const TOKEN = 'aa.bb.cc';

/** An answer of exactly `size` bytes: {"forgotten":true,"pad":"xxx..."}. */
function answerOf(size: number): string {
  const bare = JSON.stringify({ forgotten: true, pad: '' });
  return JSON.stringify({ forgotten: true, pad: 'x'.repeat(size - bare.length) });
}

function answering(make: () => Response) {
  const seen: RequestInit[] = [];
  const f = (async (_url: RequestInfo | URL, init: RequestInit = {}) => {
    seen.push(init);
    return make();
  }) as typeof fetch;
  return { f, seen };
}

afterEach(() => vi.restoreAllMocks());

describe('the list of outside apps', () => {
  it('starts with Autocomplete Mess, at its hintwise.org forget address', () => {
    expect(AM).toEqual({ label: 'autocomplete-mess', name: 'Autocomplete Mess', forgetUrl: 'https://autocomplete-mess.hintwise.org/api/forget' });
  });
  it('lists only apps on the sign-in allow-list, each at its own https://<label>.hintwise.org address, once', () => {
    for (const app of OUTSIDE_APPS) {
      expect(forgetUrlOk(app)).toBe(true);
      expect(isAppLabel(app.label)).toBe(true);
    }
    const labels = [...OUTSIDE_APPS, ...NOT_REACHED_APPS].map((a) => a.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
  it('refuses any other address', () => {
    const at = (forgetUrl: string, label = 'autocomplete-mess'): OutsideApp => ({ label, name: 'x', forgetUrl });
    expect(forgetUrlOk(at('https://autocomplete-mess.hintwise.org/api/forget'))).toBe(true);
    for (const url of [
      'http://autocomplete-mess.hintwise.org/api/forget',
      'https://autocomplete-mess.hintwise.org',
      'https://autocomplete-mess.hintwise.org:8443/api/forget',
      'https://autocomplete-mess.hintwise.org/api/forget#x',
      'https://autocomplete-mess.hintwise.org/api/../forget',
      'https://a.autocomplete-mess.hintwise.org/api/forget',
      'https://autocomplete-mess.netlify.app/api/forget',
      'https://autocomplete-mess.hintwise.org\\@evil.example/api/forget',
      'HTTPS://AUTOCOMPLETE-MESS.HINTWISE.ORG/api/forget',
    ]) {
      expect(forgetUrlOk(at(url))).toBe(false);
    }
    expect(forgetUrlOk(at('https://www.hintwise.org/api/forget', 'www'))).toBe(false);
  });
  it('refuses a label that is not on the sign-in allow-list, even in the right shape', () => {
    for (const label of ['autocomplete-mes', '-', 'upvoteme', 'chesstd', 'retired-app']) {
      expect(forgetUrlOk({ label, name: 'x', forgetUrl: `https://${label}.hintwise.org/api/forget` })).toBe(false);
    }
    // One on the allow-list from this repository's target.yml files passes the same check.
    expect(forgetUrlOk({ label: 'share-a-deck', name: 'x', forgetUrl: 'https://share-a-deck.hintwise.org/api/forget' })).toBe(true);
  });
});

describe('listNames', () => {
  it('joins names as a sentence does', () => {
    const n = (...names: string[]) => names.map((name) => ({ label: name.toLowerCase(), name }));
    expect(listNames([])).toBe('');
    expect(listNames(n('A'))).toBe('A');
    expect(listNames(n('A', 'B'))).toBe('A and B');
    expect(listNames(n('A', 'B', 'C'))).toBe('A, B and C');
    expect(listNames(n('A', 'B', 'C'), 'or')).toBe('A, B or C');
    expect(listNames(n('A'), 'or')).toBe('A');
  });
});

describe('forgetOutside', () => {
  it('waits at most OUTSIDE_TIMEOUT_MS by default', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const { f, seen } = answering(() => new Response('{"forgotten":false,"onBoard":false}', { status: 200 }));
    expect(await forgetOutside(f, TOKEN)).toEqual([{ app: AM, failure: null }]);
    expect(timeout).toHaveBeenCalledWith(OUTSIDE_TIMEOUT_MS);
    expect(seen[0].signal?.aborted).toBe(false);
    expect(OUTSIDE_TIMEOUT_MS).toBe(8_000);
  });

  it('reads an answer up to MAX_ANSWER_BYTES, and no further', async () => {
    expect(answerOf(MAX_ANSWER_BYTES)).toHaveLength(MAX_ANSWER_BYTES);
    const at = answering(() => new Response(answerOf(MAX_ANSWER_BYTES), { status: 200 }));
    expect((await forgetOutside(at.f, TOKEN))[0].failure).toBeNull();
    const over = answering(() => new Response(answerOf(MAX_ANSWER_BYTES + 1), { status: 200 }));
    expect((await forgetOutside(over.f, TOKEN))[0].failure).toBe('bad-answer');
    // A Content-Length over the cap is refused before the body is read.
    const declared = answering(() => new Response('{"forgotten":true}', { status: 200, headers: { 'content-length': String(MAX_ANSWER_BYTES + 1) } }));
    expect((await forgetOutside(declared.f, TOKEN))[0].failure).toBe('bad-answer');
  });

  it('counts a 200 as done only with a boolean forgotten', async () => {
    for (const [text, failure] of [
      ['{"forgotten":true}', null],
      ['{"forgotten":false}', null],
      ['{"forgotten":1}', 'bad-answer'],
      ['[true]', 'bad-answer'],
      ['"forgotten"', 'bad-answer'],
      ['{"forgotten":tru', 'bad-answer'],
    ] as [string, string | null][]) {
      const { f } = answering(() => new Response(text, { status: 200 }));
      expect((await forgetOutside(f, TOKEN))[0].failure).toBe(failure);
    }
  });

  it('counts another 2xx as a failure, and lets go of its body', async () => {
    const cancel = vi.fn(async () => undefined);
    const body = new ReadableStream({ cancel });
    const { f } = answering(() => new Response(body, { status: 202 }));
    expect((await forgetOutside(f, TOKEN))[0].failure).toBe('HTTP 202');
    expect(cancel).toHaveBeenCalled();
  });

  it('tells a timeout or an abort from a network failure', async () => {
    for (const [err, failure] of [
      [new DOMException('The operation timed out.', 'TimeoutError'), 'timeout'],
      [new DOMException('The operation was aborted.', 'AbortError'), 'timeout'],
      [new TypeError('fetch failed'), 'network'],
      [null, 'network'],
      ['redirect', 'network'],
    ] as [unknown, string][]) {
      const f = (async () => {
        throw err;
      }) as typeof fetch;
      expect((await forgetOutside(f, TOKEN))[0].failure).toBe(failure);
    }
  });

  it('asks nothing when there are no outside apps', async () => {
    const f = vi.fn() as unknown as typeof fetch;
    expect(await forgetOutside(f, TOKEN, { apps: [] })).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });
});
