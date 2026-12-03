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
/** A module from createSandbox: its memory's maximum in bytes (R3a.1-6), the growths it refused, and the free-time line. */
export type BotModule = QuickJSWASMModule & { memoryMaxBytes?: number; refusedGrowths?: () => number; expectFreeAbort?: () => void };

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
function bootstrap(seed: number, side: number, limits: SandboxLimits): string {
  const apiMethods = API_NAMES.filter((n) => n !== 'random' && n !== 'log')
    .map((n) => `${n}: function () { var c = [${JSON.stringify(n)}]; for (var i = 0; i < arguments.length && i < 4; i++) c[c.length] = arguments[i]; out[out.length] = c; }`)
    .join(',\n      ');
  return `(function () {
  'use strict';
  var G = globalThis;
  var parse = JSON.parse, stringify = JSON.stringify, imul = Math.imul, AB = ArrayBuffer, Str = String;
  var rapply = Reflect.apply, sliceS = String.prototype.slice, indexS = String.prototype.indexOf, pInt = parseInt, defProp = Object.defineProperty;
  var RealDate = G.Date, dateUTC = RealDate.UTC, realParse = RealDate.parse;
  var codeAt = String.prototype.charCodeAt, timeOf = RealDate.prototype.valueOf, symPrim = Symbol.toPrimitive;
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
  function safeParse(s) { s = Str(s); return zoned(s) || dateOnly(s) || gmt(s) ? realParse(s) : NaN; }
  /** The language's ToPrimitive with no hint, done here so a text without a zone never reaches the real constructor. */
  function toPrimitive(v) {
    var p = v[symPrim];
    if (p !== undefined && p !== null) {
      var r = rapply(p, v, ['default']);
      if (r === null || (typeof r !== 'object' && typeof r !== 'function')) return r;
      throw new TypeError('Cannot convert object to primitive value');
    }
    var names = ['valueOf', 'toString'];
    for (var i = 0; i < 2; i++) {
      var f = v[names[i]];
      if (typeof f === 'function') {
        var x = rapply(f, v, []);
        if (x === null || (typeof x !== 'object' && typeof x !== 'function')) return x;
      }
    }
    throw new TypeError('Cannot convert object to primitive value');
  }
  function FrozenDate() {
    var a = arguments;
    if (!new.target) return new RealDate(0).toUTCString();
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
  function noCode() { throw new TypeError('Making code from a string is not available to bots'); }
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
  var noEval = { eval(x) { throw new TypeError('Making code from a string is not available to bots'); } }.eval;
  Object.defineProperty(G, 'eval', { value: noEval, writable: true, enumerable: false, configurable: true });

  function textCompare(a, b) { var x = Str(a), y = Str(b); return x < y ? -1 : x > y ? 1 : 0; }
  function numberCompare(a, b) { return a !== a ? (b !== b ? 0 : 1) : b !== b ? -1 : a < b ? -1 : a > b ? 1 : 0; }
  function mergeSort(list, cmp) {
    var n = list.length, tmp = new Array(n);
    for (var width = 1; width < n; width *= 2) {
      for (var lo = 0; lo < n; lo += 2 * width) {
        var mid = Math.min(lo + width, n), hi = Math.min(lo + 2 * width, n), i = lo, j = mid, k = lo;
        while (i < mid && j < hi) { var c = +cmp(list[j], list[i]); tmp[k++] = c < 0 ? list[j++] : list[i++]; }
        while (i < mid) tmp[k++] = list[i++];
        while (j < hi) tmp[k++] = list[j++];
      }
      var t = list; list = tmp; tmp = t;
    }
    return list;
  }
  function checkCmp(cmp) { if (cmp !== undefined && typeof cmp !== 'function') throw new TypeError('The comparison function must be either a function or undefined'); }
  function arraySort(cmp) {
    checkCmp(cmp);
    var o = Object(this), len = o.length >>> 0, vals = [], undef = 0, holes = 0;
    for (var i = 0; i < len; i++) { if (!(i in o)) holes++; else if (o[i] === undefined) undef++; else vals[vals.length] = o[i]; }
    var sorted = mergeSort(vals, cmp || textCompare), w = 0;
    for (var s = 0; s < sorted.length; s++) o[w++] = sorted[s];
    for (var u = 0; u < undef; u++) o[w++] = undefined;
    for (var h = 0; h < holes; h++) delete o[w++];
    return o;
  }
  function typedSort(cmp) {
    checkCmp(cmp);
    var vals = Array.prototype.slice.call(this), sorted = mergeSort(vals, cmp || numberCompare);
    for (var i = 0; i < sorted.length; i++) this[i] = sorted[i];
    return this;
  }
  var AP = Array.prototype, TP = Object.getPrototypeOf(Int8Array.prototype);
  Object.defineProperty(AP, 'sort', { value: arraySort, writable: true, configurable: true });
  if (AP.toSorted) Object.defineProperty(AP, 'toSorted', { value: function toSorted(cmp) { checkCmp(cmp); return arraySort.call(AP.slice.call(this), cmp); }, writable: true, configurable: true });
  Object.defineProperty(TP, 'sort', { value: typedSort, writable: true, configurable: true });
  if (TP.toSorted) Object.defineProperty(TP, 'toSorted', { value: function toSorted(cmp) { return typedSort.call(this.slice(), cmp); }, writable: true, configurable: true });

  // Array.prototype's walkers in JavaScript: each reads length once and every step uses fuel (bootstrap-arrays.ts, D-23).
  (${ARRAY_METHODS})(AP, rapply, defProp, Array.isArray, Array, Object, Str, Math.floor, Symbol.species, Symbol.isConcatSpreadable);
  // A typed array's built-ins walk its internal length, which no bot code can change in the middle, except by growing a
  // resizable buffer from a valueOf. So each first spends fuel for the most it can walk: the internal length, or the
  // buffer's maximum, one step of an empty loop for every ${FUEL_SCAN} elements (D-16, D-23).
  var MAX_LENGTH = 9007199254740991;
  function spend(n) {
    if (!(n > 0)) return;
    if (n > MAX_LENGTH) n = MAX_LENGTH;
    for (var i = 0; i < n; i += ${FUEL_SCAN}) {}
  }
  var gd = Object.getOwnPropertyDescriptor;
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
    var w = { [k]: function () { spend(mostOf(this)); return rapply(f, this, arguments); } }[k];
    defProp(w, 'length', { value: f.length, configurable: true });
    defProp(TP, k, { value: w, writable: true, configurable: true });
  });
  // CR-1, AC-89, D-49, D-53: a native built-in whose work the interrupt counter does not see is charged for it, in
  // steps of an empty loop (spend), from limits.json: before the work where its size is known, so a call too big for
  // the fuel is stopped before it starts, and after it otherwise. Each wrapper reads each argument once and hands the
  // native method only what it charged for: a primitive, or a list it built itself in a fueled loop (R3a.1-2). Some
  // are written whole in JavaScript, which counts its own steps. test/m3-core.test.ts walks everything a bot can reach
  // and fails on a native function that is on none of its lists (R3a.1-1).
  var NF = ${JSON.stringify(LIMITS.nativeFuel)};
  var STR_MAX = 1073741823;
  function charge(steps) { if (steps > 0) spend(steps * ${FUEL_SCAN}); }
  function chars(n) { charge(n / NF.charsPerStep); }
  function heavy(n) { charge(n / NF.jsonCharsPerStep); }
  function items(n) { charge(n * NF.stepsPerItem); }
  function bytes(n) { charge(n / NF.bytesPerStep); }
  function search(textLen, needleLen) { charge(textLen * (needleLen > 1 ? needleLen : 1) / NF.comparisonsPerStep); }
  function toStr(v) { if (typeof v === 'symbol') throw new TypeError('cannot convert symbol to string'); return Str(v); }
  function isObj(v) { return v !== null && (typeof v === 'object' || typeof v === 'function'); }
  function coercible(t, k) { if (t === null || t === undefined) throw new TypeError('String.prototype.' + k + ' called on null or undefined'); }
  function num(v) { return v === undefined ? v : +v; }
  function toLength(v) { var n = +v; if (!(n > 0)) return 0; n = Math.floor(n); return n > MAX_LENGTH ? MAX_LENGTH : n; }
  /** ToIndex's number, unchecked: a negative or huge size is passed on, for the native method to refuse as it does. */
  function sizeOf(v) { var n = v === undefined ? 0 : Math.trunc(+v); return n !== n ? 0 : n; }
  /** Bytes the interpreter will try to allocate: a size it refuses at once (negative, or over its memory limit) costs nothing (R3a.1-4). */
  function alloc(n) { if (n >= 0 && n <= ${limits.memoryLimitBytes}) bytes(n); }
  var symSpecies = Symbol.species, speciesGetter = gd({ get x() { return this; } }, 'x').get, symMatch = Symbol.match, symMatchAll = Symbol.matchAll, symSearch = Symbol.search, symSplit = Symbol.split, symReplace = Symbol.replace, symIter = Symbol.iterator;
  var RealRE = RegExp, REP = RealRE.prototype, reSource = gd(REP, 'source').get, reGlobal = gd(REP, 'global').get, rconstruct = Reflect.construct, RealProxy = Proxy, isArr = Array.isArray;
  /** A RegExp's brand, checked in constant time: the global flag's getter throws for anything else. */
  function hasMatcher(v) { if (!isObj(v) || v === REP) return false; try { rapply(reGlobal, v, []); return true; } catch (e) { return false; } }
  function isRegExp(v) { if (!isObj(v)) return false; var m = v[symMatch]; if (m !== undefined) return !!m; return hasMatcher(v); }
  /** GetMethod: a property read once, on a primitive too. */
  function method(v, sym) { var f = v[sym]; if (f === undefined || f === null) return undefined; if (typeof f !== 'function') throw new TypeError('not a function'); return f; }
  /** A list built in a fueled loop from an array-like, its length read once (CreateListFromArrayLike). */
  function listOf(a) { if (!isObj(a)) throw new TypeError('not an object'); var n = toLength(a.length), out = []; for (var i = 0; i < n; i++) out[i] = a[i]; return out; }
  /** An iterable's values, stepped in JavaScript (IterableToList), the iterator's next read once. */
  function valuesOf(obj, fn) {
    var it = rapply(fn, obj, []);
    if (!isObj(it)) throw new TypeError('not an object');
    var next = it.next, out = [];
    for (;;) { var r = rapply(next, it, []); if (!isObj(r)) throw new TypeError('iterator must return an object'); if (r.done) return out; out[out.length] = r.value; }
  }
  var probe = new RealProxy(function () {}, {});
  function isConstructor(C) { if (typeof C !== 'function') return false; try { rconstruct(probe, [], C); return true; } catch (e) { return false; } }
  /** Puts a method on obj with the native method's length; a method, so it has no prototype and is not a constructor. */
  function put(obj, k, w, len) { defProp(w, 'length', { value: len, configurable: true }); defProp(obj, k, { value: w, writable: true, configurable: true }); }
  var SP = String.prototype, orig = {};
  ['repeat', 'padStart', 'padEnd', 'concat', 'slice', 'substring', 'substr', 'indexOf', 'lastIndexOf', 'includes', 'startsWith', 'endsWith', 'split', 'replace', 'replaceAll', 'match', 'matchAll', 'search', 'localeCompare', 'normalize', 'toUpperCase', 'toLowerCase', 'toLocaleUpperCase', 'toLocaleLowerCase', 'trim', 'trimStart', 'trimEnd', 'isWellFormed', 'toWellFormed', 'anchor', 'big', 'blink', 'bold', 'fixed', 'fontcolor', 'fontsize', 'italics', 'link', 'small', 'strike', 'sub', 'sup'].forEach(function (k) { orig[k] = SP[k]; });
  var S = {
    repeat(count) {
      coercible(this, 'repeat'); var s = toStr(this), n = Math.trunc(+count); if (n !== n) n = 0;
      // Only a result the language will build is charged; a count it refuses is refused by it (R3a.1-4).
      if (n >= 0 && n < Infinity && s.length * n <= STR_MAX) chars(s.length * n);
      return rapply(orig.repeat, s, [n]);
    },
    padStart(maxLength, fill) { coercible(this, 'padStart'); return pad(this, 'padStart', maxLength, fill); },
    padEnd(maxLength, fill) { coercible(this, 'padEnd'); return pad(this, 'padEnd', maxLength, fill); },
    concat() { coercible(this, 'concat'); var s = toStr(this), args = [], n = s.length; for (var i = 0; i < arguments.length; i++) { args[i] = toStr(arguments[i]); n += args[i].length; } chars(n); return rapply(orig.concat, s, args); },
    slice(a, b) { coercible(this, 'slice'); var r = rapply(orig.slice, toStr(this), [num(a), num(b)]); chars(r.length); return r; },
    substring(a, b) { coercible(this, 'substring'); var r = rapply(orig.substring, toStr(this), [num(a), num(b)]); chars(r.length); return r; },
    substr(a, b) { coercible(this, 'substr'); var r = rapply(orig.substr, toStr(this), [num(a), num(b)]); chars(r.length); return r; },
    indexOf(x, p) { coercible(this, 'indexOf'); var s = toStr(this), x2 = toStr(x); search(s.length, x2.length); return rapply(orig.indexOf, s, [x2, num(p)]); },
    lastIndexOf(x, p) { coercible(this, 'lastIndexOf'); var s = toStr(this), x2 = toStr(x); search(s.length, x2.length); return rapply(orig.lastIndexOf, s, [x2, num(p)]); },
    includes(x, p) { coercible(this, 'includes'); return find(this, 'includes', x, p, true); },
    startsWith(x, p) { coercible(this, 'startsWith'); return find(this, 'startsWith', x, p, false); },
    endsWith(x, p) { coercible(this, 'endsWith'); return find(this, 'endsWith', x, p, false); },
    split(sep, limit) {
      coercible(this, 'split');
      if (sep !== undefined && sep !== null) { var f = method(sep, symSplit); if (f) return rapply(f, sep, [this, limit]); }
      var s = toStr(this), lim = limit === undefined ? 4294967295 : limit >>> 0, R = toStr(sep);
      if (sep !== undefined) search(s.length, R.length);
      var r = rapply(orig.split, s, [sep === undefined ? undefined : R, lim]);
      items(r.length);
      return r;
    },
    replace(pat, rep) { coercible(this, 'replace'); return replacing(this, 'replace', pat, rep); },
    replaceAll(pat, rep) {
      coercible(this, 'replaceAll');
      if (pat !== undefined && pat !== null && isRegExp(pat)) { var fl = pat.flags; coercible(fl, 'replaceAll'); if (rapply(indexS, toStr(fl), ['g']) < 0) throw new TypeError('regexp must have the global flag'); }
      return replacing(this, 'replaceAll', pat, rep);
    },
    match(re) { coercible(this, 'match'); return matching(this, re, symMatch, undefined); },
    matchAll(re) {
      coercible(this, 'matchAll');
      if (re !== undefined && re !== null && isRegExp(re)) { var fl = re.flags; coercible(fl, 'matchAll'); if (rapply(indexS, toStr(fl), ['g']) < 0) throw new TypeError('regexp must have the global flag'); }
      return matching(this, re, symMatchAll, 'g');
    },
    search(re) { coercible(this, 'search'); return matching(this, re, symSearch, undefined); },
    localeCompare(that) { coercible(this, 'localeCompare'); var s = toStr(this), t = toStr(that); chars(s.length + t.length); return rapply(orig.localeCompare, s, [t]); },
    normalize(form) { coercible(this, 'normalize'); var s = toStr(this), f = form === undefined ? undefined : toStr(form); chars(s.length); return rapply(orig.normalize, s, [f]); },
  };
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
    if (isRegExp(x)) throw new TypeError('regexp not supported');
    var x2 = toStr(x);
    if (whole) search(s.length, x2.length); else chars(x2.length);
    return rapply(orig[k], s, [x2, num(p)]);
  }
  function replacing(t, k, pat, rep) {
    if (pat !== undefined && pat !== null) { var f = method(pat, symReplace); if (f) return rapply(f, pat, [t, rep]); }
    var s = toStr(t), p = toStr(pat), r2 = typeof rep === 'function' ? rep : toStr(rep);
    search(s.length, p.length);
    var r = rapply(orig[k], s, [p, r2]);
    chars(r.length);
    return r;
  }
  function matching(t, re, sym, flags) {
    if (re !== undefined && re !== null) { var f = method(re, sym); if (f) return rapply(f, re, [t]); }
    var s = toStr(t), p = re === undefined ? '' : toStr(re);
    // A string pattern is compiled, as new RegExp would be: charged by its length (R3a.1-1).
    heavy(p.length);
    chars(s.length);
    var rx = flags === undefined ? rconstruct(RealRE, [p]) : rconstruct(RealRE, [p, flags]);
    return rx[sym](s);
  }
  // The text read once: the case methods, trim, the well-formed pair and Annex B's HTML methods.
  ['toUpperCase', 'toLowerCase', 'toLocaleUpperCase', 'toLocaleLowerCase', 'trim', 'trimStart', 'trimEnd', 'isWellFormed', 'toWellFormed', 'big', 'blink', 'bold', 'fixed', 'italics', 'small', 'strike', 'sub', 'sup'].forEach(function (k) {
    S[k] = { [k]() { coercible(this, k); var s = toStr(this); chars(s.length); return rapply(orig[k], s, []); } }[k];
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
  // RegExp: a pattern is compiled natively, by its length; the constructor and compile are charged for it (R3a.1-1).
  // A RegExp given as the pattern keeps its own source, which is what is charged; the native constructor reads its
  // Symbol.match again, which cannot change what it compiles (D-53).
  function RegExpW(pattern, flags) {
    var re = isRegExp(pattern);
    if (new.target === undefined && re && flags === undefined && pattern.constructor === RegExpW) return pattern;
    var P, F = flags;
    if (hasMatcher(pattern)) { P = pattern; heavy(rapply(reSource, pattern, []).length); }
    else if (re) { P = pattern.source; if (F === undefined) F = pattern.flags; P = P === undefined ? '' : toStr(P); heavy(P.length); }
    else { P = pattern === undefined ? '' : toStr(pattern); heavy(P.length); }
    if (F !== undefined) F = toStr(F);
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
    var P = pattern;
    if (hasMatcher(pattern)) heavy(rapply(reSource, pattern, []).length);
    else { P = pattern === undefined ? '' : toStr(pattern); heavy(P.length); }
    return rapply(realCompile, this, flags === undefined ? [P] : [P, isObj(flags) ? toStr(flags) : flags]);
  } }.compile, 2);
  // The source is escaped anew on every read, and toString reads it: by its length, after. The methods that build a
  // result from many matches charge it after: the text a replace made, the pieces of a split, a global match's list
  // (R3a.1-1). The matching itself is the regular-expression engine's, which polls the interrupt handler.
  defProp(REP, 'source', { get: gd({ get source() { var r = rapply(reSource, this, []); chars(r.length); return r; } }, 'source').get, enumerable: false, configurable: true });
  // exec copies each capture out of the text and scans it from lastIndex, which the engine polls only when it
  // backtracks: by the characters scanned and copied, after. A global or sticky expression starts at its lastIndex,
  // read here as the data property it is, so a valueOf is still called once, by exec itself. test, search, split,
  // replace, match and the matchAll iterator call exec through the property, as the language says, so they pay too.
  var realExec = REP.exec, reSticky = gd(REP, 'sticky').get;
  put(REP, 'exec', { exec(string) {
    var S = toStr(string), start = 0;
    if (hasMatcher(this) && (rapply(reGlobal, this, []) || rapply(reSticky, this, []))) {
      var li = gopd(this, 'lastIndex');
      if (li !== undefined && typeof li.value === 'number' && li.value > 0) start = li.value > S.length ? S.length : Math.floor(li.value);
    }
    var r = rapply(realExec, this, [S]);
    var n = (r === null ? S.length : r.index + r[0].length) - start;
    if (r !== null) for (var i = 0; i < r.length; i++) if (typeof r[i] === 'string') n += r[i].length;
    chars(n);
    return r;
  } }.exec, 1);
  var realRepl = REP[symReplace], realSplit = REP[symSplit], realMatchR = REP[symMatch];
  put(REP, symReplace, { [symReplace](s, rep) { var r = rapply(realRepl, this, arguments); if (typeof r === 'string') chars(r.length); return r; } }[symReplace], 2);
  put(REP, symSplit, { [symSplit](s, limit) { var r = rapply(realSplit, this, arguments); if (isArr(r)) items(r.length); return r; } }[symSplit], 2);
  put(REP, symMatch, { [symMatch](s) { var r = rapply(realMatchR, this, arguments); if (isArr(r)) items(r.length); return r; } }[symMatch], 1);
  G.RegExp = RegExpW;
  defProp(G, 'RegExp', { enumerable: false });
  // JSON: parse by the text's length, before; stringify visits every value through a replacer, a fueled call, and
  // charges each key and string, a String or Number object by its value (R3a.1-2); a replacer list is charged after.
  var realStringify = JSON.stringify, jsonParse = JSON.parse, strValueOf = SP.valueOf;
  // Only a String object can make long text: a Number or Boolean object serializes to a few characters. A String
  // object always has an own length that cannot be written or deleted, so an object without one is passed on as it
  // is, and only the rest pay for the brand check, which throws for anything else.
  function wrapperValue(x) {
    if (!isObj(x) || isArr(x)) return x;
    var d = gopd(x, 'length');
    if (d === undefined || d.writable !== false || d.configurable !== false) return x;
    try { rapply(strValueOf, x, []); } catch (e) { return x; }
    return toStr(x);
  }
  function jsonChars(n) { heavy(n); }
  defProp(JSON, 'parse', { value: { parse(text, reviver) { var t = toStr(text); jsonChars(t.length); return arguments.length > 1 ? rapply(jsonParse, JSON, [t, reviver]) : rapply(jsonParse, JSON, [t]); } }.parse, writable: true, configurable: true });
  function chargedStringify(value, replacer, space) {
    if (isArr(replacer)) {
      var len = +replacer.length, copy = [];
      if (!(len > 0)) len = 0;
      for (var i = 0; i < len; i++) defProp(copy, i, { value: replacer[i], writable: true, enumerable: true, configurable: true });
      var made = rapply(realStringify, JSON, [value, copy, space]);
      jsonChars(typeof made === 'string' ? made.length : 0);
      return made;
    }
    var user = typeof replacer === 'function' ? replacer : null;
    var visit = function (k, v) {
      jsonChars(k.length);
      var x = wrapperValue(user ? rapply(user, this, [k, v]) : v);
      if (typeof x === 'string') jsonChars(x.length);
      return x;
    };
    return rapply(realStringify, JSON, [value, visit, space]);
  }
  defProp(JSON, 'stringify', { value: { stringify(value, replacer, space) { return chargedStringify(value, replacer, space); } }.stringify, writable: true, configurable: true });
  // Listing an object's keys: by the number listed, after (a Proxy's list is charged in its trap, below).
  var rOwnKeys = Reflect.ownKeys, gopd = Object.getOwnPropertyDescriptor, rDefine = Reflect.defineProperty, rIsExt = Reflect.isExtensible, rPrevent = Reflect.preventExtensions, rGetProto = Reflect.getPrototypeOf, objCreate = Object.create, objDefine = Object.defineProperty;
  ['keys', 'values', 'entries', 'getOwnPropertyNames', 'getOwnPropertySymbols'].forEach(function (k) {
    var f = Object[k];
    put(Object, k, { [k](o) { var r = rapply(f, Object, [o]); items(r.length); return r; } }[k], 1);
  });
  put(Reflect, 'ownKeys', { ownKeys(o) { var r = rapply(rOwnKeys, Reflect, [o]); items(r.length); return r; } }.ownKeys, 1);
  // The key walkers of Manager's list, written in JavaScript from the language's steps, so each key is a step of fuel.
  function keysOf(o) { var r = rapply(rOwnKeys, Reflect, [o]); items(r.length); return r; }
  function toDescriptor(d) {
    if (!isObj(d)) throw new TypeError('property descriptor must be an object');
    var out = objCreate(null);
    if ('enumerable' in d) out.enumerable = !!d.enumerable;
    if ('configurable' in d) out.configurable = !!d.configurable;
    if ('value' in d) out.value = d.value;
    if ('writable' in d) out.writable = !!d.writable;
    if ('get' in d) { var g = d.get; if (g !== undefined && typeof g !== 'function') throw new TypeError('invalid getter'); out.get = g; }
    if ('set' in d) { var s = d.set; if (s !== undefined && typeof s !== 'function') throw new TypeError('invalid setter'); out.set = s; }
    if (('get' in out || 'set' in out) && ('value' in out || 'writable' in out)) throw new TypeError('cannot have setter/getter and value or writable');
    return out;
  }
  function defineAll(o, props) {
    var p = Object(props), keys = keysOf(p), list = [];
    for (var i = 0; i < keys.length; i++) { var pd = gopd(p, keys[i]); if (pd !== undefined && pd.enumerable) list[list.length] = [keys[i], toDescriptor(p[keys[i]])]; }
    for (var j = 0; j < list.length; j++) objDefine(o, list[j][0], list[j][1]);
    return o;
  }
  function level(o, frozen, test) {
    if (!isObj(o)) return test ? true : o;
    if (test) {
      if (rIsExt(o)) return false;
      var ks = keysOf(o);
      for (var i = 0; i < ks.length; i++) { var d = gopd(o, ks[i]); if (d !== undefined) { if (d.configurable) return false; if (frozen && 'value' in d && d.writable) return false; } }
      return true;
    }
    if (!rPrevent(o)) throw new TypeError('cannot prevent extensions');
    var keys = keysOf(o);
    for (var j = 0; j < keys.length; j++) {
      var desc;
      if (!frozen) desc = { configurable: false };
      else { var cur = gopd(o, keys[j]); if (cur === undefined) continue; desc = 'value' in cur ? { configurable: false, writable: false } : { configurable: false }; }
      objDefine(o, keys[j], desc);
    }
    return o;
  }
  var O = {
    assign(target) {
      var to = Object(target);
      for (var i = 1; i < arguments.length; i++) {
        var from = arguments[i];
        if (from === null || from === undefined) continue;
        from = Object(from);
        var keys = keysOf(from);
        for (var k = 0; k < keys.length; k++) { var d = gopd(from, keys[k]); if (d !== undefined && d.enumerable) { var v = from[keys[k]]; if (!Reflect.set(to, keys[k], v, to)) throw new TypeError('cannot assign to read only property'); } }
      }
      return to;
    },
    create(proto, props) { if (proto !== null && !isObj(proto)) throw new TypeError('not a prototype'); var o = objCreate(proto); return props === undefined ? o : defineAll(o, props); },
    defineProperties(o, props) { if (!isObj(o)) throw new TypeError('not an object'); return defineAll(o, props); },
    getOwnPropertyDescriptors(o) { var obj = Object(o), keys = keysOf(obj), out = {}; for (var i = 0; i < keys.length; i++) { var d = gopd(obj, keys[i]); if (d !== undefined) defProp(out, keys[i], { value: d, writable: true, enumerable: true, configurable: true }); } return out; },
    freeze(o) { return level(o, true, false); },
    seal(o) { return level(o, false, false); },
    isFrozen(o) { return level(o, true, true); },
    isSealed(o) { return level(o, false, true); },
  };
  for (var ok in O) put(Object, ok, O[ok], Object[ok].length);
  // A Proxy's key list: QuickJS checks it for duplicates pair by pair, so it is charged by its length squared, in a
  // trap of the bootstrap's that calls the bot's own, read when the operation runs (R3a.1-1). Every other trap is
  // the bot's, read from its handler when it runs.
  function shield(handler) {
    return new RealProxy(handler, { get: function (h, name) {
      if (name !== 'ownKeys') return h[name];
      var trap = h.ownKeys;
      if (trap === undefined || trap === null) return undefined;
      if (typeof trap !== 'function') throw new TypeError('ownKeys is not a function');
      return function (target) { var copy = listOf(rapply(trap, h, [target])); var n = copy.length; charge(n * n / NF.comparisonsPerStep); return copy; };
    } });
  }
  // Bound, as the language's Proxy has no prototype property (a bound function has none); new reaches the function.
  var ProxyW = rapply(Function.prototype.bind, function (target, handler) {
    if (new.target === undefined) throw new TypeError("Constructor Proxy requires 'new'");
    return new RealProxy(target, isObj(target) && isObj(handler) ? shield(handler) : handler);
  }, [undefined]);
  defProp(ProxyW, 'name', { value: 'Proxy', configurable: true });
  defProp(ProxyW, 'length', { value: 2, configurable: true });
  put(ProxyW, 'revocable', { revocable(target, handler) { return RealProxy.revocable(target, isObj(target) && isObj(handler) ? shield(handler) : handler); } }.revocable, 2);
  G.Proxy = ProxyW;
  defProp(G, 'Proxy', { enumerable: false });
  // apply and construct build their argument list in a fueled loop (R3a.1-1); bind keeps the native bound function
  // for a few bound arguments and makes one of JavaScript for more, so each call copies them in a fueled loop.
  var FP = Function.prototype, realApply = FP.apply, realBind = FP.bind;
  put(FP, 'apply', { apply(thisArg, args) { if (typeof this !== 'function') throw new TypeError('not a function'); return args === undefined || args === null ? rapply(this, thisArg, []) : rapply(this, thisArg, listOf(args)); } }.apply, 2);
  put(Reflect, 'apply', { apply(f, thisArg, args) { return rapply(f, thisArg, listOf(args)); } }.apply, 3);
  put(Reflect, 'construct', { construct(C, args, nt) { if (!isConstructor(C)) throw new TypeError('not a constructor'); var t = arguments.length > 2 ? nt : C; if (!isConstructor(t)) throw new TypeError('not a constructor'); return rconstruct(C, listOf(args), t); } }.construct, 2);
  // Symbol copies its description: by its length, before; and its text, after (R3a.1-1).
  var RealSymbol = Symbol, SyP = RealSymbol.prototype, realSymText = SyP.toString;
  function SymbolW(description) {
    if (new.target !== undefined) throw new TypeError('Symbol is not a constructor');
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
  put(SyP, 'toString', { toString() { var r = rapply(realSymText, this, []); chars(r.length); return r; } }.toString, 0);
  G.Symbol = SymbolW;
  defProp(G, 'Symbol', { enumerable: false });
  // Text made by copying text the bot holds, by its length, after: String of a symbol (its description again),
  // Object.prototype.toString (a Symbol.toStringTag of any length) and Error.prototype.toString (name and message).
  function StringW(value) {
    if (new.target !== undefined) return rconstruct(Str, arguments, new.target === StringW ? Str : new.target);
    if (arguments.length === 0) return '';
    if (typeof value === 'symbol') { var r = rapply(realSymText, value, []); chars(r.length); return r; }
    return Str(value);
  }
  rOwnKeys(Str).forEach(function (k) { if (k !== 'length' && k !== 'name' && k !== 'prototype') defProp(StringW, k, gopd(Str, k)); });
  defProp(StringW, 'name', { value: 'String', configurable: true });
  defProp(StringW, 'length', { value: 1, configurable: true });
  defProp(StringW, 'prototype', { value: SP, writable: false, enumerable: false, configurable: false });
  defProp(SP, 'constructor', { value: StringW, writable: true, configurable: true });
  G.String = StringW;
  defProp(G, 'String', { enumerable: false });
  [[Object.prototype, 'toString'], [Error.prototype, 'toString']].forEach(function (p) {
    var f = p[0][p[1]];
    put(p[0], p[1], { toString() { var r = rapply(f, this, []); chars(r.length); return r; } }.toString, 0);
  });
  // A function's text is copied out of its source on every call: by its length, after (R3a.1-1).
  var realFnText = FP.toString;
  put(FP, 'toString', { toString() { var r = rapply(realFnText, this, []); chars(r.length); return r; } }.toString, 0);
  var BIND_NATIVE = 16;
  put(FP, 'bind', { bind(thisArg) {
    var target = this;
    if (typeof target !== 'function') throw new TypeError('not a function');
    if (arguments.length <= BIND_NATIVE + 1) return rapply(realBind, target, arguments);
    var bound = [];
    for (var i = 1; i < arguments.length; i++) bound[i - 1] = arguments[i];
    var f = function () {
      var list = [];
      for (var j = 0; j < bound.length; j++) list[j] = bound[j];
      for (var k = 0; k < arguments.length; k++) list[list.length] = arguments[k];
      return new.target === undefined ? rapply(target, thisArg, list) : rconstruct(target, list, new.target === f ? target : new.target);
    };
    var n = target.length;
    defProp(f, 'length', { value: typeof n === 'number' && n > bound.length ? n - bound.length : 0, configurable: true });
    defProp(f, 'name', { value: 'bound ' + (typeof target.name === 'string' ? target.name : ''), configurable: true });
    return f;
  } }.bind, 1);
  // Buffers: by their bytes, before where the size is known (R3a.1-1).
  function bufferType(Real, name) {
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
    Object.setPrototypeOf(Buffer, Object.getPrototypeOf(Real));
    ['isView'].forEach(function (k) { if (typeof Real[k] === 'function') defProp(Buffer, k, { value: Real[k], writable: true, configurable: true }); });
    defProp(Buffer, symSpecies, { get: speciesGetter, configurable: true });
    put(P, 'slice', { slice(a, b) { var r = rapply(realSlice, this, [num(a), num(b)]); bytes(rapply(blen, r, [])); return r; } }.slice, 2);
    ['resize', 'grow', 'transfer', 'transferToFixedLength'].forEach(function (k) {
      var f = P[k];
      if (typeof f !== 'function') return;
      put(P, k, { [k](n) { var size = n === undefined ? rapply(blen, this, []) : sizeOf(n); alloc(size); return rapply(f, this, n === undefined ? [] : [size]); } }[k], f.length);
    });
    G[name] = Buffer;
    defProp(G, name, { enumerable: false });
  }
  bufferType(AB, 'ArrayBuffer');
  if (typeof SharedArrayBuffer === 'function') bufferType(SharedArrayBuffer, 'SharedArrayBuffer');
  // Typed arrays: made from a length by their bytes; from another typed array by its bytes; from an iterable or an
  // array-like through a list built in a fueled loop, read once (R3a.1-2). %TypedArray%.from and of are written in
  // JavaScript, so each element is a step of fuel.
  var TA = Object.getPrototypeOf(Int8Array), abLen = gd(AB.prototype, 'byteLength').get, sabLen = typeof SharedArrayBuffer === 'function' ? gd(SharedArrayBuffer.prototype, 'byteLength').get : null;
  function isBuffer(v) { try { rapply(abLen, v, []); return true; } catch (e) { if (!sabLen) return false; try { rapply(sabLen, v, []); return true; } catch (x) { return false; } } }
  function isTyped(v) { try { rapply(taLength, v, []); return true; } catch (e) { return false; } }
  function listFrom(src) { var fn = method(src, symIter); return fn !== undefined ? valuesOf(src, fn) : listOf(Object(src)); }
  ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float16Array', 'Float32Array', 'Float64Array'].forEach(function (name) {
    var Real = G[name];
    if (typeof Real !== 'function') return;
    var bpe = Real.BYTES_PER_ELEMENT;
    var W = function (a, b, c) {
      if (new.target === undefined) return rapply(Real, undefined, []);
      var nt = new.target === W ? Real : new.target;
      if (!isObj(a)) { var n = sizeOf(a); alloc(n * bpe); return rconstruct(Real, [n], nt); }
      if (isBuffer(a)) return rconstruct(Real, arguments, nt);
      if (isTyped(a)) { bytes(rapply(taLength, a, []) * bpe); return rconstruct(Real, [a], nt); }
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
    Object.setPrototypeOf(W, TA);
    G[name] = W;
    defProp(G, name, { enumerable: false });
  });
  put(TA, 'from', { from(src, mapFn, thisArg) {
    var C = this;
    if (!isConstructor(C)) throw new TypeError('not a constructor');
    if (mapFn !== undefined && typeof mapFn !== 'function') throw new TypeError('not a function');
    var vals = listFrom(src), t = rconstruct(C, [vals.length]);
    if (!isTyped(t)) throw new TypeError('not a TypedArray');
    for (var i = 0; i < vals.length; i++) t[i] = mapFn ? rapply(mapFn, thisArg, [vals[i], i]) : vals[i];
    return t;
  } }.from, 1);
  put(TA, 'of', { of() { var C = this; if (!isConstructor(C)) throw new TypeError('not a constructor'); var t = rconstruct(C, [arguments.length]); if (!isTyped(t)) throw new TypeError('not a TypedArray'); for (var i = 0; i < arguments.length; i++) t[i] = arguments[i]; return t; } }.of, 0);
  // Array.from in JavaScript: an iterable stepped, or an array-like read once, an element a step (R3a.1-2).
  put(Array, 'from', { from(items, mapFn, thisArg) {
    var C = this, mapping = mapFn !== undefined;
    if (mapping && typeof mapFn !== 'function') throw new TypeError('not a function');
    if (items === null || items === undefined) throw new TypeError('not an object');
    var fn = method(items, symIter), A, k = 0;
    if (fn !== undefined) {
      A = isConstructor(C) ? rconstruct(C, []) : [];
      var it = rapply(fn, items, []);
      if (!isObj(it)) throw new TypeError('not an object');
      var next = it.next;
      for (;;) {
        var r = rapply(next, it, []);
        if (!isObj(r)) throw new TypeError('iterator must return an object');
        if (r.done) break;
        var v = r.value;
        if (mapping) { try { v = rapply(mapFn, thisArg, [v, k]); } catch (e) { var ret = it['return']; if (typeof ret === 'function') try { rapply(ret, it, []); } catch (x) {} throw e; } }
        defProp(A, k, { value: v, writable: true, enumerable: true, configurable: true });
        k++;
      }
      A.length = k;
      return A;
    }
    var o = Object(items), len = toLength(o.length);
    A = isConstructor(C) ? rconstruct(C, [len]) : new Array(len);
    for (; k < len; k++) { var x = o[k]; defProp(A, k, { value: mapping ? rapply(mapFn, thisArg, [x, k]) : x, writable: true, enumerable: true, configurable: true }); }
    A.length = len;
    return A;
  } }.from, 1);
  // A native loop that takes an iterator (new Set(xs), a spread) calls its next method: make each step a call of a
  // JavaScript function, which uses fuel; the Map and Set iterators too (R3a.1-1).
  [Object.getPrototypeOf([][Symbol.iterator]()), Object.getPrototypeOf(''[Symbol.iterator]()), Object.getPrototypeOf(new Map()[Symbol.iterator]()), Object.getPrototypeOf(new Set()[Symbol.iterator]())].forEach(function (IP) {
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

  var out = [], logs = [], logCount = 0;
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
  function fmt(v) { if (typeof v === 'string') return v; try { var s = chargedStringify(v); return s === undefined ? Str(v) : s; } catch (e) { return Str(v); } }
  var api = Object.freeze({
      ${apiMethods},
      random: function random(n) { if (typeof n !== 'number' || !(n >= 1) || n > 4294967295 || n % 1 !== 0) return 0; return next() % n; },
      log: function log() {
        if (logCount >= ${limits.logLinesPerMatch}) { logCount++; return; }
        var s = '';
        for (var i = 0; i < arguments.length; i++) s += (i ? ' ' : '') + fmt(arguments[i]);
        logs[logs.length] = s.length > ${limits.logLineChars} ? s.slice(0, ${limits.logLineChars}) : s;
        logCount++;
      }
  });
  // kind 0: load (onStart); 1: a tick; 2: the log lines of the call that ran out of fuel.
  return function run(kind, json) {
    if (kind === 2) return stringify([[], logs, logCount > ${limits.logLinesPerMatch}]);
    out = []; logs = [];
    var arg = parse(json), failed = null;
    if (kind === 0 && typeof onTick !== 'function') return 'N';
    try {
      if (kind === 0) {
        if (typeof onStart === 'function') onStart(arg);
        // An async onStart is an object here (no Promise, D-24): say so rather than skip it.
        else if (typeof onStart === 'object' && onStart !== null) throw new TypeError('onStart is not a function');
      }
      else onTick(arg, api);
    } catch (e) {
      failed = describe(e);
    }
    try { new AB(${MEMORY_PROBE_BYTES}); } catch (e) { return 'M'; }
    if (failed) return stringify([failed, logs, logCount > ${limits.logLinesPerMatch}, 'E']);
    return stringify([out, logs, logCount > ${limits.logLinesPerMatch}]);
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
    } catch {
      // The host's side of the interpreter failed: with every input checked, only a full memory does that.
      this.broken = true;
      return { status: 'memory', commands: [], logs: [], error: { message: 'The bot ran out of memory.', line: null }, fuel: this.used - fuelAtStart };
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
