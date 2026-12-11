/**
 * The engine, milestone 1: the layer text (AC-1), the samples (AC-2), the
 * tiling and its validator (AC-3), determinism (AC-4), the greedy tiler's
 * fixtures (AC-5, AC-6), the seams (AC-7) and the palette (AC-8).
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import limitsJson from '../src/core/limits.json';
import { LIMITS } from '../src/core/limits';
import { limitMessage, NO_CELLS, parseLayerText, serializeLayerText, type ParseResult } from '../src/core/layer-text';
import { cellAt, cellIndex, emptyModel, filledCount, formatCount, sameModel, sizeText, type Model } from '../src/core/model';
import { metrics } from '../src/core/metrics';
import { colour, COLOUR_CHARS, nearestColour, PALETTE } from '../src/core/palette';
import { KINDS, kindOf } from '../src/core/kinds';
import { brickText, sortBricks, tileGreedy, validateTiling, type Brick } from '../src/core/tiling';
import { toLDraw } from '../src/core/ldraw';
import { SAMPLES, sampleNamed } from '../src/samples';
import { brick, kindsOf, modelOf, randomModel, rng, sha256 } from './helpers';

const err = (r: ParseResult) => (r.ok ? null : r.error);
const model = (text: string): Model => {
  const r = parseLayerText(text);
  if (!r.ok) throw new Error(`${r.error.line}: ${r.error.message}`);
  return r.model;
};

describe('AC-1: the layer text', () => {
  it('reads W, D and H, the first row of a layer as the north row (y = D - 1)', () => {
    const m = model('layer 0\n1..\n...\n...\nlayer 1\n...\n...\n..2\n');
    expect([m.w, m.d, m.h]).toEqual([3, 3, 2]);
    // The mark at the start of the first row of 3 is the cell (0, 2, z).
    expect(cellAt(m, 0, 2, 0)).toBe(1);
    expect(cellAt(m, 0, 0, 0)).toBe(0);
    // The last row is y = 0.
    expect(cellAt(m, 2, 0, 1)).toBe(2);
    expect(filledCount(m)).toBe(2);
  });

  it('reads the section 4 example: 4 wide, 2 deep, 2 layers, 6 cells of colour 2 on layer 0', () => {
    const m = model('layer 0\n.22.\n2222\nlayer 1\n.22.\n....\n');
    expect(sizeText(m)).toBe('4 wide, 2 deep, 2 layers, 8 cells');
    let l0 = 0;
    for (let y = 0; y < 2; y += 1) for (let x = 0; x < 4; x += 1) l0 += cellAt(m, x, y, 0) === 2 ? 1 : 0;
    expect(l0).toBe(6);
    // On layer 0 the north row has two cells, the south row four.
    expect([0, 1, 2, 3].map((x) => cellAt(m, x, 1, 0))).toEqual([0, 2, 2, 0]);
    expect([0, 1, 2, 3].map((x) => cellAt(m, x, 0, 0))).toEqual([2, 2, 2, 2]);
  });

  it('reads all 16 colours, ignores # lines, blank lines, spaces at the ends, CR LF and a "Layer" in capitals', () => {
    const m = model(`# a comment\r\n\r\n  Layer 0  \r\n${COLOUR_CHARS}\r\n# another\r\n`);
    expect(Array.from(m.cells)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });

  it('parse(serialize(m)) equals m for 200 random models', () => {
    const r = rng(1);
    for (let i = 0; i < 200; i += 1) {
      const m = randomModel(r, { w: 20, d: 20, h: 8 });
      const back = parseLayerText(serializeLayerText(m));
      expect(back.ok).toBe(true);
      if (back.ok) expect(sameModel(back.model, m), `model ${i}`).toBe(true);
    }
  });

  it('refuses each bad input with its line number and a plain sentence, never a throw', () => {
    const cases: [string, number, string][] = [
      // A ragged row.
      ['layer 0\n111\n11\n', 3, 'This row has 2 cells, but the first row has 3. Every row must be the same length.'],
      // An unknown character.
      ['layer 0\n1x1\n', 2, '"x" is not a colour. Use . for an empty cell, and 1 to 9 or a to g for a colour.'],
      ['layer 0\n1h\n', 2, '"h" is not a colour. Use . for an empty cell, and 1 to 9 or a to g for a colour.'],
      ['layer 0\n1 1\n', 2, '" " is not a colour. Use . for an empty cell, and 1 to 9 or a to g for a colour.'],
      // A layer number out of order, and one missing.
      ['layer 0\n1\nlayer 2\n1\n', 3, 'Expected "layer 1" here, found "layer 2". Layers are numbered 0, 1, 2 and so on, with none missing.'],
      ['layer 1\n1\n', 1, 'Expected "layer 0" here, found "layer 1". Layers are numbered 0, 1, 2 and so on, with none missing.'],
      ['layer 0\n1\nlayer 0\n1\n', 3, 'Expected "layer 1" here, found "layer 0". Layers are numbered 0, 1, 2 and so on, with none missing.'],
      ['layer 0\n1\nlayer one\n1\n', 3, 'Expected "layer 1" here, found "layer one". Layers are numbered 0, 1, 2 and so on, with none missing.'],
      // Rows before any layer line, and a layer with no rows.
      ['11\nlayer 0\n11\n', 1, 'The first line must be "layer 0".'],
      ['layer 0\n1\nlayer 1\n', 3, 'Layer 1 has no rows.'],
      // A layer with a different number of rows.
      ['layer 0\n1\n1\nlayer 1\n1\n', 4, 'Layer 1 has 1 row, but layer 0 has 2. Every layer must have the same number of rows.'],
      ['layer 0\n1\nlayer 1\n1\n1\n1\n', 3, 'Layer 1 has 3 rows, but layer 0 has 1. Every layer must have the same number of rows.'],
      // No filled cell.
      ['layer 0\n...\n...\n', 1, NO_CELLS],
      ['', 1, NO_CELLS],
      ['# only a comment\n', 1, NO_CELLS],
    ];
    for (const [text, line, message] of cases) {
      let r: ParseResult | undefined;
      expect(() => (r = parseLayerText(text)), text).not.toThrow();
      expect(err(r!), JSON.stringify(text)).toEqual({ line, message });
    }
    expect(NO_CELLS).toBe('No cells are filled.');
  });

  it('refuses a side over 48 cells and more than 8,000 filled cells, with the numbers read from limits.json', () => {
    expect(limitsJson).toMatchObject({ maxSide: 48, maxCells: 8000 });
    expect(LIMITS.maxSide).toBe(limitsJson.maxSide);
    const row = (n: number, ch = '1') => ch.repeat(n);
    // 49 wide: the first row says so.
    expect(err(parseLayerText(`layer 0\n${row(49)}\n`))).toEqual({ line: 2, message: 'This model is 49 wide. The most is 48.' });
    expect(parseLayerText(`layer 0\n${row(48)}\n`).ok).toBe(true);
    // 50 deep: the 49th row of layer 0 says so, with the whole count.
    const deep = `layer 0\n${Array.from({ length: 50 }, () => '1').join('\n')}\n`;
    expect(err(parseLayerText(deep))).toEqual({ line: 50, message: 'This model is 50 deep. The most is 48.' });
    // 49 layers: the 49th layer line says so.
    const tall = Array.from({ length: 49 }, (_, z) => `layer ${z}\n1`).join('\n');
    expect(err(parseLayerText(tall))).toEqual({ line: 97, message: 'This model has 49 layers. The most is 48.' });
    expect(parseLayerText(Array.from({ length: 48 }, (_, z) => `layer ${z}\n1`).join('\n')).ok).toBe(true);
    // 8,001 filled cells (48 x 48 x 4 = 9,216 cells, filled in full): the line where the count passes 8,000, the whole count in the sentence.
    const layer = Array.from({ length: 48 }, () => row(48)).join('\n');
    const many = Array.from({ length: 4 }, (_, z) => `layer ${z}\n${layer}`).join('\n');
    const e = err(parseLayerText(many));
    expect(e?.message).toBe('This model has 9,216 filled cells. The most is 8,000.');
    // 8,000 / 48 = 166.67 rows: the 167th full row, on layer 3 (lines 1 + 49 + 49 + 49 + 1 + 20 = 169).
    expect(e?.line).toBe(3 * 49 + 1 + (167 - 3 * 48));
    // Exactly 8,000 is allowed.
    const full = parseLayerText(Array.from({ length: 5 }, (_, z) => `layer ${z}\n${Array.from({ length: 40 }, () => row(40)).join('\n')}`).join('\n'));
    expect(full.ok && filledCount(full.model)).toBe(8000);
  });

  it('takes its limits from the limits object, so a tuned limits.json changes the check', () => {
    const small = { ...LIMITS, maxSide: 3, maxCells: 4 };
    expect(err(parseLayerText('layer 0\n1111\n', small))).toEqual({ line: 2, message: 'This model is 4 wide. The most is 3.' });
    expect(err(parseLayerText('layer 0\n111\n111\n', small))).toEqual({ line: 3, message: 'This model has 6 filled cells. The most is 4.' });
    expect(limitMessage('cells', 9200)).toBe('This model has 9,200 filled cells. The most is 8,000.');
    expect(limitMessage('deep', 52)).toBe('This model is 52 deep. The most is 48.');
  });

  it('is linear: a 1 MB comment and a 1 MB bad row are answered at once, without a throw', () => {
    expect(err(parseLayerText(`# ${'x'.repeat(1_000_000)}\nlayer 0\n1\n`))).toBeNull();
    expect(err(parseLayerText(`layer 0\n${'1'.repeat(1_000_000)}\n`))?.message).toBe('This model is 1,000,000 wide. The most is 48.');
  });

  it('formats counts and sizes for people', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1000)).toBe('1,000');
    expect(formatCount(1234567)).toBe('1,234,567');
    expect(sizeText(model('layer 0\n1\n'))).toBe('1 wide, 1 deep, 1 layer, 1 cell');
    expect(cellAt(model('layer 0\n1\n'), 5, 0, 0)).toBe(0);
  });
});

describe('AC-2: the samples', () => {
  const NAMES = ['Pyramid', 'Arch', 'Mushroom', 'Tower with a window', 'Floating bit', 'Letter F'];

  it('six files in src/samples, each in layer text, each listed with a name and a one-line description', () => {
    const files = fs.readdirSync('src/samples').filter((f) => f.endsWith('.txt')).sort();
    expect(files).toHaveLength(6);
    expect(SAMPLES.map((s) => `${s.id}.txt`).sort()).toEqual(files);
    expect(SAMPLES.map((s) => s.name)).toEqual(NAMES);
    for (const s of SAMPLES) {
      expect(s.text).toBe(fs.readFileSync(path.join('src/samples', `${s.id}.txt`), 'utf8'));
      expect(s.description.length).toBeGreaterThan(10);
      expect(s.description).not.toMatch(/\n/);
    }
  });

  it('each is within the limits', () => {
    for (const s of SAMPLES) {
      const r = parseLayerText(s.text);
      expect(r.ok, s.name).toBe(true);
      if (!r.ok) continue;
      expect(Math.max(r.model.w, r.model.d, r.model.h)).toBeLessThanOrEqual(LIMITS.maxSide);
      expect(filledCount(r.model)).toBeLessThanOrEqual(LIMITS.maxCells);
    }
  });

  it('"Arch" is two pillars and a lintel two layers thick; "Mushroom" has two colours; "Floating bit" says it shows a fault', () => {
    const arch = model(sampleNamed('Arch')!.text);
    const layerCells = (m: Model, z: number) => {
      let n = 0;
      for (let y = 0; y < m.d; y += 1) for (let x = 0; x < m.w; x += 1) n += cellAt(m, x, y, z) ? 1 : 0;
      return n;
    };
    expect(layerCells(arch, arch.h - 1)).toBe(arch.w * arch.d);
    expect(layerCells(arch, arch.h - 2)).toBe(arch.w * arch.d);
    expect(layerCells(arch, 0)).toBeLessThan(arch.w * arch.d);
    const mush = model(sampleNamed('Mushroom')!.text);
    expect(new Set(Array.from(mush.cells).filter(Boolean)).size).toBe(2);
    expect(sampleNamed('Floating bit')!.description).toMatch(/fault/);
  });

  it('"Letter F" is found by name and is chiral: no mirror image of it equals it', () => {
    const f = model(sampleNamed('Letter F')!.text);
    const mirrorX = emptyModel(f.w, f.d, f.h);
    const mirrorY = emptyModel(f.w, f.d, f.h);
    for (let z = 0; z < f.h; z += 1)
      for (let y = 0; y < f.d; y += 1)
        for (let x = 0; x < f.w; x += 1) {
          mirrorX.cells[cellIndex(f, f.w - 1 - x, y, z)] = cellAt(f, x, y, z);
          mirrorY.cells[cellIndex(f, x, f.d - 1 - y, z)] = cellAt(f, x, y, z);
        }
    expect(sameModel(mirrorX, f)).toBe(false);
    expect(sameModel(mirrorY, f)).toBe(false);
    // The tower stands at the end of the F's top bar (the north row's east end) and reaches the top layer.
    expect(cellAt(f, f.w - 1, f.d - 1, f.h - 1)).not.toBe(0);
    expect(sampleNamed('No such sample')).toBeUndefined();
  });
});

describe('AC-3: tilings and validateTiling', () => {
  const two = modelOf([['12', '11']]); // north row "12", south row "11"

  it('accepts a tiling and refuses a gap, an overlap, a second colour in a brick, an unknown kind and a brick over two layers, each with the reason', () => {
    const m = modelOf([['1111']]);
    expect(validateTiling(m, [brick(0, 0, 0, 4, 1)])).toEqual({ ok: true });
    expect(validateTiling(m, [brick(0, 0, 0, 2, 1), brick(2, 0, 0, 2, 1)])).toEqual({ ok: true });
    // A gap.
    expect(validateTiling(m, [brick(0, 0, 0, 3, 1)])).toEqual({ ok: false, reason: 'The filled cell (3, 0, 0) has no brick.' });
    // An overlap.
    expect(validateTiling(m, [brick(0, 0, 0, 3, 1), brick(2, 0, 0, 2, 1)])).toEqual({ ok: false, reason: 'The bricks at (0, 0, 0) and (2, 0, 0) overlap at (2, 0, 0).' });
    // A second colour in a brick.
    expect(validateTiling(two, [brick(0, 1, 0, 2, 1), brick(0, 0, 0, 2, 1)])).toEqual({ ok: false, reason: 'The brick at (0, 1, 0) covers cells of two colours.' });
    // A brick of the wrong colour.
    expect(validateTiling(m, [brick(0, 0, 0, 4, 1, 3)])).toEqual({ ok: false, reason: 'The brick at (0, 0, 0) is not the colour of its cells.' });
    // An unknown kind: 1x5.
    const five = modelOf([['11111']]);
    expect(validateTiling(five, [brick(0, 0, 0, 5, 1)])).toEqual({ ok: false, reason: 'The brick at (0, 0, 0) is 5 by 1, which is not one of the eleven kinds.' });
    // A brick over two layers.
    const tall = modelOf([['1'], ['1']]);
    expect(validateTiling(tall, [{ ...brick(0, 0, 0, 1, 1), h: 2 }])).toEqual({ ok: false, reason: 'The brick at (0, 0, 0) spans 2 layers; a brick lies in one layer.' });
    expect(validateTiling(tall, [{ ...brick(0, 0, 0, 1, 1), h: 1 }, brick(0, 0, 1, 1, 1)])).toEqual({ ok: true });
  });

  it('refuses an empty cell, a brick outside the grid, a colour outside the palette and a value that is not a whole number', () => {
    const m = modelOf([['1.']]);
    expect(validateTiling(m, [brick(0, 0, 0, 2, 1)])).toEqual({ ok: false, reason: 'The brick at (0, 0, 0) covers the empty cell (1, 0, 0).' });
    expect(validateTiling(m, [brick(1, 0, 0, 2, 1)])).toEqual({ ok: false, reason: 'The brick at (1, 0, 0) reaches outside the model.' });
    expect(validateTiling(m, [brick(0, 0, 1, 1, 1)])).toEqual({ ok: false, reason: 'The brick at (0, 0, 1) reaches outside the model.' });
    expect(validateTiling(m, [brick(-1, 0, 0, 1, 1)])).toEqual({ ok: false, reason: 'The brick at (-1, 0, 0) reaches outside the model.' });
    expect(validateTiling(m, [brick(0, 0, 0, 1, 1, 17)])).toEqual({ ok: false, reason: 'The brick at (0, 0, 0) has colour 17, which is not in the palette.' });
    expect(validateTiling(m, [brick(0.5, 0, 0, 1, 1)])).toEqual({ ok: false, reason: 'Brick 1 has a value that is not a whole number.' });
    expect(validateTiling(m, [{ x: 0, y: 0, z: 0, w: 1, d: 1, c: '1' as unknown as number }])).toEqual({ ok: false, reason: 'Brick 1 has a value that is not a whole number.' });
    // A gap in a higher layer is reported with its coordinates.
    const m2 = modelOf([['1'], ['1']]);
    expect(validateTiling(m2, [brick(0, 0, 0, 1, 1)])).toEqual({ ok: false, reason: 'The filled cell (0, 0, 1) has no brick.' });
  });

  it('tileGreedy gives a valid tiling on 300 random models (up to 12 x 12 x 6, 1 to 4 colours, sparse and dense) and on the six samples', () => {
    const r = rng(3);
    for (let i = 0; i < 300; i += 1) {
      const m = randomModel(r);
      const bricks = tileGreedy(m);
      expect(validateTiling(m, bricks), `model ${i}`).toEqual({ ok: true });
    }
    for (const s of SAMPLES) expect(validateTiling(model(s.text), tileGreedy(model(s.text))), s.name).toEqual({ ok: true });
  });
});

/** Every identifier, property and operator `src/core/` must not use (AC-4), found with the TypeScript parser. */
export function scanCore(source: string, fileName = 'x.ts'): string[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ES2022, true);
  const found: string[] = [];
  const BANNED_GLOBALS = new Set(['Date', 'performance', 'document', 'window', 'globalThis', 'self', 'navigator', 'crypto', 'process', 'require', 'Buffer', 'localStorage']);
  const BANNED_MATH = new Set(['random', 'exp', 'log', 'pow', 'sin', 'cos', 'sqrt']);
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && BANNED_GLOBALS.has(n.text)) {
      // A property name (x.Date) or a declaration's own name is not the global.
      const p = n.parent;
      const isPropName = p && ((ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n));
      if (!isPropName) found.push(n.text);
    }
    if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'Math' && BANNED_MATH.has(n.name.text)) found.push(`Math.${n.name.text}`);
    if (ts.isElementAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'Math') {
      const arg = n.argumentExpression;
      if (ts.isStringLiteralLike(arg) && BANNED_MATH.has(arg.text)) found.push(`Math['${arg.text}']`);
      else if (!ts.isStringLiteralLike(arg)) found.push('Math[...]');
    }
    if (ts.isBinaryExpression(n) && (n.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken || n.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskEqualsToken)) {
      found.push(n.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken ? '**' : '**=');
    }
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      const spec = n.moduleSpecifier.text;
      if (!spec.startsWith('./')) found.push(`import ${spec}`);
    }
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) found.push('import()');
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

