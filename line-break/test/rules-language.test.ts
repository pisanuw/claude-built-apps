/**
 * AC-60 and AC-61: the rule language. The parser accepts the documented subset and refuses anything else with the
 * line and column (more than 30 refused forms); a parsed program runs in this app's own interpreter, one step for
 * each syntax node evaluated, the same answer and steps every time, and stops with a plain message at the step limit,
 * a call depth over 1,000, arrays over 200,000 elements in all, or a run-time error with its line.
 */
import { describe, expect, it } from 'vitest';
import { compileRule, RuleStop, RuleSyntaxError, type CompiledRule } from '../src/rules/language';
import { MAX_MESSAGE, runParagraph, runRule } from '../src/rules/run';
import { MAX_ARRAY_ELEMENTS, MAX_CALL_DEPTH, STEP_LIMIT } from '../src/rules/limits';
import { RULE_PARAGRAPHS } from '../src/levels/world4';
import { STARTER_RULE } from '../src/rules/starter';
import { linesOf } from '../src/core/penalties';
import { RuleParagraph } from '../src/rules/paragraph';

const LEVEL = RULE_PARAGRAPHS[0].scoring;
/** The same paragraph in a column it fits on one line, so that a rule returning [] sets it allowed. */
const ONE_LINE = { ...LEVEL, width: 10_000_000 };
const BIG = 10_000_000;

/** A rule with `form` as its fourth line, after `a` (an array) and `x` (a number). */
const withForm = (form: string) => `function breakLines(p) {\n  const a = [1, 2];\n  let x = 1;\n  ${form}\n  return [];\n}\n`;

