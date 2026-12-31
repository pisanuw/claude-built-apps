/**
 * The lines carried from m3a to m3b in src/core (build/review-index.md): R3a.3-3 (2), a key-list JSON.stringify
 * charged once for each piece it makes, and R3a.3-5 (1), brand checks that need no throw (a throw builds a backtrace
 * as deep as the stack, on the bot's behalf).
 */
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { BotSandbox, HOUSE_BOTS, playMatch, RULE_LIMITS } from '../src/core/index.ts';
import { sha256 } from '../src/core/sha256.ts';
import { STARTER_BOT } from '../src/ui/starter.ts';
import { factory, STARTER_1708872, turn } from './helpers.ts';

async function ticks(source: string, n = 3) {
  await turn();
  const l = BotSandbox.load(await factory(), source, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000 } });
  if (!l.ok) throw new Error(JSON.stringify(l));
  const out: { status: string; ms: number; logs: string[] }[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    const r = l.sandbox.tick('{}');
    out.push({ status: r.status, ms: performance.now() - t0, logs: r.logs });
  }
  l.sandbox.dispose();
  return out;
}

describe('R3a.3-3 (2): a key-list JSON.stringify charges each piece once, not the nested text again at each level', () => {
  it('twenty levels around a text of 2,000 characters, with a key list and an indent, stay within a tick (each tick "fuel" before)', async () => {
    const r = await ticks('var o = "x".repeat(2000); for (var i = 0; i < 20; i++) o = { a: o, b: 1 };\nfunction onTick(v, api) { api.log(String(JSON.stringify(o, ["a", "b"], 2).length)); }');
    expect(r.map((t) => t.status)).toEqual(['ok', 'ok', 'ok']);
    // The language's own text, the same length.
    let o: unknown = 'x'.repeat(2000);
    for (let i = 0; i < 20; i++) o = { a: o, b: 1 };
    expect(r[0].logs[0]).toBe(String(JSON.stringify(o, ['a', 'b'], 2).length));
  });

  it('the nearest case still charged: one level with a text of 40,000 characters ends "fuel"', async () => {
    const r = await ticks('var o = { a: "x".repeat(40000) };\nfunction onTick() { JSON.stringify(o, ["a"], 2); }');
    expect(r.map((t) => t.status)).toEqual(['fuel', 'fuel', 'fuel']);
  });
});

describe('R3a.3-5 (1): the typed arrays\' brand checks throw no error', () => {
  it('a typed array made from an array inside a stack 300 deep: the fuel stops the tick in milliseconds (140 ms before)', async () => {
    const r = await ticks('var arr = [1, 2, 3];\nfunction deep(n) { if (n === 0) { for (;;) new Uint8Array(arr); } return deep(n - 1); }\nfunction onTick() { deep(300); }');
    expect(r.every((t) => t.status === 'fuel')).toBe(true);
    expect(Math.min(...r.map((t) => t.ms))).toBeLessThan(40);
  });

  it('typed arrays are still told from buffers, arrays and array-likes as the language tells them', async () => {
    const r = await ticks(`function onTick(v, api) {
      var b = new ArrayBuffer(8), f = new Float32Array([1.5, 2]), out = [];
      out.push(Array.from(new Uint8Array(b)).length, Array.from(new Uint8Array(f)).join(), Array.from(new Int16Array([3, 4])).join(), Array.from(new Uint8Array({ length: 2, 0: 7 })).join());
      out.push(Array.from(new Uint8Array(new Proxy([5, 6], {}))).join());
      var t = new Int8Array(4); t.set(new Int8Array([1, 2]), 1); out.push(Array.from(t).join());
      out.push(Array.from(Uint8Array.from(new Int8Array([-1, 2]))).join());
      api.log(JSON.stringify(out));
    }`, 1);
    expect(JSON.parse(r[0].logs[0])).toEqual([8, '1,2', '3,4', '7,0', '5,6', '0,1,2,0', '255,2']);
  });
});