describe('AC-4: the same result every time, from integer code', () => {
  it('tileGreedy twice gives byte-identical bricks (SHA-256 of the canonical brick text) for 20 fixed models', () => {
    const r = rng(20);
    const fixed = [...SAMPLES.map((s) => model(s.text)), ...Array.from({ length: 14 }, () => randomModel(r))];
    expect(fixed).toHaveLength(20);
    for (const m of fixed) {
      const a = sha256(brickText(tileGreedy(m)));
      const b = sha256(brickText(tileGreedy(m)));
      expect(a).toBe(b);
    }
    // The canonical text sorts by layer, then y, then x, and joins with ';'.
    expect(brickText([brick(1, 0, 1, 1, 1, 2), brick(0, 1, 0, 2, 1), brick(0, 0, 0, 1, 1)])).toBe('0,0,0,1,1,1;0,1,0,2,1,1;1,0,1,1,1,2');
  });

  it('no file under src/core uses Math.random, Date, performance, a transcendental Math function, ** or **=, or imports from outside', () => {
    const dir = 'src/core';
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const f of files) expect(scanCore(fs.readFileSync(path.join(dir, f), 'utf8'), f), f).toEqual([]);
  });

  it("the scan's own test: comments and strings pass, code fails", () => {
    expect(scanCore('/** doc */\nconst a = 1; // Math.random() is not used here\nconst s = "Math.random and Date and a ** b";')).toEqual([]);
    expect(scanCore('const c = 2 ** 3;')).toEqual(['**']);
    expect(scanCore('let c = 2; c **= 3;')).toEqual(['**=']);
    expect(scanCore('const r = Math.random();')).toEqual(['Math.random']);
    expect(scanCore("const r = Math['random']();")).toEqual(["Math['random']"]);
    expect(scanCore('const k = "random"; const r = Math[k]();')).toEqual(['Math[...]']);
    expect(scanCore('const t = Date.now();')).toEqual(['Date']);
    expect(scanCore('const t = performance.now();')).toEqual(['performance']);
    expect(scanCore('const e = Math.exp(1) + Math.log(2) + Math.pow(2, 3) + Math.sin(0) + Math.cos(0) + Math.sqrt(4);')).toEqual(['Math.exp', 'Math.log', 'Math.pow', 'Math.sin', 'Math.cos', 'Math.sqrt']);
    expect(scanCore("import fs from 'node:fs';")).toEqual(['import node:fs']);
    expect(scanCore('const d = document.body;')).toEqual(['document']);
    expect(scanCore('const o = { Date: 1 }; const v = o.Date; const f = Math.floor(1.5);')).toEqual([]);
  });

  it('every number tileGreedy and metrics return, and every position toLDraw writes, is a safe integer (300 random models)', () => {
    const r = rng(3);
    for (let i = 0; i < 300; i += 1) {
      const m = randomModel(r);
      const bricks = tileGreedy(m);
      for (const b of bricks) for (const v of [b.x, b.y, b.z, b.w, b.d, b.c]) expect(Number.isSafeInteger(v)).toBe(true);
      const mt = metrics(bricks);
      for (const v of [mt.brickCount, mt.seams, mt.alignedSeams, ...mt.partCount.flatMap((p) => [p.colour, p.count])]) expect(Number.isSafeInteger(v)).toBe(true);
      for (const line of toLDraw(bricks, 'x').split('\r\n').filter((l) => l.startsWith('1 '))) {
        const nums = line.split(' ').slice(1, 14).map(Number);
        for (const v of nums) expect(Number.isSafeInteger(v), line).toBe(true);
      }
    }
  });
});

