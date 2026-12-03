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
export type BotModule = QuickJSWASMModule & { refusedGrowths?: () => number; expectFreeAbort?: () => void };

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
    if (c2 === 10) lineEnd = j + 2;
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
  /** True when the text ends in a zone: Z, or +hh:mm, +hhmm, -hh:mm, -hhmm (read by hand, since a bot can replace RegExp's methods). */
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
  // CR-1, AC-89, D-49: a native built-in whose work the interrupt counter does not see is charged for it, in steps of
  // an empty loop (spend), from limits.json: before the work where its size is known, so a call too big for the fuel
  // is stopped before it starts, and after it otherwise. A method written in JavaScript above already counts its own.
  var NF = ${JSON.stringify(LIMITS.nativeFuel)};
  function charge(steps) { if (steps > 0) spend(steps * ${FUEL_SCAN}); }
  function chars(n) { charge(n / NF.charsPerStep); }
  function items(n) { charge(n * NF.stepsPerItem); }
  function lenOf(v) { return v !== null && v !== undefined && typeof v.length === 'number' ? v.length : 0; }
  var symMatch = Symbol.match, symSplit = Symbol.split, symReplace = Symbol.replace, symIter = Symbol.iterator;
  /** A string method's receiver as a string, coerced once here (null and undefined are left for the native method to refuse). */
  function strThis(t) { return typeof t === 'string' || t === null || t === undefined ? t : Str(t); }
  /** An argument that the native method would read as a pattern (a RegExp, or anything with its symbol method) is passed on as it is; any other is a string. */
  function patternOr(v, sym) {
    if (v !== null && (typeof v === 'object' || typeof v === 'function')) { var m = v[sym]; if (m !== undefined && m !== null && m !== false) return v; }
    return v === undefined ? v : Str(v);
  }
  /** Wraps a method: \`pre\` turns this and the arguments into what the native method gets and charges before; \`post\` charges after, from the result. */
  function wrapM(obj, k, pre, post) {
    var f = obj[k];
    if (typeof f !== 'function') return;
    var w = { [k]() {
      var args = arguments, self = this;
      if (pre) { var p = pre(self, args); self = p[0]; args = p[1]; }
      var r = rapply(f, self, args);
      if (post) post(r, self);
      return r;
    } }[k];
    defProp(w, 'length', { value: f.length, configurable: true });
    defProp(obj, k, { value: w, writable: true, configurable: true });
  }
  var SP = String.prototype;
  // Building a string: charged by the length it will have, before.
  wrapM(SP, 'repeat', function (t, a) { var s = strThis(t), n = +a[0]; if (typeof s === 'string' && n > 0) chars(s.length * n); return [s, [n]]; });
  ['padStart', 'padEnd'].forEach(function (k) {
    wrapM(SP, k, function (t, a) { var s = strThis(t), n = +a[0]; if (n > 0) chars(n); return [s, a.length > 1 ? [n, a[1]] : [n]]; });
  });
  // Copying or reading the text once: charged by its length, before (the slices, after, by the copy's length).
  ['toUpperCase', 'toLowerCase', 'toLocaleUpperCase', 'toLocaleLowerCase', 'normalize', 'trim', 'trimStart', 'trimEnd', 'localeCompare'].forEach(function (k) {
    wrapM(SP, k, function (t, a) { var s = strThis(t); chars(lenOf(s) + (k === 'localeCompare' ? lenOf(a[0]) : 0)); return [s, a]; });
  });
  ['concat', 'slice', 'substring', 'substr'].forEach(function (k) {
    wrapM(SP, k, function (t, a) { return [strThis(t), a]; }, function (r) { chars(lenOf(r)); });
  });
  // A search: the text's length times the needle's, before (a naive search compares that many characters).
  ['indexOf', 'lastIndexOf', 'includes', 'startsWith', 'endsWith'].forEach(function (k) {
    wrapM(SP, k, function (t, a) {
      var s = strThis(t), needle = k === 'indexOf' || k === 'lastIndexOf' ? Str(a[0]) : patternOr(a[0], symMatch);
      var m = typeof needle === 'string' ? needle.length : 1;
      charge(((k === 'startsWith' || k === 'endsWith') ? m : lenOf(s) * (m > 1 ? m : 1)) / NF.comparisonsPerStep);
      var rest = [needle];
      for (var i = 1; i < a.length; i++) rest[i] = a[i];
      return [s, rest];
    });
  });
  // Split, replace and match: a string pattern is a search, before; what they produce is charged after.
  wrapM(SP, 'split', function (t, a) {
    var s = strThis(t), sep = patternOr(a[0], symSplit);
    if (typeof sep === 'string') charge(lenOf(s) * (sep.length > 1 ? sep.length : 1) / NF.comparisonsPerStep);
    return [s, a.length > 1 ? [sep, a[1]] : [sep]];
  }, function (r) { items(lenOf(r)); });
  ['replace', 'replaceAll'].forEach(function (k) {
    wrapM(SP, k, function (t, a) {
      var s = strThis(t), pat = patternOr(a[0], symReplace);
      if (typeof pat === 'string') charge(lenOf(s) * (pat.length > 1 ? pat.length : 1) / NF.comparisonsPerStep);
      var rest = [pat];
      for (var i = 1; i < a.length; i++) rest[i] = a[i];
      return [s, rest];
    }, function (r) { chars(lenOf(r)); });
  });
  ['match', 'matchAll', 'search'].forEach(function (k) {
    wrapM(SP, k, function (t, a) { var s = strThis(t); chars(lenOf(s)); return [s, a]; }, function (r) { if (k === 'match') items(lenOf(r)); });
  });
  ['fromCharCode', 'fromCodePoint'].forEach(function (k) {
    wrapM(Str, k, function (t, a) { items(a.length); return [t, a]; });
  });
  // JSON: parse is charged by the text's length, before. stringify visits every value through a replacer function, a
  // call of JavaScript that uses fuel, and charges each string; a replacer list (copied first, one fueled step an
  // element, since the native walk reads it) is charged after, by the text made.
  var realStringify = JSON.stringify, jsonParse = JSON.parse, isArray = Array.isArray;
  function jsonChars(n) { charge(n / NF.jsonCharsPerStep); }
  defProp(JSON, 'parse', { value: { parse(text, reviver) { var t = Str(text); jsonChars(t.length); return arguments.length > 1 ? rapply(jsonParse, JSON, [t, reviver]) : rapply(jsonParse, JSON, [t]); } }.parse, writable: true, configurable: true });
  function chargedStringify(value, replacer, space) {
    if (isArray(replacer)) {
      var len = +replacer.length, copy = [];
      if (!(len > 0)) len = 0;
      for (var i = 0; i < len; i++) defProp(copy, i, { value: replacer[i], writable: true, enumerable: true, configurable: true });
      var made = rapply(realStringify, JSON, [value, copy, space]);
      jsonChars(lenOf(made));
      return made;
    }
    var user = typeof replacer === 'function' ? replacer : null;
    var visit = function (k, v) {
      jsonChars(k.length);
      var x = user ? rapply(user, this, [k, v]) : v;
      if (typeof x === 'string') jsonChars(x.length);
      return x;
    };
    return rapply(realStringify, JSON, [value, visit, space]);
  }
  defProp(JSON, 'stringify', { value: { stringify(value, replacer, space) { return chargedStringify(value, replacer, space); } }.stringify, writable: true, configurable: true });
  // Listing an object's keys: by the number listed, after.
  ['keys', 'values', 'entries', 'getOwnPropertyNames', 'getOwnPropertySymbols', 'getOwnPropertyDescriptors', 'fromEntries'].forEach(function (k) {
    wrapM(Object, k, null, function (r) { items(k === 'getOwnPropertyDescriptors' || k === 'fromEntries' ? 0 : lenOf(r)); });
  });
  wrapM(Reflect, 'ownKeys', null, function (r) { items(lenOf(r)); });
  // An array-like (no iterator) read by Array.from or a typed array: by its length, before (an iterator's steps are
  // calls of the wrapped next, below, which use fuel).
  function arrayLikeLength(v) {
    if (v === null || v === undefined || typeof v !== 'object' && typeof v !== 'function') return 0;
    if (v[symIter] !== undefined && v[symIter] !== null) return 0;
    var n = +v.length;
    return n > 0 ? n : 0;
  }
  wrapM(Array, 'from', function (t, a) { items(arrayLikeLength(a[0])); return [t, a]; });
  [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array].forEach(function (TA) {
    var name = TA.name;
    wrapM(TA, 'from', function (t, a) { items(arrayLikeLength(a[0])); return [t, a]; });
    G[name] = new Proxy(TA, { construct: function (target, args, nt) { items(arrayLikeLength(args[0])); return Reflect.construct(target, args, nt); } });
  });
  // A native loop that takes an iterator (new Set(xs), Array.from(xs)) calls its next method: make each step a call of a JavaScript function, which uses fuel.
  [Object.getPrototypeOf([][Symbol.iterator]()), Object.getPrototypeOf(''[Symbol.iterator]())].forEach(function (IP) {
    var nextF = IP.next;
    defProp(IP, 'next', { value: function next() { return rapply(nextF, this, arguments); }, writable: true, configurable: true });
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