describe('RM3a.R3-1: a property of strings with v is charged at each place it is tried', () => {
  // Manager's rows at 8f44594 (acceptance/m3a.md, "A new route"): each ended "ok" at 1 unit, 9 to 18 ms a tick.
  const ROWS: [string, string, string, number][] = [
    ['match of 500 emoji, natively', 'var t = "\\u{1F600}".repeat(500), re = /\\p{RGI_Emoji}/gv; re.test("");', 'tt = t.match(re)', 1],
    ['the same as two calls on 250', 'var t = "\\u{1F600}".repeat(250), re = /\\p{RGI_Emoji}/gv; re.test("");', 'tt = t.match(re)', 2],
    ['replace of 500 emoji, natively', 'var t = "\\u{1F600}".repeat(500), re = /\\p{RGI_Emoji}/gv; re.test("");', 'tt = t.replace(re, "x")', 1],
    ['test("a"), 150 a tick', 'var re = /\\p{RGI_Emoji}/v; re.test("");', 'tt = re.test("a")', 150],
  ];
  for (const [name, setup, call, calls] of ROWS) {
    it(`${name} ends "fuel", stopped before the engine tries the strings`, async () => {
      const r = await ticks(`var tt; ${setup}\nfunction onTick() { for (var c = 0; c < ${calls}; c++) { ${call}; } }`);
      expect(r.map((t) => t.status)).toEqual(['fuel', 'fuel', 'fuel']);
      expect(Math.min(...r.map((t) => t.ms))).toBeLessThan(8);
    });
  }
  it('the nearest cases: one test of a short name, an emoji class without v (a class of code points), and \\q strings stay cheap', async () => {
    // TR3b-2 (D-99): the place at the text's end is charged too, so a test of one character ("o", two places) is the
    // nearest case that fits a tick; "ok" (three places, about 2 units of native work by the Reviewer's 150-call row, about 39 us a place) does not.
    expect((await ticks('var re = /\\p{RGI_Emoji}/v; re.test("");\nfunction onTick() { re.test("o"); }'))[0].status).toBe('ok');
    expect((await ticks('var t = "\\u{1F600}".repeat(500), re = /\\p{Emoji}/gu; re.test("");\nfunction onTick() { t.match(re); }'))[0].status).toBe('ok');
    expect((await ticks('var t = "a".repeat(500), re = /[\\q{abc|def}]/v; re.test("");\nfunction onTick() { re.test(t); }'))[0].status).toBe('ok');
  });
});

