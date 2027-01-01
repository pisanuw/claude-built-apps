// Shared drawing helpers, ported from the approved sketch (pick/sketch/render.js in the project's records).
// Every number, path and the order of canvas calls is the sketch's: AC-1 compares the pixels with the sketch's own
// code. The sketch kept the context in a global `x`; here it is passed in as `g.x`.
import type { Chat } from '../chat';

/** The picture's width in points (an iPhone screen of 393 by 852 points). */
export const W = 393;

export const SF = '-apple-system,"SF Pro Text",Inter,Roboto,"Helvetica Neue",Arial,sans-serif';
export const CS = 'CS,' + SF;
export const SERIF = 'CF,ui-serif,Georgia,"Liberation Serif",serif';

export type Ctx = CanvasRenderingContext2D;
export type Paint = string | CanvasGradient;

/** The context to draw on, and whether the device draws the system font with Apple's own spacing. */
export interface G {
  x: Ctx;
  apple: boolean;
}

/** The sketch's test for an Apple device, whose system font needs no letter-spacing correction. */
export function isApple(nav: { platform?: string; userAgent: string }): boolean {
  return /Mac|iP(hone|ad|od)/.test(nav.platform || nav.userAgent);
}

/** A font family and size, as the sketch's `[size, family]` pairs. */
export type Face = readonly [number, string];

export function font(g: G, s: number, w: number | string = 400, f: string = SF): void {
  const x = g.x;
  x.font = `${w} ${s}px ${f}`;
  if ('letterSpacing' in x) x.letterSpacing = f == SF && !g.apple ? (s > 15 ? -0.43 : -0.1) + 'px' : '0px';
}

export function rr(g: G, a: number, b: number, w: number, h: number, r: number, c?: Paint | null, l?: Paint | null): void {
  const x = g.x;
  x.beginPath();
  x.roundRect(a, b, w, h, r);
  if (c) {
    x.fillStyle = c;
    x.fill();
  }
  if (l) {
    x.strokeStyle = l;
    x.stroke();
  }
}

export function circ(g: G, a: number, b: number, r: number, c?: Paint | null, l?: Paint | null): void {
  const x = g.x;
  x.beginPath();
  x.arc(a, b, r, 0, 7);
  if (c) {
    x.fillStyle = c;
    x.fill();
  }
  if (l) {
    x.strokeStyle = l;
    x.stroke();
  }
}

// iPhone corners: flatter than a circle's, and longer
export function sq(g: G, X: number, Y: number, w: number, h: number, r: number, c?: Paint | null, l?: Paint | null): void {
  const x = g.x;
  const e = Math.min(1.5287, Math.max(1.2, h / 2 / r)),
    a = Math.min(e * r, w / 2),
    b = Math.min(e * r, h / 2),
    k = (v: number) => Math.max(0, (2.3431 * r - v) / 3),
    p = k(a),
    q = k(b),
    R = X + w,
    B = Y + h;
  x.beginPath();
  x.moveTo(X + a, Y);
  x.lineTo(R - a, Y);
  x.bezierCurveTo(R - p, Y, R, Y + q, R, Y + b);
  x.lineTo(R, B - b);
  x.bezierCurveTo(R, B - q, R - p, B, R - a, B);
  x.lineTo(X + a, B);
  x.bezierCurveTo(X + p, B, X, B - q, X, B - b);
  x.lineTo(X, Y + b);
  x.bezierCurveTo(X, Y + q, X + p, Y, X + a, Y);
  x.closePath();
  if (c) {
    x.fillStyle = c;
    x.fill();
  }
  if (l) {
    x.strokeStyle = l;
    x.stroke();
  }
}

