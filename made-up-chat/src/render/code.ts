// The look "Claude app, Code tab", ported from the sketch's layCode and drawCode.
import type { Chat } from '../chat';
import { CS, I, W, circ, cut, font, ic, line, rr, sq, status, widest, wrap, type Face, type G, type Line } from './common';
import type { CodePalette } from './palettes';

const CF: Face = [17, CS];

export type CodeItem =
  | { k: 'me'; y: number; L: Line[]; w: number }
  | { k: 'step'; y: number; t: string }
  | { k: 'them'; y: number; L: Line[]; act: boolean };
export interface CodeLayout {
  o: CodeItem[];
  h: number;
}

export function layCode(g: G, st: Chat): CodeLayout {
  let y = 0,
    p: string | null = null;
  const o: CodeItem[] = [];
  st.m.forEach((m, i) => {
    const k = m.kind;
    if (k == 'day') return;
    const nx = st.m[i + 1]?.kind;
    if (k == 'me') {
      if (p) y += p == 'them' ? 19.3 : 22;
      const L = wrap(g, m.text || ' ', 280, CF);
      o.push({ k, y, L, w: widest(L) + 32.7 });
      y += L.length * 24 + 24;
    } else if (k == 'step') {
      y += p == 'me' ? 22.7 : p ? 19 : 0;
      o.push({ k, y, t: m.text });
      y += 24;
    } else {
      y += p == 'me' ? 22 : p == 'step' ? 21.4 : p ? 14 : 0;
      const L = wrap(g, m.text || ' ', 357, CF, true);
      const act = !nx || nx == 'me';
      o.push({ k, y, L, act });
      y += L.length * 24 + (act ? 34 : 0);
    }
    p = k;
  });
  return { o, h: y + 12 };
}

export function drawCode(g: G, st: Chat, H: number, lay: CodeLayout, p: CodePalette): void {
  const x = g.x;
  const top = 113,
    bot = H - 149.4;
  x.fillStyle = p.bg;
  x.fillRect(0, 0, W, H);
  x.save();
  x.beginPath();
  x.rect(0, top, W, bot - top);
  x.clip();
  x.translate(0, Math.min(top + 12, bot - lay.h));
  for (const q of lay.o) {
    if (q.k == 'me') {
      const X = 376.7 - q.w;
      sq(g, X, q.y, q.w, q.L.length * 24 + 24, 22, p.bub);
      q.L.forEach((l, i) => line(g, l, X + 16.3, q.y + 31.3 + i * 24, CF, p.ink));
    } else if (q.k == 'step') {
      font(g, 15.5, 400, CS);
      x.fillStyle = p.step;
      const t = cut(g, q.t || ' ', 320);
      x.fillText(t, 16.3, q.y + 17.3);
      ic(g, I.chev, 16.3 + x.measureText(t).width + 14, q.y + 12, p.step, 1.5);
    } else {
      q.L.forEach((l, i) => line(g, l, 16.3, q.y + 18.3 + i * 24, CF, p.ink));
      if (q.act) {
        const b = q.y + q.L.length * 24 + 27;
        ic(g, I.copy, 26, b, p.ink, 1.4);
        ic(g, I.play, 59, b, p.ink, 1.4);
      }
    }
  }
  x.restore();
  status(g, st, p.ink, p.bg);
  x.lineWidth = 0.8;
  [38, 299, 355].forEach((c) => circ(g, c, 81, 21.7, p.btn, p.edge));
  ic(g, I.back, 38.3, 81, p.ink, 1.5, 0.82);
  ic(g, I.dots, 355, 81, p.ink, 3, 0.93);
  x.lineCap = 'butt';
  x.lineWidth = 2.7;
  circ(g, 299, 81, 13.6, null, p.track);
  const r = Math.max(0, Math.min(100, +st.ring || 0));
  x.lineCap = 'round';
  x.beginPath();
  x.arc(299, 81, 13.6, -Math.PI / 2, -Math.PI / 2 + (r / 50) * Math.PI);
  x.strokeStyle = '#439BFE';
  if (r) x.stroke();
  font(g, 10.5, 600);
  x.textAlign = 'center';
  x.fillStyle = p.ink;
  x.fillText(String(r), 299, 84.8);
  x.textAlign = 'left';
  font(g, 16, 600, CS);
  x.fillStyle = p.ink;
  x.fillText(cut(g, st.title || 'New session', 188), 72.3, 86.3);
  const y = H - 141.7,
    gr = x.createLinearGradient(0, y, W, y + 56);
  gr.addColorStop(0, p.cardEdge[0]);
  gr.addColorStop(0.35, p.cardEdge[1]);
  gr.addColorStop(0.6, p.cardEdge[0]);
  gr.addColorStop(1, p.cardEdge[1]);
  x.lineWidth = 0.9;
  sq(g, 16.1, y, 360.8, 56, 28, p.card, gr);
  [44, 305, 349].forEach((c) => circ(g, c, y + 28, 18, p.knob));
  ic(g, I.plus, 44, y + 28, p.ink, 1.6);
  ic(g, I.mic, 305, y + 28, p.ink, 1.6);
  ic(g, I.up, 349, y + 28, p.off, 1.6);
  font(g, 17, 400, CS);
  x.fillStyle = p.mut;
  x.fillText('Type / for commands', 75.3, y + 33.7);
  const c = H - 52.3;
  sq(g, 202.5, c - 22, 66, 44, 22, p.pill);
  ic(g, I.chats, 79.5, c, p.mut, 1.5);
  ic(g, I.box, 157.3, c, p.mut, 1.5);
  ic(g, I.cards, 313.3, c, p.mut, 1.5);
  rr(g, 226.5, c - 9, 18, 18, 3.3, p.ink);
  ic(g, 'M-2 -3.200L-5.200 0L-2 3.200M2 -3.200L5.200 0L2 3.200', 235.5, c, p.pill, 1.5);
}
