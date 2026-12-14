import { describe, it, expect } from 'vitest';
import {
  parseColor,
  relativeLuminance,
  contrastRatio,
  styleValue,
  lastValue,
} from '../src/engine/color.js';

describe('parseColor', () => {
  it('parses 6-digit hex', () => {
    expect(parseColor('#ff8800')).toEqual({ r: 255, g: 136, b: 0 });
  });

  it('parses 3-digit shorthand hex', () => {
    expect(parseColor('#f80')).toEqual({ r: 255, g: 136, b: 0 });
  });

  it('parses rgb() and rgba()', () => {
    expect(parseColor('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30 });
    expect(parseColor('rgba(10,20,30,0.5)')).toEqual({ r: 10, g: 20, b: 30 });
  });

  it('parses named colors', () => {
    expect(parseColor('white')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseColor('BLACK')).toEqual({ r: 0, g: 0, b: 0 });
  });

  it('returns null for transparent, empty, and unsupported values', () => {
    expect(parseColor('transparent')).toBeNull();
    expect(parseColor('')).toBeNull();
    expect(parseColor(undefined)).toBeNull();
    expect(parseColor('hsl(0,0,0)')).toBeNull();
    expect(parseColor('#zz')).toBeNull();
  });

  it('clamps out-of-range rgb values', () => {
    expect(parseColor('rgb(300, -5, 20)')).toEqual({ r: 255, g: 0, b: 20 });
  });
});

describe('contrast math', () => {
  it('computes luminance of pure white and black', () => {
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0, 5);
  });

  it('gives 21:1 for black on white', () => {
    const ratio = contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 });
    expect(ratio).toBeCloseTo(21, 1);
  });

  it('is symmetric regardless of argument order', () => {
    const a = { r: 0, g: 0, b: 0 };
    const b = { r: 200, g: 200, b: 200 };
    expect(contrastRatio(a, b)).toBeCloseTo(contrastRatio(b, a), 6);
  });

  it('flags low contrast grey on white as below AA', () => {
    const ratio = contrastRatio({ r: 170, g: 170, b: 170 }, { r: 255, g: 255, b: 255 });
    expect(ratio).toBeLessThan(4.5);
  });
});

describe('styleValue', () => {
  it('extracts a declared property value', () => {
    expect(styleValue('color: red; background: blue', 'color')).toBe('red');
    expect(styleValue('color:red;background:blue', 'background')).toBe('blue');
  });

  it('is case-insensitive on the property name', () => {
    expect(styleValue('COLOR: #fff', 'color')).toBe('#fff');
  });

  it('returns null when the property is absent', () => {
    expect(styleValue('color: red', 'background-color')).toBeNull();
  });
});

// RAL.2-3: the browser uses the last declaration (an !important one first), and ignores comments.
describe('lastValue', () => {
  it('returns the last declaration of a property', () => {
    expect(lastValue('font-size:24px;font-size:1rem', 'font-size')).toBe('1rem');
    expect(lastValue('font-size: 24px', 'font-size')).toBe('24px');
    expect(lastValue('color:red', 'font-size')).toBeNull();
  });
  it('prefers the last !important declaration', () => {
    expect(lastValue('font-size:12px !important;font-size:24px', 'font-size')).toBe('12px !important');
    expect(lastValue('display:none!important;display:block;display:inline !important', 'display')).toBe('inline !important');
  });
  it('skips comments, which can hide or fake a declaration', () => {
    expect(lastValue('font-size:24px;/* small */font-size:12px', 'font-size')).toBe('12px');
    expect(lastValue('font-size:12px;/* font-size:24px */', 'font-size')).toBe('12px');
  });
  it('does not take one property for another', () => {
    expect(lastValue('font-size:24px', 'font')).toBeNull();
    expect(lastValue('background-color:#000', 'color')).toBeNull();
  });
});

// RAL.3-4: an unclosed comment runs to the end of the style, as in CSS.
describe('lastValue with an unclosed comment', () => {
  it('ignores what follows an unclosed comment', () => {
    expect(lastValue('display:none;/*x;display:block', 'display')).toBe('none');
    expect(lastValue('font-size:12px;/* a */font-size:24px;/*', 'font-size')).toBe('24px');
  });
  it('reads a 4 MB style with an unclosed comment in well under a second', () => {
    const style = 'color:#949494;' + '/*a'.repeat(Math.ceil((4 * 1024 * 1024) / 3));
    const start = performance.now();
    expect(lastValue(style, 'display')).toBeNull();
    expect(lastValue(style, 'color')).toBe('#949494');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
