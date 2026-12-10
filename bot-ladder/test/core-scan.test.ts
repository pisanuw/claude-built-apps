/**
 * AC-7: src/core uses no Math.random, Date, performance, floating-point
 * division, or import from the DOM or Node, and exports what the later page
 * milestones need; the worker wrapper that loads the interpreter's .wasm is in
 * src/worker, outside src/core.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as core from '../src/core/index.ts';

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}

/** The code with comments and string and template literals blanked (a small scanner: src/core holds no regular-expression literal). */
export function codeOnly(src: string, keepStrings = false): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
    } else if (c === "'" || c === '"' || c === '`') {
      const start = i;
      i++;
      while (i < src.length && src[i] !== c) i += src[i] === '\\' ? 2 : 1;
      i++;
      out += keepStrings ? src.slice(start, i) : '""';
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const CORE = files('src/core').filter((f) => f.endsWith('.ts'));

/**
 * Every module a source loads with a value: an import or export from it that is not type-only, a dynamic import and a
 * require; `spec` is null when the module's name is not a literal (R3a.2-4 (1)).
 */
function moduleUses(src: string): { spec: string | null }[] {
  const out: { spec: string | null }[] = [];
  const literal = (e: ts.Expression | undefined) => (e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) ? e.text : null);
  // A require made by createRequire (R3a.3-5 (2)): called at once, `createRequire(url)(name)`, or kept in a name and
  // called later; `.resolve(name)` on it loads nothing and is not a use. createRequire is followed under any name it
  // is given (an aliased import, destructuring, a plain copy) and reached as a property by name or by a bracket, and a
  // require called through `.call` or `.apply` is a use too (R3b.1-5).
  const makers = new Set<string>(['createRequire']);
  const requires = new Set<string>();
  const named = (e: ts.Expression | ts.PropertyName | undefined): string | null => (!e ? null : ts.isIdentifier(e) || ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) ? e.text : null);
  const isMaker = (e: ts.Expression): boolean =>
    (ts.isIdentifier(e) && makers.has(e.text)) || (ts.isPropertyAccessExpression(e) && e.name.text === 'createRequire') || (ts.isElementAccessExpression(e) && named(e.argumentExpression) === 'createRequire');
  const isCreateRequire = (e: ts.Expression): boolean => ts.isCallExpression(e) && isMaker(e.expression);
  const isRequire = (e: ts.Expression): boolean => isCreateRequire(e) || (ts.isIdentifier(e) && requires.has(e.text));
  const collect = (n: ts.Node): void => {
    if (ts.isImportSpecifier(n) && (n.propertyName ? named(n.propertyName) : n.name.text) === 'createRequire') makers.add(n.name.text);
    if (ts.isBindingElement(n) && ts.isIdentifier(n.name) && (n.propertyName ? named(n.propertyName) : n.name.text) === 'createRequire') makers.add(n.name.text);
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      if (isMaker(n.initializer)) makers.add(n.name.text);
      if (isRequire(n.initializer)) requires.add(n.name.text);
    }
    ts.forEachChild(n, collect);
  };
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && isRequire(n.expression)) out.push({ spec: literal(n.arguments[0]) });
    if (ts.isCallExpression(n) && (ts.isPropertyAccessExpression(n.expression) || ts.isElementAccessExpression(n.expression)) && isRequire(n.expression.expression)) {
      const how = ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : named(n.expression.argumentExpression);
      if (how === 'call') out.push({ spec: literal(n.arguments[1]) });
      else if (how === 'apply') {
        const list = n.arguments[1];
        out.push({ spec: list && ts.isArrayLiteralExpression(list) ? literal(list.elements[0]) : null });
      } else if (how !== 'resolve') out.push({ spec: null });
    }
    if (ts.isImportDeclaration(n)) {
      const c = n.importClause;
      const typeOnly = !!c && (c.isTypeOnly || (!c.name && !!c.namedBindings && ts.isNamedImports(c.namedBindings) && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every((e) => e.isTypeOnly)));
      if (!typeOnly) out.push({ spec: literal(n.moduleSpecifier) });
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier) {
      const typeOnly = n.isTypeOnly || (!!n.exportClause && ts.isNamedExports(n.exportClause) && n.exportClause.elements.length > 0 && n.exportClause.elements.every((e) => e.isTypeOnly));
      if (!typeOnly) out.push({ spec: literal(n.moduleSpecifier) });
    } else if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))) {
      out.push({ spec: literal(n.arguments[0]) });
    }
    ts.forEachChild(n, visit);
  };
  const file = ts.createSourceFile('x.ts', src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  // Twice, so a name bound before the line that makes it a maker or a require is followed too.
  collect(file);
  collect(file);
  visit(file);
  return out;
}

