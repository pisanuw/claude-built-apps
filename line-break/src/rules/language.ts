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
 * Running (D-132): the checked program is compiled to a flat list of instructions for each function, run by one loop
 * with its own stack of values and its own stack of calls. A rule's call is not a call of the browser's JavaScript,
 * so the depth limit of 1,000 holds in any browser, whatever the nesting (R5.1-3).
 *
 * Steps: one step is counted for every syntax node evaluated; and work that grows with the rule's text is counted
 * too, so that a step stays a short piece of work (R5.1-1): a call counts one step for each local name it makes room
 * for, entering a block one for each name it declares, and a `reverse` one for each element it moves. A run stops with
 * a plain message at the step limit, at a call depth over 1,000, at more than 200,000 array elements in all (every
 * element put into an array counts; `pop` takes one back), or at a run-time error, with its line. A message never
 * turns a rule's value into text beyond a short description (R5.1-2). Nothing in a run reads the clock or a random
 * number, so a program and a paragraph give the same answer and the same steps every time.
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

const MATH_NAMES = ['min', 'max', 'abs', 'floor'] as const;
const MATH = new Set<string>(MATH_NAMES);
const ARRAY_METHODS = new Set(['push', 'pop', 'reverse']);
const P_MEMBERS = new Set(['n', 'width', 'line', 'join']);
const LINE_NAMES = new Set<string>(LINE_FIELDS);
/** Every name that may follow a dot. */
const MEMBER_NAMES = new Set(['length', ...ARRAY_METHODS, ...MATH, ...P_MEMBERS, ...LINE_NAMES]);

const BINARY_OPS = ['+', '-', '*', '/', '%', '<', '<=', '>', '>=', '===', '!==', '==', '!='] as const;
const BINARY = new Set<string>(BINARY_OPS);
/** Their places in BINARY_OPS: the arithmetic and the comparisons of numbers come first. */
const enum B {
  ADD = 0,
  SUB = 1,
  MUL = 2,
  DIV = 3,
  MOD = 4,
  LT = 5,
  LE = 6,
  GT = 7,
  GE = 8,
  SEQ = 9,
  SNE = 10,
}
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=']);

type Value = number | boolean | Value[] | LineRecord | RuleParagraph;
/** A slot not yet given a value, or a call that gave none. */
type Maybe = Value | undefined;