/** [form, the text the refusal points at (column = 3 + its place in the form), words of the message]. */
const REFUSED: readonly (readonly [string, string, string])[] = [
  ['eval(1);', 'eval', '`eval` is not part of the rule language.'],
  ['this;', 'this', '`this` is not part of the rule language.'],
  ['new Array(3);', 'new', '`new` is not part of the rule language.'],
  ["import('x');", 'import', '`import` is not part of the rule language.'],
  ['p.constructor;', 'constructor', '`.constructor` is not part of the rule language.'],
  ['a.__proto__;', '__proto__', '`.__proto__` is not part of the rule language.'],
  ['a.prototype;', 'prototype', '`.prototype` is not part of the rule language.'],
  ['globalThis;', 'globalThis', '`globalThis` is not part of the rule language.'],
  ['window;', 'window', '`window` is not part of the rule language.'],
  ['fetch(1);', 'fetch', '`fetch` is not part of the rule language.'],
  ['p[x];', 'p[', 'Only an array can be indexed with [ ].'],
  ['Math[x];', 'Math', 'Only an array can be indexed with [ ].'],
  ['p.line(0, 1)[0];', 'p.line', 'Only an array can be indexed with [ ].'],
  ['x = p.n[0];', 'p.n', 'Only an array can be indexed with [ ].'],
  ['a["length"];', '"length"', 'Only an array can be indexed with [ ], by a number.'],
  ['({});', '{}', 'Objects ({ … }) are not part of the rule language; use arrays.'],
  ['x => x;', 'x =>', 'Arrow functions are not part of the rule language'],
  ['const f = function () {};', 'function', 'A function can only be declared, as function name(…) { … }.'],
  ['class A {}', 'class', 'Classes are not part of the rule language.'],
  ['"text";', '"text"', 'Text is not part of the rule language.'],
  ['`t`;', '`t`', 'Text is not part of the rule language.'],
  ['/re/;', '/re/', 'Regular expressions are not part of the rule language.'],
  ['null;', 'null', '`null` is not part of the rule language.'],
  ['x ? 1 : 2;', 'x ?', 'The ? : operator is not part of the rule language; use if and else.'],
  ['var y = 1;', 'var', '`var` is not part of the rule language; use let or const.'],
  ['let y;', 'y', 'Give `y` a starting value: let y = 0;'],
  ['switch (x) {}', 'switch', '`switch` is not part of the rule language; use if and else.'],
  ['do {} while (false);', 'do', '`do … while` is not part of the rule language; use while.'],
  ['for (const k of a) {}', 'for', '`for … of` is not part of the rule language'],
  ['for (const k in a) {}', 'for', '`for … in` is not part of the rule language'],
  ['try {} catch (e) {}', 'try', '`try` is not part of the rule language.'],
  ['throw 1;', 'throw', '`throw` is not part of the rule language.'],
  ['outer: for (;;) {}', 'outer', 'Labels are not part of the rule language.'],
  ['x, a;', 'x,', 'The comma operator is not part of the rule language.'],
  ['x ** 2;', 'x **', 'The operator ** is not part of the rule language.'],
  ['x & 1;', 'x &', 'The operator & is not part of the rule language.'],
  ['typeof x;', 'typeof', 'The operator typeof is not part of the rule language.'],
  ['delete a[0];', 'delete', 'The operator delete is not part of the rule language.'],
  ['[...a];', '...', 'Spread (…) is not part of the rule language.'],
  ['let [b] = a;', '[b]', 'Destructuring is not part of the rule language.'],
  ['Math.random();', 'random', 'Math.random is not part of the rule language'],
  ['a.slice(1);', 'slice', '`.slice` is not part of the rule language.'],
  ['a?.length;', 'a?.', 'Optional chaining (?.) is not part of the rule language.'],
  ['x in a;', 'x in', 'The operator in is not part of the rule language.'],
  ['p.n = 3;', 'p.n', 'Only a name or an array element can be changed.'],
  ['Infinity = 1;', 'Infinity', '`Infinity` cannot be changed.'],
  ['const k = 1; k = 2;', 'k = 2', '`k` is a const and cannot be changed; declare it with let.'],
  ['{ function g() {} }', 'function', 'A function can be declared only at the top level or directly inside another function'],
  ['let Math = 1;', 'Math', '`Math` cannot be used as a name.'],
  ['1n;', '1n', 'BigInt numbers are not part of the rule language.'],
  ['x = undefined;', 'undefined', '`undefined` is not part of the rule language.'],
  ['arguments;', 'arguments', '`arguments` is not part of the rule language.'],
  ['f(1);', 'f(', '`f` is not defined: declare it with function f(…) { … }.'],
  ['breakLines = 1;', 'breakLines', '`breakLines` is a function and cannot be changed.'],
  ['x = breakLines;', 'breakLines', '`breakLines` is a function: it can only be called, as breakLines(…).'],
  ['p.line;', 'p.line', '.line can only be called, as .line(…).'],
  ['Math.min;', 'Math', 'Math.min can only be called, as Math.min(…).'],
  ['x = y;', 'y', '`y` is not defined: declare it with let or const first.'],
  ['~x;', '~', 'The operator ~ is not part of the rule language.'],
  ['x ?? 1;', 'x ??', 'The operator ?? is not part of the rule language.'],
];

