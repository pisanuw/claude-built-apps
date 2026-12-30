import { describe, expect, it } from 'vitest';
import { holeHash, parseRoute } from '../src/ui/route';

describe('routes (AC-10)', () => {
  it('#/ and an empty address play the hole last played', () => {
    for (const hash of ['', '#', '#/']) expect(parseRoute(hash)).toEqual({ kind: 'play', hole: null });
  });

  it('#/hole/1 to #/hole/7 open that hole', () => {
    for (let h = 1; h <= 7; h++) expect(parseRoute(holeHash(h))).toEqual({ kind: 'play', hole: h });
  });

  it('#/how opens "How it works" (AC-21)', () => {
    expect(parseRoute('#/how')).toEqual({ kind: 'how' });
  });

  it('#/hole/9, #/hole/0, #/hole/04 and any unknown route are not found', () => {
    for (const hash of ['#/hole/9', '#/hole/8', '#/hole/0', '#/hole/04', '#/hole/', '#/hole/3/', '#/nope', '#/how/', '#/HOW', '#hole/3', '#/HOLE/3']) {
      expect(parseRoute(hash), hash).toEqual({ kind: 'not-found' });
    }
  });
});