/** Calls of expr that fit in 20 units of fuel, in one tick of fuelPerTick 20 (AC-99 (a)'s measure, D-67). */
async function callsIn20(setup: string, expr: string) {
  await turn();
  const l = BotSandbox.load(await factory(), `${setup}\nvar N = 0;\nfunction onTick(v, api) { if (v.k === 2) { api.log(String(N)); return; } N = 0; for (;;) { ${expr}; N++; } }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000, fuelPerTick: 20 } });
  if (!l.ok) throw new Error(JSON.stringify(l));
  l.sandbox.tick(JSON.stringify({ k: 1 }));
  const n = Number(l.sandbox.tick(JSON.stringify({ k: 2 })).logs[0]);
  l.sandbox.dispose();
  return n;
}
/** The JSON of an expression in the sandbox, and in a fresh context of Node's (so no test changes this process's built-ins). */
async function both(expr: string) {
  const r = await ticks(`function onTick(v, api) { api.log(JSON.stringify(${expr})); }`, 1);
  expect(r[0].status, expr).toBe('ok');
  return [JSON.parse(r[0].logs[0]), JSON.parse(JSON.stringify(runInNewContext(expr)))];
}
const VIEWISH = (L: number) => JSON.stringify('{"id":12,"type":"worker","x":31,"y":17,"hp":40,"order":{"type":"mine","node":3}},'.repeat(Math.ceil(L / 80)).slice(0, L));

describe('R3a.F2-2: a backreference in a lookbehind compares the text before the place: the whole text bounds it (D-74)', () => {
  const T = 'var t = "a".repeat(6010);';
  const ROWS: [string, string, string][] = [
    ['the Reviewer\'s first row, sticky, at the text\'s end', '/(?<=(.{3000}))(?:(?<=\\1)){10000}b/y', 're.lastIndex = 6010; re.test(t)'],
    ['the same with g', '/(?<=(.{3000}))(?:(?<=\\1)){10000}b/g', 're.lastIndex = 6010; re.test(t)'],
    ['the same, sticky, one character before the end', '/(?<=(.{3000}))(?:(?<=\\1)){10000}b/y', 're.lastIndex = 6009; re.test(t)'],
    ['an unbounded group, sticky, at the end (the Reviewer\'s fourth row)', '/(?<=(a+))(?:(?<=\\1)){10000}b/y', 're.lastIndex = 6010; re.test(t)'],
  ];
  for (const [name, re, call] of ROWS) {
    it(`${name}: "fuel" in one call, before the engine compares (at 483eccb, "ok" ticks of 29 to 80 ms)`, async () => {
      const out = await ticks(`${T} var re = ${re}; re.test(""); t.charCodeAt(0);\nfunction onTick() { ${call}; }`, 2);
      expect(out.map((o) => o.status)).toEqual(['fuel', 'fuel']);
      expect(Math.min(...out.map((o) => o.ms))).toBeLessThan(40);
    }, 30_000);
  }
  it('the nearest cases: (\\d)\\1 with g at the text\'s end, and a lookbehind with no backreference, stay as they were', async () => {
    const view = VIEWISH(400);
    expect(await callsIn20(`var t = ${view}, re = /(\\d)\\1/g;`, 're.lastIndex = t.length; re.test(t)')).toBeGreaterThanOrEqual(80);
    expect(await callsIn20(`var t = ${view};`, '/(?<=x)\\d/.test(t)')).toBeGreaterThanOrEqual(80);
  }, 30_000);
});

describe('CR-15, AC-100: replace and replaceAll with a text pattern, natively, charged by the search and the text made (D-75)', () => {
  const ROWS = JSON.parse(fs.readFileSync('test/fixtures/text-replace-1708872.json', 'utf8')) as { rows: { line: string; code: string; opponent: string; map: string; hash: string }[] };
  it('(a): the starter with each line, against Idle, the Rusher and the Turtler on both maps: 0 over-budget ticks, and the replays of 1708872', async () => {
    expect(ROWS.rows).toHaveLength(12);
    for (const row of ROWS.rows) {
      const src = STARTER_1708872.replace(/function onTick\(view, api\) \{\n/, (m) => `${m}${row.code}\n`);
      expect(src).not.toBe(STARTER_1708872);
      const opp = HOUSE_BOTS.find((b) => b.key === row.opponent)!;
      await turn();
      const o = await playMatch(factory, { mapId: row.map, seed: 1, keepLogs: false, a: { name: 'My bot', source: src, house: null }, b: { name: opp.name, source: opp.source, house: opp.key } });
      const name = `${row.line} v ${row.opponent} on ${row.map}`;
      if (o.kind !== 'replay') throw new Error(`${name}: ${JSON.stringify(o)}`);
      expect(o.replay.result.overBudget, name).toEqual([0, 0]);
      expect(sha256(JSON.stringify(o.replay)), name).toBe(row.hash);
    }
  }, 180_000);
  it('(b): replaceAll(\'"\', "\'") on 1,600 characters of JSON charges at most a quarter of a tick: 80 calls fit in 20 units', async () => {
    expect(await callsIn20(`var t = ${VIEWISH(1600)};`, 't.replaceAll(\'"\', "\'")')).toBeGreaterThanOrEqual(80);
  }, 30_000);
  it('(c): charged before by the search: a text of 16,384 with a pattern of 4,000 ends "fuel" in one call, in milliseconds', async () => {
    const out = await ticks('var t = "a".repeat(16384), p = "a".repeat(3999) + "b"; t.charCodeAt(0); p.charCodeAt(0);\nfunction onTick() { t.replaceAll(p, "x"); }', 2);
    expect(out.map((o) => o.status)).toEqual(['fuel', 'fuel']);
    expect(Math.min(...out.map((o) => o.ms))).toBeLessThan(40);
  }, 30_000);
  it('(c): charged before by the most the result can grow: an empty pattern and a replacement of 1,000 on 4,000 characters ends "fuel" before it builds 4 MB', async () => {
    const out = await ticks('var t = "a".repeat(4000), r = "x".repeat(1000); t.charCodeAt(0); r.charCodeAt(0);\nfunction onTick() { t.replaceAll("", r); }', 2);
    expect(out.map((o) => o.status)).toEqual(['fuel', 'fuel']);
    expect(Math.min(...out.map((o) => o.ms))).toBeLessThan(40);
  }, 30_000);
  it('(c): charged after by the text made, and by each match removed (R3b.1-2): removing each quote costs more than replacing it', async () => {
    const setup = `var t = ${VIEWISH(1600)};`;
    expect(await callsIn20(setup, 't.replaceAll(\'"\', "")')).toBeLessThan(await callsIn20(setup, 't.replaceAll(\'"\', "\'")'));
  }, 30_000);
  // R3b.1-2: a removing or shortening replace did work per match that its output did not show (Reviewer: 18 calls of
  // "x".repeat(4000).replaceAll("x", "") a tick with no over-budget tick, 2.3 to 2.5 times the work of AC-99 (g)'s row
  // for each unit of fuel). Each removed match is now charged after the call, on the text path and CR-12's regex path.
  const DENSE: [string, string, string][] = [
    ['a text pattern removed from 4,000 of it', 'var t = "x".repeat(4000);', 't.replaceAll("x", "")'],
    ['two characters made one, 2,000 times', 'var t = "x".repeat(4000);', 't.replaceAll("xx", "y")'],
    ['an ASCII map with its dots removed', 'var t = (".".repeat(60) + "#a\\n").repeat(64);', 't.replaceAll(".", "")'],
    ['CR-12\'s regex path: /x/g removed from 4,000', 'var t = "x".repeat(4000);', 't.replace(/x/g, "")'],
    ['CR-12\'s regex path: the map\'s dots by /\\./g', 'var t = (".".repeat(60) + "#a\\n").repeat(64);', 't.replace(/\\./g, "")'],
    ['CR-12\'s regex path: /x|y/g, an alternation', 'var t = "x".repeat(4000);', 't.replace(/x|y/g, "")'],
  ];
  for (const [name, setup, expr] of DENSE) {
    it(`R3b.1-2: ${name}: each removed match is charged, so at most 60 calls fit in 20 units (at aaa8a9a 120 to 376)`, async () => {
      expect(await callsIn20(setup, expr)).toBeLessThanOrEqual(60);
    }, 30_000);
  }
  it('R3b.1-2, the nearest cases: a replacement of the same length, on the text path and the regex path, is charged as before (80 and 75 calls in 20 units)', async () => {
    expect(await callsIn20('var t = "x".repeat(4000);', 't.replaceAll("x", "y")')).toBe(80);
    // 76 at 59e9ee2: R3b.2-1's scan of the template for "$" (D-84) reads its one character before the call.
    // 75 at 4a763c1, 74 with D-140's five lookups; 76 since R3b.F3-1 (D-146): one own-keys read in place of sixteen.
    expect(await callsIn20('var t = "x".repeat(4000);', 't.replace(/x/g, "y")')).toBe(76);
  }, 30_000);
  // (d): every other form takes the language's steps, and gives the language's answer.
  const FORMS: [string, string][] = [
    ['the native path itself', '["a-b-c".replaceAll("-", "+"), "a-b-c".replace("-", "+"), "aaa".replaceAll("", "."), "abc".replace("", "^"), "x".replaceAll("y", "z")]'],
    ['a function replacement', '["a-b-c".replaceAll("-", function (m, i) { return "[" + i + "]"; }), "a-b".replace("-", function () { return "$&"; })]'],
    ['a replacement with "$"', '["a-b-c".replaceAll("-", "<$&>"), "a-b-c".replace("-", "$`|$\'"), "a-b".replaceAll("-", "$$"), "a-b".replace("-", "$1")]'],
    ['a receiver, pattern or replacement that is not a text', '[String.prototype.replaceAll.call(new String("a-b"), "-", "+"), "a-b".replaceAll(new String("-"), "+"), "a-b".replace("-", new String("+")), "a1b".replace({ toString: function () { return "1"; } }, "+"), "a-b".replaceAll("-", 7)]'],
    ['a RegExp pattern', '["a-b-c".replaceAll(/-/g, "+"), "a-b-c".replace(/-/, "+")]'],
    ['a Symbol.replace on String.prototype, read by a getter', '(function () { var n = 0; Object.defineProperty(String.prototype, Symbol.replace, { get: function () { n++; return undefined; }, configurable: true }); var r = ["a-b".replaceAll("-", "+"), "a-b".replace("-", "+"), n]; delete String.prototype[Symbol.replace]; return r; })()'],
    ['a Symbol.replace on Object.prototype', '(function () { Object.prototype[Symbol.replace] = function (s, r) { return "mine:" + s + r; }; var x = ["a-b".replace("-", "+"), "a-b".replaceAll("-", "+")]; delete Object.prototype[Symbol.replace]; return x; })()'],
    ['String.prototype given another prototype', '(function () { var p = Object.getPrototypeOf(String.prototype), seen = []; Object.setPrototypeOf(String.prototype, new Proxy({}, { get: function (t, k) { seen.push(typeof k); return undefined; } })); var r = "a-b".replaceAll("-", "+"); Object.setPrototypeOf(String.prototype, p); return [r, seen.length > 0]; })()'],
  ];
  for (const [name, expr] of FORMS) {
    it(`(d): ${name} gives the language's answer`, async () => {
      const [here, node] = await both(expr);
      expect(here).toEqual(node);
    });
  }
  it('(d): with String.prototype\'s Symbol.replace read by a getter, the native path is not taken: the getter runs as often as the language runs it', async () => {
    const [here, node] = await both('(function () { var n = 0; Object.defineProperty(String.prototype, Symbol.replace, { get: function () { n++; return undefined; }, configurable: true }); "a-b-c".replaceAll("-", "+"); "x".replace("x", "y"); delete String.prototype[Symbol.replace]; return n; })()');
    expect(here).toBe(node);
  });
});

