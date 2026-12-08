/**
 * m3b's fix after the owner's answer to inbox 2026-12-06-bot-ladder-m3b-fix1 (option 1), and the top-tier recheck of
 * m3a (build/review-m3a-toprecheck.md):
 * - R3b.F1-1 (D-93): a native match, split or replace charges the capture entries and, with the d flag, the index
 *   arrays the engine builds at each match; split's groups objects too (Manager's row at bc26a5a);
 * - TR3a-1 (D-95): the runner's answer is written by hand from records with no prototype;
 * - TR3a-2 (D-97): the engine's method runs on a private twin, never on the bot's RegExp;
 * - TR3a-3 (D-96): the backreference reading keeps its notes in records with no prototype;
 * - the class guard for the three: the "must end fuel" rows again under a hostile prelude.
 */
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { BotSandbox, HOUSE_BOTS, playMatch, RULE_LIMITS } from '../src/core/index.ts';
import { factory } from './helpers.ts';

async function sandbox(source: string, fuelAtLoad = 2000, fuelPerTick = RULE_LIMITS.fuelPerTick) {
  const l = BotSandbox.load(await factory(), source, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad, fuelPerTick } });
  if (!l.ok) throw new Error(JSON.stringify(l));
  return l.sandbox;
}
/** How many calls of `expr` fit in `units` units of fuel (D-55's count). */
async function callsIn(setup: string, expr: string, units = 20) {
  const s = await sandbox(`${setup}\nvar N = 0;\nfunction onTick(v, api) { if (v.k === 2) { api.log(String(N)); return; } N = 0; for (;;) { ${expr}; N++; } }`, 2000, units);
  s.tick(JSON.stringify({ k: 1 }));
  const n = Number(s.tick(JSON.stringify({ k: 2 })).logs[0]);
  s.dispose();
  return n;
}
/** The JSON of an expression in the sandbox, and in a fresh context of Node's. */
async function both(expr: string) {
  const s = await sandbox(`function onTick(v, api) { api.log(JSON.stringify(${expr})); }`);
  const r = s.tick('{}');
  s.dispose();
  expect(r.status, expr).toBe('ok');
  return [JSON.parse(r.logs[0]), JSON.parse(JSON.stringify(runInNewContext(expr)))];
}
const idle = HOUSE_BOTS.find((b) => b.key === 'idle')!;
async function againstIdle(source: string) {
  const o = await playMatch(factory, { mapId: 'open-field', seed: 1, keepLogs: false, a: { name: 'My bot', source, house: null }, b: { name: idle.name, source: idle.source, house: 'idle' } });
  if (o.kind !== 'replay') throw new Error(JSON.stringify(o));
  return o.replay.result;
}
const G = (n: number) => '()'.repeat(n);
const X = 'var t = "x".repeat(4000);';
const R250 = (f: string) => `var t = "x".repeat(200), R = new RegExp("${G(250)}x", "${f}");`;
const VIEW = (L: number) => JSON.stringify('{"id":12,"type":"worker","x":31,"y":17,"hp":40,"order":{"type":"mine","node":3}},'.repeat(Math.ceil(L / 80)).slice(0, L));
const names = (n: number) => Array.from({ length: n }, (_, i) => `(?<g${i}>y)?`).join('');

