import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseHex,
  toHex,
  relativeLuminance,
  contrastRatio,
  rgbToOklab,
  oklabToLinear,
  linearToRgb,
  rgbToOklch,
  oklchToRgb,
  deltaEok,
} from '../src/color/color.js';
import { CVD_TYPES, simulateColor } from '../src/color/cvd.js';
import { suggestFix, findConfusions, planFixes } from '../src/color/analyze.js';

test('parseHex accepts common forms and rejects junk', () => {
  assert.deepEqual(parseHex('#ff0000'), { r: 255, g: 0, b: 0 });
  assert.deepEqual(parseHex('ff0000'), { r: 255, g: 0, b: 0 });
  assert.deepEqual(parseHex('#F80'), { r: 255, g: 136, b: 0 });
  assert.equal(parseHex('#ff00'), null);
  assert.equal(parseHex('red'), null);
  assert.equal(toHex({ r: 255, g: 136, b: 0 }), '#ff8800');
});

test('WCAG luminance and contrast match the spec anchors', () => {
  assert.equal(relativeLuminance({ r: 255, g: 255, b: 255 }), 1);
  assert.equal(relativeLuminance({ r: 0, g: 0, b: 0 }), 0);
  assert.ok(Math.abs(relativeLuminance(parseHex('#ff0000')) - 0.2126) < 1e-9);
  assert.equal(contrastRatio(parseHex('#ffffff'), parseHex('#000000')), 21);
  // Order independence
  const a = parseHex('#123456');
  const b = parseHex('#fedcba');
  assert.equal(contrastRatio(a, b), contrastRatio(b, a));
});

test('OKLab round-trips sRGB within 1/255 per channel', () => {
  const samples = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#123456', '#c0392b', '#7f8c8d', '#f1c40f'];
  for (const hex of samples) {
    const rgb = parseHex(hex);
    const back = linearToRgb(
      oklabToLinear(rgbToOklab(rgb)).map((c) => Math.min(1, Math.max(0, c)))
    );
    assert.ok(Math.abs(back.r - rgb.r) <= 1, hex + ' r');
    assert.ok(Math.abs(back.g - rgb.g) <= 1, hex + ' g');
    assert.ok(Math.abs(back.b - rgb.b) <= 1, hex + ' b');
  }
});

test('OKLab anchors: white is L=1 neutral, black is L=0', () => {
  const w = rgbToOklab({ r: 255, g: 255, b: 255 });
  assert.ok(Math.abs(w.L - 1) < 0.001 && Math.abs(w.a) < 0.001 && Math.abs(w.b) < 0.001);
  const k = rgbToOklab({ r: 0, g: 0, b: 0 });
  assert.ok(Math.abs(k.L) < 0.001);
});

test('oklchToRgb clamps out-of-gamut chroma while preserving hue', () => {
  const { rgb, clipped } = oklchToRgb({ L: 0.7, C: 0.5, H: 145 });
  assert.equal(clipped, true);
  const back = rgbToOklch(rgb);
  assert.ok(Math.abs(back.H - 145) < 2, 'hue preserved, got ' + back.H);
});

test('CVD matrices preserve white and neutral gray', () => {
  for (const t of CVD_TYPES) {
    const w = simulateColor({ r: 255, g: 255, b: 255 }, t.id);
    assert.ok(
      Math.abs(w.r - 255) <= 2 && Math.abs(w.g - 255) <= 2 && Math.abs(w.b - 255) <= 2,
      t.id + ' white -> ' + JSON.stringify(w)
    );
    const g = simulateColor({ r: 128, g: 128, b: 128 }, t.id);
    assert.ok(
      Math.abs(g.r - 128) <= 3 && Math.abs(g.g - 128) <= 3 && Math.abs(g.b - 128) <= 3,
      t.id + ' gray -> ' + JSON.stringify(g)
    );
  }
});

