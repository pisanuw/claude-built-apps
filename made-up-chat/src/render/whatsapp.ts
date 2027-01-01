// The look "WhatsApp", ported from the sketch's layWa and drawWa. Its text uses the device's system font.
import type { Chat, Kind } from '../chat';
import { I, SF, W, circ, cut, font, ic, line, path, rr, sq, status, widest, wrap, type Face, type G, type Line } from './common';
import { doodles } from './doodles';
import type { WaPalette } from './palettes';

const WF: Face = [17, SF];

export type WaItem =
  | { k: 'day'; y: number; t: string }
  | { k: 'me' | 'them'; y: number; me: boolean; last: boolean; L: Line[]; w: number; h: number; t: string; tw: number; rx: string };
export interface WaLayout {
  o: WaItem[];
  h: number;
}

/** The number of emoji (grapheme clusters) in a reaction, which sets the width of its bubble. */
export const graphemes = (s: string): number => [...new Intl.Segmenter().segment(s)].length;

export function layWa(g: G, st: Chat): WaLayout {
  const x = g.x;
  let y = 10,
    p: string | null = null,
    rx = false;
  const o: WaItem[] = [];
  const ms = st.m.filter((m) => m.kind != 'step');
  ms.forEach((m, i) => {
    // Steps were filtered out above.
    const k = m.kind as Exclude<Kind, 'step'>;
    if (k == 'day') {
      if (p) y += rx ? 60 : 37;
      o.push({ k, y, t: m.text });
      y += 18;
      p = 'day';
      rx = false;
      return;
    }
    const me = k == 'me';
    if (p) y += p == 'day' ? 14 : (p == k ? 5 : 12) + (rx ? (p == k ? 22 : 23) : 0);
    const last = ms[i + 1]?.kind != k,
      L = wrap(g, m.text || ' ', 268, WF);
    font(g, 12);
    const tm = (m.time || '').replace(/ (?=[AP]M$)/i, '\u2009'),
      tw = x.measureText(tm).width + (me ? 20 : 0),
      lw = (L.at(-1) as Line).w;
    let w = widest(L),
      h = 23.3 + (L.length - 1) * 22;
    const inl = lw + 12.8 + tw <= 268;
    if (inl) {
      w = Math.max(w, lw + 12.8 + tw);
      h += 15.4;
    } else {
      w = Math.max(w, tw);
      h += 27.7;
    }
    rx = !!m.reaction;
    o.push({ k, y, me, last, L, w: w + 25, h, t: tm, tw, rx: m.reaction });
    y += h;
    p = k;
  });
  return { o, h: y + (rx ? 34 : 13) };
}

