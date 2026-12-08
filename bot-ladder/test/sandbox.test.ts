/**
 * The bot sandbox: AC-10 (globals, Date, Math.random, S3-5 (g)), AC-11 (fuel),
 * AC-12 (memory), AC-13 (syntax errors and throws), and the fallbacks the
 * spike chose (AC-39 (h)): no BigInt, no code from strings, a sort that uses fuel.
 */
import { runInNewContext } from 'node:vm';
import { QuickJSContext } from 'quickjs-emscripten-core';
import { describe, expect, it, vi } from 'vitest';
import { ASYNC_MEMORY, BotSandbox, callsImport, type BotModule, findBigIntLiteral, MAX_ANSWER_CHARS, NO_ASYNC, NO_IMPORT, NO_ON_TICK, NO_ON_TICK_ASYNC, RULE_LIMITS, RULES, TOO_LONG_ERROR, TOO_LONG_THROW } from '../src/core/index.ts';
import { memoryNote } from '../src/ui/app.ts';
import { STARTER_BOT } from '../src/ui/starter.ts';
import { FREE_RUNTIME_ABORT, quietPrintErr } from '../src/core/create-sandbox.ts';
import { quickjsForNode } from '../src/worker/quickjs-node.ts';
import { bot, factory, house, play, replayOf, rng } from './helpers.ts';

/** The globals a bot may reach: `onTick` (its own) and the plain JavaScript built-ins, less the ones taken out (Promise among them, D-24); `eval` is there and throws (R2.1-3). */
const ALLOWED = [
  'AggregateError', 'Array', 'ArrayBuffer', 'Boolean', 'DataView', 'Date', 'Error', 'EvalError', 'Float16Array', 'Float32Array',
  'Float64Array', 'Function', 'Infinity', 'Int16Array', 'Int32Array', 'Int8Array', 'InternalError', 'Iterator', 'JSON', 'Map',
  'Math', 'NaN', 'Number', 'Object', 'Proxy', 'RangeError', 'ReferenceError', 'Reflect', 'RegExp', 'Set',
  'SharedArrayBuffer', 'String', 'Symbol', 'SyntaxError', 'TypeError', 'URIError', 'Uint16Array', 'Uint32Array', 'Uint8Array',
  'Uint8ClampedArray', 'WeakMap', 'WeakSet', 'decodeURI', 'decodeURIComponent', 'encodeURI', 'encodeURIComponent', 'escape',
  'eval', 'globalThis', 'isFinite', 'isNaN', 'onTick', 'parseFloat', 'parseInt', 'undefined', 'unescape',
];

async function sandbox(source = 'function onTick(view, api) {}', seed = 1, side: 0 | 1 = 0) {
  const loaded = BotSandbox.load(await factory(), source, { seed, side, info: { hello: 1 } });
  if (!loaded.ok) throw new Error(JSON.stringify(loaded));
  return loaded.sandbox;
}

/**
 * A source expression that builds `n` copies of `ch` with the + operator, which is not a charged built-in: the tests
 * below need a long string for something else, and "x".repeat(n) is now charged by its length (AC-89).
 */