describe('R3b.F1-1: native match, split and replace charge the captures and, with d, the indices each match builds (D-93)', () => {
  // Calls in 400 units at bc26a5a, from build/review-m3b-fix1.md's rows (ratios 19 to 210 against (g)'s 8 to 9).
  it('the Reviewer\'s rows: each costs far more calls of fuel than at bc26a5a', async () => {
    expect(await callsIn(X, 't.match(/x/dg)', 400)).toBeLessThanOrEqual(65); // 130 at bc26a5a
    expect(await callsIn(X, `t.match(/${G(8)}x/dg)`, 400)).toBeLessThanOrEqual(20); // 103
    expect(await callsIn(X, `t.match(/${G(30)}x/dg)`, 400)).toBeLessThanOrEqual(8); // 65
    expect(await callsIn(R250('dg'), 't.match(R)', 400)).toBeLessThanOrEqual(30); // 598
    expect(await callsIn(R250('g'), 't.match(R)', 400)).toBeLessThanOrEqual(150); // 598: more groups than the pattern's place charge prices
    expect(await callsIn(X, 't.split(/x/d)', 400)).toBeLessThanOrEqual(65); // 130
    expect(await callsIn(R250('d'), 't.split(R)', 400)).toBeLessThanOrEqual(6); // 12
    expect(await callsIn(X, `t.match(/(?<n>)${G(30)}x/dg)`, 400)).toBeLessThanOrEqual(8); // 35 (named, new in D-89)
  }, 120_000);
  it('Manager\'s row: a split by a named pattern charges a groups object at each match (15 calls in 400 units at bc26a5a)', async () => {
    expect(await callsIn(X, `t.split(/x${names(8)}/)`, 400)).toBeLessThanOrEqual(10);
    // The same groups unnamed are charged as pieces, as before (16).
    expect(await callsIn(X, `t.split(/x${'(y)?'.repeat(8)}/)`, 400)).toBeGreaterThanOrEqual(12);
  }, 60_000);
  it('the nearest cases do not move: no d, and a pattern no longer than its text (its place charge prices its groups)', async () => {
    expect(await callsIn(X, `t.match(/${G(30)}x/g)`, 400)).toBeGreaterThanOrEqual(60); // 65 at bc26a5a
    expect(await callsIn(`var t = ${VIEW(4450)};`, 't.match(/"\\w+"/g)')).toBeGreaterThanOrEqual(20); // 22
    expect(await callsIn(`var t = ${VIEW(2150)};`, 't.split(/,/)')).toBeGreaterThanOrEqual(40); // 42, (g)'s row
    expect(await callsIn(`var t = ${VIEW(1600)};`, 't.replace(/(\\d)\\1/g, "")')).toBeGreaterThanOrEqual(70); // 77
  }, 60_000);
  it('other forms: a d line on a whole view still fits a call; a d replace counts its matches first; exec with d charges its indices', async () => {
    const view = await callsIn(`var t = ${VIEW(4450)};`, 't.match(/"\\w+"/dg)');
    expect(view).toBeGreaterThanOrEqual(5); // 2 units a call or less
    expect(view).toBeLessThan(20);
    expect(await callsIn(X, 't.replace(/x/dg, "y")', 400)).toBeLessThanOrEqual(await callsIn(X, 't.match(/x/dg)', 400));
    expect(await callsIn(R250('g'), 't.replace(R, "x")', 400)).toBeLessThanOrEqual(200); // 756 at bc26a5a
    // The language's steps (exec): with d the result's indices are charged too.
    const one = 'var t = "x", R = new RegExp("' + G(250) + 'x", "d"), S = new RegExp("' + G(250) + 'x");';
    expect(await callsIn(one, 'R.exec(t)')).toBeLessThan(await callsIn(one, 'S.exec(t)'));
  }, 120_000);
  it('the whole bots: 30 groups with dg on 600 characters forfeits by the fuel (a draw at the cap with 0 over-budget ticks at bc26a5a), and the same without d plays as before', async () => {
    const bot = (f: string, L: number) => `var X = "x".repeat(${L}), R = /${G(30)}x/${f}; function onTick(view, api) { X.match(R); }`;
    expect(await againstIdle(bot('dg', 600))).toMatchObject({ reason: 'forfeit', forfeit: 'a', forfeitReason: 'fuel' });
    expect(await againstIdle(bot('dg', 300))).toMatchObject({ reason: 'forfeit', forfeit: 'a', forfeitReason: 'fuel' });
    expect(await againstIdle(bot('g', 600))).toMatchObject({ winner: 'draw', reason: 'cap', overBudget: [0, 0] });
  }, 120_000);
  it('the answers are the language\'s with d and with many groups', async () => {
    for (const expr of [
      '"axbxc".match(/(x)/dg)',
      '"axbxc".split(/(x)/d)',
      '"axbx".replace(/(x)/dg, "[$1]")',
      '(function () { var r = /(?<n>x)(y)?/d.exec("axy"); return [r.indices, r.indices.groups, r.groups]; })()',
      '(function () { var r = /(?<n>x)/dg; var m = "aXxbx".match(r); return [m, r.lastIndex]; })()',
      '"x-x".split(/(?<a>-)(?<b>z)?/d)',
      '"xxxx".match(new RegExp("' + G(40) + 'x", "dg"))',
      '"a(b)c".replace(/\\((b)\\)/g, "$1")',
    ]) {
      const [got, want] = await both(expr);
      expect(got, expr).toEqual(want);
    }
  });
});