/** A short description of a value for a message: never the value's own text beyond a number (R5.1-2). */
export function describeValue(v: unknown): string {
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : Number.isNaN(v) ? 'not a number' : v > 0 ? 'Infinity' : '-Infinity';
  if (typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `a list of ${v.length.toLocaleString('en-US')}`;
  if (v instanceof LineRecord) return 'a line';
  if (v instanceof RuleParagraph) return 'p';
  return 'nothing';
}

/** A function, compiled: its instructions, constants, the line of each instruction, and the blocks' names. */
interface FnInfo {
  readonly name: string;
  readonly params: number;
  size: number;
  /** The functions declared in this body, in order; a call names one by its place here. */
  readonly inner: FnInfo[];
  code: Int32Array;
  lines: Int32Array;
  consts: (number | boolean)[];
  slotLists: number[][];
  readonly line: number;
}

/** One call's names. A function's names are found by going up `parent` (the call of the function it is declared in). */
interface Env {
  readonly slots: Maybe[];
  readonly parent: Env | null;
  readonly info: FnInfo;
}

/** A compiled rule: `run` sets one paragraph. */
export interface CompiledRule {
  run(paragraph: RuleParagraph, limit: number): { value: unknown; steps: number };
}

// ---- the instructions -----------------------------------------------------------------------------------------
/**
 * The instructions: each is an opcode followed by its operands; "(step)" marks those that count one step. A
 * `const enum`, so that the interpreter's `switch` compares numbers written in the code.
 */
const enum Op {
  CONST = 1, //       k                        (step) push consts[k]
  LOAD = 2, //        slot hops check          (step) push a name's value; check: a missing value stops
  LOADRAW = 3, //     slot hops                       push a name's value (the old value of a compound assignment)
  SET = 4, //         slot hops                (step) pop v; store; push v
  SETOP = 5, //       op slot hops             (step) pop v, old; store old op v; push it
  UPD = 6, //         slot hops delta prefix   (step) ++ and -- on a name
  ELEMPREP = 7, //    mode                     (step) check [a, i] for a write; mode 1 pushes the old value, mode 2 the old number
  ELEMSET = 8, //                                     pop a, i, v; store; push v
  ELEMSETOP = 9, //   op                              pop a, i, old, v; store old op v; push it
  ELEMUPD = 10, //    delta prefix                    pop a, i, old; store old + delta
  NEG = 11, //                                 (step)
  NOT = 12, //                                 (step)
  BIN = 13, //        op                       (step)
  AND = 14, //        target                   (step) a falsy top stays and jumps; otherwise it is dropped
  OR = 15, //         target                   (step) a truthy top stays and jumps; otherwise it is dropped
  ARRAY = 16, //      n                        (step)
  GETELEM = 17, //                             (step)
  LENGTH = 18, //                              (step)
  PFIELD = 19, //     which (0 n, 1 width)     (step)
  LFIELD = 20, //     field                    (step)
  MATHOP = 21, //     which nargs              (step)
  PUSH = 22, //       nargs                    (step)
  POP = 23, //        nargs                    (step)
  REVERSE = 24, //    nargs                    (step, and one for each element)
  PLINE = 25, //                               (step)
  PJOIN = 26, //                               (step)
  CALL = 27, //       hops index nargs check   (step, and one for each local name of the callee)
  DROP = 28, //                                       pop
  DROPS = 29, //                               (step) pop
  STEP = 30, //                                (step)
  INIT = 31, //       slot                            pop into this call's slot
  INITS = 40, //      slot                     (step) the same, for a declaration's first name
  ENTER = 32, //      list                     (step, and one for each name of the block) the names lose their values
  JMP = 33, //        target
  JMPS = 34, //       target                   (step) break and continue
  JIF = 35, //        target                   (step) pop; jump when falsy (if)
  JIFN = 36, //       target                          pop; jump when falsy (a loop's test)
  RET = 37, //        hasValue                 (step)
  RETEND = 38, //                                     the end of a function: no value
  HALT = 39, //                                       the end of the program's own statements
}

/** The steps each instruction counts before it works: 1 for those marked "(step)", else 0. */
const STEP_COST = new Int32Array(41);
for (const op of [Op.CONST, Op.LOAD, Op.SET, Op.SETOP, Op.UPD, Op.ELEMPREP, Op.NEG, Op.NOT, Op.BIN, Op.AND, Op.OR, Op.ARRAY, Op.GETELEM, Op.LENGTH, Op.PFIELD, Op.LFIELD, Op.MATHOP, Op.PUSH, Op.POP, Op.REVERSE, Op.PLINE, Op.PJOIN, Op.CALL, Op.DROPS, Op.STEP, Op.INITS, Op.ENTER, Op.JMPS, Op.JIF, Op.RET]) STEP_COST[op] = 1;

const FIELD_ORDER = ['allowed', 'demerits', 'fitness', 'hyphen', 'width'] as const;

/** The code of one function while it is being compiled. */
class CodeBuilder {
  readonly ops: number[] = [];
  readonly lines: number[] = [];
  readonly consts: (number | boolean)[] = [];
  readonly slotLists: number[][] = [];
  emit(line: number, ...words: number[]): number {
    const at = this.ops.length;
    for (const w of words) {
      this.ops.push(w);
      this.lines.push(line);
    }
    return at;
  }
  here(): number {
    return this.ops.length;
  }
  patch(at: number, value: number): void {
    this.ops[at] = value;
  }
  constant(v: number | boolean): number {
    const k = this.consts.indexOf(v);
    if (k >= 0) return k;
    this.consts.push(v);
    return this.consts.length - 1;
  }
  finish(info: FnInfo): void {
    info.code = Int32Array.from(this.ops);
    info.lines = Int32Array.from(this.lines);
    info.consts = this.consts;
    info.slotLists = this.slotLists;
  }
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

/** A loop being compiled: where its break and continue jump. */
interface Loop {
  readonly breaks: number[];
  readonly continues: number[];
}

class Compiler {
  private depth = 0;
  private code = new CodeBuilder();
  private loops: Loop[] = [];
  /** The bindings of breakLines's first parameter, the paragraph (for the refusal of p[…]). */
  private readonly paragraphBindings = new Set<Binding>();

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
    const info = this.newInfo('(program)', 0, 1);
    this.body(node.body, block, fn);
    this.code.emit(1, Op.HALT);
    this.code.finish(info);
    info.size = fn.size;
    info.inner.push(...fn.inner);
    const main = fn.inner.find((f) => f.name === 'breakLines');
    if (!main) throw new RuleSyntaxError(1, 1, 'The rule needs a function breakLines(p) { … } at the top level.');
    if (main.params < 1) throw new RuleSyntaxError(main.line, 1, 'breakLines needs one parameter: function breakLines(p) { … }.');
    return { info, main };
  }

  private newInfo(name: string, params: number, line: number): FnInfo {
    return { name, params, size: 0, inner: [], code: new Int32Array(0), lines: new Int32Array(0), consts: [], slotLists: [], line };
  }

  /** A function body or the program: its functions first (hoisted), then its statements. */
  private body(stmts: AnyNode[], block: BlockScope, fn: FnScope): void {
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
    // A call's slots are new, so a body's own names need no clearing (the call counts them, R5.1-1).
    for (const s of stmts) if (s.type !== 'FunctionDeclaration') this.statement(s, block);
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
    return this.newInfo(node.id.name, node.params.length, where(node).line);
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
    const savedCode = this.code;
    const savedLoops = this.loops;
    this.code = new CodeBuilder();
    this.loops = [];
    this.nest(node, () => this.body(node.body.body, block, fn));
    this.code.emit(where(node).line, Op.RETEND);
    this.code.finish(info);
    this.code = savedCode;
    this.loops = savedLoops;
    info.size = fn.size;
    info.inner.push(...fn.inner);
  }

  private statement(node: AnyNode, block: BlockScope): void {
    this.nest(node, () => this.statementInner(node, block));
  }

  /** Entering a block: its names have no value until their declaration runs. */
  private enter(line: number, slots: number[]): void {
    this.code.slotLists.push(slots);
    this.code.emit(line, Op.ENTER, this.code.slotLists.length - 1);
  }

  private statementInner(node: AnyNode, block: BlockScope): void {
    const c = this.code;
    const line = where(node).line;
    switch (node.type) {
      case 'FunctionDeclaration':
        return refuse(node, 'A function can be declared only at the top level or directly inside another function, not inside a block.');
      case 'VariableDeclaration': {
        node.declarations.forEach((d: AnyNode, k: number) => {
          const r = resolve(block, d.id.name);
          const slot = r && r.binding.kind === 'var' ? r.binding.slot : -1;
          this.value(d.init, block);
          c.emit(line, k === 0 ? Op.INITS : Op.INIT, slot);
        });
        return;
      }
      case 'ExpressionStatement':
        this.expr(node.expression, block);
        c.emit(line, Op.DROPS);
        return;
      case 'BlockStatement': {
        const inner = new BlockScope(block.fn, block);
        for (const s of node.body) if (s.type === 'FunctionDeclaration') this.statement(s, inner);
        this.declareLets(node.body, inner, block.fn);
        this.enter(line, inner.slots);
        for (const s of node.body) this.statement(s, inner);
        return;
      }
      case 'EmptyStatement':
        c.emit(line, Op.STEP);
        return;
      case 'IfStatement': {
        this.value(node.test, block);
        const jif = c.emit(line, Op.JIF, 0);
        this.statement(node.consequent, block);
        if (node.alternate) {
          const jmp = c.emit(line, Op.JMP, 0);
          c.patch(jif + 1, c.here());
          this.statement(node.alternate, block);
          c.patch(jmp + 1, c.here());
        } else c.patch(jif + 1, c.here());
        return;
      }
      case 'WhileStatement': {
        c.emit(line, Op.STEP);
        const top = c.here();
        this.value(node.test, block);
        const exit = c.emit(line, Op.JIFN, 0);
        const loop: Loop = { breaks: [], continues: [] };
        this.loops.push(loop);
        this.statement(node.body, block);
        this.loops.pop();
        c.emit(line, Op.JMP, top);
        const end = c.here();
        c.patch(exit + 1, end);
        for (const b of loop.breaks) c.patch(b + 1, end);
        for (const k of loop.continues) c.patch(k + 1, top);
        return;
      }
      case 'ForStatement': {
        const scope = new BlockScope(block.fn, block);
        if (node.init && node.init.type === 'VariableDeclaration') this.declareVars(node.init, scope, block.fn);
        this.enter(line, scope.slots);
        if (node.init) {
          if (node.init.type === 'VariableDeclaration') this.statement(node.init, scope);
          else {
            this.expr(node.init, scope);
            c.emit(line, Op.DROP);
          }
        }
        const top = c.here();
        let exit = -1;
        if (node.test) {
          this.value(node.test, scope);
          exit = c.emit(line, Op.JIFN, 0);
        }
        const loop: Loop = { breaks: [], continues: [] };
        this.loops.push(loop);
        this.statement(node.body, scope);
        this.loops.pop();
        const cont = c.here();
        if (node.update) {
          this.expr(node.update, scope);
          c.emit(line, Op.DROP);
        }
        c.emit(line, Op.JMP, top);
        const end = c.here();
        if (exit >= 0) c.patch(exit + 1, end);
        for (const b of loop.breaks) c.patch(b + 1, end);
        for (const k of loop.continues) c.patch(k + 1, cont);
        return;
      }
      case 'BreakStatement':
      case 'ContinueStatement': {
        if (node.label) refuse(node, 'Labels are not part of the rule language.');
        const loop = this.loops[this.loops.length - 1];
        const at = c.emit(line, Op.JMPS, 0);
        (node.type === 'BreakStatement' ? loop.breaks : loop.continues).push(at);
        return;
      }
      case 'ReturnStatement':
        if (node.argument) this.value(node.argument, block);
        c.emit(line, Op.RET, node.argument ? 1 : 0);
        return;
      default:
        return refuse(node, describe[node.type] ?? `${this.kind(node)} is not part of the rule language.`);
    }
  }

  private kind(node: AnyNode): string {
    return String(node.type).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ (Statement|Declaration|Expression)$/, '');
  }

  /**
   * An expression whose value is used: it must have one. Only a name (before its value is set) and a call of the
   * rule's own function can give none, so only those two check.
   */
  private value(node: AnyNode, block: BlockScope): void {
    this.nest(node, () => this.exprInner(node, block, true));
  }

  private expr(node: AnyNode, block: BlockScope): void {
    this.nest(node, () => this.exprInner(node, block, false));
  }

  private exprInner(node: AnyNode, block: BlockScope, check: boolean): void {
    const c = this.code;
    const line = where(node).line;
    switch (node.type) {
      case 'Literal': {
        if (typeof node.value === 'number' || typeof node.value === 'boolean') {
          c.emit(line, Op.CONST, c.constant(node.value));
          return;
        }
        if (typeof node.value === 'string') return refuse(node, 'Text is not part of the rule language.');
        if (node.regex) return refuse(node, 'Regular expressions are not part of the rule language.');
        if (node.bigint !== undefined) return refuse(node, 'BigInt numbers are not part of the rule language.');
        return refuse(node, '`null` is not part of the rule language.');
      }
      case 'Identifier': {
        const name: string = node.name;
        if (name === 'Infinity' && !resolve(block, name)) {
          c.emit(line, Op.CONST, c.constant(Infinity));
          return;
        }
        if (name === 'Math') return refuse(node, 'Math can only be used as Math.min, Math.max, Math.abs or Math.floor.');
        const r = resolve(block, name);
        if (!r) return refuse(node, NOT_IN_LANGUAGE.has(name) ? `\`${name}\` is not part of the rule language.` : `\`${name}\` is not defined: declare it with let or const first.`);
        if (r.binding.kind === 'fn') return refuse(node, `\`${name}\` is a function: it can only be called, as ${name}(…).`);
        c.emit(line, Op.LOAD, r.binding.slot, r.hops, check ? 1 : 0);
        return;
      }
      case 'ArrayExpression': {
        for (const el of node.elements) {
          if (el === null) return refuse(node, 'An array cannot have an empty place.');
          this.value(el, block);
        }
        c.emit(line, Op.ARRAY, node.elements.length);
        return;
      }
      case 'UnaryExpression': {
        if (node.operator !== '-' && node.operator !== '!') return refuse(node, `The operator ${node.operator} is not part of the rule language.`);
        this.value(node.argument, block);
        c.emit(line, node.operator === '!' ? Op.NOT : Op.NEG);
        return;
      }
      case 'BinaryExpression': {
        if (!BINARY.has(node.operator)) return refuse(node, `The operator ${node.operator} is not part of the rule language.`);
        this.value(node.left, block);
        this.value(node.right, block);
        c.emit(line, Op.BIN, BINARY_OPS.indexOf(node.operator));
        return;
      }
      case 'LogicalExpression': {
        if (node.operator === '??') return refuse(node, 'The operator ?? is not part of the rule language.');
        this.value(node.left, block);
        const at = c.emit(line, node.operator === '&&' ? Op.AND : Op.OR, 0);
        this.value(node.right, block);
        c.patch(at + 1, c.here());
        return;
      }
      case 'AssignmentExpression': {
        if (!ASSIGN.has(node.operator)) return refuse(node, `The operator ${node.operator} is not part of the rule language.`);
        const op = node.operator === '=' ? -1 : BINARY_OPS.indexOf(node.operator.slice(0, -1));
        this.assign(node.left, block, op, () => this.value(node.right, block));
        return;
      }
      case 'UpdateExpression':
        this.update(node.argument, block, node.operator === '++' ? 1 : -1, node.prefix);
        return;
      case 'MemberExpression':
        this.member(node, block);
        return;
      case 'CallExpression':
        this.call(node, block, check);
        return;
      default:
        return refuse(node, describe[node.type] ?? `${this.kind(node)} is not part of the rule language.`);
    }
  }

  /** The target of an assignment or an update: a name (its binding) or an array element (its code emitted). */
  private target(target: AnyNode, block: BlockScope): { slot: number; hops: number } | null {
    if (target.type === 'Identifier') {
      const r = resolve(block, target.name);
      if (!r) return refuse(target, NOT_IN_LANGUAGE.has(target.name) || target.name === 'Math' || target.name === 'Infinity' ? `\`${target.name}\` cannot be changed.` : `\`${target.name}\` is not defined: declare it with let or const first.`);
      if (r.binding.kind === 'fn') return refuse(target, `\`${target.name}\` is a function and cannot be changed.`);
      if (r.binding.constant) return refuse(target, `\`${target.name}\` is a const and cannot be changed; declare it with let.`);
      return { slot: r.binding.slot, hops: r.hops };
    }
    if (target.type === 'MemberExpression' && target.computed) {
      this.notArrayStatically(target.object, block);
      this.value(target.object, block);
      this.value(target.property, block);
      return null;
    }
    return refuse(target, 'Only a name or an array element can be changed.');
  }

  /** `target = value` or `target op= value`; op is -1 for a plain `=`. */
  private assign(target: AnyNode, block: BlockScope, op: number, value: () => void): void {
    const c = this.code;
    const line = where(target).line;
    const name = this.target(target, block);
    if (name) {
      if (op < 0) {
        value();
        c.emit(line, Op.SET, name.slot, name.hops);
      } else {
        c.emit(line, Op.LOADRAW, name.slot, name.hops);
        value();
        c.emit(line, Op.SETOP, op, name.slot, name.hops);
      }
      return;
    }
    c.emit(line, Op.ELEMPREP, op < 0 ? 0 : 1);
    value();
    if (op < 0) c.emit(line, Op.ELEMSET);
    else c.emit(line, Op.ELEMSETOP, op);
  }

  private update(target: AnyNode, block: BlockScope, delta: number, prefix: boolean): void {
    const c = this.code;
    const line = where(target).line;
    const name = this.target(target, block);
    if (name) {
      c.emit(line, Op.UPD, name.slot, name.hops, delta, prefix ? 1 : 0);
      return;
    }
    c.emit(line, Op.ELEMPREP, 2, delta);
    c.emit(line, Op.ELEMUPD, delta, prefix ? 1 : 0);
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

  private member(node: AnyNode, block: BlockScope): void {
    const c = this.code;
    const line = where(node).line;
    if (node.optional) return refuse(node, 'Optional chaining (?.) is not part of the rule language.');
    if (node.computed) {
      if (node.property.type === 'Literal' && typeof node.property.value === 'string') return refuse(node.property, 'Only an array can be indexed with [ ], by a number.');
      this.notArrayStatically(node.object, block);
      this.value(node.object, block);
      this.value(node.property, block);
      c.emit(line, Op.GETELEM);
      return;
    }
    const name: string = node.property.name;
    if (!MEMBER_NAMES.has(name)) return refuse(node.property, `\`.${name}\` is not part of the rule language.`);
    if (node.object.type === 'Identifier' && node.object.name === 'Math' && !resolve(block, 'Math')) return refuse(node, `Math.${name} can only be called, as Math.${name}(…).`);
    if (ARRAY_METHODS.has(name) || name === 'line' || name === 'join') return refuse(node, `.${name} can only be called, as .${name}(…).`);
    this.value(node.object, block);
    if (name === 'length') c.emit(line, Op.LENGTH);
    else if (name === 'n') c.emit(line, Op.PFIELD, 0);
    else if (name === 'width') c.emit(line, Op.PFIELD, 1);
    else c.emit(line, Op.LFIELD, FIELD_ORDER.indexOf(name as (typeof FIELD_ORDER)[number]));
  }

  private call(node: AnyNode, block: BlockScope, check: boolean): void {
    const c = this.code;
    const line = where(node).line;
    if (node.optional) return refuse(node, 'Optional chaining (?.) is not part of the rule language.');
    for (const a of node.arguments) if (a.type === 'SpreadElement') refuse(a, 'Spread (…) is not part of the rule language.');
    const callee = node.callee;
    const args = () => {
      for (const a of node.arguments) this.value(a, block);
    };
    if (callee.type === 'Identifier') {
      const r = resolve(block, callee.name);
      if (!r) return refuse(callee, NOT_IN_LANGUAGE.has(callee.name) ? `\`${callee.name}\` is not part of the rule language.` : `\`${callee.name}\` is not defined: declare it with function ${callee.name}(…) { … }.`);
      if (r.binding.kind !== 'fn') return refuse(callee, `\`${callee.name}\` is not a function.`);
      args();
      c.emit(line, Op.CALL, r.hops, r.binding.index, node.arguments.length, check ? 1 : 0);
      return;
    }
    if (callee.type !== 'MemberExpression') return refuse(callee, 'Only a function name or a method of an array, Math or p can be called.');
    if (callee.computed) return refuse(callee, 'Only a function name or a method of an array, Math or p can be called.');
    if (callee.optional) return refuse(callee, 'Optional chaining (?.) is not part of the rule language.');
    const name: string = callee.property.name;
    const n = node.arguments.length;
    if (callee.object.type === 'Identifier' && callee.object.name === 'Math' && !resolve(block, 'Math')) {
      if (!MATH.has(name)) return refuse(callee.property, `Math.${name} is not part of the rule language; use Math.min, Math.max, Math.abs or Math.floor.`);
      if ((name === 'abs' || name === 'floor') && n !== 1) return refuse(node, `Math.${name} takes one number.`);
      args();
      c.emit(line, Op.MATHOP, MATH_NAMES.indexOf(name as (typeof MATH_NAMES)[number]), n);
      return;
    }
    if (!MEMBER_NAMES.has(name)) return refuse(callee.property, `\`.${name}\` is not part of the rule language.`);
    if (!ARRAY_METHODS.has(name) && name !== 'line' && name !== 'join') return refuse(callee, `.${name} is not a function.`);
    if (name === 'line' && n !== 2) return refuse(node, 'p.line takes two positions: p.line(i, j).');
    if (name === 'join' && n !== 2) return refuse(node, 'p.join takes two lines: p.join(before, after).');
    this.value(callee.object, block);
    args();
    if (name === 'push') c.emit(line, Op.PUSH, n);
    else if (name === 'pop') c.emit(line, Op.POP, n);
    else if (name === 'reverse') c.emit(line, Op.REVERSE, n);
    else if (name === 'line') c.emit(line, Op.PLINE);
    else c.emit(line, Op.PJOIN);
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---- the interpreter ---------------------------------------------------------------------------------------------

const stepsMessage = (limit: number) => `Stopped after ${limit.toLocaleString('en-US')} steps, the limit for one paragraph.`;
const depthMessage = (line: number) => `Stopped: calls nested more than ${MAX_CALL_DEPTH.toLocaleString('en-US')} deep (line ${line}).`;
const memoryMessage = (line: number) => `Stopped: the arrays hold more than ${MAX_ARRAY_ELEMENTS.toLocaleString('en-US')} elements in all (line ${line}).`;
const noValue = 'this has no value (a function that ended without return value, or a name used before its value is set).';

/** A call waiting for the one it made to return. */
interface Frame {
  readonly info: FnInfo;
  readonly env: Env;
  readonly pc: number;
  readonly check: boolean;
  readonly line: number;
}

function stop(line: number, message: string): never {
  throw new RuleStop('error', line, `Line ${line}: ${message}`);
}

function num(v: Maybe, what: string, line: number): number {
  return typeof v === 'number' ? v : stop(line, `${what} needs a number.`);
}

function apply(op: number, x: Value, y: Value, line: number): Value {
  if (op <= B.GE) {
    if (typeof x !== 'number' || typeof y !== 'number') {
      const name = BINARY_OPS[op];
      num(x, name, line);
      num(y, name, line);
    }
    const a = x as number;
    const b = y as number;
    switch (op) {
      case B.ADD:
        return a + b;
      case B.SUB:
        return a - b;
      case B.MUL:
        return a * b;
      case B.DIV:
        return a / b;
      case B.MOD:
        return a % b;
      case B.LT:
        return a < b;
      case B.LE:
        return a <= b;
      case B.GT:
        return a > b;
      default:
        return a >= b;
    }
  }
  if (op === B.SEQ) return x === y;
  if (op === B.SNE) return x !== y;
  // == and != compare values of one kind, as === and !== do; JavaScript would convert between kinds.
  const name = BINARY_OPS[op];
  if (typeof x !== typeof y || Array.isArray(x) !== Array.isArray(y)) return stop(line, `${name} compares two values of one kind; use ${name}= to compare values of different kinds.`);
  return name === '==' ? x === y : x !== y;
}

const outside = (i: Maybe, length: number) => `index ${describeValue(i)} is outside the array (its length is ${length.toLocaleString('en-US')}).`;

/** Runs the program's own statements, then `breakLines(p)`, on the interpreter's own stacks. */
function execute(program: FnInfo, main: FnInfo, paragraph: RuleParagraph, limit: number): { value: unknown; steps: number } {
  let steps = 0;
  let elements = 0;
  const grow = (k: number, line: number) => {
    elements += k;
    if (elements > MAX_ARRAY_ELEMENTS) throw new RuleStop('memory', line, memoryMessage(line));
  };
  const stack: Maybe[] = [];
  let sp = 0;
  const frames: Frame[] = [];
  let info = program;
  let code = info.code;
  let env: Env = { slots: new Array<Maybe>(info.size), parent: null, info };
  let pc = 0;
  // A name read or written across function levels costs one step for each level crossed, so a step's work stays
  // bounded however deep declarations nest (R5.2-1, D-158).
  const up = (e: Env, hops: number): Env => {
    steps += hops;
    for (let k = 0; k < hops; k++) e = e.parent as Env;
    return e;
  };
  try {
    for (;;) {
      const op = code[pc];
      steps += STEP_COST[op];
      if (steps > limit) throw new RuleStop('steps', null, stepsMessage(limit));
      switch (op) {
        case Op.CONST:
          stack[sp++] = info.consts[code[pc + 1]];
          pc += 2;
          break;
        case Op.LOAD: {
          const hops = code[pc + 2];
          const v = (hops === 0 ? env : up(env, hops)).slots[code[pc + 1]];
          if (v === undefined && code[pc + 3] === 1) stop(info.lines[pc], noValue);
          stack[sp++] = v;
          pc += 4;
          break;
        }
        case Op.LOADRAW:
          stack[sp++] = up(env, code[pc + 2]).slots[code[pc + 1]];
          pc += 3;
          break;
        case Op.SET: {
          const hops = code[pc + 2];
          (hops === 0 ? env : up(env, hops)).slots[code[pc + 1]] = stack[sp - 1];
          pc += 3;
          break;
        }
        case Op.SETOP: {
          const line = info.lines[pc];
          const v = stack[--sp] as Value;
          const old = stack[sp - 1];
          if (old === undefined) stop(line, 'this has no value yet.');
          const out = apply(code[pc + 1], old, v, line);
          up(env, code[pc + 3]).slots[code[pc + 2]] = out;
          stack[sp - 1] = out;
          pc += 4;
          break;
        }
        case Op.UPD: {
          const line = info.lines[pc];
          const e = up(env, code[pc + 2]);
          const slot = code[pc + 1];
          const old = e.slots[slot];
          const before = num(old === undefined ? stop(line, 'this has no value yet.') : old, code[pc + 3] > 0 ? '++' : '--', line);
          const after = before + code[pc + 3];
          e.slots[slot] = after;
          stack[sp++] = code[pc + 4] === 1 ? after : before;
          pc += 5;
          break;
        }
        case Op.ELEMPREP: {
          const line = info.lines[pc];
          const a = stack[sp - 2];
          if (!Array.isArray(a)) stop(line, 'only an array can be indexed with [ ].');
          const i = stack[sp - 1];
          if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i > a.length) stop(line, outside(i, a.length));
          const mode = code[pc + 1];
          if (mode === 0) pc += 2;
          else if (mode === 1) {
            if (i === a.length) stop(line, 'this has no value yet.');
            stack[sp++] = a[i];
            pc += 2;
          } else {
            const delta = code[pc + 2];
            if (i === a.length) stop(line, 'this has no value yet.');
            stack[sp++] = num(a[i], delta > 0 ? '++' : '--', line);
            pc += 3;
          }
          break;
        }
        case Op.ELEMSET:
        case Op.ELEMSETOP:
        case Op.ELEMUPD: {
          const line = info.lines[pc];
          let out: Value;
          let result: Value;
          if (op === Op.ELEMSET) {
            out = stack[--sp] as Value;
            result = out;
            pc += 1;
          } else if (op === Op.ELEMSETOP) {
            const v = stack[--sp] as Value;
            const old = stack[--sp] as Value;
            out = apply(code[pc + 1], old, v, line);
            result = out;
            pc += 2;
          } else {
            const old = stack[--sp] as number;
            out = old + code[pc + 1];
            result = code[pc + 2] === 1 ? out : old;
            pc += 3;
          }
          const i = stack[--sp] as number;
          const a = stack[--sp] as Value[];
          // Checked again: the value's own expression may have changed the array's length.
          if (i > a.length) stop(line, outside(i, a.length));
          if (i === a.length) grow(1, line);
          a[i] = out;
          stack[sp++] = result;
          break;
        }
        case Op.NEG:
          stack[sp - 1] = -num(stack[sp - 1], 'Minus', info.lines[pc]);
          pc += 1;
          break;
        case Op.NOT:
          stack[sp - 1] = !stack[sp - 1];
          pc += 1;
          break;
        case Op.BIN: {
          const y = stack[--sp] as Value;
          stack[sp - 1] = apply(code[pc + 1], stack[sp - 1] as Value, y, info.lines[pc]);
          pc += 2;
          break;
        }
        case Op.AND:
        case Op.OR: {
          const x = stack[sp - 1];
          if (op === Op.AND ? !x : x) pc = code[pc + 1];
          else {
            sp--;
            pc += 2;
          }
          break;
        }
        case Op.ARRAY: {
          const n = code[pc + 1];
          const out = stack.slice(sp - n, sp) as Value[];
          sp -= n;
          grow(n, info.lines[pc]);
          stack[sp++] = out;
          pc += 2;
          break;
        }
        case Op.GETELEM: {
          const line = info.lines[pc];
          const i = stack[--sp];
          const a = stack[sp - 1];
          if (!Array.isArray(a)) stop(line, 'only an array can be indexed with [ ].');
          if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= a.length) stop(line, outside(i, a.length));
          stack[sp - 1] = a[i];
          pc += 1;
          break;
        }
        case Op.LENGTH: {
          const a = stack[sp - 1];
          stack[sp - 1] = Array.isArray(a) ? a.length : stop(info.lines[pc], '.length is only for an array.');
          pc += 1;
          break;
        }
        case Op.PFIELD: {
          const o = stack[sp - 1];
          const which = code[pc + 1];
          if (o instanceof RuleParagraph) stack[sp - 1] = which === 0 ? o.n : o.width;
          else if (which === 1 && o instanceof LineRecord) stack[sp - 1] = o.width;
          else stop(info.lines[pc], which === 0 ? '.n is only for p.' : '.width is only for p or a line.');
          pc += 2;
          break;
        }
        case Op.LFIELD: {
          const o = stack[sp - 1];
          const field = FIELD_ORDER[code[pc + 1]];
          stack[sp - 1] = o instanceof LineRecord ? o[field] : stop(info.lines[pc], `.${field} is only for a line from p.line(i, j).`);
          pc += 2;
          break;
        }
        case Op.MATHOP: {
          const which = MATH_NAMES[code[pc + 1]];
          const n = code[pc + 2];
          const line = info.lines[pc];
          let out: number;
          if (which === 'abs' || which === 'floor') {
            const x = num(stack[sp - 1], `Math.${which}`, line);
            out = which === 'abs' ? Math.abs(x) : Math.floor(x);
          } else {
            out = which === 'min' ? Infinity : -Infinity;
            for (let k = sp - n; k < sp; k++) {
              const x = num(stack[k], `Math.${which}`, line);
              // As Math.min and Math.max: a value that is not a number makes the answer not a number.
              out = which === 'min' ? Math.min(out, x) : Math.max(out, x);
            }
          }
          sp -= n;
          stack[sp++] = out;
          pc += 3;
          break;
        }
        case Op.PUSH: {
          const n = code[pc + 1];
          const a = stack[sp - n - 1];
          const line = info.lines[pc];
          if (!Array.isArray(a)) stop(line, '.push is only for an array.');
          grow(n, line);
          for (let k = sp - n; k < sp; k++) a.push(stack[k] as Value);
          sp -= n + 1;
          stack[sp++] = a.length;
          pc += 2;
          break;
        }
        case Op.POP: {
          const n = code[pc + 1];
          const a = stack[sp - n - 1];
          const line = info.lines[pc];
          if (!Array.isArray(a)) stop(line, '.pop is only for an array.');
          if (n) stop(line, '.pop takes nothing.');
          if (a.length === 0) stop(line, '.pop on an empty array.');
          elements--;
          sp -= 1;
          stack[sp++] = a.pop();
          pc += 2;
          break;
        }
        case Op.REVERSE: {
          const n = code[pc + 1];
          const a = stack[sp - n - 1];
          if (!Array.isArray(a)) stop(info.lines[pc], '.reverse is only for an array.');
          // One step for each element moved, so that a step stays a short piece of work.
          steps += a.length;
          if (steps > limit) throw new RuleStop('steps', null, stepsMessage(limit));
          sp -= n + 1;
          stack[sp++] = a.reverse();
          pc += 2;
          break;
        }
        case Op.PLINE: {
          const j = stack[--sp];
          const i = stack[--sp];
          const o = stack[sp - 1];
          const line = info.lines[pc];
          if (!(o instanceof RuleParagraph)) stop(line, '.line is only for p.');
          if (!o.validLine(i, j)) stop(line, `p.line(${describeValue(i)}, ${describeValue(j)}) needs whole numbers with 0 ≤ i < j ≤ p.n (p.n is ${o.n}), or p.line(0, 0).`);
          stack[sp - 1] = o.line(i as number, j as number);
          pc += 1;
          break;
        }
        case Op.PJOIN: {
          const b = stack[--sp];
          const a = stack[--sp];
          const o = stack[sp - 1];
          const line = info.lines[pc];
          if (!(o instanceof RuleParagraph)) stop(line, '.join is only for p.');
          if (!(a instanceof LineRecord) || !(b instanceof LineRecord)) stop(line, 'p.join needs two lines from p.line(i, j).');
          if (!o.neighbours(a, b)) stop(line, 'p.join needs two neighbouring lines: the second starts where the first ends.');
          stack[sp - 1] = o.join(a, b);
          pc += 1;
          break;
        }
        case Op.CALL: {
          const line = info.lines[pc];
          const declaredIn = up(env, code[pc + 1]);
          const callee = declaredIn.info.inner[code[pc + 2]];
          const n = code[pc + 3];
          if (frames.length + 2 > MAX_CALL_DEPTH) throw new RuleStop('depth', line, depthMessage(line));
          if (n < callee.params) stop(line, `${callee.name} needs ${callee.params} value${callee.params === 1 ? '' : 's'}, and got ${n}.`);
          // Room for every local name: one step each (R5.1-1).
          steps += callee.size - callee.params;
          if (steps > limit) throw new RuleStop('steps', null, stepsMessage(limit));
          const slots = new Array<Maybe>(callee.size);
          for (let k = 0; k < callee.params; k++) slots[k] = stack[sp - n + k];
          sp -= n;
          frames.push({ info, env, pc: pc + 5, check: code[pc + 4] === 1, line });
          info = callee;
          code = info.code;
          env = { slots, parent: declaredIn, info };
          pc = 0;
          break;
        }
        case Op.RET:
        case Op.RETEND: {
          let value: Maybe;
          if (op === Op.RET) {
              value = code[pc + 1] === 1 ? stack[--sp] : undefined;
          }
          const back = frames.pop();
          if (!back) return { value, steps };
          if (value === undefined && back.check) stop(back.line, noValue);
          info = back.info;
          code = info.code;
          env = back.env;
          pc = back.pc;
          stack[sp++] = value;
          break;
        }
        case Op.DROP:
          sp--;
          pc += 1;
          break;
        case Op.DROPS:
          sp--;
          pc += 1;
          break;
        case Op.STEP:
          pc += 1;
          break;
        case Op.INIT:
        case Op.INITS:
          env.slots[code[pc + 1]] = stack[--sp];
          pc += 2;
          break;
        case Op.ENTER: {
          const slots = info.slotLists[code[pc + 1]];
          // One more step for each name it clears (R5.1-1).
          steps += slots.length;
          if (steps > limit) throw new RuleStop('steps', null, stepsMessage(limit));
          for (let k = 0; k < slots.length; k++) env.slots[slots[k]] = undefined;
          pc += 2;
          break;
        }
        case Op.JMP:
          pc = code[pc + 1];
          break;
        case Op.JMPS:
          pc = code[pc + 1];
          break;
        case Op.JIF:
          pc = stack[--sp] ? pc + 2 : code[pc + 1];
          break;
        case Op.JIFN:
          pc = stack[--sp] ? pc + 2 : code[pc + 1];
          break;
        case Op.HALT: {
          // breakLines(p), called by the page: it counts as the first call of the depth.
          const slots = new Array<Maybe>(main.size);
          slots[0] = paragraph;
          steps += main.size - main.params;
          if (steps > limit) throw new RuleStop('steps', null, stepsMessage(limit));
          info = main;
          code = info.code;
          env = { slots, parent: env, info };
          pc = 0;
          break;
        }
        default:
          throw new Error(`rule interpreter: unknown instruction ${op}`);
      }
    }
  } catch (e) {
    if (e instanceof RuleStop) throw Object.assign(e, { steps });
    // Any other failure of this browser (out of memory) stops the run with a plain message.
    if (e instanceof RangeError) throw Object.assign(new RuleStop('memory', null, 'Stopped: this browser ran out of room for the run.'), { steps });
    throw e;
  }
}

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
    // acorn says itself when it runs out of stack ("Not enough stack space to parse input"), as a SyntaxError.
    throw e;
  }
  const { info, main } = new Compiler().program(ast);
  return {
    run: (paragraph, limit) => execute(info, main, paragraph, limit),
  };
}
