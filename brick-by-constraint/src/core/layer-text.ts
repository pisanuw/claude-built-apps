/**
 * The layer text (SPEC section 4, "Layer text"): the form people paste and the
 * tests use. `layer 0` starts the bottom layer; its rows follow, the first row
 * the north row (y = D - 1) and the last y = 0, so the text reads as the layer
 * seen from above, x growing to the right. `.` is empty, `1` to `9` and `a` to
 * `g` are the colours 1 to 16. Lines starting with `#` and blank lines are
 * ignored; spaces at either end of a line are ignored.
 *
 * `parseLayerText` never throws: it returns the model or the first error in
 * the text's order, with its line number and a plain sentence (AC-1). It reads
 * the text once to count, then once to check, so it is linear in the text.
 */
import { LIMITS, type Limits } from './limits';
import { COLOUR_CHARS } from './palette';
import { cellIndex, emptyModel, formatCount, type Model } from './model';

export interface ParseError {
  /** 1-based line of the text the sentence is about. */
  readonly line: number;
  readonly message: string;
}

export type ParseResult = { readonly ok: true; readonly model: Model } | { readonly ok: false; readonly error: ParseError };

export type LimitKind = 'wide' | 'deep' | 'layers' | 'cells';
/** The limits a file meets before its model is made (AC-24, AC-25, AC-31). */
export type FileLimitKind = 'file' | 'picture' | 'voxSide' | 'voxVoxels';

/** The first sentence about a model over a limit: "This model has 9,200 filled cells." */
export function limitFact(kind: LimitKind, value: number): string {
  switch (kind) {
    case 'wide':
      return `This model is ${formatCount(value)} wide.`;
    case 'deep':
      return `This model is ${formatCount(value)} deep.`;
    case 'layers':
      return `This model has ${formatCount(value)} layers.`;
    case 'cells':
      return `This model has ${formatCount(value)} filled cells.`;
  }
}

/** Megabytes, as people say them: 2,097,152 bytes is "2 MB". */
function megabytes(bytes: number): string {
  const mb = bytes / 1048576;
  return Number.isInteger(mb) ? formatCount(mb) : String(Math.round(mb * 10) / 10);
}

/**
 * The one sentence for a model or a file over a limit (AC-1, AC-31): every
 * way in (layer text, a `.vox` file, a picture, the draw editor) uses it, so
 * they all say the same words, naming the limit and its number: "This model
 * has 9,200 filled cells. The most is 8,000."
 */
export function limitMessage(kind: LimitKind | FileLimitKind, value: number, limits: Limits = LIMITS): string {
  switch (kind) {
    case 'wide':
    case 'deep':
    case 'layers':
      return `${limitFact(kind, value)} The most is ${formatCount(limits.maxSide)}.`;
    case 'cells':
      return `${limitFact(kind, value)} The most is ${formatCount(limits.maxCells)}.`;
    case 'file':
      return `The file is larger than ${megabytes(limits.maxFileBytes)} MB.`;
    case 'picture':
      return `This picture is ${formatCount(value)} pixels on its longer side. The most is ${formatCount(limits.maxPictureSide)}.`;
    case 'voxSide':
      return `This model is too large to scale down. It is ${formatCount(value)} on its longest side, and the most is ${formatCount(limits.maxVoxSide)}.`;
    case 'voxVoxels':
      return `This model is too large to scale down. It has ${formatCount(value)} voxels, and the most is ${formatCount(limits.maxVoxVoxels)}.`;
  }
}

/** The note for a model that was scaled down to fit (AC-23): "This model is 96 wide. It was scaled down by 2 to fit." */
export function scaledNote(kind: LimitKind, value: number, k: number): string {
  return `${limitFact(kind, value)} It was scaled down by ${formatCount(k)} to fit.`;
}

export const NO_CELLS = 'No cells are filled.';

interface Header {
  readonly kind: 'layer';
  readonly line: number;
  readonly label: string;
}
interface Row {
  readonly kind: 'row';
  readonly line: number;
  readonly text: string;
}

const LAYER_LINE = /^layer\s+(\S+)$/i;

function value(ch: string): number {
  if (ch === '.') return 0;
  const i = COLOUR_CHARS.indexOf(ch);
  return i < 0 ? -1 : i + 1;
}

function fail(line: number, message: string): ParseResult {
  return { ok: false, error: { line, message } };
}

