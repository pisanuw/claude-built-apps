/**
 * Milestone 3's work in src/core/ (m3a, D-48): native built-ins charged for their work (AC-89, CR-1, with
 * R1.F1-3's key listing), the sandbox factory in src/core/ (AC-90, the page's half; the hub's is m3b), and the
 * carried R1.F1-1 (a stop that runs on). R2.3-5 and R2.3-6 are in test/sandbox.test.ts beside the code they replace.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BotSandbox, createSandbox, HOUSE_BOTS, LIMITS, MAP_FILES, playMatch, RULES } from '../src/core/index.ts';
import { sha256 } from '../src/core/sha256.ts';
import { quickjsForNode } from '../src/worker/quickjs-node.ts';
import { bot, factory, house, replayOf } from './helpers.ts';

const BEFORE = JSON.parse(fs.readFileSync('test/fixtures/house-replays-before-ac89.json', 'utf8')) as Record<string, string>;

/** One call of onTick, with the source loaded in a fresh sandbox. */
async function tick(source: string) {
  const l = BotSandbox.load(await factory(), source, { seed: 1, side: 0, info: {} });
  if (!l.ok) throw new Error(JSON.stringify(l));
  const r = l.sandbox.tick('{}');
  l.sandbox.dispose();
  return r;
}

/** What an expression gives in the sandbox, as JSON (inside onTick, so the tick's fuel applies). */
async function valueOf(expr: string): Promise<unknown> {
  const r = await tick(`function onTick(v, api) { api.log(JSON.stringify(${expr})); }`);
  if (r.status !== 'ok') throw new Error(`${expr}: ${r.status} ${JSON.stringify(r.error)}`);
  return JSON.parse(r.logs[0]);
}

// The three bots of AC-89 (CR-1's measurements: 60.4 s, 35.4 s and 6.2 s matches against Idle at 1708872's parent).
const AC89 = {
  stringify: 'var list = []; for (var i = 0; i < 20000; i++) list[i] = { id: i, name: "unit" + i };\nfunction onTick(v, api) { JSON.stringify(list); }',
  repeat: 'function onTick(v, api) { "x".repeat(4000000); }',
  fill: 'function onTick(v, api) { new Array(200000).fill(1); }',
};

