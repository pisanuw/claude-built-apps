// The look "Claude in a browser", ported from the sketch's layWeb and drawWeb.
import type { Chat } from '../chat';
import { CS, I, OLD, SERIF, W, circ, clamp, cut, font, ic, line, path, rr, sq, status, widest, wrap, type Face, type G, type Line } from './common';
import type { WebPalette } from './palettes';

const UF: Face = [15.8, CS],
  AF: Face = [17.35, SERIF];

interface Block {
  li: boolean;
  y: number;
  L: Line[];
}
export type WebItem =
  | { k: 'me'; y: number; L: Line[]; w: number; h: number }
  | { k: 'step'; y: number; t: string }
  | { k: 'them'; B: Block[]; last: boolean; e: number };
export interface WebLayout {
  o: WebItem[];
  h: number;
}

export function layWeb(g: G, st: Chat): WebLayout {
  let y = 36.3,
    p: string | null = null;
  const o: WebItem[] = [];
  const ms = st.m.filter((m) => m.kind != 'day');
  ms.forEach((m, i) => {
    const k = m.kind;
    if (k == 'me') {
      if (p) y += p == 'me' ? 12 : 26;
      const L = wrap(g, m.text || ' ', 244, UF),
        h = L.length * 22.2 + 23.5;
      o.push({ k, y, L, w: widest(L) + 32.6, h });
      y += h + 40.3;
    } else if (k == 'step') {
      y += p && p != 'me' ? 14 : 0;
      o.push({ k, y, t: m.text });
      y += 22;
    } else {
      y += p == 'step' ? 18.5 : p == 'them' ? 12 : 0;
      const B: Block[] = [];
      for (const q of (m.text || ' ').split(/\n+/)) {
        const li = /^[-•] /.test(q),
          L = wrap(g, li ? q.slice(2) : q, li ? 292 : 328, AF, true);
        if (B.length) y += li && B.at(-1)?.li ? 4 : 12;
        B.push({ li, y, L });
        y += L.length * 22;
      }
      o.push({ k: 'them', B, last: i == ms.length - 1, e: y });
      if (i == ms.length - 1) y += 40;
    }
    p = k;
  });
  return { o, h: y + 14 };
}

