/**
 * AC-10's allow-list test, as data, for AC-41's "passes inside the hub's image": each expression is evaluated in a
 * sandbox made by the hub's own factory, and its JSON must equal the answer here. The same list as
 * bot-ladder/test/sandbox.test.ts ("AC-10: what a bot can reach"); test/image-checks.test.ts holds the two equal.
 */
export const ALLOWED = [
  'AggregateError', 'Array', 'ArrayBuffer', 'Boolean', 'DataView', 'Date', 'Error', 'EvalError', 'Float16Array', 'Float32Array',
  'Float64Array', 'Function', 'Infinity', 'Int16Array', 'Int32Array', 'Int8Array', 'InternalError', 'Iterator', 'JSON', 'Map',
  'Math', 'NaN', 'Number', 'Object', 'Proxy', 'RangeError', 'ReferenceError', 'Reflect', 'RegExp', 'Set',
  'SharedArrayBuffer', 'String', 'Symbol', 'SyntaxError', 'TypeError', 'URIError', 'Uint16Array', 'Uint32Array', 'Uint8Array',
  'Uint8ClampedArray', 'WeakMap', 'WeakSet', 'decodeURI', 'decodeURIComponent', 'encodeURI', 'encodeURIComponent', 'escape',
  'eval', 'globalThis', 'isFinite', 'isNaN', 'onTick', 'parseFloat', 'parseInt', 'undefined', 'unescape',
];

const HOST = ['fetch', 'XMLHttpRequest', 'document', 'window', 'process', 'require', 'WebAssembly', 'setTimeout', 'setInterval', 'WeakRef', 'FinalizationRegistry', 'BigInt', 'navigator', 'self', 'importScripts', 'postMessage', 'console'];
const NO_CODE = 'Making code from a string is not available to bots';
const ROUTES = [
  'Function("return 1")()', 'new Function("return 1")()', 'globalThis.constructor.constructor("return process")()', '(function () {}).constructor("return 1")()',
  '(function* () {}).constructor("yield 1")', 'Object.getPrototypeOf(function () {}).constructor("return 1")()', 'eval("1")', '(0, eval)("1")', 'var e = eval; e("1")',
  'globalThis.eval("1")', 'eval.call(null, "1")', 'Reflect.apply(eval, null, ["1"])', '(function () { "use strict"; return eval("1"); })()',
];

/** [expression, the JSON it must give]. */
export const AC10_CHECKS: [string, unknown][] = [
  ['Object.getOwnPropertyNames(globalThis).sort()', [...ALLOWED].sort()],
  [`[${HOST.map((n) => `typeof ${n}`).join(',')}]`, HOST.map(() => 'undefined')],
  ['typeof Math.random', 'undefined'],
  ['try { Math.random(); "ran" } catch (e) { e.name }', 'TypeError'],
  ['try { import("fs"); "loaded" } catch (e) { String(e) }', 'TypeError: not a function'],
  ...ROUTES.map((r): [string, unknown] => [`try { ${r}; "made code" } catch (e) { e.message }`, NO_CODE]),
  ...['(async function () {}).constructor("return 1")', '(async function* () {}).constructor("yield 1")', '(async () => 1).constructor("return 1")'].map((r): [string, unknown] => [`try { ${r}; "made code" } catch (e) { e.message }`, 'not a function']),
  ['[Object.getPrototypeOf(async function () {}), Object.getPrototypeOf(async function* () {}), typeof Promise]', [null, null, 'undefined']],
  ['(function () {}) instanceof Function', true],
  ['[eval.name, eval.length, "prototype" in eval, Object.keys(globalThis).includes("eval"), typeof eval]', ['eval', 1, false, false, 'function']],
  ['try { new eval("1"); "made" } catch (e) { e.name }', 'TypeError'],
  ['try { BigInt(1); "made" } catch (e) { e.name }', 'ReferenceError'],
];

/** Sources that must not load (AC-10's static import, a BigInt literal): [source, status]. */
export const AC10_LOADS: [string, string][] = [
  ["import fs from 'fs';\nfunction onTick() {}", 'syntax'],
  ['var b = 1n;\nfunction onTick() {}', 'bigint'],
];

/** AC-41's bot: it reaches for the host every way the criterion names and logs what it found, or "none". */
export const HOST_PROBE = `function onTick(view, api) {
  var found = [];
  function t(name, f) { try { var v = f(); if (v !== undefined && v !== null) found.push(name + ":" + typeof v); } catch (e) {} }
  t("process", function () { return process; });
  t("require", function () { return require; });
  t("fetch", function () { return fetch; });
  t("WebAssembly", function () { return WebAssembly; });
  t("ctor", function () { return globalThis.constructor.constructor("return process")(); });
  t("Function", function () { return Function("return this")().process; });
  t("BigInt", function () { return BigInt; });
  t("eval", function () { return eval("1"); });
  t("Promise", function () { return Promise; });
  t("import", function () { return import("fs"); });
  if (found.length) api.log(found.join(","));
  if (found.length === 0 && view.tick === 0) api.log("none");
}`;
