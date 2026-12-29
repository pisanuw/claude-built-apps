/**
 * World 4's rule language (AC-60, AC-61): a small subset of JavaScript, parsed with acorn and then checked against an
 * allowed list, and run by this file's own interpreter. Nothing here hands a player's text to the browser's
 * JavaScript engine: there is no `eval`, no `new Function` and no script element (test/rules-security.test.ts reads
 * every file of `src/` for them).
 *
 * The language (the reference on `#/rules` says the same in words):
 * - `function` declarations, at the top level or directly in a function's body (not inside a block), called by name
 *   (a function is not a value); recursion is allowed;
 * - `let` and `const` with a starting value; `if` and `else`, `for (…; …; …)`, `while`, `break`, `continue`, `return`;
 * - numbers, `true`, `false`, `Infinity`; `+ - * / %`, unary `-`, `< <= > >= === !== == !=`, `&& || !`; `=`, `+=`,
 *   `-=`, `*=`, `/=`, `%=`, `++` and `--`;
 * - arrays: `[a, b]`, `a[i]` (a whole number from 0 to the length; writing at the length adds an element), `a.length`,
 *   `a.push(x, …)`, `a.pop()`, `a.reverse()`;
 * - `Math.min`, `Math.max`, `Math.abs`, `Math.floor`;
 * - the members of `p` (src/rules/paragraph.ts) and the fields of a line.
 * Anything else is refused with its line and column.
 *
 * Running: one step is counted for every syntax node evaluated (a `reverse` also counts one step for each element it
 * moves), and a run stops with a plain message at the step limit, at a call depth over 1,000, at more than 200,000
 * array elements in all (every element put into an array counts; `pop` takes one back), or at a run-time error, with
 * its line. Nothing in a run reads the clock or a random number, so a program and a paragraph give the same answer and
 * the same steps every time.
 */
import { parse as acornParse } from 'acorn';
import { LINE_FIELDS, LineRecord, RuleParagraph } from './paragraph';
import { MAX_ARRAY_ELEMENTS, MAX_CALL_DEPTH, MAX_NESTING } from './limits';

/** A refusal of the text, at a line and column (1-based). */
export class RuleSyntaxError extends Error {
  constructor(
    readonly line: number,
    readonly column: number,
    readonly detail: string,
  ) {
    super(`Line ${line}, column ${column}: ${detail}`);
    this.name = 'RuleSyntaxError';
  }
}

/** Why a run stopped. */
export type StopKind = 'steps' | 'depth' | 'memory' | 'error';

export class RuleStop extends Error {
  constructor(
    readonly kind: StopKind,
    readonly line: number | null,
    message: string,
  ) {
    super(message);
    this.name = 'RuleStop';
  }
}

/** Names that are part of JavaScript or the browser and not of the rule language, refused with that sentence. */
const NOT_IN_LANGUAGE = new Set([
  'eval', 'Function', 'globalThis', 'window', 'self', 'document', 'fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts',
  'postMessage', 'close', 'setTimeout', 'setInterval', 'queueMicrotask', 'Worker', 'location', 'navigator', 'localStorage',
  'indexedDB', 'caches', 'crypto', 'console', 'alert', 'Object', 'Array', 'Reflect', 'Proxy', 'Symbol', 'JSON', 'Date',
  'Promise', 'arguments', 'constructor', 'prototype', '__proto__', 'undefined', 'NaN', 'String', 'Number', 'Boolean',
  'require', 'module', 'exports', 'process', 'BigInt', 'RegExp', 'Error', 'Map', 'Set', 'WeakMap', 'WeakRef',
]);

/** Names a rule may not declare. */
const RESERVED = new Set([...NOT_IN_LANGUAGE, 'Math', 'Infinity']);

const MATH = new Set(['min', 'max', 'abs', 'floor']);
const ARRAY_METHODS = new Set(['push', 'pop', 'reverse']);
const P_MEMBERS = new Set(['n', 'width', 'line', 'join']);
const LINE_NAMES = new Set<string>(LINE_FIELDS);
/** Every name that may follow a dot. */
const MEMBER_NAMES = new Set(['length', ...ARRAY_METHODS, ...MATH, ...P_MEMBERS, ...LINE_NAMES]);

const BINARY = new Set(['+', '-', '*', '/', '%', '<', '<=', '>', '>=', '===', '!==', '==', '!=']);
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=']);

type Value = number | boolean | Value[] | LineRecord | RuleParagraph;
/** A slot not yet given a value, or a call that gave none. */
type Maybe = Value | undefined;

interface Env {
  readonly slots: Maybe[];
  readonly funcs: Closure[];
  readonly parent: Env | null;
}

interface FnInfo {
  readonly name: string;
  readonly params: number;
  readonly size: number;
  /** Indexes into `funcs` of the functions declared in this body, in order. */
  readonly inner: FnInfo[];
  body: Stmt;
  readonly line: number;
}