export function drawWa(g: G, st: Chat, H: number, lay: WaLayout, p: WaPalette): void {
  const x = g.x;
  const top = 113,
    bot = H - 80;
  x.fillStyle = p.bg;
  x.fillRect(0, 0, W, H);
  doodles(g, H, p.dood);
  x.save();
  x.beginPath();
  x.rect(0, top, W, H - top);
  x.clip();
  x.translate(0, bot - lay.h);
  for (const q of lay.o) {
    if (q.k == 'day') {
      font(g, 13, 600);
      const w = x.measureText(q.t || ' ').width + 22;
      rr(g, W / 2 - w / 2, q.y, w, 18, 9, p.chip);
      x.fillStyle = p.ink;
      x.textAlign = 'center';
      x.fillText(q.t, W / 2, q.y + 13.7);
      x.textAlign = 'left';
      continue;
    }
    const c = q.me ? p.me : p.them,
      X = q.me ? 376.7 - q.w : 16.5,
      b = q.y + q.h;
    if (!st.dark) {
      x.shadowColor = 'rgba(0,0,0,.12)';
      x.shadowBlur = 3;
      x.shadowOffsetY = 2;
    }
    sq(g, X, q.y, q.w, q.h, Math.min(20, q.h / 2), c);
    x.shadowColor = 'transparent';
    if (q.last) {
      const d = q.me ? 1 : -1,
        e = q.me ? X + q.w : X;
      x.beginPath();
      x.moveTo(e - d * 2, b - 22);
      x.lineTo(e, b - 19);
      x.bezierCurveTo(e, b - 9, e + d * 1.5, b - 4, e + d * 5.7, b - 0.2);
      x.bezierCurveTo(e + d * 1, b + 0.3, e - d * 3.5, b - 1.4, e - d * 6.5, b - 4.2);
      x.lineTo(e - d * 14, b - 6);
      x.closePath();
      x.fillStyle = c;
      x.fill();
    }
    q.L.forEach((l, i) => line(g, l, X + 12.3, q.y + 23.3 + i * 22, WF, p.ink, p.link));
    font(g, 12);
    x.fillStyle = q.me ? p.tme : p.them2;
    x.fillText(q.t, X + q.w - 12.7 - q.tw, b - 7.3);
    if (q.me) {
      const k = X + q.w - 27.4,
        y = b - 16.3;
      path(g, 'M0 5.600L3.300 8.900L9.700 .5M5.400 8.100L6.200 8.900L14.400 .5', k, y, 1, p.tick, 1.4);
    }
    if (q.rx) {
      const n = graphemes(q.rx),
        w = 34 + (n - 1) * 16,
        rx = q.me ? X + q.w - 10.5 - w : X + 10.5;
      rr(g, rx - 1.3, b - 4.3, w + 2.6, 27, 13.5, p.bg);
      rr(g, rx, b - 3, w, 24.4, 12.2, c == p.me ? p.them : c);
      font(g, 16);
      x.textAlign = 'center';
      x.fillStyle = p.ink;
      x.fillText(q.rx, rx + w / 2, b + 15);
      x.textAlign = 'left';
    }
  }
  x.restore();
  x.fillStyle = p.bar;
  x.fillRect(0, 0, W, top);
  status(g, st, p.ink, p.bar);
  x.lineWidth = 0.8;
  circ(g, 38, 81, 21.7, p.btn, p.edge);
  ic(g, I.back, 36.5, 81, p.ink, 2.6, 1.06);
  sq(g, 275.3, 59.3, 101.4, 43.4, 21.7, p.btn, p.edge);
  ic(g, I.video, 302, 81, p.ink, 1.7);
  ic(g, I.phone, 353, 81, p.ink, 1.7);
  x.save();
  x.beginPath();
  x.arc(88.7, 80.7, 20, 0, 7);
  x.clip();
  x.fillStyle = st.dark ? '#3B4043' : '#C9CDD2';
  x.fillRect(68, 60, 42, 42);
  if (st.photo) {
    const i = st.photo,
      k = Math.max(40 / i.width, 40 / i.height);
    x.drawImage(i, 88.7 - (i.width * k) / 2, 80.7 - (i.height * k) / 2, i.width * k, i.height * k);
  } else {
    const sil = st.dark ? '#8B9194' : '#fff';
    x.fillStyle = sil;
    circ(g, 88.7, 76, 7, sil);
    x.beginPath();
    x.ellipse(88.7, 95.5, 13.5, 10.5, 0, 0, 7);
    x.fill();
  }
  x.restore();
  font(g, 16, 600);
  x.fillStyle = p.ink;
  x.fillText(cut(g, st.name, 146), 117.3, st.sub ? 79.3 : 86.5);
  if (st.sub) {
    font(g, 12.5);
    x.fillStyle = p.sub;
    x.save();
    x.beginPath();
    x.rect(117, 82, 146, 20);
    x.clip();
    x.fillText(st.sub, 117.3, 94.3);
    x.restore();
  }
  const y = H - 60;
  x.lineWidth = 0.8;
  circ(g, 36, y, 19.7, p.btn, p.edge);
  ic(g, I.plus, 36, y, p.ink, 1.7, 1.18);
  sq(g, 64.3, y - 19.7, 216.3, 39.4, 19.7, p.btn, p.edge);
  ic(g, I.stick, 260, y, p.ink, 1.6);
  circ(g, 309, y, 19.7, p.btn, p.edge);
  ic(g, I.cam, 309, y, p.ink, 1.7);
  circ(g, 357, y, 20, '#21C063');
  const k = st.dark ? '#0C0C0C' : '#FFFFFF';
  rr(g, 353.7, y - 8.7, 6.6, 11.8, 3.3, k);
  ic(g, 'M-5.600 -.6a5.600 5.600 0 0 0 11.200 0M0 5V8', 357, y, k, 1.5);
}
