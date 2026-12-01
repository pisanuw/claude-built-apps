/**
 * The bot sandbox: AC-10 (globals, Date, Math.random, S3-5 (g)), AC-11 (fuel),
 * AC-12 (memory), AC-13 (syntax errors and throws), and the fallbacks the
 * spike chose (AC-39 (h)): no BigInt, no code from strings, a sort that uses fuel.
 */
import { describe, expect, it } from 'vitest';
import { BotSandbox, findBigIntLiteral, MAX_ANSWER_CHARS, RULE_LIMITS, RULES } from '../src/core/index.ts';
import { bot, factory, house, play, replayOf, rng } from './helpers.ts';

/** The globals a bot may reach: `onTick` (its own) and the plain JavaScript built-ins, less the ones taken out. */
const ALLOWED = [
  'AggregateError', 'Array', 'ArrayBuffer', 'Boolean', 'DataView', 'Date', 'Error', 'EvalError', 'Float16Array', 'Float32Array',
  'Float64Array', 'Function', 'Infinity', 'Int16Array', 'Int32Array', 'Int8Array', 'InternalError', 'Iterator', 'JSON', 'Map',
  'Math', 'NaN', 'Number', 'Object', 'Promise', 'Proxy', 'RangeError', 'ReferenceError', 'Reflect', 'RegExp', 'Set',
  'SharedArrayBuffer', 'String', 'Symbol', 'SyntaxError', 'TypeError', 'URIError', 'Uint16Array', 'Uint32Array', 'Uint8Array',
  'Uint8ClampedArray', 'WeakMap', 'WeakSet', 'decodeURI', 'decodeURIComponent', 'encodeURI', 'encodeURIComponent', 'escape',
  'globalThis', 'isFinite', 'isNaN', 'onTick', 'parseFloat', 'parseInt', 'undefined', 'unescape',
];

async function sandbox(source = 'function onTick(view, api) {}', seed = 1, side: 0 | 1 = 0) {
  const loaded = BotSandbox.load(await factory(), source, { seed, side, info: { hello: 1 } });
  if (!loaded.ok) throw new Error(JSON.stringify(loaded));
  return loaded.sandbox;
}

function value(sb: BotSandbox, code: string): unknown {
  const r = sb.evalForTest(code);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return JSON.parse(r.json);
}