describe('AC-5 and AC-6: the greedy tiler on hand-made models', () => {
  it('gives the expected kinds', () => {
    const cases: [string, string[][], string[]][] = [
      ['a row of 8', [['11111111']], ['1x8']],
      ['a row of 5', [['11111']], ['1x1', '1x4']],
      ['a 2 x 2 layer', [['11', '11']], ['2x2']],
      ['a 2 x 3 layer', [['111', '111']], ['2x3']],
      ['a 3 x 2 layer (3 deep)', [['11', '11', '11']], ['2x3']],
      ['a 3 x 3 layer', [['111', '111', '111']], ['1x3', '2x3']],
      ['a row of 4 in two colours', [['1122']], ['1x2', '1x2']],
      ['a two-colour checkerboard of 4 x 4', [['1212', '2121', '1212', '2121']], Array(16).fill('1x1')],
      ['a single cell 4 layers high', [['1'], ['1'], ['1'], ['1']], ['1x1', '1x1', '1x1', '1x1']],
    ];
    for (const [name, layers, kinds] of cases) expect(kindsOf(tileGreedy(modelOf(layers))), name).toEqual([...kinds].sort());
  });

  it('a 3 x 3 layer: the 2x3 runs along x on an even layer (the preferred orientation), the 1x3 is the north row', () => {
    expect(tileGreedy(modelOf([['111', '111', '111']]))).toEqual([brick(0, 0, 0, 3, 2), brick(0, 2, 0, 3, 1)]);
    // On an odd layer the far corner comes first and the long side runs along y.
    const odd = tileGreedy(modelOf([['...', '...', '...'], ['111', '111', '111']]));
    expect(odd).toEqual([brick(0, 0, 1, 1, 3), brick(1, 0, 1, 2, 3)]);
  });

  it('AC-6: a wall of 10 x 1 x 4 is a 1x8 and a 1x2 a layer, seams at 8 on even layers and at 2 on odd ones, no stacked seam', () => {
    const wall = modelOf(Array.from({ length: 4 }, () => ['1111111111']));
    const bricks = tileGreedy(wall);
    for (let z = 0; z < 4; z += 1) {
      const layer = bricks.filter((b) => b.z === z);
      expect(kindsOf(layer)).toEqual(['1x2', '1x8']);
      const seam = z % 2 === 0 ? 8 : 2;
      expect(layer.map((b) => b.x).sort((a, b) => a - b)).toEqual([0, seam]);
    }
    expect(metrics(bricks).alignedSeams).toBe(0);
  });

  it('a cube of 6 x 6 x 6 is three 2x6 a layer, along x on even layers and along y on odd ones (AC-48 starts from it)', () => {
    const cube = modelOf(Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => '111111')));
    const bricks = tileGreedy(cube);
    expect(bricks).toHaveLength(18);
    for (const b of bricks) expect(b.z % 2 === 0 ? [b.w, b.d] : [b.d, b.w]).toEqual([6, 2]);
    expect(metrics(bricks).alignedSeams).toBe(0);
  });
});

