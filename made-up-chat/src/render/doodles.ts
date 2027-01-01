// The WhatsApp look's wallpaper: our own doodles, in the spirit of the wallpaper, placed by the sketch's seeded
// generator (seed 7). Ported unchanged; the placement is cached for the last height and colour, as in the sketch.
import { W, circ, path, type G } from './common';

export const D = [
  'M-10 -8h20v17h-20zM-10 -3h20M-5 -11v5M5 -11v5',
  'M0 -12c5 4 6 10 4 16h-8c-2-6-1-12 4-16zM-4 4l-5 5v-7M4 4l5 5v-7M0 -4a2 2 0 1 0 .010 0',
  'M-12 0c5-8 15-8 20 0-5 8-15 8-20 0zM8 0l6-5v10zM-6 -1h.010',
  'M-11 -6h22l-11 17zM-4 -2h.010M3 -1h.010M0 4h.010',
  'M-4 8a3 3 0 1 1-.010 0M-1 8v-17l10-3v17M9 5a3 3 0 1 1-.010 0',
  'M0 -10a10 10 0 1 0 .010 0M-10 0h20M0 -10c-6 6-6 14 0 20M0 -10c6 6 6 14 0 20',
  'M-10 6a5 5 0 0 1 1-10 7 7 0 0 1 13-2 6 6 0 0 1 5 12z',
  'M3 -11a11 11 0 1 0 8 15 9 9 0 0 1-8-15z',
  'M-12 2L12 -9 5 11 0 3zM0 3L12 -9',
  'M-9 -4h14v8a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5zM5 -2h3a3 3 0 0 1 0 7h-3M-5 -7v-4M0 -7v-4',
  'M0 -3a3 3 0 1 0 .010 0M0 -3c-5-9 5-9 0 0M3 0c9-5 9 5 0 0M0 3c5 9-5 9 0 0M-3 0c-9 5-9-5 0 0',
  'M-10 -3h20v13h-20zM-11 -7h22v4h-22zM0 -7v17M0 -7c-7-7-9 0 0 0M0 -7c7-7 9 0 0 0',
  'M2 -12l-9 13h6l-2 11 10-14h-7z',
  'M-9 9c-3-8 2-16 18-18 0 14-6 20-18 18zM-9 9l12-12',
  'M0 11c-15-9-11-20-4-20 3 0 4 3 4 3s1-3 4-3c7 0 11 11-4 20z',
  'M0 -11l3 7 8 .6-6 5 2 8-7-4-7 4 2-8-6-5 8-.6z',
  'M0 -10a10 10 0 1 0 .010 0M-4 -3h.010M4 -3h.010M-5 3c2 4 8 4 10 0',
  'M-12 1a12 10 0 0 1 24 0zM0 1v9a3 3 0 0 0 5 0M0 -11v2',
  'M-7 -7h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-9l-5 5v-5a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3zM-4 0h.010M0 0h.010M4 0h.010',
  'M-5 12v-9h10v9zM0 3v-14M0 -3h-5v-4M0 -1h5v-5',
  'M-8 -4a4 4 0 1 0 .010 0M-4 0h14M6 0v4M10 0v5',
  'M-11 -7c4-2 8-2 11 1 3-3 7-3 11-1v15c-4-2-8-2-11 1-3-3-7-3-11-1zM0 -6v15',
  'M-6 -11h12v22h-12zM-2 8h4M-6 -7h12M-6 5h12',
  'M0 2a5 6 0 1 0 .010 0M-8 -2a2 3 0 1 0 .010 0M8 -2a2 3 0 1 0 .010 0M-3 -8a2 3 0 1 0 .010 0M3 -8a2 3 0 1 0 .010 0',
] as const;

/** One placed mark: x, y, radius, doodle number (-1 for a small mark) and a random number for its turn or shape. */
export type Spot = [number, number, number, number, number];

let dc: Record<string, Spot[]> = {};

/** The sketch's placement: 30,000 tries with a seeded generator, keeping the marks that do not overlap. */
export function place(H: number): Spot[] {
  let s = 7;
  const R = () => (s = (s * 16807) % 2147483647) / 2147483647,
    pts: Spot[] = [];
  const fit = (X: number, Y: number, r: number) => pts.every((q) => (q[0] - X) ** 2 + (q[1] - Y) ** 2 > (q[2] + r) ** 2);
  let n = 0;
  for (let i = 0; i < 30000; i++) {
    const X = R() * (W + 20) - 10,
      Y = R() * (H + 20) - 10,
      r = i < 16000 ? 14.5 + R() * 3 : i < 24000 ? 4.5 : 2.6;
    if (fit(X, Y, r)) pts.push([X, Y, r, i < 16000 ? n++ : -1, R()]);
  }
  return pts;
}

export function doodles(g: G, H: number, c: string): void {
  const x = g.x;
  const key = H + c;
  if (!dc[key]) dc = { [key]: place(H) };
  for (const [X, Y, r, n, a] of dc[key]) {
    if (n >= 0) {
      x.save();
      x.translate(X, Y);
      x.rotate((a - 0.5) * 0.9);
      path(g, D[(n * 7 + ((n / 24) | 0) * 5) % 24], 0, 0, r / 12, c, 1.3);
      x.restore();
    } else if (r > 4) {
      if (a < 0.5) path(g, 'M0 -4L1 -1L4 0L1 1L0 4L-1 1L-4 0L-1 -1z', X, Y, 1, c, 1.2);
      else path(g, a < 0.75 ? 'M-3 -3L3 3M3 -3L-3 3' : 'M0 -3.500a3.500 3.500 0 1 0 .010 0', X, Y, 1, c, 1.2);
    } else {
      x.lineWidth = 1.2;
      circ(g, X, Y, 2.3, null, c);
    }
  }
}