/** The files that may read the interpreter's build from disk with createRequire (the page's Node loader and the hub's). */
const REQUIRE_LOADERS = [path.join('src', 'worker', 'quickjs-node.ts'), path.join('..', 'bot-ladder-worker', 'src', 'interpreter.ts')];
/**
 * R3b.2-2 (D-85): an allow-list, not a list of forms. Following createRequire's names was a deny-list, and each round
 * found another form (an assignment, Reflect.apply, a comma callee, an object property). So, in shipped code:
 * - only the listed loaders load node:module (or module) with a value, and only as `import { createRequire } from`;
 * - the word createRequire, in code or in a string, is in no other file, and in a loader only as
 *   `createRequire(import.meta.url).resolve(`, which reads a path and loads nothing;
 * - no file names getBuiltinModule, Node's other way to reach node:module;
 * - no file reads a computed name on process (process[...] or process?.[...]), which reaches getBuiltinModule with
 *   its name made at run time (R3b.3-3, D-91).
 * What it closes: the names written out, and a computed name read straight off process. It does not close a lookup
 * made at run time through another name for process (an alias, or globalThis read by a computed name): no rule over
 * source text can (R3b.3-3). It guards the repository's own code, which a reviewer reads.
 * Returns what breaks the rule, empty when nothing does.
 */