export function drawWeb(g: G, st: Chat, H: number, lay: WebLayout, p: WebPalette): void {
  const x = g.x;
  const top = 161,
    bot = H - 198;
  x.fillStyle = p.bg;
  x.fillRect(0, 0, W, H);
  x.save();
  x.beginPath();
  x.rect(0, top, W, bot - top);
  x.clip();
  x.translate(0, Math.min(top, bot - lay.h));
  for (const q of lay.o) {
    if (q.k == 'me') {
      rr(g, 362.7 - q.w, q.y, q.w, q.h, 12, p.bub);
      q.L.forEach((l, i) => line(g, l, 362.7 - q.w + 16.3, q.y + 27.2 + i * 22.2, UF, p.ink));
      const c = q.y + q.h + 20.3;
      font(g, 11.1, 400, CS);
      x.fillStyle = p.mut;
      x.textAlign = 'right';
      x.fillText(st.ago, 260.7, c + 3.8);
      x.textAlign = 'left';
      ic(g, I.retry, 283, c, p.mut, 1.25, 0.9);
      ic(g, I.pen, 315, c, p.mut, 1.25);
      ic(g, I.copy, 347, c, p.mut, 1.25, 0.82);
    } else if (q.k == 'step') {
      font(g, 15.8, 400, CS);
      x.fillStyle = p.mut;
      x.fillText(cut(g, q.t || ' ', 328), 34.2, q.y + 15);
    } else {
      for (const b of q.B) {
        if (b.li) circ(g, 47.7, b.y + 11, 2.8, p.ink);
        b.L.forEach((l, i) => line(g, l, b.li ? 70 : 34, b.y + 16 + i * 22, AF, p.ink));
      }
      if (q.last) {
        const c = q.e + 20;
        ic(g, I.copy, 42, c, p.mut, 1.25, 0.82);
        path(g, OLD.up, 65, c - 8.5, 0.72, p.mut, 1.25);
        path(g, OLD.down, 97, c - 8.5, 0.72, p.mut, 1.25);
        ic(g, I.retry, 138, c, p.mut, 1.25, 0.9);
      }
    }
  }
  x.restore();
  x.fillStyle = p.bar;
  x.fillRect(0, 0, W, 112.7);
  if (st.dark) {
    x.fillStyle = '#050505';
    x.fillRect(0, 112.7, W, 0.4);
  }
  status(g, st, p.bink, p.bar);
  sq(g, 57, 59.2, 279, 46.3, 23, p.url);
  font(g, 16.3, 500);
  x.fillStyle = p.bink;
  x.textAlign = 'center';
  x.fillText('claude.ai', 196.5, 86.7);
  x.textAlign = 'left';
  ic(
    g,
    'M-3.800 -5H-5.500a3.600 3.600 0 0 0-3.600 3.600V8a3.600 3.600 0 0 0 3.600 3.600H5.500A3.600 3.600 0 0 0 9.100 8V-1.400A3.600 3.600 0 0 0 5.500 -5H3.800M0 3.500V-11.500M-4.200 -7.600L0 -11.800L4.200 -7.600',
    28.7,
    82,
    p.bink,
    2.2,
  );
  [355.7, 364, 372.4].forEach((c) => circ(g, c, 82, 2.35, p.bink));
  x.fillStyle = p.edge;
  x.fillRect(0, 160, W, 1);
  ic(g, 'M-5.800 -6.300H5.800a1.900 1.900 0 0 1 1.900 1.900v8.800a1.900 1.900 0 0 1-1.900 1.900H-5.800a1.900 1.900 0 0 1-1.900-1.900v-8.800a1.900 1.900 0 0 1 1.900-1.900zM-3.900 -2.700V2.700', 26, 137, p.ink, 1.25);
  font(g, 14, 400, CS);
  x.fillStyle = p.ink;
  const t = cut(g, st.title || 'New chat', 161);
  x.fillText(t, 58.3, 141.7);
  const tw = x.measureText(t).width;
  [17.3, 22.5, 27.7].forEach((d) => circ(g, 58.3 + tw + d - 0.5, 137, 1.25, p.ink));
  ic(g, 'M-2 -5.300H7M-2 0H7M-2 5.300H7', 284, 137, p.ink, 1.3);
  [-5.3, 0, 5.3].forEach((d) => circ(g, 277.5, 137 + d, 1.05, p.ink));
  ic(g, 'M-6.600 2.500V4.600a2.100 2.100 0 0 0 2.100 2.100h9a2.100 2.100 0 0 0 2.100-2.100V2.500M0 2.700V-6.500M-3.800 -2.900L0 -6.700L3.800 -2.900', 321.7, 137, p.ink, 1.25);
  x.fillStyle = p.ink;
  x.fillText('Share', 335.7, 141.7);
  const y = H - 198;
  x.lineWidth = 1;
  rr(g, 16.5, y + 0.5, 360, 88, 14, p.card, p.cardEdge);
  font(g, 15.8, 400, CS);
  x.fillStyle = p.ph;
  x.fillText('Reply', 32.6, y + 29.3);
  ic(g, I.plus, 40.3, y + 64.7, p.ink, 1.25, 0.75);
  ic(g, I.mic, 312.3, y + 64.7, p.ink, 1.25, 0.8);
  (
    [
      [-6.3, 1],
      [-3.3, 5],
      [0, 13],
      [3.3, 5],
      [6.3, 1],
    ] as const
  ).forEach(([d, h]) => rr(g, 353 - 0.6 + d, y + 64.7 - h / 2 - 0.3, 1.25, h + 0.6, 0.6, p.ink));
  font(g, 11.05, 400, CS);
  x.fillStyle = p.mut;
  x.fillText('Claude is AI and can make mistakes.', 16.2, H - 85.2);
  font(g, 13.4, 400, CS);
  x.fillStyle = p.ink;
  x.textAlign = 'right';
  x.fillText('Auto', 372.4, H - 84.4);
  x.fillStyle = p.mut;
  x.fillText(st.effort, 331, H - 84.4);
  const ew = x.measureText(st.effort).width;
  if (st.model) {
    x.fillStyle = p.ink;
    x.fillText(st.model, 331 - ew - 10.3, H - 84.4);
  }
  x.textAlign = 'left';
  const f = H - 68.5,
    gr = x.createLinearGradient(0, f - 20, 0, H);
  gr.addColorStop(0, p.foot[0]);
  gr.addColorStop(1, p.foot[1]);
  x.beginPath();
  x.moveTo(0, f - 24);
  x.bezierCurveTo(0, f - 7, 7, f, 26, f);
  x.lineTo(W - 26, f);
  x.bezierCurveTo(W - 7, f, W, f - 7, W, f - 24);
  x.lineTo(W, H);
  x.lineTo(0, H);
  x.closePath();
  x.fillStyle = gr;
  x.fill();
  const c = H - 45.5;
  ic(g, 'M10.500 0H-10M-1.800 -8.300L-10.300 0L-1.800 8.300', 44, c, p.bink, 2.5);
  ic(g, 'M-10.500 0H10M1.800 -8.300L10.300 0L1.800 8.300', 120, c, p.fwd, 2.5);
  circ(g, 196.5, c, 18, p.plus);
  ic(g, I.plus, 196.5, c, p.bink, 2.7, 1.03);
  x.lineWidth = 2.5;
  rr(g, 262.9, c - 9.7, 19.6, 19.6, 4.6, null, p.bink);
  font(g, 11.5, 800);
  x.fillStyle = p.bink;
  x.textAlign = 'center';
  // The sketch draws what is typed; the app draws the number clamped to 0 to 100 (AC-8; DECISIONS D-4).
  x.fillText(String(clamp(st.tabs, 0, 100)), 272.7, c + 4.2);
  x.textAlign = 'left';
  ic(g, 'M1.500 -9A8.300 8.300 0 1 0 5.800 1.200M4.500 4.300L11 10.800', 347, c - 1, p.bink, 2.3);
  ic(g, 'M0 -6.300C.6 -2 2 -.6 6.300 0C2 .6 .6 2 0 6.300C-.6 2-2 .6-6.300 0C-2-.6-.6-2 0-6.300z', 357.3, c - 5, p.bink, 0.5, 1, 1);
}