describe('AC-10: what a bot can reach', () => {
  it('lists exactly the allowed globals', async () => {
    const sb = await sandbox();
    expect(value(sb, 'Object.getOwnPropertyNames(globalThis).sort()')).toEqual([...ALLOWED].sort());
    sb.dispose();
  });

  it('has no host object, timer, WeakRef, FinalizationRegistry or Math.random (S3-5 (g))', async () => {
    const sb = await sandbox();
    const names = ['fetch', 'XMLHttpRequest', 'document', 'window', 'process', 'require', 'WebAssembly', 'setTimeout', 'setInterval', 'WeakRef', 'FinalizationRegistry', 'BigInt', 'eval', 'navigator', 'self', 'importScripts', 'postMessage', 'console'];
    expect(value(sb, `[${names.map((n) => `typeof ${n}`).join(',')}]`)).toEqual(names.map(() => 'undefined'));
    expect(value(sb, 'typeof Math.random')).toBe('undefined');
    expect(value(sb, 'try { Math.random(); "ran" } catch (e) { e.name }')).toBe('TypeError');
    sb.dispose();
  });

  it('refuses import(), static or dynamic', async () => {
    const sb = await sandbox();
    value(sb, 'var got = "pending"; import("fs").then(function () { got = "loaded"; }, function (e) { got = String(e); }); 0');
    expect(value(sb, 'got')).toMatch(/could not load module 'fs'/);
    const loaded = BotSandbox.load(await factory(), "import fs from 'fs';\nfunction onTick() {}", { seed: 1, side: 0, info: {} });
    expect(loaded.ok).toBe(false);
    if (!loaded.ok) expect(loaded.error.message).toMatch(/could not load module 'fs'/);
    sb.dispose();
  });

  it('makes no code from a string, by any route', async () => {
    const sb = await sandbox();
    for (const route of [
      'Function("return 1")()',
      'new Function("return 1")()',
      'globalThis.constructor.constructor("return process")()',
      '(function () {}).constructor("return 1")()',
      '(function* () {}).constructor("yield 1")',
      '(async function () {}).constructor("return 1")',
      '(async function* () {}).constructor("yield 1")',
      'Object.getPrototypeOf(function () {}).constructor("return 1")()',
    ]) {
      expect(value(sb, `try { ${route}; "made code" } catch (e) { e.message }`), route).toBe('Making code from a string is not available to bots');
    }
    expect(value(sb, '(function () {}) instanceof Function')).toBe(true);
    sb.dispose();
  });

  it('freezes Date to the epoch, the same on two runs and in any time zone', async () => {
    const code = '[new Date().getTime(), Date.now(), new Date().getHours(), new Date().getTimezoneOffset(), new Date(2020, 0, 1).getTime(), Date.parse("2020-01-01"), Date.parse("2020-01-01T00:00:00Z"), typeof Date(), new Date(5).getTime()]';
    const one = await sandbox();
    const two = await sandbox();
    const want = [0, 0, 0, 0, 1577836800000, null, 1577836800000, 'string', 5];
    expect(value(one, code)).toEqual(want);
    expect(value(two, code)).toEqual(want);
    expect(value(one, 'new Date().toString() === new Date(0).toUTCString()')).toBe(true);
    expect(value(one, 'new Date() instanceof Date && new Date().constructor === Date')).toBe(true);
    one.dispose();
    two.dispose();
  });

  it('hands onStart the start info and onTick the view and the frozen api', async () => {
    const sb = await sandbox('var info; function onStart(i) { info = i; } function onTick(view, api) { api.move(view.n, 1, 2); api.nope = 1; }');
    expect(value(sb, 'info')).toEqual({ hello: 1 });
    const r = sb.tick(JSON.stringify({ n: 7 }));
    expect(r.status).toBe('ok');
    expect(r.commands).toEqual([['move', 7, 1, 2]]);
    sb.dispose();
  });

  it('gives api.random a seeded integer below n, different for the two sides and the same on two runs', async () => {
    const src = 'var out = []; function onTick(v, api) { for (var i = 0; i < 20; i++) out.push(api.random(10)); out.push(api.random(0), api.random(-1), api.random(1.5), api.random("3")); }';
    const draws = async (seed: number, side: 0 | 1) => {
      const sb = await sandbox(src, seed, side);
      sb.tick('{}');
      const v = value(sb, 'out') as number[];
      sb.dispose();
      return v;
    };
    const a = await draws(3, 0);
    expect(await draws(3, 0)).toEqual(a);
    expect(await draws(3, 1)).not.toEqual(a);
    expect(await draws(4, 0)).not.toEqual(a);
    expect(a.slice(0, 20).every((n) => Number.isInteger(n) && n >= 0 && n < 10)).toBe(true);
    expect(a.slice(20)).toEqual([0, 0, 0, 0]);
  });

  it('keeps api.log to the match limit and cuts long lines', async () => {
    const sb = await sandbox(`function onTick(v, api) { api.log("x".repeat(500)); api.log({ a: 1 }, 2); }`);
    const first = sb.tick('{}');
    expect(first.logs).toEqual(['x'.repeat(RULES.logLineChars), '{"a":1} 2']);
    for (let i = 0; i < RULES.logLinesPerMatch; i++) sb.tick('{}');
    expect(sb.logWasCut).toBe(true);
    expect(sb.tick('{}').logs).toEqual([]);
    sb.dispose();
  });

  it('treats an answer over the host cap as an error, with the commands discarded', async () => {
    const sb = await sandbox(`function onTick(v, api) { api.move("x".repeat(${MAX_ANSWER_CHARS})); }`);
    const r = sb.tick('{}');
    expect(r.status).toBe('error');
    expect(r.commands).toEqual([]);
    sb.dispose();
  });
});

