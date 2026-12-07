import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp, errorKind, errorPlace, readCookie } from '../src/app.js';
import { primeFactors } from '../src/game.js';
import { MemoryActivityStore } from '../src/store.js';
import { NoopEmailer, sweepIdle, type Emailer } from '../src/email.js';

const secret = 'test-secret';

function makeApp(overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  // Deterministic rng so the served mult problem is known: factors at min (10x10).
  return createApp({
    store: new MemoryActivityStore(),
    emailer: new NoopEmailer(),
    cookieSecret: secret,
    idleMs: 15 * 60 * 1000,
    rng: () => 0,
    ...overrides,
  });
}

// rng that works for both initial mult game (pos 0-1) and factor mode (pos 2+).
// Pos 2-5 cycle as [0.25,0.16,0.2,0.24] producing n=2431 (11*13*17).
function makeFactorRng() {
  const cycle = [0.25, 0.16, 0.2, 0.24];
  let i = 0;
  return () => {
    if (i < 2) { i++; return 0; } // initial mult problem: a=10, b=10
    return cycle[(i++ - 2) % 4];
  };
}

/** Pull the mstreak cookie out of a set-cookie header for the next request. */
function cookieFrom(res: request.Response): string {
  const set = res.headers['set-cookie'];
  const arr = Array.isArray(set) ? set : [set];
  return arr.map((c) => c.split(';')[0]).join('; ');
}

describe('GET /api/health', () => {
  it('reports status and email flag', async () => {
    const res = await request(makeApp()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.email).toBe(false);
  });
});

describe('GET /api/state', () => {
  it('starts a new mult game with a problem and sets a cookie', async () => {
    const res = await request(makeApp()).get('/api/state');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('playing');
    expect(res.body.mode).toBe('mult');
    expect(res.body.streak).toBe(0);
    expect(res.body.problem).toEqual({ type: 'mult', a: 10, b: 10 }); // rng=0
    expect(res.headers['set-cookie']).toBeTruthy();
  });
});

describe('POST /api/answer – mult mode', () => {
  it('rejects answering with no cookie', async () => {
    const res = await request(makeApp()).post('/api/answer').send({ answer: 100 });
    expect(res.status).toBe(400);
  });

  it('increments the streak on a correct answer', async () => {
    const app = makeApp();
    const start = await request(app).get('/api/state');
    const cookie = cookieFrom(start);
    const res = await request(app).post('/api/answer').set('Cookie', cookie).send({ answer: 100 });
    expect(res.body.outcome).toBe('correct');
    expect(res.body.streak).toBe(1);
  });

  it('resets the streak and reveals the answer when wrong', async () => {
    const app = makeApp();
    const cookie = cookieFrom(await request(app).get('/api/state'));
    const res = await request(app).post('/api/answer').set('Cookie', cookie).send({ answer: 99 });
    expect(res.body.outcome).toBe('wrong');
    expect(res.body.streak).toBe(0);
    expect(res.body.correctValue).toBe(100);
    expect(res.body.correctFactors).toBeUndefined();
  });

  it('declares a win and locks out after 10 correct in a row', async () => {
    const app = makeApp();
    let cookie = cookieFrom(await request(app).get('/api/state'));
    let last: request.Response | null = null;
    for (let i = 0; i < 10; i++) {
      const res = await request(app).post('/api/answer').set('Cookie', cookie).send({ answer: 100 });
      cookie = cookieFrom(res) || cookie;
      last = res;
    }
    expect(last?.body.outcome).toBe('won');
    expect(last?.body.status).toBe('locked');
    expect(last?.body.streak).toBe(10);
    expect(last?.body.lockoutRemainingMs).toBeGreaterThan(0);
  });

  it('refuses further play while locked', async () => {
    const app = makeApp();
    let cookie = cookieFrom(await request(app).get('/api/state'));
    for (let i = 0; i < 10; i++) {
      const res = await request(app).post('/api/answer').set('Cookie', cookie).send({ answer: 100 });
      cookie = cookieFrom(res) || cookie;
    }
    const after = await request(app).post('/api/answer').set('Cookie', cookie).send({ answer: 100 });
    expect(after.body.status).toBe('locked');
  });

  it('triggers an idle email via the request sweep', async () => {
    let clock = 0;
    const sent: string[] = [];
    const emailer: Emailer = {
      enabled: true,
      async send(subject) {
        sent.push(subject);
      },
    };
    const app = makeApp({ emailer, now: () => clock });
    const a = cookieFrom(await request(app).get('/api/state'));
    await request(app).post('/api/answer').set('Cookie', a).send({ answer: 100 });
    clock = 20 * 60 * 1000;
    await request(app).get('/api/state');
    expect(sent.length).toBeGreaterThanOrEqual(1);
  });
});