test('red and green collapse under deuteranopia and protanopia', () => {
  const red = parseHex('#e74c3c');
  const green = parseHex('#27ae60');
  const base = deltaEok(red, green);
  const dDeut = deltaEok(simulateColor(red, 'deuteranopia'), simulateColor(green, 'deuteranopia'));
  assert.ok(dDeut < base * 0.45, `deuteranopia: ${dDeut.toFixed(3)} vs base ${base.toFixed(3)}`);
  // Protanopes darken reds, so a lightness gap remains; still a large drop.
  const dProt = deltaEok(simulateColor(red, 'protanopia'), simulateColor(green, 'protanopia'));
  assert.ok(dProt < base * 0.65, `protanopia: ${dProt.toFixed(3)} vs base ${base.toFixed(3)}`);
  // Blue stays separable from red under red-green deficiencies.
  const blue = parseHex('#2980b9');
  const d2 = deltaEok(simulateColor(red, 'deuteranopia'), simulateColor(blue, 'deuteranopia'));
  assert.ok(d2 > 0.15, 'red vs blue survives deuteranopia: ' + d2.toFixed(3));
});

test('suggestFix reaches the target and keeps hue', () => {
  const fix = suggestFix('#c0392b', '#7f8c8d', 4.5);
  assert.ok(fix, 'a fix exists');
  const got = contrastRatio(parseHex(fix.hex), parseHex('#7f8c8d'));
  assert.ok(got >= 4.5 - 1e-6, 'ratio ' + got);
  const h0 = rgbToOklch(parseHex('#c0392b')).H;
  const h1 = rgbToOklch(parseHex(fix.hex)).H;
  const dh = Math.min(Math.abs(h0 - h1), 360 - Math.abs(h0 - h1));
  assert.ok(dh < 8, 'hue drift ' + dh.toFixed(1));
});

test('suggestFix returns the color unchanged when it already passes', () => {
  const fix = suggestFix('#ffffff', '#000000', 4.5);
  assert.equal(fix.direction, 'none');
  assert.equal(fix.deltaL, 0);
});

test('suggestFix admits impossibility: 7:1 against a worst-case mid gray', () => {
  // #757575 has relative luminance ~0.179; max contrast against ANY color
  // is ~4.6, so AAA normal (7:1) is unreachable.
  const fix = suggestFix('#c0392b', '#757575', 7);
  assert.equal(fix, null);
});

test('findConfusions flags red/green, not white pairs', () => {
  const res = findConfusions(['#e74c3c', '#27ae60', '#ffffff']);
  assert.ok(res.length >= 1);
  const rg = res.find((p) => p.i === 0 && p.j === 1);
  assert.ok(rg, 'red/green pair flagged');
  assert.ok(['deuteranopia', 'protanopia', 'deuteranomaly', 'protanomaly', 'achromatopsia'].includes(rg.worst.typeId));
  const withWhite = res.filter((p) => p.i === 2 || p.j === 2);
  assert.equal(withWhite.length, 0, 'white stays distinct from both');
});

// Copies of the presets in src/components/PaletteBench.jsx (JSX, so node
// cannot import it directly).
const PRESETS = [
  { name: 'Forest platformer', bg: 0, hexes: ['#1b2a20', '#3e8948', '#d95763', '#f4d35e', '#4e91d9', '#8a6f4d', '#e8e3d3'] },
  { name: 'Neon arcade', bg: 0, hexes: ['#0d0221', '#ff2975', '#00f0ff', '#ffd400', '#7a04eb', '#f8f8f2'] },
  { name: 'Red/green trap', bg: 0, hexes: ['#262626', '#e74c3c', '#27ae60', '#f1c40f', '#ecf0f1'] },
];

const band = (d) => (d < 0.04 ? 2 : d < 0.1 ? 1 : 0);
const views = (a, b) => [
  ['typical', deltaEok(a, b)],
  ...CVD_TYPES.map((t) => [t.id, deltaEok(simulateColor(a, t.id), simulateColor(b, t.id))]),
];

// What the fix studio's Apply button does: replace color i with the suggestion.
function applySuggestion(hexes, bg, i, target) {
  const fix = suggestFix(hexes[i], hexes[bg], target, { palette: hexes, index: i });
  const next = hexes.slice();
  if (fix?.hex) next[i] = fix.hex;
  return { fix, next };
}

