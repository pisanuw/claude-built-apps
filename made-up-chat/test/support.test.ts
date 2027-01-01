// R1.1-6: the browser floor.
import { describe, expect, it } from 'vitest';
import { TOO_OLD, missingFeatures } from '../src/support';

describe('the browser floor', () => {
  it('runs where the canvas has roundRect and Intl has Segmenter', () => {
    expect(missingFeatures({ CanvasRenderingContext2D: { prototype: { roundRect() {} } }, Intl: { Segmenter: class {} } })).toEqual([]);
  });
  it('names what is missing', () => {
    expect(missingFeatures({ CanvasRenderingContext2D: { prototype: {} }, Intl: {} })).toEqual(['canvas roundRect', 'Intl.Segmenter']);
    expect(missingFeatures({})).toEqual(['canvas roundRect', 'Intl.Segmenter']);
  });
  it('says which versions work', () => {
    expect(TOO_OLD).toContain('Safari 16, Chrome 99 or Firefox 125');
  });
});