interface Closure {
  readonly info: FnInfo;
  readonly env: Env;
}

/** A statement's completion: normal, break, continue, or return (the value is in the runtime). */
const NORMAL = 0;
const BREAK = 1;
const CONTINUE = 2;
const RETURN = 3;
type Stmt = (env: Env) => number;
type Expr = (env: Env) => Maybe;

/** The state of one run, read by every compiled node. */
interface Runtime {
  steps: number;
  limit: number;
  depth: number;
  elements: number;
  ret: Maybe;
}

/** A compiled rule: `run` sets one paragraph. */
export interface CompiledRule {
  run(paragraph: RuleParagraph, limit: number): { value: unknown; steps: number };
}

// ---- scopes, at compile time ------------------------------------------------------------------------------------

type Binding = { kind: 'var'; slot: number; constant: boolean } | { kind: 'fn'; index: number };

class FnScope {
  size = 0;
  readonly inner: FnInfo[] = [];
  constructor(readonly parent: BlockScope | null) {}
}

class BlockScope {
  readonly names = new Map<string, Binding>();
  readonly slots: number[] = [];
  constructor(
    readonly fn: FnScope,
    readonly parent: BlockScope | null,
  ) {}
}

/** Where a name is: how many functions up, and its binding. */
function resolve(scope: BlockScope, name: string): { hops: number; binding: Binding } | null {
  let hops = 0;
  let s: BlockScope | null = scope;
  while (s) {
    const b = s.names.get(name);
    if (b) return { hops, binding: b };
    const p: BlockScope | null = s.parent;
    if (p && p.fn !== s.fn) hops++;
    s = p;
  }
  return null;
}

// ---- the compiler ----------------------------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any -- acorn's nodes are walked by their `type` */
type AnyNode = any;

function where(node: AnyNode): { line: number; column: number } {
  return { line: node.loc.start.line, column: node.loc.start.column + 1 };
}

function refuse(node: AnyNode, detail: string): never {
  const w = where(node);
  throw new RuleSyntaxError(w.line, w.column, detail);
}

const describe: Record<string, string> = {
  ThisExpression: '`this` is not part of the rule language.',
  NewExpression: '`new` is not part of the rule language.',
  ImportExpression: '`import` is not part of the rule language.',
  ImportDeclaration: '`import` is not part of the rule language.',
  ExportNamedDeclaration: '`export` is not part of the rule language.',
  ExportDefaultDeclaration: '`export` is not part of the rule language.',
  ObjectExpression: 'Objects ({ … }) are not part of the rule language; use arrays.',
  ArrowFunctionExpression: 'Arrow functions are not part of the rule language; write function name(…) { … }.',
  FunctionExpression: 'A function can only be declared, as function name(…) { … }.',
  ClassDeclaration: 'Classes are not part of the rule language.',
  ClassExpression: 'Classes are not part of the rule language.',
  TemplateLiteral: 'Text is not part of the rule language.',
  TaggedTemplateExpression: 'Text is not part of the rule language.',
  ConditionalExpression: 'The ? : operator is not part of the rule language; use if and else.',
  SequenceExpression: 'The comma operator is not part of the rule language.',
  SpreadElement: 'Spread (…) is not part of the rule language.',
  AwaitExpression: '`await` is not part of the rule language.',
  YieldExpression: '`yield` is not part of the rule language.',
  SwitchStatement: '`switch` is not part of the rule language; use if and else.',
  DoWhileStatement: '`do … while` is not part of the rule language; use while.',
  ForInStatement: '`for … in` is not part of the rule language; use for (let i = 0; i < n; i++).',
  ForOfStatement: '`for … of` is not part of the rule language; use for (let i = 0; i < n; i++).',
  TryStatement: '`try` is not part of the rule language.',
  ThrowStatement: '`throw` is not part of the rule language.',
  LabeledStatement: 'Labels are not part of the rule language.',
  WithStatement: '`with` is not part of the rule language.',
  DebuggerStatement: '`debugger` is not part of the rule language.',
  ChainExpression: 'Optional chaining (?.) is not part of the rule language.',
  MetaProperty: 'This is not part of the rule language.',
  Super: '`super` is not part of the rule language.',
};

class Compiler {
  private depth = 0;
  /** Counts one step; throws at the limit. */
  private readonly tick: () => void;
  /** The bindings of breakLines's first parameter, the paragraph (for the refusal of p[…]). */
  private readonly paragraphBindings = new Set<Binding>();
  constructor(private readonly rt: Runtime) {
    this.tick = () => {
      if (++rt.steps > rt.limit) throw new RuleStop('steps', null, `Stopped after ${rt.limit.toLocaleString('en-US')} steps, the limit for one paragraph.`);
    };
  }

  private nest<T>(node: AnyNode, f: () => T): T {
    if (++this.depth > MAX_NESTING) refuse(node, `This is nested more than ${MAX_NESTING} deep.`);
    try {
      return f();
    } finally {
      this.depth--;
    }
  }


