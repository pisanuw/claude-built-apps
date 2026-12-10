/**
 * The bot sandbox (US-2, AC-10 to AC-13): one QuickJS interpreter (WebAssembly)
 * per bot, with a fuel limit counted in the interpreter's interrupt units, a
 * memory limit and no host function at all. `api` is built inside the
 * interpreter and only collects commands; the host reads them back as JSON and
 * checks every one (engine.ts, checkCommand).
 *
 * The QuickJS module is handed in by the caller (the page's worker wrapper in
 * src/worker/, the tests, and in milestone 3 the hub's runner), so this file
 * never loads a `.wasm` itself and imports nothing from the DOM or Node (AC-7).
 *
 * Give every sandbox a module of its own, made by a `QuickJSFactory` whose
 * WebAssembly memory has a fixed maximum (rules.sandboxMemoryMaxBytes). The
 * spike found that this QuickJS build's own memory limit
 * (rules.memoryLimitBytes, set here too) does not count strings, array
 * buffers, Map and Set entries or array storage, so only the memory's maximum
 * bounds what a bot can take (build/DECISIONS.md, the spike).
 */
import type { QuickJSContext, QuickJSHandle, QuickJSRuntime, QuickJSWASMModule } from 'quickjs-emscripten-core';
import { API_NAMES } from './api.ts';
import { ARRAY_METHODS } from './bootstrap-arrays.ts';
import { LIMITS } from './limits.ts';
import { RULES } from './rules.ts';

export interface SandboxLimits {
  fuelPerTick: number;
  fuelAtLoad: number;
  memoryLimitBytes: number;
  maxStackBytes: number;
  logLinesPerMatch: number;
  logLineChars: number;
}

export const RULE_LIMITS: SandboxLimits = {
  fuelPerTick: RULES.fuelPerTick,
  fuelAtLoad: RULES.fuelAtLoad,
  memoryLimitBytes: RULES.memoryLimitBytes,
  maxStackBytes: RULES.maxStackBytes,
  logLinesPerMatch: RULES.logLinesPerMatch,
  logLineChars: RULES.logLineChars,
};

/** `ok`, or why the call's commands were discarded: over its fuel, out of memory, or an error it threw. */
export type CallStatus = 'ok' | 'fuel' | 'memory' | 'error';

export interface BotError {
  message: string;
  /** The line in the bot's source, when the interpreter names one. */
  line: number | null;
}

export interface CallResult {
  status: CallStatus;
  /** The raw commands, unchecked (empty unless `ok`). */
  commands: unknown[];
  /** Lines from api.log during this call (none when the call threw or ran out of fuel). */
  logs: string[];
  error: BotError | null;
  /** Interrupt units used by the call. */
  fuel: number;
}

export type LoadFailure = { ok: false; status: 'syntax' | 'bigint' | 'error' | 'fuel' | 'memory'; error: BotError };

/**
 * The interpreter's built-ins for a bot: QuickJS's defaults without Promise (R1.3-1, D-24). The promise
 * machinery (an async function's body, a Promise executor, Promise.all and its kin, a then getter) turns the
 * fuel's stop into a rejected promise and returns normally, so a loop around one never ended. Without the
 * intrinsic, Promise is absent and calling an async function throws a TypeError before its body runs.
 * Written out rather than spread from the library's DefaultIntrinsics so src/core imports no value from it.
 */
export const BOT_INTRINSICS = {
  'BaseObjects': true,
  'Date': true,
  'Eval': true,
  'StringNormalize': true,
  'RegExp': true,
  'JSON': true,
  'Proxy': true,
  'MapSet': true,
  'TypedArrays': true,
  'Promise': false,
} as const; // keys quoted: AC-7's scan reads them as text, not as the Date global

/**
 * A QuickJS module for one bot. `refusedGrowths`, when the module's maker
 * gives it, counts the times the interpreter asked its WebAssembly memory to
 * grow past the cap: a call during which that count rises is out of memory,
 * even when the bot caught the error it got (AC-12).
 */
/** A module from createSandbox: its WebAssembly memory and that memory's maximum in bytes (R3a.1-6), the growths it refused, and the free-time line. */
export type BotModule = QuickJSWASMModule & { memory?: WebAssembly.Memory; memoryMaxBytes?: number; refusedGrowths?: () => number; expectFreeAbort?: () => void };

/** Makes a fresh QuickJS module with its own capped WebAssembly memory: one for each sandbox. */
export type QuickJSFactory = () => Promise<BotModule>;

/** The load error of a source that defines no global onTick function (a module's export is not global). */
export const NO_ON_TICK = 'Your bot has no onTick function: write function onTick(view, api) { ... } at the top level of the source.';
/** The words added where a missing Promise would otherwise confuse (D-24). */
export const NO_ASYNC = 'Async functions, await and Promise are not available to bots.';
/** The load error of a source with no usable onTick that mentions `async` (`async function onTick` is not a function here). */
export const NO_ON_TICK_ASYNC = `Your bot has no onTick function it can call. ${NO_ASYNC} Write function onTick(view, api) { ... } without async, at the top level of the source.`;
/** What QuickJS says when a call of an async function finds no Promise (and for any other call of a value that is not a function). */
const NOT_A_FUNCTION = 'TypeError: not a function';
/** What the sorts say for a comparison that is not a function (an async one is an object here). */
const NOT_A_COMPARISON = 'TypeError: The comparison function must be either a function or undefined';
/** The word `async` anywhere in a source (comments included: a false alarm only adds a sentence to an error that happens anyway). */
export const ASYNC_WORD = new RegExp('(?<![\\w$])async(?![\\w$])');
const IMPORT_BEFORE = new RegExp('[\\w$.]');
const IMPORT_SPACE = new RegExp('\\s');
/**
 * True when the source holds a call of `import(`: the word, then white space or comments, then the bracket
 * (R2.1-8 (6)). A scan by hand (R2.2-1): a regular expression with a lazy comment branch doubled its time with every
 * comment, and this runs on every source before any fuel is counted, on the hub too. One pass from the end of the
 * source marks each place from which only white space and comments stand before a "(" (R2.3-5: the scan it
 * replaces searched again for an end mark it had found, which was quadratic). Linear in the source; it allocates a
 * byte for each character of a source that holds the word.
 */
export function callsImport(s: string): boolean {
  if (s.indexOf('import') < 0) return false;
  const n = s.length;
  // call[j] is 1 when only white space and comments stand between j and a "(".
  const call = new Uint8Array(n + 3);
  let blockEnd = -1; // the nearest "*/" at or after j + 2
  let lineEnd = -1; // the nearest newline at or after j + 2
  for (let j = n - 1; j >= 0; j--) {
    const c2 = s.charCodeAt(j + 2);
    // A line comment ends at any line terminator: \n, \r, U+2028 or U+2029 (R3a.1-8 (1)).
    if (c2 === 10 || c2 === 13 || c2 === 0x2028 || c2 === 0x2029) lineEnd = j + 2;
    else if (c2 === 42 && s.charCodeAt(j + 3) === 47) blockEnd = j + 2;
    const c = s.charCodeAt(j);
    if (c === 40) call[j] = 1;
    else if (c === 47) {
      const d = s.charCodeAt(j + 1);
      if (d === 42) call[j] = blockEnd < 0 ? 0 : call[blockEnd + 2];
      else if (d === 47) call[j] = lineEnd < 0 ? 0 : call[lineEnd + 1];
    } else if (c === 32 || (c >= 9 && c <= 13) || (c > 127 && IMPORT_SPACE.test(s[j]))) call[j] = call[j + 1];
  }
  for (let i = s.indexOf('import'); i >= 0; i = s.indexOf('import', i + 6)) {
    if (call[i + 6] === 1 && !(i > 0 && IMPORT_BEFORE.test(s[i - 1]))) return true;
  }
  return false;
}
/** What QuickJS says when a string method is given an async function as its replacement (an object here). */
const NOT_A_PRIMITIVE = 'TypeError: toPrimitive';
/** The words added to a "not a function" error in a source that calls import() and does not mention async. */
export const NO_IMPORT = 'import() is not available to bots.';
/** Added to a memory forfeit when the source holds `async`: an async function is never freed here (R1.F1-2, D-24). */
export const ASYNC_MEMORY = 'An async function is never freed in the sandbox, so a bot that makes one on every tick runs out of memory. Async functions, await and Promise are not available to bots.';

/** The file name the bot's source is evaluated under, so errors name their line. */
const BOT_FILE = 'bot.js';
/** A call's JSON answer longer than this is treated as an error before it is parsed (the host's input cap). */
export const MAX_ANSWER_CHARS = 262_144;

/** What a load error says when the thrown value's text is too long to copy out of the interpreter (R1.2-7). */
export const TOO_LONG_THROW = 'The bot threw a string too long to show.';
export const TOO_LONG_ERROR = 'The bot threw an error whose name or message is too long to show.';
const LONG = Symbol('long');
/**
 * After each call the runner must still be able to allocate a buffer of this
 * size, or the bot is out of memory (a bot that catches its own out-of-memory
 * error is still out of memory). With a module that counts its refused
 * growths (BotModule) this is a second guard: any refused growth during the
 * call already means out of memory. The interpreter's own limit
 * (memoryLimitBytes) equals the WebAssembly memory's maximum, so the memory's
 * maximum is always reached first; the spike's first version also parsed 512
 * objects here, which cost 40% of a call's overhead (build/DECISIONS.md).
 */
const MEMORY_PROBE_BYTES = 65_536;
/** The built-ins that walk an array spend one step of an empty loop for this many elements (D-16). */
export const FUEL_SCAN = 8;

/**
 * BigInt literals (`10n`, `0x1fn`): refused at load, since one BigInt operation
 * can run for seconds without using fuel (AC-39 (h); build/DECISIONS.md). Built
 * from a string so src/core holds no regular-expression literal (AC-7's scan).
 */
const BIGINT_LITERAL = new RegExp('(?<![\\w$])(?:0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|\\d[\\d_]*)n(?![\\w$])');