describe('R3b.2-1: CR-12\'s native regex replace charges each "$" of a template at every match it can make (D-84)', () => {
  // The Reviewer's rows at 59e9ee2 (review-m3b-r2.md): every tick "ok", 13 to 261 ms a tick, on "x".repeat(4000).
  const ROWS: [string, string][] = [
    ['"$1" x 500 on /x(y)?/g', 'var t = "x".repeat(4000), r = "$1".repeat(500);\nfunction onTick() { t.replace(/x(y)?/g, r); }'],
    ['"$1" x 8,000 on /x(y)?/g', 'var t = "x".repeat(4000), r = "$1".repeat(8000);\nfunction onTick() { t.replace(/x(y)?/g, r); }'],
    ['"$<n>" x 1,200 on /x(?<n>y)?/g', 'var t = "x".repeat(4000), r = "$<n>".repeat(1200);\nfunction onTick() { t.replace(/x(?<n>y)?/g, r); }'],
    ['the same through replaceAll', 'var t = "x".repeat(4000), r = "$1".repeat(500);\nfunction onTick() { t.replaceAll(/x(y)?/g, r); }'],
    ['an unclosed "$<" x 1,600 on a named pattern', 'var t = "x".repeat(4000), r = "$<".repeat(1600);\nfunction onTick() { t.replace(/x(?<n>y)?/g, r); }'],
  ];
  for (const [name, source] of ROWS) {
    it(`${name}: each call ends "fuel"`, async () => {
      expect((await ticks(source)).map((t) => t.status)).toEqual(['fuel', 'fuel', 'fuel']);
    }, 30_000);
  }
  it('the nearest cases: the legal "$1" idiom, a template on the view, a template with no "$", and a lookbehind (not a named group) stay native and cheap', async () => {
    expect(await callsIn20('var t = "ab".repeat(2000);', 't.replace(/(a)|b/g, "$1")')).toBeGreaterThanOrEqual(20);
    expect(await callsIn20(`var t = ${VIEWISH(1600)};`, 't.replace(/"(\\w+)":/g, "$1=")')).toBeGreaterThanOrEqual(50);
    expect(await callsIn20('var t = "x".repeat(4000);', 't.replace(/x/g, "y")')).toBeGreaterThanOrEqual(74);
    expect(await callsIn20('var t = "x".repeat(4000);', 't.replace(/(?<=x)x/g, "y")')).toBeGreaterThanOrEqual(20);
  }, 30_000);
  it('the answers are the language\'s: templates and named groups on the native path', async () => {
    for (const expr of [
      '["a-b-c".replace(/-(z)?/g, "[$1]"), "abab".replace(/(a)|b/g, "$1"), "a-b".replace(/-/g, "$$"), "a-b".replace(/-/g, "$&$&"), "a-b-c".replace(/(-)/g, "$01$2$<x>"), "ab".replace(/b/g, "$`$\'")]',
      '["k1:v1,k2:v2".replace(/(?<k>\\w+):(?<v>\\w+)/g, "$<v>=$<k>"), "x-y".replace(/(?<d>-)/g, "$<d>$<d>$<"), "aXbX".match(/(?<c>X)/g), "x".replace(/(?<n>y)?x/g, "[$<n>]"), "a(?<b".replace(/\\(\\?<b/g, "!")]',
    ]) {
      const [got, want] = await both(expr);
      expect(got, expr).toEqual(want);
    }
  });
});