describe('AC-7: metrics', () => {
  const wall = (...layers: number[][]): Brick[] =>
    layers.flatMap((lengths, z) => {
      let x = 0;
      return lengths.map((n) => {
        const b = brick(x, 0, z, n, 1);
        x += n;
        return b;
      });
    });

  it('a wall of 12 x 1 x 2 tiled 4,4,4 in both layers has 4 seams and 2 stacked', () => {
    expect(metrics(wall([4, 4, 4], [4, 4, 4]))).toMatchObject({ seams: 4, alignedSeams: 2, brickCount: 6 });
  });
  it('tiled 4,4,4 and 2,4,4,2 it has 5 seams and none stacked', () => {
    expect(metrics(wall([4, 4, 4], [2, 4, 4, 2]))).toMatchObject({ seams: 5, alignedSeams: 0, brickCount: 7 });
  });
  it('two 1x1 side by side with nothing above: 1 seam, none stacked; two 1x2 along their long sides: 2 seams', () => {
    expect(metrics([brick(0, 0, 0, 1, 1), brick(1, 0, 0, 1, 1)])).toMatchObject({ seams: 1, alignedSeams: 0 });
    expect(metrics([brick(0, 0, 0, 2, 1), brick(0, 1, 0, 2, 1)])).toMatchObject({ seams: 2, alignedSeams: 0 });
    // Two cells that do not touch make no seam; a single brick has none.
    expect(metrics([brick(0, 0, 0, 1, 1), brick(2, 0, 0, 1, 1)])).toMatchObject({ seams: 0 });
    expect(metrics([brick(0, 0, 0, 2, 4)])).toMatchObject({ seams: 0, alignedSeams: 0, brickCount: 1 });
  });
  it('a two-colour layer has a seam at the colour border', () => {
    const m = modelOf([['1122']]);
    const bricks = tileGreedy(m);
    expect(metrics(bricks).seams).toBe(1);
  });
  it('a stacked seam needs the same edge in the layer directly above, along y as well as x', () => {
    // Two 1x2 along x side by side (edges between y = 0 and y = 1), the same above: 2 seams a layer, 2 stacked.
    const ys = [brick(0, 0, 0, 2, 1), brick(0, 1, 0, 2, 1), brick(0, 0, 1, 2, 1), brick(0, 1, 1, 2, 1)];
    expect(metrics(ys)).toMatchObject({ seams: 4, alignedSeams: 2 });
    // Two layers apart is not stacked.
    const gap = [brick(0, 0, 0, 1, 1), brick(1, 0, 0, 1, 1), brick(0, 0, 2, 1, 1), brick(1, 0, 2, 1, 1)];
    expect(metrics(gap)).toMatchObject({ seams: 2, alignedSeams: 0 });
  });
  it('partCount groups bricks by kind and colour, and its counts add up to brickCount', () => {
    const bricks = [brick(0, 0, 0, 4, 2, 5), brick(0, 2, 0, 2, 4, 5), brick(4, 0, 0, 1, 1, 2), brick(4, 1, 0, 1, 1, 5), brick(5, 0, 0, 1, 1, 5)];
    const m = metrics(bricks);
    expect(m.partCount).toEqual([
      { kind: '2x4', colour: 5, count: 2 },
      // 1x1: white (code 15) after red (code 4).
      { kind: '1x1', colour: 5, count: 2 },
      { kind: '1x1', colour: 2, count: 1 },
    ]);
    expect(m.partCount.reduce((n, p) => n + p.count, 0)).toBe(m.brickCount);
    expect(() => metrics([brick(0, 0, 0, 5, 1)])).toThrow(/Not a brick kind/);
    expect(metrics([])).toEqual({ brickCount: 0, seams: 0, alignedSeams: 0, partCount: [] });
  });
});

