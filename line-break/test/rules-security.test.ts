/**
 * AC-61: the rule is interpreted by the app's own code. No file of `src/` holds `eval`, `new Function` (or
 * `Function(…)`), a timer given text, `document.write`, HTML written from text, a `javascript:` address, or a script
 * element, apart from the template's sign-in code, which loads Cloudflare's Turnstile from its one fixed address
 * (src/lib/auth.ts, unchanged since milestone 3) and writes two static icons; and the worker is started from its own
 * module file, never from text.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.(ts|js|mts|mjs)$/.test(e.name) ? [path.join(dir, e.name)] : []));
}

/** The code of a file without its comments (block comments, JSDoc lines and line comments), so that prose may name what the code must not do. */
export function codeOf(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => (/^\s*\/\//.test(line) ? '' : line.replace(/\s\/\/\s.*$/, '')))
    .join('\n');
}

const SRC = files('src');

const FORBIDDEN: readonly [string, RegExp][] = [
  ['eval', /\beval\s*\(/],
  ['new Function', /\bnew\s+Function\b/],
  ['Function(…)', /(^|[^.\w])Function\s*\(/],
  ['a timer given text', /\bset(Timeout|Interval)\s*\(\s*['"`]/],
  ['document.write', /\bdocument\s*\.\s*write/],
  ['insertAdjacentHTML', /insertAdjacentHTML/],
  ['outerHTML', /\.outerHTML\s*=/],
  ['srcdoc', /srcdoc/],
  ['a javascript: address', /javascript:/],
  ['import() of a computed name', /\bimport\s*\(\s*[^'"\s)]/],
  ['a worker made from text', /new\s+(Shared)?Worker\s*\(\s*(URL\.createObjectURL|['"`]data:|['"`]blob:)/],
];

describe('AC-61: no eval, new Function or script injection anywhere in src/', () => {
  it('reads every file of src/', () => {
    expect(SRC.length).toBeGreaterThan(30);
    expect(SRC).toContain(path.join('src', 'rules', 'language.ts'));
    expect(SRC).toContain(path.join('src', 'rules', 'worker.ts'));
  });

  for (const [what, re] of FORBIDDEN)
    it(`no file holds ${what}`, () => {
      const found = SRC.filter((f) => re.test(codeOf(fs.readFileSync(f, 'utf8'))));
      expect(found).toEqual([]);
    });

  it('a script element and innerHTML only in the template’s sign-in code: Turnstile from its fixed address, and two static icons', () => {
    const scripts = SRC.filter((f) => /createElement\(\s*['"]script['"]\s*\)/.test(codeOf(fs.readFileSync(f, 'utf8'))));
    expect(scripts).toEqual([path.join('src', 'lib', 'auth.ts')]);
    const auth = codeOf(fs.readFileSync('src/lib/auth.ts', 'utf8'));
    expect(auth.match(/createElement\(\s*['"]script['"]\s*\)/g)).toHaveLength(1);
    expect(auth).toContain("export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';");
    expect(auth.match(/\.src\s*=\s*[^;]+;/g)).toEqual(['.src = TURNSTILE_SCRIPT;']);
    const inner = SRC.filter((f) => /\.innerHTML\s*=/.test(codeOf(fs.readFileSync(f, 'utf8'))));
    expect(inner).toEqual([path.join('src', 'lib', 'auth.ts')]);
    // `theme` is one of the two literals 'light' and 'dark' (R3.1-11): each a static asset bundled with the app.
    expect(auth.match(/\.innerHTML\s*=\s*[^;]+;/g)).toEqual(['.innerHTML = icon;', '.innerHTML = googleLogoSvg(theme);']);
    expect(auth).toContain("(['light', 'dark'] as const).map((theme) =>");
  });

  it('the rule worker is started from its module file', () => {
    const starts = SRC.flatMap((f) => (codeOf(fs.readFileSync(f, 'utf8')).match(/new\s+Worker\s*\([^)]*\)[^)]*\)/g) ?? []).map((m) => [f, m]));
    expect(starts).toEqual([[path.join('src', 'rules', 'runner.ts'), "new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })"]]);
  });

  it('the comment stripping does not hide code: each pattern is found in a line of code, and not in a comment', () => {
    expect(FORBIDDEN[0][1].test(codeOf('const x = eval("1");'))).toBe(true);
    expect(FORBIDDEN[0][1].test(codeOf('// eval(1)\n/* eval(2) */\n/**\n * eval(3)\n */'))).toBe(false);
    expect(FORBIDDEN[1][1].test(codeOf('const f = new Function("x"); // fine'))).toBe(true);
    expect(FORBIDDEN[2][1].test(codeOf('const f = Function("return 1");'))).toBe(true);
    expect(FORBIDDEN[2][1].test(codeOf('function breakLines(p) {}'))).toBe(false);
    expect(FORBIDDEN[3][1].test(codeOf("setTimeout('alert(1)', 1);"))).toBe(true);
    expect(FORBIDDEN[9][1].test(codeOf('await import(name);'))).toBe(true);
    expect(FORBIDDEN[9][1].test(codeOf("await import('./rules');"))).toBe(false);
    expect(FORBIDDEN[10][1].test(codeOf('new Worker(URL.createObjectURL(blob));'))).toBe(true);
  });
});