export function requireRule(file: string, src: string): string[] {
  const bad: string[] = [];
  const loader = REQUIRE_LOADERS.includes(file);
  const withStrings = codeOnly(src, true);
  const code = codeOnly(src);
  if (/getBuiltinModule/.test(withStrings)) bad.push('getBuiltinModule');
  if (/\bprocess\s*(?:\?\.\s*)?\[/.test(code)) bad.push('a computed name on process');
  if (moduleUses(src).some((u) => u.spec === 'node:module' || u.spec === 'module')) {
    if (!loader) bad.push('node:module outside a loader');
    const imports = [...src.matchAll(/^import\s+([^;]*?)\s+from\s+['"](?:node:)?module['"]/gm)].map((m) => m[1].replace(/\s+/g, ' '));
    const any = (src.match(/['"](?:node:)?module['"]/g) ?? []).length;
    if (imports.length !== any || imports.some((b) => b !== '{ createRequire }')) bad.push('node:module loaded otherwise than as import { createRequire }');
  }
  const words = (withStrings.match(/createRequire/g) ?? []).length;
  if (words > 0 && !loader) bad.push('createRequire outside a loader');
  if (loader) {
    const allowed = (code.match(/\bimport\s*\{\s*createRequire\s*\}\s*from\b/g) ?? []).length + (code.match(/(?<![\w$.])createRequire\(import\.meta\.url\)\.resolve\(/g) ?? []).length;
    if (words !== allowed) bad.push('createRequire used otherwise than createRequire(import.meta.url).resolve(...)');
  }
  return bad;
}

/** The core files that may divide, because nothing of the game imports them (M4's ratings, D-100). */
const RATING_ONLY = [path.join('src', 'core', 'rating.ts')];

describe('AC-7: the core is pure', () => {
  it('rating.ts, the one file that divides, is imported by no other core file but the index (its numbers never reach game state)', () => {
    expect(CORE).toContain(RATING_ONLY[0]);
    for (const f of CORE) {
      if (f === RATING_ONLY[0] || f.endsWith(path.join('core', 'index.ts'))) continue;
      expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/rating(\.ts)?'/);
    }
  });

  it('finds the files', () => {
    expect(CORE.length).toBeGreaterThan(10);
    expect(codeOnly('a / b // c\n"x/y" `${1}/` /* / */ d')).toBe('a / b \n"" ""  d');
    expect(codeOnly('a // c.wasm\n"x.wasm"', true)).toBe('a \n"x.wasm"');
  });

  for (const f of CORE) {
    it(`${f}: no Math.random, Date, performance, timer, DOM or Node global, and no division`, () => {
      const code = codeOnly(fs.readFileSync(f, 'utf8'));
      for (const bad of [/Math\.random/, /\bDate\b/, /\bperformance\b/, /\bsetTimeout\b/, /\bsetInterval\b/, /\bwindow\b/, /\bdocument\b/, /\bglobalThis\b/, /\bprocess\b/, /\brequire\s*\(/, /\bimport\s*\(/, /\bfetch\b/, /\bnavigator\b/, /\bself\b/, /\bTextEncoder\b/, /\bcrypto\b/]) {
        expect(code, `${f}: ${bad}`).not.toMatch(bad);
      }
      // rating.ts (M4: Elo and the Wilson interval) divides, and is the one file that may: no game state reads it,
      // which the test below holds (no other core file imports it), so its numbers never reach a replay (AC-7).
      if (!RATING_ONLY.includes(f)) expect(code.includes('/'), `${f}: a division (or a regular expression) in the code`).toBe(false);
    });
    it(`${f}: imports only core files, rules and maps as JSON, and the interpreter's types`, () => {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/^import\s+(type\s+)?[^'"]*from\s+'([^']+)'/gm)) {
        const [, isType, spec] = m;
        if (spec.startsWith('./') || spec.startsWith('../')) {
          expect(path.resolve(path.dirname(f), spec).startsWith(path.resolve('src/core')), `${f} imports ${spec}`).toBe(true);
        } else if (f === path.join('src', 'core', 'create-sandbox.ts')) {
          // The sandbox factory (AC-90) is the one file that makes a module: it needs the library's two functions.
          expect(spec, `${f} imports ${spec}`).toBe('quickjs-emscripten-core');
        } else {
          expect([spec, !!isType], `${f} imports ${spec}`).toEqual(['quickjs-emscripten-core', true]);
        }
      }
    });
  }

  it('exports what the later page milestones need: the vision, the state at each tick and the api list', () => {
    expect(typeof core.visibleCells).toBe('function');
    expect(typeof core.buildView).toBe('function');
    expect(typeof core.resimulate).toBe('function');
    expect(typeof core.TickStates).toBe('function');
    expect(core.API_FUNCTIONS.map((f) => f.name)).toEqual(['move', 'attack', 'attackMove', 'mine', 'build', 'train', 'random', 'log']);
    for (const f of core.API_FUNCTIONS) expect(f.doc.length).toBeGreaterThan(20);
  });

  it('loads the interpreter\'s .wasm only in src/worker', () => {
    const all = [...CORE, ...files('src/core').filter((f) => f.endsWith('.json'))];
    // Comments may name the .wasm; the code and its strings may not.
    for (const f of all) expect(f.endsWith('.json') ? fs.readFileSync(f, 'utf8') : codeOnly(fs.readFileSync(f, 'utf8'), true), f).not.toMatch(/\.wasm|\?url|wasmfile/);
    expect(fs.readFileSync('src/worker/quickjs-browser.ts', 'utf8')).toMatch(/quickjs-wasmfile-release-sync\/wasm\?url/);
  });
});

/** Every TypeScript file under these folders that exists (bot-ladder-worker/ is the hub's mount, from milestone 3). */
function sources(): string[] {
  const roots = ['src', 'scripts', 'test', 'e2e', '../bot-ladder-worker/src', '../bot-ladder-worker/test'];
  return roots.filter((r) => fs.existsSync(r)).flatMap((r) => files(r)).filter((f) => f.endsWith('.ts'));
}

describe('AC-90: one sandbox factory, in src/core/, for the page and the hub', () => {
  // The ways to make a QuickJS module (the library's constructors and loaders), and a runtime or context in it.
  const MODULE = /\b(newQuickJSWASMModuleFromVariant|newQuickJSAsyncWASMModuleFromVariant|newQuickJSWASMModule|newQuickJSAsyncWASMModule|getQuickJS|getQuickJSSync|newVariant|newAsyncRuntime|newAsyncContext)\s*\(/;
  // A module's own evalCode makes a runtime and a context with no interrupt handler and every intrinsic (R3a.1-6).
  const CONTEXT = /\.(newRuntime|newContext|evalCode)\s*\(/;
  // The spike measures the raw interpreter without the sandbox on purpose (AC-39 (h)); it is a script, not shipped.
  const SPIKE = path.join('scripts', 'spike.ts');
  const own = path.join('test', 'core-scan.test.ts');

  it('only createSandbox makes a module, and only BotSandbox makes a runtime and a context', () => {
    const all = sources();
    expect(all).toContain(path.join('src', 'core', 'create-sandbox.ts'));
    const makers = all.filter((f) => f !== own && MODULE.test(codeOnly(fs.readFileSync(f, 'utf8'))));
    expect(makers).toEqual([path.join('src', 'core', 'create-sandbox.ts')]);
    // Playwright's browser.newContext() is not the interpreter's: only files that reach QuickJS's types or modules count.
    const quick = (f: string) => /quickjs|BotModule|QuickJSWASMModule/i.test(fs.readFileSync(f, 'utf8'));
    const contexts = all.filter((f) => f !== own && f !== SPIKE && quick(f) && CONTEXT.test(codeOnly(fs.readFileSync(f, 'utf8'))));
    expect(contexts).toEqual([path.join('src', 'core', 'sandbox.ts')]);
  });

  it('the scan sees another form of the same call: spaces before the bracket, and a call through an object', () => {
    expect(MODULE.test(codeOnly('const m = await lib.newQuickJSWASMModuleFromVariant (v);'))).toBe(true);
    expect(MODULE.test(codeOnly('// newQuickJSWASMModuleFromVariant(v) in a comment\nconst s = "newVariant(x)";'))).toBe(false);
    expect(CONTEXT.test(codeOnly('qjs.newRuntime().newContext({})'))).toBe(true);
  });

  it('R3a.1-6, R3a.2-4 (1): in shipped code, only create-sandbox.ts takes a value from the QuickJS library, and only the two loaders take the build', () => {
    // An import is the one way to reach the library's makers, whatever the call looks like after it (an alias,
    // a namespace and a bracket, Manager's observation); a type-only import brings in nothing that runs. The file is
    // read as a syntax tree, so a comment, a template literal or a computed name is seen for what it is (R3a.2-4 (1)).
    const shipped = sources().filter((f) => f.startsWith('src' + path.sep) || f.startsWith(path.join('..', 'bot-ladder-worker', 'src')));
    const LIB = /^quickjs-emscripten/;
    const BUILD = /^@jitl\/quickjs/;
    const valueImports = (src: string, lib: RegExp) => moduleUses(src).filter((u) => u.spec === null || lib.test(u.spec));
    expect(shipped.filter((f) => valueImports(fs.readFileSync(f, 'utf8'), LIB).length > 0)).toEqual([path.join('src', 'core', 'create-sandbox.ts')]);
    // The page's two loaders, and the hub's (bot-ladder-worker, m3b), which reads the build from its own files.
    // In the pisan-labs mirror (this folder alone) the hub's mount is not there, so its loader is not listed.
    const hubLoader = fs.existsSync(REQUIRE_LOADERS[1]) ? [REQUIRE_LOADERS[1]] : [];
    expect(shipped.filter((f) => valueImports(fs.readFileSync(f, 'utf8'), BUILD).length > 0).sort()).toEqual([...hubLoader, path.join('src', 'worker', 'quickjs-browser.ts'), path.join('src', 'worker', 'quickjs-node.ts')]);
    // No shipped file loads a module whose name is not written out (import(name), require(name)): its name is unknown.
    expect(shipped.filter((f) => moduleUses(fs.readFileSync(f, 'utf8')).some((u) => u.spec === null))).toEqual([]);
    // The rule sees each form: an alias, a namespace, a dynamic import, a require, a template literal, a comment
    // inside the call, and a name that is computed; a type-only import passes.
    for (const form of [
      "import { newQuickJSWASMModuleFromVariant as make } from 'quickjs-emscripten-core';",
      "import * as Q from 'quickjs-emscripten-core';",
      "const Q = await import('quickjs-emscripten-core');",
      "const Q = require('quickjs-emscripten');",
      'const Q = await import(`quickjs-emscripten-core`);',
      "const Q = await import(/* x */ 'quickjs-emscripten-core');",
      'const n = "quickjs-emscripten-core"; const Q = await import(n);',
      "export { newVariant } from 'quickjs-emscripten-core';",
      // R3a.3-5 (2): a require made by createRequire, called at once or through a name.
      "import { createRequire } from 'node:module'; const Q = createRequire(import.meta.url)('quickjs-emscripten');",
      "import module from 'node:module'; const req = module.createRequire(import.meta.url); const Q = req('quickjs-emscripten-core');",
      // R3b.1-5: createRequire under another name, by a bracket, and a require called through .call or .apply.
      "import { createRequire as cr } from 'node:module'; const Q = cr(import.meta.url)('quickjs-emscripten-core');",
      "const { createRequire: cr } = await import('node:module'); const req = cr(import.meta.url); const Q = req('quickjs-emscripten-core');",
      "const { createRequire } = await import('node:module'); const Q = createRequire(import.meta.url)('quickjs-emscripten-core');",
      "import m from 'node:module'; const mk = m['createRequire']; const Q = mk(import.meta.url)('quickjs-emscripten-core');",
      "import { createRequire } from 'node:module'; const Q = createRequire(import.meta.url).call(null, 'quickjs-emscripten-core');",
      "import { createRequire } from 'node:module'; const req = createRequire(import.meta.url); const Q = req.apply(null, ['quickjs-emscripten-core']);",
    ]) expect(valueImports(form, LIB).filter((u) => u.spec !== 'node:module'), form).toHaveLength(1);
    // R3b.2-2 (D-85): the allow-list. The shipped files keep it; every form above and the Reviewer's four further forms
    // break it in an ordinary file, and in a loader too, where only createRequire(import.meta.url).resolve( is allowed.
    expect(shipped.filter((f) => requireRule(f, fs.readFileSync(f, 'utf8')).length > 0)).toEqual([]);
    const ORDINARY = path.join('src', 'worker', 'run-match.ts');
    const FORMS = [
      "import { createRequire } from 'node:module'; const Q = createRequire(import.meta.url)('quickjs-emscripten');",
      "import module from 'node:module'; const req = module.createRequire(import.meta.url); const Q = req('quickjs-emscripten-core');",
      "import { createRequire as cr } from 'node:module'; const Q = cr(import.meta.url)('quickjs-emscripten-core');",
      "const { createRequire: cr } = await import('node:module'); const Q = cr(import.meta.url)('quickjs-emscripten-core');",
      "import m from 'node:module'; const mk = m['createRequire']; const Q = mk(import.meta.url)('quickjs-emscripten-core');",
      "import { createRequire } from 'node:module'; const Q = createRequire(import.meta.url).call(null, 'quickjs-emscripten-core');",
      // The Reviewer's four (review-m3b-r2.md): an assignment, Reflect.apply, a comma callee, an object property.
      "import { createRequire } from 'node:module'; let r; r = createRequire(import.meta.url); r('quickjs-emscripten-core');",
      "import { createRequire } from 'node:module'; Reflect.apply(createRequire(import.meta.url), null, ['quickjs-emscripten-core']);",
      "import { createRequire } from 'node:module'; (0, createRequire)(import.meta.url)('quickjs-emscripten-core');",
      "import { createRequire } from 'node:module'; const o = { r: createRequire(import.meta.url) }; o.r('quickjs-emscripten-core');",
      // Other ways to node:module: a namespace and a computed name, Node's getBuiltinModule, a require of it.
      "import * as m from 'node:module'; const Q = m['create' + 'Require'](import.meta.url)('quickjs-emscripten-core');",
      "const m = process.getBuiltinModule('module'); m.createRequire(import.meta.url)('quickjs-emscripten-core');",
      "const m = await import('module'); const Q = m.default.createRequire(import.meta.url)('quickjs-emscripten-core');",
      // R3b.3-3 (review-m3b-r3.md): getBuiltinModule and createRequire by computed names, and the same with ?.[.
      "const g = process['getBuiltin' + 'Module']; const m = g('module'); const Q = m['create' + 'Require'](import.meta.url)('quickjs-emscripten-core');",
      "const m = process[['getBuiltin', 'Module'].join('')]('module'); m['create' + 'Require'](import.meta.url)('quickjs-emscripten-core');",
      "const m = process?.['getBuiltin' + 'Module']?.('module');",
    ];
    for (const form of FORMS) {
      expect(requireRule(ORDINARY, form), form).not.toEqual([]);
      expect(requireRule(REQUIRE_LOADERS[0], form), form).not.toEqual([]);
    }
    // The nearest case: process read by its names written out (the hub's port, an exit code) keeps the rule.
    expect(requireRule(ORDINARY, "const port = Number(process.env.PORT ?? 3000); process.exitCode = 0; process.on('exit', () => {}); const x = process.env['X'];")).toEqual([]);
    // The loaders' own line, in an ordinary file, breaks it too; in a loader it passes.
    const LINE = "import { createRequire } from 'node:module'; const p = createRequire(import.meta.url).resolve('quickjs-emscripten-core/wasm');";
    expect(requireRule(ORDINARY, LINE)).not.toEqual([]);
    expect(requireRule(REQUIRE_LOADERS[1], LINE)).toEqual([]);
    // Its resolve loads nothing (the hub's loader reads the .wasm's path this way).
    expect(valueImports("import { createRequire } from 'node:module'; const p = createRequire(import.meta.url).resolve('quickjs-emscripten-core/wasm');", LIB)).toHaveLength(0);
    // A require's other methods, or .apply with a list that is not written out, load a module whose name is unknown.
    expect(moduleUses("import { createRequire as cr } from 'node:module'; const r = cr(import.meta.url); r.apply(null, names);").some((u) => u.spec === null)).toBe(true);
    for (const form of ["import type { QuickJSWASMModule } from 'quickjs-emscripten-core';", "import { type QuickJSContext } from 'quickjs-emscripten-core';", "export type { QuickJSContext } from 'quickjs-emscripten-core';", "const s = 'import(\"quickjs-emscripten-core\")'; // import('quickjs-emscripten-core')"]) expect(valueImports(form, LIB), form).toHaveLength(0);
    expect(CONTEXT.test(codeOnly('const r = mod.evalCode(source);'))).toBe(true);
  });

  it('the page\'s worker and Node build their sandboxes through createSandbox', () => {
    for (const f of ['src/worker/quickjs-browser.ts', 'src/worker/quickjs-node.ts']) expect(fs.readFileSync(f, 'utf8'), f).toMatch(/import \{ createSandbox \} from '\.\.\/core\/create-sandbox\.ts'/);
    expect(fs.existsSync('src/worker/quickjs-factory.ts')).toBe(false);
  });

  it('the hub builds its sandboxes through createSandbox too, with the same pinned build as the page (m3b)', () => {
    const hub = '../bot-ladder-worker/src/interpreter.ts';
    if (!fs.existsSync(hub)) return;
    expect(fs.readFileSync(hub, 'utf8')).toMatch(/import \{ createSandbox, type QuickJSFactory \} from '\.\.\/\.\.\/bot-ladder\/src\/core\/index\.ts'/);
    const pin = (f: string) => (JSON.parse(fs.readFileSync(f, 'utf8')) as { dependencies: Record<string, string> }).dependencies['@jitl/quickjs-wasmfile-release-sync'];
    expect(pin('../bot-ladder-worker/package.json')).toBe(pin('package.json'));
    expect(pin('package.json')).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