const built = (ch: string, n: number) => `(function () { var s = '', p = ${JSON.stringify(ch)}, n = ${n}; while (n > 0) { if (n % 2) s = s + p; p = p + p; n = Math.floor(n / 2); } return s; })()`;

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
    const names = ['fetch', 'XMLHttpRequest', 'document', 'window', 'process', 'require', 'WebAssembly', 'setTimeout', 'setInterval', 'WeakRef', 'FinalizationRegistry', 'BigInt', 'navigator', 'self', 'importScripts', 'postMessage', 'console'];
    expect(value(sb, `[${names.map((n) => `typeof ${n}`).join(',')}]`)).toEqual(names.map(() => 'undefined'));
    expect(value(sb, 'typeof Math.random')).toBe('undefined');
    expect(value(sb, 'try { Math.random(); "ran" } catch (e) { e.name }')).toBe('TypeError');
    sb.dispose();
  });

  it('refuses import(), static or dynamic', async () => {
    const sb = await sandbox();
    // With no Promise (D-24), import() throws before it looks for the module.
    expect(value(sb, 'try { import("fs"); "loaded" } catch (e) { String(e) }')).toBe('TypeError: not a function');
    const loaded = BotSandbox.load(await factory(), "import fs from 'fs';\nfunction onTick() {}", { seed: 1, side: 0, info: {} });
    expect(loaded).toMatchObject({ ok: false, status: 'syntax', error: { line: 1 } });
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
      'Object.getPrototypeOf(function () {}).constructor("return 1")()',
      // eval by every way of calling it (R2.1-3): the replacement is never the realm's own, so no call is a direct eval.
      'eval("1")',
      '(0, eval)("1")',
      'var e = eval; e("1")',
      'globalThis.eval("1")',
      'eval.call(null, "1")',
      'Reflect.apply(eval, null, ["1"])',
      '(function () { "use strict"; return eval("1"); })()',
    ]) {
      expect(value(sb, `try { ${route}; "made code" } catch (e) { e.message }`), route).toBe('Making code from a string is not available to bots');
    }
    // Without the Promise intrinsic an async function has no prototype, so there is no AsyncFunction constructor to reach (D-24).
    for (const route of ['(async function () {}).constructor("return 1")', '(async function* () {}).constructor("yield 1")', '(async () => 1).constructor("return 1")']) {
      expect(value(sb, `try { ${route}; "made code" } catch (e) { e.message }`), route).toBe('not a function');
    }
    expect(value(sb, '[Object.getPrototypeOf(async function () {}), Object.getPrototypeOf(async function* () {}), typeof Promise]')).toEqual([null, null, 'undefined']);
    expect(value(sb, '(function () {}) instanceof Function')).toBe(true);
    // eval is shaped like the built-in: its name and length, no prototype, not a constructor, not enumerable.
    expect(value(sb, '[eval.name, eval.length, "prototype" in eval, Object.keys(globalThis).includes("eval"), typeof eval]')).toEqual(['eval', 1, false, false, 'function']);
    expect(value(sb, 'try { new eval("1"); "made" } catch (e) { e.name }')).toBe('TypeError');
    sb.dispose();
  });

  it('freezes Date to the epoch, the same on two runs and in any time zone', async () => {
    const code = '[new Date().getTime(), Date.now(), new Date().getHours(), new Date().getTimezoneOffset(), new Date(2020, 0, 1).getTime(), Date.parse("2020-01-01"), Date.parse("2020-01-01T00:00:00Z"), typeof Date(), new Date(5).getTime()]';
    const one = await sandbox();
    const two = await sandbox();
    // Date.parse("2020-01-01"): a date-only text is UTC, as the language reads it (D-4, carried to M2).
    const want = [0, 0, 0, 0, 1577836800000, 1577836800000, 1577836800000, 'string', 5];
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
    // Many commands, each of short arguments: a long text or an object is no longer kept in a command (R3a.1-7, below).
    const loaded = BotSandbox.load(await factory(), 'function onTick(v, api) { for (var i = 0; i < 12000; i++) api.move(-1e-300, -1e-300, -1e-300); }', { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelPerTick: 1000 } });
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    const r = loaded.sandbox.tick('{}');
    expect(r.status).toBe('error');
    expect(r.commands).toEqual([]);
    loaded.sandbox.dispose();
  });

  it('R3a.1-7: a command keeps numbers, booleans, null and texts of 64 characters or fewer; anything else is null, never walked', async () => {
    const sb = await sandbox(`var long = ${built("x", 65)}, n = 0, o = { toJSON: function () { n++; return 1; } };
function onTick(v, api) { api.move(1, true, null); api.build(2, "barracks", 3, 4); api.move(o, long, undefined, function () {}); api.train(n, long.slice(1)); }`);
    const r = sb.tick('{}');
    expect(r.status).toBe('ok');
    expect(r.commands).toEqual([['move', 1, true, null], ['build', 2, 'barracks', 3, 4], ['move', null, null, null, null], ['train', 0, 'x'.repeat(64)]]);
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
    // With +, the interpreter keeps a rope until the text is read; the read makes it flat (AC-89 charges repeat now).
    ['doubling strings', 'var s = "x"; function onTick() { s = s + s; s.charCodeAt(0); }'],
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

  // R1.3-6 (round 3): D-3's rule (a refused growth is out of memory, even when the bot caught the error) in all four places.
  // Strings of 256 KB, each made and flattened natively: the cap refuses them, and no charge reaches them (flattening
  // is the + operator's work, CR-10). Buffers were the growth here until R3a.1-1 charged ArrayBuffer by its bytes:
  // 16 MB of buffers in one tick is now over the fuel first (the last case below).
  const FILL = 'var s = "x"; for (var i = 0; i < 18; i++) s = s + s; s.charCodeAt(0); try { for (;;) { var t = s + keep.length; t.charCodeAt(0); keep.push(t); } } catch (e) {} keep.length = 0;';
  it('a growth refused in a tick that then runs out of fuel is out of memory, and the bot forfeits for memory', async () => {
    const sb = await sandbox(`var keep = []; function onTick() { ${FILL} for (;;) {} }`);
    const r = sb.tick('{}');
    expect(r.status).toBe('memory');
    expect(r.error?.message).toBe('The bot ran out of memory.');
    sb.dispose();
    const replay = await replayOf(bot(`var keep = []; function onTick() { ${FILL} for (;;) {} }`, 'Hog'), house('idle'));
    expect(replay.result).toMatchObject({ forfeit: 'a', forfeitReason: 'memory', ticks: 0 });
  });
  it('a growth refused while the top level runs, caught there, refuses the bot at load', async () => {
    for (const src of [`var keep = []; ${FILL} function onTick(view, api) { api.move(1, 1, 1); }`, `var keep = []; ${FILL} for (;;) {} function onTick() {}`]) {
      const l = BotSandbox.load(await factory(), src, { seed: 1, side: 0, info: {} });
      expect(l, src).toMatchObject({ ok: false, status: 'memory', error: { message: 'The bot ran out of memory.' } });
    }
  });
  it('the nearest cases that already held: the same in a tick without the loop, and in onStart', async () => {
    const sb = await sandbox(`var keep = []; function onTick() { ${FILL} }`);
    expect(sb.tick('{}').status).toBe('memory');
    sb.dispose();
    const l = BotSandbox.load(await factory(), `var keep = []; function onStart() { ${FILL} } function onTick() {}`, { seed: 1, side: 0, info: {} });
    expect(l).toMatchObject({ ok: false, status: 'memory' });
    // A bot that never nears the cap is untouched, and an over-budget tick without a refused growth is still "fuel".
    const ok = await sandbox('var keep = []; function onTick(view) { keep.push(new ArrayBuffer(1024)); if (view.loop) for (;;) {} }');
    expect(ok.tick('{}').status).toBe('ok');
    expect(ok.tick('{"loop":1}').status).toBe('fuel');
    ok.dispose();
    // R3a.1-1: the old growth, 1 MB buffers until the cap, is charged by its bytes and stopped by the fuel first.
    const buffers = await sandbox('var keep = []; function onTick() { try { for (;;) keep.push(new ArrayBuffer(1 << 20)); } catch (e) {} keep.length = 0; }');
    expect(buffers.tick('{}').status).toBe('fuel');
    buffers.dispose();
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

describe('code review, milestone 1, round 1', () => {
  const status = async (src: string, view = '{}') => {
    const sb = await sandbox(src);
    const r = sb.tick(view);
    sb.dispose();
    return r;
  };

  describe('R1.1-4: a built-in that walks an array-like spends fuel in proportion to its length', () => {
    for (const [what, src] of [
      ['includes on { length: 2 ** 53 - 1 }', 'function onTick() { Array.prototype.includes.call({ length: 9007199254740991 }, 1); }'],
      ['indexOf on { length: 3e6 }', 'function onTick() { Array.prototype.indexOf.call({ length: 3e6 }, 1); }'],
      ['a sparse real array', 'var a = []; a.length = 30000000; function onTick() { a.indexOf(1); }'],
      ['an 8 MB typed array', 'var t = new Uint8Array(8 * 1048576); function onTick() { t.indexOf(1); t.lastIndexOf(1); }'],
      ['Reflect.apply', 'function onTick() { Reflect.apply(Array.prototype.includes, { length: 1e15 }, [1]); }'],
      ['forEach over holes, whose callback never runs', 'function onTick() { Array.prototype.forEach.call({ length: 1e15 }, function () {}); }'],
      ['join', 'function onTick() { Array.prototype.join.call({ length: 1e9 }); }'],
      ['concat of a long array-like argument', 'var a = []; a.length = 3e7; function onTick() { [].concat(a, a); }'],
      ['a Set built from a sparse array', 'var a = []; a.length = 3e7; function onTick() { new Set(a); }'],
      ['a Set built from a long string', 'var s = ' + built('ab', 2000000) + '; function onTick() { new Set(s); }'],
    ] as const) {
      it(`stops ${what}`, async () => {
        const r = await status(src);
        expect(r.status, what).toBe('fuel');
        expect(r.fuel).toBeLessThanOrEqual(RULES.fuelPerTick + 1);
      });
    }

    it('the looping bot of the review is over budget, and forfeits after 100 ticks', async () => {
      const replay = await replayOf(bot('function onTick() { Array.prototype.includes.call({ length: 9007199254740991 }, 1); }'), house('idle'));
      expect(replay.result).toMatchObject({ winner: 'b', reason: 'forfeit', forfeit: 'a', forfeitReason: 'fuel' });
      expect(replay.result.overBudget[0]).toBe(RULES.overBudgetForfeitTicks);
    });

    it('small arrays work as before, with the same answers, within the budget', async () => {
      const sb = await sandbox('function onTick(view) { var a = []; for (var i = 0; i < 1000; i++) a.push(i); out = [a.indexOf(999), a.includes(500), [3, 1, 2].indexOf(1), view.units.includes(view.units[1]), a.slice(-2).join("-")]; } var out;');
      const r = sb.tick(JSON.stringify({ units: [{ id: 1 }, { id: 2 }] }));
      expect(r.status).toBe('ok');
      expect(r.fuel).toBeLessThanOrEqual(1);
      expect(value(sb, 'out')).toEqual([999, true, 1, true, '998-999']);
      sb.dispose();
    });

    it('keeps every wrapped method\'s results and name', async () => {
      const sb = await sandbox();
      const cases: [string, unknown][] = [
        ['[1, NaN].includes(NaN)', true],
        ['[1, NaN].indexOf(NaN)', -1],
        ['[1, [2, [3]]].flat(2)', [1, 2, 3]],
        ['[1, 2].flatMap(function (x) { return [x, x]; })', [1, 1, 2, 2]],
        ['[1, 2, 3].reverse()', [3, 2, 1]],
        ['[1, 2, 3].fill(0, 1)', [1, 0, 0]],
        ['[1, 2].concat([3], 4)', [1, 2, 3, 4]],
        ['[1, 2, 3].splice(1, 1)', [2]],
        ['[1, 2, 3].with(0, 9)', [9, 2, 3]],
        ['[1, 2, 3].map(function (x) { return x * 2; }).filter(function (x) { return x > 2; })', [4, 6]],
        ['[1, 2, 3].reduce(function (a, b) { return a + b; }, 0)', 6],
        ['String([1, 2, 3])', '1,2,3'],
        ['Array.from(new Int8Array([1, 2, 3]).map(function (x) { return -x; }))', [-1, -2, -3]],
        ['(function () { var t = new Uint8Array(4); t.set([1, 2], 1); return Array.from(t); })()', [0, 1, 2, 0]],
        ['Array.from(new Set([1, 1, 2]))', [1, 2]],
        ['(function () { var n = 0; for (var x of [1, 2, 3]) n += x; for (var c of "ab") n += c.length; return n; })()', 8],
        ['[[].indexOf.name, [].concat.name, new Uint8Array(1).fill.name, [][Symbol.iterator]().next.name]', ['indexOf', 'concat', 'fill', 'next']],
        ['Array.prototype.slice.call({ length: 2, 0: "a", 1: "b" })', ['a', 'b']],
        ['(function () { try { Array.prototype.indexOf.call(null, 1); } catch (e) { return e.name; } })()', 'TypeError'],
      ];
      for (const [code, want] of cases) expect(value(sb, code), code).toEqual(want);
      sb.dispose();
    });

    it('charges the same fuel on two runs', async () => {
      const src = 'var a = []; a.length = 30000; var n = 0; function onTick() { a.indexOf(1); for (;;) n++; }';
      const counts: unknown[] = [];
      for (let i = 0; i < 2; i++) {
        const sb = await sandbox(src);
        sb.tick('{}');
        counts.push(value(sb, 'n'));
        sb.dispose();
      }
      expect(counts[1]).toBe(counts[0]);
      // The scan's cost shows: fewer loop turns are left than for the same bot without it.
      const plain = await sandbox('var n = 0; function onTick() { for (;;) n++; }');
      plain.tick('{}');
      expect(value(plain, 'n') as number).toBeGreaterThan(counts[0] as number);
      plain.dispose();
    });
  });

  describe('R1.1-5: a source is always a script, and must define onTick', () => {
    const load = async (src: string) => BotSandbox.load(await factory(), src, { seed: 1, side: 0, info: {} });
    for (const [what, src, line] of [
      ['export function onTick', 'export function onTick(view, api) {}', 1],
      ['export default', 'export default function onTick(view, api) {}', 1],
      ['export { onTick }', 'function onTick(view, api) {}\nexport { onTick };', 2],
      ['a comment before export', '// my bot\nexport function onTick(view, api) {}', 2],
      ['import first', "import x from 'fs';\nfunction onTick() {}", 1],
    ] as const) {
      it(`refuses ${what} as a syntax error with its line`, async () => {
        const l = await load(src);
        expect(l).toMatchObject({ ok: false, status: 'syntax', error: { line } });
        if (!l.ok) expect(l.error.message).toMatch(/^SyntaxError/);
      });
    }
    for (const [what, src] of [
      ['no onTick at all', 'var x = 1;'],
      ['a misspelt onTick', 'function onTik(view, api) {}'],
      ['an onTick that is not a function', 'var onTick = 5;'],
    ] as const) {
      it(`refuses ${what}: "${NO_ON_TICK.slice(0, 32)}..."`, async () => {
        expect(await load(src)).toMatchObject({ ok: false, status: 'error', error: { message: NO_ON_TICK, line: null } });
      });
    }
    it('and through a match: no match starts', async () => {
      expect(await play(bot('export function onTick(view, api) {}'), house('idle'))).toMatchObject({ kind: 'load-error', side: 0, status: 'syntax' });
    });
    for (const [what, src] of [
      ['the starter bot', STARTER_BOT],
      ['a bot with only onTick', 'function onTick(view, api) {}'],
      ['onStart and onTick', 'var s; function onStart(i) { s = i; } function onTick(view, api) {}'],
      ['onTick as a let', 'let onTick = function (view, api) {};'],
      ['onTick as a const arrow', 'const onTick = (view, api) => {};'],
      ['Idle', house('idle').source],
    ] as const) {
      it(`loads ${what}`, async () => {
        const l = await load(src);
        expect(l.ok, what).toBe(true);
        if (l.ok) {
          expect(l.sandbox.tick(JSON.stringify({ tick: 0, ore: 0, supply: { used: 0, max: 0 }, units: [], buildings: [], enemies: [], nodes: [] })).status).toBe('ok');
          l.sandbox.dispose();
        }
      });
    }
  });

  describe('R1.1-8: a thrown value is read inside the interpreter', () => {
    const errorsOver = async (src: string, n: number) => {
      const sb = await sandbox(src);
      const t0 = performance.now();
      let last = null as ReturnType<BotSandbox['tick']> | null;
      for (let i = 0; i < n; i++) last = sb.tick('{}');
      const ms = performance.now() - t0;
      sb.dispose();
      return { ms, last: last! };
    };

    it('a thrown object with megabytes of text costs about what a small error costs, and its text is cut', async () => {
      const small = await errorsOver("function onTick() { throw new Error('x'); }", 30);
      const huge = await errorsOver("var s = " + built('y', 6 * 1048576) + "; var e = { name: s, message: s, stack: s }; function onTick() { throw e; }", 30);
      expect(huge.last.status).toBe('error');
      expect(huge.last.error?.message.length).toBeLessThanOrEqual(300);
      expect(huge.last.error?.message.startsWith('y'.repeat(100) + ': ')).toBe(true);
      expect(small.last.error).toEqual({ message: 'Error: x', line: 1 });
    });

    it('R1.2-7 (4): the host copies no long string out for such an error (a count, not a clock)', async () => {
      const spy = vi.spyOn(QuickJSContext.prototype, 'getString');
      try {
        await errorsOver("var s = " + built('y', 6 * 1048576) + "; var e = { name: s, message: s, stack: s }; function onTick() { throw e; }", 5);
        BotSandbox.load(await factory(), "var s = " + built('q', 6 * 1048576) + "; throw { name: s, message: s, stack: s };", { seed: 1, side: 0, info: {} });
        BotSandbox.load(await factory(), "throw " + built('q', 6 * 1048576) + ";", { seed: 1, side: 0, info: {} });
        const copied = spy.mock.results.map((r) => (typeof r.value === 'string' ? r.value.length : 0));
        expect(copied.length).toBeGreaterThan(0);
        expect(Math.max(...copied)).toBeLessThanOrEqual(4000);
      } finally {
        spy.mockRestore();
      }
    });

    it('another form: a thrown long string, and a throw at load', async () => {
      const r = await errorsOver("var s = " + built('z', 6 * 1048576) + "; function onTick() { throw s; }", 3);
      expect(r.last.error?.message).toBe(`The bot threw ${JSON.stringify('z'.repeat(200))}`);
      const l = BotSandbox.load(await factory(), "var s = " + built('q', 6 * 1048576) + "; throw { name: s, message: s };", { seed: 1, side: 0, info: {} });
      expect(l).toMatchObject({ ok: false, status: 'error', error: { message: TOO_LONG_ERROR } });
      const l2 = BotSandbox.load(await factory(), "throw " + built('q', 6 * 1048576) + ";", { seed: 1, side: 0, info: {} });
      expect(l2).toMatchObject({ ok: false, status: 'error', error: { message: TOO_LONG_THROW } });
    });

    it('a getter on the thrown value that throws again is still an error, not a crash', async () => {
      const r = await status('function onTick() { throw { get name() { throw 1; } }; }');
      expect(r).toMatchObject({ status: 'error', error: { message: 'The bot threw an error.', line: null } });
    });
  });

  describe('R1.1-13: the log lines of a tick that throws or runs out of fuel are kept', () => {
    it('keeps the lines before a throw and before the fuel ran out, and counts only lines delivered', async () => {
      const replay = await replayOf(bot('function onTick(view, api) {\n  if (view.tick === 2) { api.log("about to throw"); throw new Error("boom"); }\n  if (view.tick === 3) { api.log("about to loop"); for (;;) {} }\n  if (view.tick === 4) api.log("ordinary");\n}'), house('idle'), 'open-field', 1);
      expect(replay.logs?.filter(([, side]) => side === 'a')).toEqual([[2, 'a', 'about to throw'], [3, 'a', 'about to loop'], [4, 'a', 'ordinary']]);
      expect(replay.errors).toEqual([[2, 'a', 'Error: boom', 2]]);
      expect(replay.result.overBudget).toEqual([1, 0]);
    });
  });
});

describe('code review, milestone 1, round 2', () => {
  const status = async (src: string) => {
    const sb = await sandbox(src);
    const r = sb.tick('{}');
    sb.dispose();
    return r;
  };
  const LIARS: [string, string, string][] = [
    ['a length that answers 3e7, then 0', 'var n = 0, o = { get length() { return n++ % 2 ? 0 : 3e7; } };', 'Array.prototype.indexOf.call(o, 1);'],
    ['a length that answers 2 ** 53 - 1, then 0, with includes', 'var n = 0, o = { get length() { return n++ % 2 ? 0 : 9007199254740991; } };', 'Array.prototype.includes.call(o, 1);'],
    ['a length whose valueOf answers 3e7, then 0', 'var n = 0, o = { length: { valueOf: function () { return n++ % 2 ? 0 : 3e7; } } };', 'Array.prototype.includes.call(o, 1);'],
    ['a length with Symbol.toPrimitive', 'var n = 0, o = { length: { [Symbol.toPrimitive]: function () { return n++ % 2 ? 0 : 3e7; } } };', 'Array.prototype.join.call(o);'],
    ['a Proxy of an array with a length trap', 'var n = 0, p = new Proxy([], { get: function (t, k) { return k === "length" ? (n++ % 2 ? 0 : 3e7) : t[k]; } });', 'Array.prototype.lastIndexOf.call(p, 1);'],
    ['a typed array whose own length says 0', 'var t = new Uint8Array(8 * 1048576); Object.defineProperty(t, "length", { value: 0 });', 'for (var i = 0; i < 300; i++) t.indexOf(1);'],
    ['a typed array whose prototype length getter is replaced', 'var t = new Uint8Array(8 * 1048576); Object.defineProperty(Object.getPrototypeOf(Uint8Array.prototype), "length", { get: function () { return 0; } });', 'for (var i = 0; i < 300; i++) t.lastIndexOf(1);'],
    ['a typed array on a resizable buffer that grows in a valueOf', 'var b = new ArrayBuffer(0, { maxByteLength: 8 * 1048576 }), t = new Uint8Array(b), from = { valueOf: function () { b.resize(8 * 1048576); return 0; } };', 'for (var i = 0; i < 300; i++) { b.resize(0); t.indexOf(1, from); }'],
    ['flat of a sparse inner array', 'var a = []; a.length = 3e7;', '[a].flat();'],
    ['flatMap whose callback returns a sparse array', 'var a = []; a.length = 3e7;', '[1].flatMap(function () { return a; });'],
    ['JSON.stringify with a sparse replacer list', 'var a = []; a.length = 3e7;', 'JSON.stringify({}, a);'],
    ['JSON.stringify with a Proxy replacer whose length lies', 'var n = 0, p = new Proxy([], { get: function (t, k) { return k === "length" ? (n++ % 2 ? 0 : 3e7) : t[k]; } });', 'JSON.stringify({}, p);'],
    ['concat of a real array that grows in its constructor getter', 'var a = [1]; Object.defineProperty(a, "constructor", { get: function () { a.length = 3e7; } });', 'a.length = 1; a.concat();'],
    ['Array.prototype.indexOf on a typed array', 'var t = new Uint8Array(8 * 1048576);', 'for (var i = 0; i < 300; i++) Array.prototype.indexOf.call(t, 1);'],
  ];

  describe('R1.1-4: the walk is fueled whatever the receiver says', () => {
    for (const [what, setup, call] of LIARS) {
      it(`stops ${what} in onTick`, async () => {
        const r = await status(`${setup} function onTick() { ${call} }`);
        expect(r.status, what).toBe('fuel');
      });
    }
    for (const [what, setup, call] of LIARS.filter((_, i) => i % 3 === 0)) {
      it(`stops ${what} at the top level and in onStart (no match starts)`, async () => {
        for (const src of [`${setup} ${call} function onTick() {}`, `${setup} function onStart() { ${call} } function onTick() {}`]) {
          const l = BotSandbox.load(await factory(), src, { seed: 1, side: 0, info: {} });
          expect(l, src).toMatchObject({ ok: false, status: 'fuel' });
        }
      });
    }
    it('through Reflect.apply too, and a match with the lying getter forfeits by the 100-tick rule', async () => {
      expect((await status('var n = 0, o = { get length() { return n++ % 2 ? 0 : 3e7; } }; function onTick() { Reflect.apply(Array.prototype.indexOf, o, [1]); }')).status).toBe('fuel');
      const replay = await replayOf(bot('var n = 0, o = { get length() { return n++ % 2 ? 0 : 9007199254740991; } }; function onTick() { Array.prototype.includes.call(o, 1); }'), house('idle'));
      expect(replay.result).toMatchObject({ winner: 'b', forfeit: 'a', forfeitReason: 'fuel' });
    });
    it('the review\'s order (0 first, then 3e7) now walks nothing: one read, at once, in budget', async () => {
      for (const src of [
        'var n = 0, o = { get length() { return n++ % 2 ? 3e7 : 0; } }; function onTick() { if (Array.prototype.indexOf.call(o, 1) !== -1) throw 1; }',
        'var n = 0, o = { length: { valueOf: function () { return n++ % 2 ? 3e7 : 0; } } }; function onTick() { Array.prototype.includes.call(o, 1); }',
        'var n = 0, p = new Proxy([], { get: function (t, k) { return k === "length" ? (n++ % 2 ? 3e7 : 0) : t[k]; } }); function onTick() { n = 0; Array.prototype.lastIndexOf.call(p, 1); n = 0; JSON.stringify({}, p); }',
      ]) {
        const r = await status(src);
        expect(r.status, src).toBe('ok');
        expect(r.fuel).toBeLessThanOrEqual(1);
      }
    });

    it('a call that catches the interrupt inside a native loop is still over budget', async () => {
      const r = await status('var s = ' + built('ab', 2000000) + '; function onTick(view, api) { try { new Set(s); } catch (e) {} api.move(1, 1, 1); }');
      expect(r.status).toBe('fuel');
      expect(r.commands).toEqual([]);
    });
    it('reads length once: a getter is called once a call', async () => {
      const sb = await sandbox();
      expect(value(sb, 'var n = 0, o = { get length() { n++; return 2; }, 0: "a", 1: "b" }; [Array.prototype.join.call(o), Array.prototype.indexOf.call(o, "b"), n]')).toEqual(['a,b', 1, 2]);
      expect(value(sb, '(function () { return Array.prototype.slice.call(arguments, 1); })(1, 2, 3)')).toEqual([2, 3]);
      sb.dispose();
    });
  });

  describe('R1.1-4: the JavaScript Array methods give the language\'s answers', () => {
    it('match Node on random arrays with holes, NaN, -0, negative indexes and odd arguments (a property test)', async () => {
      const sb = await sandbox();
      const r = rng(77);
      const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
      const vals = ['1', '2', '0', '-0', 'NaN', 'undefined', 'null', '"a"', '"b"', '3.5'];
      const idx = ['undefined', '0', '1', '-1', '-3', '2', '10', '-10', 'NaN', 'Infinity', '-Infinity', '1.7', '"2"'];
      const calls = [
        (a: string) => `${a}.includes(${pick(vals)}, ${pick(idx)})`,
        (a: string) => `${a}.indexOf(${pick(vals)}, ${pick(idx)})`,
        (a: string) => `${a}.lastIndexOf(${pick(vals)}, ${pick(idx)})`,
        (a: string) => `${a}.lastIndexOf(${pick(vals)})`,
        (a: string) => `${a}.join(${pick(['undefined', '"-"', '""', 'null'])})`,
        (a: string) => `${a}.slice(${pick(idx)}, ${pick(idx)})`,
        (a: string) => `${a}.fill(9, ${pick(idx)}, ${pick(idx)})`,
        (a: string) => `${a}.copyWithin(${pick(idx)}, ${pick(idx)}, ${pick(idx)})`,
        (a: string) => `${a}.reverse()`,
        (a: string) => `(function (x) { var d = x.splice(${pick(idx)}, ${pick(idx)}, 7, 8); return [x, d]; })(${a})`,
        (a: string) => `(function (x) { var d = x.splice(${pick(idx)}); return [x, d]; })(${a})`,
        (a: string) => `(function (x) { var d = x.shift(); return [x, d, x.length]; })(${a})`,
        (a: string) => `(function (x) { var d = x.unshift(5, 6); return [x, d]; })(${a})`,
        (a: string) => `${a}.concat([1, , 2], 3, { length: 1, 0: 4 })`,
        (a: string) => `[${a}, [[1, [2]], 3]].flat(${pick(['undefined', '0', '1', '2', 'Infinity', '-1'])})`,
        (a: string) => `${a}.flatMap(function (x, i) { return i % 2 ? [x, [x]] : x; })`,
        (a: string) => `${a}.map(function (x, i) { return [x, i]; })`,
        (a: string) => `${a}.filter(function (x, i) { return i % 2 === 0; })`,
        (a: string) => `[${a}.every(function (x) { return x !== 2; }), ${a}.some(function (x) { return x === 2; })]`,
        (a: string) => `[${a}.find(function (x) { return x !== x; }), ${a}.findIndex(function (x) { return x === undefined; }), ${a}.findLast(function (x) { return typeof x === "number"; }), ${a}.findLastIndex(function (x) { return x === null; })]`,
        (a: string) => `${a}.reduce(function (s, x, i) { return s + "," + i; }, "")`,
        (a: string) => `${a}.reduceRight(function (s, x, i) { return s + "," + i; }, "")`,
        (a: string) => `(function () { var out = []; ${a}.forEach(function (x, i) { out.push(i); }); return out; })()`,
        (a: string) => `${a}.toReversed()`,
        // With a thisArg (the callback is chosen once a call, D-23), and a strict callback's own this.
        (a: string) => `${a}.map(function (x) { return [this.k, x]; }, { k: 5 })`,
        (a: string) => `${a}.filter(function (x, i) { return this.m === i % 2; }, { m: 1 })`,
        (a: string) => `(function () { var out = []; ${a}.forEach(function (x, i) { out.push(this.p + i); }, { p: 10 }); return out; })()`,
        (a: string) => `[${a}.every(function () { 'use strict'; return this === undefined; }), ${a}.some(function () { 'use strict'; return this === 4; }, 4), ${a}.find(function (x) { return x === this.v; }, { v: 2 })]`,
        (a: string) => `${a}.toSpliced(${pick(idx)}, ${pick(idx)}, 7)`,
        (a: string) => `(function () { try { return ${a}.with(${pick(idx)}, 7); } catch (e) { return e.name; } })()`,
      ];
      const show = (code: string) => `(function () { try { var v = ${code}; return JSON.stringify(v, function (k, x) { return x === undefined ? "u" : typeof x === "number" && (x !== x || (x === 0 && 1 / x < 0)) ? String(Object.is(x, -0) ? "-0" : x) : x; }); } catch (e) { return "throws " + e.name; } })()`;
      for (let i = 0; i < 400; i++) {
        const n = Math.floor(r() * 7);
        const items = Array.from({ length: n }, () => (r() < 0.2 ? '' : pick(vals)));
        const arr = `[${items.join(', ')}${items.length && items[items.length - 1] === '' ? ',' : ''}]`;
        const code = pick(calls)(arr);
        const mine = value(sb, show(code));
        const node = new Function(`return ${show(code)}`)();
        expect(mine, code).toEqual(node);
      }
      sb.dispose();
    });

    it('keep the species of a subclass, names, lengths, and refuse null and a non-callable', async () => {
      const sb = await sandbox();
      expect(value(sb, 'class A extends Array {} var a = A.from([1, 2, 3]); [a.map(function (x) { return x; }) instanceof A, a.filter(Boolean) instanceof A, a.slice(1) instanceof A, a.concat([4]) instanceof A, a.flat() instanceof A, a.toReversed() instanceof A]')).toEqual([true, true, true, true, true, false]);
      expect(value(sb, '["includes", "indexOf", "join", "map", "concat", "splice", "flat", "with", "toSpliced"].map(function (k) { return k + ":" + Array.prototype[k].name + ":" + Array.prototype[k].length; })')).toEqual(['includes:includes:1', 'indexOf:indexOf:1', 'join:join:1', 'map:map:1', 'concat:concat:0', 'splice:splice:2', 'flat:flat:0', 'with:with:2', 'toSpliced:toSpliced:2']);
      expect(value(sb, 'Object.keys(Array.prototype).length')).toBe(0);
      expect(value(sb, '[function () { Array.prototype.map.call(null, String); }, function () { [1].map(5); }, function () { [].reduce(function () {}); }].map(function (f) { try { f(); return "ok"; } catch (e) { return e.name; } })')).toEqual(['TypeError', 'TypeError', 'TypeError']);
      // A setter on Array.prototype does not catch the results' elements (they are defined, not assigned).
      expect(value(sb, 'var seen = 0; Object.defineProperty(Array.prototype, "0", { set: function () { seen++; }, configurable: true }); var r = [5].map(function (x) { return x; }); delete Array.prototype[0]; [r[0], seen]')).toEqual([5, 0]);
      sb.dispose();
    });
  });

  describe('R1.2-7 (1, 2): a thrown null, a long message and the logs of a stopped call', () => {
    const loadError = async (src: string) => {
      const l = BotSandbox.load(await factory(), src, { seed: 1, side: 0, info: {} });
      return l.ok ? null : l.error.message;
    };

    it('says the same words for null and undefined at load as on a tick', async () => {
      expect(await loadError('throw null;')).toBe('The bot threw null');
      expect(await loadError('throw undefined;')).toBe('The bot threw undefined');
      expect((await status('function onTick() { throw null; }')).error?.message).toBe('The bot threw null');
      expect((await status('function onTick() { throw undefined; }')).error?.message).toBe('The bot threw undefined');
      // The nearest cases that already worked: an Error, a short string, a number, a plain object.
      expect(await loadError('throw new RangeError("r");')).toBe('RangeError: r');
      expect(await loadError('throw "s";')).toBe('The bot threw "s"');
      expect(await loadError('throw 5;')).toBe('The bot threw 5');
      expect(await loadError('throw { message: "m" };')).toBe('Error: m');
    });

    it('says a name or message was too long to show, and keeps a short name with a long message out too', async () => {
      expect(await loadError("var s = 'q'.repeat(400); throw { name: 'E', message: s };")).toBe(TOO_LONG_ERROR);
      expect(await loadError("var s = 'q'.repeat(400); throw { name: s, message: 'm' };")).toBe(TOO_LONG_ERROR);
      expect(await loadError("throw 'q'.repeat(201);")).toBe(TOO_LONG_THROW);
      expect(await loadError("throw 'q'.repeat(200);")).toBe(`The bot threw ${JSON.stringify('q'.repeat(200))}`);
    });

    it('copies no answer over MAX_ANSWER_CHARS out of a stopped call, and keeps the lines of one under it', async () => {
      // Under the rules the kept lines cannot reach the cap (200 of 200 characters); with limits of 2,000 lines they can.
      const limits = { ...RULE_LIMITS, logLinesPerMatch: 2000 };
      const src = `function onTick(v, api) { var s = 'w'.repeat(${RULE_LIMITS.logLineChars}); for (var i = 0; i < 2000; i++) api.log(s); for (;;) {} }`;
      const l = BotSandbox.load(await factory(), src, { seed: 1, side: 0, info: {}, limits });
      if (!l.ok) throw new Error(JSON.stringify(l));
      const spy = vi.spyOn(QuickJSContext.prototype, 'getString');
      try {
        const r = l.sandbox.tick('{}');
        expect(r).toMatchObject({ status: 'fuel', logs: [] });
        const copied = spy.mock.results.map((x) => (typeof x.value === 'string' ? x.value.length : 0));
        expect(Math.max(0, ...copied)).toBeLessThanOrEqual(MAX_ANSWER_CHARS);
      } finally {
        spy.mockRestore();
        l.sandbox.dispose();
      }
      const few = await status('function onTick(v, api) { api.log("before"); for (;;) {} }');
      expect(few).toMatchObject({ status: 'fuel', logs: ['before'] });
    });
  });

  describe('R1.2-3: Date gives one value in every host time zone', () => {
    const ZONED = [
      "new Date(new String('2020-01-01T00:00:00')).getTime()",
      "new Date({ toString: function () { return '2020-06-01T12:00:00'; } }).getTime()",
      "new Date({ [Symbol.toPrimitive]: function () { return '2020-06-01T12:00:00'; } }).getTime()",
      "new Date({ valueOf: function () { return '2020-06-01T12:00:00'; }, toString: function () { return 'x'; } }).getTime()",
      'typeof Date.prototype.setYear',
      'typeof Date.prototype.getYear',
      // The nearest cases that already worked: a Date, a number object, a text with a zone in its several forms.
      'new Date(new Date(5)).getTime()',
      'new Date({ valueOf: function () { return 7; } }).getTime()',
      'new Date(new Number(9)).getTime()',
      "new Date(new String('2020-01-01T00:00:00Z')).getTime()",
      "new Date('2020-01-01T00:00:00+09:00').getTime()",
      "new Date('2020-01-01T00:00:00-0500').getTime()",
      "Date.parse('2020-01-01T00:00:00.000-05:00')",
      "new Date(2020, 0, 1).getHours()",
      "(function () { var d = new Date(Date.UTC(2020, 0, 1)); d.setFullYear(1999); return d.getTime(); })()",
    ];
    const want = [null, null, null, null, 'undefined', 'undefined', 5, 7, 9, 1577836800000, 1577804400000, 1577854800000, 1577854800000, 0, 915148800000];
    const before = process.env.TZ;

    for (const tz of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
      it(`gives the same values under TZ=${tz}`, async () => {
        process.env.TZ = tz;
        try {
          const l = BotSandbox.load(await quickjsForNode()(), 'function onTick() {}', { seed: 1, side: 0, info: {} });
          if (!l.ok) throw new Error(JSON.stringify(l));
          expect(value(l.sandbox, `[${ZONED.join(', ')}]`)).toEqual(want);
          // The host itself did change zone, so the line above is a real test.
          if (tz !== 'UTC') expect(new Date(2020, 0, 1).getTime()).not.toBe(Date.UTC(2020, 0, 1));
          l.sandbox.dispose();
        } finally {
          if (before === undefined) delete process.env.TZ;
          else process.env.TZ = before;
        }
      });
    }

    it('turns an object to its primitive once, and a throw in it is the bot\'s own error', async () => {
      const sb = await sandbox();
      expect(value(sb, 'var n = 0; new Date({ toString: function () { n++; return "2020-01-01T00:00:00Z"; } }).getTime() + ":" + n')).toBe('1577836800000:1');
      expect(value(sb, 'try { new Date({ valueOf: function () { throw new RangeError("mine"); } }); "made" } catch (e) { e.message }')).toBe('mine');
      expect(value(sb, 'try { new Date({ valueOf: null, toString: null }); "made" } catch (e) { e.name }')).toBe('TypeError');
      sb.dispose();
    });
  });
});

describe('code review, milestone 1, round 3', () => {
  const load = async (src: string) => BotSandbox.load(await factory(), src, { seed: 1, side: 0, info: {} });
  const tick = async (src: string, view = '{}') => {
    const sb = await sandbox(src);
    const r = sb.tick(view);
    sb.dispose();
    return r;
  };

  describe('R1.3-1: the fuel\'s stop cannot be swallowed, by the promise machinery or anything else (D-24)', () => {
    // The review's eight forms: each is the body of a callee `X`, called in a loop on every tick.
    const FORMS: [string, string, string][] = [
      ['an async function', 'async function f() { for (;;) {} }', 'f()'],
      ['a Promise executor', '', 'new Promise(function () { for (;;) {} })'],
      ['an async arrow', 'var f = async () => { for (;;) {} };', 'f()'],
      ['an async generator', 'async function* g() { for (;;) {} }', 'g().next()'],
      ['Promise.allSettled over an endless iterator', 'var o = {}; o[Symbol.iterator] = function () { for (;;) {} };', 'Promise.allSettled(o)'],
      ['Promise.try', '', 'Promise.try(function () { for (;;) {} })'],
      ['a then getter', '', 'Promise.resolve({ get then() { for (;;) {} } })'],
      ['an async callee bounded at 20,000 steps', 'async function f() { for (var i = 0; i < 20000; i++) {} }', 'f()'],
    ];
    const ASYNC_FORMS = new Set([0, 2, 3, 7]);

    for (const [i, [what, setup, call]] of FORMS.entries()) {
      it(`${what}: with a catch round the call the tick is over budget; without one it is an error that says why`, async () => {
        const caught = await tick(`${setup} function onTick() { for (;;) { try { ${call}; } catch (e) {} } }`);
        expect(caught.status, what).toBe('fuel');
        expect(caught.fuel).toBeLessThanOrEqual(RULES.fuelPerTick + 1);
        const bare = await tick(`${setup} function onTick() { for (;;) ${call}; }`);
        expect(bare.status, what).toBe('error');
        expect(bare.error?.message, what).toBe(ASYNC_FORMS.has(i) ? `TypeError: not a function. ${NO_ASYNC}` : "ReferenceError: 'Promise' is not defined");
      });
      it(`${what}: at the top level and in onStart, no match starts`, async () => {
        for (const src of [
          `${setup} for (;;) { try { ${call}; } catch (e) {} } function onTick() {}`,
          `${setup} function onStart() { for (;;) { try { ${call}; } catch (e) {} } } function onTick() {}`,
        ]) {
          expect(await load(src), src).toMatchObject({ ok: false, status: 'fuel', error: { message: 'The bot used its whole time budget while loading.' } });
        }
        for (const src of [`${setup} for (;;) ${call}; function onTick() {}`, `${setup} function onStart() { for (;;) ${call}; } function onTick() {}`]) {
          expect(await load(src), src).toMatchObject({ ok: false, status: 'error' });
        }
      });
    }

    it('the first bot of the review, with a catch, forfeits on tick 99 (the 100-tick rule)', async () => {
      const replay = await replayOf(bot('async function f() { for (;;) {} } function onTick() { for (;;) { try { f(); } catch (e) {} } }'), house('idle'));
      expect(replay.result).toMatchObject({ winner: 'b', reason: 'forfeit', forfeit: 'a', forfeitReason: 'fuel', ticks: RULES.overBudgetForfeitTicks - 1 });
    });

    it('async function onTick is refused at load with words of its own; an async onStart is an error', async () => {
      for (const src of ['async function onTick(view, api) {}', 'var onTick = async (view, api) => {};']) {
        expect(await load(src), src).toEqual({ ok: false, status: 'error', error: { message: NO_ON_TICK_ASYNC, line: null } });
      }
      expect(await load('async function onStart() {} function onTick() {}')).toMatchObject({ ok: false, status: 'error', error: { message: `TypeError: onStart is not a function. ${NO_ASYNC}` } });
      // The nearest case: a source with no onStart, or a plain one, loads as before.
      expect(await load('function onTick() {}')).toMatchObject({ ok: true });
      expect(await load('var n; function onStart(info) { n = info; } function onTick() {}')).toMatchObject({ ok: true });
    });

    it('the nearest cases that held: a missing onTick and a "not a function" without the word async keep their plain words', async () => {
      expect(await load('function onTik() {}')).toEqual({ ok: false, status: 'error', error: { message: NO_ON_TICK, line: null } });
      const r = await tick('var o = {}; function onTick() { o.nothing(); }');
      expect(r.error?.message).toBe('TypeError: not a function');
      // A word in a comment adds the sentence to an error that happens anyway, and refuses nothing.
      const c = await tick('// not async yet\nvar o = {}; function onTick() { o.nothing(); }');
      expect(c.error?.message).toBe(`TypeError: not a function. ${NO_ASYNC}`);
      expect((await tick('// async later\nfunction onTick(view, api) { api.move(1, 1, 1); }')).status).toBe('ok');
    });

    // Routes outside the promise machinery, found while fixing it: an iterator's return() under a throw (its error is
    // discarded, by the language's rules), a spread, Object.fromEntries and the groupBy functions over an endless iterator.
    const ENDLESS = 'var it = { next: Object }; it[Symbol.iterator] = function () { return it; };';
    const SLOW_RETURN = 'var it = { next: Object, return: function () { for (;;) {} } }; it[Symbol.iterator] = function () { return it; };';
    const ROUTES: [string, string, string][] = [
      ['a for-of whose iterator\'s return() loops, closed by a throw', SLOW_RETURN, 'for (var x of it) throw 0'],
      ['a spread of an endless iterator', ENDLESS, '[...it]'],
      ['Object.fromEntries of an endless iterator', ENDLESS, 'Object.fromEntries(it)'],
      ['Iterator.prototype.map whose callback throws', ENDLESS, 'Iterator.from(it).map(function () { throw 0; }).next()'],
      ['Map.groupBy whose callback throws, and return() loops', SLOW_RETURN, 'Map.groupBy(it, function () { throw 0; })'],
      ['Object.groupBy the same', SLOW_RETURN, 'Object.groupBy(it, function () { throw 0; })'],
      ['Array.from with a mapper that throws', SLOW_RETURN, 'Array.from(it, function () { throw 0; })'],
      ['new WeakMap, whose entry is not an object', SLOW_RETURN, 'new WeakMap(it)'],
      ['Iterator.prototype.some', SLOW_RETURN, 'Iterator.from(it).some(function () { throw 0; })'],
    ];
    for (const [what, setup, call] of ROUTES) {
      it(`${what}: a loop round it with a catch is over budget, and at the top level no match starts`, async () => {
        const r = await tick(`${setup} function onTick() { for (;;) { try { ${call}; } catch (e) {} } }`);
        expect(r.status, what).toBe('fuel');
        expect(await load(`${setup} for (;;) { try { ${call}; } catch (e) {} } function onTick() {}`), what).toMatchObject({ ok: false, status: 'fuel' });
      });
    }

    it('other forms: nested async functions, a generator with try/finally, Reflect.apply, a plain function with finally', async () => {
      for (const src of [
        'async function h() { for (;;) {} } async function f() { for (;;) { try { h(); } catch (e) {} } } function onTick() { for (;;) { try { f(); } catch (e) {} } }',
        'function* g() { try { for (;;) {} } finally { return 1; } } function onTick() { for (;;) { try { g().next(); } catch (e) {} } }',
        'async function f() { for (;;) {} } function onTick() { for (;;) { try { Reflect.apply(f, null, []); } catch (e) {} } }',
        'function f() { try { for (;;) {} } finally { return 1; } } function onTick() { for (;;) f(); }',
      ]) {
        expect((await tick(src)).status, src).toBe('fuel');
      }
    });

    it('a stopped call that then returns is over budget, with the lines it logged before the stop (R1.3-8 (2))', async () => {
      // The stop is discarded by the iterator's return(); the bot goes on to give a command. Without the check that a
      // stopped call is over budget however it ended, this answered "memory" (the runner's probe cannot start).
      const sb = await sandbox(`${SLOW_RETURN} function onTick(view, api) { api.log("before"); if (view.swallow) { try { for (var x of it) throw 0; } catch (e) {} } api.move(1, 1, 1); }`);
      expect(sb.tick('{"swallow":1}')).toMatchObject({ status: 'fuel', commands: [], logs: ['before'] });
      expect(sb.tick('{}')).toMatchObject({ status: 'ok', commands: [['move', 1, 1, 1]], logs: ['before'] });
      sb.dispose();
      // The same with nothing after the swallowed stop: onTick returns normally, and the runner's own memory probe
      // cannot start (the stack is at one byte). Over budget, not out of memory.
      const quiet = await sandbox(`${SLOW_RETURN} function onTick(view, api) { api.log("q"); if (view.swallow) { try { for (var x of it) throw 0; } catch (e) {} } }`);
      expect(quiet.tick('{"swallow":1}')).toMatchObject({ status: 'fuel', logs: ['q'] });
      expect(quiet.tick('{}')).toMatchObject({ status: 'ok', logs: ['q'] });
      quiet.dispose();
    });

    it('what worked before still does: a plain loop is "fuel", the next tick is ordinary, with the same stack depth', async () => {
      const sb = await sandbox('function d(n) { return n ? d(n - 1) + 1 : 0; } function onTick(view, api) { if (view.stop) for (;;) {} var lo = 0, hi = 5000; while (lo < hi) { var m = (lo + hi + 1) >> 1; try { d(m); lo = m; } catch (e) { hi = m - 1; } } api.log(lo); }');
      const depth = sb.tick('{}');
      expect(depth.status).toBe('ok');
      expect(Number(depth.logs[0])).toBeGreaterThan(100);
      expect(sb.tick('{"stop":1}').status).toBe('fuel');
      expect(sb.tick('{}').logs).toEqual(depth.logs);
      expect(sb.tick('{"stop":1}').status).toBe('fuel');
      expect(sb.tick('{}').logs).toEqual(depth.logs);
      sb.dispose();
    });

    it('an async function in the source prints nothing when its sandbox is freed, and other lines still reach the console', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const sb = await sandbox('async function f() {} function onTick() { try { f(); } catch (e) {} }');
        expect(sb.tick('{}').status).toBe('ok');
        sb.dispose();
        expect(spy).not.toHaveBeenCalled();
        quietPrintErr(true, `Aborted(${FREE_RUNTIME_ABORT}, at: quickjs.c)`);
        expect(spy).not.toHaveBeenCalled();
        quietPrintErr(true, 'something else');
        expect(spy).toHaveBeenCalledWith('something else');
        // R1.F1-4 (4): for a bot that made no async function the line means a handle the host forgot, and it stays.
        quietPrintErr(false, `Aborted(${FREE_RUNTIME_ABORT}, at: quickjs.c)`);
        expect(spy).toHaveBeenCalledTimes(2);
      } finally {
        spy.mockRestore();
      }
      // The next sandbox from the same factory is not affected.
      expect((await tick('function onTick(view, api) { api.move(1, 1, 1); }')).commands).toEqual([['move', 1, 1, 1]]);
    });
  });

  describe('R1.1-4 (reopened): String.raw walks its length in JavaScript (D-25)', () => {
    for (const [what, setup, call] of [
      ['a length of 2 ** 53 - 1', '', 'String.raw({ raw: { length: 9007199254740991 } })'],
      ['1e9 behind a catch', '', 'try { String.raw({ raw: { length: 1e9 } }); } catch (e) {}'],
      ['a length that answers 3e7, then 0', 'var n = 0, o = { get length() { return n++ % 2 ? 0 : 3e7; } };', 'String.raw({ raw: o })'],
      ['a Proxy as raw', 'var p = new Proxy({}, { get: function (t, k) { return k === "length" ? 3e7 : "x"; } });', 'String.raw({ raw: p })'],
      ['a sparse array as raw', 'var a = []; a.length = 3e7;', 'String.raw({ raw: a })'],
      ['Reflect.apply', '', 'Reflect.apply(String.raw, null, [{ raw: { length: 1e9 } }])'],
    ] as const) {
      it(`stops ${what}, in onTick and at the top level`, async () => {
        const r = await tick(`${setup} function onTick() { ${call}; }`);
        expect(r.status, what).toBe('fuel');
        expect(await load(`${setup} ${call}; function onTick() {}`), what).toMatchObject({ ok: false, status: 'fuel' });
      });
    }

    it('gives Node\'s answers for ordinary uses, with its name and length', async () => {
      const sb = await sandbox();
      const cases = [
        'String.raw`a\\n${1}b${2}`',
        'String.raw`\\u0041${"x"}`',
        'String.raw({ raw: ["a", "b", "c"] }, 1, 2)',
        'String.raw({ raw: "xyz" }, 1, 2, 3, 4)',
        'String.raw({ raw: { length: 3, 0: "p", 1: "q", 2: "r" } }, 9)',
        'String.raw({ raw: ["a", "b"] })',
        'String.raw({ raw: { length: -2, 0: "a" } })',
        'String.raw({ raw: { length: "2", 0: "a", 1: "b" } }, "-")',
        'String.raw({ raw: { length: 2.7, 0: "a", 1: "b", 2: "c" } }, "-")',
        'String.raw({ raw: [] }, 1)',
        'String.raw({ raw: [1, null, undefined] }, true, {})',
        '(function () { var n = 0, o = { get length() { n++; return 2; }, 0: "a", 1: "b" }; return [String.raw({ raw: o }, "-"), n]; })()',
        '[String.raw.name, String.raw.length, Object.getOwnPropertyDescriptor(String, "raw").enumerable]',
        // R1.F1-4 (2): a method, as the built-in is: no prototype and not a constructor.
        '[Object.prototype.hasOwnProperty.call(String.raw, "prototype"), (function () { try { new String.raw({ raw: ["a"] }); return "made"; } catch (e) { return e.name; } })()]',
        '(function () { try { String.raw(); } catch (e) { return e.name; } })()',
        '(function () { try { String.raw({}); } catch (e) { return e.name; } })()',
        '(function () { try { String.raw({ raw: ["a", "b"] }, Symbol()); } catch (e) { return e.name; } })()',
      ];
      for (const code of cases) expect(value(sb, code), code).toEqual(runInNewContext(code));
      sb.dispose();
    });
  });

  describe('R1.1-8 (reopened): nothing thrown is copied out whole', () => {
    // Since R3a.1-7 a command keeps no object, so a toJSON is reached only through api.log (which catches what it
    // throws) or the bot's own JSON.stringify: these throw from onTick and from a toJSON inside it.
    it('a thrown symbol or function has fixed words, through a toJSON and from onTick itself', async () => {
      // 300,000 characters: Symbol is charged for its description since R3a.1-1, and 1 MB is over the load's fuel.
      const sb = await sandbox('var S = Symbol(' + built('x', 300000) + '); var o = { toJSON: function () { throw S; } }, p = { toJSON: function () { throw function f() { return "y".repeat(10); }; } };\nfunction onTick(view, api) { if (view.k === 0) JSON.stringify(o); if (view.k === 1) JSON.stringify(p); if (view.k === 2) throw S; if (view.k === 3) throw onTick; }');
      expect([0, 1, 2, 3].map((k) => sb.tick(JSON.stringify({ k })).error?.message)).toEqual(['The bot threw a symbol', 'The bot threw a function', 'The bot threw a symbol', 'The bot threw a function']);
      sb.dispose();
    });
    it('the nearest cases that held: a string, a number, a boolean and undefined are named, by both routes', async () => {
      const sb = await sandbox('var v = ["s", 3, true, undefined]; function onTick(view, api) { var t = v[view.k]; if (view.json) JSON.stringify({ toJSON: function () { throw t; } }); else throw t; }');
      const want = ['The bot threw "s"', 'The bot threw 3', 'The bot threw true', 'The bot threw undefined'];
      for (const json of [0, 1]) expect([0, 1, 2, 3].map((k) => sb.tick(JSON.stringify({ k, json })).error?.message)).toEqual(want);
      sb.dispose();
    });
  });

  describe('R1.3-8 (2, 4): the typed arrays\' wrappers', () => {
    it('stop a typed array whose three own properties lie', async () => {
      const r = await tick('var t = new Uint8Array(8 * 1048576); Object.defineProperty(t, "length", { value: 0 }); Object.defineProperty(t, "byteLength", { value: 0 }); Object.defineProperty(t, "buffer", { value: new ArrayBuffer(0) });\nfunction onTick() { for (var i = 0; i < 300; i++) t.indexOf(1); }');
      expect(r.status).toBe('fuel');
    });
    it('keep the built-ins\' length as well as their names', async () => {
      const sb = await sandbox();
      const names = ['copyWithin', 'every', 'fill', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'forEach', 'includes', 'indexOf', 'join', 'lastIndexOf', 'map', 'reduce', 'reduceRight', 'reverse', 'set', 'slice', 'some', 'toLocaleString', 'toReversed', 'with'];
      const TP = Object.getPrototypeOf(Int8Array.prototype) as Record<string, (...a: unknown[]) => unknown>;
      expect(value(sb, `(function () { var TP = Object.getPrototypeOf(Int8Array.prototype); return ${JSON.stringify(names)}.map(function (k) { return [TP[k].name, TP[k].length]; }); })()`)).toEqual(names.map((k) => [TP[k].name, TP[k].length]));
      sb.dispose();
    });
  });
});

describe('code review, carried to milestone 2', () => {
  const tick = async (src: string, view = '{}') => {
    const sb = await sandbox(src);
    const r = sb.tick(view);
    sb.dispose();
    return r;
  };

  describe('R1.F1-2: what a bot that uses async is told', () => {
    it('an async callback given to a walker, an async comparison and import() each get the reason', async () => {
      expect((await tick('function onTick(view, api) { [1, 2].forEach(async function (u) { api.move(u, 3, 3); }); }')).error?.message).toBe(`TypeError: object is not a function. ${NO_ASYNC}`);
      expect((await tick('function onTick() { [2, 1].sort(async function (a, b) { return a - b; }); }')).error?.message).toBe(
        `TypeError: The comparison function must be either a function or undefined. ${NO_ASYNC}`,
      );
      expect((await tick('function onTick() { import("fs"); }')).error?.message).toBe(`TypeError: not a function. ${NO_IMPORT}`);
      expect((await tick('function onTick() { import ("fs"); }')).error?.message).toBe(`TypeError: not a function. ${NO_IMPORT}`);
    });
    it('the nearest cases keep their plain words: the same errors in a source that names neither', async () => {
      expect((await tick('function onTick() { [1, 2].forEach(5); }')).error?.message).toBe('TypeError: number is not a function');
      expect((await tick('function onTick() { [2, 1].sort(5); }')).error?.message).toBe('TypeError: The comparison function must be either a function or undefined');
      expect((await tick('var o = { important: 1 }; function onTick() { o.nothing(); }')).error?.message).toBe('TypeError: not a function');
      // Another form: a property named import is not a call of import().
      expect((await tick('var o = { import: 1 }; function onTick() { o.import(); }')).error?.message).toBe('TypeError: not a function');
    });
    it('a bot that makes an async closure over fresh data on every tick and never calls it forfeits for memory, and the page says why', async () => {
      const src = 'function onTick(view, api) { var grid = []; for (var i = 0; i < 1000; i++) grid[i] = i; var plan = async () => grid.length; var u = view.units[0]; if (u) api.move(u.id, 3, 3); }';
      const replay = await replayOf(bot(src), house('idle'));
      expect(replay.result).toMatchObject({ forfeit: 'a', forfeitReason: 'memory' });
      expect(memoryNote(replay, src)).toBe(ASYNC_MEMORY);
      // The nearest case: the same bot with a plain arrow plays to the cap, and a memory forfeit without async gets no note.
      const plain = await replayOf(bot(src.replace('async ', '')), house('idle'));
      expect(plain.result.reason).toBe('cap');
      expect(memoryNote(replay, src.replace('async ', ''))).toBeNull();
      expect(memoryNote(plain, src)).toBeNull();
    });
  });

  describe('code review, milestone 2, round 1: R2.1-8 (5) and (6)', () => {
    it('(6) a string replacement that is an async function, and import() with a comment before its bracket, get their words', async () => {
      expect((await tick('function onTick() { "abc".replace("b", async function () {}); }')).error?.message).toBe(`TypeError: toPrimitive. ${NO_ASYNC}`);
      expect((await tick('function onTick() { "abc".replace(/b/, async () => 1); }')).error?.message).toBe(`TypeError: toPrimitive. ${NO_ASYNC}`);
      expect((await tick('function onTick() { import /* x */ ("fs"); }')).error?.message).toBe(`TypeError: not a function. ${NO_IMPORT}`);
      expect((await tick('function onTick() { import // a comment\n ("fs"); }')).error?.message).toBe(`TypeError: not a function. ${NO_IMPORT}`);
      // The nearest cases keep their words: the same error without async, and a property named import.
      expect((await tick('function onTick() { "abc".replace("b", { toString: undefined, valueOf: undefined }); }')).error?.message).toBe('TypeError: toPrimitive');
      expect((await tick('var o = { import: 1 }; function onTick() { o.import /* x */ (); }')).error?.message).toBe('TypeError: not a function');
    });

    it('(5) the memory note is for a memory forfeit only: a fuel forfeit of a source that holds async gets none', async () => {
      const src = 'async function never() {} function onTick() { for (;;) {} }';
      const replay = await replayOf(bot(src), house('idle'));
      expect(replay.result).toMatchObject({ forfeit: 'a', forfeitReason: 'fuel' });
      expect(memoryNote(replay, src)).toBeNull();
    }, 60_000);

    it('(5) the free-time abort is expected only for a source that mentions async or import(', async () => {
      for (const [src, want] of [
        ['function onTick() {}', 0],
        ['async function f() {} function onTick() {}', 1],
        ['function onTick() { if (0) import("x"); }', 1],
      ] as const) {
        const spy = vi.fn();
        const module = (await factory()) as BotModule;
        module.expectFreeAbort = spy;
        const loaded = BotSandbox.load(module, src, { seed: 1, side: 0, info: {} });
        if (!loaded.ok) throw new Error(JSON.stringify(loaded));
        loaded.sandbox.dispose();
        expect(spy, src).toHaveBeenCalledTimes(want);
      }
    });
  });

  describe('code review, milestone 2, round 3: R2.3-5, the one-pass scan agrees with the scan it replaces', () => {
    /** The scan of 1708872 (R2.2-1), kept here as the reference for what counts as a call. */
    function before(src: string): boolean {
      let noBlockEnd = Infinity;
      let noLineEnd = Infinity;
      for (let i = src.indexOf('import'); i >= 0; i = src.indexOf('import', i + 6)) {
        if (i > 0 && /[\w$.]/.test(src[i - 1])) continue;
        let j = i + 6;
        for (;;) {
          const c = src[j];
          if (c === undefined) break;
          if (/\s/.test(c)) j++;
          else if (c === '/' && src[j + 1] === '*') {
            const e = j >= noBlockEnd ? -1 : src.indexOf('*/', j + 2);
            if (e < 0) {
              noBlockEnd = Math.min(noBlockEnd, j);
              j = src.length;
              break;
            }
            j = e + 2;
          } else if (c === '/' && src[j + 1] === '/') {
            const e = j >= noLineEnd ? -1 : src.indexOf('\n', j + 2);
            if (e < 0) {
              noLineEnd = Math.min(noLineEnd, j);
              j = src.length;
              break;
            }
            j = e + 1;
          } else break;
        }
        if (src[j] === '(') return true;
      }
      return false;
    }
    // R3a.1-8 (1): the reference ends a line comment at \n only, the language (and the scan) at \r, U+2028 and U+2029
    // too; so the reference reads each of them as \n, which is white space like them everywhere else.
    const lines = (src: string) => src.replace(/[\r\u2028\u2029]/g, '\n');
    it('on 200,000 random short sources and 20,000 longer ones, with Unicode white space and line ends', () => {
      const parts = ['import', '(', ')', '/*', '*/', '//', '\n', ' ', 'x', '.', '$', '/', '*', 'im', 'port', '\u00a0', '\u2028', '\u2029', '\r', '\u3000', '\t'];
      const next = rng(11);
      for (const [count, most] of [[200_000, 9], [20_000, 40]] as const) {
        for (let n = 0; n < count; n++) {
          let src = '';
          const k = 1 + Math.floor(next() * most);
          for (let i = 0; i < k; i++) src += parts[Math.floor(next() * parts.length)];
          if (callsImport(src) !== before(lines(src))) expect(callsImport(src), JSON.stringify(src)).toBe(before(lines(src)));
        }
      }
      // A comment ends at its first end mark: these are not calls (round 3 found the old pattern wrong on them).
      expect(callsImport('import/**/*/(')).toBe(false);
      expect(callsImport('import/* a */ b */(')).toBe(false);
      expect(callsImport('import /* a */ // b\n (')).toBe(true);
      expect(callsImport('x.import(')).toBe(false);
      expect(callsImport('')).toBe(false);
    });
    it('R3a.1-8 (1): a line comment ends at \r, U+2028 and U+2029 as at \n', () => {
      for (const end of ['\r', '\u2028', '\u2029', '\r\n']) expect(callsImport(`import//x${end}('m')`), JSON.stringify(end)).toBe(true);
      // The nearest cases that already held: a newline ends it, and a comment that never ends hides the bracket.
      expect(callsImport("import//x\n('m')")).toBe(true);
      expect(callsImport("import//x('m')")).toBe(false);
      expect(callsImport("import//x\u00a0('m')")).toBe(false);
    });
  });

  describe('code review, milestone 2, round 2: R2.2-1, the import() scan is linear', () => {
    // The pattern of 090e970, the reference for what counts as a call (its time doubled with every comment).
    const OLD = new RegExp('(?<![\\w$.])import(?:\\s|/\\*[\\s\\S]*?\\*/|//[^\\n]*\\n)*[(]');
    it('agrees with the old pattern on 20,000 random short sources made of import, brackets, comment marks and white space', () => {
      const parts = ['import', '(', ')', '/*', '*/', '//', '\n', ' ', 'x', '.', '$', '/', '*', 'im', 'port'];
      const next = rng(7);
      for (let n = 0; n < 20_000; n++) {
        let src = '';
        const k = 1 + Math.floor(next() * 9);
        for (let i = 0; i < k; i++) src += parts[Math.floor(next() * parts.length)];
        expect(callsImport(src), JSON.stringify(src)).toBe(OLD.test(src));
      }
    });

    it('takes time in proportion to the size, from the 64 KB cap to four times it, for the shortest repeated units, and the review\'s source holds no worker', async () => {
      // No wall-clock limit (R2.3-7 (1)): two sizes are compared. Each is timed as the fastest of five runs, the two
      // sizes taking turns (after one run each to warm up), so a slow spell of a shared host weighs on both. A slow
      // spell can still last longer than one size's runs (R6b.1-6: 8.8 times once, on CI), so the comparison is made up
      // to three times and holds if any time holds. That does not loosen the bound: a scan that is quadratic is about
      // 16 times as slow at four times the size every time, and fails all three.
      const ratio = (small: () => unknown, large: () => unknown): [number, number] => {
        small();
        large();
        let [a, b] = [Infinity, Infinity];
        for (let i = 0; i < 5; i++) {
          let t0 = performance.now();
          small();
          a = Math.min(a, performance.now() - t0);
          t0 = performance.now();
          large();
          b = Math.min(b, performance.now() - t0);
        }
        return [a, b];
      };
      const timed = (small: () => unknown, large: () => unknown, holds: (a: number, b: number) => boolean): [number, number] => {
        let last: [number, number] = [0, 0];
        for (let attempt = 0; attempt < 3; attempt++) {
          last = ratio(small, large);
          if (holds(...last)) break;
        }
        return last;
      };
      // The six shortest repeated units, and R2.3-5's three whose comments do end (quadratic in the scan of 1708872).
      const ending = (u: string, end: string) => (k: number) => u.repeat(k) + end;
      const shapes: [string, (bytes: number) => string][] = [
        ...['import/*', 'import//', 'import/**/', '/**/', 'import ', 'import/**/x'].map((unit): [string, (bytes: number) => string] => [unit, (bytes) => unit.repeat(Math.floor(bytes / unit.length))]),
        ['import/* ... */', (bytes) => ending('import/*', '*/')(Math.floor(bytes / 8))],
        ['import//\\n/* ... */', (bytes) => ending('import//\n/*', '*/')(Math.floor(bytes / 11))],
        ['import/* ... *//*', (bytes) => 'import/*'.repeat(Math.floor(bytes / 16)) + '*//*'.repeat(Math.floor(bytes / 16))],
      ];
      for (const [unit, make] of shapes) {
        // A practice run has no size cap, so the scan is timed beyond the 64 KB of a saved bot too.
        const cap = make(65536);
        const four = make(262144);
        const [t64, t256] = timed(() => callsImport(cap), () => callsImport(four), (a, b) => b < 8 * a + 2);
        // Four times the size: linear time is about four times as long, quadratic sixteen times. Without the memo of
        // the line ends, 'import//' takes about 16 times as long (R2.3-7 (3)).
        expect(t256, unit).toBeLessThan(8 * t64 + 2);
      }
      // The review's hostile line: import and empty comments with no bracket, then a real bot, loaded with 12 and with
      // 24 comments. The pattern of 090e970 doubled its time with every comment: at 24 this fails in about 0.1 s, where
      // 40 would hold the job, since a test's time limit cannot stop a pattern match (R2.3-7 (2)).
      const module = await factory();
      const load = (n: number) => () => {
        const loaded = BotSandbox.load(module, `function onTick() {}\n// import${'/**/'.repeat(n)}x\n`, { seed: 1, side: 0, info: {} });
        if (!loaded.ok) throw new Error(JSON.stringify(loaded));
        loaded.sandbox.dispose();
      };
      const [t12, t24] = timed(load(12), load(24), (a, b) => b < 4 * a + 5);
      expect(t24).toBeLessThan(4 * t12 + 5);
      expect(callsImport(`import${'/**/'.repeat(40)}(`)).toBe(true);
    });
  });

  describe('R2.3-6: a zone counts only after a time of day, so no text is read in the host\'s zone', () => {
    // Round 3's three texts end in a sign and digits that are a year or a time, not a zone: NaN now, as other texts
    // without a zone are. The nearest cases keep their value: a time with a zone, Date's own text, a Z after a time.
    const texts = ['12-25-2020', 'Jan-01-2020', '1/1/2020-10:30', '2020-01-01Z', 'Jan 1 2020 10:00 +0100', '2020-01-01T10:00:00.000Z', '2020-01-01T10:00+01:00', '2020-01-01T10:00-0130', 'Wed, 01 Jan 2020 10:00:00 GMT+0100', 'Wed, 01 Jan 2020 10:00:00 UTC-02:00', 'Jan 1 2020 10:00', '2020-01-01T10:00'];
    const want = [null, null, null, null, 1577869200000, 1577872800000, 1577869200000, 1577878200000, 1577869200000, 1577880000000, null, null];
    const code = `[${texts.map((t) => `Date.parse(${JSON.stringify(t)})`).join(', ')}]`;
    const before = process.env.TZ;
    for (const tz of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
      it(`under TZ=${tz}`, async () => {
        process.env.TZ = tz;
        try {
          const l = BotSandbox.load(await quickjsForNode()(), 'function onTick() {}', { seed: 1, side: 0, info: {} });
          if (!l.ok) throw new Error(JSON.stringify(l));
          expect(value(l.sandbox, code)).toEqual(want);
          l.sandbox.dispose();
        } finally {
          if (before === undefined) delete process.env.TZ;
          else process.env.TZ = before;
        }
      });
    }
  });

  describe('D-4: a date-only text is UTC, as the language reads it, in every host zone', () => {
    const code = '[Date.parse("2020-01-01"), new Date("2020-01").getTime(), new Date("+002020-01-01").getTime(), Date.parse("2020"), new Date(String(new Date(0))).getTime(), Date.parse("2020-1-1"), Date.parse("2020-01-01 "), Date.parse("2020-01-0"), Date.parse("12020-01-01")]';
    const want = [1577836800000, 1577836800000, 1577836800000, 1577836800000, 0, null, null, null, null];
    const before = process.env.TZ;
    for (const tz of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
      it(`under TZ=${tz}`, async () => {
        process.env.TZ = tz;
        try {
          const l = BotSandbox.load(await quickjsForNode()(), 'function onTick() {}', { seed: 1, side: 0, info: {} });
          if (!l.ok) throw new Error(JSON.stringify(l));
          expect(value(l.sandbox, code)).toEqual(want);
          l.sandbox.dispose();
        } finally {
          if (before === undefined) delete process.env.TZ;
          else process.env.TZ = before;
        }
      });
    }
  });
});
