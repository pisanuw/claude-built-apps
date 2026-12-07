import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { gzipSync } from 'node:zlib';
import { createApp, errorKind, errorPlace, readCookie } from '../src/app.js';
import { primeFactors } from '../src/game.js';
import { MemoryActivityStore } from '../src/store.js';
import { DIGEST_EVERY_MS, NoopEmailer, sendDigest, type Emailer } from '../src/email.js';

const secret = 'test-secret';

function makeApp(overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  // Deterministic rng so the served mult problem is known: factors at min (10x10).
  return createApp({
    store: new MemoryActivityStore(),
    emailer: new NoopEmailer(),
    cookieSecret: secret,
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

});

describe('the idle digest', () => {
  const IDLE_MS = 15 * 60 * 1000;
  const MIN = 60_000;
  /** An emailer that keeps what it was asked to send. */
  function keeping() {
    const sent: { subject: string; text: string }[] = [];
    const emailer: Emailer = {
      enabled: true,
      async send(subject, text) {
        sent.push({ subject, text });
      },
    };
    return { emailer, sent };
  }
  /** The background sweep, as serve.ts runs it: once a minute from `from` to `to`. */
  async function sweeps(store: MemoryActivityStore, emailer: Emailer, from: number, to: number): Promise<void> {
    for (let t = from; t <= to; t += MIN) await sendDigest(store, emailer, IDLE_MS, t);
  }

  it('1,000 idle players who each answered once give one email in 15 minutes: the count, 20 lines, "and 980 more"', async () => {
    let clock = 0;
    const store = new MemoryActivityStore();
    const { emailer, sent } = keeping();
    const app = makeApp({ store, emailer, now: () => clock });
    for (let i = 0; i < 1000; i++) {
      const cookie = cookieFrom(await request(app).get('/api/state'));
      expect((await request(app).post('/api/answer').set('Cookie', cookie).send({ answer: 100 })).status).toBe(200);
    }
    // A request never sends: not while the players play, nor once they are idle.
    clock = 20 * MIN;
    await request(app).get('/api/state');
    expect(sent).toEqual([]);
    // The sweep runs every minute for a quarter of an hour: one email.
    await sweeps(store, emailer, 20 * MIN, 20 * MIN + DIGEST_EVERY_MS - MIN);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe('1000 players stopped playing');
    const lines = sent[0].text.split('\n');
    expect(lines[0]).toBe('1000 players stopped answering multiplication problems since the last digest.');
    const players = lines.filter((l) => l.startsWith('Anonymous player '));
    expect(players).toHaveLength(20);
    for (const l of players) expect(l).toMatch(/^Anonymous player [0-9a-f]{8}: their streak when they stopped was 1; idle for about 20 minute\(s\); last active 1970-01-01T00:00:00\.000Z\.$/);
    expect(lines.at(-1)).toBe('and 980 more');
    expect(lines).toHaveLength(1 + 1 + 20 + 1);
    // They were in a digest that was sent: none of them is in another one.
    await sweeps(store, emailer, 20 * MIN + DIGEST_EVERY_MS, 20 * MIN + 3 * DIGEST_EVERY_MS);
    expect(sent).toHaveLength(1);
  }, 60_000);

  it('a visitor who never answered is never in a digest, whatever else they did', async () => {
    let clock = 0;
    const store = new MemoryActivityStore();
    const { emailer, sent } = keeping();
    const app = makeApp({ store, emailer, now: () => clock });
    // A loads the page twice and changes the mode; B answers once.
    const a = cookieFrom(await request(app).get('/api/state'));
    await request(app).get('/api/state').set('Cookie', a);
    await request(app).post('/api/mode').set('Cookie', a).send({ mode: 'mult' });
    const b = cookieFrom(await request(app).get('/api/state'));
    await request(app).post('/api/answer').set('Cookie', b).send({ answer: 1 });
    const [idA, idB] = store.all().map((x) => x.id);
    clock = 20 * MIN;
    await sweeps(store, emailer, clock, clock + 3 * DIGEST_EVERY_MS);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe('1 player stopped playing');
    expect(sent[0].text).toContain(`Anonymous player ${idB.slice(0, 8)}:`);
    expect(sent.map((x) => x.text).join('')).not.toContain(idA.slice(0, 8));
  });

  it('a failed send carries its players to the next digest', async () => {
    let clock = 0;
    const store = new MemoryActivityStore();
    let fail = true;
    const sent: string[] = [];
    const emailer: Emailer = {
      enabled: true,
      async send(_subject, text) {
        if (fail) throw new Error('Resend down');
        sent.push(text);
      },
    };
    const app = makeApp({ store, emailer, now: () => clock });
    const a = cookieFrom(await request(app).get('/api/state'));
    await request(app).post('/api/answer').set('Cookie', a).send({ answer: 100 });
    clock = 20 * MIN;
    expect(await sendDigest(store, emailer, IDLE_MS, clock)).toBe(0);
    // Another player stops meanwhile; the provider answers again.
    const b = cookieFrom(await request(app).get('/api/state'));
    await request(app).post('/api/answer').set('Cookie', b).send({ answer: 100 });
    fail = false;
    await sweeps(store, emailer, clock + MIN, clock + DIGEST_EVERY_MS - MIN);
    expect(sent).toEqual([]);
    clock += DIGEST_EVERY_MS;
    expect(await sendDigest(store, emailer, IDLE_MS, clock)).toBe(2);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^2 players stopped/);
    expect(store.all()).toEqual([]);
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

  it('a body that is not the compression it says is a JSON 400 and no log line', async () => {
    const lines: string[] = [];
    const app = makeApp({ log: (l) => lines.push(l) });
    const body = Buffer.from('{"answer":1}');
    const cases: [string, Buffer][] = [
      ['gzip', body],
      ['gzip', gzipSync(body).subarray(0, 12)],
      ['deflate', Buffer.from('xyz')],
    ];
    for (const [encoding, bytes] of cases) {
      const r = await request(app).post('/api/answer').set('content-type', 'application/json').set('content-encoding', encoding).send(bytes);
      expect(r.status, encoding).toBe(400);
      expect(r.body).toEqual({ error: 'The request could not be read.' });
    }
    // A route's error with a code of zlib's form but a type of its own is not the parser's.
    const store = new MemoryActivityStore();
    const app2 = makeApp({ store, log: (l) => lines.push(l) });
    store.touch = () => {
      throw Object.assign(new Error('x'), { status: 400, code: 'Z_DATA_ERROR', type: 'mine' });
    };
    expect((await request(app2).get('/api/state')).status).toBe(500);
    expect(lines).toHaveLength(1);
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