describe('the idle email on a request', () => {
  const IDLE_MS = 15 * 60 * 1000;
  /** An emailer whose sends end only when the test says so. */
  function heldEmailer() {
    const sends: { subject: string; done: () => void; fail: () => void }[] = [];
    const emailer: Emailer = {
      enabled: true,
      send: (subject) =>
        new Promise<void>((resolve, reject) => sends.push({ subject, done: resolve, fail: () => reject(new Error('Resend down')) })),
    };
    return { emailer, sends };
  }
  const turn = () => new Promise((r) => setImmediate(r));

  it('the request answers without waiting for the sends, and a failed send never reaches it', async () => {
    let clock = 0;
    const lines: string[] = [];
    const { emailer, sends } = heldEmailer();
    const app = makeApp({ emailer, now: () => clock, log: (l) => lines.push(l) });
    await request(app).get('/api/state');
    clock = 20 * 60 * 1000;
    // The provider never answers this send: the request is answered all the same.
    const answered = await Promise.race([
      request(app).get('/api/state').then((r) => r.status),
      new Promise((r) => setTimeout(() => r('still waiting'), 2_000)),
    ]);
    expect(answered).toBe(200);
    expect(sends).toHaveLength(1);
    sends[0].fail();
    await turn();
    expect(lines).toEqual([]);
    expect((await request(app).get('/api/health')).status).toBe(200);
  });

  it("the request's sweep and the 60-second sweep send one email for one idle player", async () => {
    let clock = 0;
    const store = new MemoryActivityStore();
    const { emailer, sends } = heldEmailer();
    const app = makeApp({ store, emailer, now: () => clock });
    await request(app).get('/api/state');
    clock = 20 * 60 * 1000;
    // A second visitor: the request's sweep starts the first player's email and does not wait for it.
    expect((await request(app).get('/api/state')).status).toBe(200);
    expect(sends).toHaveLength(1);
    // The 60-second sweep runs while that send is under way (serve.ts gives it the same store).
    const background = sweepIdle(store, emailer, IDLE_MS, clock);
    expect(sends).toHaveLength(1);
    sends[0].done();
    expect(await background).toBe(0);
    await turn();
    expect(store.idleUnnotified(IDLE_MS, clock)).toEqual([]);
    // And after it, no sweep sends it again.
    expect(await sweepIdle(store, emailer, IDLE_MS, clock + 60_000)).toBe(0);
    expect(sends).toHaveLength(1);
  });

  it('a sweep that fails is one log line, never the request’s', async () => {
    const clock = 0;
    const lines: string[] = [];
    const store = new MemoryActivityStore();
    const { emailer } = heldEmailer();
    const app = makeApp({ store, emailer, now: () => clock, log: (l) => lines.push(l) });
    store.idleUnnotified = () => {
      throw new RangeError('visitor-secret-sweep');
    };
    const r = await request(app).get('/api/state');
    expect(r.status).toBe(200);
    expect(r.headers['set-cookie']).toBeTruthy();
    await turn();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^mult-streak: the idle email sweep failed \(RangeError at \/[\w./-]+\/app\.test\.ts:\d+:\d+\)$/);
    // A log that throws there is dropped too.
    const quiet = makeApp({ store, emailer, now: () => clock, log: () => { throw new Error('log'); } });
    expect((await request(quiet).get('/api/state')).status).toBe(200);
    await turn();
  });
});

