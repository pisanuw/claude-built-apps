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

// Review RGP.1-1: crisp thin shapes in a mid tone that lies between two other colors of the picture,
// drawn on the 4-pixel grid (so with no blending at all), must be kept: their pixels do not sit on an
// edge between those two colors.
const mix = (a, b, t) => {
  const A = parseHex(a);
  const B = parseHex(b);
  const c = (k) => Math.round(A[k] + (B[k] - A[k]) * t).toString(16).padStart(2, '0');
  return `#${c('r')}${c('g')}${c('b')}`;
};
function scene(draw) {
  const W = 576;
  const H = 324;
  const big = new Uint8Array(W * H * 3);
  const rect = (x0, y0, x1, y1, hex) => {
    const { r, g, b } = parseHex(hex);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) big.set([r, g, b], (y * W + x) * 3);
  };
  draw(rect);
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
  return paletteFromPixels(out, w, h, 8);
}
const kept = (palette, hex) => palette.some((p) => deltaEok(parseHex(p), parseHex(hex)) < 0.03);
const { bg: BG, gold: GOLD, text: TEXT, red: RED, green: GREEN, blue: BLUE } = FLAT;
const panels = (rect) => {
  rect(20, 20, 300, 120, GOLD);
  rect(320, 20, 560, 120, TEXT);
  rect(20, 140, 300, 240, RED);
  rect(320, 140, 560, 240, BLUE);
};

test('a thin XP bar between the background and the gold, touching only the background, is kept', () => {
  const XP = mix(BG, GOLD, 0.5);
  for (const height of [8, 12]) {
    const palette = scene((rect) => {
      rect(0, 0, 576, 324, BG);
      panels(rect);
      rect(20, 280, 556, 280 + height, XP);
    });
    assert.ok(kept(palette, XP), `${height / 4} px bar: ${palette.join(' ')}`);
  }
});

test('one-pixel grey dividers on black, with a white panel elsewhere, are kept', () => {
  const palette = scene((rect) => {
    rect(0, 0, 576, 324, '#000000');
    rect(20, 20, 280, 140, '#ffffff');
    rect(300, 20, 560, 140, RED);
    rect(20, 180, 280, 300, GREEN);
    rect(300, 180, 560, 300, BLUE);
    rect(0, 160, 576, 164, '#808080');
    rect(288, 0, 292, 324, '#808080');
  });
  assert.ok(kept(palette, '#808080'), palette.join(' '));
});

test('a dark red damage segment that meets the red fill only at one end is kept', () => {
  const DMG = mix(BG, RED, 0.45);
  const palette = scene((rect) => {
    rect(0, 0, 576, 324, BG);
    rect(20, 20, 300, 120, GOLD);
    rect(320, 20, 560, 120, TEXT);
    rect(20, 140, 300, 240, GREEN);
    rect(320, 140, 560, 240, BLUE);
    rect(20, 280, 360, 288, RED);
    rect(360, 280, 556, 288, DMG);
    rect(20, 300, 120, 312, RED);
  });
  assert.ok(kept(palette, DMG), palette.join(' '));
});

test('a mid-green outline between a light green sprite and the sky is kept, though the ramp has a dark green', () => {
  const DARK = '#1f3d1a';
  const LIGHT = '#8fd37f';
  const MID = mix(DARK, LIGHT, 0.5);
  const palette = scene((rect) => {
    rect(0, 0, 576, 324, '#87ceeb');
    rect(0, 240, 576, 324, DARK);
    for (const x of [40, 200, 360]) {
      rect(x - 4, 96, x + 84, 204, MID);
      rect(x, 100, x + 80, 200, LIGHT);
    }
    rect(480, 40, 560, 80, GOLD);
  });
  assert.ok(kept(palette, MID), palette.join(' '));
});

test('grey label strokes on near-black, with a white heading elsewhere, are kept', () => {
  const palette = scene((rect) => {
    rect(0, 0, 576, 324, '#101010');
    rect(20, 20, 560, 100, '#f0f0f0');
    for (let x = 24; x < 560; x += 16) rect(x, 140, x + 8, 200, '#8a8a8a');
    rect(20, 240, 200, 300, RED);
    rect(220, 240, 400, 300, BLUE);
  });
  assert.ok(kept(palette, '#8a8a8a'), palette.join(' '));
});

test('small pips between the background and the gold are kept', () => {
  const PIP = mix(BG, GOLD, 0.6);
  const palette = scene((rect) => {
    rect(0, 0, 576, 324, BG);
    panels(rect);
    for (let x = 20; x < 540; x += 24) rect(x, 268, x + 12, 280, PIP);
  });
  assert.ok(kept(palette, PIP), palette.join(' '));
});

