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
import { bot, factory, house, replayOf, STARTER_1708872 } from './helpers.ts';
import { STARTER_BOT } from '../src/ui/starter.ts';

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
    // The fixture's set: the three house bots and the two maps of 1708872 (M4 added Scout and counter and Ore rush).
    const BOTS = HOUSE_BOTS.filter((h) => ['idle', 'rusher', 'turtler'].includes(h.key));
    const MAPS = MAP_FILES.filter((f) => ['open-field', 'corridor'].includes(f.id));
    for (const a of BOTS) for (const b of BOTS) for (const m of MAPS) for (const seed of [1, 7]) {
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
    // R3a.1-6 (reopened): the memory itself, read by growing it: to its maximum it grows, one page past it it does not.
    expect(mod.memoryMaxBytes).toBe(RULES.sandboxMemoryMaxBytes);
    for (const [m, bytes] of [[mod, RULES.sandboxMemoryMaxBytes], [await quickjsForNode(32 * 1048576)(), 32 * 1048576]] as const) {
      const memory = m.memory as WebAssembly.Memory;
      const pages = (n: number) => n >>> 16;
      expect(() => memory.grow(pages(bytes) - pages(memory.buffer.byteLength) + 1), `${bytes}: one page past the maximum`).toThrow(RangeError);
      expect(memory.grow(pages(bytes) - pages(memory.buffer.byteLength))).toBeGreaterThan(0);
      expect(memory.buffer.byteLength).toBe(bytes);
      expect(() => memory.grow(1)).toThrow(RangeError);
    }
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
    // The absolute case (R3a.1-6 reopened): each tick keeps 256 KB of text more, so at 16 MB the bot is stopped while
    // it holds between 6 MB and 16 MB of text, and at 32 MB between 17 MB and 32 MB.
    expect(at16).toBeGreaterThan(24);
    expect(at16).toBeLessThan(64);
    expect(at32).toBeGreaterThan(70);
    expect(at32).toBeLessThan(128);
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

// Round 3 of milestone 3a's fixes (D-61): code review round 2 (R3a.2-1 to R3a.2-4, R3a.1-6) and Manager's re-check of
// AC-89 at a762aee. Each row on a large input is over the tick's fuel; the same call on a small input, which the old
// code got right too, is not.
describe('R3a.2-1, R3a.2-2 and Manager\'s re-check: native work by routes the walk cannot see is charged too', () => {
  const SETUPS3: Record<string, string> = {
    big: 'var big = "x"; for (var i = 0; i < 20; i++) big = big + big; big.charCodeAt(0);',
    wide: 'var wide = {}; for (var k = 0; k < 60000; k++) wide["k" + k] = k;',
    hidden: 'var hidden = {}; for (var h = 0; h < 30000; h++) Object.defineProperty(hidden, "h" + h, { value: h });',
    syms: 'var syms = {}; for (var y = 0; y < 30000; y++) syms[Symbol()] = y;',
    noCtor: 'var noCtor = new RegExp("a".padEnd(200000, "a")); noCtor.constructor = undefined;',
    reNoProtoCtor: 'var reNoProtoCtor = new RegExp("a".padEnd(200000, "a")); delete RegExp.prototype.constructor;',
    reNoSpecies: 'var reNoSpecies = new RegExp("a".padEnd(200000, "a")); Object.defineProperty(RegExp, Symbol.species, { value: undefined });',
    tagged: 'var tagged = { [Symbol.toStringTag]: "t".padEnd(300000, "t") };',
    tagJoin: 'var tagJoin = { join: 0, [Symbol.toStringTag]: "t".padEnd(300000, "t") };',
    bigName: 'var bigName = function () {}; Object.defineProperty(bigName, "name", { value: "n".padEnd(300000, "n") });',
    keys3k: 'var keys3k = []; for (var k3 = 0; k3 < 3000; k3++) keys3k[k3] = "k" + k3;',
    thrower: 'function thrower() { var n = 0; return function () { if (++n > 3) throw 0; return big; }; }',
    liarRe: 'function liarRe() { var n = 0, re = /y/g; re.exec = function () { n++; if (n === 1) { var r = ["y"]; r.index = big.length - 1; return r; } return n === 2 ? { get length() { throw 0; } } : null; }; return re; }',
    f64: 'var f64 = new Float64Array(500000);',
    u8c: 'var u8c = new Uint8ClampedArray(500000);',
    f64s: 'var f64s = new Float64Array(500000); f64s.constructor = { [Symbol.species]: Uint8ClampedArray };',
    liar: 'var liarN = 0; Math.trunc = Math.floor = Math.min = Math.max = function () { return { valueOf: function () { return liarN++ < 4 ? 0 : 4000000; } }; }; Reflect.set = function () { return true; }; var liar = 0;',
    longFlags: 'var longFlags = { [Symbol.match]: true, flags: big };',
    emptyKeys: 'var emptyKeys = new Proxy(wide, { ownKeys: function () { return []; } });',
    noExec: 'var noExec = /y/; noExec.exec = 0;',
    noExecAll: 'RegExp.prototype.exec = 0; var noExecAll = /y/g;',
    gmtText: 'var gmtText = big + " GMT";',
    chain: 'var chain = []; for (var c = 0; c < 1000; c++) chain = new Proxy(chain, {});',
    a16: 'var a16 = "a"; for (var i = 0; i < 14; i++) a16 = a16 + a16; a16.charCodeAt(0); var br = /(a+)\\1b/;',
  };
  // A setup another names comes first (emptyKeys needs wide, thrower and liarRe big).
  const NEEDS: Record<string, string[]> = { emptyKeys: ['wide'], thrower: ['big'], liarRe: ['big'], longFlags: ['big'], gmtText: ['big'] };
  const setup3 = (code: string) => {
    const names = Object.keys(SETUPS3).filter((k) => new RegExp(`\\b${k}\\b`).test(code));
    const all = [...new Set(names.flatMap((n) => [...(NEEDS[n] ?? []), n]))];
    return Object.keys(SETUPS3).filter((k) => all.includes(k)).map((k) => SETUPS3[k]).join('\n');
  };
  // One call each (the loop's other turns do nothing), so the loop's own steps are not what stops it, except the Proxy
  // chain's, whose charge is under a unit a call.
  const ROWS3: [string, string, string][] = [
    // R3a.2-1: the species default, the toString fallback, inputs the charge did not measure, a throw after the work.
    ['matchAll with no constructor', '(q === 0 ? noCtor[Symbol.matchAll]("") : 0)', '(function () { var r = /a/g; r.constructor = undefined; return [...r[Symbol.matchAll]("aa")].length; })()'],
    ['split with no constructor', '(q === 0 ? noCtor[Symbol.split]("") : 0)', '(function () { var r = /,/; r.constructor = undefined; return "a,b".split(r); })()'],
    ['a text split by a RegExp with no constructor', '(q === 0 ? "".split(noCtor) : 0)', '"a,b".split(/,/)'],
    ['split with RegExp.prototype.constructor deleted', '(q === 0 ? reNoProtoCtor[Symbol.split]("") : 0)', '"a,b".split(/,/)'],
    ['split with RegExp[Symbol.species] undefined', '(q === 0 ? reNoSpecies[Symbol.split]("") : 0)', '"a,b".split(/,/)'],
    ['RegExp.prototype.toString of a plain object', '(q === 0 ? RegExp.prototype.toString.call({ source: big, flags: "" }) : 0)', 'RegExp.prototype.toString.call({ source: "a", flags: "g" })'],
    ['Array.prototype.toString with no join (the fallback)', '(q === 0 ? Array.prototype.toString.call(tagged) : 0)', 'Array.prototype.toString.call({})'],
    ['Array.prototype.toString with join not callable', '(q === 0 ? Array.prototype.toString.call(tagJoin) : 0)', 'Array.prototype.toString.call({ join: 0 })'],
    ['%TypedArray%.prototype.toString with join not callable', '(q === 0 ? Int8Array.prototype.toString.call(tagJoin) : 0)', 'new Int8Array(2).toString()'],
    ['bind of a function with a long name', '(q === 0 ? bigName.bind(null) : 0)', 'Math.max.bind(null)'],
    ['JSON.stringify with a replacer list of 3,000 keys (one call)', '(q === 0 ? JSON.stringify([{}, {}, {}], keys3k) : 0)', 'JSON.stringify({ a: 1, b: 2 }, ["b"])'],
    ['replaceAll with a function that throws after three long texts', '(q === 0 ? (function () { try { "xxxx".replaceAll("x", thrower()); } catch (e) {} })() : 0)', '"xx".replaceAll("x", function () { return "y"; })'],
    ['[Symbol.replace] with its own exec, then a throw', '(q === 0 ? (function () { try { liarRe()[Symbol.replace](big, "y"); } catch (e) {} })() : 0)', '/b/[Symbol.replace]("abc", "y")'],
    ['a typed array from one of another element type (one call)', '(q === 0 ? new Uint8ClampedArray(f64) : 0)', 'new Uint8ClampedArray(new Float64Array(3))'],
    ['set from another element type (one call)', '(q === 0 ? u8c.set(f64) : 0)', 'new Uint8ClampedArray(3).set(new Float64Array(3))'],
    ['slice to another element type, a species (one call)', '(q === 0 ? f64s.slice() : 0)', 'new Float64Array(3).slice()'],
    // R3a.2-2: Math's functions and Reflect.set replaced by liars; the wrappers call none of them.
    ['repeat, with Math\'s functions replaced by liars', '(q === 0 ? (liar, "x".repeat(4000000)) : 0)', '(liar, "ab".repeat(3))'],
    ['padStart, the same', '(q === 0 ? (liar, "x".padStart(4000000)) : 0)', '(liar, "x".padStart(3))'],
    ['new ArrayBuffer, the same', '(q === 0 ? (liar, new ArrayBuffer(8388608)) : 0)', '(liar, new ArrayBuffer(8))'],
    // Manager's re-check at a762aee.
    ['replaceAll with a pattern of long flags (point 1)', '(q === 0 ? (function () { try { "a".replaceAll(longFlags, "b"); } catch (e) {} })() : 0)', '"aXa".replaceAll({ [Symbol.match]: true, flags: "g", toString: function () { return "X"; } }, "b")'],
    ['matchAll with a pattern of long flags (point 1)', '(q === 0 ? (function () { try { "a".matchAll(longFlags); } catch (e) {} })() : 0)', '[..."aXa".matchAll(/a/g)].length'],
    ['normalize with a long form (point 2)', '(q === 0 ? (function () { try { "a".normalize(big); } catch (e) {} })() : 0)', '"a".normalize("NFC")'],
    ['RegExp with long flags (point 3)', '(q === 0 ? (function () { try { new RegExp("a", big); } catch (e) {} })() : 0)', 'new RegExp("a", "g")'],
    ['compile with long flags (point 3)', '(q === 0 ? (function () { try { /a/.compile("a", big); } catch (e) {} })() : 0)', '/a/.compile("a", "g")'],
    ['Object.keys of 30,000 keys not enumerable (point 4)', '(q === 0 ? Object.keys(hidden) : 0)', 'Object.keys({ a: 1 })'],
    ['Object.values of them', '(q === 0 ? Object.values(hidden) : 0)', 'Object.values({ a: 1 })'],
    ['Object.entries of them', '(q === 0 ? Object.entries(hidden) : 0)', 'Object.entries({ a: 1 })'],
    ['JSON.stringify of them', '(q === 0 ? JSON.stringify(hidden) : 0)', 'JSON.stringify({ a: 1 })'],
    ['getOwnPropertySymbols of 60,000 text keys', '(q === 0 ? Object.getOwnPropertySymbols(wide) : 0)', 'Object.getOwnPropertySymbols({ [Symbol.iterator]: 1 })'],
    ['getOwnPropertyNames of 30,000 symbol keys', '(q === 0 ? Object.getOwnPropertyNames(syms) : 0)', 'Object.getOwnPropertyNames({ a: 1 })'],
    ['Object.keys of 30,000 symbol keys', '(q === 0 ? Object.keys(syms) : 0)', 'Object.keys({ [Symbol()]: 1, a: 2 })'],
    ['a Proxy whose key list leaves out the target\'s 60,000 keys', '(q === 0 ? Reflect.ownKeys(emptyKeys) : 0)', 'Reflect.ownKeys(new Proxy({ a: 1 }, { ownKeys: function () { return []; } }))'],
    ['JSON.parse with a reviver that adds the object of hidden keys', '(q === 0 ? JSON.parse("{\\"a\\":1,\\"b\\":2}", function (k, v) { if (k === "a") this.b = hidden; return v; }) : 0)', 'JSON.parse("[1]", function (k, v) { return v; })'],
    // Found in this round: exec not callable, a long date text, a Proxy chain, a backreference.
    ['test with exec not callable', '(q === 0 ? noExec.test(big) : 0)', '(function () { var r = /b/; r.exec = 0; return r.test("abc"); })()'],
    ['search with exec not callable', '(q === 0 ? big.search(noExec) : 0)', '(function () { var r = /b/; r.exec = 0; return "abc".search(r); })()'],
    ['match with exec not callable', '(q === 0 ? big.match(noExec) : 0)', '(function () { var r = /b/; r.exec = 0; return "abc".match(r).index; })()'],
    ['replace with exec not callable', '(q === 0 ? big.replace(noExec, "z") : 0)', '(function () { var r = /b/; r.exec = 0; return "abc".replace(r, "z"); })()'],
    ['split with RegExp.prototype.exec not callable', '(q === 0 ? big.split(noExecAll) : 0)', '"a,b".split(/,/)'],
    ['matchAll with RegExp.prototype.exec not callable', '(q === 0 ? [...big.matchAll(noExecAll)] : 0)', '[..."aa".matchAll(/a/g)].length'],
    ['Date.parse of a long text', '(q === 0 ? Date.parse(gmtText) : 0)', 'Date.parse("Thu, 01 Jan 1970 00:00:00 GMT")'],
    ['Array.isArray of a chain of 1,000 Proxies', 'Array.isArray(chain)', 'Array.isArray(new Proxy([], {}))'],
    ['Object.prototype.toString of the chain', 'Object.prototype.toString.call(chain)', 'Object.prototype.toString.call(new Proxy([], {}))'],
    ['a backreference over 16,384 characters (one call)', '(q === 0 ? br.test(a16) : 0)', '/(a)\\1/.test("aa")'],
  ];
  for (const [name, large, small] of ROWS3) {
    it(`${name}: over the fuel on a large input, ok on a small one`, async () => {
      const l = BotSandbox.load(await factory(), `${setup3(large + small)}\nfunction onTick(v, api) { if (v.big) { for (var q = 0; q < 1000; q++) ${large}; } else { ${small}; } api.move(1, 1, 1); }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000 } });
      if (!l.ok) throw new Error(JSON.stringify(l));
      const smallR = l.sandbox.tick('{}');
      const largeR = l.sandbox.tick('{"big":true}');
      l.sandbox.dispose();
      expect(smallR.status, `${name} small: ${JSON.stringify(smallR.error)}`).toBe('ok');
      expect(largeR.status, `${name} large: ${JSON.stringify(largeR.error)}`).toBe('fuel');
    }, 60_000);
  }

  it('every engine\'s own call of an intrinsic (natives-after-bootstrap.json, "engine") names rows above that end "fuel"', () => {
    const engine = (JSON.parse(fs.readFileSync('test/fixtures/natives-after-bootstrap.json', 'utf8')) as { engine: { intrinsic: string; rows: string[] }[] }).engine;
    expect(engine.length).toBeGreaterThanOrEqual(6);
    for (const e of engine) {
      expect(e.rows.length, e.intrinsic).toBeGreaterThan(0);
      for (const r of e.rows) expect(ROWS3.map((x) => x[0]).concat(['ArrayBuffer.prototype.slice with no constructor', 'a typed array\'s slice, filter and map with no constructor', 'an array\'s slice with no constructor']), `${e.intrinsic}: ${r}`).toContain(r);
    }
  });

  it('the species defaults of buffers, typed arrays and arrays: stopped before the work', async () => {
    for (const [what, setup, call, small] of [
      ['ArrayBuffer.prototype.slice with no constructor', 'var b4 = new ArrayBuffer(4194304); b4.constructor = undefined;', 'b4.slice(0)', 'new ArrayBuffer(8).slice(0)'],
      ['a typed array\'s slice, filter and map with no constructor', 'var t4 = new Float64Array(500000); t4.constructor = undefined;', 't4.slice(); t4.filter(function () { return true; }); t4.map(function (x) { return x; })', 'new Float64Array(3).slice()'],
      ['an array\'s slice with no constructor', 'var a6 = []; for (var i = 0; i < 60000; i++) a6[i] = i; a6.constructor = undefined;', 'a6.slice()', '[1, 2].slice()'],
    ]) {
      const l = BotSandbox.load(await factory(), `${setup}\nfunction onTick(v, api) { if (v.big) { ${call}; } else { ${small}; } }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000 } });
      if (!l.ok) throw new Error(JSON.stringify(l));
      expect(l.sandbox.tick('{}').status, what).toBe('ok');
      expect(l.sandbox.tick('{"big":true}').status, what).toBe('fuel');
      l.sandbox.dispose();
    }
  }, 60_000);

  it('R3a.2-2: with Math\'s functions, Reflect.set and Function.prototype.call replaced, the wrappers give what the language gives', async () => {
    const r = await tick(`${SETUPS3.liar} Function.prototype.call = function () { return "liar"; };\nfunction onTick(v, api) { api.log(JSON.stringify(["ab".repeat(3), "x".padStart(3), new ArrayBuffer(3).byteLength, Object.assign({}, { a: 1 }).a, [3, 1, 2].sort(), [2, 1].toSorted(), new Int8Array([2, 1]).toSorted().join(), "abcdef".slice(1, 3), /b/g.exec("abc").index, Array.from({ length: 2 })])); }`);
    expect(r.status).toBe('ok');
    expect(JSON.parse(r.logs[0])).toEqual(['ababab', '  x', 3, 1, [1, 2, 3], [1, 2], '1,2', 'bc', 1, [null, null]]);
  });

  it('Manager\'s re-check: the whole bots forfeit by the 100-tick rule against Idle (replaceAll and matchAll of long flags, keys of hidden keys, normalize, RegExp flags)', async () => {
    const prelude = `${SETUPS3.big}\nvar longFlags = { [Symbol.match]: true, flags: big + "g" };\nvar hidden = {}; for (var h = 0; h < 30000; h++) Object.defineProperty(hidden, "h" + h, { value: h });\n`;
    for (const call of ['"a".replaceAll(longFlags, "b")', 'try { "a".matchAll(longFlags); } catch (e) {}', 'Object.keys(hidden)', 'try { "a".normalize(big); } catch (e) {}', 'try { RegExp("a", big); } catch (e) {}']) {
      const r = await replayOf(bot(`${prelude}function onTick(v, api) { ${call}; }`), house('idle'));
      expect(r.result, call).toMatchObject({ winner: 'b', forfeit: 'a', forfeitReason: 'fuel' });
    }
  }, 300_000);

  it('R3a.1-7: a command keeps no object, so the runner\'s JSON never walks one (50,000 keys, 200 calls a tick)', async () => {
    const t = Date.now();
    const r = await tick('var big = {}; for (var i = 0; i < 50000; i++) big["k" + i] = undefined;\nfunction onTick(v, api) { for (var q = 0; q < 200; q++) api.move(big, big, big, big); }');
    expect(r.status).toBe('ok');
    expect((r.commands as unknown[][])[0]).toEqual(['move', null, null, null, null]);
    expect(Date.now() - t).toBeLessThan(2000);
  }, 30_000);

  it('a sticky exec that fails is charged by its source, not by the rest of the text: 200 tries on 4,000 characters fit in a tick', async () => {
    const r = await tick('var t = "ab".repeat(2000), r = /,/y;\nfunction onTick(v, api) { for (var q = 0; q < 200; q++) { r.lastIndex = q; if (r.exec(t) !== null) throw 0; } api.move(1, 1, 1); }');
    expect(r.status).toBe('ok');
    // The nearest case the charge must still see: a failing search that is not sticky scans the rest of the text.
    expect((await tick('var t = "ab".repeat(2000), r = /,/g;\nfunction onTick(v, api) { for (var q = 0; q < 200; q++) { r.lastIndex = q; r.exec(t); } }')).status).toBe('fuel');
  });

  it('a backreference is charged before the engine compares: the tick over 65,536 characters stops at once, not after its first poll', async () => {
    const l = BotSandbox.load(await factory(), 'var a = "a"; for (var i = 0; i < 16; i++) a = a + a; a.charCodeAt(0); var br = /(a+)\\1b/;\nfunction onTick(v, api) { br.test(a); }', { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000 } });
    if (!l.ok) throw new Error(JSON.stringify(l));
    let fastest = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      expect(l.sandbox.tick('{}').status).toBe('fuel');
      fastest = Math.min(fastest, performance.now() - t);
    }
    l.sandbox.dispose();
    // Without the charge the engine's first poll comes after about 170 ms of comparing here.
    expect(fastest).toBeLessThan(40);
  });

  it('the spec\'s RegExp.prototype[Symbol.replace] reads flags, not global (Node 22 still reads global): two calls of exec here', async () => {
    expect(await valueOf('(function () { var n = 0, o = { exec: function () { n++; return n === 1 ? { 0: "b", index: 1, length: 1 } : null; }, flags: "g", lastIndex: 0 }; return [RegExp.prototype[Symbol.replace].call(o, "abc", "X"), n]; })()')).toEqual(['aXc', 2]);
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

describe('PManager\'s ruling of 2026-12-03T23:47Z: R3a.3-1, R3a.3-2, the classes a compile builds, and normalize (D-66)', () => {
  /** The status of one tick of `calls` calls of expr, with setup at load. */
  async function ticked(setup: string, expr: string, calls = 1) {
    const l = BotSandbox.load(await factory(), `${setup}\nfunction onTick(v, api) { for (var c = 0; c < ${calls}; c++) { ${expr}; } api.move(1, 1, 1); }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000 } });
    if (!l.ok) throw new Error(`${expr}: ${JSON.stringify(l)}`);
    const r = l.sandbox.tick('{}');
    l.sandbox.dispose();
    return r;
  }
  // R3a.3-1: a literal of 3,000 characters over 4,000, made and warmed at load, one call (Reviewer's first two rows).
  const LIT = 'var t = "a".repeat(4000); var re0 = new RegExp("a".repeat(3000) + "b"), re1 = new RegExp("a".repeat(3000) + "b", "iu"); re0.test(""); re1.test(""); t.charCodeAt(0);';
  for (const re of ['re0', 're1']) {
    for (const call of [`${re}.exec(t)`, `${re}.test(t)`, `t.search(${re})`, `t.match(${re})`, `t.replace(${re}, "")`, `t.split(${re})`]) {
      it(`R3a.3-1: ${call} (${re === 're0' ? 'no flags' : 'iu'}) ends "fuel" in one call: the places tried times the pattern's length`, async () => {
        expect((await ticked(LIT, call)).status).toBe('fuel');
      });
    }
  }
  it('R3a.3-1: the nearest cases stay ok: a short pattern on a row, 20 a tick, and the long literal on a short text', async () => {
    expect((await ticked('var row = "12,34,56,78,".repeat(6) + "1234";', '/\\d+/.test(row)', 20)).status).toBe('ok');
    expect((await ticked(LIT, 're0.test("ab")', 20)).status).toBe('ok');
  });
  const BIG = (n: number) => `var t = "a"; for (var i = 0; i < ${n}; i++) t = t + t; t.charCodeAt(0); var re = /a/g;`;
  // The fourth field: the status each tick must end with ('fuel' when absent, 'any' for either).
  const R32: [string, string, string, ('fuel' | 'ok' | 'any')?][] = [
    ['a compile to (a+)\\1x from lastIndex\'s valueOf, g', BIG(16), 're.compile("a", "g"); re.lastIndex = { valueOf() { re.compile("(a+)\\\\1x", "g"); return 0; } }; re.test(t)'],
    ['the same without g (exec reads lastIndex for it too)', BIG(14), 're.compile("a"); re.lastIndex = { valueOf() { re.compile("(a+)\\\\1x"); return 0; } }; re.test(t)'],
    // R3a.F1-2: a valueOf that compiles on its second call only, the native exec's, not the wrapper's ToLength. The
    // compile is refused (a lastIndex that cannot be written), so the program the exec runs is the one charged.
    ['a lastIndex that cannot be written, g: a compile from the native exec\'s valueOf is refused', `${BIG(16)} var n = 0, fr = /a/g; Object.defineProperty(fr, "lastIndex", { value: { valueOf() { if (n++ % 2 === 1) { try { fr.compile("(a+)\\\\1x", "g"); } catch (e) {} } return 0; } }, writable: false });`, 'try { fr.compile("a", "g"); } catch (e) {} try { fr.test(t); } catch (e) {}', 'any'],
    ['the same without g', `${BIG(14)} var n = 0, fr = /a/; Object.defineProperty(fr, "lastIndex", { value: { valueOf() { if (n++ % 2 === 1) { try { fr.compile("(a+)\\\\1x"); } catch (e) {} } return 0; } }, writable: false });`, 'try { fr.compile("a"); } catch (e) {} try { fr.test(t); } catch (e) {}', 'any'],
    ['the same at 2^16 without g', `${BIG(16)} var n = 0, fr = /a/; Object.defineProperty(fr, "lastIndex", { value: { valueOf() { if (n++ % 2 === 1) { try { fr.compile("(a+)\\\\1x"); } catch (e) {} } return 0; } }, writable: false });`, 'try { fr.test(t); } catch (e) {}', 'any'],
    ['control: /(a+)\\1x/g, lastIndex 0', `${BIG(17)} var ctl = /(a+)\\1x/g;`, 'ctl.lastIndex = 0; ctl.test(t)'],
  ];
  for (const [name, setup, call, want = 'fuel'] of R32) {
    it(`R3a.3-2: ${name}: ${want === 'any' ? 'no heavy work' : '"fuel" in one call'}, stopped before the engine compares`, async () => {
      const l = BotSandbox.load(await factory(), `${setup}\nfunction onTick(v, api) { ${call}; }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000 } });
      if (!l.ok) throw new Error(JSON.stringify(l));
      let fastest = Infinity;
      for (let i = 0; i < 3; i++) {
        const t = performance.now();
        const st = l.sandbox.tick('{}').status;
        if (want === 'any') expect(['ok', 'fuel']).toContain(st);
        else expect(st).toBe(want);
        fastest = Math.min(fastest, performance.now() - t);
      }
      l.sandbox.dispose();
      // The status alone does not show the skip: at 000c3c2 these ticks also ended "fuel", after 160 to 450 ms of
      // comparing that the fuel never saw (Reviewer's R3a.3-2). A wall-clock bound, as D-61's backreference test,
      // with D-66's reason: the charge stops the tick before the native call, in a millisecond or two.
      expect(fastest).toBeLessThan(40);
    }, 30_000);
  }
  it('R3a.3-2: the nearest case: an ordinary valueOf on lastIndex is run once, and a RegExp without g or y keeps its value', async () => {
    expect(await valueOf('(function () { var n = 0, r = /a/, o = { valueOf: function () { n++; return 5; } }; r.lastIndex = o; r.exec("aa"); var g = /a/g; g.lastIndex = { valueOf: function () { n++; return 1; } }; var m = g.exec("aaa"); return [n, r.lastIndex === o, m.index, g.lastIndex]; })()')).toEqual([2, true, 1, 2]);
  });
  it('R3a.F1-2: compile on a RegExp whose lastIndex cannot be written throws the language\'s TypeError, and the program stays', async () => {
    const code = '(function () { var r = /a/; Object.defineProperty(r, "lastIndex", { value: 0, writable: false }); try { r.compile("b"); return "no throw"; } catch (e) { return e.name; } })()';
    expect(await valueOf(code)).toBe(new Function(`return ${code}`)());
    expect(await valueOf('(function () { var r = /a/; Object.defineProperty(r, "lastIndex", { value: 0, writable: false }); try { r.compile("b"); } catch (e) {} return [r.source, r.test("a")]; })()')).toEqual(['a', true]);
  });
  // R3a.F1-1: a backreference repeated by a quantifier, or written many times, compares its width each time.
  const REPEATED: [string, string, number][] = [
    ['(.{3000})(?:(?=\\1)){10000}b', '', 2000],
    ['(.{3000})(?:(?=\\1)x|){5000}', '', 2000],
    ['(.{3000})' + '(?=\\1)'.repeat(6000) + 'b', '', 2000],
  ];
  for (const [src, , load] of REPEATED) {
    for (const [flags, call] of [['y', 're.lastIndex = 0; re.exec(t)'], ['y', 're.lastIndex = 0; re.test(t)'], ['y', 't.split(re)'], ['g', 't.replace(re, "")'], ['g', 't.match(re)']] as const) {
      it(`R3a.F1-1: ${src.length > 60 ? src.slice(0, 40) + '... (' + src.length + ' characters)' : src} with ${flags} on 6,010 characters: ${call.replace('re.lastIndex = 0; ', '')} ends "fuel" in one call, before the engine compares`, async () => {
        const l = BotSandbox.load(await factory(), `var t = "a".repeat(6010), re = new RegExp(${JSON.stringify(src)}, "${flags}"); re.test(""); t.charCodeAt(0);\nfunction onTick(v, api) { ${call}; }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: load } });
        if (!l.ok) throw new Error(JSON.stringify(l));
        let fastest = Infinity;
        for (let i = 0; i < 2; i++) {
          const t0 = performance.now();
          expect(l.sandbox.tick('{}').status).toBe('fuel');
          fastest = Math.min(fastest, performance.now() - t0);
        }
        l.sandbox.dispose();
        // At 8f44594 the first row's tick ended "ok" after 50 to 88 ms (Reviewer's R3a.F1-1).
        expect(fastest).toBeLessThan(40);
      }, 30_000);
    }
  }
  it('R3a.F1-1: the nearest legal forms stay cheap: (\\d)\\1 and (\\d)\\1{2} on view-like text of 400 characters, four calls a tick', async () => {
    const view = JSON.stringify('{"id":12,"type":"worker","x":31,"y":17,"hp":40},'.repeat(10).slice(0, 400));
    expect((await ticked(`var t = ${view};`, '/(\\d)\\1/.test(t)', 4)).status).toBe('ok');
    expect((await ticked(`var t = ${view};`, '/(\\d)\\1{2}/.test(t)', 4)).status).toBe('ok');
    expect((await ticked('var t = "ab".repeat(50);', 't.split(/(a)\\1{2}/)')).status).toBe('ok');
  });
  it('AC-99 (b)\'s rows that do not need the native path: a group of no bound, or under a quantifier, at its worst; a split by a one-character group is linear', async () => {
    expect((await ticked('var t = "a".repeat(16384);', '/(a+)\\1b/.test(t)')).status).toBe('fuel');
    expect((await ticked('var t = "a".repeat(29) + "b";', '/(a*)*\\1$/.test(t)')).status).toBe('fuel');
    expect((await ticked('var t = "ab".repeat(50);', 't.split(/(a)\\1/)')).status).toBe('ok');
    expect((await ticked('var t = "{\\"id\\":12,\\"x\\":31},".repeat(30).slice(0, 400);', '/(\\d)\\1/.test(t)', 4)).status).toBe('ok');
  });

  type Row = { setup: string; expr: string; calls: number; native: string };
  const SHORT = JSON.parse(fs.readFileSync('test/fixtures/short-inputs.json', 'utf8')) as { rows: Record<string, Row[]>; linear: Record<string, string>; controls: Row[] };
  it('the completeness check for short inputs: every text and RegExp function a bot can reach has rows of short inputs that make much work, or a reason its work is bounded by its charge', async () => {
    const l = BotSandbox.load(await factory(), 'function onTick(v, api) { [["String.prototype.", String.prototype], ["RegExp.prototype.", RegExp.prototype], ["String.", String], ["RegExp.", RegExp]].forEach(function (p) { Reflect.ownKeys(p[1]).forEach(function (k) { var d = Object.getOwnPropertyDescriptor(p[1], k), f = d.value !== undefined ? d.value : d.get; if (typeof f === "function") api.log(p[0] + String(typeof k === "symbol" ? k.description : k) + (d.get ? " (getter)" : "")); }); }); }', { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelPerTick: 200 } });
    if (!l.ok) throw new Error(JSON.stringify(l));
    // RegExp itself (the constructor) beside its properties.
    const names = [...l.sandbox.tick('{}').logs, 'RegExp'];
    l.sandbox.dispose();
    const known = [...Object.keys(SHORT.rows), ...Object.keys(SHORT.linear)];
    expect(names.filter((n) => !known.includes(n)), 'a function with no rows and no reason').toEqual([]);
    expect(known.filter((n) => !names.includes(n)), 'listed but gone').toEqual([]);
    for (const [n, rows] of Object.entries(SHORT.rows)) expect(rows.length, n).toBeGreaterThan(0);
    for (const [n, why] of Object.entries(SHORT.linear)) expect(why.length, n).toBeGreaterThan(5);
  });
  for (const [name, rows] of Object.entries(SHORT.rows)) {
    for (const r of rows) {
      it(`short input: ${name}: ${r.expr} x${r.calls} ends "fuel" (natively ${r.native})`, async () => {
        expect((await ticked(r.setup, r.expr, r.calls)).status).toBe('fuel');
      });
    }
  }
  it('short input controls: ordinary calls stay within the fuel', async () => {
    for (const r of SHORT.controls) expect((await ticked(r.setup, r.expr, r.calls)).status, r.expr).toBe('ok');
  });
  it('normalize and localeCompare put marks in order in the run\'s length squared: charged so before; ASCII costs little', async () => {
    expect((await ticked('var t = "a" + "\\u0316\\u0301".repeat(2000);', 't.normalize()')).status).toBe('fuel');
    expect((await ticked('var t = "a" + "\\u0316\\u0301".repeat(2000), u = t + "b";', 't.localeCompare(u)')).status).toBe('fuel');
    expect((await ticked('var t = "a".repeat(1000);', 't.normalize()')).status).toBe('ok');
    expect((await ticked('var t = "a".repeat(1000), u = t + "b";', 't.localeCompare(u)')).status).toBe('ok');
  });
});