describe('AC-11: the fuel limit', () => {
  const looper = bot('function onTick(view, api) { api.train(1, "worker"); for (;;) {} }', 'Looper');

  it('stops a bot that never returns, discards its commands and counts the tick', async () => {
    const sb = await sandbox(looper.source);
    const r = sb.tick('{}');
    expect(r.status).toBe('fuel');
    expect(r.commands).toEqual([]);
    expect(r.fuel).toBeGreaterThanOrEqual(RULES.fuelPerTick);
    expect(r.fuel).toBeLessThanOrEqual(RULES.fuelPerTick + 1);
    sb.dispose();
  });

  it('forfeits a bot that goes over on 100 ticks', async () => {
    const replay = await replayOf(looper, house('idle'));
    expect(replay.result).toMatchObject({ winner: 'b', reason: 'forfeit', forfeit: 'a', forfeitReason: 'fuel', ticks: RULES.overBudgetForfeitTicks - 1 });
    expect(replay.result.overBudget).toEqual([RULES.overBudgetForfeitTicks, 0]);
    expect(replay.ticks.every(([, a]) => a.length === 0)).toBe(true);
  });

  it('counts over-budget ticks for a bot that loops only now and then, and plays on', async () => {
    const replay = await replayOf(bot('function onTick(view) { if (view.tick % 50 === 7) for (;;) {} }'), house('idle'), 'open-field', 1);
    expect(replay.result.reason).toBe('cap');
    expect(replay.result.overBudget[0]).toBe(Math.floor((replay.result.ticks - 8) / 50) + 1);
  });

  it('stops at the same point on two runs: fuel is counted, not timed', async () => {
    const counter = 'var n = 0; function onTick() { for (;;) n++; }';
    const counts: unknown[] = [];
    for (let run = 0; run < 2; run++) {
      const sb = await sandbox(counter);
      sb.tick('{}');
      counts.push(value(sb, 'n'));
      sb.dispose();
    }
    expect(counts[0]).toBeGreaterThan(1000);
    expect(counts[1]).toBe(counts[0]);
  });

  it('stops a catastrophic regular expression', async () => {
    const sb = await sandbox('function onTick() { /^(a+)+$/.test("a".repeat(40) + "b"); }');
    expect(sb.tick('{}').status).toBe('fuel');
    sb.dispose();
  });

  it('uses fuel while sorting: the native sorts are replaced', async () => {
    const sb = await sandbox('var a = []; for (var i = 0; i < 20000; i++) a.push((i * 7919) % 100003); function onTick() { a.sort(function (x, y) { return x - y; }); }');
    expect(sb.tick('{}').status).toBe('fuel');
    sb.dispose();
  });

  it('sorts exactly as the language does, holes, undefined, typed arrays and toSorted included', async () => {
    const sb = await sandbox();
    const r = rng(11);
    for (let k = 0; k < 30; k++) {
      const n = Math.floor(r() * 40);
      const list: unknown[] = [];
      for (let i = 0; i < n; i++) {
        const p = r();
        list.push(p < 0.1 ? undefined : p < 0.5 ? Math.floor(r() * 20) - 5 : String.fromCharCode(97 + Math.floor(r() * 5)) + Math.floor(r() * 3));
      }
      const literal = JSON.stringify(list.map((v) => (v === undefined ? null : v))).replace(/null/g, 'undefined');
      const cmp = '(function (x, y) { return String(x).length - String(y).length; })';
      const got = value(sb, `var l = ${literal}; delete l[1]; [l.slice().sort(), l.slice().sort(${cmp}), l.toSorted(), (function () { var c = l.slice(); c.sort(); return 1 in c ? "x" : c.length; })()]`);
      const l = [...list];
      delete l[1];
      const cmpJs = (x: unknown, y: unknown) => String(x).length - String(y).length;
      const holeLen = (() => {
        const c = l.slice();
        c.sort();
        return 1 in c ? 'x' : c.length;
      })();
      expect(got, literal).toEqual(JSON.parse(JSON.stringify([l.slice().sort(), l.slice().sort(cmpJs), [...l].sort(), holeLen])));
    }
    expect(value(sb, 'Array.from(new Int32Array([3, -1, 10, 2]).sort())')).toEqual([-1, 2, 3, 10]);
    expect(value(sb, 'Array.from(new Float64Array([3, NaN, -1]).sort()).map(String)')).toEqual(['-1', '3', 'NaN']);
    expect(value(sb, 'Array.from(new Uint8Array([3, 1, 2]).toSorted(function (a, b) { return b - a; }))')).toEqual([3, 2, 1]);
    expect(value(sb, 'try { [1].sort(5) } catch (e) { e.name }')).toBe('TypeError');
    expect(value(sb, 'Array.prototype.sort.call({ length: 3, 0: "c", 1: "a", 2: "b" })')).toEqual({ 0: 'a', 1: 'b', 2: 'c', length: 3 });
    sb.dispose();
  });

  it('stops a bot that loops at load or in onStart: no match starts', async () => {
    for (const src of ['for (;;) {} function onTick() {}', 'function onStart() { for (;;) {} } function onTick() {}']) {
      const out = await play(bot(src), house('idle'));
      expect(out, src).toMatchObject({ kind: 'load-error', side: 0, status: 'fuel' });
    }
  });
});