test('Red/green trap: applying the suggested red creates no CRITICAL confusion', () => {
  const { hexes, bg } = PRESETS[2];
  const { fix, next } = applySuggestion(hexes, bg, 1, 4.5);
  const critical = findConfusions(next).filter((c) => c.severity === 'critical');
  assert.deepEqual(
    critical.map((c) => `${next[c.i]}/${next[c.j]} under ${c.worst.typeId}`),
    [],
    'no pair may become nearly identical under any vision type'
  );
  // Every lightness of this red that reaches 4.5:1 lands on the green's
  // luminance (or past it, into protanopia), so the studio must say so.
  assert.equal(fix.hex, null);
  assert.equal(fix.conflict.hex, '#27ae60');
  assert.equal(fix.conflict.label, 'Achromatopsia');
});

test('suggestions never push any pair into a worse confusion band, across presets and targets', () => {
  let offered = 0;
  for (const { name, hexes, bg } of PRESETS) {
    for (const target of [3, 4.5, 7]) {
      const criticalBefore = new Set(
        findConfusions(hexes).filter((c) => c.severity === 'critical').map((c) => `${c.i}-${c.j}`)
      );
      hexes.forEach((hex, i) => {
        if (i === bg || contrastRatio(parseHex(hex), parseHex(hexes[bg])) >= target) return;
        const { fix, next } = applySuggestion(hexes, bg, i, target);
        if (!fix?.hex) return;
        offered++;
        const where = `${name} @${target}: ${hex} -> ${fix.hex}`;
        assert.ok(contrastRatio(parseHex(fix.hex), parseHex(hexes[bg])) >= target, where + ' meets target');
        hexes.forEach((other, j) => {
          if (j === i) return;
          const before = views(parseHex(hex), parseHex(other));
          const after = views(parseHex(fix.hex), parseHex(other));
          after.forEach(([id, d], v) => {
            assert.ok(band(d) <= band(before[v][1]), `${where} vs ${other} worse under ${id}: ${d.toFixed(3)}`);
          });
        });
        for (const c of findConfusions(next)) {
          if (c.severity === 'critical') {
            assert.ok(criticalBefore.has(`${c.i}-${c.j}`), `${where} adds critical ${next[c.i]}/${next[c.j]}`);
          }
        }
      });
    }
  }
  assert.ok(offered >= 5, 'still offers fixes where a safe one exists, got ' + offered);
});

test('suggestFix with palette context will not break a contrast pair that already passes', () => {
  // #595959 fails 4.5:1 on black but passes against #eeeeee; any gray light
  // enough for 4.5:1 on black falls below 4.5:1 against #eeeeee.
  const palette = ['#000000', '#595959', '#eeeeee'];
  assert.ok(contrastRatio(parseHex('#595959'), parseHex('#eeeeee')) >= 4.5);
  assert.ok(suggestFix('#595959', '#000000', 4.5).hex, 'a contrast-only fix exists');
  const fix = suggestFix('#595959', '#000000', 4.5, { palette, index: 1 });
  assert.equal(fix.hex, null);
  assert.equal(fix.conflict.hex, '#eeeeee');
  assert.equal(fix.conflict.label, 'Contrast');
});

test('planFixes judges each fix against the user\'s own palette, and names the pairs that stay alike', () => {
  // The guide's HUD palette after the green was lightened. Red and blue already look nearly identical
  // under achromatopsia (0.021); both fixes land on 4.5:1, so on the same luminance, and keep them so.
  // That is no worse than the palette the user has (review RGP.1-2, option a), so both go in.
  const palette = ['#1e2230', '#c8423b', '#7bc96f', '#3a6ea5', '#d9a441', '#e8e4d8'];
  const plan = planFixes(palette, 0, 4.5, [1, 3]);
  assert.deepEqual(plan.applied.map((a) => [a.index, a.from, a.hex]), [[1, '#c8423b', '#e55c53'], [3, '#3a6ea5', '#588cc5']]);
  assert.deepEqual(plan.skipped, []);
  assert.equal(plan.still.length, 1);
  assert.deepEqual([plan.still[0].i, plan.still[0].j, plan.still[0].label, plan.still[0].severity], [1, 3, 'Achromatopsia', 'critical']);
  assert.deepEqual(plan.palette, ['#1e2230', '#e55c53', '#7bc96f', '#588cc5', '#d9a441', '#e8e4d8']);
  assert.equal(palette[1], '#c8423b'); // the input is not changed
});

