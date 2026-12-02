/**
 * What the viewer draws for one tick (AC-17), as a list of shapes with colour
 * keys, so a test can compare what scrubbing and playing draw without pixels.
 * `paint` puts the list on a canvas with the colours of the page's theme.
 */
import { isFinished, visibleCells, type GameState, type Side } from '../core/engine.ts';
import { isUnitType, RULES, statsOf } from '../core/rules.ts';

export type ColourKey = 'grid' | 'gridline' | 'wall' | 'node' | 'a' | 'b' | 'hp' | 'hpLow' | 'fog';

export type DrawItem =
  | { kind: 'grid'; w: number; h: number }
  | { kind: 'wall'; x: number; y: number }
  | { kind: 'node'; x: number; y: number; amount: number }
  | { kind: 'building'; x: number; y: number; side: 'a' | 'b'; type: string; done: boolean }
  | { kind: 'unit'; x: number; y: number; side: 'a' | 'b'; type: string }
  | { kind: 'hp'; x: number; y: number; frac: number }
  /** A cell the chosen player does not see at this tick (the vision overlay, AC-18). */
  | { kind: 'fog'; x: number; y: number };

export type Palette = Record<ColourKey, string>;

export const TOKENS: Record<ColourKey, string> = {
  grid: '--bl-grid',
  gridline: '--bl-gridline',
  wall: '--bl-wall',
  node: '--bl-node',
  a: '--bl-a',
  b: '--bl-b',
  hp: '--bl-hp',
  hpLow: '--bl-hp-low',
  fog: '--bl-fog',
};

/** The colours from the page's CSS tokens (styles.css), read when drawing so a theme change shows at once. */
export function paletteFrom(read: (token: string) => string): Palette {
  const out = {} as Palette;
  for (const [k, token] of Object.entries(TOKENS) as [ColourKey, string][]) out[k] = read(token).trim() || '#808080';
  return out;
}

/**
 * The shapes of one tick. With `vision` (a side), the cells that player does not see are shaded and the other
 * side's units and buildings outside its vision are left out (AC-18); its own entities and the nodes stay.
 */
export function drawList(state: GameState, vision: Side | null = null): DrawItem[] {
  const { map } = state;
  const items: DrawItem[] = [{ kind: 'grid', w: map.width, h: map.height }];
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) if (map.walls[y * map.width + x]) items.push({ kind: 'wall', x, y });
  for (const n of state.nodes) items.push({ kind: 'node', x: n.x, y: n.y, amount: n.amount });
  const seen = vision === null ? null : visibleCells(state, vision);
  if (seen) for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) if (!seen[y * map.width + x]) items.push({ kind: 'fog', x, y });
  for (const e of state.entities) {
    if (seen && e.side !== vision && !seen[e.y * map.width + e.x]) continue;
    const side = e.side === 0 ? 'a' : 'b';
    if (isUnitType(e.type)) items.push({ kind: 'unit', x: e.x, y: e.y, side, type: e.type });
    else items.push({ kind: 'building', x: e.x, y: e.y, side, type: e.type, done: isFinished(e) });
    const max = statsOf(e.type).hp;
    items.push({ kind: 'hp', x: e.x, y: e.y, frac: Math.max(0, Math.min(1, e.hp / max)) });
  }
  return items;
}

/** Draws the list on a canvas, `cell` pixels a cell. */
export function paint(ctx: CanvasRenderingContext2D, items: DrawItem[], palette: Palette, cell: number): void {
  for (const it of items) {
    switch (it.kind) {
      case 'grid': {
        ctx.fillStyle = palette.grid;
        ctx.fillRect(0, 0, it.w * cell, it.h * cell);
        ctx.strokeStyle = palette.gridline;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 0; x <= it.w; x++) {
          ctx.moveTo(x * cell + 0.5, 0);
          ctx.lineTo(x * cell + 0.5, it.h * cell);
        }
        for (let y = 0; y <= it.h; y++) {
          ctx.moveTo(0, y * cell + 0.5);
          ctx.lineTo(it.w * cell, y * cell + 0.5);
        }
        ctx.stroke();
        break;
      }
      case 'wall':
        ctx.fillStyle = palette.wall;
        ctx.fillRect(it.x * cell, it.y * cell, cell, cell);
        break;
      case 'node': {
        ctx.fillStyle = palette.node;
        const r = Math.max(2, (cell * (0.25 + 0.2 * Math.min(1, it.amount / RULES.nodeOre))) | 0);
        ctx.beginPath();
        ctx.moveTo(it.x * cell + cell / 2, it.y * cell + cell / 2 - r);
        ctx.lineTo(it.x * cell + cell / 2 + r, it.y * cell + cell / 2);
        ctx.lineTo(it.x * cell + cell / 2, it.y * cell + cell / 2 + r);
        ctx.lineTo(it.x * cell + cell / 2 - r, it.y * cell + cell / 2);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'building': {
        const c = palette[it.side];
        ctx.fillStyle = c;
        ctx.strokeStyle = c;
        if (it.done) ctx.fillRect(it.x * cell + 1, it.y * cell + 1, cell - 2, cell - 2);
        else {
          ctx.lineWidth = 2;
          ctx.strokeRect(it.x * cell + 2, it.y * cell + 2, cell - 4, cell - 4);
        }
        if (it.type === 'base') {
          ctx.fillStyle = palette.grid;
          ctx.fillRect(it.x * cell + cell / 3, it.y * cell + cell / 3, cell / 3, cell / 3);
        }
        break;
      }
      case 'unit': {
        ctx.fillStyle = palette[it.side];
        const cx = it.x * cell + cell / 2;
        const cy = it.y * cell + cell / 2;
        ctx.beginPath();
        if (it.type === 'worker') ctx.arc(cx, cy, cell * 0.28, 0, Math.PI * 2);
        else if (it.type === 'marine') {
          ctx.moveTo(cx, cy - cell * 0.38);
          ctx.lineTo(cx + cell * 0.36, cy + cell * 0.3);
          ctx.lineTo(cx - cell * 0.36, cy + cell * 0.3);
          ctx.closePath();
        } else ctx.rect(cx - cell * 0.38, cy - cell * 0.38, cell * 0.76, cell * 0.76);
        ctx.fill();
        break;
      }
      case 'fog':
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = palette.fog;
        ctx.fillRect(it.x * cell, it.y * cell, cell, cell);
        ctx.globalAlpha = 1;
        break;
      case 'hp': {
        if (it.frac >= 1) break;
        ctx.fillStyle = it.frac > 0.35 ? palette.hp : palette.hpLow;
        ctx.fillRect(it.x * cell + 1, it.y * cell, Math.max(1, (cell - 2) * it.frac), Math.max(2, cell / 8));
        break;
      }
    }
  }
}
