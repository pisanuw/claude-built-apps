import { test } from 'node:test';
import assert from 'node:assert/strict';

import { between, paletteFromPixels } from '../src/color/extract.js';
import { deltaEok, parseHex } from '../src/color/color.js';

// A synthetic HUD: seven flat colors drawn at 576 x 324, then shrunk 4x by
// averaging, as the sampling canvas does. The shapes start and end off the
// 4-pixel grid, so every edge leaves a row of in-between pixels.
const FLAT = {
  bg: '#1e2230',
  track: '#4a4f5c',
  red: '#c8423b',
  green: '#4e9a3f',
  blue: '#3a6ea5',
  gold: '#d9a441',
  text: '#e8e4d8',
};

function hud({ outline = null, strokes = false } = {}) {
  const W = 576;
  const H = 324;
  const big = new Uint8Array(W * H * 3);
  const rect = (x0, y0, x1, y1, hex) => {
    const { r, g, b } = parseHex(hex);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) big.set([r, g, b], (y * W + x) * 3);
  };
  rect(0, 0, W, H, FLAT.bg);
  // Health: a red fill inside a grey track; three red hearts beside it.
  rect(18, 18, 318, 58, FLAT.track);
  rect(22, 22, 230, 54, FLAT.red);
  for (const x of [342, 398, 454]) rect(x, 18, x + 42, 58, FLAT.red);
  // Poison, mana and coins.
  rect(18, 90, 170, 126, FLAT.green);
  rect(198, 90, 350, 126, FLAT.blue);
  rect(378, 90, 530, 126, FLAT.gold);
  // A text block and a few small labels.
  rect(18, 162, 402, 202, FLAT.text);
  for (const x of [18, 94, 170]) rect(x, 230, x + 54, 262, FLAT.text);
  rect(230, 230, 558, 306, FLAT.track);
  rect(246, 246, 542, 290, FLAT.green);
  // Optional: thin light strokes, like small text: eight pixels wide and off the grid, so once shrunk
  // each is one column of the text color with a half-blended column on either side.
  if (strokes) {
    rect(0, 162, W, 324, FLAT.bg);
    for (let x = 22; x < 560; x += 16) rect(x, 170, x + 8, 300, FLAT.text);
  }
  // Optional: cyan lines one sample pixel wide (a real color that forms no area).
  if (outline) {
    rect(8, 308, 568, 312, outline);
    rect(8, 316, 568, 320, outline);
  }
  const w = W / 4;
  const h = H / 4;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = [0, 0, 0];
      for (let dy = 0; dy < 4; dy++)
        for (let dx = 0; dx < 4; dx++) for (let c = 0; c < 3; c++) s[c] += big[((y * 4 + dy) * W + x * 4 + dx) * 3 + c];
      out.set([Math.round(s[0] / 16), Math.round(s[1] / 16), Math.round(s[2] / 16), 255], (y * w + x) * 4);
    }
  return { data: out, w, h };
}

const isFlat = (hex) => Object.values(FLAT).some((f) => deltaEok(parseHex(f), parseHex(hex)) < 0.02);

test('the synthetic HUD does produce an edge blend when blends are kept (the old extractor)', () => {
  const { data, w, h } = hud();
  const old = paletteFromPixels(data, w, h, 8, { ignoreBlends: false });
  assert.equal(old.length, 8);
  const extra = old.filter((hex) => !isFlat(hex));
  assert.equal(extra.length, 1, `expected one in-between shade, got ${old.join(' ')}`);
});

test('extraction leaves out colors that occur only as thin blends between two others', () => {
  const { data, w, h } = hud();
  const palette = paletteFromPixels(data, w, h, 8);
  assert.equal(palette.length, 7, palette.join(' '));
  for (const hex of palette) assert.ok(isFlat(hex), `${hex} is not one of the seven colors drawn`);
  for (const f of Object.values(FLAT)) assert.ok(palette.some((hex) => deltaEok(parseHex(f), parseHex(hex)) < 0.02), `${f} is missing`);
});

test('a thin line in a color of its own is kept, and so is a mid tone with an area', () => {
  const { data, w, h } = hud({ outline: '#00e5ff' });
  const palette = paletteFromPixels(data, w, h, 10);
  assert.ok(palette.some((hex) => deltaEok(parseHex(hex), parseHex('#00e5ff')) < 0.1), palette.join(' '));
  // A grey block between black and white is between them in color, but it has an area.
  const W = 60;
  const H = 30;
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = x < 20 ? 0 : x < 40 ? 128 : 255;
      px.set([v, v, v, 255], (y * W + x) * 4);
    }
  assert.deepEqual(paletteFromPixels(px, W, H, 8), ['#000000', '#808080', '#ffffff']);
});

test('thin text keeps its own color, and the blend at its edges is left out', () => {
  const { data, w, h } = hud({ strokes: true });
  const old = paletteFromPixels(data, w, h, 8, { ignoreBlends: false });
  assert.ok(old.some((hex) => !isFlat(hex)), `the strokes should leave blends: ${old.join(' ')}`);
  const palette = paletteFromPixels(data, w, h, 8);
  for (const hex of palette) assert.ok(isFlat(hex), `${hex} is not one of the colors drawn (${palette.join(' ')})`);
  assert.ok(palette.some((hex) => deltaEok(parseHex(hex), parseHex(FLAT.text)) < 0.02), palette.join(' '));
});

test('between() recognises a mix in sRGB values or in linear light, and nothing else', () => {
  const red = parseHex('#c8423b');
  const dark = parseHex('#1e2230');
  assert.ok(between({ r: 115, g: 50, b: 54 }, red, dark)); // about half way, in sRGB values
  assert.ok(between({ r: 147, g: 54, b: 54 }, red, dark)); // half way in linear light
  assert.ok(!between(red, red, dark)); // a parent is not its own blend
  assert.ok(!between(parseHex('#3a6ea5'), red, dark)); // blue is no mix of red and dark
  assert.ok(!between(red, dark, dark));
});