  program(node: AnyNode): { info: FnInfo; main: FnInfo } {
    const fn = new FnScope(null);
    const block = new BlockScope(fn, null);
    const body = this.body(node.body, block, fn, node);
    const info: FnInfo = { name: '(program)', params: 0, size: fn.size, inner: fn.inner, body, line: 1 };
    const main = fn.inner.find((f) => f.name === 'breakLines');
    if (!main) throw new RuleSyntaxError(1, 1, 'The rule needs a function breakLines(p) { … } at the top level.');
    if (main.params < 1) throw new RuleSyntaxError(main.line, 1, 'breakLines needs one parameter: function breakLines(p) { … }.');
    return { info, main };
  }

  /** A function body or the program: its functions first (hoisted), then its statements. */
  private body(stmts: AnyNode[], block: BlockScope, fn: FnScope, owner: AnyNode): Stmt {
    const fns: AnyNode[] = [];
    for (const s of stmts) {
      if (s.type === 'FunctionDeclaration') {
        this.declareName(s.id);
        if (block.names.has(s.id.name)) refuse(s.id, `\`${s.id.name}\` is declared twice.`);
        block.names.set(s.id.name, { kind: 'fn', index: fns.length });
        fns.push(s);
      }
    }
    this.declareLets(stmts, block, fn);
    const infos = fns.map((f) => this.functionInfo(f));
    fn.inner.push(...infos);
    // Compiled after every name of this body is known, so a function may call one declared after it.
    fns.forEach((f, i) => this.functionBody(f, block, infos[i]));
    void owner;
    return this.statements(stmts.filter((s) => s.type !== 'FunctionDeclaration'), block);
  }

  private declareName(id: AnyNode): void {
    if (RESERVED.has(id.name)) refuse(id, `\`${id.name}\` cannot be used as a name.`);
  }

  /** The `let` and `const` names of these statements, made known before any of them runs (as JavaScript does). */
  private declareLets(stmts: AnyNode[], block: BlockScope, fn: FnScope): void {
    for (const s of stmts) if (s.type === 'VariableDeclaration') this.declareVars(s, block, fn);
  }

  private declareVars(decl: AnyNode, block: BlockScope, fn: FnScope): void {
    if (decl.kind === 'var') refuse(decl, '`var` is not part of the rule language; use let or const.');
    for (const d of decl.declarations) {
      if (d.id.type !== 'Identifier') refuse(d.id, 'Destructuring is not part of the rule language.');
      this.declareName(d.id);
      if (!d.init) refuse(d, `Give \`${d.id.name}\` a starting value: let ${d.id.name} = 0;`);
      const slot = fn.size++;
      block.names.set(d.id.name, { kind: 'var', slot, constant: decl.kind === 'const' });
      block.slots.push(slot);
    }
  }

  private functionInfo(node: AnyNode): FnInfo {
    if (node.generator) refuse(node, 'Generators are not part of the rule language.');
    if (node.async) refuse(node, '`async` is not part of the rule language.');
    return { name: node.id.name, params: node.params.length, size: 0, inner: [], body: () => NORMAL, line: where(node).line };
  }

  private functionBody(node: AnyNode, outer: BlockScope, info: FnInfo): void {
    const fn = new FnScope(outer);
    const block = new BlockScope(fn, outer);
    for (const p of node.params) {
      if (p.type !== 'Identifier') refuse(p, p.type === 'AssignmentPattern' ? 'Default values are not part of the rule language.' : p.type === 'RestElement' ? 'Rest parameters are not part of the rule language.' : 'Destructuring is not part of the rule language.');
      this.declareName(p);
      if (block.names.has(p.name)) refuse(p, `\`${p.name}\` is named twice.`);
      const slot = fn.size++;
      const binding: Binding = { kind: 'var', slot, constant: false };
      block.names.set(p.name, binding);
      if (node.id.name === 'breakLines' && outer.parent === null && slot === 0) this.paragraphBindings.add(binding);
    }
    info.body = this.nest(node, () => this.body(node.body.body, block, fn, node));
    (info as { size: number }).size = fn.size;
    info.inner.push(...fn.inner);
  }

  private statements(stmts: AnyNode[], block: BlockScope): Stmt {
    const list = stmts.map((s) => this.statement(s, block));
    const slots = block.slots;
    const n = list.length;
    return (env) => {
      // Entering a block: its names have no value until their declaration runs.
      for (let k = 0; k < slots.length; k++) env.slots[slots[k]] = undefined;
      for (let k = 0; k < n; k++) {
        const c = list[k](env);
        if (c !== NORMAL) return c;
      }
      return NORMAL;
    };
  }

  private statement(node: AnyNode, block: BlockScope): Stmt {
    return this.nest(node, () => this.statementInner(node, block));
  }

