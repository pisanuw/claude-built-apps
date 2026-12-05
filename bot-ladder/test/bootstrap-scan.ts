/**
 * A reading of the sandbox's bootstrap (src/core/sandbox.ts) as a syntax tree, for test/bootstrap-source.test.ts
 * (R3a.2-2, and Manager's re-check of AC-89 at a762aee, point 5). It finds, in every function of the bootstrap that
 * runs when a bot calls it (not the bootstrap's own top level, nor a callback it runs once while it starts):
 * - each name that is no declaration of the bootstrap, so a global read when the function runs, which a bot may have
 *   replaced;
 * - each read of a property of an object the bootstrap took before the bot ran (a prototype, a constructor), which a
 *   bot may have replaced too;
 * - each call that reaches code that is not the bootstrap's own JavaScript: a native function the bootstrap took, a
 *   method read from a value, or a constructor.
 */
import ts from 'typescript';

export interface Site {
  /** The names of the functions around the site, outermost first. */
  where: string;
  /** The site's text, white space made single. */
  text: string;
}

export interface Scan {
  globals: Site[];
  members: Site[];
  calls: Site[];
}

type Scope = { names: Set<string>; parent: Scope | null; callTime: boolean; top: boolean; fns: Set<string> };

const isFn = (n: ts.Node): n is ts.FunctionLikeDeclaration =>
  ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) || ts.isGetAccessor(n) || ts.isSetAccessor(n);

function bindingNames(name: ts.BindingName, into: Set<string>): void {
  if (ts.isIdentifier(name)) into.add(name.text);
  else for (const el of name.elements) if (!ts.isOmittedExpression(el)) bindingNames(el.name, into);
}

/** The var, function and let/const names a function's body declares, not looking into nested functions. */
function declared(body: ts.Node, names: Set<string>, fns: Set<string>): void {
  const visit = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n)) {
      bindingNames(n.name, names);
      if (ts.isIdentifier(n.name) && n.initializer && (ts.isFunctionExpression(n.initializer) || ts.isArrowFunction(n.initializer))) fns.add(n.name.text);
    }
    if (ts.isFunctionDeclaration(n) && n.name) {
      names.add(n.name.text);
      fns.add(n.name.text);
      return;
    }
    if (isFn(n)) return;
    ts.forEachChild(n, visit);
  };
  ts.forEachChild(body, visit);
}

function lookup(scope: Scope | null, name: string): Scope | null {
  for (let s = scope; s; s = s.parent) if (s.names.has(name)) return s;
  return null;
}

/** True for an identifier that names something rather than reads it: a property's name, a declaration, a label. */
function notARead(id: ts.Identifier): boolean {
  const p = id.parent;
  if (ts.isPropertyAccessExpression(p) && p.name === id) return true;
  if ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isGetAccessor(p) || ts.isSetAccessor(p)) && p.name === id) return true;
  if ((ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isBindingElement(p)) && p.name === id) return true;
  if (ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p)) return true;
  if (ts.isMetaProperty(p)) return true;
  return false;
}

const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * A function the bootstrap runs only while it starts: the bootstrap itself, a function it calls at once
 * (`(function () {...})(...)`), and a callback of a `forEach` it runs while it starts.
 */
function startsOnly(fn: ts.Node, enclosingCallTime: boolean): boolean {
  if (enclosingCallTime) return false;
  let p = fn.parent;
  while (ts.isParenthesizedExpression(p)) p = p.parent;
  if (ts.isCallExpression(p) && (p.expression === fn || (ts.isParenthesizedExpression(p.expression) && p.expression.expression === fn))) return true;
  if (ts.isCallExpression(p) && p.arguments[0] === fn && ts.isPropertyAccessExpression(p.expression) && p.expression.name.text === 'forEach') return true;
  return false;
}

function fnName(fn: ts.Node): string {
  if ((ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) && fn.name) return fn.name.text;
  if ((ts.isMethodDeclaration(fn) || ts.isGetAccessor(fn) || ts.isSetAccessor(fn)) && fn.name) {
    const n = fn.name;
    const base = ts.isIdentifier(n) || ts.isStringLiteral(n) ? n.text : squeeze(n.getText());
    return ts.isGetAccessor(fn) ? `get ${base}` : base;
  }
  const p = fn.parent;
  if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  if (ts.isPropertyAssignment(p)) return squeeze(p.name.getText());
  if (ts.isBinaryExpression(p) && p.right === fn) return squeeze(p.left.getText());
  return '(anonymous)';
}

/** The names a bot cannot change, and the ones the runner reads by design (the bot's own onTick and onStart). */
const ALLOWED_GLOBALS = new Set(['undefined', 'NaN', 'Infinity', 'arguments', 'onTick', 'onStart']);

export function scanBootstrap(source: string, privateRecords: ReadonlySet<string>): Scan {
  const file = ts.createSourceFile('bootstrap.js', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  const out: Scan = { globals: [], members: [], calls: [] };
  const names: string[] = [];
  const visit = (n: ts.Node, scope: Scope | null): void => {
    if (isFn(n)) {
      const callTime = !startsOnly(n, scope ? scope.callTime : false);
      const s: Scope = { names: new Set(), parent: scope, callTime, top: scope === null, fns: new Set() };
      if (ts.isFunctionExpression(n) && n.name) s.names.add(n.name.text);
      for (const p of n.parameters) bindingNames(p.name, s.names);
      if (n.body) declared(n.body, s.names, s.fns);
      names.push(fnName(n));
      ts.forEachChild(n, (c) => visit(c, s));
      names.pop();
      return;
    }
    if (ts.isCatchClause(n)) {
      const s: Scope = { names: new Set(), parent: scope, callTime: scope ? scope.callTime : false, top: false, fns: new Set() };
      if (n.variableDeclaration) bindingNames(n.variableDeclaration.name, s.names);
      ts.forEachChild(n, (c) => visit(c, s));
      return;
    }
    // The bootstrap itself is the outermost function: its name is left out.
    const where = names.slice(1).join(' > ') || '(top)';
    if (scope && scope.callTime) {
      if (ts.isIdentifier(n) && !notARead(n)) {
        const at = lookup(scope, n.text);
        if (!at && !ALLOWED_GLOBALS.has(n.text)) out.globals.push({ where, text: n.text });
      }
      if ((ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) && ts.isIdentifier(n.expression)) {
        const at = lookup(scope, n.expression.text);
        // The bootstrap's own top level, and the bootstrap-time callbacks: what they took before the bot ran.
        if (at && !at.callTime && !privateRecords.has(n.expression.text)) out.members.push({ where, text: squeeze(n.getText()) });
      }
      if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
        const callee = n.expression;
        let own = false;
        if (ts.isIdentifier(callee)) {
          const at = lookup(scope, callee.text);
          own = at !== null && at.fns.has(callee.text);
        }
        if (!own) out.calls.push({ where, text: squeeze(n.getText()) });
      }
    }
    ts.forEachChild(n, (c) => visit(c, scope));
  };
  visit(file, null);
  return out;
}