describe('AC-60: the parser refuses every form outside the language, naming the line and column', () => {
  it(`refuses ${REFUSED.length} forms, each with the line, the column and why`, () => {
    expect(REFUSED.length).toBeGreaterThanOrEqual(30);
    for (const [form, at, words] of REFUSED) {
      const column = 3 + form.indexOf(at);
      let err: unknown = null;
      try {
        compileRule(withForm(form));
      } catch (e) {
        err = e;
      }
      expect(err, form).toBeInstanceOf(RuleSyntaxError);
      const e = err as RuleSyntaxError;
      expect([e.line, e.column, form]).toEqual([4, column, form]);
      expect(e.detail, form).toContain(words);
      expect(e.message).toBe(`Line 4, column ${column}: ${e.detail}`);
    }
  });

  it('refuses a rule without breakLines(p), and what JavaScript itself cannot parse, with the place', () => {
    const at = (src: string) => {
      try {
        compileRule(src);
      } catch (e) {
        if (e instanceof RuleSyntaxError) return [e.line, e.column, e.detail];
      }
      return null;
    };
    expect(at('function f(p) { return []; }')).toEqual([1, 1, 'The rule needs a function breakLines(p) { … } at the top level.']);
    expect(at('function breakLines() { return []; }')).toEqual([1, 1, 'breakLines needs one parameter: function breakLines(p) { … }.']);
    expect(at('async function breakLines(p) {}')?.[2]).toBe('`async` is not part of the rule language.');
    expect(at('function* breakLines(p) {}')?.[2]).toBe('Generators are not part of the rule language.');
    expect(at('function breakLines(p = 1) { return []; }')).toEqual([1, 21, 'Default values are not part of the rule language.']);
    expect(at('function breakLines(...p) { return []; }')).toEqual([1, 21, 'Rest parameters are not part of the rule language.']);
    expect(at('function breakLines(p) { return [] }\nfunction breakLines(p) { return [] }')).toEqual([2, 10, '`breakLines` is declared twice.']);
    expect(at('function breakLines(p, p) { return []; }')).toEqual([1, 24, '`p` is named twice.']);
    expect(at('import x from "y";\nfunction breakLines(p) {}')?.slice(0, 2)).toEqual([1, 1]);
    expect(at('function breakLines(p) {\n  return [;\n}')?.slice(0, 2)).toEqual([2, 11]);
    expect(at('function breakLines(p) {\n  return;\n}\nreturn 1;')).toEqual([4, 1, "'return' outside of function."]);
    // Nesting deeper than the browser's stack could take is refused, not run.
    const deep = `function breakLines(p) { return ${'['.repeat(150)}${']'.repeat(150)}; }`;
    expect(at(deep)?.[2]).toMatch(/nested more than 100 deep/);
    // Deeper still, the parser itself runs out of stack and says so.
    expect(at(`function breakLines(p) {\n  return ${'('.repeat(9000)}1${')'.repeat(9000)};\n}`)?.[2]).toBe('Not enough stack space to parse input.');
  });
});