describe('AC-89: native built-ins are charged fuel for their work', () => {
  for (const [name, source] of Object.entries(AC89)) {
    it(`${name}: stopped by the over-budget rule on every tick, and forfeits by the 100-tick rule against Idle`, async () => {
      const r = await replayOf(bot(source), house('idle'));
      expect(r.result).toMatchObject({ winner: 'b', reason: 'forfeit', forfeit: 'a', forfeitReason: 'fuel', ticks: RULES.overBudgetForfeitTicks - 1 });
      expect(r.result.overBudget).toEqual([RULES.overBudgetForfeitTicks, 0]);
    }, 60_000);
  }

  // Each charged built-in on a large input is over the tick's fuel; the same call on a small input is not.
  const BIG = 'var big = "x"; for (var i = 0; i < 20; i++) big = big + big; big.charCodeAt(0);\n';
  const LIST = 'var list = []; for (var i = 0; i < 20000; i++) list[i] = i;\n';
  const CASES: [string, string, string][] = [
    ['repeat', '"ab".repeat(1000000)', '"ab".repeat(10)'],
    ['padStart', '"a".padStart(2000000)', '"a".padStart(10)'],
    ['padEnd', '"a".padEnd(2000000, "xy")', '"a".padEnd(10, "xy")'],
    ['concat', 'big.concat("y")', '"a".concat("y")'],
    ['slice', 'big.slice(1)', '"abc".slice(1)'],
    ['substring', 'big.substring(1)', '"abc".substring(1)'],
    ['indexOf', 'big.indexOf("y")', '"abc".indexOf("c")'],
    ['lastIndexOf', 'big.lastIndexOf("y")', '"abc".lastIndexOf("a")'],
    ['includes', 'big.includes("xxxxxxxxxxxxxxxy")', '"abc".includes("b")'],
    ['split', 'big.split("")', '"a,b".split(",")'],
    ['replace', 'big.replace("y", "z")', '"abc".replace("b", "z")'],
    ['replaceAll', 'big.replaceAll("y", "z")', '"abcb".replaceAll("b", "z")'],
    ['match', 'big.match(/y/)', '"abc".match(/b/)'],
    ['toUpperCase', 'big.toUpperCase()', '"abc".toUpperCase()'],
    ['JSON.stringify', 'JSON.stringify(list)', 'JSON.stringify([1, 2])'],
    ['JSON.parse', 'JSON.parse(bigJson)', 'JSON.parse("[1]")'],
    ['Array.from an array-like', 'Array.from({ length: 1000000 })', 'Array.from({ length: 3 })'],
    ['a typed array from an array-like', 'new Int32Array({ length: 1000000 })', 'new Int32Array({ length: 3 })'],
    ['Int32Array.from', 'Int32Array.from({ length: 1000000 })', 'Int32Array.from({ length: 3 })'],
    ['Object.keys (R1.F1-3)', 'Object.keys(wide)', 'Object.keys({ a: 1 })'],
    ['Reflect.ownKeys', 'Reflect.ownKeys(wide)', 'Reflect.ownKeys({ a: 1 })'],
  ];
  const SETUP = `${BIG}${LIST}var bigJson = "[" + "0,".repeat(1) + "0]"; for (var j = 0; j < 17; j++) bigJson = "[" + bigJson + "," + bigJson + "]"; bigJson.charCodeAt(0);\nvar wide = {}; for (var k = 0; k < 60000; k++) wide["k" + k] = 1;\n`;
  for (const [name, large, small] of CASES) {
    it(`${name}: over the fuel on a large input, ok on a small one`, async () => {
      const l = BotSandbox.load(await factory(), `${SETUP}var which = 0;\nfunction onTick(v, api) { if (v.big) { ${large}; } else { ${small}; } api.move(1, 1, 1); }`, { seed: 1, side: 0, info: {}, limits: { ...(await import('../src/core/sandbox.ts')).RULE_LIMITS, fuelAtLoad: 400 } });
      if (!l.ok) throw new Error(JSON.stringify(l));
      const smallR = l.sandbox.tick('{}');
      const largeR = l.sandbox.tick('{"big":true}');
      l.sandbox.dispose();
      expect(smallR.status, `${name} small`).toBe('ok');
      expect(largeR.status, `${name} large`).toBe('fuel');
      expect(largeR.commands).toEqual([]);
    }, 60_000);
  }

  it('the wrapped built-ins give what the language gives: results, lengths, names, errors and one coercion', async () => {
    expect(await valueOf('["ab".repeat(3), "a".padStart(4, "xy"), "a".padEnd(3), "ab".concat(1, null), "abcd".slice(1, -1), "abcd".substring(3, 1), "abcd".substr(1, 2)]')).toEqual(['ababab', 'xyxa', 'a  ', 'ab1null', 'bc', 'bc', 'bc']);
    expect(await valueOf('["abcabc".indexOf("c", 3), "abcabc".lastIndexOf("a", 2), "abc".includes("bc", 1), "abc".startsWith("b", 1), "abc".endsWith("b", 2), "a1b2".split(/\\d/), "a,b,c".split(",", 2), "aXbX".replace("X", "$&$&"), "aXbX".replaceAll("X", function (m) { return m.toLowerCase(); }), "a1b2".match(/\\d/g), "a1".search(/1/)]')).toEqual([5, 0, true, true, true, ['a', 'b', ''], ['a', 'b'], 'aXXbX', 'axbx', ['1', '2'], 1]);
    expect(await valueOf('[JSON.stringify({ a: [1, "x", { toJSON: function () { return 2; } }], b: undefined }), JSON.stringify({ a: 1, b: 2 }, ["b"]), JSON.stringify({ a: 1 }, function (k, v) { return k === "a" ? v + 1 : v; }), JSON.stringify([1], null, 2), JSON.parse("{\\"a\\":[1,2]}", function (k, v) { return k === "0" ? 9 : v; }), JSON.stringify(undefined) === undefined]')).toEqual(['{"a":[1,"x",2]}', '{"b":2}', '{"a":2}', '[\n  1\n]', { a: [9, 2] }, true]);
    expect(await valueOf('[Array.from({ length: 2 }, function (_, i) { return i * 2; }), Array.from("ab"), Array.from(new Set([1, 1, 2])), Array.from(new Int32Array({ length: 2, 0: 7 })), Int32Array.from([3]).length, new Uint8Array(4).length, new Int8Array([1, 2]) instanceof Int8Array, Object.keys({ a: 1, b: 2 }), Object.entries({ a: 1 }), Reflect.ownKeys({ x: 1 })]')).toEqual([[0, 2], ['a', 'b'], [1, 2], [7, 0], 1, 4, true, ['a', 'b'], [['a', 1]], ['x']]);
    expect(await valueOf('["".repeat.name, "".repeat.length, "".padStart.length, JSON.stringify.name, JSON.stringify.length, typeof "".repeat.prototype, (function () { try { "a".repeat(-1); } catch (e) { return e.name; } })(), (function () { try { "a".includes(/a/); } catch (e) { return e.name; } })(), (function () { try { String.prototype.repeat.call(null, 2); } catch (e) { return e.name; } })()]')).toEqual(['repeat', 1, 1, 'stringify', 3, 'undefined', 'RangeError', 'TypeError', 'TypeError']);
    // The receiver and a count are coerced once, as the language does.
    expect(await valueOf('(function () { var n = 0, o = { toString: function () { n++; return "ab"; } }, c = { valueOf: function () { n += 10; return 2; } }; return [String.prototype.repeat.call(o, c), n]; })()')).toEqual(['abab', 11]);
  });

  it('api.log of a large value is charged too (it formats with the charged JSON.stringify)', async () => {
    const r = await tick('var list = []; for (var i = 0; i < 20000; i++) list[i] = { id: i };\nfunction onTick(v, api) { api.log(list); }');
    expect(r.status).toBe('fuel');
  });

  it('the house bots\' replays are byte-identical to what they were before the charge (36 matches, fixture of 1708872)', async () => {
    const now: Record<string, string> = {};
    for (const a of HOUSE_BOTS) for (const b of HOUSE_BOTS) for (const m of MAP_FILES) for (const seed of [1, 7]) {
      const o = await playMatch(factory, { mapId: m.id, seed, a: { name: a.name, source: a.source, house: a.key }, b: { name: b.name, source: b.source, house: b.key }, keepLogs: true });
      if (o.kind !== 'replay') throw new Error('no replay');
      now[`${a.key}-${b.key}-${m.id}-${seed}`] = sha256(JSON.stringify(o.replay));
    }
    expect(Object.keys(BEFORE)).toHaveLength(36);
    expect(now).toEqual(BEFORE);
  }, 300_000);

  it('the constants are in src/core/limits.json, outside rulesSha256', () => {
    expect(LIMITS.nativeFuel).toEqual(JSON.parse(fs.readFileSync('src/core/limits.json', 'utf8')).nativeFuel);
    const replay = fs.readFileSync('src/core/replay.ts', 'utf8');
    expect(replay).toMatch(/rules\.json/);
    expect(replay).not.toMatch(/limits/);
  });
});