export function path(g: G, d: string, X: number, Y: number, k: number, c: string, w = 1.6, fill?: boolean | number): void {
  const x = g.x;
  x.save();
  x.translate(X, Y);
  x.scale(k, k);
  x.lineWidth = w / k;
  x.lineCap = x.lineJoin = 'round';
  const p = new Path2D(d);
  if (fill) {
    x.fillStyle = c;
    x.fill(p);
  } else {
    x.strokeStyle = c;
    x.stroke(p);
  }
  x.restore();
}

// icons are drawn round 0,0 in points
export function ic(g: G, d: string, X: number, Y: number, c: string, w: number, k = 1, fill?: boolean | number): void {
  path(g, d, X, Y, k, c, w, fill);
}

export const I = {
  back: 'M4 -8L-4 0L4 8',
  plus: 'M-8 0H8M0 -8V8',
  mic: 'M0 -9.500a4.600 4.600 0 0 0-4.600 4.600v3.300a4.600 4.600 0 0 0 9.200 0v-3.300A4.600 4.600 0 0 0 0 -9.500zM-8.300 -2a8.300 8.300 0 0 0 16.600 0M0 6.500V9.500',
  up: 'M0 8V-8M-6.300 -1.700L0 -8L6.300 -1.700',
  retry: 'M-6.300 -1.700A6.500 6.500 0 0 1 5.600 -3.300M6.100 -6.500V-2.900H2.500M6.300 1.700A6.500 6.500 0 0 1-5.600 3.300M-6.100 6.500V2.900H-2.500',
  pen: 'M-5.900 5.900l1-3.800L3.300 -5.500a1.700 1.700 0 0 1 2.300 2.300L-2.100 4.900z',
  copy: 'M-5 -6.700h6a1.700 1.700 0 0 1 1.700 1.700v6a1.700 1.700 0 0 1-1.700 1.700h-6a1.700 1.700 0 0 1-1.700-1.700v-6a1.700 1.700 0 0 1 1.700-1.700zM-2.700 2.700v2.300a1.700 1.700 0 0 0 1.700 1.700h6a1.700 1.700 0 0 0 1.700-1.700v-6a1.700 1.700 0 0 0-1.700-1.700h-2.300',
  play: 'M-5.800 -5.400a1.200 1.200 0 0 1 1.800-1L5.200 -1a1.200 1.200 0 0 1 0 2L-4 6.400a1.200 1.200 0 0 1-1.800-1z',
  chev: 'M-2.700 -5.300L2.700 0L-2.700 5.300',
  chats: 'M-.6 5.600H-9.600l1.600-2.800A8 8 0 1 1 5.300 -3.300M9.400 8.600H4.800A4.900 4.900 0 1 1 9 5.800z',
  box: 'M-4.300 -9.400H4.300M-6.800 -5.600H6.800M-7.200 -1.900h14.400a1.200 1.200 0 0 1 1.200 1.400l-1.500 8a2 2 0 0 1-2 1.700h-9.800a2 2 0 0 1-2-1.700l-1.500-8a1.200 1.200 0 0 1 1.200-1.400z',
  cards:
    'M-7.500 -4.400l6.700-.7a1.600 1.600 0 0 1 1.800 1.400l1.100 10.800a1.600 1.600 0 0 1-1.400 1.800l-6.700.7a1.600 1.600 0 0 1-1.800-1.400l-1.100-10.800a1.600 1.600 0 0 1 1.400-1.800zM-1 -5.300l.300-2.700a1.600 1.600 0 0 1 1.800-1.400l6.900.8a1.600 1.600 0 0 1 1.400 1.800l-1.200 10.600a1.600 1.600 0 0 1-1.800 1.400l-4-.4',
  video:
    'M-10 -8.300h11.500a3.300 3.300 0 0 1 3.300 3.300v10a3.300 3.300 0 0 1-3.300 3.300h-11.500a3.300 3.300 0 0 1-3.300-3.300v-10a3.300 3.300 0 0 1 3.300-3.300zM5 -2.200L11.300 -6.800a1 1 0 0 1 1.700.8v12a1 1 0 0 1-1.700.8L5 2.200',
  phone:
    'M-5.700 -9.600l2.100 3.400c.5.800.4 1.700-.2 2.400l-1.500 1.600c1.400 3 3.800 5.300 6.900 6.800l1.600-1.500c.7-.6 1.600-.7 2.400-.2l3.400 2.100c1 .6 1.300 1.800.7 2.700-1 1.600-2.600 2.600-4.500 2.500C-3.300 9.700 -9.900 2.800 -10 -5.300c0-1.900.9-3.500 2.400-4.700.7-.5 1.500-.3 1.900.4z',
  stick: 'M-4 -8.800H4a4.800 4.800 0 0 1 4.800 4.800V1.600L1.600 8.800H-4a4.800 4.800 0 0 1-4.800-4.800V-4a4.800 4.800 0 0 1 4.800-4.800zM1.600 8.600V5.200a3.600 3.600 0 0 1 3.600-3.600H8.600',
  cam: 'M-8.500 -5.800h2.200l1.600-2.200a1.600 1.600 0 0 1 1.300-.7h6.800a1.600 1.600 0 0 1 1.300.7l1.600 2.200h2.200a2.200 2.200 0 0 1 2.200 2.200v9.300a2.200 2.200 0 0 1-2.200 2.200h-17a2.200 2.200 0 0 1-2.200-2.200v-9.300a2.200 2.200 0 0 1 2.200-2.200zM0 -3.700a4.600 4.600 0 1 0 .010 0M6.800 -2.700h.010',
  bell: 'M0 -6.800c3 0 4.700 2.100 4.700 4.900 0 3.600 1.300 4.500 1.900 5.500.2.500 0 .9-.5.900H-6.100c-.5 0-.7-.4-.5-.900.6-1 1.900-1.900 1.900-5.500 0-2.800 1.700-4.900 4.700-4.900zM-1.900 5.300h3.800a1.900 1.900 0 0 1-3.800 0z',
  loc: 'M6.300 -6.300L-6.600 -.9c-.6.300-.5 1 .1 1l5.700.3.300 5.800c0 .6.800.7 1 .1z',
  list: 'M-6.500 -5.500h.010M-6.500 0h.010M-6.500 5.500h.010M-2 -5.500H7M-2 0H7M-2 5.500H7',
  menu: 'M-8 -4H8M-8 4H3',
  dots: 'M-7 0h.010M0 0h.010M7 0h.010',
  c2: 'M-4 -4h10v11h-10zM-7 4v-11h10',
} as const;

