/**
 * The draw editor (AC-27): a canvas grid for one layer, seen from above with
 * north at the top, and the tools paint, erase and "fill layer"; a colour
 * list of the 16 colours by name; the size (width, depth, height, 1 to 48);
 * "Layer up" and "Layer down" (also `]` and `[`); and "Copy as layer text".
 * The grid works by pointer (mouse and touch: a press and a drag paint one
 * stroke) and by keyboard (arrow keys move a cursor, Space or Enter uses the
 * tool on it), and a polite live region says where the cursor is and what is
 * there: "Layer 2, x 3, y 4: red" or "empty". Layers, x and y are counted
 * from 1 on the page, as the layer view counts layers (D-10, D-27).
 *
 * The editor never holds the model: the page gives it the grid to show and
 * gets each edit back as a new model, which the page may refuse (a limit).
 */
import { cellAt, cellIndex, emptyModel, type Model } from '../core/model';
import { colour, PALETTE } from '../core/palette';
import { el } from './dom';
import { readThemeColours } from './layer-view';
import { isKey, keyIndex } from './keys';

export type Tool = 'paint' | 'erase' | 'fill';

export const TOOLS: readonly { readonly id: Tool; readonly name: string }[] = [
  { id: 'paint', name: 'Paint' },
  { id: 'erase', name: 'Erase' },
  { id: 'fill', name: 'Fill layer' },
];

/** A copy of the model with one cell set. */
export function setCell(m: Model, x: number, y: number, z: number, c: number): Model {
  const cells = m.cells.slice();
  cells[cellIndex(m, x, y, z)] = c;
  return { w: m.w, d: m.d, h: m.h, cells };
}

/**
 * The model after a tool is used on a cell: paint sets the colour (on a cell
 * that has that colour already, it empties it: Space toggles), erase empties
 * the cell, fill layer gives every cell of the layer the colour. With `stroke`
 * (a drag), paint never empties, so a drag over painted cells keeps them.
 */
export function applyTool(m: Model, tool: Tool, x: number, y: number, z: number, c: number, stroke = false): Model {
  if (tool === 'erase') return setCell(m, x, y, z, 0);
  if (tool === 'paint') return setCell(m, x, y, z, !stroke && cellAt(m, x, y, z) === c ? 0 : c);
  const cells = m.cells.slice();
  for (let yy = 0; yy < m.d; yy += 1) for (let xx = 0; xx < m.w; xx += 1) cells[cellIndex(m, xx, yy, z)] = c;
  return { w: m.w, d: m.d, h: m.h, cells };
}

/** The model in a new box: cells inside both stay where they are (from the south-west corner), the rest go. */
export function resizeModel(m: Model, w: number, d: number, h: number): Model {
  const out = emptyModel(w, d, h);
  for (let z = 0; z < Math.min(h, m.h); z += 1)
    for (let y = 0; y < Math.min(d, m.d); y += 1) for (let x = 0; x < Math.min(w, m.w); x += 1) out.cells[cellIndex(out, x, y, z)] = m.cells[cellIndex(m, x, y, z)];
  return out;
}

/** "Layer 2, x 3, y 4: red" (0-based cell in, counted from 1 out). */
export function cellText(m: Model, x: number, y: number, z: number): string {
  const c = cellAt(m, x, y, z);
  return `Layer ${z + 1}, x ${x + 1}, y ${y + 1}: ${c === 0 ? 'empty' : colour(c).name.toLowerCase()}`;
}

export interface EditorOptions {
  /**
   * An edit: the model after it, and whether it continues the stroke before
   * it (a drag). Returns false when the page refused it.
   */
  readonly onEdit: (next: Model, continues: boolean) => boolean;
  /** A new size for the model (width, depth, height). */
  readonly onResize: (w: number, d: number, h: number) => void;
  /** "Copy as layer text". */
  readonly onCopy: () => void;
  /** The width the grid may take, in CSS pixels; default the container's. */
  readonly maxWidth?: number;
}

export interface EditorHandle {
  readonly element: HTMLElement;
  /** Shows this grid (the model, or an empty grid of the drawing size). */
  show(grid: Model): void;
  layer(): number;
  setLayer(z: number): void;
  cursor(): { x: number; y: number };
  tool(): Tool;
  setTool(t: Tool): void;
  colour(): number;
  /** Says something in the editor's live region. */
  say(text: string): void;
  destroy(): void;
}