describe('AC-60: the language it accepts', () => {
  const value = (body: string) => runParagraph(compileRule(`function breakLines(p) {\n${body}\n}`), ONE_LINE, BIG);
  const returns = (body: string) => {
    const r = value(body);
    if (r.ok) return r.answer;
    return r.message;
  };

  it('functions, let, const, if, for, while, break, continue, return, recursion and functions declared after use', () => {
    const src = `
const START = 1;
function breakLines(p) {
  const out = [];
  for (let i = START; i < 30; i++) {
    if (i % 2 === 0) {
      continue;
    } else if (i > 9) {
      break;
    }
    out.push(twice(i));
  }
  let k = 0;
  while (true) {
    k += 1;
    if (k >= 3) { break; }
  }
  out.push(fact(k));
  return [];
}
function twice(v) { return helper(v) * 2; function helper(w) { return w; } }
function fact(n) { if (n <= 1) { return 1; } return n * fact(n - 1); }`;
    const r = runParagraph(compileRule(src), ONE_LINE, BIG);
    expect(r).toMatchObject({ ok: true, answer: [] });
  });

  it('an empty statement, and a for loop whose start is an expression or empty', () => {
    expect(returns('  let i = 0;\n  ;\n  for (i = 5; i < 7; i++) { ; }\n  for (;;) { break; }\n  if (i !== 7) { return [1]; }\n  return [];')).toEqual([]);
  });

  it('numbers, booleans, Infinity, arithmetic, comparison and logic, assignment operators, ++ and --', () => {
    // Each check pushes 1 when it holds; the rule returns the positions of the failures (none) as breaks.
    const checks = [
      '7 % 3 === 1', '-(2 - 5) === 3', '10 / 4 === 2.5', '2 * 3 + 1 === 7', '1 < 2 && 2 <= 2 && 3 > 2 && 3 >= 3', '1 !== 2 && 1 == 1 && 1 != 2',
      '!(true && false) && (false || true)', '(0 || 5) === 5 && (3 && 4) === 4', 'Infinity > 1e300', 'Math.min(3, 1, 2) === 1', 'Math.max(3, 1, 2) === 3',
      'Math.abs(-4) === 4', 'Math.floor(2.7) === 2', 'Math.min() === Infinity',
    ];
    const body = `  const fails = [];\n${checks.map((c, i) => `  if (!(${c})) { fails.push(${i + 1}); }`).join('\n')}
  let v = 10; v += 5; v -= 3; v *= 2; v /= 4; v %= 4;
  if (v !== 2) { fails.push(100); }
  let u = 1; const before = u++; const after = ++u; u--; --u;
  if (before !== 1 || after !== 3 || u !== 1) { fails.push(101); }
  return fails;`;
    expect(returns(body)).toEqual([]);
  });

  it('arrays: literals, indexing, writing at the length, length, push, pop and reverse', () => {
    const body = `  const a = [3, 1];
  a.push(4, 1);
  a[a.length] = 5;
  a[0] = 2;
  const top = a.pop();
  a.reverse();
  const nested = [[1], [2, 3]];
  nested[1].push(a.length);
  if (top !== 5 || a.length !== 4 || a[0] !== 1 || a[3] !== 2 || nested[1][2] !== 4) { return [1]; }
  return [];`;
    expect(returns(body)).toEqual([]);
  });

  it('array elements with compound assignment, ++ and --, and their stops (D-132: the write checks the index again)', () => {
    const body = `  const a = [3, 1];
  a[0] += 4;
  a[1] *= 5;
  const before = a[0]++;
  const after = ++a[1];
  a[1]--;
  --a[0];
  if (a[0] !== 7 || a[1] !== 5 || before !== 7 || after !== 6) { return [1]; }
  return [];`;
    expect(returns(body)).toEqual([]);
    const at = (line: string) => runRule(`function breakLines(p) {\n  const a = [1, 2];\n  ${line}\n  return [];\n}`, [ONE_LINE], BIG)[0];
    expect(at('a[a.length] += 1;')).toMatchObject({ kind: 'error', line: 3, message: 'Line 3: this has no value yet.' });
    expect(at('a[a.length]++;')).toMatchObject({ kind: 'error', line: 3, message: 'Line 3: this has no value yet.' });
    expect(at('const b = [[1]]; b[0]++;')).toMatchObject({ kind: 'error', line: 3, message: 'Line 3: ++ needs a number.' });
    expect(at('a[0] -= [1];')).toMatchObject({ kind: 'error', line: 3, message: 'Line 3: - needs a number.' });
    // The index was the length when checked; the value's own pop then shortened the array: no hole is made.
    expect(at('a[2] = a.pop();')).toMatchObject({ kind: 'error', line: 3, message: 'Line 3: index 2 is outside the array (its length is 1).' });
    expect(at('const x = a.width;')).toMatchObject({ kind: 'error', line: 3, message: 'Line 3: .width is only for p or a line.' });
    expect(at('const x = a.n;')).toMatchObject({ kind: 'error', line: 3, message: 'Line 3: .n is only for p.' });
  });

  it('the members of p and the fields of a line', () => {
    const body = `  const l = p.line(0, 5);
  const z = p.line(0, 0);
  const m = p.line(5, 9);
  if (p.n !== ${ONE_LINE.words.length} || p.width !== ${ONE_LINE.width}) { return [1]; }
  if (z.allowed !== true || z.demerits !== 0 || z.fitness !== 2 || z.hyphen !== false || z.width !== 0) { return [2]; }
  if (l.width <= 0 || (l.allowed && l.demerits === Infinity) || p.join(l, m) < 0 || p.join(z, l) < 0) { return [3]; }
  return [];`;
    expect(returns(body)).toEqual([]);
  });

  it('the shipped starter is in the language', () => {
    expect(() => compileRule(STARTER_RULE)).not.toThrow();
  });
});

