/**
 * Milestone 3's work in src/core/ (m3a, D-48): native built-ins charged for their work (AC-89, CR-1, with
 * R1.F1-3's key listing), the sandbox factory in src/core/ (AC-90, the page's half; the hub's is m3b), and the
 * carried R1.F1-1 (a stop that runs on). R2.3-5 and R2.3-6 are in test/sandbox.test.ts beside the code they replace.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BotSandbox, createSandbox, HOUSE_BOTS, LIMITS, MAP_FILES, playMatch, RULE_LIMITS, RULES } from '../src/core/index.ts';
import { SEMANTIC_EXPRESSIONS } from './m3a-semantics.ts';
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

  it('createSandbox takes the interpreter as an argument, makes a module each time, and sets the memory maximum from rules.json', async () => {
    let compiled = 0;
    const node = quickjsForNode();
    const mod = await node();
    // R3a.1-6: the maximum itself, read from the module.
    expect(mod.memoryMaxBytes).toBe(RULES.sandboxMemoryMaxBytes);
    expect((await quickjsForNode(32 * 1048576)()).memoryMaxBytes).toBe(32 * 1048576);
    const variant = (await import('@jitl/quickjs-wasmfile-release-sync')).default;
    const wasm = await WebAssembly.compile(fs.readFileSync(new URL('../node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm', import.meta.url)));
    const make = createSandbox({ variant, compiled: async () => (compiled++, wasm) }, RULES.sandboxMemoryMaxBytes);
    const a = await make();
    const b = await make();
    expect(compiled).toBe(2);
    expect(a).not.toBe(b);
    expect(a.memoryMaxBytes).toBe(RULES.sandboxMemoryMaxBytes);
  });

  it('R3a.1-6: the same bot grows further under a larger maximum, so the cap is where it stops', async () => {
    const ticksTo = async (maxBytes?: number) => {
      const l = BotSandbox.load(await quickjsForNode(maxBytes)(), GROW.strings, { seed: 1, side: 0, info: {} });
      if (!l.ok) throw new Error(JSON.stringify(l));
      let n = 0;
      while (n < 400 && l.sandbox.tick('{}').status !== 'memory') n++;
      l.sandbox.dispose();
      return n;
    };
    const at16 = await ticksTo();
    const at32 = await ticksTo(32 * 1048576);
    expect(at16).toBeLessThan(400);
    expect(at32).toBeGreaterThan(at16 + 30);
  }, 120_000);
});

// Round 2 of milestone 3a's fixes: code review round 1 (R3a.1-1 to R3a.1-8) and Manager's REJECT of AC-89, together.
describe('R3a.1-1 and Manager\'s AC-89 list: every native built-in a bot can reach is charged, or on a list that says why not', () => {
  /** Every native function reachable from globalThis and from the prototypes only an instance reaches. */
  const WALK = `(function () {
  var seen = new Set(), out = [], nat = /\\{\\s*\\[native code\\]\\s*\\}\\s*$/, fts = Function.prototype.toString;
  function isNative(f) { try { return nat.test(fts.call(f)); } catch (e) { return true; } }
  function walk(queue) {
    while (queue.length) {
      var item = queue.shift(), o = item[0], path = item[1];
      if (o === null || (typeof o !== 'object' && typeof o !== 'function') || seen.has(o)) continue;
      seen.add(o);
      if (typeof o === 'function' && isNative(o)) out.push(path);
      var keys = Reflect.ownKeys(o);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i], d = Object.getOwnPropertyDescriptor(o, k), name = path + '.' + (typeof k === 'symbol' ? '[' + k.description + ']' : k);
        if (!d) continue;
        if ('value' in d) queue.push([d.value, name]);
        if (d.get) queue.push([d.get, name + '<get>']);
        if (d.set) queue.push([d.set, name + '<set>']);
      }
      queue.push([Object.getPrototypeOf(o), path + '.__proto__']);
    }
  }
  walk([[globalThis, 'globalThis']]);
  var roots = [[[][Symbol.iterator](), '%ArrayIterator%'], [''[Symbol.iterator](), '%StringIterator%'], [new Map()[Symbol.iterator](), '%MapIterator%'], [new Set()[Symbol.iterator](), '%SetIterator%'], [/a/g[Symbol.matchAll]('a'), '%RegExpStringIterator%'], [(function* () {})(), '%Generator%'], [Object.getPrototypeOf(Int8Array), '%TypedArray%'], [Object.getPrototypeOf(function* () {}), '%GeneratorFunction.prototype%'], [[].values().map(function (x) { return x; }), '%IteratorHelper%'], [Iterator.from({ next: function () {} }), '%WrapForValidIterator%'], [Iterator.concat(), '%IteratorConcat%'], [(function () { return arguments; })(), '%Arguments%'], [Proxy.revocable({}, {}), '%Revocable%']];
  var q = [];
  roots.forEach(function (p) { q.push(p); q.push([Object.getPrototypeOf(p[0]), p[1] + '.__proto__']); });
  walk(q);
  return out;
})()`;
  type Lists = { lists: Record<string, { means: string; groups: { why: string; paths: string[] }[] }> };
  const LISTED = JSON.parse(fs.readFileSync('test/fixtures/natives-after-bootstrap.json', 'utf8')) as Lists;
  const listed = Object.values(LISTED.lists).flatMap((l) => l.groups.flatMap((g) => g.paths));

  async function walk(prelude = ''): Promise<string[]> {
    const l = BotSandbox.load(await factory(), `${prelude}\nfunction onTick() {}`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelPerTick: 1000 } });
    if (!l.ok) throw new Error(JSON.stringify(l));
    const r = l.sandbox.evalForTest(WALK);
    l.sandbox.dispose();
    if (!r.ok) throw new Error(JSON.stringify(r));
    return JSON.parse(r.json) as string[];
  }

  it('the walk finds no native function that is on none of the lists, and every listed one is still there', async () => {
    const found = await walk();
    expect(new Set(listed).size, 'a path is on two lists').toBe(listed.length);
    expect(found.filter((p) => !listed.includes(p)), 'native and on no list: charge it, or list it with the reason').toEqual([]);
    expect(listed.filter((p) => !found.includes(p)), 'listed but no longer reached as a native function').toEqual([]);
  });

  it('the walk fails for an original a bot could reach again: a wrapper taken away, an alias, a constructor left behind', async () => {
    // Each prelude plays what a lost wrapper would leave: a native function where a bot can reach it (a bound native
    // function is native code to the walk, as an original would be), on the global object and on a prototype.
    for (const [prelude, path] of [
      ['Object.defineProperty(globalThis, "stray", { value: Math.max.bind(null), writable: true, configurable: true });', 'globalThis.stray'],
      ['Object.defineProperty(String.prototype, "trimLeft2", { value: Math.abs.bind(null), writable: true, configurable: true });', 'globalThis.String.prototype.trimLeft2'],
    ] as const) {
      const found = await walk(prelude);
      expect(found.filter((p) => !listed.includes(p)), prelude).toContain(path);
    }
  });

  it('the charged wrappers are the only copies: the aliases, the typed arrays\' constructor and the iterators hold them too', async () => {
    const native = (f: string) => `/\\[native code\\]/.test(Function.prototype.toString.call(${f}))`;
    const fns = ['"".trimLeft', '"".trimRight', 'new Uint8Array(0).constructor', 'new Float64Array(0).constructor', 'Object.getPrototypeOf(Int8Array).from', 'Object.getPrototypeOf(Int8Array).of', 'new ArrayBuffer(0).constructor', 'new ArrayBuffer(0).slice', 'Object.getPrototypeOf(new Map().keys()).next', 'Object.getPrototypeOf(new Set().values()).next', 'RegExp.prototype.compile', '/a/.constructor', 'RegExp.prototype.exec', 'Object.getOwnPropertyDescriptor(RegExp.prototype, "source").get', 'Symbol', 'Object(Symbol()).constructor', 'String', "''.constructor", 'Function.prototype.toString', 'Function.prototype.apply', 'Reflect.apply', 'Reflect.construct', 'escape', 'unescape', 'encodeURI', 'encodeURIComponent', 'decodeURI', 'decodeURIComponent', 'Object.assign', 'Object.getOwnPropertyDescriptors', 'Object.freeze', 'Object.seal', 'Object.isFrozen', 'Object.isSealed', 'Object.create', 'Object.defineProperties'];
    // A log line holds 200 characters, so a few at a time.
    for (let i = 0; i < fns.length; i += 8) expect(await valueOf(`[${fns.slice(i, i + 8).map(native).join(', ')}]`), fns.slice(i, i + 8).join(' ')).toEqual(fns.slice(i, i + 8).map(() => false));
    expect(await valueOf('["".trimLeft === "".trimStart, "".trimRight === "".trimEnd, new Uint8Array(0).constructor === Uint8Array, Object(Symbol()).constructor === Symbol, "".constructor === String]')).toEqual([true, true, true, true, true]);
  });

  // Each on a large input is over the tick's fuel (the large calls are R3a.1-1's and Manager's rows); the same call on
  // a small input, which the old code also got right, is not.
  // What the rows use, made at load; each row's bot makes only what it names (16 MB holds no more than a few).
  const SETUPS: Record<string, string> = {
    big: 'var big = "x"; for (var i = 0; i < 20; i++) big = big + big; big.charCodeAt(0);',
    pct: 'var pct = "%"; for (var i = 0; i < 20; i++) pct = pct + pct; pct.charCodeAt(0);',
    spaces: 'var spaces = " "; for (var i = 0; i < 20; i++) spaces = spaces + spaces; spaces.charCodeAt(0);',
    wide: 'var wide = {}; for (var k = 0; k < 60000; k++) wide["k" + k] = k;',
    arr: 'var arr = []; for (var a = 0; a < 60000; a++) arr[a] = a;',
    frozen: 'var frozen = []; for (var a = 0; a < 60000; a++) frozen[a] = a; Object.freeze(frozen);',
    sealed: 'var sealed = []; for (var a = 0; a < 60000; a++) sealed[a] = a; Object.seal(sealed);',
    descs: 'var descs = {}; for (var d = 0; d < 20000; d++) descs["d" + d] = { value: d, enumerable: true };',
    bigSrc: 'var bigSrc = "a"; for (var i = 0; i < 18; i++) bigSrc = bigSrc + bigSrc; bigSrc.charCodeAt(0);',
    bigRe: 'var bigRe = new RegExp("a".padEnd(200000, "a"));',
    buf4: 'var buf4 = new ArrayBuffer(4194304);',
    u8: 'var u8 = new Uint8Array(4194304);',
    set100k: 'var set100k = new Set(); for (var s = 0; s < 100000; s++) set100k.add(s);',
    keyProxy: 'var manyKeys = []; for (var m = 0; m < 20000; m++) manyKeys[m] = "p" + m; var keyProxy = new Proxy({}, { ownKeys: function () { return manyKeys; } });',
    bigFn: 'var bigFn = function bigFunction() { /*' + 'x'.repeat(60000) + '*/ };',
    as: 'var as = "a"; for (var i = 0; i < 17; i++) as = as + as; as.charCodeAt(0); var groups8 = /((((((((a+))))))))/;',
    ab: 'var ab = "ab"; for (var i = 0; i < 17; i++) ab = ab + ab; ab.charCodeAt(0);',
    bigSym: 'var bigSym = Symbol("s".padEnd(300000, "s"));',
    tagged: 'var tagged = { [Symbol.toStringTag]: "t".padEnd(300000, "t") };',
    named: 'var named = { name: "n".padEnd(300000, "n"), message: "m" };',
  };
  const setupFor = (code: string) => Object.entries(SETUPS).filter(([k]) => new RegExp(`\\b${k}\\b`).test(code)).map(([, v]) => v).join('\n');
  const ROWS: [string, string, string][] = [
    // Manager's AC-89 fail row.
    ['escape', 'escape(pct)', 'escape("a b")'],
    ['unescape', 'unescape(pct)', 'unescape("%41")'],
    ['encodeURI', 'encodeURI(big)', 'encodeURI("a b")'],
    ['encodeURIComponent', 'encodeURIComponent(pct)', 'encodeURIComponent("a/b")'],
    ['decodeURI', 'decodeURI(big)', 'decodeURI("%41")'],
    ['decodeURIComponent', 'decodeURIComponent(big)', 'decodeURIComponent("%41")'],
    ['Object.getOwnPropertyDescriptors', 'Object.getOwnPropertyDescriptors(wide)', 'Object.getOwnPropertyDescriptors({ a: 1 })'],
    ['Object.assign', 'Object.assign({}, wide)', 'Object.assign({}, { a: 1 })'],
    ['Object.freeze (the same frozen array again)', 'Object.freeze(frozen)', 'Object.freeze([1])'],
    ['Object.seal', 'Object.seal(sealed)', 'Object.seal({ a: 1 })'],
    ['Object.isFrozen', 'Object.isFrozen(frozen)', 'Object.isFrozen(Object.freeze({ a: 1 }))'],
    ['Object.isSealed', 'Object.isSealed(sealed)', 'Object.isSealed(Object.seal({ a: 1 }))'],
    // The answer is known at the first key, so the key listing alone is what is charged.
    ['Object.isFrozen of a sealed array (the key listing, one call)', '(q === 0 ? Object.isFrozen(sealed) : 0)', 'Object.isFrozen(Object.seal([1]))'],
    ['Object.create with descriptors', 'Object.create(null, descs)', 'Object.create(null, { a: { value: 1 } })'],
    ['Object.defineProperties', 'Object.defineProperties({}, descs)', 'Object.defineProperties({}, { a: { value: 1 } })'],
    // R3a.1-1's further rows.
    ['new RegExp', 'new RegExp(bigSrc)', 'new RegExp("a+")'],
    ['RegExp.prototype.compile', '/a/.compile(bigSrc)', '/a/.compile("b")'],
    ['a string pattern given to search', '"a".search(bigSrc)', '"a".search("a")'],
    ['a string pattern given to match', '"a".match(bigSrc)', '"a".match("a")'],
    ['trimLeft', 'spaces.trimLeft()', '" a".trimLeft()'],
    ['trimRight', 'spaces.trimRight()', '"a ".trimRight()'],
    ['a typed array\'s prototype.constructor', 'new (new Uint8Array(0).constructor)({ length: 1000000 })', 'new (new Uint8Array(0).constructor)({ length: 3 })'],
    ['%TypedArray%.from', 'Object.getPrototypeOf(Int8Array).from.call(Uint8Array, { length: 1000000 })', 'Object.getPrototypeOf(Int8Array).from.call(Uint8Array, [1])'],
    ['%TypedArray%.of', 'Object.getPrototypeOf(Int8Array).of.apply(Uint8Array, arr)', 'Object.getPrototypeOf(Int8Array).of.call(Uint8Array, 1, 2)'],
    ['new ArrayBuffer', 'new ArrayBuffer(8388608)', 'new ArrayBuffer(8)'],
    ['ArrayBuffer.prototype.slice', 'buf4.slice(0)', 'new ArrayBuffer(8).slice(0)'],
    ['a typed array from a length', 'new Float64Array(1000000)', 'new Float64Array(3)'],
    ['a typed array from a typed array', 'new Uint8Array(u8)', 'new Uint8Array(new Uint8Array(3))'],
    ['bold (the HTML methods)', 'big.bold()', '"a".bold()'],
    ['anchor', '"a".anchor(big)', '"a".anchor("x")'],
    ['Function.prototype.apply', 'Math.max.apply(null, arr)', 'Math.max.apply(null, [1, 2])'],
    ['Reflect.apply', 'Reflect.apply(Math.max, null, arr)', 'Reflect.apply(Math.max, null, [1, 2])'],
    ['Reflect.construct', 'Reflect.construct(Array, arr)', 'Reflect.construct(Array, [1, 2])'],
    ['Array.from a Set (its iterator)', 'Array.from(set100k)', 'Array.from(new Set([1]))'],
    ['a spread of a Set', '[...set100k]', '[...new Set([1])]'],
    ['Map and Set forEach', 'set100k.forEach(function () {})', 'new Set([1]).forEach(function () {})'],
    ['a Proxy\'s key list', 'Object.keys(keyProxy)', 'Object.keys(new Proxy({}, { ownKeys: function () { return ["a"]; } }))'],
    ['JSON of a String object', 'JSON.stringify(new String(big))', 'JSON.stringify(new String("ab"))'],
    // Found by the walk, beyond the review's table (D-53).
    ['Function.prototype.toString', 'bigFn.toString()', '(function f() {}).toString()'],
    ['RegExp.prototype.source', 'bigRe.source', '/a/.source'],
    ['RegExp.prototype.toString', 'bigRe.toString()', '/a/.toString()'],
    // One call (the loop's other turns do nothing), so the wrapper's own steps are not what stops it.
    ['exec, copying captures', '(q === 0 ? groups8.exec(as) : 0)', '/((((((((a+))))))))/.exec("aa")'],
    ['a split by a regular expression', 'ab.split(/a/)', '"a,b".split(/,/)'],
    ['a global replace\'s text', 'as.replace(/a/g, "bcd")', '"aa".replace(/a/g, "b")'],
    ['Symbol', 'Symbol(big)', 'Symbol("a")'],
    ['Symbol.prototype.toString', 'bigSym.toString()', 'Symbol("a").toString()'],
    ['String of a symbol', 'String(bigSym)', 'String(Symbol("a"))'],
    ['Object.prototype.toString', 'Object.prototype.toString.call(tagged)', 'Object.prototype.toString.call({})'],
    ['Error.prototype.toString', 'Error.prototype.toString.call(named)', 'String(new Error("m"))'],
  ];
  // The large calls in a loop, as a bot that wants the time would write them: the fuel stops the first or a few.
  for (const [name, large, small] of ROWS) {
    it(`${name}: over the fuel on a large input, ok on a small one`, async () => {
      const l = BotSandbox.load(await factory(), `${setupFor(large)}\nfunction onTick(v, api) { if (v.big) { for (var q = 0; q < 1000; q++) ${large}; } else { ${small}; } api.move(1, 1, 1); }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000 } });
      if (!l.ok) throw new Error(JSON.stringify(l));
      const smallR = l.sandbox.tick('{}');
      const largeR = l.sandbox.tick('{"big":true}');
      l.sandbox.dispose();
      expect(smallR.status, `${name} small: ${JSON.stringify(smallR.error)}`).toBe('ok');
      expect(largeR.status, `${name} large: ${JSON.stringify(largeR.error)}`).toBe('fuel');
    }, 60_000);
  }

  it('Manager\'s whole-match bots forfeit by the 100-tick rule against Idle (escape, encodeURIComponent, getOwnPropertyDescriptors, unescape, assign)', async () => {
    const prelude = 'var pct = "%"; for (var i = 0; i < 20; i++) pct = pct + pct; pct.charCodeAt(0); var wide = {}; for (var k = 0; k < 20000; k++) wide["k" + k] = k;\n';
    for (const call of ['escape(pct)', 'encodeURIComponent(pct)', 'Object.getOwnPropertyDescriptors(wide)', 'unescape(pct)', 'Object.assign({}, wide)']) {
      const r = await replayOf(bot(`${prelude}function onTick(v, api) { ${call}; }`), house('idle'));
      expect(r.result, call).toMatchObject({ winner: 'b', forfeit: 'a', forfeitReason: 'fuel' });
    }
  }, 300_000);
});

describe('R3a.1-2: each wrapper reads each argument once and hands the native method what it charged for', () => {
  const T = 'var t = "x"; for (var i = 0; i < 17; i++) t = t + t; t.charCodeAt(0); var needle = t.slice(0, 50000) + "y";\n';
  // The review's rows. With one read, the language's own answer to the first read is what the native method does.
  it('includes with a Symbol.match getter: the first answer counts (true: the TypeError, at once; false: the long needle, charged)', async () => {
    const trueFirst = await tick(`${T}function onTick() { var n = 0, o = { get [Symbol.match]() { return n++ === 0; }, toString: function () { return needle; } }; try { t.includes(o); } catch (e) { if (e.name !== "TypeError") throw e; } }`);
    expect(trueFirst.status).toBe('ok');
    const falseFirst = await tick(`${T}function onTick() { var n = 0, o = { get [Symbol.match]() { return n++ !== 0; }, toString: function () { return needle; } }; t.includes(o); }`);
    expect(falseFirst.status).toBe('fuel');
    // The form without a getter: Symbol.match of 0 is not a pattern, so the needle is the long text, charged.
    expect((await tick(`${T}function onTick() { t.includes({ [Symbol.match]: 0, toString: function () { return needle; } }); }`)).status).toBe('fuel');
    // The nearest case that held: a short text and needle.
    expect((await tick('function onTick() { "abc".includes({ [Symbol.match]: 0, toString: function () { return "b"; } }); }')).status).toBe('ok');
  });
  it('split and replace with a symbol getter that answers undefined first: the long separator is what is charged', async () => {
    for (const m of ['split', 'replace']) {
      const r = await tick(`${T}function onTick() { var n = 0, o = { get [Symbol.${m}]() { return n++ === 0 ? undefined : function () { return []; }; }, toString: function () { return needle; } }; t.${m}(o, "z"); }`);
      expect(r.status, m).toBe('fuel');
    }
  });
  for (const [what, make] of [['Array.from', 'Array.from(o)'], ['a typed array', 'new Uint8Array(o)'], ['%TypedArray%.from', 'Uint8Array.from(o)']] as const) {
    it(`${what} reads length once: 1,000,000 first is charged; 0 first gives the empty result the language gives`, async () => {
      const big = await tick(`function onTick() { var n = 0, o = { get length() { return n++ === 0 ? 1000000 : 0; } }; ${make}; }`);
      expect(big.status).toBe('fuel');
      const small = await tick(`function onTick(v, api) { var n = 0, o = { get length() { return n++ === 0 ? 0 : 1000000; } }; var r = ${make}; api.log(r.length + "," + n); }`);
      expect([small.status, small.logs]).toEqual(['ok', ['0,1']]);
    });
  }
  it('localeCompare turns its argument into text before charging it', async () => {
    expect((await tick(`${T}function onTick() { for (var q = 0; q < 100; q++) "x".localeCompare({ toString: function () { return t; } }); }`)).status).toBe('fuel');
    expect((await tick('function onTick() { "x".localeCompare({ toString: function () { return "y"; } }); }')).status).toBe('ok');
  });
  it('JSON charges a String object by its text, and a replacer\'s String object too', async () => {
    expect((await tick(`${T}var so = new String(t);\nfunction onTick() { for (var q = 0; q < 100; q++) JSON.stringify(so); }`)).status).toBe('fuel');
    expect((await tick(`${T}function onTick() { for (var q = 0; q < 100; q++) JSON.stringify({ a: 1 }, function (k, v) { return k === "a" ? new String(t) : v; }); }`)).status).toBe('fuel');
    expect((await tick('function onTick() { JSON.stringify([new String("ab"), new Number(3)]); }')).status).toBe('ok');
  });
});

describe('the wrapped built-ins give what the language gives (R3a.1-4, and every wrapper of round 2), compared with Node', () => {
  // Each expression runs in the sandbox and in Node; values and error names must agree. The first rows are R3a.1-4's.
  const SEMANTICS: string[] = SEMANTIC_EXPRESSIONS;
  it(`${SEMANTICS.length} expressions agree`, async () => {
    const enc = (f: () => unknown) => { try { const v = f(); return JSON.stringify({ v: v === undefined ? '<undefined>' : v }); } catch (e) { return JSON.stringify({ e: (e as Error)?.name }); } };
    const src = `function __enc(f) { try { var v = f(); return JSON.stringify({ v: v === undefined ? "<undefined>" : v }); } catch (e) { return JSON.stringify({ e: e && e.name }); } }\nvar FS = [${SEMANTICS.map((e) => `function () { return (${e}); }`).join(',\n')}];\nfunction onTick(view, api) { api.log(__enc(FS[view.i])); }`;
    const l = BotSandbox.load(await factory(), src, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelPerTick: 1000 } });
    if (!l.ok) throw new Error(JSON.stringify(l));
    const wrong: string[] = [];
    SEMANTICS.forEach((e, i) => {
      const r = l.sandbox.tick(JSON.stringify({ i }));
      const got = r.status === 'ok' ? r.logs[0] : `status ${r.status}`;
      const want = enc(new Function(`return (${e});`) as () => unknown);
      if (got !== want) wrong.push(`${e}\n  sandbox ${got}\n  language ${want}`);
    });
    l.sandbox.dispose();
    expect(wrong).toEqual([]);
  }, 60_000);
  it('R3a.1-4: a refused count or an empty filler is not charged: the tick is ok, and the language\'s error is caught', async () => {
    for (const body of ['try { "a".repeat(Infinity); } catch (e) { if (!(e instanceof RangeError)) throw e; }', 'try { "a".repeat(-1); } catch (e) { if (!(e instanceof RangeError)) throw e; }', '"abc".padStart(1e9, "")', '"abc".padEnd(1e9, "")', 'try { new ArrayBuffer(-1); } catch (e) { if (!(e instanceof RangeError)) throw e; }', 'try { new Uint8Array(-1); } catch (e) { if (!(e instanceof RangeError)) throw e; }']) {
      expect((await tick(`function onTick() { ${body}; }`)).status, body).toBe('ok');
    }
    // The nearest cases that already held: a count the language builds is charged, as is padding it builds.
    expect((await tick('function onTick() { "ab".repeat(1000000); }')).status).toBe('fuel');
    expect((await tick('function onTick() { "a".padStart(2000000, "xy"); }')).status).toBe('fuel');
  });
});
