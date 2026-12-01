/**
 * AC-7: src/core uses no Math.random, Date, performance, floating-point
 * division, or import from the DOM or Node, and exports what the later page
 * milestones need; the worker wrapper that loads the interpreter's .wasm is in
 * src/worker, outside src/core.
 */
import fs from 'node:fs';
import path from 'node:path';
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

describe('AC-7: the core is pure', () => {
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
      expect(code.includes('/'), `${f}: a division (or a regular expression) in the code`).toBe(false);
    });
    it(`${f}: imports only core files, rules and maps as JSON, and the interpreter's types`, () => {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/^import\s+(type\s+)?[^'"]*from\s+'([^']+)'/gm)) {
        const [, isType, spec] = m;
        if (spec.startsWith('./') || spec.startsWith('../')) {
          expect(path.resolve(path.dirname(f), spec).startsWith(path.resolve('src/core')), `${f} imports ${spec}`).toBe(true);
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
