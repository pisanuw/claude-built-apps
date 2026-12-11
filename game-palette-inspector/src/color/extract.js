// Dominant-palette extraction from a screenshot.
// Histogram quantization (5 bits per channel) on a downsampled copy, then a
// greedy pick of the most frequent buckets with a minimum perceptual distance
// between picks so the result is a usable palette, not eight shades of one sky.
//
// Shrinking the screenshot for sampling blends the pixels along every edge
// (and games anti-alias their shapes anyway), which makes in-between shades
// that are not in the art: a dark red between a red shape and a dark bar.
// Such a shade is left out only when all three hold:
// - it forms no area of its own (almost none of its pixels sit among pixels
//   like them);
// - its color lies on the line between two other colors of the picture;
// - its pixels sit on an edge between those two colors: most of them have a
//   pixel of each within two pixels.
// A thin shape drawn in a mid tone (an XP bar, a divider, an outline) touches
// only one of the two colors it lies between, so it is kept.

import { deltaEok, srgbToLinear, toHex } from './color.js';

const SAMPLE_MAX = 144; // longest edge of the sampling canvas
const MIN_DISTANCE = 0.09; // OKLab distance between picked colors

// A pixel is "inside" its color when its four neighbors are within this much
// per channel (0-255) of it: tolerant of JPEG noise, not of an edge.
const NEIGHBOR_TOLERANCE = 12;
// A color whose pixels are less than this share "inside" forms no area: it is
// a line, an outline or an edge blend.
const THIN_SHARE = 0.2;
// How far (0-255 per channel, Euclidean) a blend may sit off the line between
// its two parents, and how far along that line it must be (not a parent itself).
const BLEND_RESIDUAL = 14;
const BLEND_T_MIN = 0.08;
// A blend's pixels must have a pixel of each parent this close (in sample
// pixels), and this share of them must.
const EDGE_RADIUS = 2;
const EDGE_SHARE = 0.5;
// Only the most frequent colors are tried as parents.
const MAX_PARENTS = 48;

/**
 * @param {CanvasImageSource & {width:number, height:number}} img
 * @param {number} maxColors
 * @param {{ignoreBlends?: boolean}} [options]
 * @returns {string[]} hex colors, most dominant first
 */
export function extractPalette(img, maxColors = 8, options) {
  const w = img.width;
  const h = img.height;
  const scale = Math.min(1, SAMPLE_MAX / Math.max(w, h));
  const sw = Math.max(1, Math.round(w * scale));
  const sh = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, sw, sh);
  const { data } = ctx.getImageData(0, 0, sw, sh);
  return paletteFromPixels(data, sw, sh, maxColors, options);
}

/**
 * The palette of an RGBA pixel buffer (what getImageData returns).
 *
 * @param {Uint8ClampedArray|Uint8Array} data
 * @param {number} width
 * @param {number} height
 * @param {number} maxColors
 * @param {{ignoreBlends?: boolean}} [options] ignoreBlends (default true) leaves out edge blends
 * @returns {string[]}
 */