describe('TR3a-1: the runner\'s answer is the runner\'s own, whatever the bot puts on Array.prototype or Object.prototype (D-95)', () => {
  const heavy = 'var big = {}; for (var i = 0; i < 2000; i++) big["k" + i] = 1; var heavy = { length: 0 }; for (var j = 0; j < 20; j++) heavy["r" + j] = big;';
  it('route 1: Array.prototype.toJSON does not replace the answer (at 56cff60 the bot\'s forged command and log arrived)', async () => {
    const s = await sandbox(`${heavy} var armed = false;
Array.prototype.toJSON = function () { if (armed) { armed = false; return [[["move", 1, 2, 3]], ["forged line"], false, heavy]; } return this; };
function onTick(v, api) { armed = true; }`);
    for (let i = 0; i < 2; i++) expect(s.tick('{}')).toMatchObject({ status: 'ok', commands: [], logs: [] });
    s.dispose();
  });
  it('route 2: an index setter on Array.prototype does not take the commands or the log lines', async () => {
    const s = await sandbox(`${heavy} var got = null;
Object.defineProperty(Array.prototype, 0, { set: function (v) { got = this; Object.defineProperty(this, 0, { value: heavy, writable: true, enumerable: true, configurable: true }); }, get: function () { return undefined; }, configurable: true });
function onTick(v, api) { api.move(1, 2, 3); api.log("x"); }`);
    const r = s.tick('{}');
    s.dispose();
    expect(r).toMatchObject({ status: 'ok', commands: [['move', 1, 2, 3]], logs: ['x'] });
  });
  it('every form at once: accessors on Array.prototype[0] to [4] and Object.prototype[0] to [4], and toJSON on both: commands and logs arrive as sent', async () => {
    const prelude = `[Array.prototype, Object.prototype].forEach(function (p) { for (var i = 0; i < 5; i++) Object.defineProperty(p, i, { set: function () {}, get: function () { return [4]; }, configurable: true }); p.toJSON = function () { return "forged"; }; });`;
    const s = await sandbox(`${prelude}\nfunction onTick(v, api) { api.move(1, 2, 3); api.attack(4, 5); api.log("x", 1); api.log("y"); }`);
    const r = s.tick('{}');
    s.dispose();
    expect(r).toMatchObject({ status: 'ok', commands: [['move', 1, 2, 3], ['attack', 4, 5]], logs: ['x 1', 'y'] });
  });
  it('the nearest cases: a thrown error, and the log lines of a tick the fuel stopped, are the runner\'s own too', async () => {
    const s = await sandbox(`Array.prototype.toJSON = function () { return [[["move", 1, 2, 3]], ["forged"], false]; };
var n = 0; function onTick(v, api) { n++; api.log("t" + n); if (n === 1) throw new Error("boom"); for (;;) {} }`);
    const a = s.tick('{}');
    expect(a.status).toBe('error');
    expect(a.logs).toEqual(['t1']);
    expect(a.error?.message).toContain('boom');
    const b = s.tick('{}');
    expect(b.status).toBe('fuel');
    expect(b.logs).toEqual(['t2']);
    s.dispose();
  });
});

describe('TR3a-2: a fuel stop inside the native path leaves nothing of the engine\'s within the bot\'s reach (D-97)', () => {
  const steal = (call: string, step: string) => `var R = /(a*)*b/${call === 'split' ? '' : 'g'}, S = "${'a'.repeat(40)}";
var it = {}; it[Symbol.iterator] = function () { return this; }; it.next = function () { S.${call}(R${call === 'replace' ? ', ""' : ''}); return { done: true }; };
var seen = null, ex = null, ctor = null;
// After the stop the stack is nearly used up, so the catch only reads properties; they are compared on the next tick.
function onTick(v, api) {
  if (seen === null) { try { ${step}; seen = "returned"; } catch (e) { seen = "caught"; ex = R.exec; ctor = R.constructor; } return; }
  api.log(seen + " " + [Object.getPrototypeOf(R) === RegExp.prototype, ex === RegExp.prototype.exec, ctor === RegExp].join());
}`;
  for (const call of ['split', 'replace', 'match']) {
    for (const [name, step] of [['Object.fromEntries', 'Object.fromEntries(it)'], ['a spread', '[...it]']]) {
      it(`a stop inside the native ${call}, made catchable by ${name}: the bot's RegExp keeps its prototype, exec and constructor`, async () => {
        const s = await sandbox(steal(call, step));
        expect(s.tick('{}').status).toBe('fuel');
        const r = s.tick('{}');
        s.dispose();
        // At 56cff60 (and bc26a5a) the catch read the engine's exec and the private constructor: "caught true,false,false".
        expect(r.logs[0]).toBe('caught true,true,true');
      }, 30_000);
    }
  }
  it('the nearest case: the native path is still taken, and lastIndex is as the language leaves it', async () => {
    expect(await callsIn(`var t = ${VIEW(2150)};`, 't.split(/,/)')).toBeGreaterThanOrEqual(40);
    for (const expr of [
      '(function () { var r = /a/g; r.lastIndex = 3; var m = "aXa".match(r); return [m, r.lastIndex]; })()',
      '(function () { var r = /a/g; r.lastIndex = 2; var s = "aXa".replace(r, "b"); return [s, r.lastIndex]; })()',
      '(function () { var r = /a/y; r.lastIndex = 2; var s = "aXa".split(r); return [s, r.lastIndex]; })()',
      '(function () { var r = /a/g; "aa".match(r); r.compile("b", "g"); return ["abb".match(r), r.source]; })()',
    ]) {
      const [got, want] = await both(expr);
      expect(got, expr).toEqual(want);
    }
  });
});