export const OLD = {
  up: 'M7 11v9H4v-9zM7 11l4-8c2 0 3 1 2.600 3L13 9h6c1 0 2 1 1.700 2l-1.700 7c-.300 1.300-1 2-2.300 2H7',
  down: 'M17 13V4h3v9zM17 13l-4 8c-2 0-3-1-2.600-3l.600-3H5c-1 0-2-1-1.700-2L5 6c.300-1.300 1-2 2.300-2H17',
  retry: 'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5',
} as const;

/** A run of text in one style: bit 1 is bold, bit 2 italic. */
export type Run = [string, number];
/** One wrapped line: its runs and its width. */
export interface Line {
  runs: Run[];
  w: number;
}

// wrap to lines of [text, style]; **bold** and *italic* where the app shows them
export function sf(g: G, f: Face, y: number): void {
  font(g, f[0], (y & 2 ? 'italic ' : '') + (y & 1 ? 600 : 400), f[1]);
}

/** A text cut into words, each with the one whitespace character after it: the sketch's `split(/(?<=\s)/)`. */
export const words = (s: string): string[] => s.match(/\S*\s|\S+$/g) ?? [];

/**
 * Where to cut a word wider than a line: the sketch's answer, the largest prefix (in code points) that fits, or 1 when
 * none does. The sketch counted down from the whole word, measuring every prefix, which made each keystroke slow for a
 * long word with no space (R1.1-2). Here the last whole grapheme that fits is found over the grapheme boundaries,
 * where a longer prefix is never narrower; then the sketch's own count-down runs over the next two graphemes only.
 * Inside a joined emoji a prefix can be wider or narrower than the whole ("👨‍👩" draws two emoji, "👨‍👩‍👧" one), so
 * halving over code points cut such runs elsewhere than the sketch (R1.2-1).
 *
 * The boundaries are read from the segmenter lazily, as far as the search needs them: it gallops (16, 32, 64, …
 * graphemes) until a prefix does not fit, then halves inside the last step. So a cut reads about twice as many
 * graphemes as fit on a line, not the whole rest of the word, and a long word costs time in proportion to its length
 * (R1.3-1: re-segmenting the rest at every cut made the largest chat four times slower).
 */