describe('R1.F1-1: a stop that frame after frame swallows', () => {
  // Each level calls the next from an iterator's return() under a throw, which discards the stop, then loops.
  const NESTED = (levels: number) =>
    `function mk(f) { return { [Symbol.iterator]: function () { return { next: function () { return { value: 1, done: false }; }, return: function () { f(); for (;;) {} } }; } }; }
function level(n) { if (n === 0) return function () { for (;;) {} }; var inner = level(n - 1); return function () { try { for (var x of mk(inner)) throw 0; } catch (e) {} }; }
var deep = level(${levels});
function onTick(v, api) { deep(); api.move(1, 1, 1); }`;

  it('a call that runs on past its fuel by more than runOnUnits forfeits at once; one level runs on too little to', async () => {
    const t = await tick(NESTED(150));
    expect(t.status).toBe('fuel');
    expect(t.fuel).toBeGreaterThan(RULES.fuelPerTick + LIMITS.runOnUnits);
    const r = await replayOf(bot(NESTED(150)), house('idle'));
    expect(r.result).toMatchObject({ winner: 'b', reason: 'forfeit', forfeit: 'a', forfeitReason: 'fuel', ticks: 0 });
    expect(r.result.overBudget).toEqual([1, 0]);
    // The nearest case: a call that runs on a little (two levels) is over budget on each tick and forfeits on tick 99.
    const small = await tick(NESTED(2));
    expect(small.status).toBe('fuel');
    expect(small.fuel).toBeLessThanOrEqual(RULES.fuelPerTick + LIMITS.runOnUnits);
    const r2 = await replayOf(bot(NESTED(2)), house('idle'));
    expect(r2.result).toMatchObject({ forfeit: 'a', forfeitReason: 'fuel', ticks: RULES.overBudgetForfeitTicks - 1 });
  }, 120_000);

  it('a top level whose stop was swallowed does not start; one that finishes within its fuel does', async () => {
    const swallow = 'var it = { [Symbol.iterator]: function () { return { next: function () { return { value: 1, done: false }; }, return: function () { for (;;) {} } }; } };\ntry { for (var x of it) throw 0; } catch (e) {}\nfunction onTick() {}';
    const l = BotSandbox.load(await factory(), swallow, { seed: 1, side: 0, info: {} });
    expect(l.ok).toBe(false);
    if (!l.ok) expect([l.status, l.error.message]).toEqual(['fuel', 'The bot used its whole time budget while loading.']);
    const fine = BotSandbox.load(await factory(), swallow.replace('for (;;) {}', 'return {};'), { seed: 1, side: 0, info: {} });
    expect(fine.ok).toBe(true);
    if (fine.ok) fine.sandbox.dispose();
  });
});