describe('AC-61: run-time stops, each with a plain message', () => {
  it('stops at the step limit, naming the limit', () => {
    const r = runRule('function breakLines(p) {\n  while (true) {}\n}', [ONE_LINE], 1000)[0];
    expect(r).toMatchObject({ ok: false, kind: 'steps', message: 'Stopped after 1,000 steps, the limit for one paragraph.', steps: 1001 });
    const big = runRule('function breakLines(p) {\n  while (true) {}\n}', [ONE_LINE], 2_000_000)[0];
    expect(big).toMatchObject({ kind: 'steps', message: 'Stopped after 2,000,000 steps, the limit for one paragraph.' });
  });

  it('stops at a call depth over 1,000 (breakLines counts as one), and not at 1,000', () => {
    const rec = (k: number) => `function f(k) {\n  if (k === 0) { return 0; }\n  return 1 + f(k - 1);\n}\nfunction breakLines(p) { f(${k}); return []; }`;
    // breakLines, then f(k) down to f(0): k + 2 calls deep.
    expect(runRule(rec(MAX_CALL_DEPTH - 2), [ONE_LINE], BIG)[0]).toMatchObject({ ok: true });
    expect(runRule(rec(MAX_CALL_DEPTH - 1), [ONE_LINE], BIG)[0]).toMatchObject({ ok: false, kind: 'depth', line: 3, message: 'Stopped: calls nested more than 1,000 deep (line 3).' });
  });

  it('R5.1-3: the depth of 1,000 holds at the deepest nesting, on the interpreter’s own stack, not the browser’s', () => {
    // Each call sits inside 45 nested ifs (MAX_NESTING allows about 100 levels of nesting in all).
    const ifs = 45;
    const rec = (k: number) =>
      `function down(k, p) {\n${'  if (true) {\n'.repeat(ifs)}  if (k === 0) { return []; }\n  return down(k - 1, p);\n${'  }\n'.repeat(ifs)}}\nfunction breakLines(p) { return down(${k}, p); }`;
    expect(runRule(rec(MAX_CALL_DEPTH - 2), [ONE_LINE], BIG)[0]).toMatchObject({ ok: true, answer: [] });
    expect(runRule(rec(MAX_CALL_DEPTH - 1), [ONE_LINE], BIG)[0]).toMatchObject({ ok: false, kind: 'depth', message: `Stopped: calls nested more than 1,000 deep (line ${ifs + 3}).` });
    // A memoized top-down program (hint 2 written as recursion) runs at every position of the longest paragraph.
    const memo = `function best(p, memo, j) {
  if (j === 0) { return 0; }
  if (memo[j] !== -1) { return memo[j]; }
  let b = Infinity;
  for (let i = Math.max(0, j - 30); i < j; i++) {
    const l = p.line(i, j);
    if (l.allowed) { b = Math.min(b, best(p, memo, i) + l.demerits); }
  }
  memo[j] = b;
  return b;
}
function breakLines(p) {
  const memo = [];
  for (let j = 0; j <= p.n; j++) { memo.push(-1); }
  best(p, memo, p.n);
  return [];
}`;
    const longest = RULE_PARAGRAPHS.reduce((a, b) => (b.scoring.words.length > a.scoring.words.length ? b : a)).scoring;
    expect(runRule(memo, [{ ...longest, width: 10_000_000 }], BIG)[0]).toMatchObject({ ok: true });
  });

  it('R5.1-3: any other failure of the browser during a run (a RangeError) stops it with a plain message', () => {
    class Failing extends RuleParagraph {
      override line(): never {
        throw new RangeError('Invalid array length');
      }
    }
    const rule = compileRule('function breakLines(p) {\n  return p.line(0, 1);\n}');
    let caught: unknown;
    try {
      rule.run(new Failing(ONE_LINE), BIG);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(RuleStop);
    expect(caught).toMatchObject({ kind: 'memory', message: 'Stopped: this browser ran out of room for the run.', steps: 4 });
    // Anything else is not the rule's doing and is not hidden.
    class Broken extends RuleParagraph {
      override line(): never {
        throw new TypeError('broken');
      }
    }
    expect(() => rule.run(new Broken(ONE_LINE), BIG)).toThrow(TypeError);
  });

  it('R5.1-2: a stop’s message is cut to 300 characters on its way to the page, whatever made it', () => {
    const long: CompiledRule = {
      run: () => {
        throw Object.assign(new RuleStop('error', 2, `Line 2: ${'x'.repeat(10_000)}`), { steps: 7 });
      },
    };
    const r = runParagraph(long, LEVEL, BIG);
    expect(r).toMatchObject({ ok: false, kind: 'error', line: 2, steps: 7 });
    expect(r.ok ? '' : r.message).toHaveLength(MAX_MESSAGE);
    expect(r.ok ? '' : r.message).toMatch(/^Line 2: x+…$/);
  });

  it('R5.1-1: a call counts one step for each local name it makes room for, and entering a block one for each name it declares', () => {
    const lets = (k: number) => Array.from({ length: k }, (_, i) => `let v${i} = 0;`).join(' ');
    const steps = (src: string) => runRule(src, [ONE_LINE], BIG)[0].steps;
    // A function with 900 local names, called once, against one with 9; the lets sit in a block that never runs.
    const call = (k: number) => `function f() {\n  if (false) { ${lets(k)} }\n  return 0;\n}\nfunction breakLines(p) { f(); return []; }`;
    expect(steps(call(900)) - steps(call(9))).toBe(891);
    // A loop body with 900 names, entered 10 times, against one with 9: the body leaves at once (continue). The
    // names count at each entry, and once more at breakLines's call (they are its local names too).
    const block = (k: number) => `function breakLines(p) {\n  for (let i = 0; i < 10; i++) { continue; ${lets(k)} }\n  return [];\n}`;
    expect(steps(block(900)) - steps(block(9))).toBe(10 * 891 + 891);
    // Functions declared inside a function cost nothing at a call: no closure is made for them (D-132).
    const inner = (k: number) => `function f() {\n${Array.from({ length: k }, (_, i) => `  function g${i}() { return 0; }`).join('\n')}\n  return 0;\n}\nfunction breakLines(p) { f(); return []; }`;
    expect(steps(inner(900))).toBe(steps(inner(9)));
    // breakLines's own names count too.
    expect(steps(`function breakLines(p) {\n  if (false) { ${lets(50)} }\n  return [];\n}`) - steps('function breakLines(p) {\n  if (false) { }\n  return [];\n}')).toBe(50);
  });

  it('R5.1-2: a message describes a rule’s value and never turns it into text, at once and short', () => {
    // An array doubled 40 times: as text it would hold 2^40 zeros.
    const doubled = (use: string) => `function breakLines(p) {\n  let a = [0];\n  for (let k = 0; k < 40; k++) { a = [a, a]; }\n  const b = [1];\n  ${use}\n  return [];\n}`;
    const cases: [string, string][] = [
      ['return p.line(a, 1);', 'Line 5: p.line(a list of 2, 1) needs whole numbers with 0 ≤ i < j ≤ p.n (p.n is 84), or p.line(0, 0).'],
      ['const x = b[a];', 'Line 5: index a list of 2 is outside the array (its length is 1).'],
      ['b[a] = 1;', 'Line 5: index a list of 2 is outside the array (its length is 1).'],
      ['b[a] += 1;', 'Line 5: index a list of 2 is outside the array (its length is 1).'],
      ['const x = b[p.line(0, 1)];', 'Line 5: index a line is outside the array (its length is 1).'],
      ['const x = b[p];', 'Line 5: index p is outside the array (its length is 1).'],
      ['const x = b[1 / 0 - 1 / 0];', 'Line 5: index not a number is outside the array (its length is 1).'],
      ['const x = b[-1 / 0];', 'Line 5: index -Infinity is outside the array (its length is 1).'],
      ['const x = p.line(1 / 0, 2);', 'Line 5: p.line(Infinity, 2) needs whole numbers with 0 ≤ i < j ≤ p.n (p.n is 84), or p.line(0, 0).'],
      ['const x = p.line(true, 2);', 'Line 5: p.line(true, 2) needs whole numbers with 0 ≤ i < j ≤ p.n (p.n is 84), or p.line(0, 0).'],
    ];
    for (const [use, message] of cases) {
      const r = runRule(doubled(use), [ONE_LINE], BIG)[0];
      expect(r, use).toMatchObject({ ok: false, kind: 'error', line: 5, message });
      expect(r.ok ? 0 : r.message.length, use).toBeLessThan(200);
    }
  });

  it('stops at more than 200,000 array elements in all, and not at 200,000; pop gives one back', () => {
    const fill = (k: number, extra = '') => `function breakLines(p) {\n  const a = [];\n  for (let i = 0; i < ${k}; i++) {\n    a.push(i);\n  }\n${extra}  return [];\n}`;
    expect(runRule(fill(MAX_ARRAY_ELEMENTS), [ONE_LINE], BIG)[0]).toMatchObject({ ok: true });
    expect(runRule(fill(MAX_ARRAY_ELEMENTS + 1), [ONE_LINE], BIG)[0]).toMatchObject({ ok: false, kind: 'memory', line: 4, message: 'Stopped: the arrays hold more than 200,000 elements in all (line 4).' });
    expect(runRule(fill(MAX_ARRAY_ELEMENTS, '  a.pop();\n  a.push(1);\n'), [ONE_LINE], BIG)[0]).toMatchObject({ ok: true });
    expect(runRule(fill(MAX_ARRAY_ELEMENTS, '  const b = [1];\n'), [ONE_LINE], BIG)[0]).toMatchObject({ kind: 'memory', line: 6 });
    expect(runRule(fill(MAX_ARRAY_ELEMENTS, '  a[a.length] = 1;\n'), [ONE_LINE], BIG)[0]).toMatchObject({ kind: 'memory', line: 6 });
  });

  it('a run-time error says its line', () => {
    const at = (body: string) => runRule(`function breakLines(p) {\n  const a = [1, 2];\n  let x = 1;\n${body}\n  return [];\n}`, [ONE_LINE], BIG)[0];
    expect(at('  x = a[2];')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: index 2 is outside the array (its length is 2).' });
    expect(at('  x = a[0.5];')).toMatchObject({ kind: 'error', line: 4 });
    expect(at('  a[3] = 1;')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: index 3 is outside the array (its length is 2).' });
    expect(at('  x = x[0];')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: only an array can be indexed with [ ].' });
    expect(at('  x = a + 1;')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: + needs a number.' });
    expect(at('  x = a.length.length;')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: .length is only for an array.' });
    expect(at('  x = p.line(5, 3);')).toMatchObject({ kind: 'error', line: 4 });
    expect(at('  x = p.line(0, 9999);').ok ? '' : (at('  x = p.line(0, 9999);') as { message: string }).message).toMatch(/^Line 4: p\.line\(0, 9999\) needs whole numbers/);
    expect(at('  x = p.join(p.line(0, 3), p.line(4, 6));')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: p.join needs two neighbouring lines: the second starts where the first ends.' });
    expect(at('  x = p.join(1, 2);')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: p.join needs two lines from p.line(i, j).' });
    expect(at('  x = a.demerits;')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: .demerits is only for a line from p.line(i, j).' });
    expect(at('  a.pop(); a.pop(); a.pop();')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: .pop on an empty array.' });
    expect(at('  x = 1 == true;')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: == compares two values of one kind; use === to compare values of different kinds.' });
    expect(at('  x = f();\n  return [];\n}\nfunction f() {\n}\nfunction h() {')).toMatchObject({ kind: 'error', line: 4, message: expect.stringMatching(/^Line 4: this has no value/) });
    expect(at('  x = y + 1;\n  let y = 2;')).toMatchObject({ kind: 'error', line: 4 });
    expect(at('  x = g(1);\n}\nfunction g(a, b) { return 1;')).toMatchObject({ kind: 'error', line: 4, message: 'Line 4: g needs 2 values, and got 1.' });
  });

  it('a setting with a line that is too tight is not allowed, saying which line and its badness', () => {
    // A column 100 units narrower than a line of a few words squeezes it; with no tolerance, it is too tight.
    const p = new RuleParagraph(LEVEL);
    const squeezed = (k: number) => ({ ...LEVEL, tolerance: 0, width: p.line(0, k).width - 100 });
    const k = Array.from({ length: p.n - 1 }, (_, i) => i + 1).find((j) => linesOf(squeezed(j), [j])[0].state === 'too_tight') as number;
    const strict = squeezed(k);
    expect(k).toBeDefined();
    expect(runRule(`function breakLines(p) { return [${k}]; }`, [strict], BIG)[0]).toMatchObject({ ok: false, kind: 'not_allowed', line: 1, message: expect.stringMatching(/^Line 1 of the setting is too tight \(badness [\d,]+\), so the setting is not allowed\.$/) });
  });

  it('a rule that returns something other than rising positions fails that paragraph, saying what it returned', () => {
    const ret = (v: string) => runRule(`function breakLines(p) { return ${v}; }`, [ONE_LINE], BIG)[0];
    for (const v of ['1', 'true', '[3, 2]', '[0]', '[1.5]', `[${LEVEL.words.length + 1}]`, '[[1]]', 'p.line(0, 0)'])
      expect(ret(v), v).toMatchObject({ ok: false, kind: 'bad_answer', message: expect.stringMatching(/^breakLines must return a list of rising whole numbers between 1 and p\.n/) });
    expect(runRule('function breakLines(p) { }', [ONE_LINE], BIG)[0]).toMatchObject({ kind: 'bad_answer', message: expect.stringContaining('it returned nothing') });
  });

  it('counts one step per syntax node evaluated, and the same program gives the same answer and steps every time', () => {
    // The return statement (1), the array literal (1) and its two numbers (2).
    expect(runRule('function breakLines(p) { return [5, 9]; }', [ONE_LINE], BIG)[0]).toMatchObject({ steps: 4 });
    // let (1) and its 0 (1); the expression statement (1), the assignment (1), the binary + (1), x (1) and 1 (1); and
    // the call's room for its one local name, x (1, R5.1-1).
    expect(runRule('function breakLines(p) { let x = 0; x = x + 1; return [5, 9]; }', [ONE_LINE], BIG)[0].steps).toBe(4 + 2 + 5 + 1);
    const once = runRule(STARTER_RULE, RULE_PARAGRAPHS.map((p) => p.scoring), STEP_LIMIT);
    const again = runRule(STARTER_RULE, RULE_PARAGRAPHS.map((p) => p.scoring), STEP_LIMIT);
    expect(again).toEqual(once);
    const rule = compileRule(STARTER_RULE);
    expect(runParagraph(rule, LEVEL, STEP_LIMIT)).toEqual(runParagraph(rule, LEVEL, STEP_LIMIT));
  });

  it('R5.2-1: a name read across function levels costs one step for each level crossed', () => {
    // The loop reads x, declared `depth` functions up, or its own i: the same nodes, so the difference is the levels.
    const rule = (depth: number, read: string) => {
      let inner = `function g0() { let s = 0; for (let i = 0; i < 1000; i++) { s = s + ${read}; } return s; }`;
      for (let d = 1; d < depth; d++) inner = `function g${d}() { ${inner} return g${d - 1}(); }`;
      return `function breakLines(p) { let x = 1; ${inner} g${depth - 1}(); return [5, 9]; }`;
    };
    const steps = (depth: number, read: string) => runRule(rule(depth, read), [ONE_LINE], BIG)[0].steps as number;
    for (const depth of [1, 3, 45]) expect(steps(depth, 'x') - steps(depth, 'i'), `depth ${depth}`).toBe(1000 * depth);
  });

  it('a reverse counts one step for each element it moves', () => {
    const steps = (k: number) => runRule(`function breakLines(p) {\n  const a = [];\n  for (let i = 0; i < ${k}; i++) { a.push(i); }\n  a.reverse();\n  return [];\n}`, [ONE_LINE], BIG)[0].steps;
    const without = (k: number) => runRule(`function breakLines(p) {\n  const a = [];\n  for (let i = 0; i < ${k}; i++) { a.push(i); }\n  a.length;\n  return [];\n}`, [ONE_LINE], BIG)[0].steps;
    expect(steps(1000) - without(1000)).toBe(1000);
  });
});