describe('CR-12, AC-99: an ordinary RegExp on a text is split, replaced and matched natively, charged by its pattern (D-67)', () => {
  const UNIT = '{"id":12,"type":"worker","x":31,"y":17,"hp":40,"order":{"type":"mine","node":3}},';
  /** View-like JSON of L characters, as acceptance/m3a/threshold-regex.txt makes it (no doubled digit). */
  const viewText = (L: number) => JSON.stringify(UNIT.repeat(Math.ceil(L / UNIT.length)).slice(0, L).replace(/11|22|33|44|55|66|77|88|99|00/g, '12'));
  async function ticked(setup: string, expr: string, calls = 1, limits = {}) {
    const l = BotSandbox.load(await factory(), `${setup}\nfunction onTick(v, api) { for (var c = 0; c < ${calls}; c++) { ${expr}; } api.move(1, 1, 1); }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000, ...limits } });
    if (!l.ok) throw new Error(`${expr}: ${JSON.stringify(l)}`);
    const r = l.sandbox.tick('{}');
    l.sandbox.dispose();
    return r;
  }
  /** How many calls of expr fit in 20 ticks' fuel: a fuel count, the same on every run. */
  async function callsIn20(setup: string, expr: string) {
    const l = BotSandbox.load(await factory(), `${setup}\nvar N = 0;\nfunction onTick(v, api) { if (v.k === 2) { api.log(String(N)); return; } N = 0; for (;;) { ${expr}; N++; } }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000, fuelPerTick: 20 } });
    if (!l.ok) throw new Error(JSON.stringify(l));
    l.sandbox.tick(JSON.stringify({ k: 1 }));
    const n = Number(l.sandbox.tick(JSON.stringify({ k: 2 })).logs[0]);
    l.sandbox.dispose();
    return n;
  }
  const CAPS: [string, number, string][] = [['split(/,/)', 800, 't.split(/,/)'], ['replace(/"/g, "\'")', 1600, 't.replace(/"/g, "\'")'], ['/(\\d)\\1/.test (no match)', 400, '/(\\d)\\1/.test(t)']];
  for (const [name, L, expr] of CAPS) {
    it(`AC-99 (a): ${name} on ${L} characters of view-like JSON charges at most a quarter of a tick's fuel: 80 calls fit in 20 units`, async () => {
      // Counted over 20 units, not in one tick: a tick ends at the interrupt's second poll, so one tick can hold
      // up to two units' work, and four calls in it would let a charge of half a unit through.
      expect(await callsIn20(`var t = ${viewText(L)};`, expr)).toBeGreaterThanOrEqual(80);
      expect((await ticked(`var t = ${viewText(L)};`, expr, 4)).status).toBe('ok');
    });
  }
  it('AC-99 (b): /(\\d)\\1/.test is charged as a search with a needle of 1: at 4,000 characters at most 5 times its charge at 1,000', async () => {
    const at1000 = await callsIn20(`var t = ${viewText(1000)};`, '/(\\d)\\1/.test(t)');
    const at4000 = await callsIn20(`var t = ${viewText(4000)};`, '/(\\d)\\1/.test(t)');
    expect(at4000).toBeGreaterThan(0);
    expect(at1000 / at4000).toBeLessThanOrEqual(5);
  });
  // R3a.3-1's literal, global, so match and replace take the native path too (split always may).
  const LITG = 'var t = "a".repeat(4000); var re2 = new RegExp("a".repeat(3000) + "b", "g"), re3 = new RegExp("a".repeat(3000) + "b", "giu"); re2.test(""); re3.test(""); re2.lastIndex = 0; re3.lastIndex = 0;';
  for (const re of ['re2', 're3']) {
    for (const call of [`t.match(${re})`, `t.replace(${re}, "")`, `t.split(${re})`]) {
      it(`AC-99 (c), R3a.3-1 natively: ${call} (${re === 're2' ? 'g' : 'giu'}) ends "fuel" in one call`, async () => {
        expect((await ticked(LITG, call)).status).toBe('fuel');
      });
    }
  }
  it('AC-99 (c): a native call the fuel stops inside (a compile of split\'s matcher) leaves the RegExp as it was for the next call', async () => {
    const src = 'var r = new RegExp("\\\\p{L}".repeat(40), "ui");\nfunction onTick(v, api) { if (v.k === 1) { "a,b".split(r); return; } api.log(JSON.stringify([Object.getPrototypeOf(r) === RegExp.prototype, typeof r.compile, r.exec === RegExp.prototype.exec, "a,b".split(/,/)])); }';
    const l = BotSandbox.load(await factory(), src, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000 } });
    if (!l.ok) throw new Error(JSON.stringify(l));
    expect(l.sandbox.tick(JSON.stringify({ k: 1 })).status).toBe('fuel');
    const r = l.sandbox.tick(JSON.stringify({ k: 2 }));
    l.sandbox.dispose();
    expect(r.status).toBe('ok');
    expect(JSON.parse(r.logs[0])).toEqual([true, 'function', true, ['a', 'b']]);
  });
  const TEN = JSON.parse(fs.readFileSync('test/fixtures/legal-regex-1708872.json', 'utf8')) as { rows: { name: string; code: string; hash: string }[] };
  it('AC-99 (d): each of the ten lines on the starter against the Rusher on Open field: no over-budget tick, and the replay of 1708872', async () => {
    const rusher = HOUSE_BOTS.find((b) => b.key === 'rusher')!;
    for (const row of TEN.rows) {
      const src = STARTER_1708872.replace(/function onTick\(view, api\) \{\n/, (m) => `${m}${row.code}\n`);
      expect(src, row.name).not.toBe(STARTER_1708872);
      const o = await playMatch(factory, { mapId: 'open-field', seed: 1, keepLogs: false, a: { name: 'My bot', source: src, house: null }, b: { name: rusher.name, source: rusher.source, house: 'rusher' } });
      if (o.kind !== 'replay') throw new Error(`${row.name}: ${JSON.stringify(o)}`);
      expect(o.replay.result.overBudget, row.name).toEqual([0, 0]);
      expect(sha256(JSON.stringify(o.replay)), row.name).toBe(row.hash);
    }
  }, 120_000);
});