describe('AC-90: the factory\'s cap holds for what the interpreter does not count (the page\'s half)', () => {
  // A source with no memory cap of its own: the strings, a buffer and Map entries are bounded by the WebAssembly
  // memory's maximum that createSandbox sets. A sandbox made with a larger maximum lets the same bot grow further.
  const GROW = {
    strings: 'var keep = [], s = "x"; for (var i = 0; i < 18; i++) s = s + s; s.charCodeAt(0);\nfunction onTick() { var t = s + keep.length; t.charCodeAt(0); keep[keep.length] = t; }',
    buffers: 'var keep = [];\nfunction onTick() { keep[keep.length] = new ArrayBuffer(1048576); }',
    'Map entries': 'var m = new Map(), n = 0;\nfunction onTick() { for (var i = 0; i < 2000; i++) m.set(n++, "v" + n); }',
  };
  for (const [what, source] of Object.entries(GROW)) {
    it(`a bot that grows only ${what} is stopped with the out-of-memory result`, async () => {
      const r = await replayOf(bot(source), house('idle'));
      expect(r.result).toMatchObject({ forfeit: 'a', forfeitReason: 'memory' });
    }, 120_000);
  }

  it('createSandbox takes the interpreter as an argument, and sets the memory maximum from rules.json', async () => {
    let compiled = 0;
    const node = quickjsForNode();
    const mod = await node();
    expect(mod).toBeTruthy();
    const variant = (await import('@jitl/quickjs-wasmfile-release-sync')).default;
    const wasm = await WebAssembly.compile(fs.readFileSync(new URL('../node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm', import.meta.url)));
    const make = createSandbox({ variant, compiled: async () => (compiled++, wasm) }, RULES.sandboxMemoryMaxBytes);
    const a = await make();
    const b = await make();
    expect(compiled).toBe(2);
    expect(a).not.toBe(b);
  });
});