test('planFixes still skips a fix that would make a pair worse than in the user\'s palette, and says why', () => {
  // The default "Forest platformer" preset at 4.5:1: the brown's fix cannot go in once the green and pink are in.
  const palette = ['#1b2a20', '#3e8948', '#d95763', '#f4d35e', '#4e91d9', '#8a6f4d', '#e8e3d3'];
  const plan = planFixes(palette, 0, 4.5, [1, 2, 5]);
  assert.deepEqual(plan.applied.map((a) => a.index), [1, 2]);
  assert.equal(plan.skipped.length, 1);
  assert.equal(plan.skipped[0].index, 5);
  assert.deepEqual(plan.skipped[0].after, [1, 2]);
  assert.ok(plan.skipped[0].conflict);
});

test('planFixes never leaves a pair worse than in the user\'s palette, under any view or in contrast', () => {
  const VIEWS = [null, ...CVD_TYPES.map((t) => t.id)];
  const band = (d) => (d < 0.04 ? 2 : d < 0.1 ? 1 : 0);
  const dist = (a, b, v) => (v ? deltaEok(simulateColor(a, v), simulateColor(b, v)) : deltaEok(a, b));
  const cases = [
    [['#1e2230', '#c8423b', '#7bc96f', '#3a6ea5', '#d9a441', '#e8e4d8'], 4.5],
    [['#1b2a20', '#3e8948', '#d95763', '#f4d35e', '#4e91d9', '#8a6f4d', '#e8e3d3'], 4.5],
    [['#1b2a20', '#3e8948', '#d95763', '#f4d35e', '#4e91d9', '#8a6f4d', '#e8e3d3'], 7],
    [['#262626', '#e74c3c', '#27ae60', '#f1c40f', '#ecf0f1'], 4.5],
  ];
  for (const [pal, target] of cases) {
    const failing = pal.map((_, i) => i).filter((i) => i !== 0 && contrastRatio(parseHex(pal[i]), parseHex(pal[0])) < target);
    const { palette: out } = planFixes(pal, 0, target, failing);
    const A = pal.map(parseHex);
    const B = out.map(parseHex);
    for (let i = 0; i < A.length; i++)
      for (let j = i + 1; j < A.length; j++) {
        for (const v of VIEWS) assert.ok(band(dist(B[i], B[j], v)) <= band(dist(A[i], A[j], v)), `${pal.join(' ')}: ${out[i]}/${out[j]} under ${v}`);
        if (contrastRatio(A[i], A[j]) >= target) assert.ok(contrastRatio(B[i], B[j]) >= target);
      }
  }
});

test('planFixes applies every fix that still fits, and a single fix as suggestFix gives it', () => {
  const palette = ['#1e2230', '#c8423b', '#7bc96f', '#3a6ea5', '#d9a441', '#e8e4d8'];
  const one = planFixes(palette, 0, 4.5, [3]);
  assert.deepEqual(one.applied.map((a) => a.hex), ['#588cc5']);
  assert.equal(one.applied[0].hex, suggestFix(palette[3], palette[0], 4.5, { palette, index: 3 }).hex);
  assert.deepEqual(one.skipped, []);
  // Every applied fix meets the target, and none makes a pair near identical that was not.
  for (const pal of [palette, ['#1b2a20', '#3e8948', '#d95763', '#f4d35e', '#4e91d9', '#8a6f4d', '#e8e3d3']]) {
    const failing = pal.map((_, i) => i).filter((i) => i !== 0 && contrastRatio(parseHex(pal[i]), parseHex(pal[0])) < 4.5);
    const plan = planFixes(pal, 0, 4.5, failing);
    assert.equal(plan.applied.length + plan.skipped.length, failing.length);
    for (const a of plan.applied) assert.ok(contrastRatio(parseHex(a.hex), parseHex(pal[0])) >= 4.5);
    const critical = (hexes) => findConfusions(hexes).filter((c) => c.severity === 'critical').length;
    assert.ok(critical(plan.palette) <= critical(pal));
  }
});