let segmenter: Intl.Segmenter | null = null;
let segmenterOf: typeof Intl.Segmenter | null = null;
/** One segmenter for every cut (it keeps no state between texts), made on first use: src/support.ts checks that the
 * browser has one before the app starts, so none is made at load. A new one is made if `Intl.Segmenter` is replaced. */
function sharedSegmenter(): Intl.Segmenter {
  if (!segmenter || segmenterOf !== Intl.Segmenter) {
    segmenterOf = Intl.Segmenter;
    segmenter = new Intl.Segmenter();
  }
  return segmenter;
}

export function cutPoint(gr: readonly string[], fits: (n: number) => boolean): number {
  const it = sharedSegmenter().segment(gr.join(''))[Symbol.iterator]();
  const bounds = [0];
  let at = 0;
  let done = false;
  /** Reads boundaries until there are k + 1 of them, or the word ends; returns the last index available. */
  const upTo = (k: number): number => {
    while (!done && bounds.length <= k) {
      const r = it.next();
      if (r.done) done = true;
      else bounds.push((at += [...r.value.segment].length));
    }
    return Math.min(k, bounds.length - 1);
  };
  let lo = 0;
  let hi = 0;
  for (let step = 16; ; step *= 2) {
    const k = upTo(lo + step);
    if (k == lo) {
      hi = lo;
      break;
    }
    if (!fits(bounds[k])) {
      hi = k - 1;
      break;
    }
    lo = k;
    if (done && k == bounds.length - 1) {
      hi = lo;
      break;
    }
  }
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fits(bounds[mid])) lo = mid;
    else hi = mid - 1;
  }
  const top = upTo(lo + 2);
  for (let n = bounds[top]; n > bounds[lo]; n--) if (fits(n)) return n;
  return Math.max(1, bounds[lo]);
}

export function wrap(g: G, t: string, max: number, f: Face, rich?: boolean): Line[] {
  const out: Run[][] = [];
  let y = 0;
  const mw = (s: string, y: number) => (sf(g, f, y), g.x.measureText(s).width);
  for (const para of t.split('\n')) {
    let L: Run[] = [],
      w = 0;
    const push = () => {
      const last = L.at(-1);
      if (last) last[0] = last[0].trimEnd();
      out.push(L);
      L = [];
      w = 0;
    };
    for (const seg of rich ? para.split(/(\*\*|\*)/) : [para]) {
      if (rich && seg == '**') {
        y ^= 1;
        continue;
      }
      if (rich && seg == '*') {
        y ^= 2;
        continue;
      }
      if (!seg) continue;
      // The sketch splits with a lookbehind, /(?<=\s)/; this match gives the same words (each with the one space after
      // it) and also parses on browsers without lookbehind (R1.1-6).
      for (let wd of words(seg)) {
        if (w + mw(wd.trimEnd(), y) > max && w) push();
        while (mw(wd.trimEnd(), y) > max) {
          const gr = [...wd];
          const n = cutPoint(gr, (k) => mw(gr.slice(0, k).join(''), y) <= max);
          L.push([gr.slice(0, n).join(''), y]);
          push();
          wd = gr.slice(n).join('');
        }
        const l = L.at(-1);
        if (l && l[1] == y) l[0] += wd;
        else L.push([wd, y]);
        w += mw(wd, y);
      }
    }
    push();
  }
  return out.map((runs) => ({ runs, w: runs.reduce((a, [s, y]) => a + mw(s, y), 0) }));
}