test('a thin real color next to its own edge blend keeps its color, and the blend goes', () => {
  // The damage segment drawn off the grid: half rows above and below blend it with the background.
  const DMG = mix(BG, RED, 0.45);
  const palette = scene((rect) => {
    rect(0, 0, 576, 324, BG);
    panels(rect);
    rect(20, 278, 556, 290, DMG); // 3 sample rows: half, full, half
  });
  assert.ok(kept(palette, DMG), palette.join(' '));
  for (const hex of palette) assert.ok([BG, GOLD, TEXT, RED, BLUE, DMG].some((f) => deltaEok(parseHex(f), parseHex(hex)) < 0.03), `${hex} was not drawn (${palette.join(' ')})`);
});

// Review RGP.2-1: a mid-tone band that separates the two colors it lies between is a real color
// when it is at least two sample pixels across; an edge blend is one pixel of any one mix.
test('a grey dialog border two sample pixels across, between a dark panel and a light scene, is kept', () => {
  // A 20-px border in a 1280-px screenshot: 9 pixels here, two full sample pixels and a quarter.
  const BORDER = '#7a7a7a';
  const palette = scene((rect) => {
    rect(0, 0, 576, 324, '#d6d6d6');
    rect(27, 171, 549, 180, BORDER);
    rect(27, 180, 549, 311, '#202020');
    rect(27, 171, 36, 311, BORDER);
    rect(540, 171, 549, 311, BORDER);
    rect(36, 27, 189, 135, RED);
    rect(211, 27, 364, 135, BLUE);
    rect(387, 27, 540, 135, GOLD);
  });
  assert.ok(kept(palette, BORDER), palette.join(' '));
});

test('a mid-tone rule two sample pixels across, between a light header and the dark body, is kept', () => {
  // An 18-px rule in a 1280-px screenshot, on the sample grid.
  const RULE = mix(TEXT, BG, 0.5);
  const palette = scene((rect) => {
    rect(0, 0, 576, 68, TEXT);
    rect(0, 68, 576, 76, RULE);
    rect(0, 76, 576, 324, BG);
    rect(36, 117, 189, 252, RED);
    rect(211, 117, 364, 252, BLUE);
    rect(387, 117, 540, 252, GOLD);
  });
  assert.ok(kept(palette, RULE), palette.join(' '));
});

test('a sprite outline two sample pixels across, the mid shade between the sprite and the sky, is kept', () => {
  // An 18-px outline in a 1280-px screenshot, on the sample grid on every side. Off the grid it
  // samples to one pixel of its own color on some sides, and like an edge blend it is left out.
  const SKY = '#101830';
  const FILL = '#a0e0f0';
  const OUT = mix(SKY, FILL, 0.5);
  const palette = scene((rect) => {
    rect(0, 0, 576, 324, SKY);
    for (const x of [36, 172, 308]) {
      rect(x, 88, x + 108, 232, OUT);
      rect(x + 8, 96, x + 100, 224, FILL);
    }
    rect(452, 44, 540, 132, GOLD);
    rect(452, 180, 540, 268, RED);
  });
  assert.ok(kept(palette, OUT), palette.join(' '));
});

test('a shallow edge still leaves its blends out', () => {
  // A red slab whose top edge climbs 2 degrees: every sample column has its own mix of red and
  // the background, in long runs along the edge.
  const W = 576;
  const H = 324;
  const big = new Uint8Array(W * H * 3);
  const put = (x, y, hex) => {
    const { r, g, b } = parseHex(hex);
    big.set([r, g, b], (y * W + x) * 3);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, BG);
  for (let x = 0; x < W; x++) for (let y = Math.round(150 + x * Math.tan((2 * Math.PI) / 180)); y < H; y++) put(x, y, RED);
  for (let y = 20; y < 100; y++) for (let x = 20; x < 200; x++) put(x, y, BLUE);
  for (let y = 20; y < 100; y++) for (let x = 380; x < 556; x++) put(x, y, GOLD);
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
  const drawn = [BG, RED, BLUE, GOLD];
  const old = paletteFromPixels(out, w, h, 8, { ignoreBlends: false });
  assert.ok(old.some((hex) => !kept(drawn, hex)), `the edge should leave blends: ${old.join(' ')}`);
  const palette = paletteFromPixels(out, w, h, 8);
  for (const hex of palette) assert.ok(kept(drawn, hex), `${hex} was not drawn (${palette.join(' ')})`);
});
