/**
 * The board's SVG markup, shared by the page and the build's static start drawing (AC-28: "written by the build with
 * the same drawing code"). Layers, bottom to top: the background, the lit tints, a layer under the strand for marks
 * (the strand a button names, the move just made), the tapped strand's highlight, the strand, the crossings and the
 * strands' spots, and a layer over everything for outlines and numbers. Both mark layers take no pointer events and
 * are redrawn on their own (M1-D1).
 */
import { size } from '../engine/engine';
import { regionPathData, strandPathData, strands, type Board, type Drawn, type LitRegion } from './board';

export interface BoardView {
  drawn: Drawn;
  board: Board;
  lit: readonly LitRegion[];
  /** The strands highlighted (by dart): the tapped strand while the twist picker is open, a push's strands (AC-29). */
  highlight: readonly number[];
  /** The board's text description (AC-25). */
  label: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

export function boardSvg({ drawn, board, lit, highlight, label }: BoardView): string {
  const S = board.size;
  const n = size(drawn.diagram);
  const out: string[] = [
    `<svg class="board-svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}" role="img" aria-label="${esc(label)}">`,
    `<rect class="board-bg" width="${S}" height="${S}"/>`,
  ];
  for (const r of lit) {
    out.push(
      `<path class="tint" data-region="${r.number}" data-token="${r.move.token}" data-spot="${r.spot.map((v) => v.toFixed(1)).join(',')}" d="${regionPathData(drawn, board, r.region)}"/>`,
    );
  }
  out.push('<g class="under" pointer-events="none"></g>');
  const all = drawn.layout ? strands(drawn, board) : [];
  for (const dart of highlight) {
    const s = all.find((x) => x.dart === dart);
    if (s) out.push(`<polyline class="highlight" data-strand="${s.dart}" points="${s.points.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}"/>`);
  }
  out.push(`<path class="strand" d="${strandPathData(drawn, board)}"/>`);
  for (let c = 0; c < n; c++) {
    const [x, y] = board.at[c];
    out.push(`<circle class="crossing" data-crossing="${c}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2"/>`);
  }
  for (const s of all) out.push(`<circle class="strand-spot" data-strand-spot="${s.dart}" cx="${s.spot[0].toFixed(1)}" cy="${s.spot[1].toFixed(1)}" r="0"/>`);
  out.push('<g class="overlay" pointer-events="none"></g>');
  out.push('</svg>');
  return out.join('');
}