/** Finds a BigInt literal anywhere in the source (strings and comments included: a false alarm only refuses a bot, with its line). */
export function findBigIntLiteral(source: string): number | null {
  const m = BIGINT_LITERAL.exec(source);
  if (!m) return null;
  let line = 1;
  for (let i = 0; i < m.index; i++) if (source.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * Runs inside the interpreter before the bot's source. It freezes Date to the
 * epoch (and every local-time method to its UTC twin, so the page and the hub
 * agree whatever their time zone), takes out Math.random, WeakRef,
 * FinalizationRegistry, BigInt and every way to make code from a string, swaps
 * the native sorts (which run without using fuel) for a merge sort written in
 * JavaScript, and returns the runner: the one function the host calls.
 */
export function bootstrap(seed: number, side: number, limits: SandboxLimits): string {
  const apiMethods = API_NAMES.filter((n) => n !== 'random' && n !== 'log')
    .map((n) => `${n}: function () { var c = objCreate(null), k = 0; c[k++] = ${JSON.stringify(n)}; for (var i = 0; i < arguments.length && i < 4; i++) c[k++] = arg(arguments[i]); c.n = k; out[nOut++] = c; }`)
    .join(',\n      ');
  return `(function () {
  'use strict';
  var G = globalThis;
  var parse = JSON.parse, stringify = JSON.stringify, imul = Math.imul, AB = ArrayBuffer, Str = String;
  var rapply = Reflect.apply, sliceS = String.prototype.slice, indexS = String.prototype.indexOf, pInt = parseInt, defProp = Object.defineProperty;
  // What the bootstrap's functions call when a bot calls them is taken here, before the bot's code runs, so a bot that
  // replaces a global or a method of a prototype changes nothing they do (R3a.2-2, D-61). test/bootstrap-source.test.ts
  // reads the bootstrap and fails on a function of it that reads a global when it runs.
  var Obj = Object, ArrayC = Array, TypeErr = TypeError, RangeErr = RangeError, mmin = Math.min, mfloor = Math.floor, JSONO = JSON, OP = Object.prototype;
  var objCreate = Object.create, gd = Object.getOwnPropertyDescriptor, gopd = gd, getProto = Object.getPrototypeOf, setProto = Object.setPrototypeOf;
  var rOwnKeys = Reflect.ownKeys, rSet = Reflect.set, rDefine = Reflect.defineProperty, rDelete = Reflect.deleteProperty, rIsExt = Reflect.isExtensible, rPrevent = Reflect.preventExtensions, rconstruct = Reflect.construct, realIsArray = Array.isArray;
  var RealSet = Set, setAdd = Set.prototype.add, setHas = Set.prototype.has, RealWM = WeakMap, wmGet = WeakMap.prototype.get, wmSet = WeakMap.prototype.set;
  var RealDate = G.Date, dateUTC = RealDate.UTC, realParse = RealDate.parse;
  var codeAt = String.prototype.charCodeAt, timeOf = RealDate.prototype.valueOf, toUTC = RealDate.prototype.toUTCString, symPrim = Symbol.toPrimitive;
  function digit(s, i) { var c = rapply(codeAt, s, [i]); return c >= 48 && c <= 57; }
  /**
   * True when a time of day ends just before index end (spaces and a GMT or UTC allowed between): digits, colons and a dot,
   * holding a colon between digits, after a T, a space or the start. A sign and four digits after a date alone are
   * its year or a time, which the interpreter reads in the host's zone (R2.3-6), so they are not a zone.
   */
  function timeBefore(s, end) {
    var k = end - 1;
    while (k >= 0 && rapply(codeAt, s, [k]) === 32) k--;
    if (k >= 2) {
      var tz = rapply(sliceS, s, [k - 2, k + 1]);
      if (tz === 'GMT' || tz === 'UTC') { k -= 3; while (k >= 0 && rapply(codeAt, s, [k]) === 32) k--; }
    }
    var colon = false;
    for (; k >= 0; k--) {
      var c = rapply(codeAt, s, [k]);
      if (c === 58) { if (!digit(s, k - 1) || !digit(s, k + 1)) return false; colon = true; }
      else if (c !== 46 && !(c >= 48 && c <= 57)) break;
    }
    if (!colon) return false;
    if (k < 0) return true;
    var before = rapply(codeAt, s, [k]);
    return before === 84 || before === 116 || before === 32;
  }
  /** True when the text ends in a zone: Z, or +hh:mm, +hhmm, -hh:mm, -hhmm (read by hand, since a bot can replace RegExp's methods). */
  function zoned(s) {
    var n = s.length;
    if (n > 0 && rapply(codeAt, s, [n - 1]) === 90) return timeBefore(s, n - 1);
    for (var w = 4; w <= 5; w++) {
      var at = n - w - 1;
      if (at < 0) continue;
      var sign = rapply(codeAt, s, [at]);
      if (sign !== 43 && sign !== 45) continue;
      if (w === 4 && digit(s, at + 1) && digit(s, at + 2) && digit(s, at + 3) && digit(s, at + 4)) return timeBefore(s, at);
      if (w === 5 && digit(s, at + 1) && digit(s, at + 2) && rapply(codeAt, s, [at + 3]) === 58 && digit(s, at + 4) && digit(s, at + 5)) return timeBefore(s, at);
    }
    return false;
  }
  /** True for the language's date-only forms (YYYY, YYYY-MM, YYYY-MM-DD, and the six-digit years with a sign), which it reads as UTC. */
  function dateOnly(s) {
    var n = s.length, i = 0, c = rapply(codeAt, s, [0]), y = 4;
    if (c === 43 || c === 45) { i = 1; y = 6; }
    for (var k = 0; k < y; k++) if (!digit(s, i + k)) return false;
    i += y;
    for (var part = 0; part < 2; part++) {
      if (i === n) return true;
      if (rapply(codeAt, s, [i]) !== 45 || !digit(s, i + 1) || !digit(s, i + 2)) return false;
      i += 3;
    }
    return i === n;
  }
  /** The text Date itself gives (toString is toUTCString here) ends in " GMT". */
  function gmt(s) { var n = s.length; return n > 4 && rapply(sliceS, s, [n - 4]) === ' GMT'; }
  // A text with a zone, a date-only text (UTC by the language's rule) or Date's own text: the same in every host zone (D-4).
  // The native parser reads the whole text: by its length, before (Manager's re-check at a762aee, point 5).
  function safeParse(s) { s = toStr(s); if (!(zoned(s) || dateOnly(s) || gmt(s))) return NaN; chars(s.length); return realParse(s); }
  /** The language's ToPrimitive with no hint, done here so a text without a zone never reaches the real constructor. */
  function toPrimitive(v) {
    var p = v[symPrim];
    if (p !== undefined && p !== null) {
      var r = rapply(p, v, ['default']);
      if (r === null || (typeof r !== 'object' && typeof r !== 'function')) return r;
      throw new TypeErr('Cannot convert object to primitive value');
    }
    var names = ['valueOf', 'toString'];
    for (var i = 0; i < 2; i++) {
      var f = v[names[i]];
      if (typeof f === 'function') {
        var x = rapply(f, v, []);
        if (x === null || (typeof x !== 'object' && typeof x !== 'function')) return x;
      }
    }
    throw new TypeErr('Cannot convert object to primitive value');
  }
  function FrozenDate() {
    var a = arguments;
    if (!new.target) return rapply(toUTC, new RealDate(0), []);
    if (a.length === 0) return new RealDate(0);
    if (a.length === 1) {
      var v = a[0];
      if (v !== null && (typeof v === 'object' || typeof v === 'function')) {
        var t;
        try { t = rapply(timeOf, v, []); } catch (e) { t = undefined; }
        if (t !== undefined) return new RealDate(t);
        v = toPrimitive(v);
      }
      return typeof v === 'string' ? new RealDate(safeParse(v)) : new RealDate(v);
    }
    return new RealDate(rapply(dateUTC, null, a));
  }
  FrozenDate.prototype = RealDate.prototype;
  FrozenDate.now = function now() { return 0; };
  FrozenDate.UTC = dateUTC;
  FrozenDate.parse = safeParse;
  var DP = RealDate.prototype;
  Object.defineProperty(DP, 'constructor', { value: FrozenDate, writable: true, configurable: true });
  ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds'].forEach(function (k) {
    DP['get' + k] = DP['getUTC' + k];
    if (k !== 'Day') DP['set' + k] = DP['setUTC' + k];
  });
  // The legacy getYear and setYear read and write local time; they are not needed, so they go.
  delete DP.getYear;
  delete DP.setYear;
  DP.getTimezoneOffset = function getTimezoneOffset() { return 0; };
  ['toString', 'toDateString', 'toTimeString', 'toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].forEach(function (k) { DP[k] = DP.toUTCString; });
  G.Date = FrozenDate;
  delete Math.random;
  ['WeakRef', 'FinalizationRegistry', 'BigInt', 'BigInt64Array', 'BigUint64Array'].forEach(function (k) { delete G[k]; });
  ['getBigInt64', 'getBigUint64', 'setBigInt64', 'setBigUint64'].forEach(function (k) { delete DataView.prototype[k]; });
  function noCode() { throw new TypeErr('Making code from a string is not available to bots'); }
  // Without the Promise intrinsic (D-24) an async function has no prototype, so no AsyncFunction constructor is reachable;
  // the bootstrap makes no async function, since one in a runtime without Promise is never freed (create-sandbox.ts).
  [function () {}, function* () {}].forEach(function (f) {
    Object.defineProperty(Object.getPrototypeOf(f), 'constructor', { value: noCode, writable: false, configurable: false });
  });
  noCode.prototype = Function.prototype;
  G.Function = noCode;
  // eval is a function that throws the same words (AC-10, AC-91, R2.1-3), so rules.json's answer is what a bot meets.
  // It is not the realm's own eval, so a call of it is never a direct eval.
  // A method, as the built-in is: named eval, length 1, no prototype, not a constructor.
  var noEval = { eval(x) { throw new TypeErr('Making code from a string is not available to bots'); } }.eval;
  Object.defineProperty(G, 'eval', { value: noEval, writable: true, enumerable: false, configurable: true });

  function textCompare(a, b) { var x = toStr(a), y = toStr(b); return x < y ? -1 : x > y ? 1 : 0; }
  function numberCompare(a, b) { return a !== a ? (b !== b ? 0 : 1) : b !== b ? -1 : a < b ? -1 : a > b ? 1 : 0; }
  function mergeSort(list, cmp) {
    var n = list.length, tmp = new ArrayC(n);
    for (var width = 1; width < n; width *= 2) {
      for (var lo = 0; lo < n; lo += 2 * width) {
        var mid = mmin(lo + width, n), hi = mmin(lo + 2 * width, n), i = lo, j = mid, k = lo;
        while (i < mid && j < hi) { var c = +cmp(list[j], list[i]); tmp[k++] = c < 0 ? list[j++] : list[i++]; }
        while (i < mid) tmp[k++] = list[i++];
        while (j < hi) tmp[k++] = list[j++];
      }
      var t = list; list = tmp; tmp = t;
    }
    return list;
  }
  function checkCmp(cmp) { if (cmp !== undefined && typeof cmp !== 'function') throw new TypeErr('The comparison function must be either a function or undefined'); }
  function arraySort(cmp) {
    checkCmp(cmp);
    var o = toObject(this), len = o.length >>> 0, vals = [], undef = 0, holes = 0;
    for (var i = 0; i < len; i++) { if (!(i in o)) holes++; else if (o[i] === undefined) undef++; else vals[vals.length] = o[i]; }
    var sorted = mergeSort(vals, cmp || textCompare), w = 0;
    for (var s = 0; s < sorted.length; s++) o[w++] = sorted[s];
    for (var u = 0; u < undef; u++) o[w++] = undefined;
    for (var h = 0; h < holes; h++) delete o[w++];
    return o;
  }
  function typedSort(cmp) {
    checkCmp(cmp);
    var vals = rapply(apSlice, this, []), sorted = mergeSort(vals, cmp || numberCompare);
    for (var i = 0; i < sorted.length; i++) this[i] = sorted[i];
    return this;
  }
  var AP = Array.prototype, TP = getProto(Int8Array.prototype), apSlice, tpSlice;
  Object.defineProperty(AP, 'sort', { value: arraySort, writable: true, configurable: true });
  if (AP.toSorted) Object.defineProperty(AP, 'toSorted', { value: function toSorted(cmp) { checkCmp(cmp); return rapply(arraySort, rapply(apSlice, this, []), [cmp]); }, writable: true, configurable: true });
  Object.defineProperty(TP, 'sort', { value: typedSort, writable: true, configurable: true });
  if (TP.toSorted) Object.defineProperty(TP, 'toSorted', { value: function toSorted(cmp) { return rapply(typedSort, rapply(tpSlice, this, []), [cmp]); }, writable: true, configurable: true });

  // Array.prototype's walkers in JavaScript: each reads length once and every step uses fuel (bootstrap-arrays.ts, D-23).
  (${ARRAY_METHODS})(AP, rapply, defProp, isArr, ArrayC, Obj, Str, mfloor, Symbol.species, Symbol.isConcatSpreadable, TypeErr, RangeErr);
  apSlice = AP.slice;
  // A typed array's built-ins walk its internal length, which no bot code can change in the middle, except by growing a
  // resizable buffer from a valueOf. So each first spends fuel for the most it can walk: the internal length, or the
  // buffer's maximum, one step of an empty loop for every ${FUEL_SCAN} elements (D-16, D-23).
  var MAX_LENGTH = 9007199254740991;
  function spend(n) {
    if (!(n > 0)) return;
    if (n > MAX_LENGTH) n = MAX_LENGTH;
    for (var i = 0; i < n; i += ${FUEL_SCAN}) {}
  }
  var taLength = gd(TP, 'length').get, taBytes = gd(TP, 'byteLength').get, taBuffer = gd(TP, 'buffer').get;
  var abMax = gd(AB.prototype, 'maxByteLength'), sabMax = typeof SharedArrayBuffer === 'function' ? gd(SharedArrayBuffer.prototype, 'maxByteLength') : undefined;
  function mostOf(t) {
    var len = rapply(taLength, t, []), bytes = rapply(taBytes, t, []), buf = rapply(taBuffer, t, []), most = bytes;
    try { most = rapply(abMax.get, buf, []); } catch (e) {
      try { most = sabMax ? rapply(sabMax.get, buf, []) : bytes; } catch (x) { most = bytes; }
    }
    var per = len > 0 ? bytes / len : 1;
    var n = most / per;
    return n > len ? n : len;
  }
  ['copyWithin', 'every', 'fill', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'forEach', 'includes', 'indexOf', 'join', 'lastIndexOf',
   'map', 'reduce', 'reduceRight', 'reverse', 'set', 'slice', 'some', 'toLocaleString', 'toReversed', 'with'].forEach(function (k) {
    var f = TP[k];
    if (typeof f !== 'function') return;
    // slice and filter may make an array of another element type (a species), and set may copy from one: each element
    // is then converted, a cost per element (R3a.2-1), charged too unless set's source has this array's type.
    var convert = k === 'slice' || k === 'filter' ? 1 : k === 'set' ? 2 : 0;
    var w = { [k]: function () {
      var most = mostOf(this);
      spend(most);
      if (convert === 1 || (convert === 2 && !sameType(this, arguments[0]))) conversions(most);
      return rapply(f, this, arguments);
    } }[k];
    defProp(w, 'length', { value: f.length, configurable: true });
    defProp(TP, k, { value: w, writable: true, configurable: true });
  });
  tpSlice = TP.slice;
  var taTag = gd(TP, Symbol.toStringTag).get;
  // %TypedArray%.prototype[Symbol.toStringTag]'s getter answers undefined for anything but a typed array, without a
  // throw, so these brand checks build no backtrace on a bot's behalf (R3a.3-5 (1)).
  function sameType(t, src) { var a = rapply(taTag, src, []); return a !== undefined && a === rapply(taTag, t, []); }
  // CR-1, AC-89, D-49, D-53, D-61: a native built-in whose work the interrupt counter does not see is charged for it,
  // in steps of an empty loop (spend), from limits.json. The rules (D-61):
  // - every helper a wrapper calls was taken before the bot ran (the captures at the top);
  // - a charge is made before the native work where its size is known before, so a call too big for the fuel is
  //   stopped before it starts. Where only the native call can tell (how far a search went, where a match ended, the
  //   text of a getter the call reads), it is made right after the call, with no bot code between the work and the
  //   charge; and where a call can throw after its work, the throw charges the most the call could have done. So no
  //   throw a bot can catch skips a charge;
  // - each wrapper reads each argument once and hands the native method only what it charged for (R3a.1-2);
  // - where the engine itself would call an intrinsic that no wrapper sees (a species default, the built-in exec when
  //   exec is not callable, Array.prototype.toString's fallback), the method is written here in JavaScript from the
  //   language's steps, so that intrinsic is never reached that way.
  // test/m3-core.test.ts walks everything a bot can reach and fails on a native function on none of its lists
  // (R3a.1-1); test/bootstrap-source.test.ts lists every call of native code from the bootstrap, with its reason.
  var NF = ${JSON.stringify(LIMITS.nativeFuel)};
  var STR_MAX = 1073741823;
  // Each charge is one loop of so many steps (as spend's loop of a step for every ${FUEL_SCAN}), written out in each so a
  // small charge costs one call, not three.
  function charge(steps) { for (var i = 0; i < steps; i++) {} }
  function chars(n) { for (var i = 0, k = n / NF.charsPerStep; i < k; i++) {} }
  function heavy(n) { for (var i = 0, k = n / NF.jsonCharsPerStep; i < k; i++) {} }
  function items(n) { for (var i = 0, k = n * NF.stepsPerItem; i < k; i++) {} }
  function bytes(n) { for (var i = 0, k = n / NF.bytesPerStep; i < k; i++) {} }
  function conversions(n) { for (var i = 0, k = n / NF.conversionsPerStep; i < k; i++) {} }
  function search(textLen, needleLen) { for (var i = 0, k = textLen * (needleLen > 1 ? needleLen : 1) / NF.comparisonsPerStep; i < k; i++) {} }
  function toStr(v) { if (typeof v === 'symbol') throw new TypeErr('cannot convert symbol to string'); return Str(v); }
  function isObj(v) { return v !== null && (typeof v === 'object' || typeof v === 'function'); }
  /**
   * IsArray walks a chain of Proxies to its end in native code, without a trap (and Object.prototype.toString and JSON
   * with it): by the chain's length, which the Proxy constructor records, before (D-61). Every Proxy is made by it.
   */
  var proxyDepth;
  function chainOf(v) { var d = proxyDepth !== undefined && isObj(v) ? rapply(wmGet, proxyDepth, [v]) : undefined; return d === undefined ? 0 : d; }
  function isArr(v) { var d = chainOf(v); if (d > 0) items(d); return rapply(realIsArray, undefined, [v]); }
  function toObject(v) { if (v === null || v === undefined) throw new TypeErr('cannot convert undefined or null to object'); return Obj(v); }
  function coercible(t, k) { if (t === null || t === undefined) throw new TypeErr('String.prototype.' + k + ' called on null or undefined'); }
  function num(v) { return v === undefined ? v : +v; }
  /** ToIntegerOrInfinity of a number, by operators only: no function a bot could replace (R3a.2-2). */
  function toInt(n) { if (n !== n) return 0; if (n === Infinity || n === -Infinity) return n; var r = n - n % 1; return r === 0 ? 0 : r; }
  function toLength(v) { var n = toInt(+v); return n <= 0 ? 0 : n > MAX_LENGTH ? MAX_LENGTH : n; }
  /** A relative index (slice's start or end), clamped to [0, len]. */
  function rel(v, len) { var n = toInt(v); if (n < 0) { n = len + n; return n < 0 ? 0 : n; } return n < len ? n : len; }
  function clamp(v, len) { var n = toInt(v); return n < 0 ? 0 : n < len ? n : len; }
  /** ToIndex's number, unchecked: a negative or huge size is passed on, for the native method to refuse as it does. */
  function sizeOf(v) { return v === undefined ? 0 : toInt(+v); }
  /** Bytes the interpreter will try to allocate: a size it refuses at once (negative, or over its memory limit) costs nothing (R3a.1-4). */
  function alloc(n) { if (n >= 0 && n <= ${limits.memoryLimitBytes}) bytes(n); }
  /** A data property defined, not set, as the language's CreateDataProperty: a setter a bot put on a prototype never sees it. */
  var DD = objCreate(null); DD.writable = true; DD.enumerable = true; DD.configurable = true;
  function dataProp(o, k, v) { DD.value = v; defProp(o, k, DD); DD.value = undefined; }
  /** A property that can be changed but is not listed or written, as a function's length and name: no prototype (R3a.3-4). */
  var CD = objCreate(null); CD.configurable = true;
  function fixedProp(o, k, v) { CD.value = v; defProp(o, k, CD); CD.value = undefined; }
  /** Text copied out of s from a to b, charged by its length before. */
  function part(s, a, b) { if (!(b > a)) return ''; chars(b - a); return rapply(sliceS, s, [a, b]); }
  var symSpecies = Symbol.species, speciesGetter = gd({ get x() { return this; } }, 'x').get, symMatch = Symbol.match, symMatchAll = Symbol.matchAll, symSearch = Symbol.search, symSplit = Symbol.split, symReplace = Symbol.replace, symIter = Symbol.iterator, symTag = Symbol.toStringTag;
  var RealRE = RegExp, REP = RealRE.prototype, reSource = gd(REP, 'source').get, reGlobal = gd(REP, 'global').get, reSticky = gd(REP, 'sticky').get, RealProxy = Proxy, proxyRevocable = Proxy.revocable;
  var reIgnoreCase = gd(REP, 'ignoreCase').get, reUnicode = gd(REP, 'unicode').get, reSetsD = gd(REP, 'unicodeSets'), reUnicodeSets = reSetsD === undefined ? undefined : reSetsD.get, realExecTop = REP.exec;
  var reIndicesD = gd(REP, 'hasIndices'), reHasIndices = reIndicesD === undefined ? undefined : reIndicesD.get;
  /**
   * Text the case maps, normalize and localeCompare do little work for: only ASCII (no decomposition, no mark to put
   * in order, no case map that grows), and only characters below U+0300 (no combining mark, so no run of marks to put
   * in order). Each answer is one scan of the bootstrap's own expressions, which no bot can reach, by the native exec,
   * charged as a text read (charsPerStep), before (D-66).
   */
  var NOT_ASCII = new RealRE('[^\\x00-\\x7f]'), NOT_LOW = new RealRE('[^\\x00-\\u02ff]');
  function asciiOnly(s) { chars(s.length); return rapply(realExecTop, NOT_ASCII, [s]) === null; }
  function lowOnly(s) { chars(s.length); return rapply(realExecTop, NOT_LOW, [s]) === null; }
  /** The size of a text's class (0 ASCII, 1 below U+0300, 2 the rest): what normalize and localeCompare cost by. */
  function textClass(s) { return asciiOnly(s) ? 0 : lowOnly(s) ? 1 : 2; }
  /** A RegExp's brand, checked in constant time: the global flag's getter throws for anything else. */
  function hasMatcher(v) { if (!isObj(v) || v === REP) return false; try { rapply(reGlobal, v, []); return true; } catch (e) { return false; } }
  function isRegExp(v) { if (!isObj(v)) return false; var m = v[symMatch]; if (m !== undefined) return !!m; return hasMatcher(v); }
  /** GetMethod: a property read once, on a primitive too. */
  function method(v, sym) { var f = v[sym]; if (f === undefined || f === null) return undefined; if (typeof f !== 'function') throw new TypeErr('not a function'); return f; }
  /** A list built in a fueled loop from an array-like, its length read once (CreateListFromArrayLike). */
  function listOf(a) { if (!isObj(a)) throw new TypeErr('not an object'); var n = toLength(a.length), out = []; for (var i = 0; i < n; i++) out[i] = a[i]; return out; }
  /** An iterable's values, stepped in JavaScript (IterableToList), the iterator's next read once. */
  function valuesOf(obj, fn) {
    var it = rapply(fn, obj, []);
    if (!isObj(it)) throw new TypeErr('not an object');
    var next = it.next, out = [];
    for (;;) { var r = rapply(next, it, []); if (!isObj(r)) throw new TypeErr('iterator must return an object'); if (r.done) return out; out[out.length] = r.value; }
  }
  // IsConstructor without reading C's prototype: a Proxy of C with a construct trap is a constructor when C is (R3a.2-3).
  var ctorProbe = objCreate(null);
  ctorProbe.construct = function () { return ctorProbe; };
  function isConstructor(C) { if (typeof C !== 'function') return false; try { rconstruct(new RealProxy(C, ctorProbe), []); return true; } catch (e) { return false; } }
  /** Puts a method on obj with the native method's length; a method, so it has no prototype and is not a constructor. */
  function put(obj, k, w, len) { defProp(w, 'length', { value: len, configurable: true }); defProp(obj, k, { value: w, writable: true, configurable: true }); }
  var SP = String.prototype, orig = {};
  ['repeat', 'padStart', 'padEnd', 'concat', 'slice', 'substring', 'substr', 'indexOf', 'lastIndexOf', 'includes', 'startsWith', 'endsWith', 'split', 'replace', 'replaceAll', 'match', 'matchAll', 'search', 'localeCompare', 'normalize', 'toUpperCase', 'toLowerCase', 'toLocaleUpperCase', 'toLocaleLowerCase', 'trim', 'trimStart', 'trimEnd', 'isWellFormed', 'toWellFormed', 'anchor', 'big', 'blink', 'bold', 'fixed', 'fontcolor', 'fontsize', 'italics', 'link', 'small', 'strike', 'sub', 'sup'].forEach(function (k) { orig[k] = SP[k]; });
  /** True when the flags text holds c: a search of the text, charged before (Manager's re-check at a762aee, point 1). */
  function hasFlag(f, c) { if (f.length > 16) search(f.length, 1); return rapply(indexS, f, [c]) >= 0; }
  /** The flags a matcher reads: 1 global, 2 unicode (u or v), 4 sticky; four searches of the text, charged when it is long. */
  function flagBits(f) {
    if (f.length > 16) search(f.length * 4, 1);
    return (rapply(indexS, f, ['g']) >= 0 ? 1 : 0) | (rapply(indexS, f, ['u']) >= 0 || rapply(indexS, f, ['v']) >= 0 ? 2 : 0) | (rapply(indexS, f, ['y']) >= 0 ? 4 : 0);
  }
  var S = {
    repeat(count) {
      coercible(this, 'repeat'); var s = toStr(this), n = toInt(+count);
      // Only a result the language will build is charged; a count it refuses is refused by it (R3a.1-4).
      if (n >= 0 && n < Infinity && s.length * n <= STR_MAX) chars(s.length * n);
      return rapply(orig.repeat, s, [n]);
    },
    padStart(maxLength, fill) { coercible(this, 'padStart'); return pad(this, 'padStart', maxLength, fill); },
    padEnd(maxLength, fill) { coercible(this, 'padEnd'); return pad(this, 'padEnd', maxLength, fill); },
    // The list is defined, not set, so an index setter on Array.prototype neither takes a text nor shows the native
    // method another (R3a.3-4).
    concat() { coercible(this, 'concat'); var s = toStr(this), args = [], n = s.length; for (var i = 0; i < arguments.length; i++) { var a = toStr(arguments[i]); dataProp(args, i, a); n += a.length; } chars(n); return rapply(orig.concat, s, args); },
    // The part copied is known from the numbers before the copy (D-61).
    slice(a, b) {
      coercible(this, 'slice'); var s = toStr(this), x = num(a), y = num(b), len = s.length;
      var from = x === undefined ? 0 : rel(x, len), to = y === undefined ? len : rel(y, len);
      if (to > from) chars(to - from);
      return rapply(orig.slice, s, [x, y]);
    },
    substring(a, b) {
      coercible(this, 'substring'); var s = toStr(this), x = num(a), y = num(b), len = s.length;
      var i = x === undefined ? 0 : clamp(x, len), j = y === undefined ? len : clamp(y, len);
      chars(i > j ? i - j : j - i);
      return rapply(orig.substring, s, [x, y]);
    },
    substr(a, b) {
      coercible(this, 'substr'); var s = toStr(this), x = num(a), y = num(b), len = s.length;
      var i = x === undefined ? 0 : rel(x, len), n = y === undefined ? len : clamp(y, len);
      chars(i + n > len ? len - i : n);
      return rapply(orig.substr, s, [x, y]);
    },
    indexOf(x, p) { coercible(this, 'indexOf'); var s = toStr(this), x2 = toStr(x); search(s.length, x2.length); return rapply(orig.indexOf, s, [x2, num(p)]); },
    lastIndexOf(x, p) { coercible(this, 'lastIndexOf'); var s = toStr(this), x2 = toStr(x); search(s.length, x2.length); return rapply(orig.lastIndexOf, s, [x2, num(p)]); },
    includes(x, p) { coercible(this, 'includes'); return find(this, 'includes', x, p, true); },
    startsWith(x, p) { coercible(this, 'startsWith'); return find(this, 'startsWith', x, p, false); },
    endsWith(x, p) { coercible(this, 'endsWith'); return find(this, 'endsWith', x, p, false); },
    split(sep, limit) {
      coercible(this, 'split');
      if (sep !== undefined && sep !== null) { var f = method(sep, symSplit); if (f) return rapply(f, sep, [this, limit]); }
      var s = toStr(this), lim = limit === undefined ? 4294967295 : limit >>> 0, R = toStr(sep);
      // The search, and the pieces, which copy the text: before. The list's length is known only after; no bot code
      // runs between the native split and its charge.
      if (sep !== undefined) search(s.length, R.length);
      chars(s.length);
      var r = rapply(orig.split, s, [sep === undefined ? undefined : R, lim]);
      items(r.length);
      return r;
    },
    replace(pat, rep) { coercible(this, 'replace'); return replacing(this, false, pat, rep); },
    replaceAll(pat, rep) {
      coercible(this, 'replaceAll');
      if (pat !== undefined && pat !== null && isRegExp(pat)) { var fl = pat.flags; coercible(fl, 'replaceAll'); if (!hasFlag(toStr(fl), 'g')) throw new TypeErr('regexp must have the global flag'); }
      return replacing(this, true, pat, rep);
    },
    match(re) { coercible(this, 'match'); return matching(this, re, symMatch, undefined); },
    matchAll(re) {
      coercible(this, 'matchAll');
      if (re !== undefined && re !== null && isRegExp(re)) { var fl = re.flags; coercible(fl, 'matchAll'); if (!hasFlag(toStr(fl), 'g')) throw new TypeErr('regexp must have the global flag'); }
      return matching(this, re, symMatchAll, 'g');
    },
    search(re) { coercible(this, 'search'); return matching(this, re, symSearch, undefined); },
    // localeCompare puts each text in its canonical form first: by each text's class, before (D-66).
    localeCompare(that) { coercible(this, 'localeCompare'); var s = toStr(this), t = toStr(that); compareCost(s); compareCost(t); return rapply(orig.localeCompare, s, [t]); },
    // The form is turned into text and read by the native method too (Manager's re-check at a762aee, point 2). The
    // text is charged by what the form can make of it and by the marks it may put in order, before (Manager's re-check
    // at 000c3c2: U+FDFA becomes 18 characters; D-66).
    normalize(form) {
      coercible(this, 'normalize'); var s = toStr(this), f = form === undefined ? undefined : toStr(form);
      chars(f === undefined ? 0 : f.length);
      var k = f === undefined || f === 'NFC' ? 'nfc' : f === 'NFD' ? 'nfd' : f === 'NFKC' ? 'nfkc' : f === 'NFKD' ? 'nfkd' : '';
      if (k !== '') normalizeCost(s, k);
      return rapply(orig.normalize, s, [f]);
    },
  };
  /**
   * D-66, measured on the engine (limits.json nativeFuel.text, steps of the charge's loop): normalize is linear in its
   * text at a rate set by the form and the text's class, and puts each run of combining marks in order in the run's
   * length squared (8,000 marks took 55 ms); localeCompare does the same to both texts.
   */
  function normalizeCost(s, k) {
    var n = s.length, c = textClass(s), T = NF.text;
    if (c === 0) charge(n * T.normalizeAscii[k]);
    else if (c === 1) charge(n * T.normalizeLow[k]);
    else { charge(n * T.normalizeOther[k]); charge(n * n / T.marksOrderedPerStep); }
  }
  function compareCost(s) {
    var n = s.length, c = textClass(s), T = NF.text;
    if (c === 0) charge(n * T.compareAscii);
    else if (c === 1) charge(n * T.compareLow);
    else { charge(n * T.compareOther); charge(n * n / T.compareMarksPerStep); }
  }
  function pad(t, k, maxLength, fill) {
    var s = toStr(t), n = toLength(maxLength);
    if (n <= s.length) return s;
    var f = fill === undefined ? ' ' : toStr(fill);
    // Padding that is never built (an empty filler) is not charged (R3a.1-4).
    if (f !== '' && n <= STR_MAX) chars(n - s.length);
    return rapply(orig[k], s, [n, f]);
  }
  function find(t, k, x, p, whole) {
    var s = toStr(t);
    if (isRegExp(x)) throw new TypeErr('regexp not supported');
    var x2 = toStr(x);
    if (whole) search(s.length, x2.length); else chars(x2.length);
    return rapply(orig[k], s, [x2, num(p)]);
  }
  /** StringIndexOf: -1 past the end, as the language says (the native indexOf clamps its start). */
  function occurrence(s, p, from) { return from > s.length ? -1 : rapply(indexS, s, [p, from]); }
  var NO_CAPTURES = [];
  /**
   * replace and replaceAll with a text pattern, from the language's steps (D-61): every occurrence first, found by the
   * native search and charged before for the whole text; then each replacement, the bot's function a fueled call
   * whose text is charged as soon as it returns, and each piece of the result charged before it is copied. So a throw
   * from the function skips no charge (R3a.2-1).
   */
  function replacing(t, all, pat, rep) {
    if (pat !== undefined && pat !== null) { var f = method(pat, symReplace); if (f) return rapply(f, pat, [t, rep]); }
    if (typeof t === 'string' && typeof pat === 'string' && typeof rep === 'string' && plainTextReplace() && noDollar(rep)) return nativeReplace(t, all, pat, rep);
    var s = toStr(t), p = toStr(pat), fn = typeof rep === 'function', tpl = fn ? '' : toStr(rep);
    search(s.length, p.length);
    var at = objCreate(null), n = 0, adv = p.length > 0 ? p.length : 1;
    for (var i = occurrence(s, p, 0); i >= 0; i = all ? occurrence(s, p, i + adv) : -1) at[n++] = i;
    if (n === 0) return s;
    var out = '', end = 0;
    for (var j = 0; j < n; j++) {
      var pos = at[j], r = fn ? toStr(rapply(rep, undefined, [p, pos, s])) : substitute(p, s, pos, NO_CAPTURES, undefined, tpl);
      out = out + part(s, end, pos);
      chars(r.length);
      out = out + r;
      end = pos + p.length;
    }
    return out + part(s, end, s.length);
  }
  /**
   * CR-15, AC-100: replace and replaceAll natively, when the receiver, the pattern and the replacement are texts and the
   * replacement holds no "$" (D-75). The native method looks up the pattern's Symbol.replace again, through
   * String.prototype and Object.prototype: plainTextReplace, read just before with no bot code between, holds that
   * neither has one of its own and that String.prototype's prototype is Object.prototype, whose own prototype cannot
   * change, so the lookup finds nothing and runs no bot code (D-61, rule 3). Charged before by the search (the text's
   * length times the pattern's, AC-89) and by the most the result can grow, so the native call never builds more
   * than was charged; after, by the text it made.
   */
  var realReplace = SP.replace, realReplaceAll = SP.replaceAll;
  function plainTextReplace() {
    return getProto(SP) === OP && gd(SP, symReplace) === undefined && gd(OP, symReplace) === undefined;
  }
  /** The replacement read for a "$", charged by its length before; with one it takes the language's steps. */
  function noDollar(r) { chars(r.length); return rapply(indexS, r, ['$']) < 0; }
  function nativeReplace(s, all, p, r) {
    var growth = r.length - p.length;
    search(s.length, p.length);
    if (growth > 0) chars((all ? (p.length === 0 ? s.length + 1 : s.length / p.length) : 1) * growth);
    var out = rapply(all ? realReplaceAll : realReplace, s, [p, r]);
    chars(out.length);
    // Each match that shortens the text does work the text made does not show: the matches, counted from the lengths
    // (each takes p.length - r.length away), no bot code between (R3b.1-2, D-77).
    if (growth < 0) chars((s.length - out.length) / -growth * NF.charsPerRemovedMatch);
    return out;
  }
  /** GetSubstitution: a replacement template read in JavaScript, each piece charged before it is copied (D-61). */
  function substitute(matched, str, position, captures, named, tpl) {
    var m = tpl.length, out = '', i = 0;
    search(m, 1);
    for (;;) {
      var d = i < m ? rapply(indexS, tpl, ['$', i]) : -1;
      if (d < 0) return out + part(tpl, i, m);
      out = out + part(tpl, i, d);
      var c = d + 1 < m ? rapply(codeAt, tpl, [d + 1]) : 0, ref = 1, rep = '$';
      if (c === 36) ref = 2;
      else if (c === 96) { ref = 2; rep = part(str, 0, position); }
      else if (c === 38) { ref = 2; rep = matched; }
      else if (c === 39) { ref = 2; var tail = position + matched.length; rep = tail < str.length ? part(str, tail, str.length) : ''; }
      else if (c >= 48 && c <= 57) {
        var c2 = d + 2 < m ? rapply(codeAt, tpl, [d + 2]) : 0, two = c2 >= 48 && c2 <= 57, idx = two ? (c - 48) * 10 + c2 - 48 : c - 48, count = captures.length;
        if (two && idx > count) { two = false; idx = c - 48; }
        ref = two ? 3 : 2;
        if (idx >= 1 && idx <= count) { var cap = captures[idx - 1]; rep = cap === undefined ? '' : cap; }
        else rep = part(tpl, d, d + ref);
      } else if (c === 60) {
        ref = 2; rep = '$<';
        if (named !== undefined) {
          // Each "$<" searches the rest of the template for its ">": charged each time, as it is done each time.
          search(m - d, 1);
          var gt = rapply(indexS, tpl, ['>', d + 2]);
          if (gt >= 0) { ref = gt + 1 - d; var got = named[part(tpl, d + 2, gt)]; rep = got === undefined ? '' : toStr(got); }
        }
      }
      chars(rep.length);
      out = out + rep;
      i = d + ref;
    }
  }
  function matching(t, re, sym, flags) {
    if (re !== undefined && re !== null) { var f = method(re, sym); if (f) return rapply(f, re, [t]); }
    var s = toStr(t), p = re === undefined ? '' : toStr(re);
    // A string pattern is compiled, as new RegExp would be: charged by its length (R3a.1-1) and by what it builds (D-66).
    heavy(p.length);
    charge(compileCost(p, flags));
    chars(s.length);
    var rx = flags === undefined ? rconstruct(RealRE, [p]) : rconstruct(RealRE, [p, flags]);
    return rx[sym](s);
  }
  // The text read once: the case methods, trim, the well-formed pair and Annex B's HTML methods.
  ['trim', 'trimStart', 'trimEnd', 'isWellFormed', 'toWellFormed', 'big', 'blink', 'bold', 'fixed', 'italics', 'small', 'strike', 'sub', 'sup'].forEach(function (k) {
    S[k] = { [k]() { coercible(this, k); var s = toStr(this); chars(s.length); return rapply(orig[k], s, []); } }[k];
  });
  // The case maps, by the text's class, before (D-66): ASCII as before; below U+0300 at the rate of the map that grows
  // most (U+00DF becomes SS); above, at the rate of the costliest (a final sigma looks around each one).
  ['toUpperCase', 'toLowerCase', 'toLocaleUpperCase', 'toLocaleLowerCase'].forEach(function (k) {
    S[k] = { [k]() {
      coercible(this, k); var s = toStr(this), c = textClass(s);
      if (c === 0) chars(s.length); else charge(s.length * (c === 1 ? NF.text.caseMapLow : NF.text.caseMapOther));
      return rapply(orig[k], s, []);
    } }[k];
  });
  ['anchor', 'fontcolor', 'fontsize', 'link'].forEach(function (k) {
    S[k] = { [k](v) { coercible(this, k); var s = toStr(this), a = toStr(v); chars(s.length + a.length); return rapply(orig[k], s, [a]); } }[k];
  });
  for (var sk in S) put(SP, sk, S[sk], orig[sk].length);
  // QuickJS's own aliases are the same functions again, as the language says (R3a.1-1).
  defProp(SP, 'trimLeft', { value: S.trimStart, writable: true, configurable: true });
  defProp(SP, 'trimRight', { value: S.trimEnd, writable: true, configurable: true });
  ['fromCharCode', 'fromCodePoint'].forEach(function (k) {
    var f = Str[k];
    put(Str, k, { [k]() { items(arguments.length); return rapply(f, Str, arguments); } }[k], f.length);
  });
  // The URI and escape functions: by the text's length, before (Manager's AC-89 list).
  ['escape', 'unescape', 'encodeURI', 'encodeURIComponent', 'decodeURI', 'decodeURIComponent'].forEach(function (k) {
    var f = G[k];
    put(G, k, { [k](v) { var s = toStr(v); heavy(s.length); return rapply(f, undefined, [s]); } }[k], f.length);
    defProp(G, k, { enumerable: false });
  });
  // RegExp: a pattern and its flags are compiled natively, by their length: the constructor and compile charge both
  // (R3a.1-1; Manager's re-check at a762aee, point 3). A RegExp given as the pattern keeps its own source, which is
  // what is charged; the native constructor reads its Symbol.match again, which cannot change what it compiles (D-53).
  /**
   * What a compile builds beyond its text (Manager's re-check at 000c3c2; D-66): a property escape loads a Unicode
   * table, and case-folds it under i; a property of strings (v) builds every string of the set; a range in a class
   * is case-folded under i, the more the wider it is; strings in a v-mode class are case-folded under i. Each is
   * charged at the worst measured for its kind (limits.json nativeFuel.compile), before the native compile; the
   * pattern's own text is charged by its length, as before. Read from the text in one fueled pass, so it needs no
   * reading the native compiler does.
   */
  var STRING_PROPS = objCreate(null);
  ['Basic_Emoji', 'Emoji_Keycap_Sequence', 'RGI_Emoji_Modifier_Sequence', 'RGI_Emoji_Flag_Sequence', 'RGI_Emoji_Tag_Sequence', 'RGI_Emoji_ZWJ_Sequence', 'RGI_Emoji'].forEach(function (k) { STRING_PROPS[k] = true; });
  /** The flags a compile reads, as a text: i, u and v from the native getters (no bot code runs). */
  function flagsOf(R) { return (rapply(reIgnoreCase, R, []) ? 'i' : '') + (rapply(reUnicode, R, []) ? 'u' : '') + (reUnicodeSets !== undefined && rapply(reUnicodeSets, R, []) ? 'v' : ''); }
  /** True when the pattern turns i on for a part of it, (?i:...) or (?mi-s:...): read as if for all of it. */
  function modifierI(P) {
    for (var at = rapply(indexS, P, ['(?', 0]); at >= 0; at = rapply(indexS, P, ['(?', at + 2])) {
      for (var j = at + 2; j < P.length; j++) {
        var c = rapply(codeAt, P, [j]);
        if (c === 105) return true;
        if (!(c === 45 || (c >= 97 && c <= 122))) break;
      }
    }
    return false;
  }
  /** How many properties of strings a v pattern holds: each is tried string by string at every place (RM3a.R3-1). */
  function stringProps(P, v) {
    if (!v) return 0;
    var n = P.length, count = 0;
    for (var i = 0; i < n - 2; i++) {
      if (rapply(codeAt, P, [i]) !== 92) continue;
      var d = rapply(codeAt, P, [i + 1]);
      if ((d === 112 || d === 80) && rapply(codeAt, P, [i + 2]) === 123) {
        var close = rapply(indexS, P, ['}', i + 3]);
        if (close < 0) close = n;
        if (STRING_PROPS[rapply(sliceS, P, [i + 3, close])] === true) count++;
        i = close;
      } else i++;
    }
    return count;
  }
  function compileCost(P, F) {
    var f = F === undefined ? '' : F, v = hasFlag(f, 'v'), uni = v || hasFlag(f, 'u'), ci = hasFlag(f, 'i') || modifierI(P), C = NF.compile;
    var n = P.length, cost = 0, depth = 0, first = -1;
    for (var i = 0; i < n; i++) {
      var c = rapply(codeAt, P, [i]);
      if (c === 92) {
        var d = i + 1 < n ? rapply(codeAt, P, [i + 1]) : 0;
        if ((d === 112 || d === 80) && uni && i + 2 < n && rapply(codeAt, P, [i + 2]) === 123) {
          var close = rapply(indexS, P, ['}', i + 3]);
          if (close < 0) close = n;
          cost += v && STRING_PROPS[rapply(sliceS, P, [i + 3, close])] === true ? C.stringProperty : ci ? C.propertyCaseless : C.property;
          i = close;
          continue;
        }
        if (d === 113 && v && depth > 0 && ci) cost += C.stringsCaseless;
        i++;
        continue;
      }
      if (c === 91 && (depth === 0 || v)) { depth++; first = i + 1; if (i + 1 < n && rapply(codeAt, P, [i + 1]) === 94) first = i + 2; continue; }
      if (c === 93 && depth > 0) { depth--; continue; }
      if (c === 45 && depth > 0 && ci && i > first && i + 1 < n) {
        var e = rapply(codeAt, P, [i + 1]);
        // v's set difference "--" is no range; its operands are charged for themselves.
        if (v && (e === 45 || rapply(codeAt, P, [i - 1]) === 45)) continue;
        if (e === 93) continue;
        var a = rapply(codeAt, P, [i - 1]), escA = i - 2 >= 0 && rapply(codeAt, P, [i - 2]) === 92;
        // A range between two plain characters of the same plane, at most 256 wide, folds a few cases; any other range
        // (an escape at either end, a surrogate) is charged as the widest.
        var narrow = !escA && e !== 92 && e !== 91 && a < 55296 && e < 55296 && e >= a && e - a <= 256;
        cost += narrow ? C.range : C.wideRange;
      }
    }
    return cost;
  }
  function RegExpW(pattern, flags) {
    var re = isRegExp(pattern);
    if (new.target === undefined && re && flags === undefined && pattern.constructor === RegExpW) return pattern;
    var P, F = flags;
    if (hasMatcher(pattern)) { P = pattern; var src = rapply(reSource, pattern, []); heavy(src.length); if (F !== undefined) { F = toStr(F); chars(F.length); } charge(compileCost(src, F === undefined ? flagsOf(pattern) : F)); }
    else {
      if (re) { P = pattern.source; if (F === undefined) F = pattern.flags; P = P === undefined ? '' : toStr(P); heavy(P.length); }
      else { P = pattern === undefined ? '' : toStr(pattern); heavy(P.length); }
      if (F !== undefined) { F = toStr(F); chars(F.length); }
      charge(compileCost(P, F));
    }
    return rconstruct(RealRE, F === undefined ? [P] : [P, F], new.target === undefined || new.target === RegExpW ? RealRE : new.target);
  }
  defProp(RegExpW, 'name', { value: 'RegExp', configurable: true });
  defProp(RegExpW, 'prototype', { value: REP, writable: false, enumerable: false, configurable: false });
  defProp(REP, 'constructor', { value: RegExpW, writable: true, configurable: true });
  defProp(RegExpW, symSpecies, { get: speciesGetter, configurable: true });
  var realEscape = RealRE.escape;
  if (typeof realEscape === 'function') put(RegExpW, 'escape', { escape(s) { if (typeof s === 'string') chars(s.length); return rapply(realEscape, RealRE, [s]); } }.escape, 1);
  var realCompile = REP.compile;
  if (typeof realCompile === 'function') put(REP, 'compile', { compile(pattern, flags) {
    var P = pattern, F = flags;
    if (hasMatcher(pattern)) { var src = rapply(reSource, pattern, []); heavy(src.length); charge(compileCost(src, flagsOf(pattern))); }
    else { P = pattern === undefined ? '' : toStr(pattern); heavy(P.length); if (F !== undefined) { F = toStr(F); chars(F.length); } charge(compileCost(P, F)); }
    // A RegExp whose lastIndex cannot be written: the language compiles the new program and then throws, as it cannot
    // set lastIndex to 0. Here it throws the same TypeError before the program changes, so no compile can change a
    // program between an exec's charge and the native exec, which may call a lastIndex's valueOf (R3a.F1-2). The old
    // program is kept, which only a bot that catches the error and uses the RegExp again can see (D-63).
    // The language reads the pattern and flags first: a bad pattern or bad flags throw their own SyntaxError before
    // that TypeError (R3a.F2-4). So the pattern is built first with the captured RegExp, its compile charged above.
    if (hasMatcher(this)) {
      var lid = gd(this, 'lastIndex');
      if (lid !== undefined && lid.writable === false) {
        if (!hasMatcher(pattern)) rconstruct(RealRE, F === undefined ? [P] : [P, F], RealRE);
        throw new TypeErr('lastIndex is read-only');
      }
    }
    // The source may change: the backreference test is read again, and an exec running around this call sees it
    // (R3a.3-2: a compile from lastIndex's valueOf).
    if (isObj(this)) { rapply(wmDelete, sources, [this]); rapply(wmDelete, twins, [this]); lastR = undefined; }
    compiles++;
    return rapply(realCompile, this, F === undefined ? [P] : [P, F]);
  } }.compile, 2);
  // The source is escaped anew on every read: by its length, after (no bot code runs between).
  defProp(REP, 'source', { get: gd({ get source() { var r = rapply(reSource, this, []); chars(r.length); return r; } }, 'source').get, enumerable: false, configurable: true });
  /**
   * RegExpBuiltinExec, charged (D-61, D-66):
   * - lastIndex is read here and, when it is not a number, turned into one by ToLength here (a valueOf runs once, as
   *   the language runs it) and written back as that number, so the native exec reads a number and runs no bot code.
   *   Only then are the flags and the source read and the charge made, so a compile from that valueOf is charged
   *   (R3a.3-2). For a RegExp that is neither global nor sticky the language does not write lastIndex, so the value
   *   is put back after the call. When lastIndex cannot be written, the native exec calls the valueOf again; a counter
   *   of compiles, read before and after the call, then charges the source compiled by then, after the call;
   * - before the call, by the places it may try times the characters it may compare at each: the source's length,
   *   which bounds the atoms one try compares between two of the engine's polls (R3a.3-1). A sticky exec tries one
   *   place. A backreference compares the captured text again at each place: in a pattern the reading fully
   *   understands, a group of bounded width w as a needle of w times its exact repeats; any other as the rest of the
   *   text squared (AC-99 (b), D-72);
   * - after the call, by the characters scanned and copied into captures; a throw charges the most it could scan.
   */
  var realExec = REP.exec, wmDelete = RealWM.prototype['delete'], sources = new RealWM(), compiles = 0;
  var lastR, lastInfo;
  /** A RegExp's source length and backreference width (0: none), read once for each RegExp, charged by its length. */
  function sourceInfo(R) {
    if (R === lastR) return lastInfo;
    var b = rapply(wmGet, sources, [R]);
    if (b !== undefined) return b;
    var c0 = compiles, src = rapply(reSource, R, []), n = src.length;
    chars(n);
    var rw = refWidth(src, rapply(reUnicode, R, []), reUnicodeSets !== undefined && rapply(reUnicodeSets, R, []));
    var ng = namedGroups(src);
    b = { n: n, w: rw.w, k: rw.k, lb: rw.lb === true, sp: stringProps(src, reUnicodeSets !== undefined && rapply(reUnicodeSets, R, [])), ng: ng, g: captureGroups(src, ng), d: reHasIndices !== undefined && rapply(reHasIndices, R, []) === true };
    // R3b.F4-1 (D-151): should anything in the reading have compiled the RegExp, the reading is of a pattern it no
    // longer holds: none is stored, and it is read again (each reading charged by its length).
    if (compiles !== c0) return sourceInfo(R);
    rapply(wmSet, sources, [R, b]);
    lastR = R; lastInfo = b;
    return b;
  }
  /**
   * What the backreferences compare at one place (AC-99 (b), R3a.F1-1, D-72): w, the sum over every backreference
   * of the widest its group can hold times the times it is repeated by an exact quantifier ({n}) on it or on a group
   * around it, and k, the sum of those repeats, so a place compares at most the smaller of w and k times the rest of
   * the text. 0 with no backreference. This width bound is kept only for a pattern the reading fully understands
   * (D-72, the owner's option 1); every other pattern with a backreference is charged as unbounded, the rest of the
   * text squared, as at 000c3c2. Unbounded:
   * - any pattern with the v flag (D-88, the owner's option 2): its classes and properties of strings are choices the
   *   engine backs into, and the reading only partly reads that syntax (R3a.F3-1);
   * - the reading is not sure: a syntax it does not know, or a count of the backslashes before a digit or a k that
   *   differs from the opening scan's (an escape read with another length than the engine reads it);
   * - a backreference after a choice the engine can back into (a "|", or a quantifier other than {n}), anywhere
   *   before it in the source: each way back reaches it again (R3a.F2-1, Manager's F23);
   * - a backreference under a quantifier other than {n} (R3a.F2-3), or under {n} with a choice inside the atom;
   * - a backreference in a lookbehind, which compares the text before the place (R3a.F2-2);
   * - a referenced group with no bound, or under a quantifier.
   * One fueled pass over the source.
   */
  /**
   * How many named groups a pattern may have (R3b.2-1, D-84; R3b.3-2, D-89): each text "(?<" not followed by "=" or "!"
   * (a lookbehind). Read from the text alone, so an escaped parenthesis or one in a class counts too: it only charges
   * more, never less. The engine builds a groups object at each match of such a pattern, work no other native-path
   * charge sees; groupsObjects charges it.
   */
  function namedGroups(src) {
    var n = 0;
    for (var at = rapply(indexS, src, ['(?<', 0]); at >= 0; at = rapply(indexS, src, ['(?<', at + 3])) {
      var c = at + 3 < src.length ? rapply(codeAt, src, [at + 3]) : 0;
      if (c !== 61 && c !== 33) n++;
    }
    return n;
  }
  /** The groups objects of "matches" matches of a pattern with "ng" named groups (R3b.3-2, D-89). */
  function groupsObjects(matches, ng) { chars(matches * (NF.charsPerGroupsObject + ng * NF.charsPerNamedGroup)); }
  /**
   * How many capture groups a pattern may have (R3b.F1-1, D-93): each "(" not followed by "?", and each named group.
   * Read from the text alone, so an escaped parenthesis or one in a class counts too: it only charges more, never
   * less. At most 255, the most this engine compiles ("too many captures"), so the bound still holds.
   */
  function captureGroups(src, ng) {
    var n = ng;
    for (var at = rapply(indexS, src, ['(', 0]); at >= 0 && n < 255; at = rapply(indexS, src, ['(', at + 1])) {
      if (at + 1 >= src.length || rapply(codeAt, src, [at + 1]) !== 63) n++;
    }
    return n < 255 ? n : 255;
  }
  /**
   * The capture groups of a pattern that its charge at each place does not already price, on a text of "len"
   * (R3b.F1-1, D-93). chargeTries charges each place by the pattern's length, at most the text's: a group takes at
   * least two characters of the source ("()"), so that charge prices one group for every two characters it counts. Only
   * groups beyond it (many groups on a text shorter than the pattern) are charged again at each match.
   */
  function unpricedGroups(info, len) { var m = info.n < len ? info.n : len, u = info.g - (m >> 1); return u > 0 ? u : 0; }
  /**
   * What the engine builds at each of "execs" successful execs of a native match, split or replace on a text of "len",
   * beyond the matched text (R3b.F1-1, D-93): an entry for each capture group the place's charge does not price, and
   * with the d flag the indices array and a [start, end] pair for the match and each group; and for a named group
   * the groups object, and with d indices.groups beside it (R3b.3-2, D-89). Known exactly once the call returns, so
   * charged after it with no bot code between, or before it from a count.
   */
  function execArrays(info, execs, len) {
    if (execs <= 0) return;
    var u = unpricedGroups(info, len);
    if (u > 0 || info.d) chars(execs * (u * NF.charsPerCapture + (info.d ? NF.charsPerIndices + (info.g + 1) * NF.charsPerIndexPair : 0)));
    if (info.ng > 0) groupsObjects(info.d ? 2 * execs : execs, info.ng);
  }
  /**
   * With a named group, the engine searches the template from each "$<" for its ">" at every match (D-84: an unclosed
   * "$<" searches to the end). The characters one match's searches read, found in one pass: every "$<" before the
   * next ">" shares that search's end (R3b.3-2, D-89). Charged by the template's length.
   */
  function namedRefReach(r) {
    chars(r.length);
    var reach = 0, close = -1, n = r.length;
    for (var i = rapply(indexS, r, ['$', 0]); i >= 0; i = rapply(indexS, r, ['$', i + (rapply(codeAt, r, [i + 1]) === 36 ? 2 : 1)])) {
      if (rapply(codeAt, r, [i + 1]) !== 60) continue;
      if (close < i && close !== n) { close = rapply(indexS, r, ['>', i + 2]); if (close < 0) close = n; }
      reach += close - i;
    }
    return reach;
  }
  /**
   * The "$" in a replacement template, each counted (R3b.2-1, D-84): the engine reads each reference at every match,
   * and one that expands to nothing (a group that did not take part) adds nothing to the text made. Read before the
   * native call; the template is a primitive text, so no bot code runs.
   */
  function dollars(r) {
    chars(r.length);
    var n = 0;
    // "$$" is one reference, a "$" of the text made.
    for (var i = rapply(indexS, r, ['$', 0]); i >= 0; i = rapply(indexS, r, ['$', i + (rapply(codeAt, r, [i + 1]) === 36 ? 2 : 1)])) n++;
    return n;
  }
  // Each with its own lb (R3b.F4-1, D-151): a field a record lacks would be read from the bot's Object.prototype.
  var NO_REFS = { w: 0, k: 0, lb: false }, UNBOUNDED = { w: Infinity, k: 1, lb: false }, BEHIND = { w: Infinity, k: 1, lb: true };
  function refWidth(src, uni, v) {
    var n = src.length, seen = 0;
    for (var k = 0; k < n - 1; k++) if (rapply(codeAt, src, [k]) === 92) { var c = rapply(codeAt, src, [++k]); if ((c >= 49 && c <= 57) || c === 107) seen++; }
    if (seen === 0) return NO_REFS;
    // A lookbehind anywhere, with a backreference anywhere: the backreference may compare the text before the place,
    // so the whole text bounds it, not the rest (R3a.F2-2, D-74). Read from the text itself, whatever the reading makes
    // of the rest. Before the v flag's rule below, since the whole text squared is the larger charge.
    if (rapply(indexS, src, ['(?<=']) >= 0 || rapply(indexS, src, ['(?<!']) >= 0) return BEHIND;
    // The owner's option 2 (inbox 2026-12-05-bot-ladder-m3a-fix3, D-88): with the v flag the reading only partly reads
    // the syntax (classes of strings, properties of strings, nested classes, set operations), so a backreference there
    // is never bounded by the width: the rest of the text squared, as at 000c3c2 (R3a.F3-1).
    if (v) return UNBOUNDED;
    // The reading's notes are records with no prototype and a counter beside them (TR3a-3, D-96): an index set on a plain
    // array goes up to Array.prototype first, where a bot's accessor would take a backreference out of the charge.
    var st = { s: src, i: 0, n: n, uni: uni, count: 0, width: objCreate(null), quant: objCreate(null), names: objCreate(null), uses: objCreate(null), nu: 0, muls: objCreate(null), bad: false, seen: 0, choices: 0, behind: 0, unsure: false, exact: true, quantified: false };
    alternatives(st, 0);
    if (st.bad || st.unsure || st.i !== n || st.seen !== seen) return UNBOUNDED;
    var total = 0, repeats = 0;
    for (var q = 0; q < st.nu; q++) {
      var x = st.uses[q];
      if (typeof x === 'string') { x = st.names[x]; if (x === undefined) return UNBOUNDED; }
      if (!(x >= 1 && x <= st.count) || st.quant[x] === true) return UNBOUNDED;
      var w = st.width[x], m = st.muls[q];
      if (!(w < Infinity) || !(m < Infinity)) return UNBOUNDED;
      total += w * m;
      repeats += m;
    }
    return { w: total, k: repeats, lb: false };
  }
  function peek(st, d) { return st.i + d < st.n ? rapply(codeAt, st.s, [st.i + d]) : -1; }
  /** Alternatives up to a ")" or the end: the widest of them. */
  function alternatives(st, depth) {
    if (depth > 64) { st.bad = true; return Infinity; }
    var most = 0;
    for (;;) {
      var w = sequence(st, depth);
      if (w > most) most = w;
      if (st.bad || peek(st, 0) !== 124) return most;
      // A choice the engine can back into: a backreference after it is not bounded by its width (D-72).
      st.choices++;
      st.i++;
    }
  }
  function sequence(st, depth) {
    var total = 0;
    for (;;) {
      var c = peek(st, 0);
      if (c < 0 || c === 124 || c === 41 || st.bad) return total;
      var before = st.count, used = st.nu, choices = st.choices, w = atom(st, depth);
      if (st.bad) return total;
      var most = quantifier(st), holds = st.nu > used;
      if (st.quantified) {
        for (var g = before + 1; g <= st.count; g++) st.quant[g] = true;
        if (peek(st, 0) === 63) st.i++;
      }
      if (!st.exact) {
        // The engine chooses how many times: a choice it can back into (D-72), and a backreference in this atom is
        // reached again on each way back, so it is unbounded (R3a.F2-3).
        st.choices++;
        if (holds) st.unsure = true;
      } else if (most !== 1 && holds) {
        // {n}: a backreference in the atom is compared once for each repeat (R3a.F1-1), unless the atom holds a choice,
        // which a later repeat comes after.
        if (most > 1 && st.choices > choices) st.unsure = true;
        for (var u = used; u < st.nu; u++) st.muls[u] = st.muls[u] * most;
      }
      total += most === 0 || w === 0 ? 0 : w * most;
    }
  }
  /**
   * A quantifier at st.i, read: its most repeats (Infinity for no bound, 1 for none). st.quantified tells whether there
   * is one, and st.exact whether the count is fixed (none, {n} or {n,n}), so that the engine has no choice to make.
   */
  function quantifier(st) {
    var c = peek(st, 0);
    st.quantified = true; st.exact = false;
    if (c === 42 || c === 43) { st.i++; return Infinity; }
    if (c === 63) { st.i++; return 1; }
    st.quantified = false; st.exact = true;
    if (c !== 123) return 1;
    var j = st.i + 1, lo = 0, hi = -2, digits = 0;
    for (; j < st.n && rapply(codeAt, st.s, [j]) >= 48 && rapply(codeAt, st.s, [j]) <= 57; j++) { lo = lo * 10 + rapply(codeAt, st.s, [j]) - 48; digits++; }
    if (digits === 0) { if (st.uni) st.bad = true; return 1; }
    if (j < st.n && rapply(codeAt, st.s, [j]) === 44) {
      j++; hi = -1; var d2 = 0, h = 0;
      for (; j < st.n && rapply(codeAt, st.s, [j]) >= 48 && rapply(codeAt, st.s, [j]) <= 57; j++) { h = h * 10 + rapply(codeAt, st.s, [j]) - 48; d2++; }
      if (d2 > 0) hi = h;
    }
    if (!(j < st.n && rapply(codeAt, st.s, [j]) === 125)) { if (st.uni) st.bad = true; return 1; }
    st.i = j + 1;
    st.quantified = true;
    if (hi === -2 || hi === lo) return lo;
    st.exact = false;
    return hi === -1 ? Infinity : hi;
  }
  function atom(st, depth) {
    var c = peek(st, 0), wide = st.uni ? 2 : 1;
    if (c === 94 || c === 36) { st.i++; return 0; }
    if (c === 46) { st.i++; return wide; }
    if (c === 91) return klass(st);
    if (c === 92) return escape(st);
    if (c === 40) {
      st.i++;
      var capture = true, zero = false, behind = false;
      if (peek(st, 0) === 63) {
        var d = peek(st, 1);
        capture = false;
        if (d === 58) st.i += 2;
        else if (d === 61 || d === 33) { st.i += 2; zero = true; }
        else if (d === 60 && (peek(st, 2) === 61 || peek(st, 2) === 33)) { st.i += 3; zero = true; behind = true; }
        else if (d === 60) {
          var close = rapply(indexS, st.s, ['>', st.i + 2]);
          if (close < 0) { st.bad = true; return 0; }
          capture = true;
          var name = rapply(sliceS, st.s, [st.i + 2, close]);
          st.names[name] = st.names[name] === undefined ? st.count + 1 : -1;
          st.i = close + 1;
        } else {
          var j = st.i + 1;
          for (; j < st.n && (rapply(codeAt, st.s, [j]) === 45 || (rapply(codeAt, st.s, [j]) >= 97 && rapply(codeAt, st.s, [j]) <= 122)); j++) {}
          if (!(j < st.n && rapply(codeAt, st.s, [j]) === 58)) { st.bad = true; return 0; }
          st.i = j + 1;
        }
      }
      var num = 0;
      if (capture) { num = ++st.count; st.width[num] = Infinity; }
      // A lookbehind is matched backwards, before the place: a backreference in it is not bounded here (D-72).
      if (behind) st.behind++;
      var w = alternatives(st, depth + 1);
      if (behind) st.behind--;
      if (peek(st, 0) !== 41) { st.bad = true; return 0; }
      st.i++;
      if (capture) st.width[num] = w;
      return zero ? 0 : w;
    }
    // A plain character; in unicode mode a surrogate pair is one atom of two units.
    st.i++;
    if (st.uni && c >= 55296 && c <= 56319 && peek(st, 0) >= 56320 && peek(st, 0) <= 57343) { st.i++; return 2; }
    return 1;
  }
  /** A backreference read: once at a place, unless a choice comes before it or it is in a lookbehind (D-72). */
  function use(st, x) {
    st.muls[st.nu] = 1; st.uses[st.nu] = x; st.nu++;
    if (st.choices > 0 || st.behind > 0) st.unsure = true;
  }
  function isHex(c) { return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102); }
  function escape(st) {
    var d = peek(st, 1);
    if (d < 0) { st.bad = true; return 0; }
    // Counted whatever it turns out to be, so refWidth can compare it with its opening scan (D-72).
    if ((d >= 49 && d <= 57) || d === 107) st.seen++;
    if (d >= 49 && d <= 57) {
      var j = st.i + 1, num = 0;
      for (; j < st.n && rapply(codeAt, st.s, [j]) >= 48 && rapply(codeAt, st.s, [j]) <= 57; j++) num = num * 10 + rapply(codeAt, st.s, [j]) - 48;
      use(st, num); st.i = j;
      return Infinity;
    }
    if (d === 107 && peek(st, 2) === 60) {
      var close = rapply(indexS, st.s, ['>', st.i + 3]);
      if (close < 0) { st.bad = true; return 0; }
      use(st, rapply(sliceS, st.s, [st.i + 3, close])); st.i = close + 1;
      return Infinity;
    }
    if (d === 98 || d === 66) { st.i += 2; return 0; }
    if ((d === 112 || d === 80) && st.uni && peek(st, 2) === 123) {
      var end = rapply(indexS, st.s, ['}', st.i + 3]);
      if (end < 0) { st.bad = true; return 0; }
      st.i = end + 1;
      return 2;
    }
    if (d === 117 && st.uni && peek(st, 2) === 123) {
      var e2 = rapply(indexS, st.s, ['}', st.i + 3]);
      if (e2 < 0) { st.bad = true; return 0; }
      st.i = e2 + 1;
      return 2;
    }
    // \\uHHHH, \\xHH and \\cX as the engine reads them (Manager's re-check at 2fad38f, (a)). Without the u flag, a \\u or
    // \\x not followed by its hex digits is the letter alone, and a \\c not followed by a letter is a backslash, after
    // which the c is read as a character; with u these are syntax errors, which no compiled pattern holds.
    if (d === 117) {
      if (isHex(peek(st, 2)) && isHex(peek(st, 3)) && isHex(peek(st, 4)) && isHex(peek(st, 5))) { st.i += 6; return 1; }
      if (st.uni) { st.bad = true; return 0; }
      st.i += 2; return 1;
    }
    if (d === 120) {
      if (isHex(peek(st, 2)) && isHex(peek(st, 3))) { st.i += 4; return 1; }
      if (st.uni) { st.bad = true; return 0; }
      st.i += 2; return 1;
    }
    if (d === 99) {
      var l = peek(st, 2);
      if ((l >= 65 && l <= 90) || (l >= 97 && l <= 122)) { st.i += 3; return 1; }
      if (st.uni) { st.bad = true; return 0; }
      st.i += 1; return 1;
    }
    st.i += 2;
    return (d === 68 || d === 87 || d === 83) && st.uni ? 2 : 1;
  }
  /**
   * A class: one character (two units in unicode mode). Read only without the v flag: refWidth returns before the
   * reading for any v pattern (D-88), so the reading has no v branches (R3a.F4-2); a v class with strings or a nested
   * class would need them, and the reading must not be run on a v pattern without them.
   */
  function klass(st) {
    var depth = 0;
    for (; st.i < st.n; st.i++) {
      var c = rapply(codeAt, st.s, [st.i]);
      if (c === 92) {
        var d = peek(st, 1);
        if ((d >= 49 && d <= 57) || d === 107) st.seen++;
        st.i++;
        continue;
      }
      if (c === 91 && depth === 0) { depth++; continue; }
      if (c === 93) { depth--; if (depth === 0) { st.i++; return st.uni ? 2 : 1; } }
    }
    st.bad = true;
    return 0;
  }
  /** What one exec may compare, charged before the call: see builtinExec above. */
  function chargeTries(info, rest, sticky, len) {
    // With a backreference that may sit in a lookbehind, the engine also tries the place at the text's end, and the
    // backreference compares the text before the place: the whole text bounds it (R3a.F2-2, D-74).
    var places = sticky ? 1 : info.lb ? rest + 1 : rest, m = info.n < rest ? info.n : rest, span = info.lb ? len : rest;
    search(places, m);
    // A group of no bound compares up to the rest of the text at each length it backtracks through, even in one
    // sticky try: the rest squared (D-61); with a lookbehind, the whole text squared.
    if (info.w === Infinity) search(span, span);
    // Each backreference compares at most the rest of the text, once for each repeat (R3a.F1-1): k times the rest.
    // Only for a pattern with no choice before a backreference and none in a lookbehind (refWidth, D-72).
    else if (info.w > 0) search(places, info.w < info.k * rest ? info.w : info.k * rest);
    // A property of strings is tried string by string at each place, whatever its source's length (RM3a.R3-1), the
    // place at the text's end too: an empty text, or lastIndex at the end, is still one place (TR3b-2, D-99).
    if (info.sp > 0) charge((sticky ? 1 : rest + 1) * info.sp * NF.compile.stringPropertyPlace);
  }
  var NO_VALUE = {};
  function builtinExec(R, S) {
    var li = R.lastIndex, old = NO_VALUE;
    if (typeof li !== 'number') {
      var num = toLength(li);
      // A number that cannot be written back (R3b.F4b-1, D-154): the engine reads lastIndex again, and a valueOf may
      // answer another number, so the places are charged from the text's start, the most it can try.
      if (rapply(rSet, undefined, [R, 'lastIndex', num])) old = li;
      else num = 0;
      li = num;
    }
    var sticky = rapply(reSticky, R, []), global = rapply(reGlobal, R, []), start = 0;
    if ((sticky || global) && li > 0) start = li > S.length ? S.length : toInt(li);
    var info = sourceInfo(R), rest = S.length - start, before = compiles;
    chargeTries(info, rest, sticky, S.length);
    var r;
    try { r = rapply(realExec, R, [S]); }
    catch (e) {
      if (compiles !== before) chargeTries(sourceInfo(R), rest, false, S.length);
      chars(rest);
      throw e;
    }
    // A compile ran inside the call: the valueOf of a lastIndex that cannot be written (R3a.3-2). No bot code runs
    // between the call's return and this charge.
    if (compiles !== before) chargeTries(sourceInfo(R), rest, false, S.length);
    if (old !== NO_VALUE && !(sticky || global)) rapply(rSet, undefined, [R, 'lastIndex', old]);
    var n = r === null ? (sticky ? (info.n < rest ? info.n : rest) : rest) : r.index + r[0].length - start;
    if (r !== null) for (var i = 0; i < r.length; i++) if (typeof r[i] === 'string') n += r[i].length;
    chars(n);
    // With d, the indices the result holds (R3b.F1-1, D-93), as the native path charges them.
    if (r !== null) { var ia = compiles !== before ? sourceInfo(R) : info; if (ia.d) execArrays(ia, 1, rest); }
    return r;
  }
  /** RegExpExec: the object's own exec when it is callable, otherwise the charged built-in, never the native one. */
  function regExpExec(R, S, branded) {
    var exec = R.exec;
    if (exec === execW && (branded || hasMatcher(R))) return builtinExec(R, S);
    if (typeof exec === 'function') {
      var r = rapply(exec, R, [S]);
      if (r !== null && !isObj(r)) throw new TypeErr('exec must return an object or null');
      return r;
    }
    if (!hasMatcher(R)) throw new TypeErr('not a RegExp');
    return builtinExec(R, S);
  }
  /** AdvanceStringIndex. */
  function advance(S, i, unicode) {
    if (!unicode || i + 1 >= S.length) return i + 1;
    var c = rapply(codeAt, S, [i]);
    if (c < 55296 || c > 56319) return i + 1;
    var d = rapply(codeAt, S, [i + 1]);
    return d >= 56320 && d <= 57343 ? i + 2 : i + 1;
  }
  function same(a, b) { return a === b ? a !== 0 || 1 / a === 1 / b : a !== a && b !== b; }
  function thisObject(v) { if (!isObj(v)) throw new TypeErr('not an object'); return v; }
  /** SpeciesConstructor, read once each, as the language does; the default is RegExp as a bot sees it, which charges a compile. */
  function speciesOf(O, dflt) {
    var C = O.constructor;
    if (C === undefined) return dflt;
    if (!isObj(C)) throw new TypeErr('constructor is not an object');
    var Sp = C[symSpecies];
    if (Sp === undefined || Sp === null) return dflt;
    if (isConstructor(Sp)) return Sp;
    throw new TypeErr('species is not a constructor');
  }
  // Every method that matches is written from the language's steps (ECMA-262, RegExp.prototype), so every match is
  // made by RegExpExec above, and the matchers that split and matchAll make are made by the species read here
  // (R3a.2-1): the engine's own SpeciesConstructor would take the intrinsic RegExp, and its own RegExpExec the
  // intrinsic exec, neither of which any wrapper sees.
  var execW = { exec(string) { if (!hasMatcher(this)) throw new TypeErr('not a RegExp'); return builtinExec(this, toStr(string)); } }.exec;
  var RE_METHODS = {
    test(string) { return regExpExec(thisObject(this), toStr(string)) !== null; },
    toString() { var R = thisObject(this), p = toStr(R.source), f = toStr(R.flags); chars(p.length + f.length); return '/' + p + '/' + f; },
    [symSearch](string) {
      var rx = thisObject(this), S = toStr(string), prev = rx.lastIndex;
      if (!same(prev, 0)) rx.lastIndex = 0;
      var r = regExpExec(rx, S), cur = rx.lastIndex;
      if (!same(cur, prev)) rx.lastIndex = prev;
      return r === null ? -1 : r.index;
    },
    [symMatch](string) {
      var c0 = compiles;
      // CR-12: a global match on an ordinary RegExp, natively; each match listed is charged after (AC-89's items). A
      // pattern with a named group stays native too: the groups object the engine builds at each match is charged
      // after, by the matches made, with no bot code between (R3b.3-2, D-89; D-84 had sent it to the language's steps),
      // and so are each match's captures and, with d, its indices (R3b.F1-1, D-93).
      if (typeof string === 'string' && ordinaryRE(this) && rapply(reGlobal, this, [])) {
        var im = sourceInfo(this);
        chargeNative(this, string);
        chars(string.length);
        var nm = natively(this, NATIVE_MATCH, [string], c0);
        // The exec result's captures and, with d, its indices at each match (R3b.F1-1, D-93), with the groups objects.
        if (nm !== null) { items(nm.length); execArrays(im, nm.length, string.length); }
        return nm;
      }
      var rx = thisObject(this), S = toStr(string), bits = flagBits(toStr(rx.flags));
      if (!(bits & 1)) return regExpExec(rx, S);
      var unicode = (bits & 2) !== 0, A = [], n = 0, branded = hasMatcher(rx);
      rx.lastIndex = 0;
      for (;;) {
        var r = regExpExec(rx, S, branded);
        if (r === null) return n === 0 ? null : A;
        var m = toStr(r[0]);
        dataProp(A, n++, m);
        if (m === '') rx.lastIndex = advance(S, toLength(rx.lastIndex), unicode);
      }
    },
    [symReplace](string, replaceValue) {
      var c0 = compiles;
      // CR-12: a global replace with a text on an ordinary RegExp, natively; the text made is charged after.
      if (typeof string === 'string' && typeof replaceValue === 'string' && ordinaryRE(this) && rapply(reGlobal, this, [])) {
        // Each "$" of the template is read at every match the call can make, at most one a place and one at the end
        // (R3b.2-1, D-84): charged before, no bot code between.
        var refs = dollars(replaceValue), ir = sourceInfo(this);
        if (refs > 0) chars(refs * (string.length + 1) * NF.charsPerDollarRef);
        if (ir.ng > 0 || ir.d) {
          // A pattern with a named group stays native (R3b.3-2, D-89), and so does one with the d flag (R3b.F1-1, D-93):
          // its matches are counted first with the engine's own global match on the same RegExp, charged as match is.
          // It starts at lastIndex 0 and leaves it at 0, as the replace does. Then what each match builds (its
          // captures, indices and groups objects, by the count and again by the replace) and each "$<" search of the
          // template are charged before the replace, so a throw inside the replace skips no charge.
          chargeNative(this, string);
          chars(string.length);
          var cm = natively(this, NATIVE_MATCH, [string], c0), cn = cm === null ? 0 : cm.length;
          items(cn);
          execArrays(ir, 2 * cn, string.length);
          if (ir.ng > 0 && refs > 0 && cn > 0) chars(cn * namedRefReach(replaceValue));
        } else if (unpricedGroups(ir, string.length) > 0) {
          // Unnamed capture groups without d, more than the place's charge prices (R3b.F1-1, D-93): each match builds
          // an entry for each group. The matches are at most the places, so that bound is charged before; it needs no
          // count, and a pattern no longer than its text pays nothing more.
          chars((string.length + 1) * unpricedGroups(ir, string.length) * NF.charsPerCapture);
        }
        chargeNative(this, string);
        var nr = natively(this, NATIVE_REPLACE, [string, replaceValue], c0);
        chars(nr.length);
        // A match that removes or shortens its text does work the text made does not show. Each such match takes at
        // least one character away, so the characters taken away bound their number; no bot code between (R3b.1-2,
        // D-77). A match that keeps or grows its text is in the text made.
        if (nr.length < string.length) chars((string.length - nr.length) * NF.charsPerRemovedMatch);
        return nr;
      }
      var rx = thisObject(this), S = toStr(string), len = S.length, fn = typeof replaceValue === 'function', tpl = fn ? '' : toStr(replaceValue);
      var bits = flagBits(toStr(rx.flags)), global = (bits & 1) !== 0, unicode = (bits & 2) !== 0;
      if (global) rx.lastIndex = 0;
      var results = objCreate(null), n = 0, branded = hasMatcher(rx);
      for (;;) {
        var r = regExpExec(rx, S, branded);
        if (r === null) break;
        results[n++] = r;
        if (!global) break;
        var r0 = r[0];
        if ((typeof r0 === 'string' ? r0 : toStr(r0)) === '') rx.lastIndex = advance(S, toLength(rx.lastIndex), unicode);
      }
      // No match: the text itself, as accumulatedResult plus the whole text would be.
      if (n === 0) return S;
      // A template without "$" is itself for every match: searched once.
      if (!fn && tpl.length > 16) search(tpl.length, 1);
      var plain = !fn && rapply(indexS, tpl, ['$']) < 0, out = '', next = 0;
      for (var k = 0; k < n; k++) {
        // The built-in exec's result has a whole length and index: read as they are, others through the conversions.
        var res = results[k], rl = res.length, count = (rl === 1 ? 1 : toLength(rl)) - 1, m0 = res[0], matched = typeof m0 === 'string' ? m0 : toStr(m0), ri = res.index, pos = typeof ri === 'number' && ri >= 0 && ri % 1 === 0 ? ri : toInt(+ri), caps = NO_CAPTURES;
        pos = pos < 0 ? 0 : pos > len ? len : pos;
        if (count > 0) { caps = []; for (var c = 1; c <= count; c++) { var cap = res[c]; dataProp(caps, c - 1, cap === undefined ? cap : toStr(cap)); } }
        var named = res.groups, rep;
        if (fn) {
          var args = [matched];
          for (var a = 0; a < caps.length; a++) dataProp(args, a + 1, caps[a]);
          dataProp(args, args.length, pos);
          dataProp(args, args.length, S);
          if (named !== undefined) dataProp(args, args.length, named);
          rep = toStr(rapply(replaceValue, undefined, args));
        } else {
          if (named !== undefined) named = toObject(named);
          rep = plain ? tpl : substitute(matched, S, pos, caps, named, tpl);
        }
        // The text before the match and the replacement, charged before they are copied.
        if (pos >= next) { chars(pos - next + rep.length); out = out + (pos > next ? rapply(sliceS, S, [next, pos]) : '') + rep; next = pos + matched.length; }
      }
      return next >= len ? out : out + part(S, next, len);
    },
    [symSplit](string, limit) {
      var c0 = compiles;
      // CR-12: a split of a text on an ordinary RegExp, natively: the places it tries and the text read before, its
      // pieces after (AC-89's items).
      if (typeof string === 'string' && (limit === undefined || typeof limit === 'number') && ordinaryRE(this)) {
        var is = sourceInfo(this);
        chargeNative(this, string);
        chars(string.length);
        var ns = natively(this, NATIVE_SPLIT, limit === undefined ? [string] : [string, limit], c0);
        items(ns.length);
        // Each successful exec builds the whole result (R3b.F1-1, D-93; and the groups object, Manager's row at
        // bc26a5a). An exec that makes a piece adds at least one piece, and between two such execs at most one succeeds
        // without one (an empty match where the last piece ended), so the successful execs are at most twice the
        // pieces, plus one. Not divided by the groups: their count may be over (R3b.F2-3, D-142).
        if (is.g > 0 || is.d) execArrays(is, 2 * ns.length + 1, string.length);
        return ns;
      }
      var rx = thisObject(this), S = toStr(string), C = speciesOf(rx, RegExpW), flags = toStr(rx.flags), bits = flagBits(flags), unicode = (bits & 2) !== 0;
      var newFlags = flags;
      if (!(bits & 4)) { chars(flags.length + 1); newFlags = flags + 'y'; }
      var splitter = rconstruct(C, [rx, newFlags]), A = [], n = 0, lim = limit === undefined ? 4294967295 : limit >>> 0;
      if (lim === 0) return A;
      var size = S.length, branded = hasMatcher(splitter);
      if (size === 0) { if (regExpExec(splitter, S, branded) === null) dataProp(A, 0, S); return A; }
      var p = 0, q = 0;
      while (q < size) {
        splitter.lastIndex = q;
        var z = regExpExec(splitter, S, branded);
        if (z === null) { q = advance(S, q, unicode); continue; }
        var e = toLength(splitter.lastIndex);
        if (e > size) e = size;
        if (e === p) { q = advance(S, q, unicode); continue; }
        dataProp(A, n++, part(S, p, q));
        if (n === lim) return A;
        p = e;
        var count = toLength(z.length) - 1;
        for (var i = 1; i <= count; i++) { dataProp(A, n++, z[i]); if (n === lim) return A; }
        q = p;
      }
      dataProp(A, n, part(S, p, size));
      return A;
    },
    [symMatchAll](string) {
      var R = thisObject(this), S = toStr(string), C = speciesOf(R, RegExpW), flags = toStr(R.flags);
      var matcher = rconstruct(C, [R, flags]);
      matcher.lastIndex = toLength(R.lastIndex);
      var it = objCreate(RSIP);
      var bits = flagBits(flags);
      rapply(wmSet, matchAllState, [it, { R: matcher, S: S, global: (bits & 1) !== 0, unicode: (bits & 2) !== 0, done: false }]);
      return it;
    },
  };
  /**
   * CR-12, AC-99: the native path. An ordinary RegExp, called with a text (and a text replacement, or a number
   * limit), is split, replaced or matched by the engine's own method, which makes no JavaScript call at each place it
   * tries, so an ordinary line costs about its native work. Ordinary (AC-99 (c)): a RegExp of this realm, neither a
   * subclass nor a Proxy, extensible, with a writable lastIndex holding a number and no other own key (R3b.F2-1,
   * D-140: the twin's constructor reads Symbol.match), and whose prototype's exec, flags and flag getters,
   * constructor, species and matcher methods are the ones the bootstrap took. The engine's method then runs on the RegExp's private twin (natively, D-97), whose
   * prototype is PRIV: it holds the engine's own exec, getters and methods and a private constructor for split's
   * matcher, so the engine reads only those and runs no bot code, and no charge can be skipped (D-61). Every other
   * call takes the JavaScript steps. The check runs no bot code (R3b.F3-1, D-146), nor does the reading (its records
   * have every field they are read by as their own, R3b.F4-1, D-151), so none runs from the check to the engine's
   * return. The suite's class scan (m3b-fix2.test.ts) holds one part of that: no read or write of a name the
   * bootstrap or the engine uses falls to Object.prototype, on the calls it makes (R3b.F4b-2, D-155).
   * Charged before the call by the places tried times the pattern (R3a.3-1's bound, with the backreference's) and,
   * for split and match, the text read; after it, by the pieces or matches listed (AC-89's items) and, for replace,
   * the text made. The constants are AC-89's; the ratio of native time to charge is in D-66 (AC-99 (g)).
   */
  var NATIVE_SPLIT = REP[symSplit], NATIVE_REPLACE = REP[symReplace], NATIVE_MATCH = REP[symMatch], NATIVE_SEARCH = REP[symSearch], NATIVE_MATCHALL = REP[symMatchAll];
  var reFlagsGet = gd(REP, 'flags').get, PRIV = objCreate(null);
  var PLAIN_GETTERS = objCreate(null);
  ['flags', 'global', 'ignoreCase', 'multiline', 'dotAll', 'unicode', 'unicodeSets', 'sticky', 'hasIndices', 'source'].forEach(function (k) {
    var d = gd(REP, k);
    if (d !== undefined) { PLAIN_GETTERS[k] = d.get; defProp(PRIV, k, { get: d.get }); }
  });
  function PrivC(p, f) {
    var src = rapply(reSource, p, []);
    heavy(src.length);
    charge(compileCost(src, f));
    return rconstruct(RealRE, [p, f], PrivC);
  }
  defProp(PrivC, 'prototype', { value: PRIV });
  defProp(PrivC, symSpecies, { value: PrivC });
  defProp(PRIV, 'constructor', { value: PrivC });
  defProp(PRIV, 'exec', { value: realExec });
  defProp(PRIV, symSplit, { value: NATIVE_SPLIT });
  defProp(PRIV, symReplace, { value: NATIVE_REPLACE });
  defProp(PRIV, symMatch, { value: NATIVE_MATCH });
  defProp(PRIV, symSearch, { value: NATIVE_SEARCH });
  defProp(PRIV, symMatchAll, { value: NATIVE_MATCHALL });
  function protoValue(k) { var d = gd(REP, k); return d === undefined ? undefined : d.value; }
  function protoGetter(k) { var d = gd(REP, k); return d === undefined ? undefined : d.get; }
  function ordinaryRE(R) {
    // R3b.F3-1 (D-146): no bot code runs in this check. Each descriptor read below is an object of Object.prototype's,
    // so with no own value or get there (Object.prototype's own prototype is null and cannot change), a field the
    // descriptor lacks reads undefined, not a getter of the bot's (doors (d) and (e): a member made the other kind).
    // Read first, so every read after it is plain; the prototype is then held by getProto, so (f) has no code to run.
    if (gd(OP, 'value') !== undefined || gd(OP, 'get') !== undefined) return false;
    if (!hasMatcher(R) || getProto(R) !== REP || !rIsExt(R)) return false;
    var li = gd(R, 'lastIndex');
    if (li === undefined || typeof li.value !== 'number' || li.writable !== true) return false;
    // No own key but lastIndex, symbols included (R3b.F2-1, D-140; R3b.F3-1, D-146): nothing of the bot's is read on the
    // RegExp itself. One native call, with no bot code (the RegExp is no Proxy: it has the matcher).
    if (rOwnKeys(R).length !== 1) return false;
    if (protoValue('exec') !== execW || protoValue('constructor') !== RegExpW || protoGetter('flags') !== PLAIN_GETTERS.flags) return false;
    if (protoGetter('global') !== PLAIN_GETTERS.global || protoGetter('ignoreCase') !== PLAIN_GETTERS.ignoreCase || protoGetter('multiline') !== PLAIN_GETTERS.multiline) return false;
    if (protoGetter('dotAll') !== PLAIN_GETTERS.dotAll || protoGetter('unicode') !== PLAIN_GETTERS.unicode || protoGetter('unicodeSets') !== PLAIN_GETTERS.unicodeSets) return false;
    if (protoGetter('sticky') !== PLAIN_GETTERS.sticky || protoGetter('hasIndices') !== PLAIN_GETTERS.hasIndices) return false;
    if (protoValue(symMatch) !== RE_METHODS[symMatch] || protoValue(symReplace) !== RE_METHODS[symReplace] || protoValue(symSplit) !== RE_METHODS[symSplit]) return false;
    if (protoValue(symSearch) !== RE_METHODS[symSearch] || protoValue(symMatchAll) !== RE_METHODS[symMatchAll]) return false;
    var sp = gd(RegExpW, symSpecies);
    return sp !== undefined && sp.get === speciesGetter;
  }
  /**
   * The engine's own method on an ordinary RegExp, run on its private twin (TR3a-2, D-97): a RegExp made by PrivC from
   * it, with PRIV as its prototype from birth, kept for it in a map of the bootstrap's and dropped where compile drops
   * the cached reading. The bot's RegExp is never given PRIV, so a fuel stop inside the engine, even one a native step
   * turns into an error the bot catches, leaves nothing of the engine's within its reach. Made from a RegExp with no
   * flags given, the twin takes the compiled pattern as it is (the engine compiles nothing; its source's reading is
   * charged already). lastIndex is copied in before the call and back after.
   */
  var twins = new RealWM();
  /**
   * A backstop (R3b.F3-1, D-146; R3b.F4-2, D-152): c0 is the compiles count the caller read before its check. No bot
   * code runs from there to the engine's call, so none can compile; should something have, the engine is not run on a
   * pattern the charge did not see, and the RegExp's reading and twin are dropped first, so no later call finds them.
   */
  function stale(R) {
    rapply(wmDelete, sources, [R]); rapply(wmDelete, twins, [R]); lastR = undefined;
    throw new TypeErr('the RegExp was compiled during the call');
  }
  function natively(R, f, args, c0) {
    if (compiles !== c0) stale(R);
    var T = rapply(wmGet, twins, [R]);
    if (T === undefined) { T = rconstruct(RealRE, [R], PrivC); rapply(wmSet, twins, [R, T]); }
    if (compiles !== c0) stale(R);
    T.lastIndex = R.lastIndex;
    var r = rapply(f, T, args);
    // Reflect.set, which does not throw: the callers' charges after the call never wait on this write (R3b.F2-1).
    rapply(rSet, undefined, [R, 'lastIndex', T.lastIndex]);
    return r;
  }
  /** What a native split, replace or match compares, charged before: the places it tries times the pattern (R3a.3-1). */
  function chargeNative(R, S) { chargeTries(sourceInfo(R), S.length, false, S.length); }
  put(REP, 'exec', execW, 1);
  ['test', 'toString', symSearch, symMatch, symReplace, symSplit, symMatchAll].forEach(function (k) { put(REP, k, RE_METHODS[k], REP[k].length); });
  // %RegExpStringIteratorPrototype%, in JavaScript too: its next is a RegExpExec.
  var RSIP = objCreate(getProto(getProto([][symIter]()))), matchAllState = new RealWM();
  put(RSIP, 'next', { next() {
    var st = isObj(this) ? rapply(wmGet, matchAllState, [this]) : undefined;
    if (st === undefined) throw new TypeErr('not a RegExp String Iterator');
    if (st.done) return { value: undefined, done: true };
    var r = regExpExec(st.R, st.S);
    if (r === null) { st.done = true; return { value: undefined, done: true }; }
    if (!st.global) st.done = true;
    else if (toStr(r[0]) === '') st.R.lastIndex = advance(st.S, toLength(st.R.lastIndex), st.unicode);
    return { value: r, done: false };
  } }.next, 0);
  defProp(RSIP, symTag, { value: 'RegExp String Iterator', writable: false, enumerable: false, configurable: true });
  G.RegExp = RegExpW;
  defProp(G, 'RegExp', { enumerable: false });
  // JSON: parse by the text's length, before; stringify visits every value through a replacer, a fueled call, and
  // charges each key and string, a String or Number object by its value (R3a.1-2), and each object by its own keys,
  // which the native walk lists (Manager's re-check, point 4). A replacer list and a reviver are done in JavaScript.
  var realStringify = JSON.stringify, jsonParse = JSON.parse, strValueOf = SP.valueOf, numValueOf = Number.prototype.valueOf, boolValueOf = Boolean.prototype.valueOf;
  function brand(v, f) { try { rapply(f, v, []); return true; } catch (e) { return false; } }
  // Only a String object can make long text: a Number or Boolean object serializes to a few characters. A String
  // object always has an own length that cannot be written or deleted, so an object without one is passed on as it
  // is, and only the rest pay for the brand check, which throws for anything else.
  function wrapperValue(x) {
    if (!isObj(x) || isArr(x)) return x;
    var d = gopd(x, 'length');
    if (d === undefined || d.writable !== false || d.configurable !== false) return x;
    if (!brand(x, strValueOf)) return x;
    return toStr(x);
  }
  function jsonChars(n) { heavy(n); }
  function revive(holder, name, reviver) {
    var val = holder[name];
    if (isObj(val)) {
      var keys = isArr(val) ? null : enumerable(val, 0), len = keys === null ? toLength(val.length) : keys.length;
      for (var i = 0; i < len; i++) {
        var k = keys === null ? Str(i) : keys[i], v = revive(val, k, reviver);
        if (v === undefined) rDelete(val, k);
        else { DD.value = v; rDefine(val, k, DD); DD.value = undefined; }
      }
    }
    return rapply(reviver, holder, [name, val]);
  }
  defProp(JSON, 'parse', { value: { parse(text, reviver) {
    var t = toStr(text);
    jsonChars(t.length);
    var v = rapply(jsonParse, JSONO, [t]);
    if (typeof reviver !== 'function') return v;
    // The reviver's walk, in JavaScript: the native one lists every key of every object it reaches, those the
    // reviver put there too.
    var root = {};
    dataProp(root, '', v);
    return revive(root, '', reviver);
  } }.parse, writable: true, configurable: true });
  function chargedStringify(value, replacer, space) {
    if (isArr(replacer)) return listStringify(value, replacer, space);
    var user = typeof replacer === 'function' ? replacer : null;
    var visit = function (k, v) {
      jsonChars(k.length);
      var x = wrapperValue(user ? rapply(user, this, [k, v]) : v);
      if (typeof x === 'string') jsonChars(x.length);
      else if (isObj(x) && typeof x !== 'function' && !isArr(x)) keysOf(x);
      return x;
    };
    return rapply(realStringify, JSONO, [value, visit, space]);
  }
  /**
   * JSON.stringify with a replacer list, in JavaScript from the language's steps (R3a.2-1): the native method removes
   * the list's repeats pair by pair, and looks up every listed key on every object it visits, neither of which a
   * visitor sees.
   */
  function listStringify(value, replacer, space) {
    var list = objCreate(null), nl = 0, seen = new RealSet(), len = toLength(replacer.length);
    for (var i = 0; i < len; i++) {
      var v = replacer[i], item;
      if (typeof v === 'string') item = v;
      else if (typeof v === 'number') item = Str(v);
      else if (isObj(v) && (brand(v, strValueOf) || brand(v, numValueOf))) item = toStr(v);
      else item = undefined;
      if (item !== undefined && !rapply(setHas, seen, [item])) { rapply(setAdd, seen, [item]); list[nl++] = item; }
    }
    var gap = '', indent = '', stack = objCreate(null), depth = 0;
    if (isObj(space)) { if (brand(space, numValueOf)) space = +space; else if (brand(space, strValueOf)) space = toStr(space); }
    if (typeof space === 'number') { var w = toInt(space); gap = w >= 1 ? rapply(sliceS, '          ', [0, w > 10 ? 10 : w]) : ''; }
    else if (typeof space === 'string') gap = space.length > 10 ? rapply(sliceS, space, [0, 10]) : space;
    function quote(s) { jsonChars(s.length); return rapply(realStringify, JSONO, [s]); }
    /**
     * The parts joined as the language joins them, with the indent of this level and the one around it. Each part
     * was charged when it was made (a quoted text by its length, a number's text is short), so a join charges only
     * the separators it adds: nested text is not charged again at each level (R3a.3-3 (2)). The joins are the
     * operator's ropes, read once by whoever reads the result (CR-10).
     */
    function joined(parts, n, open, close, stepback) {
      if (n === 0) return open + close;
      var sep = gap === '' ? ',' : ',\\n' + indent, out = open + (gap === '' ? '' : '\\n' + indent) + parts[0];
      for (var j = 1; j < n; j++) { chars(sep.length); out = out + sep + parts[j]; }
      chars(stepback.length);
      return out + (gap === '' ? '' : '\\n' + stepback) + close;
    }
    function prop(x, key) {
      if (isObj(x)) { var tj = x.toJSON; if (typeof tj === 'function') x = rapply(tj, x, [key]); }
      if (isObj(x)) {
        if (brand(x, numValueOf)) x = +x;
        else if (brand(x, strValueOf)) x = toStr(x);
        else if (brand(x, boolValueOf)) x = rapply(boolValueOf, x, []);
      }
      if (x === null) return 'null';
      if (x === true) return 'true';
      if (x === false) return 'false';
      if (typeof x === 'string') return quote(x);
      if (typeof x === 'number') return x === x && x !== Infinity && x !== -Infinity ? Str(x) : 'null';
      if (!isObj(x) || typeof x === 'function') return undefined;
      for (var c = 0; c < depth; c++) if (stack[c] === x) throw new TypeErr('circular reference in JSON.stringify');
      stack[depth++] = x;
      var stepback = indent, parts = objCreate(null), np = 0, out;
      chars(indent.length + gap.length);
      indent = indent + gap;
      if (isArr(x)) {
        var n = toLength(x.length);
        for (var a = 0; a < n; a++) { var sa = prop(x[a], Str(a)); parts[np++] = sa === undefined ? 'null' : sa; }
        out = joined(parts, np, '[', ']', stepback);
      } else {
        for (var b = 0; b < nl; b++) {
          var P = list[b], sb = prop(x[P], P);
          if (sb !== undefined) parts[np++] = quote(P) + (gap === '' ? ':' : ': ') + sb;
        }
        out = joined(parts, np, '{', '}', stepback);
      }
      depth--;
      indent = stepback;
      return out;
    }
    return prop(value, '');
  }
  defProp(JSON, 'stringify', { value: { stringify(value, replacer, space) { return chargedStringify(value, replacer, space); } }.stringify, writable: true, configurable: true });
  // Listing an object's keys: by the number of its own keys, which every listing reads, the ones it leaves out too
  // (Manager's re-check at a762aee, point 4). Reflect.ownKeys is that list, charged by its length after (no bot code
  // runs between; a Proxy's list is charged in its trap, below); keys, values, entries, getOwnPropertyNames and
  // getOwnPropertySymbols are written from the language's steps over it.
  function keysOf(o) { var r = rOwnKeys(o); items(r.length); return r; }
  /** EnumerableOwnProperties: 0 the keys, 1 the values, 2 the entries. */
  function enumerable(o, kind) {
    var ks = keysOf(o), out = [], n = 0;
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      if (typeof k !== 'string') continue;
      var d = gopd(o, k);
      if (d === undefined || !d.enumerable) continue;
      if (kind === 0) dataProp(out, n++, k);
      else { var v = o[k]; dataProp(out, n++, kind === 1 ? v : [k, v]); }
    }
    return out;
  }
  function ownOfType(o, type) { var ks = keysOf(toObject(o)), out = [], n = 0; for (var i = 0; i < ks.length; i++) if (typeof ks[i] === type) dataProp(out, n++, ks[i]); return out; }
  var LISTINGS = {
    keys(o) { return enumerable(toObject(o), 0); },
    values(o) { return enumerable(toObject(o), 1); },
    entries(o) { return enumerable(toObject(o), 2); },
    getOwnPropertyNames(o) { return ownOfType(o, 'string'); },
    getOwnPropertySymbols(o) { return ownOfType(o, 'symbol'); },
  };
  for (var lk in LISTINGS) put(Obj, lk, LISTINGS[lk], 1);
  put(Reflect, 'ownKeys', { ownKeys(o) { if (!isObj(o)) throw new TypeErr('not an object'); return keysOf(o); } }.ownKeys, 1);
  // The key walkers of Manager's list, written in JavaScript from the language's steps, so each key is a step of fuel.
  function toDescriptor(d) {
    if (!isObj(d)) throw new TypeErr('property descriptor must be an object');
    var out = objCreate(null);
    if ('enumerable' in d) out.enumerable = !!d.enumerable;
    if ('configurable' in d) out.configurable = !!d.configurable;
    if ('value' in d) out.value = d.value;
    if ('writable' in d) out.writable = !!d.writable;
    if ('get' in d) { var g = d.get; if (g !== undefined && typeof g !== 'function') throw new TypeErr('invalid getter'); out.get = g; }
    if ('set' in d) { var s = d.set; if (s !== undefined && typeof s !== 'function') throw new TypeErr('invalid setter'); out.set = s; }
    if (('get' in out || 'set' in out) && ('value' in out || 'writable' in out)) throw new TypeErr('cannot have setter/getter and value or writable');
    return out;
  }
  function defineAll(o, props) {
    var p = toObject(props), keys = keysOf(p), list = [];
    for (var i = 0; i < keys.length; i++) { var pd = gopd(p, keys[i]); if (pd !== undefined && pd.enumerable) list[list.length] = [keys[i], toDescriptor(p[keys[i]])]; }
    for (var j = 0; j < list.length; j++) defProp(o, list[j][0], list[j][1]);
    return o;
  }
  var SEALED = objCreate(null), FROZEN = objCreate(null);
  SEALED.configurable = false; FROZEN.configurable = false; FROZEN.writable = false;
  function level(o, frozen, test) {
    if (!isObj(o)) return test ? true : o;
    if (test) {
      if (rIsExt(o)) return false;
      var ks = keysOf(o);
      for (var i = 0; i < ks.length; i++) { var d = gopd(o, ks[i]); if (d !== undefined) { if (d.configurable) return false; if (frozen && 'value' in d && d.writable) return false; } }
      return true;
    }
    if (!rPrevent(o)) throw new TypeErr('cannot prevent extensions');
    var keys = keysOf(o);
    for (var j = 0; j < keys.length; j++) {
      var desc = SEALED;
      if (frozen) { var cur = gopd(o, keys[j]); if (cur === undefined) continue; if ('value' in cur) desc = FROZEN; }
      defProp(o, keys[j], desc);
    }
    return o;
  }
  var O = {
    assign(target) {
      var to = toObject(target);
      for (var i = 1; i < arguments.length; i++) {
        var from = arguments[i];
        if (from === null || from === undefined) continue;
        from = toObject(from);
        var keys = keysOf(from);
        for (var k = 0; k < keys.length; k++) { var d = gopd(from, keys[k]); if (d !== undefined && d.enumerable) { var v = from[keys[k]]; if (!rSet(to, keys[k], v, to)) throw new TypeErr('cannot assign to read only property'); } }
      }
      return to;
    },
    create(proto, props) { if (proto !== null && !isObj(proto)) throw new TypeErr('not a prototype'); var o = objCreate(proto); return props === undefined ? o : defineAll(o, props); },
    defineProperties(o, props) { if (!isObj(o)) throw new TypeErr('not an object'); return defineAll(o, props); },
    getOwnPropertyDescriptors(o) { var obj = toObject(o), keys = keysOf(obj), out = {}; for (var i = 0; i < keys.length; i++) { var d = gopd(obj, keys[i]); if (d !== undefined) dataProp(out, keys[i], d); } return out; },
    freeze(o) { return level(o, true, false); },
    seal(o) { return level(o, false, false); },
    isFrozen(o) { return level(o, true, true); },
    isSealed(o) { return level(o, false, true); },
  };
  for (var ok in O) put(Obj, ok, O[ok], Obj[ok].length);
  // A Proxy's key list: QuickJS checks it for duplicates pair by pair, so it is charged by its length squared, and
  // then against every own key of the target, which it lists again: by that list's length (Manager's re-check, point
  // 4). The charge is in a trap of the bootstrap's that calls the bot's own, read when the operation runs (R3a.1-1).
  // Every other trap is the bot's too, called with the bot's handler as this, as the language does (R3a.2-3).
  function shield(handler) {
    return new RealProxy(handler, { get: function (h, name) {
      var trap = h[name];
      if (typeof trap !== 'function') return trap;
      if (name !== 'ownKeys') return function () { return rapply(trap, h, arguments); };
      return function (target) {
        var copy = listOf(rapply(trap, h, [target])), n = copy.length;
        charge(n * n / NF.comparisonsPerStep);
        keysOf(target);
        return copy;
      };
    } });
  }
  proxyDepth = new RealWM();
  function made(p, target) { rapply(wmSet, proxyDepth, [p, chainOf(target) + 1]); return p; }
  // Bound, as the language's Proxy has no prototype property (a bound function has none); new reaches the function.
  var ProxyW = rapply(Function.prototype.bind, function (target, handler) {
    if (new.target === undefined) throw new TypeErr("Constructor Proxy requires 'new'");
    return made(new RealProxy(target, isObj(target) && isObj(handler) ? shield(handler) : handler), target);
  }, [undefined]);
  defProp(ProxyW, 'name', { value: 'Proxy', configurable: true });
  defProp(ProxyW, 'length', { value: 2, configurable: true });
  put(ProxyW, 'revocable', { revocable(target, handler) { var r = rapply(proxyRevocable, RealProxy, [target, isObj(target) && isObj(handler) ? shield(handler) : handler]); made(r.proxy, target); return r; } }.revocable, 2);
  put(ArrayC, 'isArray', { isArray(v) { return isArr(v); } }.isArray, 1);
  G.Proxy = ProxyW;
  defProp(G, 'Proxy', { enumerable: false });
  // apply and construct build their argument list in a fueled loop (R3a.1-1); bind keeps the native bound function
  // for a few bound arguments and makes one of JavaScript for more, so each call copies them in a fueled loop.
  var FP = Function.prototype, realApply = FP.apply, realBind = FP.bind;
  put(FP, 'apply', { apply(thisArg, args) { if (typeof this !== 'function') throw new TypeErr('not a function'); return args === undefined || args === null ? rapply(this, thisArg, []) : rapply(this, thisArg, listOf(args)); } }.apply, 2);
  put(Reflect, 'apply', { apply(f, thisArg, args) { if (typeof f !== 'function') throw new TypeErr('not a function'); return rapply(f, thisArg, listOf(args)); } }.apply, 3);
  put(Reflect, 'construct', { construct(C, args, nt) { if (!isConstructor(C)) throw new TypeErr('not a constructor'); var t = arguments.length > 2 ? nt : C; if (!isConstructor(t)) throw new TypeErr('not a constructor'); return rconstruct(C, listOf(args), t); } }.construct, 2);
  // Symbol copies its description: by its length, before; and its text, before too, from the description (R3a.1-1).
  var RealSymbol = Symbol, SyP = RealSymbol.prototype, realSymText = SyP.toString, symDesc = gd(SyP, 'description').get;
  function symText(v) { var d = rapply(symDesc, v, []); chars(d === undefined ? 8 : d.length + 8); return rapply(realSymText, v, []); }
  function SymbolW(description) {
    if (new.target !== undefined) throw new TypeErr('Symbol is not a constructor');
    if (description === undefined) return RealSymbol();
    var d = toStr(description);
    chars(d.length);
    return RealSymbol(d);
  }
  rOwnKeys(RealSymbol).forEach(function (k) { if (k !== 'length' && k !== 'name' && k !== 'prototype') defProp(SymbolW, k, gopd(RealSymbol, k)); });
  defProp(SymbolW, 'name', { value: 'Symbol', configurable: true });
  defProp(SymbolW, 'length', { value: 0, configurable: true });
  defProp(SymbolW, 'prototype', { value: SyP, writable: false, enumerable: false, configurable: false });
  defProp(SyP, 'constructor', { value: SymbolW, writable: true, configurable: true });
  put(SyP, 'toString', { toString() { return symText(this); } }.toString, 0);
  G.Symbol = SymbolW;
  defProp(G, 'Symbol', { enumerable: false });
  // Text made by copying text the bot holds: String of a symbol (its description again), before; and, by its length
  // after (the text comes from the bot's getters, which run before the copy): Object.prototype.toString (a
  // Symbol.toStringTag of any length) and Error.prototype.toString (name and message).
  function StringW(value) {
    if (new.target !== undefined) return rconstruct(Str, arguments, new.target === StringW ? Str : new.target);
    if (arguments.length === 0) return '';
    if (typeof value === 'symbol') return symText(value);
    return Str(value);
  }
  rOwnKeys(Str).forEach(function (k) { if (k !== 'length' && k !== 'name' && k !== 'prototype') defProp(StringW, k, gopd(Str, k)); });
  defProp(StringW, 'name', { value: 'String', configurable: true });
  defProp(StringW, 'length', { value: 1, configurable: true });
  defProp(StringW, 'prototype', { value: SP, writable: false, enumerable: false, configurable: false });
  defProp(SP, 'constructor', { value: StringW, writable: true, configurable: true });
  G.String = StringW;
  defProp(G, 'String', { enumerable: false });
  [[OP, 'toString'], [Error.prototype, 'toString']].forEach(function (p) {
    var f = p[0][p[1]];
    put(p[0], p[1], { toString() { items(chainOf(this)); var r = rapply(f, this, []); chars(r.length); return r; } }.toString, 0);
  });
  // Array.prototype.toString (and %TypedArray%.prototype.toString, the same function): join, or when join is not
  // callable the charged Object.prototype.toString, where the engine would call the intrinsic one (R3a.2-1).
  var objToString = OP.toString;
  var arrayToString = { toString() { var o = toObject(this), j = o.join; return typeof j === 'function' ? rapply(j, o, []) : rapply(objToString, o, []); } }.toString;
  put(AP, 'toString', arrayToString, 0);
  defProp(TP, 'toString', { value: arrayToString, writable: true, configurable: true });
  // A function's text is copied out of its source on every call: by its length, after (no bot code runs between).
  var realFnText = FP.toString;
  put(FP, 'toString', { toString() { var r = rapply(realFnText, this, []); chars(r.length); return r; } }.toString, 0);
  var BIND_NATIVE = 16;
  put(FP, 'bind', { bind(thisArg) {
    var target = this;
    if (typeof target !== 'function') throw new TypeErr('not a function');
    if (arguments.length <= BIND_NATIVE + 1) {
      // The native bind copies "bound " and the target's name, read through the bot's getter before the copy: by
      // the name's length, after, as no bot code runs after the copy (R3a.2-1).
      var b = rapply(realBind, target, arguments), nd = gopd(b, 'name');
      if (nd !== undefined && typeof nd.value === 'string') chars(nd.value.length);
      return b;
    }
    var bound = [];
    for (var i = 1; i < arguments.length; i++) bound[i - 1] = arguments[i];
    var f = function () {
      var list = [];
      for (var j = 0; j < bound.length; j++) list[j] = bound[j];
      for (var k = 0; k < arguments.length; k++) list[list.length] = arguments[k];
      return new.target === undefined ? rapply(target, thisArg, list) : rconstruct(target, list, new.target === f ? target : new.target);
    };
    var n = target.length, name = target.name;
    name = typeof name === 'string' ? name : '';
    chars(name.length);
    // The language's length: the target's, made a whole number, less the bound arguments, at least 0 (R3a.3-4).
    var len = typeof n !== 'number' ? 0 : n === Infinity ? Infinity : toInt(n) - bound.length;
    fixedProp(f, 'length', len > 0 ? len : 0);
    fixedProp(f, 'name', 'bound ' + name);
    return f;
  } }.bind, 1);
  // Buffers: by their bytes, before (R3a.1-1); a slice by the bytes it copies, known from the numbers before.
  [[AB, 'ArrayBuffer'], [typeof SharedArrayBuffer === 'function' ? SharedArrayBuffer : undefined, 'SharedArrayBuffer']].forEach(function (pair) {
    var Real = pair[0], name = pair[1];
    if (Real === undefined) return;
    var P = Real.prototype, blen = gd(P, 'byteLength').get, realSlice = P.slice;
    function Buffer(length, options) {
      if (new.target === undefined) return rapply(Real, undefined, []);
      var n = sizeOf(length), args = [n], most = n;
      if (isObj(options)) { var m = options.maxByteLength; if (m !== undefined) { m = sizeOf(m); args[1] = { maxByteLength: m }; if (m > most) most = m; } }
      alloc(most);
      return rconstruct(Real, args, new.target === Buffer ? Real : new.target);
    }
    defProp(Buffer, 'name', { value: name, configurable: true });
    defProp(Buffer, 'length', { value: 1, configurable: true });
    defProp(Buffer, 'prototype', { value: P, writable: false, enumerable: false, configurable: false });
    defProp(P, 'constructor', { value: Buffer, writable: true, configurable: true });
    setProto(Buffer, getProto(Real));
    if (typeof Real.isView === 'function') defProp(Buffer, 'isView', { value: Real.isView, writable: true, configurable: true });
    defProp(Buffer, symSpecies, { get: speciesGetter, configurable: true });
    put(P, 'slice', { slice(a, b) {
      var len = rapply(blen, this, []), x = num(a), y = num(b);
      var from = x === undefined ? 0 : rel(x, len), to = y === undefined ? len : rel(y, len);
      if (to > from) bytes(to - from);
      return rapply(realSlice, this, [x, y]);
    } }.slice, 2);
    ['resize', 'grow', 'transfer', 'transferToFixedLength'].forEach(function (k) {
      var f = P[k];
      if (typeof f !== 'function') return;
      put(P, k, { [k](n) { var size = n === undefined ? rapply(blen, this, []) : sizeOf(n); alloc(size); return rapply(f, this, n === undefined ? [] : [size]); } }[k], f.length);
    });
    G[name] = Buffer;
    defProp(G, name, { enumerable: false });
  });
  // Typed arrays: made from a length by their bytes; from another typed array by its bytes, and by its elements when
  // they are converted to another element type (R3a.2-1); from an iterable or an array-like through a list built in a
  // fueled loop, read once (R3a.1-2). %TypedArray%.from and of are written in JavaScript, so each element is a step of fuel.
  var TA = getProto(Int8Array), abLen = gd(AB.prototype, 'byteLength').get, sabLen = typeof SharedArrayBuffer === 'function' ? gd(SharedArrayBuffer.prototype, 'byteLength').get : null;
  function isBuffer(v) { try { rapply(abLen, v, []); return true; } catch (e) { if (!sabLen) return false; try { rapply(sabLen, v, []); return true; } catch (x) { return false; } } }
  function isTyped(v) { return rapply(taTag, v, []) !== undefined; }
  function listFrom(src) { var fn = method(src, symIter); return fn !== undefined ? valuesOf(src, fn) : listOf(toObject(src)); }
  ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float16Array', 'Float32Array', 'Float64Array'].forEach(function (name) {
    var Real = G[name];
    if (typeof Real !== 'function') return;
    var bpe = Real.BYTES_PER_ELEMENT;
    var W = function (a, b, c) {
      if (new.target === undefined) return rapply(Real, undefined, []);
      var nt = new.target === W ? Real : new.target;
      if (!isObj(a)) { var n = sizeOf(a); alloc(n * bpe); return rconstruct(Real, [n], nt); }
      // A typed array, then a buffer, as the language tells them apart (no object is both); an array is neither, and is
      // told so without the buffer's brand check, which throws (R3a.3-5 (1)).
      if (isTyped(a)) { var len = rapply(taLength, a, []); bytes(len * bpe); if (rapply(taTag, a, []) !== name) conversions(len); return rconstruct(Real, [a], nt); }
      if (!isArr(a) && isBuffer(a)) return rconstruct(Real, arguments, nt);
      var vals = listFrom(a);
      bytes(vals.length * bpe);
      var t = rconstruct(Real, [vals.length], nt);
      for (var i = 0; i < vals.length; i++) t[i] = vals[i];
      return t;
    };
    defProp(W, 'name', { value: name, configurable: true });
    defProp(W, 'length', { value: 3, configurable: true });
    defProp(W, 'prototype', { value: Real.prototype, writable: false, enumerable: false, configurable: false });
    defProp(W, 'BYTES_PER_ELEMENT', { value: bpe, writable: false, enumerable: false, configurable: false });
    defProp(Real.prototype, 'constructor', { value: W, writable: true, configurable: true });
    setProto(W, TA);
    G[name] = W;
    defProp(G, name, { enumerable: false });
  });
  put(TA, 'from', { from(src, mapFn, thisArg) {
    var C = this;
    if (!isConstructor(C)) throw new TypeErr('not a constructor');
    if (mapFn !== undefined && typeof mapFn !== 'function') throw new TypeErr('not a function');
    var vals = listFrom(src), t = rconstruct(C, [vals.length]);
    if (!isTyped(t)) throw new TypeErr('not a TypedArray');
    for (var i = 0; i < vals.length; i++) t[i] = mapFn ? rapply(mapFn, thisArg, [vals[i], i]) : vals[i];
    return t;
  } }.from, 1);
  put(TA, 'of', { of() { var C = this; if (!isConstructor(C)) throw new TypeErr('not a constructor'); var t = rconstruct(C, [arguments.length]); if (!isTyped(t)) throw new TypeErr('not a TypedArray'); for (var i = 0; i < arguments.length; i++) t[i] = arguments[i]; return t; } }.of, 0);
  // Array.from in JavaScript: an iterable stepped, or an array-like read once, an element a step (R3a.1-2).
  put(ArrayC, 'from', { from(items, mapFn, thisArg) {
    var C = this, mapping = mapFn !== undefined;
    if (mapping && typeof mapFn !== 'function') throw new TypeErr('not a function');
    if (items === null || items === undefined) throw new TypeErr('not an object');
    var fn = method(items, symIter), A, k = 0;
    if (fn !== undefined) {
      A = isConstructor(C) ? rconstruct(C, []) : [];
      var it = rapply(fn, items, []);
      if (!isObj(it)) throw new TypeErr('not an object');
      var next = it.next;
      for (;;) {
        var r = rapply(next, it, []);
        if (!isObj(r)) throw new TypeErr('iterator must return an object');
        if (r.done) break;
        var v = r.value;
        if (mapping) { try { v = rapply(mapFn, thisArg, [v, k]); } catch (e) { var ret = it['return']; if (typeof ret === 'function') try { rapply(ret, it, []); } catch (x) {} throw e; } }
        dataProp(A, k, v);
        k++;
      }
      A.length = k;
      return A;
    }
    var o = toObject(items), len = toLength(o.length);
    A = isConstructor(C) ? rconstruct(C, [len]) : new ArrayC(len);
    for (; k < len; k++) { var x = o[k]; dataProp(A, k, mapping ? rapply(mapFn, thisArg, [x, k]) : x); }
    A.length = len;
    return A;
  } }.from, 1);
  // A native loop that takes an iterator (new Set(xs), a spread) calls its next method: make each step a call of a
  // JavaScript function, which uses fuel; the Map and Set iterators too (R3a.1-1).
  [getProto([][symIter]()), getProto(''[symIter]()), getProto(new Map()[symIter]()), getProto(new Set()[symIter]())].forEach(function (IP) {
    var nextF = IP.next;
    put(IP, 'next', { next() { return rapply(nextF, this, arguments); } }.next, 0);
  });
  // A Map's or a Set's own loops (forEach, and the set methods that walk this set) by its size, before.
  [Map, Set].forEach(function (C) {
    var P = C.prototype, size = gd(P, 'size').get;
    ['forEach', 'isDisjointFrom', 'isSubsetOf', 'isSupersetOf', 'intersection', 'difference', 'symmetricDifference', 'union'].forEach(function (k) {
      var f = P[k];
      if (typeof f !== 'function') return;
      put(P, k, { [k]() { var n = 0; try { n = rapply(size, this, []); } catch (e) {} items(n); return rapply(f, this, arguments); } }[k], f.length);
    });
  });

  // The answer's lists are records with no prototype and a count beside them, and the answer's text is written here
  // from primitives only (TR3a-1, D-95): an index set on a plain array would run a setter a bot put on
  // Array.prototype, and the native JSON of an array reads toJSON from Array.prototype. stringify is given only a
  // text, a number, a boolean or null, for which the language reads no toJSON.
  var out = objCreate(null), nOut = 0, logs = objCreate(null), nLogs = 0, logCount = 0;
  function listText(rec, k) { var t = '['; for (var i = 0; i < k; i++) t += (i ? ',' : '') + stringify(rec[i]); return t + ']'; }
  function commandsText() { var t = '['; for (var i = 0; i < nOut; i++) t += (i ? ',' : '') + listText(out[i], out[i].n); return t + ']'; }
  function answer(head, over, tail) { return '[' + head + ',' + listText(logs, nLogs) + ',' + (over ? 'true' : 'false') + (tail ? ',"E"' : '') + ']'; }
  function cut(v, n) { return v.length > n ? rapply(sliceS, v, [0, n]) : v; }
  /** A thrown value as [message, line], read here so a huge string is never copied out of the interpreter. */
  function describe(e) {
    try {
      // A symbol's description and a function's text can be megabytes: fixed words (R1.1-8).
      if (typeof e === 'symbol') return ['The bot threw a symbol', null];
      if (typeof e === 'function') return ['The bot threw a function', null];
      if (e === null || typeof e !== 'object') {
        return [typeof e === 'string' ? 'The bot threw ' + stringify(cut(e, 200)) : cut('The bot threw ' + Str(e), 214), null];
      }
      var name = e.name, message = e.message, stack = e.stack, line = null;
      if (typeof stack === 'string') {
        stack = cut(stack, 4000);
        var at = rapply(indexS, stack, ['${BOT_FILE}:']);
        if (at >= 0) { line = pInt(rapply(sliceS, stack, [at + ${BOT_FILE.length + 1}]), 10); if (line !== line) line = null; }
      }
      return [cut((typeof name === 'string' ? cut(name, 100) : 'Error') + ': ' + (typeof message === 'string' ? cut(message, 300) : ''), 300), line];
    } catch (x) {
      return ['The bot threw an error.', null];
    }
  }
  var rng = (${seed >>> 0} ^ ${side === 0 ? 0x85ebca6b : 0x9e3779b9}) >>> 0;
  function next() { rng = (rng + 0x6d2b79f5) >>> 0; var t = rng; t = imul(t ^ (t >>> 15), t | 1); t ^= t + imul(t ^ (t >>> 7), t | 61); return (t ^ (t >>> 14)) >>> 0; }
  /** Text of a value for a log line: a symbol's is charged, as String's is. */
  function text(v) { return typeof v === 'symbol' ? symText(v) : Str(v); }
  function fmt(v) { if (typeof v === 'string') return v; try { var s = chargedStringify(v); return s === undefined ? text(v) : s; } catch (e) { return text(v); } }
  /**
   * What a command keeps of an argument: a number, a boolean, null or a text of at most 64 characters; anything else
   * becomes null, which the host refuses as it refused the value itself (engine.ts, checkCommand). So the runner's own
   * JSON of the commands never walks an object of the bot's after the call (R3a.1-7).
   */
  function arg(v) { return v === null || typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 64) ? v : null; }
  var api = Object.freeze({
      ${apiMethods},
      random: function random(n) { if (typeof n !== 'number' || !(n >= 1) || n > 4294967295 || n % 1 !== 0) return 0; return next() % n; },
      log: function log() {
        if (logCount >= ${limits.logLinesPerMatch}) { logCount++; return; }
        var s = '';
        for (var i = 0; i < arguments.length; i++) s += (i ? ' ' : '') + fmt(arguments[i]);
        logs[nLogs++] = s.length > ${limits.logLineChars} ? rapply(sliceS, s, [0, ${limits.logLineChars}]) : s;
        logCount++;
      }
  });
  // kind 0: load (onStart); 1: a tick; 2: the log lines of the call that ran out of fuel.
  return function run(kind, json) {
    if (kind === 2) return answer('[]', logCount > ${limits.logLinesPerMatch}, false);
    out = objCreate(null); nOut = 0; logs = objCreate(null); nLogs = 0;
    var arg = parse(json), failed = null;
    if (kind === 0 && typeof onTick !== 'function') return 'N';
    try {
      if (kind === 0) {
        if (typeof onStart === 'function') onStart(arg);
        // An async onStart is an object here (no Promise, D-24): say so rather than skip it.
        else if (typeof onStart === 'object' && onStart !== null) throw new TypeErr('onStart is not a function');
      }
      else onTick(arg, api);
    } catch (e) {
      failed = describe(e);
    }
    try { new AB(${MEMORY_PROBE_BYTES}); } catch (e) { return 'M'; }
    if (failed) return answer(listText(failed, 2), logCount > ${limits.logLinesPerMatch}, true);
    return answer(commandsText(), logCount > ${limits.logLinesPerMatch}, false);
  };
})()`;
}

function lineOf(stack: string | null): number | null {
  if (!stack) return null;
  const at = stack.indexOf(`${BOT_FILE}:`);
  if (at < 0) return null;
  const n = parseInt(stack.slice(at + BOT_FILE.length + 1), 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * A call's error when the browser's own stack ran out inside the interpreter, before maxStackBytes stopped the
 * recursion (AC-92, CR-29). The call's status stays 'memory', so the bot forfeits as before; the page says why.
 */
export const HOST_STACK_ERROR = 'InternalError: stack overflow (the bot recursed deeper than this browser allows)';

/** The host's own stack error's words: Chromium's, WebKit's (with a full stop) and Firefox's. */
const HOST_STACK_MESSAGES: readonly string[] = ['Maximum call stack size exceeded', 'Maximum call stack size exceeded.', 'too much recursion'];

/** The host's own stack error: "Maximum call stack size exceeded" (Chromium, WebKit) or "too much recursion" (Firefox). */
export function isHostStackError(e: unknown): boolean {
  try {
    if (typeof e !== 'object' || e === null) return false;
    const { name, message } = e as { name?: unknown; message?: unknown };
    return (name === 'RangeError' || name === 'InternalError') && typeof message === 'string' && HOST_STACK_MESSAGES.includes(message);
  } catch {
    return false;
  }
}

export class BotSandbox {
  private readonly rt: QuickJSRuntime;
  private readonly vm: QuickJSContext;
  private run: QuickJSHandle | null = null;
  private used = 0;
  private limit = Infinity;
  private interrupted = false;
  private logLines = 0;
  private logCut = false;
  private readonly limits: SandboxLimits;
  private readonly refused: () => number;
  /** True while the stack is at one byte after a stop (the interrupt handler); fresh() restores it. */
  private stackShrunk = false;
  /** True when the source holds the word `async`: a "not a function" error then says why (D-24). */
  private usesAsync = false;
  /** True when the source calls `import(`. */
  private usesImport = false;
  private readonly expectFreeAbort: () => void;

  private constructor(qjs: BotModule, limits: SandboxLimits) {
    this.limits = limits;
    this.refused = qjs.refusedGrowths ?? (() => 0);
    this.expectFreeAbort = qjs.expectFreeAbort ?? (() => {});
    this.rt = qjs.newRuntime();
    this.rt.setMemoryLimit(limits.memoryLimitBytes);
    this.rt.setMaxStackSize(limits.maxStackBytes);
    this.rt.setInterruptHandler(() => {
      this.used++;
      if (this.used > this.limit) {
        if (!this.interrupted) {
          this.interrupted = true;
          // Once the fuel is spent, no new call can start (R1.3-1): a native step that discards an error (an iterator's
          // return() under a throw, a spread, Object.fromEntries) can swallow the stop, and a loop around it would then
          // run on for ever. With the stack at one byte, every call the bot makes after the stop fails at once, so the
          // next stop lands in a frame that was already running and nothing swallows it. The host restores the stack
          // before its next call into the interpreter (fresh()).
          this.rt.setMaxStackSize(1);
          this.stackShrunk = true;
        }
        return true;
      }
      return false;
    });
    this.vm = this.rt.newContext({ intrinsics: BOT_INTRINSICS });
  }

  /** Before each call into the interpreter: no stop pending, and the stack back to rules.maxStackBytes after a stop. */
  private fresh(): void {
    this.interrupted = false;
    if (this.stackShrunk) {
      this.rt.setMaxStackSize(this.limits.maxStackBytes);
      this.stackShrunk = false;
    }
  }

  /**
   * Loads a bot: the BigInt check, the source, then `onStart(info)`, all within
   * rules.fuelAtLoad. A failure here means no match starts (AC-13).
   */
  static load(
    qjs: BotModule,
    source: string,
    opts: { seed: number; side: 0 | 1; info: unknown; limits?: SandboxLimits },
  ): { ok: true; sandbox: BotSandbox } | LoadFailure {
    const bigLine = findBigIntLiteral(source);
    if (bigLine !== null) return { ok: false, status: 'bigint', error: { message: 'BigInt numbers (like 10n) are not available to bots.', line: bigLine } };
    const sb = new BotSandbox(qjs, opts.limits ?? RULE_LIMITS);
    try {
      return sb.loadInside(source, opts);
    } catch {
      sb.dispose();
      return { ok: false, status: 'memory', error: { message: 'The bot ran out of memory while loading.', line: null } };
    }
  }

  private loadInside(source: string, opts: { seed: number; side: 0 | 1; info: unknown }): { ok: true; sandbox: BotSandbox } | LoadFailure {
    const boot = this.vm.evalCode(bootstrap(opts.seed, opts.side, this.limits), 'bootstrap.js');
    if (boot.error) {
      boot.error.dispose();
      this.dispose();
      return { ok: false, status: 'error', error: { message: 'The sandbox could not start.', line: null } };
    }
    this.run = boot.value;
    this.used = 0;
    this.limit = this.limits.fuelAtLoad;
    this.fresh();
    this.usesAsync = ASYNC_WORD.test(source);
    this.usesImport = callsImport(source);
    // A growth refused while the top level runs is out of memory, even when the source caught the error (D-3, R1.3-6).
    const refusedBefore = this.refused();
    // Always a script: a source that starts with `export` or `import` is a syntax error with its line, never a module whose onTick is not global.
    const r = this.vm.evalCode(source, BOT_FILE, { type: 'global' });
    const grew = this.refused() !== refusedBefore;
    if (r.error) {
      const f = this.failure(r.error);
      this.dispose();
      if (grew) return { ok: false, status: 'memory', error: { message: 'The bot ran out of memory.', line: f.error.line } };
      return f.status === 'error' && f.error.message.startsWith('SyntaxError') ? { ok: false, status: 'syntax', error: f.error } : f;
    }
    r.value.dispose();
    if (grew) {
      this.dispose();
      return { ok: false, status: 'memory', error: { message: 'The bot ran out of memory.', line: null } };
    }
    // A top level that was stopped does not start, however it ended: a native step that discards errors can swallow
    // the stop and let the source finish (R1.F1-1).
    if (this.interrupted) {
      this.dispose();
      return { ok: false, status: 'fuel', error: { message: 'The bot used its whole time budget while loading.', line: null } };
    }
    const start = this.call(0, JSON.stringify(opts.info));
    if (start.status === 'error' && start.error?.message === NO_ON_TICK) {
      this.dispose();
      return { ok: false, status: 'error', error: { message: this.usesAsync ? NO_ON_TICK_ASYNC : NO_ON_TICK, line: null } };
    }
    if (start.status !== 'ok') {
      this.dispose();
      const why = start.status === 'fuel' ? 'The bot used its whole time budget while loading.' : 'The bot could not start.';
      return { ok: false, status: start.status, error: start.error ?? { message: why, line: null } };
    }
    return { ok: true, sandbox: this };
  }

  private failure(err: QuickJSHandle): LoadFailure {
    if (this.interrupted) {
      err.dispose();
      return { ok: false, status: 'fuel', error: { message: 'The bot used its whole time budget while loading.', line: null } };
    }
    const e = this.readError(err);
    if (e.message === 'InternalError: out of memory') return { ok: false, status: 'memory', error: { message: 'The bot ran out of memory.', line: e.line } };
    return { ok: false, status: 'error', error: this.explained(e) };
  }

  /**
   * A "not a function" error in a source that holds `async` gets the reason a call of an async function fails here
   * (D-24), and in a source that calls `import(` the reason that fails. "Not a function" covers QuickJS's own words,
   * the walkers' ("object is not a function", an async callback, R1.F1-2), `onStart`, and the sorts' comparison.
   */
  private explained(e: BotError): BotError {
    const m = e.message;
    const notCallable = m.startsWith('TypeError: ') && (m.endsWith('not a function') || m === NOT_A_COMPARISON);
    // `"abc".replace("b", async function () {})`: the async function is an object to convert, not a function to call.
    if (m === NOT_A_PRIMITIVE && this.usesAsync) return { message: `${m}. ${NO_ASYNC}`, line: e.line };
    if (!notCallable) return e;
    if (this.usesAsync) return { message: `${m}. ${NO_ASYNC}`, line: e.line };
    if (this.usesImport && m === NOT_A_FUNCTION) return { message: `${m}. ${NO_IMPORT}`, line: e.line };
    return e;
  }

  /** True when the bot's source holds the word `async` (the page adds ASYNC_MEMORY to a memory forfeit). */
  get mentionsAsync(): boolean {
    return this.usesAsync;
  }

  /** Reads a thrown value's name, message and line, with one more unit of fuel for any getter it runs. */
  private readError(err: QuickJSHandle): BotError {
    const vm = this.vm;
    this.limit = this.used + 1;
    try {
      // null first: its typeof is "object" too (the tick's own reader says the same words).
      if (vm.typeof(err) === 'object' && vm.sameValue(err, vm.null)) return { message: 'The bot threw null', line: null };
      const type = vm.typeof(err);
      if (type !== 'object') {
        // Nothing thrown is copied out whole: a symbol's description or a function's text can be megabytes (R1.1-8).
        if (type === 'string') {
          const lenH = vm.getProp(err, 'length');
          const len = vm.getNumber(lenH);
          lenH.dispose();
          if (len > 200) return { message: TOO_LONG_THROW, line: null };
          return { message: `The bot threw ${JSON.stringify(vm.getString(err))}`, line: null };
        }
        if (type === 'number') return { message: `The bot threw ${String(vm.getNumber(err))}`, line: null };
        if (type === 'boolean') return { message: `The bot threw ${vm.dump(err) === true ? 'true' : 'false'}`, line: null };
        if (type === 'undefined') return { message: 'The bot threw undefined', line: null };
        return { message: `The bot threw a ${type === 'function' ? 'function' : 'symbol'}`, line: null };
      }
      // A string is copied out only when it is short: a thrown object with megabytes of text costs the host nothing.
      const str = (key: string, max: number): string | null | typeof LONG => {
        const h = vm.getProp(err, key);
        try {
          if (vm.typeof(h) !== 'string') return null;
          const lenH = vm.getProp(h, 'length');
          const len = vm.getNumber(lenH);
          lenH.dispose();
          return len <= max ? vm.getString(h) : LONG;
        } finally {
          h.dispose();
        }
      };
      const name = str('name', 100);
      const message = str('message', 300);
      const stackRead = str('stack', 4000);
      const stack = stackRead === LONG ? null : stackRead;
      if (name === LONG || message === LONG) return { message: TOO_LONG_ERROR, line: lineOf(stack) };
      const text = `${name ?? 'Error'}: ${message ?? ''}`.slice(0, 300);
      return { message: text, line: lineOf(stack) };
    } catch {
      return { message: 'The bot threw an error.', line: null };
    } finally {
      err.dispose();
    }
  }

  /** Set once the interpreter itself has failed (its memory is full): every later call is out of memory. */
  private broken = false;

  private call(kind: 0 | 1, json: string): CallResult {
    const fuelAtStart = this.used;
    if (this.broken) return { status: 'memory', commands: [], logs: [], error: { message: 'The bot ran out of memory.', line: null }, fuel: 0 };
    const refusedBefore = this.refused();
    try {
      const r = this.callInside(kind, json, fuelAtStart);
      // A refused growth wins over everything, "fuel" included: the bot is out of memory (D-3, R1.3-6).
      if (this.refused() === refusedBefore) return r;
      return { status: 'memory', commands: [], logs: r.logs, error: { message: 'The bot ran out of memory.', line: r.error?.line ?? null }, fuel: r.fuel };
    } catch (e) {
      // The host's side of the interpreter failed: with every input checked, only a full memory does that, or, in a
      // browser, its own stack for the worker running out before maxStackBytes stops the recursion (AC-92, CR-29).
      // Either way the interpreter is left broken and the bot forfeits ('memory', so the replay and the hub's output
      // stay as they were); only the words differ, and the page reads them (src/ui/app.ts).
      this.broken = true;
      const message = isHostStackError(e) ? HOST_STACK_ERROR : 'The bot ran out of memory.';
      return { status: 'memory', commands: [], logs: [], error: { message, line: null }, fuel: this.used - fuelAtStart };
    }
  }

  private callInside(kind: 0 | 1, json: string, fuelAtStart: number): CallResult {
    const vm = this.vm;
    this.fresh();
    const k = vm.newNumber(kind);
    const j = vm.newString(json);
    const r = vm.callFunction(this.run as QuickJSHandle, vm.undefined, k, j);
    k.dispose();
    j.dispose();
    const fuel = this.used - fuelAtStart;
    if (r.error) {
      if (this.interrupted) {
        r.error.dispose();
        return { status: 'fuel', commands: [], logs: this.logsOfStoppedCall(), error: null, fuel };
      }
      const e = this.readError(r.error);
      const memory = e.message === 'InternalError: out of memory';
      return { status: memory ? 'memory' : 'error', commands: [], logs: [], error: memory ? { message: 'The bot ran out of memory.', line: e.line } : this.explained(e), fuel };
    }
    const h = r.value;
    try {
      if (vm.typeof(h) !== 'string') return { status: 'error', commands: [], logs: [], error: { message: 'The bot sandbox gave no answer.', line: null }, fuel };
      const lenH = vm.getProp(h, 'length');
      const len = vm.getNumber(lenH);
      lenH.dispose();
      if (len > MAX_ANSWER_CHARS) return { status: 'error', commands: [], logs: [], error: { message: 'The bot gave too many commands in one tick.', line: null }, fuel };
      // Some native steps turn the stop into an ordinary error a catch can see, or discard it (an iterator's return()
      // under a throw), so a call that was stopped is over budget however it ended. This comes before 'M': after a
      // stop the runner's own memory probe cannot start either (the stack is at one byte).
      if (this.interrupted) return { status: 'fuel', commands: [], logs: this.logsOfStoppedCall(), error: null, fuel };
      const text = vm.getString(h);
      if (text === 'M') return { status: 'memory', commands: [], logs: [], error: { message: 'The bot ran out of memory.', line: null }, fuel };
      if (text === 'N') return { status: 'error', commands: [], logs: [], error: { message: NO_ON_TICK, line: null }, fuel };
      return this.parseAnswer(text, fuel);
    } finally {
      h.dispose();
    }
  }

  /** The lines a call logged before the fuel stopped it (AC-14 shows them beside the tick), with one unit of fuel to read them. */
  private logsOfStoppedCall(): string[] {
    const vm = this.vm;
    this.limit = this.used + 1;
    this.fresh();
    const k = this.vm.newNumber(2);
    const j = this.vm.newString('');
    const r = this.vm.callFunction(this.run as QuickJSHandle, this.vm.undefined, k, j);
    k.dispose();
    j.dispose();
    if (r.error) {
      r.error.dispose();
      return [];
    }
    try {
      if (vm.typeof(r.value) !== 'string') return [];
      // The same limit as every answer: the host never copies a long string out (D-18).
      const lenH = vm.getProp(r.value, 'length');
      const len = vm.getNumber(lenH);
      lenH.dispose();
      if (len > MAX_ANSWER_CHARS) return [];
      const parsed = this.readAnswer(vm.getString(r.value));
      return parsed ? this.keepLogs(parsed[1], parsed[2]) : [];
    } finally {
      r.value.dispose();
    }
  }

  private readAnswer(text: string): unknown[] | null {
    let v: unknown;
    try {
      v = JSON.parse(text);
    } catch {
      v = null;
    }
    return Array.isArray(v) && Array.isArray(v[0]) && Array.isArray(v[1]) ? v : null;
  }

  /** The match's cap on lines, applied to the lines a call delivered. */
  private keepLogs(lines: unknown, cutInside: unknown): string[] {
    const logs: string[] = [];
    for (const line of lines as unknown[]) {
      if (this.logLines >= this.limits.logLinesPerMatch) {
        this.logCut = true;
        break;
      }
      logs.push(String(line).slice(0, this.limits.logLineChars));
      this.logLines++;
    }
    if (cutInside === true) this.logCut = true;
    return logs;
  }

  private parseAnswer(text: string, fuel: number): CallResult {
    const v = this.readAnswer(text);
    if (!v) return { status: 'error', commands: [], logs: [], error: { message: 'The bot sandbox gave an answer it could not read.', line: null }, fuel };
    const logs = this.keepLogs(v[1], v[2]);
    if (v[3] === 'E') {
      // The bot threw: [message, line] read inside the interpreter.
      const [message, line] = v[0] as [unknown, unknown];
      const msg = typeof message === 'string' ? message.slice(0, 300) : 'The bot threw an error.';
      const ln = typeof line === 'number' && Number.isInteger(line) && line > 0 ? line : null;
      if (msg === 'InternalError: out of memory') return { status: 'memory', commands: [], logs, error: { message: 'The bot ran out of memory.', line: ln }, fuel };
      return { status: 'error', commands: [], logs, error: this.explained({ message: msg, line: ln }), fuel };
    }
    return { status: 'ok', commands: v[0] as unknown[], logs, error: null, fuel };
  }

  /** One tick: `onTick(view, api)` within rules.fuelPerTick. */
  tick(viewJson: string): CallResult {
    this.limit = this.used + this.limits.fuelPerTick;
    return this.call(1, viewJson);
  }

  /** True once the bot has logged more than the match allows ("Log cut off", AC-14). */
  get logWasCut(): boolean {
    return this.logCut;
  }

  /** Runs any source in this sandbox with the per-tick budget and returns its value as JSON (tests and the spike use it). */
  evalForTest(code: string): { ok: true; json: string } | { ok: false; status: CallStatus; error: BotError | null } {
    this.limit = this.used + this.limits.fuelPerTick;
    this.fresh();
    // Code run here counts as the bot's own source for the words and the free-time check (dispose).
    this.usesAsync ||= ASYNC_WORD.test(code);
    this.usesImport ||= callsImport(code);
    const r = this.vm.evalCode(code, BOT_FILE);
    if (r.error) {
      if (this.interrupted) {
        r.error.dispose();
        return { ok: false, status: 'fuel', error: null };
      }
      const e = this.readError(r.error);
      return { ok: false, status: e.message === 'InternalError: out of memory' ? 'memory' : 'error', error: e };
    }
    const d = this.vm.dump(r.value);
    r.value.dispose();
    return { ok: true, json: JSON.stringify(d) ?? 'undefined' };
  }

  dispose(): void {
    // Only then is QuickJS's failed check on freeing the runtime expected, and its line dropped (R1.F1-4 (4)).
    if (this.usesAsync || this.usesImport) this.expectFreeAbort();
    try {
      this.run?.dispose();
      this.run = null;
      this.vm.dispose();
      this.rt.dispose();
    } catch {
      // A failed interpreter cannot always free itself; its module and memory go with the sandbox.
    }
  }
}