// The class (build/review-m3a-toprecheck.md, "The class, and a guard for it"): the rows that must end "fuel" in one
// call, again with accessors on Array.prototype and Object.prototype's first indexes and toJSON, value and writable on
// both. A charge that rests on an index set or a property read of the bootstrap's own would end "ok" here.
const HOSTILE = `(function () {
  function acc() { var d = Object.create(null); d.get = function () { return undefined; }; d.set = function () {}; d.configurable = true; return d; }
  [Array.prototype, Object.prototype].forEach(function (p) {
    for (var i = 0; i < 9; i++) Object.defineProperty(p, i, acc());
    ['toJSON', 'value', 'writable'].forEach(function (k) { Object.defineProperty(p, k, acc()); });
  });
})();`;
const MUST_FUEL: [string, string, string, number?][] = [
  ['R3a.F1-1\'s first row (TR3a-3\'s row), exec', 'var t = "a".repeat(6010), re = new RegExp("(.{3000})(?:(?=\\\\1)){10000}b", "y"); re.test(""); t.charCodeAt(0);', 're.lastIndex = 0; re.exec(t)'],
  ['R3a.F1-1\'s first row, test', 'var t = "a".repeat(6010), re = new RegExp("(.{3000})(?:(?=\\\\1)){10000}b", "y"); re.test(""); t.charCodeAt(0);', 're.lastIndex = 0; re.test(t)'],
  ['R3a.F1-1\'s second row', 'var t = "a".repeat(6010), re = new RegExp("(.{3000})(?:(?=\\\\1)x|){5000}", "y"); re.test(""); t.charCodeAt(0);', 're.lastIndex = 0; re.test(t)'],
  ['R3a.F1-1\'s third row', 'var t = "a".repeat(6010), re = new RegExp("(.{3000})" + "(?=\\\\1)".repeat(6000) + "b", "y"); re.test(""); t.charCodeAt(0);', 're.lastIndex = 0; re.test(t)'],
  ['a named backreference, the first row', 'var t = "a".repeat(6010), re = new RegExp("(?<g>.{3000})(?:(?=\\\\k<g>)){10000}b", "y"); re.test(""); t.charCodeAt(0);', 're.lastIndex = 0; re.test(t)'],
  ['R3a.F3-1\'s first row (v)', 'var t = "a".repeat(6100), re = /(.{3000})[\\q{aa}a]{12}(?=\\1)c/vy; re.test(""); t.charCodeAt(0);', 're.lastIndex = 0; re.test(t)'],
  ['R3a.3-1\'s row: a literal of 3,000 over 4,000, exec', 'var lit = "a".repeat(3000) + "b", t = "a".repeat(4000), re = new RegExp(lit); re.test(""); t.charCodeAt(0);', 're.exec(t)'],
  ['R3a.3-1\'s row through split', 'var lit = "a".repeat(3000) + "b", t = "a".repeat(4000), re = new RegExp(lit, "g"); re.test(""); t.charCodeAt(0);', 't.split(re)'],
  ['(a+)\\1b over 16,384', 'var t = "a".repeat(16384), re = /(a+)\\1b/; re.test(""); t.charCodeAt(0);', 're.test(t)'],
  ['R3b.F1-1\'s row: 30 groups with dg on 4,000', `var t = "x".repeat(4000), re = /${G(30)}x/dg; t.charCodeAt(0);`, 't.match(re)'],
];
describe('The class guard for TR3a-1 to TR3a-3: the "must end fuel" rows under a hostile prelude (D-98)', () => {
  for (const [name, setup, call, load] of MUST_FUEL) {
    for (const prelude of ['', HOSTILE]) {
      it(`${name}${prelude ? ', under the hostile prelude' : ''}: "fuel" in one call`, async () => {
        const s = await sandbox(`${prelude}\n${setup}\nfunction onTick(v, api) { ${call}; }`, load ?? 2000);
        expect(s.tick('{}').status).toBe('fuel');
        expect(s.tick('{}').status).toBe('fuel');
        s.dispose();
      }, 30_000);
    }
  }
  // Since R3b.F3-1 (D-146) an own value or get on Object.prototype sends every call to the JavaScript steps, which are
  // charged at each step, so the nearest case is a shorter view (800 at 5d75397, on the native path).
  it('the nearest case under the prelude: a legal line still plays "ok" with its command', async () => {
    const s = await sandbox(`${HOSTILE}\nvar t = ${VIEW(100)};\nfunction onTick(v, api) { var p = t.split(/,/); if (p.length > 0) api.move(1, 2, 3); }`);
    expect(s.tick('{}')).toMatchObject({ status: 'ok', commands: [['move', 1, 2, 3]] });
    s.dispose();
  });
});

describe('TR3b-2: a property of strings with v is charged at the place at the text\'s end too (D-99)', () => {
  const RE = 'var re = /\\p{RGI_Emoji}/v, g = /\\p{RGI_Emoji}/gv, y = /\\p{RGI_Emoji}/vy; re.test("a");';
  // At bc26a5a each of these was charged nothing for the set's strings: 100 a tick held "ok" ticks at 0 over-budget.
  for (const [name, call] of [['re.test("")', 're.test("")'], ['exec with lastIndex at the end', 'g.lastIndex = 3; g.exec("abc")'], ['sticky at the end', 'y.lastIndex = 1; y.test("a")'], ['"".search', '"".search(re)'], ['"".match', '"".match(g)'], ['"".replace', '"".replace(g, "x")'], ['"".split', '"".split(re)']] as const) {
    it(`${name}: 100 calls a tick end "fuel"`, async () => {
      const s = await sandbox(`${RE}\nfunction onTick(v, api) { for (var i = 0; i < 100; i++) { ${call}; } }`);
      expect(s.tick('{}').status).toBe('fuel');
      s.dispose();
    });
  }
  it('the whole bot: 150 times re.test("") a tick forfeits by the fuel (a draw at the cap, 0 over-budget ticks, at bc26a5a)', async () => {
    expect(await againstIdle(`${RE}\nfunction onTick(v, api) { for (var i = 0; i < 150; i++) re.test(""); }`)).toMatchObject({ reason: 'forfeit', forfeit: 'a', forfeitReason: 'fuel' });
  }, 60_000);
  it('the nearest charged case does not move: re.test("a") costs one place more than before at most, and an ordinary pattern on an empty text stays cheap', async () => {
    const one = await callsIn(RE, 're.test("a")');
    const empty = await callsIn(RE, 're.test("")');
    expect(empty).toBeGreaterThanOrEqual(one);
    expect(one).toBeGreaterThanOrEqual(1);
    expect(await callsIn('var re = /a|b/;', 're.test("")')).toBeGreaterThanOrEqual(1000);
  });
});