/** The widest of the lines (the sketch's `Math.max(...L.map(l=>l.w))`). */
export const widest = (L: Line[]): number => Math.max(...L.map((l) => l.w));

export function line(g: G, L: Line, X: number, Y: number, f: Face, c: string, lk?: string): void {
  const x = g.x;
  for (const [t, y] of L.runs) {
    sf(g, f, y);
    for (const s of lk ? t.split(/((?:https?:\/\/|www\.)\S+)/) : [t]) {
      if (!s) continue;
      const u = lk && /^(https?:\/\/|www\.)/.test(s),
        w = x.measureText(s).width;
      x.fillStyle = u ? lk : c;
      x.fillText(s, X, Y);
      if (u) x.fillRect(X, Y + 2, w, 1);
      X += w;
    }
  }
}

export function cut(g: G, t: string, max: number): string {
  const x = g.x;
  if (x.measureText(t).width <= max) return t;
  while (t && x.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}

/** A number field as drawn: what was typed, clamped to lo..hi (AC-8); anything unreadable is 0. */
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, +v || 0));

export function status(g: G, st: Chat, ink: string, bg: string): void {
  const x = g.x;
  x.textBaseline = 'alphabetic';
  x.textAlign = 'left';
  font(g, 17, 600);
  x.fillStyle = ink;
  x.fillText(st.clock, 40.7, 35.3);
  const cw = x.measureText(st.clock).width + 40.7;
  if (st.icon == 'silent') {
    ic(g, I.bell, cw + 10.5, 29.3, ink, 1, 1, 1);
    x.lineCap = 'round';
    x.strokeStyle = bg;
    x.lineWidth = 3.2;
    x.beginPath();
    x.moveTo(cw + 5, 23.8);
    x.lineTo(cw + 17, 35.3);
    x.stroke();
    x.strokeStyle = ink;
    x.lineWidth = 1.3;
    x.beginPath();
    x.moveTo(cw + 4.5, 24);
    x.lineTo(cw + 16.5, 35.3);
    x.stroke();
  } else if (st.icon == 'location') ic(g, I.loc, cw + 11, 29.3, ink, 1, 1, 1);
  const sig = clamp(st.sig, 0, 4);
  [4.7, 7.3, 10, 12.3].forEach((h, i) => {
    x.globalAlpha = i < sig ? 1 : 0.25;
    rr(g, 282 + i * 5.33, 35.3 - h, 3.2, h, 1, ink);
  });
  x.globalAlpha = 1;
  x.strokeStyle = ink;
  x.lineCap = 'butt';
  x.lineWidth = 2.5;
  const a = -Math.PI * 0.765,
    b = -Math.PI * 0.235;
  [10.8, 6.9].forEach((r) => {
    x.beginPath();
    x.arc(317, 35, r, a, b);
    x.stroke();
  });
  x.beginPath();
  x.moveTo(317, 35.3);
  x.arc(317, 35, 3.7, a, b);
  x.fillStyle = ink;
  x.fill();
  x.globalAlpha = 0.4;
  x.lineWidth = 1;
  rr(g, 333.5, 23.2, 24.2, 11.8, 3.8, null, ink);
  rr(g, 359, 27.2, 1.4, 4, 1, ink);
  x.globalAlpha = 1;
  rr(g, 335.2, 24.9, 20.8 * Math.max(0.06, Math.min(1, clamp(st.bat, 0, 100) / 100)), 8.4, 2.5, ink);
}