describe('POST /api/mode', () => {
  it('rejects mode change with no cookie', async () => {
    const res = await request(makeApp()).post('/api/mode').send({ mode: 'factor' });
    expect(res.status).toBe(400);
  });

  it('rejects an invalid mode value', async () => {
    const app = makeApp();
    const cookie = cookieFrom(await request(app).get('/api/state'));
    const res = await request(app).post('/api/mode').set('Cookie', cookie).send({ mode: 'divide' });
    expect(res.status).toBe(400);
  });

  it('switches to factor mode when streak is 0', async () => {
    const app = makeApp({ rng: makeFactorRng() });
    const cookie = cookieFrom(await request(app).get('/api/state'));
    const res = await request(app)
      .post('/api/mode').set('Cookie', cookie).send({ mode: 'factor' });
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('factor');
    expect(res.body.problem.type).toBe('factor');
    expect(res.body.problem.n).toBeGreaterThanOrEqual(1_000);
    expect(res.body.problem.n).toBeLessThanOrEqual(1_000_000);
  });

  it('switches back to mult mode', async () => {
    const app = makeApp({ rng: makeFactorRng() });
    const cookie = cookieFrom(await request(app).get('/api/state'));
    const modeRes = await request(app)
      .post('/api/mode').set('Cookie', cookie).send({ mode: 'factor' });
    const factorCookie = cookieFrom(modeRes) || cookie;
    const res = await request(app)
      .post('/api/mode').set('Cookie', factorCookie).send({ mode: 'mult' });
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('mult');
    expect(res.body.problem.type).toBe('mult');
  });

  it('rejects mode change when streak > 0', async () => {
    const app = makeApp();
    let cookie = cookieFrom(await request(app).get('/api/state'));
    const answerRes = await request(app)
      .post('/api/answer').set('Cookie', cookie).send({ answer: 100 });
    cookie = cookieFrom(answerRes) || cookie;
    const res = await request(app)
      .post('/api/mode').set('Cookie', cookie).send({ mode: 'factor' });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/answer – factor mode', () => {
  it('accepts a correct prime factorization', async () => {
    const app = makeApp({ rng: makeFactorRng() });
    const init = cookieFrom(await request(app).get('/api/state'));
    const modeRes = await request(app)
      .post('/api/mode').set('Cookie', init).send({ mode: 'factor' });
    const cookie = cookieFrom(modeRes) || init;
    const n = modeRes.body.problem.n;
    const answer = primeFactors(n).join('*');

    const res = await request(app)
      .post('/api/answer').set('Cookie', cookie).send({ answer });
    expect(res.body.outcome).toBe('correct');
    expect(res.body.streak).toBe(1);
    expect(res.body.mode).toBe('factor');
  });

  it('resets streak and reveals factorization on wrong answer', async () => {
    const app = makeApp({ rng: makeFactorRng() });
    const init = cookieFrom(await request(app).get('/api/state'));
    const modeRes = await request(app)
      .post('/api/mode').set('Cookie', init).send({ mode: 'factor' });
    const cookie = cookieFrom(modeRes) || init;
    const n = modeRes.body.problem.n;

    const res = await request(app)
      .post('/api/answer').set('Cookie', cookie).send({ answer: 'wrong' });
    expect(res.body.outcome).toBe('wrong');
    expect(res.body.streak).toBe(0);
    expect(res.body.correctValue).toBe(n);
    expect(Array.isArray(res.body.correctFactors)).toBe(true);
    expect(res.body.correctFactors.length).toBeGreaterThanOrEqual(2);
  });

  it('wins after 10 correct factor answers', async () => {
    const app = makeApp({ rng: makeFactorRng() });
    const init = cookieFrom(await request(app).get('/api/state'));
    const modeRes = await request(app)
      .post('/api/mode').set('Cookie', init).send({ mode: 'factor' });
    let cookie = cookieFrom(modeRes) || init;
    let last: request.Response | null = null;

    for (let i = 0; i < 10; i++) {
      const n = last ? last.body.problem.n : modeRes.body.problem.n;
      const answer = primeFactors(n).join('*');
      const res = await request(app).post('/api/answer').set('Cookie', cookie).send({ answer });
      cookie = cookieFrom(res) || cookie;
      last = res;
    }
    expect(last?.body.outcome).toBe('won');
    expect(last?.body.streak).toBe(10);
    expect(last?.body.status).toBe('locked');
  });
});

describe('readCookie', () => {
  it('reads the game cookie among others, decoded, as before', () => {
    expect(readCookie(undefined)).toBeUndefined();
    expect(readCookie('')).toBeUndefined();
    expect(readCookie('mstreak=abc.def')).toBe('abc.def');
    expect(readCookie('theme=dark; mstreak=a%2Eb%3D')).toBe('a.b=');
    expect(readCookie('theme=dark')).toBeUndefined();
  });

  it('a value that does not decode is no cookie, in every form', () => {
    for (const bad of ['%', '%zz', '%E0%A4%A', 'abc%', '%C3%28', 'a.b%ZZ'])
      expect(readCookie(`mstreak=${bad}`), bad).toBeUndefined();
    expect(readCookie('theme=dark; mstreak=%; lang=en')).toBeUndefined();
  });

  it('another cookie that does not decode is not read at all', () => {
    expect(readCookie('other=%; mstreak=abc.def')).toBe('abc.def');
  });
});

describe('errorKind', () => {
  it('names an error by a plain-word name, never its message', () => {
    expect(errorKind(new RangeError('secret'))).toBe('RangeError');
    expect(errorKind('secret')).toBe('string');
    expect(errorKind(undefined)).toBe('undefined');
    for (const name of [undefined, 42, 'X\nforged line', ''])
      expect(errorKind(Object.assign(new Error('secret'), { name })), String(name)).toBe('Error');
    const odd = new Error('secret');
    Object.defineProperty(odd, 'name', { get: () => { throw new Error('getter'); } });
    expect(errorKind(odd)).toBe('unknown');
  });
});

const SECRET_PLACE = 'visitor-secret-place';

describe('a request the routes cannot serve', () => {
  const SECRET = 'visitor-secret-123';

  it('a game cookie that does not decode starts a new game (GET) and is no game (POST)', async () => {
    const lines: string[] = [];
    const app = makeApp({ log: (l) => lines.push(l) });
    for (const bad of ['%', '%E0%A4%A']) {
      const state = await request(app).get('/api/state').set('Cookie', `mstreak=${bad}`);
      expect(state.status).toBe(200);
      expect(state.body.status).toBe('playing');
      expect(state.headers['set-cookie']).toBeTruthy();
      expect((await request(app).post('/api/answer').set('Cookie', `mstreak=${bad}`).send({ answer: 1 })).status).toBe(400);
      expect((await request(app).post('/api/mode').set('Cookie', `mstreak=${bad}`).send({ mode: 'factor' })).status).toBe(400);
    }
    expect(lines).toEqual([]);
  });

  it('a store that throws: each route answers a JSON 500 and logs the kind only', async () => {
    const lines: string[] = [];
    const store = new MemoryActivityStore();
    const app = makeApp({ store, log: (l) => lines.push(l) });
    const cookie = cookieFrom(await request(app).get('/api/state'));
    store.touch = () => {
      throw new TypeError(`disk full at ${SECRET}`);
    };
    const answers = [
      await request(app).get('/api/state').set('Cookie', cookie),
      await request(app).post('/api/answer').set('Cookie', cookie).send({ answer: 100 }),
      // 'mult' again: the test's rng of 0 never finds a factor problem.
      await request(app).post('/api/mode').set('Cookie', cookie).send({ mode: 'mult' }),
    ];
    for (const r of answers) {
      expect(r.status).toBe(500);
      expect(r.type).toBe('application/json');
      expect(r.body).toEqual({ error: 'Something went wrong. Reload to try again.' });
      // The cookie the route staged before the store failed is not sent: the game has not moved on.
      expect(r.headers['set-cookie']).toBeUndefined();
    }
    expect(lines).toHaveLength(3);
    for (const l of lines) expect(l).toMatch(/^mult-streak: a request failed \(TypeError at \/[\w./-]+\/app\.test\.ts:\d+:\d+\)$/);
    expect(lines.join('')).not.toContain(SECRET);
    // The app goes on serving.
    expect((await request(app).get('/api/health')).status).toBe(200);
  });

  it('a body that is not JSON, or too large, is a JSON 4xx and no log line', async () => {
    const lines: string[] = [];
    const app = makeApp({ log: (l) => lines.push(l) });
    const bad = await request(app).post('/api/answer').set('content-type', 'application/json').send(`{"answer": ${SECRET}`);
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: 'The request could not be read.' });
    const big = await request(app).post('/api/answer').set('content-type', 'application/json').send(JSON.stringify({ answer: 'x'.repeat(17 * 1024) }));
    expect(big.status).toBe(413);
    expect(JSON.stringify(big.body)).not.toContain(SECRET);
    expect(lines).toEqual([]);
  });

  it('without a log given, the line goes to console.error', async () => {
    const store = new MemoryActivityStore();
    store.touch = () => {
      throw new Error(SECRET);
    };
    const seen: unknown[][] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void seen.push(a);
    try {
      expect((await request(makeApp({ store })).get('/api/state')).status).toBe(500);
    } finally {
      console.error = orig;
    }
    expect(seen).toHaveLength(1);
    expect(seen[0]).toHaveLength(1);
    expect(seen[0][0]).toMatch(/^mult-streak: a request failed \(Error at \/[\w./-]+\/app\.test\.ts:\d+:\d+\)$/);
  });

  it('a route error that carries a 4xx status of its own is a 500 and a log line, not the visitor\'s fault', async () => {
    const lines: string[] = [];
    const store = new MemoryActivityStore();
    const app = makeApp({ store, log: (l) => lines.push(l) });
    store.touch = () => {
      throw Object.assign(new Error(SECRET), { status: 429, statusCode: 429 });
    };
    const r = await request(app).get('/api/state');
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: 'Something went wrong. Reload to try again.' });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^mult-streak: a request failed \(Error at /);
    // A type that is not the body parser's own is not read as one either.
    store.touch = () => {
      throw Object.assign(new Error(SECRET), { status: 400, type: 'entity.parse.failed.by.me', expose: true });
    };
    expect((await request(app).get('/api/state')).status).toBe(500);
    expect(lines).toHaveLength(2);
  });

  it('a signature of the right length in characters but not in bytes is no game, in every form', async () => {
    const lines: string[] = [];
    const app = makeApp({ log: (l) => lines.push(l) });
    const sig = (c: string) => `abc.${c}${'a'.repeat(42)}`;
    // Percent-encoded (two and three bytes in UTF-8), and the raw byte, which the server reads as one character.
    for (const cookie of [`mstreak=${sig('%C3%A9')}`, `mstreak=${sig('%E2%82%AC')}`, `mstreak=${sig('\u00e9')}`]) {
      const state = await request(app).get('/api/state').set('Cookie', cookie);
      expect(state.status, cookie).toBe(200);
      expect(state.body.status).toBe('playing');
      expect(state.body.streak).toBe(0);
      expect(state.headers['set-cookie']).toBeTruthy();
      const answer = await request(app).post('/api/answer').set('Cookie', cookie).send({ answer: 100 });
      expect(answer.status).toBe(400);
      expect(answer.body).toEqual({ error: 'No game in progress. Reload to start.' });
      const mode = await request(app).post('/api/mode').set('Cookie', cookie).send({ mode: 'factor' });
      expect(mode.status).toBe(400);
      expect(mode.body).toEqual({ error: 'No game in progress. Reload to start.' });
    }
    expect(lines).toEqual([]);
  });

  it('an answer that is not a string or a number is a wrong answer, in both modes', async () => {
    const lines: string[] = [];
    const app = makeApp({ log: (l) => lines.push(l) });
    const cookie = cookieFrom(await request(app).get('/api/state'));
    for (const answer of [{ toString: 0 }, { valueOf: 0, toString: 0 }, [100], true, null]) {
      const r = await request(app).post('/api/answer').set('Cookie', cookie).send({ answer });
      expect(r.status, JSON.stringify(answer)).toBe(200);
      expect(r.body.outcome).toBe('wrong');
      expect(r.body.correctValue).toBe(100);
    }
    // Factor mode reads the answer as text: the same object is a wrong answer there too.
    const factorApp = makeApp({ rng: makeFactorRng(), log: (l) => lines.push(l) });
    let fc = cookieFrom(await request(factorApp).get('/api/state'));
    fc = cookieFrom(await request(factorApp).post('/api/mode').set('Cookie', fc).send({ mode: 'factor' })) || fc;
    const f = await request(factorApp).post('/api/answer').set('Cookie', fc).send({ answer: { toString: 0 } });
    expect(f.status).toBe(200);
    expect(f.body.outcome).toBe('wrong');
    expect(f.body.correctFactors).toEqual(primeFactors(2431));
    expect(lines).toEqual([]);
  });
});