describe('AC-8: the palette', () => {
  it('has 16 entries, each with a name, an LDraw code and a hex colour, all codes and hex values distinct', () => {
    expect(PALETTE).toHaveLength(16);
    for (const p of PALETTE) {
      expect(p.name.length).toBeGreaterThan(2);
      expect(Number.isInteger(p.code)).toBe(true);
      expect(p.hex).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(new Set(PALETTE.map((p) => p.code)).size).toBe(16);
    expect(new Set(PALETTE.map((p) => p.hex)).size).toBe(16);
    expect(PALETTE.map((p) => p.char).join('')).toBe(COLOUR_CHARS);
  });

  it("has the spec's names and LDraw codes, checked against LDConfig.ldr (build/DECISIONS.md, D-3)", () => {
    expect(PALETTE.map((p) => [p.name, p.code])).toEqual([
      ['Black', 0], ['White', 15], ['Light Bluish Gray', 71], ['Dark Bluish Gray', 72], ['Red', 4], ['Dark Red', 320], ['Orange', 25], ['Yellow', 14],
      ['Tan', 19], ['Reddish Brown', 70], ['Green', 2], ['Dark Green', 288], ['Lime', 27], ['Blue', 1], ['Dark Blue', 272], ['Magenta', 26],
    ]);
  });

  it('nearestColour: each entry maps to itself, the smallest squared RGB distance wins, a tie goes to the lower index', () => {
    for (const p of PALETTE) {
      const n = parseInt(p.hex.slice(1), 16);
      expect(nearestColour((n >> 16) & 255, (n >> 8) & 255, n & 255)).toBe(p);
    }
    expect(nearestColour(250, 250, 250).name).toBe('White');
    expect(nearestColour(10, 20, 30).name).toBe('Black');
    expect(nearestColour(200, 0, 0).name).toBe('Red');
    // Ties, found by a search near each pair's midpoint (scratch search, 94 such points): Black (1) and Reddish
    // Brown (10) are both 2,409 away from (60, 46, 29), and no other entry is as near; Black and Dark Green (12) from (10, 52, 39).
    const rgb = PALETTE.map((p) => [1, 3, 5].map((i) => parseInt(p.hex.slice(i, i + 2), 16)));
    const d2 = (a: number[], b: number[]) => a.reduce((s, v, i) => s + (v - b[i]) * (v - b[i]), 0);
    for (const [lo, hi, point] of [[1, 10, [60, 46, 29]], [1, 12, [10, 52, 39]]] as const) {
      expect(d2([...point], rgb[lo - 1])).toBe(d2([...point], rgb[hi - 1]));
      expect(rgb.every((c, k) => k === lo - 1 || k === hi - 1 || d2([...point], c) > d2([...point], rgb[lo - 1]))).toBe(true);
      expect(nearestColour(point[0], point[1], point[2]).index).toBe(lo);
    }
    expect(colour(1).name).toBe('Black');
    expect(() => colour(0)).toThrow(RangeError);
    expect(() => colour(17)).toThrow(RangeError);
  });

  it('the kinds: eleven, with the LDraw part numbers checked against the parts library (D-3)', () => {
    expect(KINDS.map((k) => `${k.name} ${k.part} ${k.description}`)).toEqual([
      '1x1 3005 Brick 1 x 1', '1x2 3004 Brick 1 x 2', '1x3 3622 Brick 1 x 3', '1x4 3010 Brick 1 x 4', '1x6 3009 Brick 1 x 6', '1x8 3008 Brick 1 x 8',
      '2x2 3003 Brick 2 x 2', '2x3 3002 Brick 2 x 3', '2x4 3001 Brick 2 x 4', '2x6 2456 Brick 2 x 6', '2x8 3007 Brick 2 x 8',
    ]);
    expect(kindOf(4, 2)?.name).toBe('2x4');
    expect(kindOf(2, 4)?.name).toBe('2x4');
    expect(kindOf(5, 1)).toBeUndefined();
    expect(kindOf(3, 3)).toBeUndefined();
    expect(sortBricks([brick(1, 0, 0, 1, 1), brick(0, 0, 0, 1, 1)])[0].x).toBe(0);
  });
});