describe('AC-12: the memory limit', () => {
  for (const [what, src] of [
    ['buffers', 'var keep = []; function onTick() { keep.push(new ArrayBuffer(1 << 20)); }'],
    ['doubling strings', 'var s = "x"; function onTick() { s = s.repeat(2); }'],
    ['objects', 'var keep = []; function onTick() { for (var i = 0; i < 2000; i++) keep.push({ a: i, b: [i, i] }); }'],
    ['caught out of memory', 'var keep = []; function onTick() { try { keep.push(new ArrayBuffer(1 << 20)); } catch (e) {} }'],
    ['a Map', 'var m = new Map(), n = 0; function onTick() { for (var i = 0; i < 2000; i++) m.set(n++, "v" + n); }'],
  ] as const) {
    it(`stops a bot that allocates without end (${what}) and it forfeits`, async () => {
      const replay = await replayOf(bot(src, 'Hog'), house('idle'));
      expect(replay.result).toMatchObject({ winner: 'b', reason: 'forfeit', forfeit: 'a', forfeitReason: 'memory' });
    });
  }

  it('refuses a bot that runs out of memory at load', async () => {
    const out = await play(bot('var keep = []; for (var i = 0; i < 100; i++) keep.push(new ArrayBuffer(1 << 20)); function onTick() {}'), house('idle'));
    expect(out).toMatchObject({ kind: 'load-error', side: 0, status: 'memory' });
  });

  it('keeps the limits in rules.json', () => {
    expect(RULES.memoryLimitBytes).toBe(16 * 1024 * 1024);
    expect(RULE_LIMITS.memoryLimitBytes).toBe(RULES.memoryLimitBytes);
  });

  it('turns deep recursion into an error the bot can see, not a crash', async () => {
    const sb = await sandbox('var o = {}; Object.defineProperty(o, "x", { get: function () { return o.x; } });\nfunction f(n) { return f(n + 1) + 1; }\nfunction onTick(view) { if (view.n) o.x; else f(0); }');
    for (const n of [0, 1, 0]) {
      const r = sb.tick(JSON.stringify({ n }));
      expect(r.status).toBe('error');
      expect(r.error?.message).toBe('InternalError: stack overflow');
    }
    expect(RULES.maxStackBytes).toBe(128 * 1024);
    sb.dispose();
  });
});

describe('AC-13: errors', () => {
  it('refuses a syntax error with its line, and no match starts', async () => {
    const out = await play(bot('function onTick(view, api) {\n  api.move(1, 2, 3);\n  var = 5;\n}\n'), house('rusher'));
    expect(out.kind).toBe('load-error');
    if (out.kind === 'load-error') {
      expect(out.status).toBe('syntax');
      expect(out.side).toBe(0);
      expect(out.error.message).toMatch(/^SyntaxError/);
      expect(out.error.line).toBe(3);
    }
  });

  it('refuses a top-level throw with its line', async () => {
    const out = await play(bot('var a = 1;\nthrow new Error("nope");\nfunction onTick() {}'), house('idle'));
    expect(out).toMatchObject({ kind: 'load-error', status: 'error', error: { message: 'Error: nope', line: 2 } });
  });

  it('refuses a BigInt literal with its line (the fallback of AC-39 (h))', async () => {
    const out = await play(bot('function onTick() {\n  var x = 10n ** 10000000n;\n}'), house('idle'));
    expect(out).toMatchObject({ kind: 'load-error', status: 'bigint', error: { line: 2 } });
    expect(findBigIntLiteral('var a = 0x1fn;')).toBe(1);
    expect(findBigIntLiteral('var n = 10; var an = "10 n"; var b = x1n;')).toBe(null);
    expect(findBigIntLiteral('a\nb\n1_000n')).toBe(3);
  });

  it('discards the commands of a tick that throws, puts the error and tick in the console, and plays on', async () => {
    const src = 'function onTick(view, api) {\n  var u = view.units[0];\n  api.move(u.id, 3, 3);\n  if (view.tick === 5) throw new Error("boom at five");\n}';
    const replay = await replayOf(bot(src), house('idle'));
    expect(replay.errors).toEqual([[5, 'a', 'Error: boom at five', 4]]);
    expect(replay.result.errors).toEqual([1, 0]);
    const aTicks = new Set(replay.ticks.filter(([, a]) => a.length > 0).map(([t]) => t));
    expect(aTicks.has(4)).toBe(true);
    expect(aTicks.has(5)).toBe(false);
    expect(aTicks.has(6)).toBe(true);
    expect(replay.result.ticks).toBeGreaterThan(5);
  });

  it('names what a bot threw when it is not an Error', async () => {
    const replay = await replayOf(bot('function onTick(view) { if (view.tick === 2) throw "plain"; if (view.tick === 3) throw 42; }'), house('idle'));
    expect(replay.errors?.map((e) => e[2])).toEqual(['The bot threw "plain"', 'The bot threw 42']);
  });
});