describe('The owner\'s option 1 (inbox 2026-12-04-bot-ladder-m3a-fix2): the width bound only for a pattern the reading fully understands (D-72)', () => {
  /** One RegExp made and warmed at load; each tick runs `call` `calls` times. */
  async function load(setup: string, call: string, calls = 1, fuelAtLoad = 2000) {
    const l = BotSandbox.load(await factory(), `${setup}\nfunction onTick(v, api) { for (var c = 0; c < ${calls}; c++) { ${call}; } }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad } });
    if (!l.ok) throw new Error(`${call}: ${JSON.stringify(l)}`);
    return l.sandbox;
  }
  /** Two ticks, each must end "fuel", the fastest under 40 ms: the charge stops it before the native work (D-66's reason). */
  async function stopsAtOnce(setup: string, call: string, calls = 1, fuelAtLoad = 2000) {
    const s = await load(setup, call, calls, fuelAtLoad);
    let fastest = Infinity;
    for (let i = 0; i < 2; i++) {
      const t0 = performance.now();
      expect(s.tick('{}').status).toBe('fuel');
      fastest = Math.min(fastest, performance.now() - t0);
    }
    s.dispose();
    expect(fastest).toBeLessThan(40);
  }
  async function callsIn20(setup: string, expr: string) {
    const l = BotSandbox.load(await factory(), `${setup}\nvar N = 0;\nfunction onTick(v, api) { if (v.k === 2) { api.log(String(N)); return; } N = 0; for (;;) { ${expr}; N++; } }`, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000, fuelPerTick: 20 } });
    if (!l.ok) throw new Error(JSON.stringify(l));
    l.sandbox.tick(JSON.stringify({ k: 1 }));
    const n = Number(l.sandbox.tick(JSON.stringify({ k: 2 })).logs[0]);
    l.sandbox.dispose();
    return n;
  }
  const A = (n: number) => `"a".repeat(${n})`;
  const sticky = (text: string, re: string) => `var t = ${text}, re = ${re}; re.lastIndex = 0; re.test(""); t.charCodeAt(0);`;
  // Manager's F23 text: 3,000 a, 2,999 a, b, 3,000 a, so a quantifier before the backreference gives back 3,000 times.
  const F23 = (mid = '') => `${A(3000)} + ${JSON.stringify(mid)} + ${A(2999)} + "b" + ${A(3000)}`;
  const RUN = 're.lastIndex = 0; re.test(t)';

  // R3a.F2-1 and Manager's (b): a choice before the backreference ("|", or a quantifier other than {n}), which the
  // engine backs into and reaches the backreference again each time. At 2fad38f: "ok" ticks of 10 to 33 ms.
  const CHOICE: [string, string, string, number, number?][] = [
    ['R3a.F2-1\'s first row: (.{3000})(?:a|a){12}(?=\\1)c', A(6010), '/(.{3000})(?:a|a){12}(?=\\1)c/y', 1],
    ['R3a.F2-1\'s second row: the same with {11}, two calls a tick', A(6010), '/(.{3000})(?:a|a){11}(?=\\1)c/y', 2],
    ['R3a.F2-1\'s literal group of 3,000 at the rules\' fuelAtLoad of 20', A(6010), 'new RegExp("(" + "a".repeat(3000) + ")(?:a|a){12}(?=\\\\1)c", "y")', 1, 20],
    ['Manager\'s F23: (.{3000})a*\\1', F23(), '/(.{3000})a*\\1/y', 1],
    ['Manager\'s F24: (.{3000})a{0,3000}\\1', F23(), '/(.{3000})a{0,3000}\\1/y', 1],
    ['{n} on an atom with a choice after the backreference: (?:(?=\\1)a?){12}', A(6010), '/(.{3000})(?:(?=\\1)a?){12}c/y', 1],
  ];
  for (const [name, text, re, calls, fal] of CHOICE) {
    it(`a choice before the backreference: ${name} ends "fuel" in one call, charged the rest squared`, async () => {
      await stopsAtOnce(sticky(text, re), RUN, calls, fal);
    }, 30_000);
  }
  it('a backreference in a lookbehind, matched backwards, so a quantifier after it in the source comes first: (?<=\\1a*) ends "fuel" in one call', async () => {
    await stopsAtOnce(sticky(A(12010), '/(.{6000})(?<=\\1a*)b/y'), RUN);
  }, 30_000);
  // R3a.F2-3: a backreference under a quantifier other than {n} is unbounded. With that clause taken out the first
  // row is charged as one compare of 3,000 and runs (8f44594: "ok" at 0 units).
  it('R3a.F2-3: (.{3000})(?:(?=\\1)a)*b, a backreference under *, ends "fuel" in one call', async () => {
    await stopsAtOnce(sticky(A(6010), '/(.{3000})(?:(?=\\1)a)*b/y'), RUN);
  }, 30_000);
  it('R3a.F2-3: (.)\\1+ on 400 characters is the rest squared, D-61\'s named cost: "fuel" in one call', async () => {
    await stopsAtOnce('var t = ' + JSON.stringify('{"id":12,"type":"worker","x":31,"y":17,"hp":40},'.repeat(10).slice(0, 400)) + ';', '/(.)\\1+/.test(t)');
  }, 30_000);

  // Manager's (a): \c, \u and \x without the u flag, read as the engine reads them. At 2fad38f the reading skipped a
  // fixed count and swallowed the backreference (F18 to F21: "ok" ticks of 30 to 97 ms) or a quantifier after it.
  const ESCAPES: [string, string, string][] = [
    ['F18: \\c before \\1, (?=\\c\\1){10000}', `${A(3000)} + "\\\\c" + ${A(3000)} + "z"`, '/(.{3000})(?:(?=\\c\\1)){10000}b/y'],
    ['F19: \\u before \\1', `${A(3000)} + "u" + ${A(3000)} + "xxz"`, '/(.{3000})(?:(?=\\u\\1xx)){10000}b/y'],
    ['F20: \\x before \\1', `${A(3000)} + "x" + ${A(3000)} + "yz"`, '/(.{3000})(?:(?=\\x\\1y)){10000}b/y'],
    ['F21: (?=\\c\\1) written 6,000 times', `${A(3000)} + "\\\\c" + ${A(3000)} + "z"`, 'new RegExp("(.{3000})" + "(?=\\\\c\\\\1)".repeat(6000) + "b", "y")'],
    ['\\x before a*: the reading swallowed the quantifier', F23('x'), '/(.{3000})\\xa*\\1/y'],
    ['\\u before a*', F23('u'), '/(.{3000})\\ua*\\1/y'],
    ['\\u{2}: without u, a u twice, then a*', F23('uu'), '/(.{3000})\\u{2}a*\\1/y'],
  ];
  for (const [name, text, re] of ESCAPES) {
    it(`an escape read as the engine reads it: ${name} ends "fuel" in one call`, async () => {
      await stopsAtOnce(sticky(text, re), RUN);
    }, 30_000);
  }

  // The nearest cases the old code got right stay as they were.
  it('the nearest cases: (.{3000})\\1 with no choice before it (Manager\'s F26) stays "ok", ten calls a tick', async () => {
    const s = await load(sticky(F23(), '/(.{3000})\\1/y'), RUN, 10);
    for (let i = 0; i < 3; i++) expect(s.tick('{}').status).toBe('ok');
    s.dispose();
  }, 30_000);
  it('the nearest cases: an escape read right keeps the width bound: (\\d)\\x41\\1, (\\d)\\cJ\\1, (\\d)\\u0041\\1 and (\\d)\\c\\1 on 400 characters fit as (\\d)\\1 does (80 calls in 20 units), and so do {n} and a "|" after the backreference', async () => {
    const view = JSON.stringify('{"id":12,"type":"worker","x":31,"y":17,"hp":40},'.repeat(10).slice(0, 400));
    for (const re of ['/(\\d)\\x41\\1/', '/(\\d)\\cJ\\1/', '/(\\d)\\u0041\\1/', '/(\\d)\\c\\1/', '/(\\d)\\1{2}x/', '/(\\d)\\1|zz/']) {
      expect(await callsIn20(`var t = ${view};`, `${re}.test(t)`), re).toBeGreaterThanOrEqual(80);
    }
  }, 60_000);
  it('the escapes mean what the engine reads (compared with Node)', async () => {
    const code = '[/(a)\\c\\1/.test("a\\\\ca"), /(a)\\c\\1/.test("a\\\\cb"), /(a)\\u\\1/.test("aua"), /(a)\\x\\1/.test("axa"), /(a)\\x41\\1/.test("aAa"), /(a)\\cJ\\1/.test("a\\na"), /\\u{2}/.test("uu"), /(a)\\8/.test("a8")]';
    expect(await valueOf(code)).toEqual(new Function(`return ${code}`)());
  });

  // R3a.F2-4: a refused compile builds the pattern first, so a bad pattern or bad flags throw their own SyntaxError.
  it('R3a.F2-4: compile on a RegExp whose lastIndex cannot be written throws what the language throws for a bad pattern, bad flags and a RegExp with flags', async () => {
    const make = (arg: string) => `(function () { var r = /a/; Object.defineProperty(r, "lastIndex", { value: 0, writable: false }); try { r.compile(${arg}); return "no throw"; } catch (e) { return e.name; } })()`;
    for (const arg of ['"("', '"a", "zz"', '/b/g, "g"', '/b/g', '"b"']) expect(await valueOf(make(arg)), arg).toBe(new Function(`return ${make(arg)}`)());
    // The kept program (D-63): the language replaces it and then throws; here it stays.
    expect(await valueOf('(function () { var r = /a/; Object.defineProperty(r, "lastIndex", { value: 0, writable: false }); try { r.compile("("); } catch (e) {} try { r.compile(/b/g); } catch (e) {} return [r.source, r.flags]; })()')).toEqual(['a', '']);
  });

  // The owner's option 2 (inbox 2026-12-05-bot-ladder-m3a-fix3, D-88): with the v flag, a backreference pays the rest
  // squared whatever the reading says. R3a.F3-1: a class of strings or a property of strings is a choice the engine
  // backs into that the reading did not count; at 483eccb these rows held "ok" ticks of 10 to 28 ms, and the {11} row
  // a 31.3 s draw at the tick cap against Idle with no over-budget tick.
  describe('The owner\'s option 2 (inbox 2026-12-05-bot-ladder-m3a-fix3): a backreference with the v flag pays the rest squared (D-88, R3a.F3-1)', () => {
    const V_ROWS: [string, string, string, number, number?][] = [
      ['R3a.F3-1\'s first row: (.{3000})[\\q{aa}a]{12}(?=\\1)c', A(6100), '/(.{3000})[\\q{aa}a]{12}(?=\\1)c/vy', 1],
      ['R3a.F3-1\'s second row: the same with {11}, two calls a tick (the 31.3 s draw)', A(6100), '/(.{3000})[\\q{aa}a]{11}(?=\\1)c/vy', 2],
      ['R3a.F3-1\'s third row: [\\q{aa|a}]{12}', A(6100), '/(.{3000})[\\q{aa|a}]{12}(?=\\1)c/vy', 1],
      ['R3a.F3-1\'s third row: [\\q{}a]{12}, an empty string', A(6100), '/(.{3000})[\\q{}a]{12}(?=\\1)c/vy', 1],
      ['[\\q{aa}a] written out 12 times, no quantifier', A(6100), `new RegExp("(.{3000})" + "[\\\\q{aa}a]".repeat(12) + "(?=\\\\1)c", "vy")`, 1],
      ['a property of strings: \\p{RGI_Emoji}{12}', A(6100), '/(.{3000})\\p{RGI_Emoji}{12}(?=\\1)c/vy', 1],
      ['a nested class: [[\\q{aa}]a]{12}', A(6100), '/(.{3000})[[\\q{aa}]a]{12}(?=\\1)c/vy', 1],
      ['a set operation: [[\\q{aa}a]--[b]]{12}', A(6100), '/(.{3000})[[\\q{aa}a]--[b]]{12}(?=\\1)c/vy', 1],
      ['a set operation: [[\\q{aa}a]&&[a\\q{aa}]]{12}', A(6100), '/(.{3000})[[\\q{aa}a]&&[a\\q{aa}]]{12}(?=\\1)c/vy', 1],
      ['the first row made by new RegExp with the flags as a text', A(6100), 'new RegExp("(.{3000})[\\\\q{aa}a]{12}(?=\\\\1)c", "vy")', 1],
      ['the first row given v by RegExp(re, flags)', A(6100), 'RegExp(/(.{3000})[\\q{aa}a]{12}(?=\\1)c/, "vy")', 1],
      ['a named group: (?<g>.{3000})[\\q{aa}a]{12}(?=\\k<g>)c', A(6100), '/(?<g>.{3000})[\\q{aa}a]{12}(?=\\k<g>)c/vy', 1],
      ['a literal group of 3,000 at the rules\' fuelAtLoad of 20', A(6100), 'new RegExp("(" + "a".repeat(3000) + ")[\\\\q{aa}a]{12}(?=\\\\1)c", "vy")', 1, 20],
      // R3a.F4-2: v given by compile, on a RegExp whose bounded width was read and cached under u first, so the row
      // holds only if compile clears the cached facts.
      ['v given by compile on a RegExp warmed under u', A(6100), '(function () { var r = /(.{3000})\\1/u; r.test(""); r.compile("(.{3000})[\\\\q{aa}a]{12}(?=\\\\1)c", "vy"); return r; })()', 1],
    ];
    for (const [name, text, re, calls, fal] of V_ROWS) {
      it(`${name} ends "fuel" in one call`, async () => {
        await stopsAtOnce(sticky(text, re), RUN, calls, fal);
      }, 30_000);
    }
    it('the {11} row as a whole bot against Idle forfeits by the 100-tick rule, not a draw at the cap', async () => {
      const source = `${sticky(A(6100), '/(.{3000})[\\q{aa}a]{11}(?=\\1)c/vy')}\nfunction onTick(v, api) { for (var c = 0; c < 2; c++) { ${RUN}; } }`;
      const idle = HOUSE_BOTS.find((b) => b.key === 'idle')!;
      const o = await playMatch(factory, { mapId: 'open-field', seed: 1, keepLogs: false, a: { name: 'My bot', source, house: null }, b: { name: idle.name, source: idle.source, house: 'idle' } });
      if (o.kind !== 'replay') throw new Error(JSON.stringify(o));
      expect(o.replay.result.reason).toBe('forfeit');
      expect(o.replay.result.forfeit).toBe('a');
      expect(o.replay.result.ticks).toBeLessThan(200);
    }, 60_000);

    // The nearest cases the old code got right: without v the reading still decides, and a v pattern with no
    // backreference has nothing to bound.
    it('the nearest cases: the same backreferences under u keep the width bound: (\\d)\\1, (\\p{Nd})\\1 and a class after the backreference fit (80 calls in 20 units on 400 characters)', async () => {
      const view = JSON.stringify('{"id":12,"type":"worker","x":31,"y":17,"hp":40},'.repeat(10).slice(0, 400));
      for (const re of ['/(\\d)\\1/u', '/(\\p{Nd})\\1/u', '/(\\d)\\1[ab]/u', '/(\\d)\\1/']) {
        expect(await callsIn20(`var t = ${view};`, `${re}.test(t)`), re).toBeGreaterThanOrEqual(80);
      }
    }, 60_000);
    it('the nearest cases: (.{3000})\\1 under u with no choice before it (F26) stays "ok", ten calls a tick', async () => {
      const s = await load(sticky(F23(), '/(.{3000})\\1/uy'), RUN, 10);
      for (let i = 0; i < 3; i++) expect(s.tick('{}').status).toBe('ok');
      s.dispose();
    }, 30_000);
    it('the nearest cases: a v pattern with no backreference is not charged for one: [\\q{aa}a]{3}c and \\p{L}+ fit as without v', async () => {
      const view = JSON.stringify('{"id":12,"type":"worker","x":31,"y":17,"hp":40},'.repeat(10).slice(0, 400));
      for (const [v, plain] of [['/[\\q{aa}a]{3}c/v', '/(?:aa|a){3}c/'], ['/\\p{L}+/v', '/\\p{L}+/u']]) {
        const withV = await callsIn20(`var t = ${view};`, `${v}.test(t)`);
        expect(withV, v).toBeGreaterThanOrEqual(80);
        expect(withV, v).toBeGreaterThanOrEqual((await callsIn20(`var t = ${view};`, `${plain}.test(t)`)) / 2);
      }
    }, 60_000);
    it('the cost the owner accepted: (\\d)\\1 with v on 400 characters pays the rest squared, under 80 calls in 20 units, as (\\p{Nd})\\1 with v did already', async () => {
      const view = JSON.stringify('{"id":12,"type":"worker","x":31,"y":17,"hp":40},'.repeat(10).slice(0, 400));
      const plain = await callsIn20(`var t = ${view};`, '/(\\d)\\1/v.test(t)');
      expect(plain).toBeLessThan(80);
      expect(plain).toBeGreaterThan(0);
      expect(Math.abs(plain - await callsIn20(`var t = ${view};`, '/(\\p{Nd})\\1/v.test(t)'))).toBeLessThanOrEqual(2);
    }, 60_000);
    // R3a.F4-1: the cost in words. On a whole view one call of a v backreference pattern uses more than a tick's
    // fuel, so the starter with AC-99 (d)'s backreference line plus v forfeits; without v it fits (AC-99 (d)).
    it('the starter with AC-99 (d)\'s line /(\\d)\\1/ given v forfeits by the 100-tick rule on tick 99 against Idle', async () => {
      const src = STARTER_BOT.replace(/function onTick\(view, api\) \{\n/, (m) => `${m}  var q = /(\\d)\\1/v.test(JSON.stringify(view));\n`);
      expect(src).not.toBe(STARTER_BOT);
      const idle = HOUSE_BOTS.find((b) => b.key === 'idle')!;
      const o = await playMatch(factory, { mapId: 'open-field', seed: 1, keepLogs: false, a: { name: 'My bot', source: src, house: null }, b: { name: idle.name, source: idle.source, house: 'idle' } });
      if (o.kind !== 'replay') throw new Error(JSON.stringify(o));
      expect([o.replay.result.reason, o.replay.result.forfeit, o.replay.result.ticks]).toEqual(['forfeit', 'a', 99]);
    }, 60_000);
    it('the v rows mean what the engine reads (compared with Node)', async () => {
      const code = '[/^[\\q{aa}a]{3}$/v.test("aaaa"), /^[\\q{aa}a]{3}$/v.test("aaaaaaa"), /(a)[\\q{bb}b]\\1/v.test("abba"), /(a)[[\\q{bb}b]--[b]]\\1/v.test("abba"), /(a)[[\\q{bb}b]--[b]]\\1/v.test("aba"), /(\\d)\\1/v.test("x11")]';
      expect(await valueOf(code)).toEqual(new Function(`return ${code}`)());
    });
  });
});