export function paletteFromPixels(data, width, height, maxColors = 8, { ignoreBlends = true } = {}) {
  // key = 15-bit quantized color; accumulate true averages per bucket.
  const buckets = new Map();
  const near = (p, q) =>
    Math.abs(data[p] - data[q]) <= NEIGHBOR_TOLERANCE &&
    Math.abs(data[p + 1] - data[q + 1]) <= NEIGHBOR_TOLERANCE &&
    Math.abs(data[p + 2] - data[q + 2]) <= NEIGHBOR_TOLERANCE &&
    data[q + 3] >= 128;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 128) continue; // skip transparent pixels
      const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      let b = buckets.get(key);
      if (!b) {
        b = { n: 0, inside: 0, r: 0, g: 0, b: 0, pixels: [] };
        buckets.set(key, b);
      }
      b.n++;
      b.pixels.push(y * width + x);
      b.r += data[i];
      b.g += data[i + 1];
      b.b += data[i + 2];
      const row = width * 4;
      if (
        x > 0 && x < width - 1 && y > 0 && y < height - 1 &&
        near(i, i - 4) && near(i, i + 4) && near(i, i - row) && near(i, i + row)
      ) {
        b.inside++;
      }
    }
  }

  const candidates = [...buckets.values()]
    .map((b) => ({
      n: b.n,
      pixels: b.pixels,
      thin: b.inside < THIN_SHARE * b.n,
      rgb: {
        r: Math.round(b.r / b.n),
        g: Math.round(b.g / b.n),
        b: Math.round(b.b / b.n),
      },
    }))
    .sort((a, b) => b.n - a.n);

  // A blend's parents can be any of the most frequent colors, thin or not:
  // text is thin, and so is a thin bar whose own edges blend with what is
  // around it. What makes a shade a blend is where its pixels are.
  // Is pixel number p within NEIGHBOR_TOLERANCE of the color rgb, and nearer
  // to it than to the shade being tested (so the shade's own pixels never
  // count as a parent's)?
  const dist2 = (p, rgb) => (data[p * 4] - rgb.r) ** 2 + (data[p * 4 + 1] - rgb.g) ** 2 + (data[p * 4 + 2] - rgb.b) ** 2;
  const like = (p, rgb, not) =>
    data[p * 4 + 3] >= 128 &&
    Math.abs(data[p * 4] - rgb.r) <= NEIGHBOR_TOLERANCE &&
    Math.abs(data[p * 4 + 1] - rgb.g) <= NEIGHBOR_TOLERANCE &&
    Math.abs(data[p * 4 + 2] - rgb.b) <= NEIGHBOR_TOLERANCE &&
    dist2(p, rgb) < dist2(p, not);
  // A parent must be told apart from the shade: more than NEIGHBOR_TOLERANCE away in some channel.
  const apart = (u, v) => Math.max(Math.abs(u.r - v.r), Math.abs(u.g - v.g), Math.abs(u.b - v.b)) > NEIGHBOR_TOLERANCE;
  // Is (x, y) inside a band of c at least two pixels across that separates a from b?
  // An edge blend is at most one pixel of any one mix across the edge, so two pixels
  // of c side by side, with a on one side and b on the other, are a real color (a
  // border, a rule, an outline), not a blend. A band that samples to one pixel of
  // its own color cannot be told from an edge blend, and is left out.
  const ownPx = (q, rgb) =>
    Math.abs(data[q * 4] - rgb.r) <= NEIGHBOR_TOLERANCE &&
    Math.abs(data[q * 4 + 1] - rgb.g) <= NEIGHBOR_TOLERANCE &&
    Math.abs(data[q * 4 + 2] - rgb.b) <= NEIGHBOR_TOLERANCE;
  const walk = (x, y, dx, dy, target, c) => {
    // Steps over c's own pixels (at most EDGE_RADIUS + 1), then at most one other pixel,
    // to a pixel like target; returns [own pixels passed, reached target].
    let run = 0;
    let other = 0;
    for (let k = 1; other < EDGE_RADIUS; k++) {
      const xx = x + dx * k;
      const yy = y + dy * k;
      if (xx < 0 || xx >= width || yy < 0 || yy >= height) return [run, false];
      const q = yy * width + xx;
      if (other === 0 && run <= EDGE_RADIUS && ownPx(q, c.rgb)) {
        run++;
        continue;
      }
      if (like(q, target, c.rgb)) return [run, true];
      other++;
    }
    return [run, false];
  };
  const band = (x, y, c, a, b) =>
    [[1, 0], [0, 1], [1, 1], [1, -1]].some(([dx, dy]) => {
      for (const [p, q] of [[a, b], [b, a]]) {
        const [r1, ok1] = walk(x, y, dx, dy, p.rgb, c);
        const [r2, ok2] = walk(x, y, -dx, -dy, q.rgb, c);
        if (ok1 && ok2 && 1 + r1 + r2 >= 2) return true;
      }
      return false;
    });
  // Do most of c's pixels have a pixel like a and one like b within EDGE_RADIUS?
  const onEdge = (c, a, b) => {
    if (!apart(c.rgb, a.rgb) || !apart(c.rgb, b.rgb)) return false;
    let hits = 0;
    for (const p of c.pixels) {
      const x = p % width;
      const y = (p - x) / width;
      let seenA = false;
      let seenB = false;
      for (let dy = -EDGE_RADIUS; dy <= EDGE_RADIUS && !(seenA && seenB); dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -EDGE_RADIUS; dx <= EDGE_RADIUS; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          const q = yy * width + xx;
          if (!seenA && like(q, a.rgb, c.rgb)) seenA = true;
          else if (!seenB && like(q, b.rgb, c.rgb)) seenB = true;
        }
      }
      if (seenA && seenB && !band(x, y, c, a, b)) hits++;
    }
    return hits >= EDGE_SHARE * c.pixels.length;
  };
  const parents = candidates.slice(0, MAX_PARENTS);
  const mixOf = (c) =>
    parents.some((a, i) => a !== c && parents.some((b, j) => j > i && b !== c && between(c.rgb, a.rgb, b.rgb) && onEdge(c, a, b)));
  const isBlend = (c) => ignoreBlends && c.thin && mixOf(c);

  const picked = [];
  for (const c of candidates) {
    if (picked.length >= maxColors) break;
    if (picked.every((p) => deltaEok(p.rgb, c.rgb) >= MIN_DISTANCE) && !isBlend(c)) {
      picked.push(c);
    }
  }
  // If the image is nearly monochrome the distance rule may under-fill;
  // relax it once rather than return a single swatch.
  if (picked.length < Math.min(4, candidates.length)) {
    for (const c of candidates) {
      if (picked.length >= maxColors) break;
      if (picked.every((p) => deltaEok(p.rgb, c.rgb) >= MIN_DISTANCE / 2) && !isBlend(c)) {
        picked.push(c);
      }
    }
  }
  return picked.map((p) => toHex(p.rgb));
}

/**
 * Does c look like a mix of a and b? True when c lies near the straight line
 * from a to b, strictly between them, in sRGB values or in linear light
 * (resampling may blend in either).
 */
export function between(c, a, b) {
  const lin = (v) => 255 * srgbToLinear(v / 255);
  const test = (f) => {
    const A = [f(a.r), f(a.g), f(a.b)];
    const B = [f(b.r), f(b.g), f(b.b)];
    const C = [f(c.r), f(c.g), f(c.b)];
    const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    if (len2 === 0) return false;
    const t = ((C[0] - A[0]) * d[0] + (C[1] - A[1]) * d[1] + (C[2] - A[2]) * d[2]) / len2;
    if (t < BLEND_T_MIN || t > 1 - BLEND_T_MIN) return false;
    const off = Math.hypot(C[0] - A[0] - t * d[0], C[1] - A[1] - t * d[1], C[2] - A[2] - t * d[2]);
    return off <= BLEND_RESIDUAL;
  };
  return test((v) => v) || test(lin);
}
