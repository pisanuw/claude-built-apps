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
 * A QuickJS module for one bot. `refusedGrowths`, when the module's maker
 * gives it, counts the times the interpreter asked its WebAssembly memory to
 * grow past the cap: a call during which that count rises is out of memory,
 * even when the bot caught the error it got (AC-12).
 */
export type BotModule = QuickJSWASMModule & { refusedGrowths?: () => number };

/** Makes a fresh QuickJS module with its own capped WebAssembly memory: one for each sandbox. */
export type QuickJSFactory = () => Promise<BotModule>;

/** The load error of a source that defines no global onTick function (a module's export is not global). */
export const NO_ON_TICK = 'Your bot has no onTick function: write function onTick(view, api) { ... } at the top level of the source.';

/** The file name the bot's source is evaluated under, so errors name their line. */
const BOT_FILE = 'bot.js';
/** A call's JSON answer longer than this is treated as an error before it is parsed (the host's input cap). */
export const MAX_ANSWER_CHARS = 262_144;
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
  var zoned = /(?:Z|[+-]\\d\\d:?\\d\\d)$/;
  function safeParse(s) { s = Str(s); return zoned.test(s) ? realParse(s) : NaN; }
  function FrozenDate() {
    var a = arguments;
    if (!new.target) return new RealDate(0).toUTCString();
    if (a.length === 0) return new RealDate(0);
    if (a.length === 1) return typeof a[0] === 'string' ? new RealDate(safeParse(a[0])) : new RealDate(a[0]);
    return new RealDate(dateUTC.apply(null, a));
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
  if (DP.getYear) DP.getYear = function getYear() { return this.getUTCFullYear() - 1900; };
  DP.getTimezoneOffset = function getTimezoneOffset() { return 0; };
  ['toString', 'toDateString', 'toTimeString', 'toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].forEach(function (k) { DP[k] = DP.toUTCString; });
  G.Date = FrozenDate;
  delete Math.random;
  ['WeakRef', 'FinalizationRegistry', 'BigInt', 'BigInt64Array', 'BigUint64Array', 'eval'].forEach(function (k) { delete G[k]; });
  ['getBigInt64', 'getBigUint64', 'setBigInt64', 'setBigUint64'].forEach(function (k) { delete DataView.prototype[k]; });
  function noCode() { throw new TypeError('Making code from a string is not available to bots'); }
  [function () {}, function* () {}, async function () {}, async function* () {}].forEach(function (f) {
    Object.defineProperty(Object.getPrototypeOf(f), 'constructor', { value: noCode, writable: false, configurable: false });
  });
  noCode.prototype = Function.prototype;
  G.Function = noCode;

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

  // The built-ins that walk their receiver in native code use no fuel of their own, and an array-like's
  // length costs no memory ({ length: 2 ** 53 }), so each first spends fuel in proportion to the length:
  // one step of an empty loop for every ${FUEL_SCAN} elements (build/DECISIONS.md, D-16).
  var MAX_LENGTH = 9007199254740991;
  function spend(n) {
    if (!(n > 0)) return;
    if (n > MAX_LENGTH) n = MAX_LENGTH;
    for (var i = 0; i < n; i += ${FUEL_SCAN}) {}
  }
  function lengthOf(o) {
    if (o === null || o === undefined) return 0;
    var n = +Object(o).length;
    return n === n ? n : 0;
  }
  function argLengths(args) {
    var n = 0;
    for (var i = 0; i < args.length; i++) if (args[i] !== null && typeof args[i] === 'object') n += lengthOf(args[i]);
    return n;
  }
  function charged(proto, names, extra) {
    names.forEach(function (k) {
      var f = proto[k];
      if (typeof f !== 'function') return;
      var w = { [k]: function () { spend(lengthOf(this) + (extra ? extra(arguments) : 0)); return rapply(f, this, arguments); } }[k];
      defProp(proto, k, { value: w, writable: true, configurable: true });
    });
  }
  var WALKERS = ['copyWithin', 'every', 'fill', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'forEach', 'includes', 'indexOf',
    'join', 'lastIndexOf', 'map', 'reduce', 'reduceRight', 'reverse', 'slice', 'some', 'toLocaleString', 'toReversed', 'with'];
  charged(AP, WALKERS.concat(['flat', 'flatMap', 'shift', 'splice', 'toSpliced', 'unshift']));
  charged(AP, ['concat'], argLengths);
  charged(TP, WALKERS);
  charged(TP, ['set'], argLengths);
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
      if (e === null || (typeof e !== 'object' && typeof e !== 'function')) {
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
  function fmt(v) { if (typeof v === 'string') return v; try { var s = stringify(v); return s === undefined ? Str(v) : s; } catch (e) { return Str(v); } }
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
      if (kind === 0) { if (typeof onStart === 'function') onStart(arg); }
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

  private constructor(qjs: BotModule, limits: SandboxLimits) {
    this.limits = limits;
    this.refused = qjs.refusedGrowths ?? (() => 0);
    this.rt = qjs.newRuntime();
    this.rt.setMemoryLimit(limits.memoryLimitBytes);
    this.rt.setMaxStackSize(limits.maxStackBytes);
    this.rt.setInterruptHandler(() => {
      this.used++;
      if (this.used > this.limit) {
        this.interrupted = true;
        return true;
      }
      return false;
    });
    this.vm = this.rt.newContext();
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
    this.interrupted = false;
    // Always a script: a source that starts with `export` or `import` is a syntax error with its line, never a module whose onTick is not global.
    const r = this.vm.evalCode(source, BOT_FILE, { type: 'global' });
    if (r.error) {
      const f = this.failure(r.error);
      this.dispose();
      return f.status === 'error' && f.error.message.startsWith('SyntaxError') ? { ok: false, status: 'syntax', error: f.error } : f;
    }
    r.value.dispose();
    const start = this.call(0, JSON.stringify(opts.info));
    if (start.status === 'error' && start.error?.message === NO_ON_TICK) {
      this.dispose();
      return { ok: false, status: 'error', error: { message: NO_ON_TICK, line: null } };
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
    return { ok: false, status: 'error', error: e };
  }

  /** Reads a thrown value's name, message and line, with one more unit of fuel for any getter it runs. */
  private readError(err: QuickJSHandle): BotError {
    const vm = this.vm;
    this.limit = this.used + 1;
    try {
      if (vm.typeof(err) !== 'object') {
        if (vm.typeof(err) === 'string') {
          const lenH = vm.getProp(err, 'length');
          const len = vm.getNumber(lenH);
          lenH.dispose();
          if (len > 200) return { message: 'The bot threw a long string.', line: null };
        }
        const v = vm.dump(err);
        return { message: `The bot threw ${typeof v === 'string' ? JSON.stringify(v.slice(0, 200)) : String(v).slice(0, 200)}`, line: null };
      }
      // A string is copied out only when it is short: a thrown object with megabytes of text costs the host nothing.
      const str = (key: string, max: number): string | null => {
        const h = vm.getProp(err, key);
        try {
          if (vm.typeof(h) !== 'string') return null;
          const lenH = vm.getProp(h, 'length');
          const len = vm.getNumber(lenH);
          lenH.dispose();
          return len <= max ? vm.getString(h) : null;
        } finally {
          h.dispose();
        }
      };
      const name = str('name', 100);
      const message = str('message', 300);
      const stack = str('stack', 4000);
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
      if (this.refused() === refusedBefore || r.status === 'fuel') return r;
      return { status: 'memory', commands: [], logs: r.logs, error: { message: 'The bot ran out of memory.', line: r.error?.line ?? null }, fuel: r.fuel };
    } catch {
      // The host's side of the interpreter failed: with every input checked, only a full memory does that.
      this.broken = true;
      return { status: 'memory', commands: [], logs: [], error: { message: 'The bot ran out of memory.', line: null }, fuel: this.used - fuelAtStart };
    }
  }

  private callInside(kind: 0 | 1, json: string, fuelAtStart: number): CallResult {
    const vm = this.vm;
    this.interrupted = false;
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
      return { status: memory ? 'memory' : 'error', commands: [], logs: [], error: memory ? { message: 'The bot ran out of memory.', line: e.line } : e, fuel };
    }
    const h = r.value;
    try {
      if (vm.typeof(h) !== 'string') return { status: 'error', commands: [], logs: [], error: { message: 'The bot sandbox gave no answer.', line: null }, fuel };
      const lenH = vm.getProp(h, 'length');
      const len = vm.getNumber(lenH);
      lenH.dispose();
      if (len > MAX_ANSWER_CHARS) return { status: 'error', commands: [], logs: [], error: { message: 'The bot gave too many commands in one tick.', line: null }, fuel };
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
    this.limit = this.used + 1;
    this.interrupted = false;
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
      if (this.vm.typeof(r.value) !== 'string') return [];
      const parsed = this.readAnswer(this.vm.getString(r.value));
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
      return { status: 'error', commands: [], logs, error: { message: msg, line: ln }, fuel };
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
    this.interrupted = false;
    const r = this.vm.evalCode(code, BOT_FILE);
    if (r.error) {
      if (this.interrupted) {
        r.error.dispose();
        return { ok: false, status: 'fuel', error: null };
      }
      const e = this.readError(r.error);
      return { ok: false, status: e.message === 'InternalError: out of memory' ? 'memory' : 'error', error: e };
    }
    // Settle any promise the code made (a match never runs these jobs, so a bot's promise callbacks never run).
    const jobs = this.rt.executePendingJobs(100);
    if (jobs.error) jobs.error.dispose();
    const d = this.vm.dump(r.value);
    r.value.dispose();
    return { ok: true, json: JSON.stringify(d) ?? 'undefined' };
  }

  dispose(): void {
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