/** Reads a layer text into a model, or the first error with its line number. */
export function parseLayerText(text: string, limits: Limits = LIMITS): ParseResult {
  // Pass 1: the significant lines, and the totals the limit sentences name.
  const items: (Header | Row)[] = [];
  const lines = text.split(/\r\n|\n|\r/);
  let layers = 0;
  let filled = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (t === '' || t.startsWith('#')) continue;
    const m = LAYER_LINE.exec(t);
    if (m) {
      items.push({ kind: 'layer', line: i + 1, label: m[1] });
      layers += 1;
    } else {
      items.push({ kind: 'row', line: i + 1, text: t });
      for (const ch of t) if (value(ch) > 0) filled += 1;
    }
  }
  if (items.length === 0) return fail(1, NO_CELLS);
  if (items[0].kind !== 'layer') return fail(items[0].line, 'The first line must be "layer 0".');

  // Pass 2: check in the text's order.
  let width = -1;
  let depth = -1;
  let z = -1;
  let rowsInLayer = 0;
  let header: Header = items[0];
  let count = 0;
  const closeLayer = (): ParseResult | null => {
    if (rowsInLayer === 0) return fail(header.line, `Layer ${z} has no rows.`);
    if (z === 0) depth = rowsInLayer;
    else if (rowsInLayer !== depth) return fail(header.line, `Layer ${z} has ${rowsInLayer} ${rowsInLayer === 1 ? 'row' : 'rows'}, but layer 0 has ${depth}. Every layer must have the same number of rows.`);
    return null;
  };
  for (const item of items) {
    if (item.kind === 'layer') {
      if (z >= 0) {
        const bad = closeLayer();
        if (bad) return bad;
      }
      z += 1;
      if (!/^\d+$/.test(item.label) || Number(item.label) !== z) {
        return fail(item.line, `Expected "layer ${z}" here, found "layer ${item.label}". Layers are numbered 0, 1, 2 and so on, with none missing.`);
      }
      if (z >= limits.maxSide) return fail(item.line, limitMessage('layers', layers, limits));
      header = item;
      rowsInLayer = 0;
      continue;
    }
    const row = item.text;
    for (const ch of row) {
      if (value(ch) < 0) return fail(item.line, `"${ch}" is not a colour. Use . for an empty cell, and 1 to 9 or a to g for a colour.`);
    }
    if (width < 0) {
      width = row.length;
      if (width > limits.maxSide) return fail(item.line, limitMessage('wide', width, limits));
    } else if (row.length !== width) {
      return fail(item.line, `This row has ${row.length} ${row.length === 1 ? 'cell' : 'cells'}, but the first row has ${width}. Every row must be the same length.`);
    }
    rowsInLayer += 1;
    if (z === 0 && rowsInLayer > limits.maxSide) {
      let d = 0;
      for (const it of items) {
        if (it.kind === 'layer' && it !== items[0]) break;
        if (it.kind === 'row') d += 1;
      }
      return fail(item.line, limitMessage('deep', d, limits));
    }
    for (const ch of row) {
      if (ch === '.') continue;
      count += 1;
      if (count > limits.maxCells) return fail(item.line, limitMessage('cells', filled, limits));
    }
  }
  const bad = closeLayer();
  if (bad) return bad;
  if (count === 0) return fail(items[0].line, NO_CELLS);

  // Pass 3: fill the grid. Row r of a layer is y = depth - 1 - r.
  const model = emptyModel(width, depth, z + 1);
  let layer = -1;
  let r = 0;
  for (const item of items) {
    if (item.kind === 'layer') {
      layer += 1;
      r = 0;
      continue;
    }
    const y = depth - 1 - r;
    for (let x = 0; x < width; x += 1) model.cells[cellIndex(model, x, y, layer)] = value(item.text[x]);
    r += 1;
  }
  return { ok: true, model };
}

/** The layer text of a model: `parseLayerText(serializeLayerText(m))` gives `m` back. */
export function serializeLayerText(m: Model): string {
  const out: string[] = [];
  for (let z = 0; z < m.h; z += 1) {
    out.push(`layer ${z}`);
    for (let y = m.d - 1; y >= 0; y -= 1) {
      let row = '';
      for (let x = 0; x < m.w; x += 1) {
        const c = m.cells[cellIndex(m, x, y, z)];
        row += c === 0 ? '.' : COLOUR_CHARS[c - 1];
      }
      out.push(row);
    }
  }
  return `${out.join('\n')}\n`;
}