  private statementInner(node: AnyNode, block: BlockScope): Stmt {
    const step = this.tick;
    switch (node.type) {
      case 'FunctionDeclaration':
        return refuse(node, 'A function can be declared only at the top level or directly inside another function, not inside a block.');
      case 'VariableDeclaration': {
        const inits = node.declarations.map((d: AnyNode) => {
          const r = resolve(block, d.id.name);
          const slot = r && r.binding.kind === 'var' ? r.binding.slot : -1;
          return { slot, value: this.value(d.init, block) };
        });
        return (env) => {
          step();
          for (const d of inits) env.slots[d.slot] = d.value(env);
          return NORMAL;
        };
      }
      case 'ExpressionStatement': {
        const e = this.expr(node.expression, block);
        return (env) => {
          step();
          e(env);
          return NORMAL;
        };
      }
      case 'BlockStatement': {
        const inner = new BlockScope(block.fn, block);
        for (const s of node.body) if (s.type === 'FunctionDeclaration') this.statement(s, inner);
        this.declareLets(node.body, inner, block.fn);
        const run = this.statements(node.body, inner);
        return (env) => {
          step();
          return run(env);
        };
      }
      case 'EmptyStatement':
        return () => {
          step();
          return NORMAL;
        };
      case 'IfStatement': {
        const test = this.value(node.test, block);
        const yes = this.statement(node.consequent, block);
        const no = node.alternate ? this.statement(node.alternate, block) : null;
        return (env) => {
          step();
          if (test(env)) return yes(env);
          return no ? no(env) : NORMAL;
        };
      }
      case 'WhileStatement': {
        const test = this.value(node.test, block);
        const body = this.statement(node.body, block);
        return (env) => {
          step();
          while (test(env)) {
            const c = body(env);
            if (c === BREAK) break;
            if (c === RETURN) return c;
          }
          return NORMAL;
        };
      }
      case 'ForStatement': {
        const scope = new BlockScope(block.fn, block);
        let init: Stmt | null = null;
        if (node.init) {
          if (node.init.type === 'VariableDeclaration') {
            this.declareVars(node.init, scope, block.fn);
            init = this.statement(node.init, scope);
          } else {
            const e = this.expr(node.init, scope);
            init = (env) => {
              e(env);
              return NORMAL;
            };
          }
        }
        const test = node.test ? this.value(node.test, scope) : null;
        const update = node.update ? this.expr(node.update, scope) : null;
        const body = this.statement(node.body, scope);
        const slots = scope.slots;
        return (env) => {
          step();
          for (let k = 0; k < slots.length; k++) env.slots[slots[k]] = undefined;
          if (init) init(env);
          for (;;) {
            if (test && !test(env)) break;
            const c = body(env);
            if (c === BREAK) break;
            if (c === RETURN) return c;
            if (update) update(env);
          }
          return NORMAL;
        };
      }
      case 'BreakStatement':
      case 'ContinueStatement': {
        if (node.label) refuse(node, 'Labels are not part of the rule language.');
        const code = node.type === 'BreakStatement' ? BREAK : CONTINUE;
        return () => {
          step();
          return code;
        };
      }
      case 'ReturnStatement': {
        const arg = node.argument ? this.value(node.argument, block) : null;
        const rt = this.rt;
        return (env) => {
          step();
          rt.ret = arg ? arg(env) : undefined;
          return RETURN;
        };
      }
      default:
        return refuse(node, describe[node.type] ?? `${this.kind(node)} is not part of the rule language.`);
    }
  }