export const DRAW_SIZE = { w: 8, d: 8, h: 4 } as const;

export function mountEditor(opts: EditorOptions): EditorHandle {
  const doc = document;
  let grid: Model = emptyModel(DRAW_SIZE.w, DRAW_SIZE.d, DRAW_SIZE.h);
  let layer = 0;
  let cx = 0;
  let cy = 0;
  let tool: Tool = 'paint';
  let painting: { x: number; y: number } | null = null;
  let cell = 24;
  const pad = 2;

  const live = el('p', { id: 'editor-live', class: 'editor-live', role: 'status', 'aria-live': 'polite' });
  const canvas = el('canvas', {
    id: 'draw-grid',
    class: 'draw-grid',
    tabindex: 0,
    role: 'application',
    'aria-roledescription': 'drawing grid',
    'aria-describedby': 'draw-help editor-live',
  });
  const help = el('p', { id: 'draw-help', class: 'hint', text: 'Arrow keys move the cursor; Space or Enter uses the tool. ] and [ change the layer. North is at the top.' });
  const toolButtons = TOOLS.map((t) => {
    const b = el('button', { type: 'button', class: 'tool', 'data-tool': t.id, 'aria-pressed': t.id === tool ? 'true' : 'false', text: t.name });
    b.addEventListener('click', () => setTool(t.id));
    return b;
  });
  const colourSelect = el('select', { id: 'draw-colour' });
  for (const p of PALETTE) colourSelect.append(el('option', { value: p.index, text: p.name }));
  colourSelect.value = '5';
  const sizeInput = (id: string, label: string) => {
    const input = el('input', { type: 'number', id, min: 1, max: 48, step: 1, inputmode: 'numeric' });
    return { input, wrap: el('span', { class: 'size-field' }, el('label', { for: id, text: label }), input) };
  };
  const wIn = sizeInput('draw-width', 'Width');
  const dIn = sizeInput('draw-depth', 'Depth');
  const hIn = sizeInput('draw-height', 'Height');
  const down = el('button', { type: 'button', text: 'Layer down' });
  const up = el('button', { type: 'button', text: 'Layer up' });
  const layerLine = el('p', { class: 'draw-layer' });
  const copy = el('button', { type: 'button', text: 'Copy as layer text' });
  copy.addEventListener('click', () => opts.onCopy());

  const element = el(
    'div',
    { class: 'draw-editor' },
    el('div', { class: 'draw-tools', role: 'group', 'aria-label': 'Tools' }, ...toolButtons),
    el('p', { class: 'draw-colour' }, el('label', { for: 'draw-colour', text: 'Colour' }), colourSelect),
    el('div', { class: 'draw-layers' }, down, layerLine, up),
    canvas,
    help,
    live,
    el('div', { class: 'draw-size', role: 'group', 'aria-label': 'Size' }, wIn.wrap, dIn.wrap, hIn.wrap),
    el('p', { class: 'actions' }, copy),
  );

  const draw = (): void => {
    const avail = opts.maxWidth ?? (element.parentElement?.clientWidth || 320);
    cell = Math.max(6, Math.min(40, Math.floor((avail - 2 * pad) / grid.w)));
    canvas.width = grid.w * cell + 2 * pad;
    canvas.height = grid.d * cell + 2 * pad;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const t = readThemeColours(doc);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = t.canvas;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < grid.d; y += 1) {
      for (let x = 0; x < grid.w; x += 1) {
        const px = pad + x * cell;
        const py = pad + (grid.d - 1 - y) * cell;
        const c = cellAt(grid, x, y, layer);
        const below = layer > 0 ? cellAt(grid, x, y, layer - 1) : 0;
        if (c !== 0) {
          ctx.fillStyle = colour(c).hex;
          ctx.fillRect(px, py, cell, cell);
        } else if (below !== 0) {
          ctx.fillStyle = t.below;
          ctx.fillRect(px + cell / 3, py + cell / 3, cell / 3, cell / 3);
        }
        ctx.strokeStyle = t.below;
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
      }
    }
    // The cursor: a thick outline in the outline colour, then a thin one in the canvas colour inside it.
    ctx.lineWidth = 3;
    ctx.strokeStyle = t.outline;
    ctx.strokeRect(pad + cx * cell + 1.5, pad + (grid.d - 1 - cy) * cell + 1.5, cell - 3, cell - 3);
  };

  const describe = (): void => {
    layerLine.textContent = `Layer ${layer + 1} of ${grid.h}`;
    down.disabled = layer === 0;
    up.disabled = layer === grid.h - 1;
    canvas.setAttribute('aria-label', `Drawing grid, layer ${layer + 1} of ${grid.h}, ${grid.w} wide and ${grid.d} deep`);
    wIn.input.value = String(grid.w);
    dIn.input.value = String(grid.d);
    hIn.input.value = String(grid.h);
  };

  const say = (text: string): void => {
    live.textContent = text;
  };

  const show = (g: Model): void => {
    grid = g;
    layer = Math.min(layer, g.h - 1);
    cx = Math.min(cx, g.w - 1);
    cy = Math.min(cy, g.d - 1);
    describe();
    draw();
  };

  const setLayer = (z: number): void => {
    layer = Math.max(0, Math.min(grid.h - 1, z));
    describe();
    draw();
    say(cellText(grid, cx, cy, layer));
  };

  function setTool(t: Tool): void {
    tool = t;
    for (const b of toolButtons) b.setAttribute('aria-pressed', b.dataset.tool === t ? 'true' : 'false');
  }

  const use = (x: number, y: number, continues: boolean): void => {
    const next = applyTool(grid, tool, x, y, layer, Number(colourSelect.value), continues);
    if (opts.onEdit(next, continues)) say(cellText(grid, x, y, layer));
    // A refused press or move ends the drag, so a later move cannot join a step that was never made (R2.1-1).
    else painting = null;
  };

  const cellFromEvent = (e: PointerEvent): { x: number; y: number } | null => {
    const r = canvas.getBoundingClientRect();
    const scale = r.width > 0 ? canvas.width / r.width : 1;
    const px = (e.clientX - r.left) * scale - pad;
    const py = (e.clientY - r.top) * scale - pad;
    const x = Math.floor(px / cell);
    const row = Math.floor(py / cell);
    if (x < 0 || row < 0 || x >= grid.w || row >= grid.d) return null;
    return { x, y: grid.d - 1 - row };
  };

  canvas.addEventListener('pointerdown', (e) => {
    const c = cellFromEvent(e);
    if (!c) return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    cx = c.x;
    cy = c.y;
    painting = c;
    use(c.x, c.y, false);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!painting || tool === 'fill') return;
    const c = cellFromEvent(e);
    if (!c || (c.x === painting.x && c.y === painting.y)) return;
    painting = c;
    cx = c.x;
    cy = c.y;
    use(c.x, c.y, true);
  });
  const endStroke = (): void => {
    painting = null;
  };
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  canvas.addEventListener('keydown', (e) => {
    // The keys come from the page's one key table (AC-75), in the order left, right, up (north), down (south).
    const mv = ([[-1, 0], [1, 0], [0, 1], [0, -1]] as const)[keyIndex('drawMove', e.key)];
    if (mv) {
      e.preventDefault();
      cx = Math.max(0, Math.min(grid.w - 1, cx + mv[0]));
      cy = Math.max(0, Math.min(grid.d - 1, cy + mv[1]));
      draw();
      say(cellText(grid, cx, cy, layer));
    } else if (isKey('drawUse', e)) {
      e.preventDefault();
      use(cx, cy, false);
    }
  });
  element.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') return;
    if (isKey('drawLayerUp', e)) {
      e.preventDefault();
      setLayer(layer + 1);
    } else if (isKey('drawLayerDown', e)) {
      e.preventDefault();
      setLayer(layer - 1);
    }
  });
  down.addEventListener('click', () => setLayer(layer - 1));
  up.addEventListener('click', () => setLayer(layer + 1));
  for (const f of [wIn, dIn, hIn]) {
    f.input.addEventListener('change', () => {
      const v = [wIn, dIn, hIn].map((g) => Math.max(1, Math.min(48, Math.floor(Number(g.input.value)) || 1)));
      opts.onResize(v[0], v[1], v[2]);
    });
  }
  const onTheme = (): void => draw();
  doc.addEventListener('hw-themechange', onTheme);
  show(grid);

  return {
    element,
    show,
    layer: () => layer,
    setLayer,
    cursor: () => ({ x: cx, y: cy }),
    tool: () => tool,
    setTool,
    colour: () => Number(colourSelect.value),
    say,
    destroy: () => doc.removeEventListener('hw-themechange', onTheme),
  };
}