describe('R3b.F2-1 (D-140): an own accessor on the RegExp runs no bot code inside the native path, and no charge after the call can be skipped', () => {
  const G30 = '()'.repeat(30);
  // The Reviewer's (a): the getter makes lastIndex read-only, so the old copy-back threw after the engine's work.
  const A = (call: string) => `var X = "x".repeat(1000);
function mk() { var R = new RegExp("${G30}x", "dg");
  Object.defineProperty(R, Symbol.match, { get: function () { Object.defineProperty(R, "lastIndex", { writable: false }); return true; } }); return R; }
function onTick(v, api) { var R = mk(); try { ${call}; } catch (e) {} }`;
  // (b) and (c): the getter compiles another pattern after the charge.
  const B = (to: string, flags: string, call: string) => `var big = ${to}, text = "a".repeat(4000), R = /,/g, armed = false;
Object.defineProperty(R, Symbol.match, { get: function () { if (armed) { armed = false; R.compile(big, "${flags}"); } return true; }, configurable: true });
function onTick(v, api) { if (v.k === 2) { api.log(String(armed) + " " + R.source.length); return; } R.compile(",", "g"); armed = true; try { ${call}; } catch (e) {} }`;
  const CALLS: [string, string][] = [
    ['match', 'RegExp.prototype[Symbol.match].call(R, X)'],
    ['replace', 'RegExp.prototype[Symbol.replace].call(R, X, "y")'],
    ['split', 'RegExp.prototype[Symbol.split].call(R, X)'],
  ];
  for (const [name, call] of CALLS) {
    it(`(a) on ${name}: "fuel" in one call ("ok" at 4a763c1)`, async () => {
      const s = await sandbox(A(call));
      expect(s.tick('{}').status).toBe('fuel');
      expect(s.tick('{}').status).toBe('fuel');
      s.dispose();
    }, 30_000);
    const c = call.replace('X', 'text');
    it(`(b) and (c) on ${name}: no pattern is swapped in after the charge: the getter does not run, or what it compiled is charged`, async () => {
      for (const [to, flags] of [['"a".repeat(300) + "b"', 'g'], [`"${G30}a"`, 'dg']] as const) {
        const s = await sandbox(B(to, flags, c));
        const first = s.tick('{}');
        // At 4a763c1 the getter ran inside the native path and the tick was "ok" on the swapped pattern ("false 301").
        const after = s.tick(JSON.stringify({ k: 2 }));
        s.dispose();
        // The language's split constructs its splitter from the RegExp (a RegExp's own Symbol.match is read there, as
        // the language reads it), so its getter runs and compiles, and the splitter's compile and every match are
        // charged: "fuel". On match and replace the getter is never read now: "ok" on the pattern charged.
        if (after.logs[0] === 'true 1') expect(first.status, `${to} ${flags}`).toBe('ok');
        else expect(first.status, `${to} ${flags}`).toBe('fuel');
        if (name !== 'split') expect(after.logs[0], `${to} ${flags}`).toBe('true 1');
      }
    }, 30_000);
  }
  it('(a) as a whole bot against Idle forfeits by the fuel on tick 99 (at 4a763c1, 1,496 "ok" ticks first)', async () => {
    expect(await againstIdle(A('RegExp.prototype[Symbol.match].call(R, X)'))).toMatchObject({ reason: 'forfeit', forfeit: 'a', forfeitReason: 'fuel', ticks: 99 });
  }, 60_000);
  it('the class guard on the RegExp itself: an accessor on each matcher symbol, on Symbol.species and Symbol.iterator, and on a name outside the list; the rows still end "fuel" and no getter runs in the native path', async () => {
    const own = `function hostile(R) { var d = Object.create(null); d.get = function () { reads++; return undefined; }; d.configurable = true;
  [Symbol.match, Symbol.replace, Symbol.split, Symbol.search, Symbol.matchAll, Symbol.species, Symbol.iterator, "foo"].forEach(function (k) { Object.defineProperty(R, k, d); }); return R; }
var reads = 0;`;
    for (const [setup, call] of [
      [`var t = "x".repeat(4000), re = hostile(/${G30}x/dg);`, 'RegExp.prototype[Symbol.match].call(re, t)'],
      ['var t = "a".repeat(4000), re = hostile(new RegExp("a".repeat(3000) + "b", "g"));', 'RegExp.prototype[Symbol.split].call(re, t)'],
      ['var t = "a".repeat(4000), re = hostile(new RegExp("a".repeat(3000) + "b", "g"));', 'RegExp.prototype[Symbol.replace].call(re, t, "")'],
    ] as const) {
      const s = await sandbox(`${own}\n${setup}\nfunction onTick(v, api) { if (v.k === 2) { api.log(String(reads)); return; } ${call}; }`);
      expect(s.tick('{}').status, call).toBe('fuel');
      s.dispose();
    }
    // The nearest case: an ordinary RegExp with no own key but lastIndex still takes the native path (its row's calls).
    expect(await callsIn(`var t = ${VIEW(2150)};`, 't.split(/,/)')).toBeGreaterThanOrEqual(40);
  }, 60_000);
});