describe('errorPlace', () => {
  it('names the first source frame as path:line:col, never the message', () => {
    expect(errorPlace(new Error(SECRET_PLACE))).toMatch(/^\/[\w./-]+app\.test\.ts:\d+:\d+$/);
    const own = new Error('m');
    own.stack = 'Error: m\n    at f (/app/src/a.ts:3:4)';
    expect(errorPlace(own)).toBe('/app/src/a.ts:3:4');
    const forged = new Error(`x\n    at /evil/${SECRET_PLACE}.ts:1:1`);
    forged.stack = `Error: x\n    at /evil/${SECRET_PLACE}.ts:1:1\n    at foo (node:internal/x:1:1)`;
    expect(errorPlace(forged)).toBeNull();
    const empty = new Error();
    empty.stack = 'Error\n    at f (/app/src/c.ts:7:8)';
    expect(errorPlace(empty)).toBe('/app/src/c.ts:7:8');
    expect(errorPlace(SECRET_PLACE)).toBeNull();
    expect(errorPlace(Object.assign(new Error('m'), { stack: undefined }))).toBeNull();
    own.stack = 'not a stack';
    expect(errorPlace(own)).toBeNull();
    const odd = new Error('m');
    Object.defineProperty(odd, 'name', { get: () => { throw new Error('getter'); } });
    expect(errorPlace(odd)).toBeNull();
  });

  it('reads past the code Node puts after the name of its own errors', () => {
    let thrown: unknown;
    try {
      Buffer.alloc('a' as unknown as number);
    } catch (e) {
      thrown = e;
    }
    expect((thrown as { code?: string }).code).toBe('ERR_INVALID_ARG_TYPE');
    expect(errorPlace(thrown)).toMatch(/^\/[\w./-]+app\.test\.ts:\d+:\d+$/);
    const coded = Object.assign(new Error('m'), { code: 'ERR_X' });
    coded.stack = 'Error [ERR_X]: m\n    at f (/app/src/d.js:1:2)';
    expect(errorPlace(coded)).toBe('/app/src/d.js:1:2');
    // A code that is not a plain code is not part of any head.
    const bad = Object.assign(new Error('m'), { code: 'x]: m\n' });
    bad.stack = 'Error [x]: m\n]: m\n    at f (/app/src/d.js:1:2)';
    expect(errorPlace(bad)).toBeNull();
  });
});