describe('R3b.3-2: a pattern with a named group stays native; its groups objects and its "$<" searches are charged (D-89)', () => {
  const X = 'var t = "x".repeat(4000);';
  const V = `var t = ${VIEWISH(1600)};`;
  // D-84's dense form: 4,000 matches, each with a groups object. At 59e9ee2 it was native and charged nothing for the
  // groups (16 and 5 calls in 20 units, 44 and 10 times its charge by D-55's measure); at 8e550f6 it took the
  // language's steps (0 calls). Now native, and the groups charged: fewer calls than the unnamed form, but some.
  it('the dense form costs more than the same pattern unnamed, and still fits a call in 20 units', async () => {
    const namedMatch = await callsIn20(X, 't.match(/x(?<n>y)?/g)');
    const plainMatch = await callsIn20(X, 't.match(/x(y)?/g)');
    expect(namedMatch).toBeGreaterThanOrEqual(1);
    expect(namedMatch * 2).toBeLessThan(plainMatch);
    const namedReplace = await callsIn20(X, 't.replace(/x(?<n>y)?/g, "")');
    const plainReplace = await callsIn20(X, 't.replace(/x(y)?/g, "")');
    expect(namedReplace).toBeGreaterThanOrEqual(1);
    expect(namedReplace * 4).toBeLessThan(plainReplace);
    // A named replace counts its matches first with a match and builds each groups object twice: never cheaper than
    // the match alone.
    expect(namedReplace).toBeLessThanOrEqual(namedMatch);
    // With no match at all, the count's own search is charged: about twice the unnamed replace's.
    const A = 'var t = "a".repeat(4000);';
    expect((await callsIn20(A, 't.replace(/(?<n>b)/g, "")')) * 2).toBeLessThan(await callsIn20(A, 't.replace(/(b)/g, "")'));
    // Each named group adds to a match's groups object (about 0.2 us a group a match natively): eight cost far more
    // than one, and the same eight groups unnamed cost less than one named.
    const K = 'var t = "x".repeat(1000);';
    const one = await callsIn20(K, 't.match(/x(?<n>y)?/g)');
    expect((await callsIn20(K, 't.match(/x(?<a>y)?(?<b>y)?(?<c>y)?(?<d>y)?(?<e>y)?(?<f>y)?(?<g>y)?(?<h>y)?/g)')) * 3).toBeLessThan(one);
    expect(await callsIn20(K, 't.match(/x(y)?(y)?(y)?(y)?(y)?(y)?(y)?(y)?/g)')).toBeGreaterThan(one);
  }, 60_000);
  // The Reviewer's sparse rows on the view (review-m3b-r3.md): at 59e9ee2 0.35 to 1.1 units a call, at 8e550f6 4 to 71.
  it('the sparse named rows on the view are back near their cost at 59e9ee2 (the Reviewer\'s rows)', async () => {
    expect(await callsIn20(V, 't.match(/"hp":(?<hp>\\d+)/g)')).toBeGreaterThanOrEqual(30);
    expect(await callsIn20(V, 't.replace(/"hp":(?<hp>\\d+),/g, "")')).toBeGreaterThanOrEqual(15);
    expect(await callsIn20(V, 't.match(/(?<n>\\d+)/g)')).toBeGreaterThanOrEqual(25);
    expect(await callsIn20(V, 't.replace(/"(?<k>\\w+)":/g, "$<k>=")')).toBeGreaterThanOrEqual(10);
  }, 60_000);
  it('the starter with a named match line plays as with the unnamed line: no over-budget tick against Idle and the Rusher on both maps (4 of 4 forfeits at 8e550f6)', async () => {
    // The Reviewer's two lines. A named replace on the whole view does 4 to 6 times its unnamed form's native work
    // and is charged at the same ratio (D-89), so it does not fit a tick on a large view: a cost named in D-89.
    for (const line of ['  var hp = JSON.stringify(view).match(/"hp":(?<hp>\\d+)/g);', '  var ns = JSON.stringify(view).match(/(?<n>\\d+)/g);']) {
      const src = STARTER_BOT.replace(/function onTick\(view, api\) \{\n/, (m) => `${m}${line}\n`);
      expect(src).not.toBe(STARTER_BOT);
      for (const opp of ['idle', 'rusher']) for (const mapId of ['open-field', 'corridor']) {
        const b = HOUSE_BOTS.find((h) => h.key === opp)!;
        await turn();
        const o = await playMatch(factory, { mapId, seed: 1, keepLogs: false, a: { name: 'My bot', source: src, house: null }, b: { name: b.name, source: b.source, house: b.key } });
        if (o.kind !== 'replay') throw new Error(JSON.stringify(o));
        expect(o.replay.result.overBudget, `${line} v ${opp} ${mapId}`).toEqual([0, 0]);
      }
    }
  }, 120_000);
  // With a named group the engine searches the template from each "$<" for its ">" at every match; an unclosed one
  // searches to the end (D-84: 1,600 of them on 40 matches took 33 ms).
  it('a "$<" with no ">" costs its search at every match; the same count closed does not', async () => {
    const T = 'var t = "x".repeat(400);';
    const open = await callsIn20(`${T} var q = "$<".repeat(40);`, 't.replace(/x(?<n>y)?/g, q)');
    const closed = await callsIn20(`${T} var q = "$<n>".repeat(40);`, 't.replace(/x(?<n>y)?/g, q)');
    expect(open * 3).toBeLessThan(closed);
    // Without a named group "$<" is a text: no search, no charge for one.
    expect(await callsIn20(`${T} var q = "$<".repeat(40);`, 't.replace(/x(y)?/g, q)')).toBeGreaterThan(open * 3);
  }, 60_000);
  it('the answers are the language\'s: named matches and replaces, lastIndex before and after, an unclosed "$<", and a group named in a class or escaped', async () => {
    for (const expr of [
      '(function () { var r = /(?<a>x)/g; r.lastIndex = 3; var o = "xaxx".replace(r, "[$<a>]"); return [o, r.lastIndex]; })()',
      '(function () { var r = /(?<a>x)(?<b>y)?/g; r.lastIndex = 2; var o = "xyxx".match(r); return [o, r.lastIndex]; })()',
      '["xx".replace(/(?<n>x)/g, "$<n$<n>"), "xyz".replace(/(?<a>y)/g, "$<b>|$<a>"), "a(?<b)".replace(/[(?<]/g, "."), "a(?<b)".match(/\\(\\?<b/g), "".match(/(?<e>)/g), "abc".replace(/(?<e>)/g, "-")]',
    ]) {
      const [got, want] = await both(expr);
      expect(got, expr).toEqual(want);
    }
  });
});