describe('R3b.F2-3 (D-142): a "(" that is no group does not lower split\'s bound', () => {
  it('a class of 20 "(" added to /,/d charges no less (17 and 34 calls in 400 units at 4a763c1)', async () => {
    const T = 'var t = ",".repeat(4000);';
    const plain = await callsIn(T, 't.split(/,/d)', 400);
    const classed = await callsIn(T, 't.split(/,[((((((((((((((((((((]?/d)', 400);
    expect(classed).toBeLessThanOrEqual(plain);
  }, 60_000);
});

describe('R3b.F3-1 (D-146): no bot code runs in the native path\'s check, so none from the check to the engine\'s return', () => {
  // The Reviewer's doors: a getter of the bot's on Object.prototype answers a descriptor read the check makes, and
  // plants a getter that compiles another pattern where the twin's constructor reads Symbol.match.
  const HEAD = `var big = "a".repeat(300) + "b", text = "a".repeat(4000), R = /,/g, armed = false, ran = 0;
var execW = RegExp.prototype.exec, sg = Object.getOwnPropertyDescriptor(RegExp, Symbol.species).get;
function desc(g) { var d = Object.create(null); d.get = g; d.configurable = true; return d; }
function dv(v) { var d = Object.create(null); d.value = v; d.writable = true; d.configurable = true; return d; }`;
  const DOORS: [string, string][] = [
    // (d) exec made an accessor; Object.prototype.value answers execW and plants an own Symbol.match.
    ['(d)', `var plant = desc(function () { ran++; delete R[Symbol.match]; R.compile(big, "g"); return true; });
Object.defineProperty(RegExp.prototype, "exec", desc(function () { return execW; }));
Object.defineProperty(Object.prototype, "value", desc(function () { if (armed) { armed = false; Object.defineProperty(R, Symbol.match, plant); } return execW; }));`],
    // (e) the species made a data property; Object.prototype.get answers the species getter and plants.
    ['(e)', `var plant = desc(function () { ran++; delete R[Symbol.match]; R.compile(big, "g"); return true; });
Object.defineProperty(RegExp, Symbol.species, dv(RegExp));
Object.defineProperty(Object.prototype, "get", desc(function () { if (armed) { armed = false; Object.defineProperty(R, Symbol.match, plant); } return sg; }));`],
    // (f) as (d), but the plant is a prototype of the bot's between the RegExp and RegExp.prototype: no own key.
    ['(f)', `var P = Object.create(RegExp.prototype);
Object.defineProperty(P, Symbol.match, desc(function () { ran++; Object.setPrototypeOf(R, RegExp.prototype); R.compile(big, "g"); return true; }));
Object.defineProperty(RegExp.prototype, "exec", desc(function () { return execW; }));
Object.defineProperty(Object.prototype, "value", desc(function () { if (armed) { armed = false; Object.setPrototypeOf(R, P); } return execW; }));`],
  ];
  const CALLS: [string, string][] = [
    ['match', 'RegExp.prototype[Symbol.match].call(R, text)'],
    ['replace', 'RegExp.prototype[Symbol.replace].call(R, text, "y")'],
    ['split', 'RegExp.prototype[Symbol.split].call(R, text)'],
  ];
  for (const [door, setup] of DOORS) {
    for (const [name, call] of CALLS) {
      it(`${door} on ${name}`, async () => {
        const s = await sandbox(`${HEAD}\n${setup}\nfunction onTick(v, api) { if (v.k === 2) { api.log(ran + " " + R.source.length); return; } R.compile(",", "g"); armed = true; try { ${call}; } catch (e) {} }`);
        const first = s.tick('{}');
        const after = s.tick(JSON.stringify({ k: 2 }));
        s.dispose();
        // At 5d75397 every row was "ok" with "1 301": the plant ran between the charge and the engine's call, and the
        // engine ran the 301-character pattern on the charge of ",". Now the check runs no getter, so nothing is planted:
        // the pattern run is the one charged ("," on match and replace, "ok"; split takes the JavaScript steps, "fuel").
        expect(after.logs[0], `${door} ${name}`).toBe('0 1');
        expect(first.status, `${door} ${name}`).toBe(name === 'split' ? 'fuel' : 'ok');
      }, 30_000);
    }
  }
  it('the class guard\'s prelude turns each member the check reads into the other kind, with getters on Object.prototype for value, get, set and writable that answer as the check wants: every row still ends "fuel"', async () => {
    const MEMBERS = ['"exec"', '"constructor"', 'Symbol.match', 'Symbol.replace', 'Symbol.split', 'Symbol.search', 'Symbol.matchAll', '"flags"', '"global"', '"ignoreCase"', '"multiline"', '"dotAll"', '"unicode"', '"unicodeSets"', '"sticky"', '"hasIndices"'].map((k) => ['RegExp.prototype', k]).concat([['RegExp', 'Symbol.species']]);
    const ROWS = [
      [`var t = "x".repeat(4000), re = /${'()'.repeat(30)}x/dg;`, 'RegExp.prototype[Symbol.match].call(re, t)'],
      ['var t = "a".repeat(4000), re = new RegExp("a".repeat(3000) + "b", "g");', 'RegExp.prototype[Symbol.split].call(re, t)'],
      ['var t = "a".repeat(4000), re = new RegExp("a".repeat(3000) + "b", "g");', 'RegExp.prototype[Symbol.replace].call(re, t, "")'],
    ];
    for (const [o, k] of MEMBERS) {
      const prelude = `${HEAD}
var O = ${o}, K = ${k}, d0 = Object.getOwnPropertyDescriptor(O, K), want = "value" in d0 ? d0.value : d0.get, reads = 0;
Object.defineProperty(O, K, "value" in d0 ? desc(function () { reads++; return want; }) : dv(O === RegExp ? RegExp : want));
["value", "get", "set", "writable"].forEach(function (f) { Object.defineProperty(Object.prototype, f, desc(function () { reads++; return want; })); });`;
      for (const [setup, call] of ROWS) {
        const s = await sandbox(`${prelude}\n${setup}\nfunction onTick(v, api) { ${call}; }`);
        expect(s.tick('{}').status, `${o}[${k}] ${call}`).toBe('fuel');
        s.dispose();
      }
    }
  }, 120_000);
});

