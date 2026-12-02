/**
 * The methods of Array.prototype that walk their receiver, written in
 * JavaScript and installed by the sandbox's bootstrap (sandbox.ts), as D-5 did
 * for the sorts. In native code these loops use no fuel, and an array-like's
 * length costs no memory, so `{ length: 2 ** 53 }` never returned. Here each
 * method reads `length` once and every step of its walk is bytecode, which
 * uses fuel, whatever the receiver is: a lying getter, a Proxy, a sparse
 * array, an array grown by code that runs in the middle (build/DECISIONS.md,
 * D-23). They follow the language's steps (ECMA-262, Array.prototype),
 * including holes, negative indexes, NaN and the species of the results;
 * test/sandbox.test.ts compares them with Node's.
 *
 * String.raw is here too, for the same reason (it walks its template's raw.length).
 *
 * The text is a function expression, called by the bootstrap with what it
 * captured before the bot's code ran: nothing here reads a global or a
 * prototype method the bot could replace.
 */
export const ARRAY_METHODS = `function (AP, rapply, defProp, isArr, ArrayC, Obj, Str, mfloor, symSpecies, symSpreadable) {
  'use strict';
  var MAX = 9007199254740991;
  function toObj(v) { if (v === null || v === undefined) throw new TypeError('Array.prototype method called on null or undefined'); return Obj(v); }
  function toInt(v) { var n = +v; if (n !== n || n === 0) return 0; if (n === Infinity || n === -Infinity) return n; return n < 0 ? -mfloor(-n) : mfloor(n); }
  function toLen(v) { var n = toInt(v); return n <= 0 ? 0 : n > MAX ? MAX : n; }
  function lenOf(o) { return toLen(o.length); }
  function rel(v, len) { var n = toInt(v); if (n === -Infinity) return 0; if (n < 0) return len + n < 0 ? 0 : len + n; return n < len ? n : len; }
  function toStr(v) { if (typeof v === 'symbol') throw new TypeError('Cannot convert a Symbol value to a string'); return Str(v); }
  function callable(f) { if (typeof f !== 'function') throw new TypeError(Str(typeof f) + ' is not a function'); return f; }
  // One descriptor for every element defined, with no prototype (a bot's Object.prototype.get cannot turn it into an accessor).
  // map and filter set D.value and call defProp inline: a call of put is one more step of fuel an element.
  var D = Obj.create(null); D.writable = true; D.enumerable = true; D.configurable = true;
  /** The callback with its thisArg, chosen once a call: a test inside the loop would be one more step of fuel an element. */
  function bound(cb, t) { return t === undefined ? cb : function (a, b, c) { return rapply(cb, t, [a, b, c]); }; }
  function put(A, k, v) { D.value = v; defProp(A, k, D); D.value = undefined; }
  function arrayCreate(n) { if (n > 4294967295) throw new RangeError('Invalid array length'); return new ArrayC(n); }
  function speciesCreate(O, n) {
    if (!isArr(O)) return arrayCreate(n);
    var C = O.constructor;
    if (C !== null && (typeof C === 'object' || typeof C === 'function')) { C = C[symSpecies]; if (C === null) C = undefined; }
    if (C === undefined) return arrayCreate(n);
    if (typeof C !== 'function') throw new TypeError('The species of an array is not a constructor');
    return new C(n);
  }
  function setLength(A, n) { A.length = n; }
  function flatten(target, source, sourceLen, start, depth, mapper, thisArg) {
    var t = start;
    for (var i = 0; i < sourceLen; i++) {
      if (!(i in source)) continue;
      var el = source[i];
      if (mapper) el = thisArg === undefined ? mapper(el, i, source) : rapply(mapper, thisArg, [el, i, source]);
      if (depth > 0 && isArr(el)) t = flatten(target, el, lenOf(el), t, depth - 1);
      else { if (t >= MAX) throw new TypeError('The array is too long'); put(target, t, el); t++; }
    }
    return t;
  }
  var m = {
    includes: function includes(search) {
      var O = toObj(this), len = lenOf(O);
      if (len === 0) return false;
      var n = toInt(arguments[1]);
      if (n === Infinity) return false;
      var k = n >= 0 ? n : len + n < 0 ? 0 : len + n;
      if (search === search) { if (k < len) do { if (O[k] === search) return true; } while (++k < len); }
      else if (k < len) do { var e = O[k]; if (e !== e) return true; } while (++k < len);
      return false;
    },
    indexOf: function indexOf(search) {
      var O = toObj(this), len = lenOf(O);
      if (len === 0) return -1;
      var n = toInt(arguments[1]);
      if (n === Infinity) return -1;
      var k = n >= 0 ? n : len + n < 0 ? 0 : len + n;
      if (k < len) do { if (k in O && O[k] === search) return k; } while (++k < len);
      return -1;
    },
    lastIndexOf: function lastIndexOf(search) {
      var O = toObj(this), len = lenOf(O);
      if (len === 0) return -1;
      var n = arguments.length > 1 ? toInt(arguments[1]) : len - 1;
      if (n === -Infinity) return -1;
      var k = n >= 0 ? (n < len - 1 ? n : len - 1) : len + n;
      for (; k >= 0; k--) if (k in O && O[k] === search) return k;
      return -1;
    },
    join: function join(separator) {
      var O = toObj(this), len = lenOf(O), sep = separator === undefined ? ',' : toStr(separator), R = '';
      for (var k = 0; k < len; k++) {
        if (k > 0) R += sep;
        var e = O[k];
        if (e !== undefined && e !== null) R += toStr(e);
      }
      return R;
    },
    toLocaleString: function toLocaleString() {
      var O = toObj(this), len = lenOf(O), R = '';
      for (var k = 0; k < len; k++) {
        if (k > 0) R += ',';
        var e = O[k];
        if (e !== undefined && e !== null) R += toStr(rapply(callable(e.toLocaleString), e, []));
      }
      return R;
    },
    reverse: function reverse() {
      var O = toObj(this), len = lenOf(O), middle = mfloor(len / 2);
      for (var lower = 0; lower !== middle; lower++) {
        var upper = len - lower - 1, le = lower in O, lv, ue, uv;
        if (le) lv = O[lower];
        ue = upper in O;
        if (ue) uv = O[upper];
        if (le && ue) { O[lower] = uv; O[upper] = lv; }
        else if (ue) { O[lower] = uv; delete O[upper]; }
        else if (le) { delete O[lower]; O[upper] = lv; }
      }
      return O;
    },
    fill: function fill(value) {
      var O = toObj(this), len = lenOf(O), k = rel(arguments[1], len), fin = arguments[2] === undefined ? len : rel(arguments[2], len);
      for (; k < fin; k++) O[k] = value;
      return O;
    },
    copyWithin: function copyWithin(target, start) {
      var O = toObj(this), len = lenOf(O), to = rel(target, len), from = rel(start, len);
      var fin = arguments[2] === undefined ? len : rel(arguments[2], len);
      var count = fin - from < len - to ? fin - from : len - to, dir = 1;
      if (from < to && to < from + count) { dir = -1; from = from + count - 1; to = to + count - 1; }
      for (; count > 0; count--) {
        if (from in O) O[to] = O[from]; else delete O[to];
        from += dir; to += dir;
      }
      return O;
    },
    every: function every(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      var k = 0;
      if (len > 0) do { if (k in O && !f(O[k], k, O)) return false; } while (++k < len);
      return true;
    },
    some: function some(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      var k = 0;
      if (len > 0) do { if (k in O && f(O[k], k, O)) return true; } while (++k < len);
      return false;
    },
    forEach: function forEach(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      var k = 0;
      if (len > 0) do { if (k in O) f(O[k], k, O); } while (++k < len);
    },
    map: function map(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      var A = speciesCreate(O, len);
      var k = 0;
      if (len > 0) do { if (k in O) { D.value = f(O[k], k, O); defProp(A, k, D); } } while (++k < len);
      D.value = undefined;
      return A;
    },
    filter: function filter(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      var A = speciesCreate(O, 0), to = 0;
      var k = 0;
      if (len > 0) do { if (k in O) { var v = O[k]; if (f(v, k, O)) { D.value = v; defProp(A, to++, D); } } } while (++k < len);
      D.value = undefined;
      return A;
    },
    find: function find(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      for (var k = 0; k < len; k++) { var v = O[k]; if (f(v, k, O)) return v; }
      return undefined;
    },
    findIndex: function findIndex(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      for (var k = 0; k < len; k++) if (f(O[k], k, O)) return k;
      return -1;
    },
    findLast: function findLast(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      for (var k = len - 1; k >= 0; k--) { var v = O[k]; if (f(v, k, O)) return v; }
      return undefined;
    },
    findLastIndex: function findLastIndex(cb) {
      var O = toObj(this), len = lenOf(O), t = arguments[1];
      var f = bound(callable(cb), t);
      for (var k = len - 1; k >= 0; k--) if (f(O[k], k, O)) return k;
      return -1;
    },
    reduce: function reduce(cb) {
      var O = toObj(this), len = lenOf(O), k = 0, acc;
      callable(cb);
      if (arguments.length > 1) acc = arguments[1];
      else {
        for (; k < len && !(k in O); k++) {}
        if (k >= len) throw new TypeError('Reduce of empty array with no initial value');
        acc = O[k++];
      }
      for (; k < len; k++) if (k in O) acc = cb(acc, O[k], k, O);
      return acc;
    },
    reduceRight: function reduceRight(cb) {
      var O = toObj(this), len = lenOf(O), k = len - 1, acc;
      callable(cb);
      if (arguments.length > 1) acc = arguments[1];
      else {
        for (; k >= 0 && !(k in O); k--) {}
        if (k < 0) throw new TypeError('Reduce of empty array with no initial value');
        acc = O[k--];
      }
      for (; k >= 0; k--) if (k in O) acc = cb(acc, O[k], k, O);
      return acc;
    },
    slice: function slice(start, end) {
      var O = toObj(this), len = lenOf(O), k = rel(start, len), fin = end === undefined ? len : rel(end, len);
      var A = speciesCreate(O, fin - k > 0 ? fin - k : 0), n = 0;
      for (; k < fin; k++, n++) if (k in O) put(A, n, O[k]);
      setLength(A, n);
      return A;
    },
    splice: function splice(start, deleteCount) {
      var O = toObj(this), len = lenOf(O), s = rel(start, len), items = arguments.length > 2 ? arguments.length - 2 : 0, dc, k, from, to;
      if (arguments.length === 0) dc = 0;
      else if (arguments.length === 1) dc = len - s;
      else { dc = toInt(deleteCount); dc = dc < 0 ? 0 : dc > len - s ? len - s : dc; }
      if (len + items - dc > MAX) throw new TypeError('The array would be too long');
      var A = speciesCreate(O, dc);
      for (k = 0; k < dc; k++) { from = s + k; if (from in O) put(A, k, O[from]); }
      setLength(A, dc);
      if (items < dc) {
        for (k = s; k < len - dc; k++) { from = k + dc; to = k + items; if (from in O) O[to] = O[from]; else delete O[to]; }
        for (k = len; k > len - dc + items; k--) delete O[k - 1];
      } else if (items > dc) {
        for (k = len - dc; k > s; k--) { from = k + dc - 1; to = k + items - 1; if (from in O) O[to] = O[from]; else delete O[to]; }
      }
      for (k = 0; k < items; k++) O[s + k] = arguments[k + 2];
      setLength(O, len - dc + items);
      return A;
    },
    shift: function shift() {
      var O = toObj(this), len = lenOf(O);
      if (len === 0) { setLength(O, 0); return undefined; }
      var first = O[0];
      for (var k = 1; k < len; k++) { if (k in O) O[k - 1] = O[k]; else delete O[k - 1]; }
      delete O[len - 1];
      setLength(O, len - 1);
      return first;
    },
    unshift: function unshift() {
      var O = toObj(this), len = lenOf(O), n = arguments.length;
      if (n > 0) {
        if (len + n > MAX) throw new TypeError('The array would be too long');
        for (var k = len; k > 0; k--) { var from = k - 1, to = k + n - 1; if (from in O) O[to] = O[from]; else delete O[to]; }
        for (var j = 0; j < n; j++) O[j] = arguments[j];
      }
      setLength(O, len + n);
      return len + n;
    },
    concat: function concat() {
      var O = toObj(this), A = speciesCreate(O, 0), n = 0;
      for (var i = -1; i < arguments.length; i++) {
        var E = i < 0 ? O : arguments[i], spread = false;
        if (E !== null && (typeof E === 'object' || typeof E === 'function')) {
          var s = E[symSpreadable];
          spread = s !== undefined ? !!s : isArr(E);
        }
        if (spread) {
          var len = lenOf(E);
          if (n + len > MAX) throw new TypeError('The array would be too long');
          for (var k = 0; k < len; k++, n++) if (k in E) put(A, n, E[k]);
        } else {
          if (n >= MAX) throw new TypeError('The array would be too long');
          put(A, n++, E);
        }
      }
      setLength(A, n);
      return A;
    },
    flat: function flat() {
      var O = toObj(this), len = lenOf(O), d = arguments[0] === undefined ? 1 : toInt(arguments[0]);
      if (d < 0) d = 0;
      var A = speciesCreate(O, 0);
      flatten(A, O, len, 0, d);
      return A;
    },
    flatMap: function flatMap(cb) {
      var O = toObj(this), len = lenOf(O);
      callable(cb);
      var A = speciesCreate(O, 0);
      flatten(A, O, len, 0, 1, cb, arguments[1]);
      return A;
    },
    toReversed: function toReversed() {
      var O = toObj(this), len = lenOf(O), A = arrayCreate(len);
      for (var k = 0; k < len; k++) put(A, k, O[len - k - 1]);
      return A;
    },
    toSpliced: function toSpliced(start, skipCount) {
      var O = toObj(this), len = lenOf(O), s = rel(start, len), items = arguments.length > 2 ? arguments.length - 2 : 0, skip;
      if (arguments.length === 0) skip = 0;
      else if (arguments.length === 1) skip = len - s;
      else { skip = toInt(skipCount); skip = skip < 0 ? 0 : skip > len - s ? len - s : skip; }
      var newLen = len + items - skip;
      if (newLen > MAX) throw new TypeError('The array would be too long');
      var A = arrayCreate(newLen), i = 0, r = s + skip, k;
      for (; i < s; i++) put(A, i, O[i]);
      for (k = 0; k < items; k++) put(A, i++, arguments[k + 2]);
      for (; i < newLen; i++, r++) put(A, i, O[r]);
      return A;
    },
    with: function (index, value) {
      var O = toObj(this), len = lenOf(O), r = toInt(index), at = r >= 0 ? r : len + r;
      if (at >= len || at < 0) throw new RangeError('Invalid index');
      var A = arrayCreate(len);
      for (var k = 0; k < len; k++) put(A, k, k === at ? value : O[k]);
      return A;
    },
  };
  defProp(m.with, 'name', { value: 'with' });
  for (var name in m) defProp(AP, name, { value: m[name], writable: true, enumerable: false, configurable: true });

  // String.raw reads raw.length and walks it in native code, so { raw: { length: 2 ** 53 - 1 } } never returned
  // (R1.1-4, round 3; D-25). Here, as for the walkers above: length read once, every step bytecode.
  function toObject(v) { if (v === null || v === undefined) throw new TypeError('Cannot convert undefined or null to object'); return Obj(v); }
  // A method, as the built-in is: no prototype, and not a constructor (R1.F1-4 (2)).
  var raw = { raw(template) {
    var subs = arguments.length - 1, lits = toObject(toObject(template).raw), len = toLen(lits.length), R = '', i = 0;
    if (len <= 0) return R;
    for (;;) {
      R += toStr(lits[i]);
      if (i + 1 === len) return R;
      if (i < subs) R += toStr(arguments[i + 1]);
      i++;
    }
  } }.raw;
  defProp(Str, 'raw', { value: raw, writable: true, enumerable: false, configurable: true });
}`;
