/**
 * AC-82 (CR-3): every brick's outline, studs and flag marks reach 3:1
 * against the fill they are drawn on, whatever the brick's colour, in both
 * themes. (a) one function, `edgeColour`; (b) the 16 palette colours times
 * the light and the dark token values, against each fill and the 3D views'
 * side shades; (d) the draw lists of the layer view, the isometric view and
 * the step drawings carry its colour for outlines, studs and the flags of
 * AC-36, and `paint` and `paintIso` draw with it. (c), AC-12's test against
 * the canvas background, stays in test/theme.test.ts, unchanged. (e) is the
 * Playwright step in e2e/m3.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PALETTE } from '../src/core/palette';
import type { Step } from '../src/core/steps';
import { contrast, edgeColour, FLAG_RED, INK_DARK, INK_LIGHT, luminance, MIN_CONTRAST, mix, rgbOf, shade, SIDE_SHADE, type ThemeColours } from '../src/ui/contrast';
import { isoDisplayList, paintIso } from '../src/ui/iso';
import { layerDrawList, LIGHT_THEME, paint, PLACED_MIX, stepDrawList, type Flag } from '../src/ui/layer-view';
import { brick } from './helpers';

const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = (re: RegExp): Record<string, string> => Object.fromEntries([...(css.match(re)?.[1] ?? '').matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
const lightTokens = tokens(/:root\s*\{([^}]*)\}/);
const darkTokens = { ...lightTokens, ...tokens(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/) };
const theme = (t: Record<string, string>): ThemeColours => ({ canvas: t['--canvas-bg'], outline: t['--brick-outline'], below: t['--layer-below'] });
const THEMES: [string, ThemeColours][] = [
  ['light', theme(lightTokens)],
  ['dark', theme(darkTokens)],
];

/** A context that records each drawing call with the style it is drawn in. */
function recorder() {
  const calls: { op: string; colour: string; width?: number; dashed?: boolean }[] = [];
  let dash = false;
  const ctx = {
    canvas: { width: 200, height: 200 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    setTransform: () => undefined,
    fillRect: () => calls.push({ op: 'fillRect', colour: ctx.fillStyle }),
    strokeRect: () => calls.push({ op: 'outline', colour: ctx.strokeStyle, width: ctx.lineWidth, dashed: dash }),
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    closePath: () => undefined,
    rect: () => undefined,
    clip: () => calls.push({ op: 'clip', colour: '' }),
    save: () => undefined,
    restore: () => calls.push({ op: 'restore', colour: '' }),
    setLineDash: (d: number[]) => (dash = d.length > 0),
    arc: () => undefined,
    ellipse: () => undefined,
    fill: () => calls.push({ op: 'fill', colour: ctx.fillStyle }),
    stroke: () => calls.push({ op: 'stroke', colour: ctx.strokeStyle, width: ctx.lineWidth, dashed: dash }),
    fillText: () => calls.push({ op: 'text', colour: ctx.fillStyle }),
  };
  return { ctx, calls };
}

describe('AC-82 (a), (b): one colour function, 3:1 against every fill in both themes', () => {
  it('the tokens are read from the stylesheet, and the red of the hatch is the --flag-red token', () => {
    expect(THEMES.map(([, t]) => t.outline)).toEqual(['#1b1d21', '#f2f3f5']);
    expect(lightTokens['--flag-red']).toBe(FLAG_RED);
    expect(LIGHT_THEME).toEqual(theme(lightTokens));
  });

  it('16 colours times 2 themes: the colour drawn reaches 3:1 against the fill, and against the side-face shades of the 3D views', () => {
    let pairs = 0;
    for (const [name, t] of THEMES) {
      for (const p of PALETTE) {
        for (const fill of [p.hex, shade(p.hex, SIDE_SHADE.left), shade(p.hex, SIDE_SHADE.right)]) {
          const e = edgeColour(fill, t);
          expect(contrast(e, fill), `${name}: ${p.name} ${fill}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
        }
        pairs += 1;
      }
    }
    expect(pairs).toBe(32);
  });

  it('uses the outline token where it reaches 3:1, and otherwise the ink with more contrast: CR-3\'s cases', () => {
    const [[, light], [, dark]] = THEMES;
    const hex = (name: string) => PALETTE.find((p) => p.name === name)!.hex;
    expect(edgeColour(hex('Tan'), light)).toBe(light.outline);
    expect(edgeColour(hex('Black'), light)).toBe(INK_LIGHT);
    expect(edgeColour(hex('Dark Blue'), light)).toBe(INK_LIGHT);
    expect(edgeColour(hex('Black'), dark)).toBe(dark.outline);
    expect(edgeColour(hex('White'), dark)).toBe(INK_DARK);
    expect(edgeColour(hex('Yellow'), dark)).toBe(INK_DARK);
    // The two inks: one of them reaches at least 4.3:1 against any colour (the worst case is a mid grey).
    for (let v = 0; v <= 255; v += 1) {
      const g = `rgb(${v}, ${v}, ${v})`;
      expect(Math.max(contrast(INK_DARK, g), contrast(INK_LIGHT, g))).toBeGreaterThan(4.3);
    }
  });

  it("the hatch's red reaches 3:1 against every colour it touches: the hatch's outer tone, on every fill and shade in both themes", () => {
    for (const [, t] of THEMES) {
      for (const p of PALETTE) {
        for (const fill of [p.hex, shade(p.hex, SIDE_SHADE.left), shade(p.hex, SIDE_SHADE.right)]) {
          expect(contrast(FLAG_RED, edgeColour(fill, t)), `${p.name} ${fill}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
        }
      }
    }
  });

  it('reads #rrggbb, #rgb and rgb(); computes WCAG luminance and contrast', () => {
    expect(rgbOf('#1e5aa8')).toEqual([30, 90, 168]);
    expect(rgbOf('#fff')).toEqual([255, 255, 255]);
    expect(rgbOf('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
    expect(rgbOf('rgba(4,5,6,0.5)')).toEqual([4, 5, 6]);
    expect(rgbOf('nonsense')).toEqual([0, 0, 0]);
    expect(luminance('#ffffff')).toBeCloseTo(1, 6);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 6);
    expect(contrast('#777777', '#777777')).toBe(1);
    expect(mix('#000000', '#ffffff', 0.5)).toBe('rgb(128, 128, 128)');
    expect(shade('#ffffff', 0.5)).toBe('rgb(128, 128, 128)');
  });
});

describe('AC-82 (d): the draw lists carry the colour, for outlines, studs and the flags of AC-36', () => {
  const flags: (Flag | null)[] = [null, 'floating', 'hung', 'weak'];

  it('the layer view: a brick of each of the 16 colours, with each flag, in both themes; paint draws its outline, studs and marks in that colour', () => {
    for (const [name, t] of THEMES) {
      for (const p of PALETTE) {
        for (const flag of flags) {
          const b = brick(0, 0, 0, 2, 2, p.index);
          const list = layerDrawList([b], { w: 2, d: 2, h: 1 }, 0, { theme: t, flags: [flag] });
          const item = list.bricks[0];
          expect(item.edge, `${name} ${p.name} ${flag}`).toBe(edgeColour(p.hex, t));
          expect(item.fill).toBe(p.hex);
          expect(item.flag).toBe(flag);
          expect(item.dot !== null).toBe(flag === 'weak');
          const { ctx, calls } = recorder();
          paint(ctx as unknown as CanvasRenderingContext2D, list, t, 10, 4);
          const marks = calls.filter((c) => c.op === 'outline' || c.op === 'stroke' || c.op === 'fill' || c.op === 'text');
          // Every stroke on the brick is its edge colour, except the hatch's inner red tone.
          for (const c of marks) {
            if (c.op === 'stroke' && c.colour === FLAG_RED) continue;
            expect(c.colour, `${name} ${p.name} ${flag} ${c.op}`).toBe(item.edge);
          }
          const outline = calls.find((c) => c.op === 'outline')!;
          expect(outline.dashed).toBe(flag === 'hung');
          expect(calls.filter((c) => c.op === 'stroke' && c.colour === FLAG_RED).length > 0).toBe(flag === 'floating');
          expect(calls.some((c) => c.op === 'fill' && c.colour === item.edge)).toBe(flag === 'weak');
          // Four studs, each a stroke in the edge colour.
          expect(calls.filter((c) => c.op === 'stroke' && c.width === 1 && c.colour === item.edge)).toHaveLength(4);
        }
      }
    }
  });

  it('the isometric view: every face carries edgeColour of its own fill (the top and the two shaded sides), with each flag, 16 colours, both themes; paintIso draws its edges, stud and marks in it', () => {
    for (const [name, t] of THEMES) {
      for (const p of PALETTE) {
        for (const flag of flags) {
          const cells = isoDisplayList([brick(0, 0, 0, 2, 2, p.index)], { w: 2, d: 2, h: 1 }, { turn: 0, maxLayer: 0 }, { theme: t, flags: [flag] });
          for (const c of cells) {
            expect(c.flag).toBe(flag);
            for (const f of c.faces) {
              const fill = f.kind === 'top' ? p.hex : shade(p.hex, SIDE_SHADE[f.kind]);
              expect(f.fill).toBe(fill);
              expect(f.edge, `${name} ${p.name} ${f.kind}`).toBe(edgeColour(fill, t));
            }
          }
          // The weak join's dot is on one cell: the one at the brick's centre (rounded down).
          expect(cells.filter((c) => c.dot).map((c) => [c.x, c.y])).toEqual(flag === 'weak' ? [[0, 0]] : []);
          const { ctx, calls } = recorder();
          paintIso(ctx as unknown as CanvasRenderingContext2D, cells, { canvas: t.canvas }, 10, 2);
          const edges = new Set(cells.flatMap((c) => c.faces.map((f) => f.edge)));
          for (const c of calls.filter((k) => k.op === 'stroke')) {
            if (c.colour === FLAG_RED) continue;
            expect(edges.has(c.colour), `${name} ${p.name} ${flag}`).toBe(true);
          }
          expect(calls.some((c) => c.op === 'stroke' && c.dashed)).toBe(flag === 'hung');
          expect(calls.some((c) => c.colour === FLAG_RED)).toBe(flag === 'floating');
        }
      }
    }
  });

  it('the step drawing: new bricks bold, numbered, in their own fill; bricks placed before light, each with edgeColour of the fill drawn', () => {
    for (const [, t] of THEMES) {
      for (const p of PALETTE) {
        const steps: Step[] = [
          { layer: 0, hanging: false, bricks: [brick(0, 0, 0, 1, 1, p.index)] },
          { layer: 0, hanging: false, bricks: [brick(1, 0, 0, 1, 1, p.index), brick(2, 0, 0, 1, 1, p.index)] },
        ];
        const list = stepDrawList(steps, 1, { w: 3, d: 1, h: 1 }, t);
        const [placed, a, b] = list.bricks;
        expect([placed.style, a.style, b.style]).toEqual(['placed', 'new', 'new']);
        expect([a.number, b.number, placed.number]).toEqual([1, 2, null]);
        expect(placed.fill).toBe(mix(p.hex, t.canvas, PLACED_MIX));
        for (const item of list.bricks) expect(contrast(item.edge, item.fill)).toBeGreaterThanOrEqual(MIN_CONTRAST);
        const { ctx, calls } = recorder();
        paint(ctx as unknown as CanvasRenderingContext2D, list, t, 10, 4);
        expect(calls.filter((c) => c.op === 'outline').map((c) => c.width)).toEqual([2, 4, 4]);
        expect(calls.filter((c) => c.op === 'text').map((c) => c.colour)).toEqual([a.edge, b.edge]);
      }
    }
  });
});