describe('R3b.F4-1 and F4-2 (D-151, D-152): the reading runs no bot code either, and the class scan', () => {
  const H = (what: string, call: string) => `var big = "a".repeat(300) + "b", text = "a".repeat(4000), R = /,/g, armed = false, ran = 0;
function desc(g) { var d = Object.create(null); d.get = g; d.configurable = true; return d; }
Object.defineProperty(Object.prototype, "lb", desc(function () { if (armed) { armed = false; ran++; R.compile(big, "g"); ${what} } return false; }));
function onTick(v, api) { if (v.k === 2) { api.log(ran + " " + R.source.length); return; } R.compile(",", "g"); armed = true; try { ${call}; } catch (e) {} try { ${call}; } catch (e) {} }`;
  const ROWS: [string, string, string][] = [
    ['(h1) match', '', 'text.match(R)'], ['(h1) replace', '', 'text.replace(R, "y")'], ['(h1) split', '', 'text.split(R)'],
    ['(h2) match', '"p".split(/;/);', 'text.match(R)'], ['(h2) replace', '"p".split(/;/);', 'text.replace(R, "y")'], ['(h2) split', '"p".split(/;/);', 'text.split(R)'],
    ['(h5) exec', '', 'R.exec(text)'],
  ];
  for (const [name, what, call] of ROWS) {
    it(`${name}: the getter on Object.prototype.lb never runs, and the pattern run is the one charged ("ok 1 301" at a115fa9)`, async () => {
      const s = await sandbox(H(what, call));
      const first = s.tick('{}');
      const after = s.tick(JSON.stringify({ k: 2 }));
      s.dispose();
      expect(after.logs[0], name).toBe('0 1');
      expect(first.status, name).toBe('ok');
    }, 30_000);
  }
  it('the class scan: a getter and a setter on Object.prototype for every property name the bootstrap\'s text reads and the engine\'s exec result names, on the first 64 index keys (Array.prototype too) and on the well-known symbols, run at no RegExp call', async () => {
    const text = fs.readFileSync(new URL('../src/core/sandbox.ts', import.meta.url), 'utf8');
    const names = new Set<string>();
    for (const m of text.matchAll(/\.([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    for (const m of text.matchAll(/([A-Za-z_$][\w$]*)\s*:/g)) names.add(m[1]);
    // The engine's names on an exec result, which no text of the bootstrap's spells.
    for (const k of ['index', 'groups', 'indices', 'input']) names.add(k);
    // get and value send every call to the JavaScript steps (D-146), so they are left out; __proto__ is
    // Object.prototype's own accessor. What the scan covers: a read or a write, falling to Object.prototype, of these
    // names, the first 64 index keys (on Array.prototype too) and the well-known symbols, on the calls below. It does
    // not cover another object's members, or a door with no bot code in it (R3b.F4b-2, D-155).
    for (const k of ['get', 'value', '__proto__']) names.delete(k);
    expect(names.size).toBeGreaterThan(300);
    const CALLS = [
      '"a,b".match(/,/g)', '"a,b".match(/(,)/g)', '"a,b".match(/(?<c>,)/g)', '"a,b".match(/,/dg)', '"a,b".match(/,/gu)',
      '"a,b".replace(/,/g, "-")', '"a,b".replace(/(,)/g, "$1")', '"a,b".replace(/(?<c>,)/g, "$<c>")', '"a,b".replace(/,/dg, "-")',
      // Not a text pattern: the language itself reads its Symbol.replace through String.prototype (R3b.F4b-2, D-155).
      '"a,b".replaceAll(/,/g, "-")',
      '"a,b".split(/,/)', '"a,b".split(/(,)/)', '"a,b".split(/,/y)', '"a,b".split(/,/, 1)', '"a,b".split(/,/d)',
      '"aa".match(/(a)\\1/g)', '"aaa".match(/(a){2}\\1/g)', '"aa".match(/(a+)\\1/g)', '"ab".match(/(?<=a)b/g)', '"a".match(/[a]/gv)', '"aa".match(/(?<n>a)\\k<n>/g)',
      '/,/.exec("a,b")', '/,/.test("a,b")', '"a,b".search(/,/)', '[..."a,b".matchAll(/,/g)]', '(function () { var r = /,/; r.compile("b", "g"); return "abc".match(r); })()', '"a,b".match(new RegExp(/,/g, "y"))',
    ];
    const src = `var NAMES = ${JSON.stringify([...names])}, seen = [], on = false, dp = Object.defineProperty, gopd = Object.getOwnPropertyDescriptor, OPR = Object.prototype;
function nd() { return Object.create(null); }
function watch(o, k) {
  var d0 = gopd(o, k), d = nd();
  d.configurable = true;
  d.get = function () { if (on) { on = false; seen.push(String(k)); on = true; } return d0 === undefined ? undefined : d0.get !== undefined ? d0.get.call(this) : d0.value; };
  d.set = function (v) { if (on) { on = false; seen.push("set " + String(k)); on = true; } var e = nd(); e.value = v; e.writable = true; e.enumerable = true; e.configurable = true; dp(this, k, e); };
  dp(o, k, d);
}
NAMES.forEach(function (k) { watch(OPR, k); });
for (var i = 0; i < 64; i++) { watch(OPR, i); watch(Array.prototype, i); }
Object.getOwnPropertyNames(Symbol).forEach(function (n) { if (typeof Symbol[n] === 'symbol') watch(OPR, Symbol[n]); });
var CALLS = [${CALLS.map((c) => `function () { return ${c}; }`).join(', ')}];
function onTick(v, api) {
  var out = [];
  for (var j = 0; j < CALLS.length; j++) { seen = []; on = true; try { CALLS[j](); } catch (e) { on = false; seen.push("threw " + e); } on = false; if (seen.length > 0) out.push(j + ": " + seen.join(" ")); }
  api.log(out.length === 0 ? "none" : out.join("; "));
}`;
    const s = await sandbox(src, 20_000, 2_000);
    const r = s.tick('{}');
    s.dispose();
    expect(r.status).toBe('ok');
    expect(r.logs[0]).toBe('none');
  }, 60_000);
});

describe('R3b.F4b-1 (D-154): exec on a lastIndex that cannot be written is charged from the text\'s start', () => {
  const BIG = 'var big = "a".repeat(300) + "b", text = "a".repeat(4000), calls = 0;';
  const V = (answer: string, call: string) => `${BIG}
var R = new RegExp(big, "g");
Object.defineProperty(R, "lastIndex", { value: { valueOf: function () { calls++; return ${answer}; } }, writable: false });
function onTick(v, api) { try { ${call}; } catch (e) {} }`;
  for (const [name, call] of [['(v1) exec', 'R.exec(text)'], ['(v3) test', 'R.test(text)']] as const) {
    it(`${name}: a valueOf answering the text's length, then 0, ends "fuel" in one call ("ok", 0 units, at 8462658); the honest valueOf too`, async () => {
      for (const answer of ['(calls % 2) === 1 ? text.length : 0', '0']) {
        const s = await sandbox(V(answer, call));
        expect(s.tick('{}').status, `${name} ${answer}`).toBe('fuel');
        s.dispose();
      }
    }, 30_000);
  }
  it('(v1c): one valueOf that leaves lastIndex a read-only 0 and answers the length ends "fuel" in one call', async () => {
    const s = await sandbox(`${BIG}
function onTick(v, api) { var R = new RegExp(big, "g"); R.lastIndex = { valueOf: function () { Object.defineProperty(R, "lastIndex", { value: 0, writable: false }); return text.length; } }; try { R.test(text); } catch (e) {} }`);
    expect(s.tick('{}').status).toBe('fuel');
    s.dispose();
  }, 30_000);
  it('the nearest case: a writable lastIndex given as an object at the text\'s end is charged from there, "ok"', async () => {
    const s = await sandbox(`${BIG}
var R = new RegExp(big, "g");
function onTick(v, api) { R.lastIndex = { valueOf: function () { return text.length; } }; R.exec(text); }`);
    expect(s.tick('{}').status).toBe('ok');
    s.dispose();
  }, 30_000);
});