  private kind(node: AnyNode): string {
    return String(node.type).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ (Statement|Declaration|Expression)$/, '') || 'This';
  }

  /** An expression whose value is used: it must have one. */
  private value(node: AnyNode, block: BlockScope): (env: Env) => Value {
    const e = this.expr(node, block);
    const line = where(node).line;
    return (env) => {
      const v = e(env);
      if (v === undefined) throw new RuleStop('error', line, `Line ${line}: this has no value (a function that ended without return value, or a name used before its value is set).`);
      return v;
    };
  }

  private expr(node: AnyNode, block: BlockScope): Expr {
    return this.nest(node, () => this.exprInner(node, block));
  }

  private exprInner(node: AnyNode, block: BlockScope): Expr {
    const step = this.tick;
    const line = where(node).line;
    const fail = (message: string): never => {
      throw new RuleStop('error', line, `Line ${line}: ${message}`);
    };
    const num = (v: Value, what: string): number => (typeof v === 'number' ? v : fail(`${what} needs a number.`));
    switch (node.type) {
      case 'Literal': {
        if (typeof node.value === 'number') {
          const v: number = node.value;
          return () => {
            step();
            return v;
          };
        }
        if (typeof node.value === 'boolean') {
          const v: boolean = node.value;
          return () => {
            step();
            return v;
          };
        }
        if (typeof node.value === 'string') return refuse(node, 'Text is not part of the rule language.');
        if (node.regex) return refuse(node, 'Regular expressions are not part of the rule language.');
        if (node.bigint !== undefined) return refuse(node, 'BigInt numbers are not part of the rule language.');
        return refuse(node, '`null` is not part of the rule language.');
      }
      case 'Identifier': {
        const name: string = node.name;
        if (name === 'Infinity' && !resolve(block, name))
          return () => {
            step();
            return Infinity;
          };
        if (name === 'Math') return refuse(node, 'Math can only be used as Math.min, Math.max, Math.abs or Math.floor.');
        const r = resolve(block, name);
        if (!r) return refuse(node, NOT_IN_LANGUAGE.has(name) ? `\`${name}\` is not part of the rule language.` : `\`${name}\` is not defined: declare it with let or const first.`);
        if (r.binding.kind === 'fn') return refuse(node, `\`${name}\` is a function: it can only be called, as ${name}(…).`);
        const { hops } = r;
        const slot = r.binding.slot;
        if (hops === 0)
          return (env) => {
            step();
            return env.slots[slot];
          };
        return (env) => {
          step();
          let e = env;
          for (let k = 0; k < hops; k++) e = e.parent as Env;
          return e.slots[slot];
        };
      }
      case 'ArrayExpression': {
        const items = node.elements.map((el: AnyNode) => {
          if (el === null) return refuse(node, 'An array cannot have an empty place.');
          return this.value(el, block);
        });
        const rt = this.rt;
        return (env) => {
          step();
          const out: Value[] = [];
          for (const it of items) out.push(it(env));
          this.grow(rt, out.length, line);
          return out;
        };
      }
      case 'UnaryExpression': {
        if (node.operator !== '-' && node.operator !== '!') return refuse(node, `The operator ${node.operator} is not part of the rule language.`);
        const arg = this.value(node.argument, block);
        if (node.operator === '!')
          return (env) => {
            step();
            return !arg(env);
          };
        return (env) => {
          step();
          return -num(arg(env), 'Minus');
        };
      }
      case 'BinaryExpression': {
        if (!BINARY.has(node.operator)) return refuse(node, `The operator ${node.operator} is not part of the rule language.`);
        const a = this.value(node.left, block);
        const b = this.value(node.right, block);
        return this.binary(node.operator, a, b, num, fail);
      }
      case 'LogicalExpression': {
        if (node.operator === '??') return refuse(node, 'The operator ?? is not part of the rule language.');
        const a = this.value(node.left, block);
        const b = this.value(node.right, block);
        if (node.operator === '&&')
          return (env) => {
            step();
            const x = a(env);
            return x ? b(env) : x;
          };
        return (env) => {
          step();
          const x = a(env);
          return x ? x : b(env);
        };
      }
      case 'AssignmentExpression': {
        if (!ASSIGN.has(node.operator)) return refuse(node, `The operator ${node.operator} is not part of the rule language.`);
        const value = this.value(node.right, block);
        const op = node.operator === '=' ? null : node.operator.slice(0, -1);
        return this.assign(node.left, block, (old, env) => {
          const v = value(env);
          if (!op) return v;
          return this.apply(op, old === undefined ? fail('this has no value yet.') : (old as Value), v, num, fail);
        }, node.operator === '=');
      }
      case 'UpdateExpression': {
        const delta = node.operator === '++' ? 1 : -1;
        const prefix = node.prefix;
        let before: Maybe;
        const set = this.assign(node.argument, block, (old) => {
          before = num(old === undefined ? fail('this has no value yet.') : (old as Value), node.operator);
          return (before as number) + delta;
        }, false);
        return (env) => {
          const after = set(env);
          return prefix ? after : before;
        };
      }
      case 'MemberExpression':
        return this.member(node, block, num);
      case 'CallExpression':
        return this.call(node, block, num);
      default:
        return refuse(node, describe[node.type] ?? `${this.kind(node)} is not part of the rule language.`);
    }
  }

  private apply(op: string, x: Value, y: Value, num: (v: Value, what: string) => number, fail: (message: string) => never): Value {
    switch (op) {
      case '+':
        return num(x, '+') + num(y, '+');
      case '-':
        return num(x, '-') - num(y, '-');
      case '*':
        return num(x, '*') * num(y, '*');
      case '/':
        return num(x, '/') / num(y, '/');
      case '%':
        return num(x, '%') % num(y, '%');
      case '<':
        return num(x, '<') < num(y, '<');
      case '<=':
        return num(x, '<=') <= num(y, '<=');
      case '>':
        return num(x, '>') > num(y, '>');
      case '>=':
        return num(x, '>=') >= num(y, '>=');
      case '===':
        return x === y;
      case '!==':
        return x !== y;
      default:
        // == and != compare values of one kind, as === and !== do; JavaScript would convert between kinds.
        if (typeof x !== typeof y || Array.isArray(x) !== Array.isArray(y)) return fail(`${op} compares two values of one kind; use ${op}= to compare values of different kinds.`);
        return op === '==' ? x === y : x !== y;
    }
  }

  private binary(op: string, a: (env: Env) => Value, b: (env: Env) => Value, num: (v: Value, what: string) => number, fail: (message: string) => never): Expr {
    const step = this.tick;
    return (env) => {
      step();
      return this.apply(op, a(env), b(env), num, fail);
    };
  }

  /** Counts elements put into arrays. */
  private grow(rt: Runtime, k: number, line: number): void {
    rt.elements += k;
    if (rt.elements > MAX_ARRAY_ELEMENTS) throw new RuleStop('memory', line, `Stopped: the arrays hold more than ${MAX_ARRAY_ELEMENTS.toLocaleString('en-US')} elements in all (line ${line}).`);
  }

  /** An assignment to a name or an array element; `compute` gets the old value (undefined for a plain `=`). */
  private assign(target: AnyNode, block: BlockScope, compute: (old: Maybe, env: Env) => Value, plain: boolean): Expr {
    const step = this.tick;
    const line = where(target).line;
    const fail = (message: string): never => {
      throw new RuleStop('error', line, `Line ${line}: ${message}`);
    };
    if (target.type === 'Identifier') {
      const r = resolve(block, target.name);
      if (!r) return refuse(target, NOT_IN_LANGUAGE.has(target.name) || target.name === 'Math' || target.name === 'Infinity' ? `\`${target.name}\` cannot be changed.` : `\`${target.name}\` is not defined: declare it with let or const first.`);
      if (r.binding.kind === 'fn') return refuse(target, `\`${target.name}\` is a function and cannot be changed.`);
      if (r.binding.constant) return refuse(target, `\`${target.name}\` is a const and cannot be changed; declare it with let.`);
      const { hops } = r;
      const slot = r.binding.slot;
      return (env) => {
        step();
        let e = env;
        for (let k = 0; k < hops; k++) e = e.parent as Env;
        const v = compute(plain ? undefined : e.slots[slot], env);
        e.slots[slot] = v;
        return v;
      };
    }
    if (target.type === 'MemberExpression' && target.computed) {
      this.notArrayStatically(target.object, block);
      const obj = this.value(target.object, block);
      const index = this.value(target.property, block);
      const rt = this.rt;
      return (env) => {
        step();
        const a = obj(env);
        if (!Array.isArray(a)) return fail('only an array can be indexed with [ ].');
        const i = index(env);
        if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i > a.length) return fail(`index ${String(i)} is outside the array (its length is ${a.length}).`);
        const v = compute(plain || i === a.length ? undefined : a[i], env);
        if (i === a.length) this.grow(rt, 1, line);
        a[i] = v;
        return v;
      };
    }
    if (target.type === 'MemberExpression') return refuse(target, 'Only a name or an array element can be changed.');
    return refuse(target, 'Only a name or an array element can be changed.');
  }

  /** Refuses `[ ]` on what is known from the text not to be an array (AC-60: computed property names on non-arrays). */
  private notArrayStatically(obj: AnyNode, block: BlockScope): void {
    const bad = (): never => refuse(obj, 'Only an array can be indexed with [ ].');
    if (obj.type === 'Identifier' && obj.name === 'Math') bad();
    if (obj.type === 'Literal' || obj.type === 'BinaryExpression' || obj.type === 'UnaryExpression' || obj.type === 'LogicalExpression') bad();
    if (obj.type === 'MemberExpression' && !obj.computed && obj.property.type === 'Identifier' && obj.property.name !== 'length') {
      // p.n, p.width, a line's fields and the methods are not arrays.
      bad();
    }
    if (obj.type === 'MemberExpression' && !obj.computed && obj.property.name === 'length') bad();
    if (obj.type === 'CallExpression' && obj.callee.type === 'MemberExpression' && !obj.callee.computed && obj.callee.property.type === 'Identifier' && ['line', 'join', 'min', 'max', 'abs', 'floor', 'push'].includes(obj.callee.property.name)) bad();
    if (obj.type === 'Identifier' && this.isParagraphParam(obj.name, block)) bad();
  }

  /** Whether `name` is breakLines's own parameter, the paragraph. */
  private isParagraphParam(name: string, block: BlockScope): boolean {
    const r = resolve(block, name);
    return !!r && this.paragraphBindings.has(r.binding);
  }

  private member(node: AnyNode, block: BlockScope, num: (v: Value, what: string) => number): Expr {
    const step = this.tick;
    const line = where(node).line;
    const fail = (message: string): never => {
      throw new RuleStop('error', line, `Line ${line}: ${message}`);
    };
    void num;
    if (node.optional) return refuse(node, 'Optional chaining (?.) is not part of the rule language.');
    if (node.computed) {
      if (node.property.type === 'Literal' && typeof node.property.value === 'string') return refuse(node.property, 'Only an array can be indexed with [ ], by a number.');
      this.notArrayStatically(node.object, block);
      const obj = this.value(node.object, block);
      const index = this.value(node.property, block);
      return (env) => {
        step();
        const a = obj(env);
        if (!Array.isArray(a)) return fail('only an array can be indexed with [ ].');
        const i = index(env);
        if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= a.length) return fail(`index ${String(i)} is outside the array (its length is ${a.length}).`);
        return a[i];
      };
    }
    const name: string = node.property.name;
    if (!MEMBER_NAMES.has(name)) return refuse(node.property, `\`.${name}\` is not part of the rule language.`);
    if (node.object.type === 'Identifier' && node.object.name === 'Math' && !resolve(block, 'Math')) return refuse(node, `Math.${name} can only be called, as Math.${name}(…).`);
    if (ARRAY_METHODS.has(name) || name === 'line' || name === 'join') return refuse(node, `.${name} can only be called, as .${name}(…).`);
    const obj = this.value(node.object, block);
    if (name === 'length')
      return (env) => {
        step();
        const a = obj(env);
        return Array.isArray(a) ? a.length : fail('.length is only for an array.');
      };
    if (name === 'n' || name === 'width')
      return (env) => {
        step();
        const o = obj(env);
        if (o instanceof RuleParagraph) return name === 'n' ? o.n : o.width;
        if (name === 'width' && o instanceof LineRecord) return o.width;
        return fail(`.${name} is only for p${name === 'width' ? ' or a line' : ''}.`);
      };
    // A line's fields.
    const field = name as 'allowed' | 'demerits' | 'fitness' | 'hyphen';
    return (env) => {
      step();
      const o = obj(env);
      return o instanceof LineRecord ? o[field] : fail(`.${name} is only for a line from p.line(i, j).`);
    };
  }

  private call(node: AnyNode, block: BlockScope, num: (v: Value, what: string) => number): Expr {
    const step = this.tick;
    const line = where(node).line;
    const rt = this.rt;
    const fail = (message: string): never => {
      throw new RuleStop('error', line, `Line ${line}: ${message}`);
    };
    if (node.optional) return refuse(node, 'Optional chaining (?.) is not part of the rule language.');
    for (const a of node.arguments) if (a.type === 'SpreadElement') refuse(a, 'Spread (…) is not part of the rule language.');
    const callee = node.callee;
    if (callee.type === 'Identifier') {
      const r = resolve(block, callee.name);
      if (!r) return refuse(callee, NOT_IN_LANGUAGE.has(callee.name) ? `\`${callee.name}\` is not part of the rule language.` : `\`${callee.name}\` is not defined: declare it with function ${callee.name}(…) { … }.`);
      if (r.binding.kind !== 'fn') return refuse(callee, `\`${callee.name}\` is not a function.`);
      const args = node.arguments.map((a: AnyNode) => this.value(a, block));
      const { hops } = r;
      const index = r.binding.index;
      return (env) => {
        step();
        let e = env;
        for (let k = 0; k < hops; k++) e = e.parent as Env;
        const fn = e.funcs[index];
        const vals: Value[] = [];
        for (const a of args) vals.push(a(env));
        return this.invoke(fn, vals, line);
      };
    }
    if (callee.type !== 'MemberExpression') return refuse(callee, 'Only a function name or a method of an array, Math or p can be called.');
    if (callee.computed) return refuse(callee, 'Only a function name or a method of an array, Math or p can be called.');
    if (callee.optional) return refuse(callee, 'Optional chaining (?.) is not part of the rule language.');
    const name: string = callee.property.name;
    const args = node.arguments.map((a: AnyNode) => this.value(a, block));
    if (callee.object.type === 'Identifier' && callee.object.name === 'Math' && !resolve(block, 'Math')) {
      if (!MATH.has(name)) return refuse(callee.property, `Math.${name} is not part of the rule language; use Math.min, Math.max, Math.abs or Math.floor.`);
      if ((name === 'abs' || name === 'floor') && args.length !== 1) return refuse(node, `Math.${name} takes one number.`);
      return (env) => {
        step();
        const vals = args.map((a: (env: Env) => Value) => num(a(env), `Math.${name}`));
        if (name === 'min') return Math.min(...vals);
        if (name === 'max') return Math.max(...vals);
        if (name === 'abs') return Math.abs(vals[0]);
        return Math.floor(vals[0]);
      };
    }
    if (!MEMBER_NAMES.has(name)) return refuse(callee.property, `\`.${name}\` is not part of the rule language.`);
    if (!ARRAY_METHODS.has(name) && name !== 'line' && name !== 'join') return refuse(callee, `.${name} is not a function.`);
    const obj = this.value(callee.object, block);
    if (name === 'push')
      return (env) => {
        step();
        const a = obj(env);
        if (!Array.isArray(a)) return fail('.push is only for an array.');
        const vals = args.map((x: (env: Env) => Value) => x(env));
        this.grow(rt, vals.length, line);
        for (const v of vals) a.push(v);
        return a.length;
      };
    if (name === 'pop')
      return (env) => {
        step();
        const a = obj(env);
        if (!Array.isArray(a)) return fail('.pop is only for an array.');
        if (args.length) return fail('.pop takes nothing.');
        if (a.length === 0) return fail('.pop on an empty array.');
        rt.elements--;
        return a.pop();
      };
    if (name === 'reverse')
      return (env) => {
        step();
        const a = obj(env);
        if (!Array.isArray(a)) return fail('.reverse is only for an array.');
        // One step for each element moved, so that a step stays a short piece of work.
        rt.steps += a.length;
        if (rt.steps > rt.limit) step();
        return a.reverse();
      };
    if (name === 'line') {
      if (args.length !== 2) return refuse(node, 'p.line takes two positions: p.line(i, j).');
      return (env) => {
        step();
        const o = obj(env);
        if (!(o instanceof RuleParagraph)) return fail('.line is only for p.');
        const i = args[0](env);
        const j = args[1](env);
        if (!o.validLine(i, j)) return fail(`p.line(${String(i)}, ${String(j)}) needs whole numbers with 0 ≤ i < j ≤ p.n (p.n is ${o.n}), or p.line(0, 0).`);
        return o.line(i as number, j as number);
      };
    }
    // join
    if (args.length !== 2) return refuse(node, 'p.join takes two lines: p.join(before, after).');
    return (env) => {
      step();
      const o = obj(env);
      if (!(o instanceof RuleParagraph)) return fail('.join is only for p.');
      const a = args[0](env);
      const b = args[1](env);
      if (!(a instanceof LineRecord) || !(b instanceof LineRecord)) return fail('p.join needs two lines from p.line(i, j).');
      if (!o.neighbours(a, b)) return fail('p.join needs two neighbouring lines: the second starts where the first ends.');
      return o.join(a, b);
    };
  }

  /** Calls a function with its values; the depth is counted. */
  invoke(fn: Closure, vals: Value[], line: number): Maybe {
    const rt = this.rt;
    const info = fn.info;
    if (++rt.depth > MAX_CALL_DEPTH) throw new RuleStop('depth', line, `Stopped: calls nested more than ${MAX_CALL_DEPTH.toLocaleString('en-US')} deep (line ${line}).`);
    const env: Env = { slots: new Array<Maybe>(info.size), funcs: [], parent: fn.env };
    for (let k = 0; k < info.params; k++) env.slots[k] = vals[k];
    if (vals.length < info.params) throw new RuleStop('error', line, `Line ${line}: ${info.name} needs ${info.params} value${info.params === 1 ? '' : 's'}, and got ${vals.length}.`);
    for (const f of info.inner) (env.funcs as Closure[]).push({ info: f, env });
    rt.ret = undefined;
    const c = info.body(env);
    const out = c === RETURN ? rt.ret : undefined;
    rt.ret = undefined;
    rt.depth--;
    return out;
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Parses and checks a rule; throws `RuleSyntaxError` with the line and column of the first refused form. */
export function compileRule(source: string): CompiledRule {
  let ast: unknown;
  try {
    ast = acornParse(source, { ecmaVersion: 2022, sourceType: 'script', locations: true, allowHashBang: false });
  } catch (e) {
    if (e instanceof SyntaxError) {
      const loc = (e as SyntaxError & { loc?: { line: number; column: number } }).loc;
      const message = e.message.replace(/ \(\d+:\d+\)$/, '');
      throw new RuleSyntaxError(loc?.line ?? 1, (loc?.column ?? 0) + 1, `${message}.`);
    }
    if (e instanceof RangeError) throw new RuleSyntaxError(1, 1, 'The rule is nested too deeply to read.');
    throw e;
  }
  const rt: Runtime = { steps: 0, limit: 0, depth: 0, elements: 0, ret: undefined };
  const compiler = new Compiler(rt);
  const { info, main } = compiler.program(ast);
  return {
    run(paragraph, limit) {
      rt.steps = 0;
      rt.limit = limit;
      rt.depth = 0;
      rt.elements = 0;
      rt.ret = undefined;
      const top: Env = { slots: new Array<Maybe>(info.size), funcs: [], parent: null };
      for (const f of info.inner) (top.funcs as Closure[]).push({ info: f, env: top });
      try {
        info.body(top);
        const fn = top.funcs[info.inner.indexOf(main)];
        const value = compiler.invoke(fn, [paragraph], main.line);
        return { value, steps: rt.steps };
      } catch (e) {
        if (e instanceof RuleStop) throw Object.assign(e, { steps: rt.steps });
        if (e instanceof RangeError) throw Object.assign(new RuleStop('depth', null, 'Stopped: the calls went deeper than this browser allows.'), { steps: rt.steps });
        throw e;
      }
    },
  };
}
