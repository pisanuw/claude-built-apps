// @vitest-environment jsdom
/**
 * L-1 (M5-D1, AC-43; D-77): the deploy's analytics script runs after the page's module script, so an event sent while
 * the first view is drawn waits for it. The step on a deploy-shaped copy with the real script is in e2e/m5-live.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageTrack, WAITING_MAX } from '../src/ui/app';

type W = { hintwise?: { track?: (n: string, x?: Record<string, number>) => void } };
let state: DocumentReadyState;

beforeEach(() => {
  state = 'interactive'; // the module script runs while the document is still being parsed
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => state });
  delete (window as W).hintwise;
});
afterEach(() => {
  delete (document as { readyState?: unknown }).readyState;
  delete (window as W).hintwise;
});

describe('L-1 events wait for the deploy\'s analytics script', () => {
  it('an event sent before the tracker exists goes to it once the document is parsed', () => {
    pageTrack('replay_open', { moves: 18 });
    const track = vi.fn();
    (window as W).hintwise = { track }; // hw-events.js, a deferred script after the module script
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(track.mock.calls).toEqual([['replay_open', { moves: 18 }]]);
    window.dispatchEvent(new Event('load'));
    expect(track).toHaveBeenCalledTimes(1); // sent once
  });

  it('the nearest case: with the tracker already there, the event goes at once', () => {
    const track = vi.fn();
    (window as W).hintwise = { track };
    pageTrack('hint', { hints: 1 });
    expect(track.mock.calls).toEqual([['hint', { hints: 1 }]]);
  });

  it('another form: the tracker arrives only by load; events keep their order, and at most WAITING_MAX wait', () => {
    for (let i = 0; i < WAITING_MAX + 5; i++) pageTrack('first_twist', { i });
    document.dispatchEvent(new Event('DOMContentLoaded'));
    const track = vi.fn();
    (window as W).hintwise = { track };
    window.dispatchEvent(new Event('load'));
    expect(track).toHaveBeenCalledTimes(WAITING_MAX);
    expect(track.mock.calls.map((c) => c[1].i)).toEqual([...Array(WAITING_MAX).keys()]);
  });

  it('with no tracker by load (a build without the deploy\'s script) the events are dropped, and later ones are not kept', () => {
    pageTrack('solve', { moves: 18 });
    window.dispatchEvent(new Event('load'));
    state = 'complete';
    pageTrack('solve', { moves: 19 });
    const track = vi.fn();
    (window as W).hintwise = { track };
    document.dispatchEvent(new Event('DOMContentLoaded'));
    window.dispatchEvent(new Event('load'));
    expect(track).not.toHaveBeenCalled();
  });
});
