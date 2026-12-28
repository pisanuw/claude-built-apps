// @vitest-environment jsdom
/**
 * The hint search (SPEC.md section 5.5) and Hint on the page: AC-31 to AC-34, S3-2 (a push hint), R2.1-3 (Start again
 * resets the kept hint count). The search is pinned to goeritz.py's `search` by test/fixtures/hints.json, which
 * scripts/make-hint-fixtures.py writes from copies of the reference (the 150 positions of hints.py).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apply, faceOf, faces, increases, key, litMoves, size, START, WAY, type Diagram, type Move } from '../src/engine/engine';
import { hintFor, keyString, LIMIT, lineOf, search, tokensAlong, type Hint } from '../src/engine/search';
import { LOOKING, mount, type App, type Deps } from '../src/ui/app';
import { answer, defaultHinter, localHinter, workerHinter, type Asked, type Hinter, type HintRequest } from '../src/ui/hints';
import { KEY } from '../src/ui/store';
import { readJson } from './helpers';

interface Found {
  found: boolean;
  length: number | null;
  seen: number;
}
interface HintFixture {
  made: string;
  engine_sha256: string;
  goeritz_sha256: string;
  hints_sha256: string;
  summary: string[];
  start: Found;
  small_limits: Record<string, Found>;
  positions: ({ line: string; crossings: number } & Found)[];
}
const fixture = readJson<HintFixture>('test/fixtures/hints.json');
const tokensOf = (line: string) => (line ? line.split('-') : []);
const lastOf = (line: string) => {
  const l = lineOf(START, tokensOf(line)) as Diagram[];
  return l[l.length - 1];
};

/** Plays a way of tokens from a diagram: every move legal, never above the cap; the circle at the end. */
function playsToCircle(from: Diagram, way: readonly string[], cap: number): boolean {
  let d = from;
  for (const t of way) {
    const r = apply(d, t, cap);
    if (!r.ok) return false;
    d = r.diagram;
  }
  return d.theta.length === 0;
}

// Each position's hint, computed once (the search is the slow part) and used by the page's tests below.
const hintsOf = new Map<string, Hint>();

describe('the search is goeritz.py\'s, position for position (test/fixtures/hints.json)', () => {
  it('the fixture was made from the reference files committed beside the script', () => {
    const sha = (f: string) => createHash('sha256').update(fs.readFileSync(`scripts/reference/${f}`)).digest('hex');
    expect(fixture.engine_sha256).toBe(sha('engine.py'));
    expect(fixture.goeritz_sha256).toBe(sha('goeritz.py'));
    expect(fixture.hints_sha256).toBe(sha('hints.py'));
    // the script checked its 150 positions against what hints.py printed in the spec's research
    expect(fixture.summary).toEqual(fs.readFileSync('scripts/reference/hint-output.txt', 'utf8').split('\n').slice(0, 3));
    expect(fixture.summary[0]).toBe('positions 150 no way found 0');
    expect(fixture.positions).toHaveLength(150);
  });

  it('from the start: 18 moves, 16,163 positions looked at (goeritz-output.txt section 3), never above 12', () => {
    const r = search(START, 12);
    expect(r.seen).toBe(fixture.start.seen);
    expect(r.seen).toBe(16163);
    expect(r.keys).toHaveLength(18);
    const way = tokensAlong(START, r.keys as string[], 12);
    expect(playsToCircle(START, way, 12)).toBe(true);
  });

  it('small limits stop the search as the reference does', () => {
    for (const [limit, want] of Object.entries(fixture.small_limits)) {
      const r = search(START, 12, Number(limit));
      expect(r.keys).toBeNull();
      expect(want.found).toBe(false);
      expect(r.seen).toBe(want.seen);
    }
  });

  it('AC-32: each of the 150 seeded positions (11 to 14 crossings) has a way, found after as many positions as in Python', () => {
    expect(Math.max(...fixture.positions.map((p) => p.crossings))).toBe(14);
    for (const p of fixture.positions) {
      const d = lastOf(p.line);
      expect(size(d)).toBe(p.crossings);
      const cap = Math.max(12, size(d));
      const r = search(d, cap);
      expect(r.seen, p.line).toBe(p.seen);
      expect(r.keys?.length, p.line).toBe(p.length);
      const way = tokensAlong(d, r.keys as string[], cap);
      expect(playsToCircle(d, way, cap), p.line).toBe(true);
      hintsOf.set(p.line, { back: 0, way });
    }
  }, 120_000);

  it('keyString is the canonical key, one character a byte', () => {
    const k = key(START);
    const s = keyString(START);
    expect(s.length).toBe(k.length);
    expect([...s].map((c) => c.charCodeAt(0))).toEqual([...k]);
    expect(keyString({ theta: [], outer: null })).toBe('');
    expect(search({ theta: [], outer: null }, 12)).toEqual({ keys: [], seen: 1 });
  });

  it('AC-33: when the position has no way within the limit, the newest earlier one that has one, and how far back', () => {
    const line = [...WAY.split('-').slice(0, 13), 'ke.g.1', 'ke.4.0'];
    const positions = lineOf(START, line) as Diagram[];
    // the oracle: search each position, newest first
    const finds = positions.map((p) => search(p, Math.max(12, size(p)), 500).keys !== null);
    expect(finds[finds.length - 1]).toBe(false);
    const newest = finds.lastIndexOf(true);
    expect(newest).toBeGreaterThan(0);
    const h = hintFor(positions, 500);
    expect(h.back).toBe(positions.length - 1 - newest);
    expect(h.back).toBe(1);
    expect(playsToCircle(positions[newest], h.way as string[], 12)).toBe(true);
    // a limit no position meets: no way, and back to the start
    expect(hintFor(positions, 50)).toEqual({ back: positions.length - 1, way: null });
    // a position searched in vain is not searched again (the same key twice in a line)
    const loop = (litMoves((apply(START, 'tr.2') as { diagram: Diagram }).diagram).find((m) => m.kind === 'R1-') as Move).token;
    const twice = lineOf(START, ['tr.2', loop, 'tr.2']) as Diagram[];
    expect(keyString(twice[3])).toBe(keyString(twice[1]));
    expect(hintFor(twice, 50)).toEqual({ back: 3, way: null });
  });

  it('answer(): the worker\'s work; a line that cannot be played answers no way', () => {
    expect(answer({ start: START, tokens: ['u0'], limit: LIMIT })).toEqual({ back: 0, way: null });
    const a = answer({ start: START, tokens: ['tr.2', 'sq', 'sk', 'pk', 'sk', 'so', 'u13', 'tm.1', 'sm', 'si', 'pi', 'sd', 'pd', 's9', 'p9', 'ud', 'p5'], limit: 0 });
    expect(a).toEqual({ back: 0, way: ['u0'] });
  });
});

// ------------------------------------------------------------------------------------------------- the page

let root: HTMLElement;
let app: App;
const $ = (sel: string) => root.querySelector(sel) as HTMLElement;
const $$ = (sel: string) => [...root.querySelectorAll(sel)] as HTMLElement[];
const btn = (sel: string) => $(sel) as HTMLButtonElement;
const status = () => $('.status').textContent as string;
const count = () => Number($('.count').textContent);
const hintButton = () => btn('[data-action="hint"]');
const flush = () => new Promise((r) => setTimeout(r, 0));

function start(deps: Deps = {}, hash = '') {
  history.replaceState(null, '', `/${hash}`);
  root = document.createElement('div');
  document.body.replaceChildren(root);
  app = mount(root, { clipboard: null, reducedMotion: true, ...deps });
}

/** A hinter whose answers the test gives, late or never, and which records what was asked and cancelled. */
function manual() {
  const asked: { request: HintRequest; resolve: (h: Hint | null) => void; cancelled: boolean }[] = [];
  const hinter: Hinter = {
    ask(request): Asked {
      let resolve!: (h: Hint | null) => void;
      const answer_ = new Promise<Hint | null>((r) => (resolve = r));
      const entry = { request, resolve, cancelled: false };
      asked.push(entry);
      return { answer: answer_, cancel: () => (entry.cancelled = true) };
    },
  };
  return { hinter, asked };
}

/** What the hint shows: a lit move's region outlined and its button focused, or a picker with its choice preselected. */
function shown(token: string) {
  expect(status()).toMatch(/^Hint: /);
  const focused = document.activeElement as HTMLElement;
  if ('ups'.includes(token[0])) {
    expect(focused.classList.contains('move')).toBe(true);
    expect(focused.dataset.token).toBe(token);
    expect($$('path.outline[data-outline="region"]')).toHaveLength(1);
    expect(status()).toBe(`Hint: ${(focused.textContent as string).replace(/^./, (c) => c.toLowerCase())}.`);
  } else {
    expect($('.sheet').hidden).toBe(false);
    expect(focused.classList.contains('choice')).toBe(true);
    expect(focused.classList.contains('hinted')).toBe(true);
    expect(focused.dataset.token).toBe(token);
    expect(focused.getAttribute('aria-label')).toMatch(/, the hint$/);
    expect($$('.choice.hinted')).toHaveLength(1);
    // the strand (both strands for a push) highlighted
    expect($$('polyline.highlight')).toHaveLength(token[0] === 't' ? 1 : 2);
  }
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('AC-31 from the start, the hint\'s move again and again reaches the circle', () => {
  it('within 30 moves and a peak of 12; each hint outlines the region or preselects the strand\'s choice, in words', async () => {
    let asks = 0;
    const local = localHinter();
    start({ hinter: { ask: (r) => (asks++, local.ask(r)) } });
    const said: string[] = [];
    for (let i = 0; i < 40 && !app.game.solved; i++) {
      hintButton().click();
      if (status() === LOOKING) await vi.waitFor(() => expect(status()).toMatch(/^Hint: /), { timeout: 10_000 });
      said.push(status());
      const focused = document.activeElement as HTMLButtonElement;
      shown(focused.dataset.token as string);
      focused.click(); // Enter on what the hint focused
    }
    expect(app.game.solved).toBe(true);
    expect(app.game.moves).toBeLessThanOrEqual(30);
    expect(app.game.peak).toBe(12);
    expect(app.game.moves).toBe(18); // the greedy search from the start finds an 18-move way (goeritz-output.txt)
    // the way was found once and handed out move by move while the player followed it (section 5.5)
    expect(asks).toBe(1);
    expect(said[0]).toMatch(/^Hint: twist strand \d+, loop (up|down|left|right), (left|right|top|bottom) end crosses over\.$/);
    expect(said).toContain('Hint: slide across region 1.');
    expect($('.win-facts').textContent).toBe('18 moves, peak 12 crossings, 18 hints used.');
  }, 30_000);
});

describe('AC-32 Hint on 100 seeded positions, in a worker, cancelled by a move, Undo or Start again', () => {
  beforeAll(() => {
    // the first test of this file computes them; run alone, compute the hundred here
    for (const p of fixture.positions.slice(0, 100)) {
      if (!hintsOf.has(p.line)) hintsOf.set(p.line, answer({ start: START, tokens: tokensOf(p.line), limit: LIMIT }));
    }
  }, 120_000);

  it('a move is shown for each of them, and taking it makes the move the search found', async () => {
    const kinds = new Set<string>();
    for (const p of fixture.positions.slice(0, 100)) {
      localStorage.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: p.line, hints: 0 }));
      const { hinter, asked } = manual();
      start({ hinter, storage: localStorage });
      expect(app.game.tokens.join('-')).toBe(p.line);
      hintButton().click();
      expect(asked).toHaveLength(1);
      expect(asked[0].request.tokens.join('-')).toBe(p.line);
      expect(asked[0].request.limit).toBe(LIMIT);
      const h = hintsOf.get(p.line) as Hint;
      asked[0].resolve(h);
      await flush();
      const token = (h.way as string[])[0];
      kinds.add(token[0]);
      shown(token);
      expect(app.hints).toBe(1);
      (document.activeElement as HTMLButtonElement).click();
      expect(app.game.tokens[app.game.tokens.length - 1]).toBe(token);
    }
    expect([...kinds].sort()).toEqual(['p', 's', 't', 'u']); // no push: rare, as the spec says (S3-2 below)
  }, 60_000);

  it('while it looks: "Looking for a way…", Hint disabled, and Undo still answers; Undo cancels and drops the answer', async () => {
    const { hinter, asked } = manual();
    start({ hinter });
    btn('[data-action="twist"]').click();
    btn('.strand-pick').click();
    btn('.choice').click();
    expect(app.game.moves).toBe(1);
    hintButton().click();
    expect(status()).toBe(LOOKING);
    expect(hintButton().disabled).toBe(true);
    hintButton().click(); // nothing more
    expect(asked).toHaveLength(1);
    btn('.count-row [data-action="undo"]').click();
    expect(app.game.moves).toBe(0);
    expect(asked[0].cancelled).toBe(true);
    expect(hintButton().disabled).toBe(false);
    // the answer arrives late: nothing is shown
    asked[0].resolve({ back: 0, way: ['tr.2'] });
    await flush();
    expect(status()).toMatch(/^Undone/);
    expect($('.sheet').hidden).toBe(true);
    expect(app.hints).toBe(0);
  });

  it('a move cancels it, and so does Start again; their late answers show nothing', async () => {
    const { hinter, asked } = manual();
    start({ hinter });
    btn('[data-action="twist"]').click();
    btn('.strand-pick').click();
    btn('.choice').click();
    hintButton().click();
    // a move (by a tap on a strand and a twist)
    const spot = $('[data-strand-spot]');
    app.tap([Number(spot.getAttribute('cx')), Number(spot.getAttribute('cy'))]);
    expect(asked[0].cancelled).toBe(true);
    btn('.choice').click();
    expect(app.game.moves).toBe(2);
    asked[0].resolve({ back: 0, way: ['u0'] });
    await flush();
    expect(status()).toMatch(/^Twisted a strand/);
    expect(app.hints).toBe(0);
    // Start again
    hintButton().click();
    expect(asked).toHaveLength(2);
    btn('.controls [data-action="restart"]').click();
    btn('.controls [data-action="restart"]').click();
    expect(app.game.moves).toBe(0);
    expect(asked[1].cancelled).toBe(true);
    asked[1].resolve({ back: 0, way: ['tr.2'] });
    await flush();
    expect(status()).toMatch(/^Back to the start/);
    expect($('.sheet').hidden).toBe(true);
    expect(app.hints).toBe(0);
  });

  it('a lit move pressed while it looks cancels it too', async () => {
    const { hinter, asked } = manual();
    start({ hinter }, `#r=1:tr.2`);
    btn('[data-action="next"]').click();
    btn('[data-action="from-here"]').click();
    hintButton().click();
    btn('.move').click();
    expect(asked[0].cancelled).toBe(true);
    asked[0].resolve({ back: 0, way: ['tr.2'] });
    await flush();
    expect(status()).toMatch(/^(Slid|Untwisted)/);
  });

  it('R3.1-2: a hint from the kept way with Push a strand or the twist picker open draws the board without the tool', async () => {
    localStorage.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2', hints: 0 }));
    const { hinter, asked } = manual();
    start({ hinter, storage: localStorage });
    const lit = () => $$('.move').length;
    hintButton().click();
    asked[0].resolve({ back: 0, way: WAY.split('-').slice(1) });
    await flush();
    expect(status()).toMatch(/^Hint: slide across region/);
    const tints = $$('.tint').length;
    expect(tints).toBe(lit());
    expect(tints).toBeGreaterThan(0);
    // Push a strand, a strand picked: no tints, the strand highlighted; then Hint from the kept way
    btn('[data-action="push"]').click();
    btn('.push-pick').click();
    expect($$('.tint')).toHaveLength(0);
    expect($$('polyline.highlight')).toHaveLength(1);
    hintButton().click();
    expect(asked).toHaveLength(1); // no new search
    expect(status()).toMatch(/^Hint: slide across region/);
    expect($$('.tint')).toHaveLength(tints);
    expect($$('polyline.highlight')).toHaveLength(0);
    expect($('.push').hidden).toBe(true);
    // the twist picker opened by a tap, then Hint
    const spot = $('[data-strand-spot]');
    app.tap([Number(spot.getAttribute('cx')), Number(spot.getAttribute('cy'))]);
    expect($('.sheet').hidden).toBe(false);
    expect($$('polyline.highlight')).toHaveLength(1);
    hintButton().click();
    expect($('.sheet').hidden).toBe(true);
    expect($$('polyline.highlight')).toHaveLength(0);
    expect($$('.tint')).toHaveLength(tints);
    expect(asked).toHaveLength(1);
    expect(app.hints).toBe(3);
  });

  it('R3.1-3: Watch a solution stops a search under way; its late answer shows nothing under the question', async () => {
    const { hinter, asked } = manual();
    start({ hinter });
    hintButton().click();
    expect(status()).toBe(LOOKING);
    btn('[data-action="watch"]').click();
    expect(asked[0].cancelled).toBe(true);
    expect(hintButton().disabled).toBe(false);
    asked[0].resolve({ back: 0, way: WAY.split('-') });
    await flush();
    expect($('.watch-ask').hidden).toBe(false);
    expect($('.sheet').hidden).toBe(true);
    expect(app.hints).toBe(0);
    expect(document.activeElement).toBe(btn('[data-action="watch-yes"]'));
    // the nearest case the old code got right: Add a twist stops it too
    btn('[data-action="watch-no"]').click();
    hintButton().click();
    btn('[data-action="twist"]').click();
    expect(asked[1].cancelled).toBe(true);
    asked[1].resolve({ back: 0, way: WAY.split('-') });
    await flush();
    expect($('.sheet').hidden).toBe(true);
    expect($('.strands').hidden).toBe(false);
    expect(app.hints).toBe(0);
  });

  it('a failed search says so, and Hint can be pressed again', async () => {
    const { hinter, asked } = manual();
    start({ hinter });
    hintButton().click();
    asked[0].resolve(null);
    await flush();
    expect(status()).toBe('The search for a hint failed. Try again.');
    expect(hintButton().disabled).toBe(false);
    expect(app.hints).toBe(0);
  });

  it('S3-2: a push hint highlights both strands, outlines the region and opens the push picker with its choice preselected', async () => {
    // a push inside a region (not the outside): the hinted choice's region is outlined
    const inner = increases(START, 14).find((m) => m.kind === 'R2+' && !faceOf(START.theta, (m.where as number[])[0]).includes(START.outer as number)) as Move;
    const { hinter, asked } = manual();
    start({ hinter });
    hintButton().click();
    asked[0].resolve({ back: 0, way: [inner.token] });
    await flush();
    shown(inner.token);
    expect(status()).toMatch(/^Hint: push strand \d+ (over|under) strand \d+\.$/);
    expect($('#picker-title').textContent).toMatch(/^Push strand \d+ across strand \d+$/);
    expect($$('path.outline[data-outline="region"]')).toHaveLength(1);
    (document.activeElement as HTMLButtonElement).click();
    expect(app.game.tokens).toEqual([inner.token]);
    expect(count()).toBe(13);
  });

  it('S3-2: a push hint through the outside says which way round, and outlines the strands it goes round', async () => {
    const { hinter, asked } = manual();
    start({ hinter });
    const outer = increases(START, 14).filter((m) => m.kind === 'R2+' && faceOf(START.theta, (m.where as number[])[0]).includes(START.outer as number));
    const far = outer.find((m) => {
      const [x, y] = m.where as number[];
      const f = faces(START.theta).find((g) => g.includes(x)) as number[];
      return m.variant < 2 && f.indexOf(y) - f.indexOf(x) > 1; // clockwise from x, past at least one strand
    }) as Move;
    hintButton().click();
    asked[0].resolve({ back: 0, way: [far.token] });
    await flush();
    shown(far.token);
    expect(status()).toMatch(/^Hint: push strand \d+ (over|under) strand \d+, (clockwise|anticlockwise) round the outside\.$/);
    expect($$('path.outline[data-outline="wraps"]').length).toBeGreaterThan(0);
    expect($$('path.outline[data-outline="region"]')).toHaveLength(0);
  });
});

describe('AC-33 no short way from here', () => {
  it('says "No short way from here. Go back N moves?", and the button goes back to where a way was found', async () => {
    const line = [...WAY.split('-').slice(0, 13), 'ke.g.1', 'ke.4.0'];
    localStorage.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: line.join('-'), hints: 0 }));
    let asks = 0;
    const local = localHinter();
    start({ storage: localStorage, hintLimit: 500, hinter: { ask: (r) => (asks++, local.ask(r)) } });
    hintButton().click();
    await vi.waitFor(() => expect($('.no-way').hidden).toBe(false), { timeout: 10_000 });
    expect($('.no-way-text').textContent).toBe('No short way from here. Go back 1 move?');
    expect(status()).toBe('No short way from here. Go back 1 move?');
    const back = btn('[data-action="go-back"]');
    expect(back.textContent).toBe('Go back 1 move');
    expect(document.activeElement).toBe(back);
    expect(app.hints).toBe(0); // no move shown yet
    back.click();
    expect(app.game.moves).toBe(14);
    expect(status()).toMatch(/^Went back 1 move: \d+ crossings/);
    expect($('.no-way').hidden).toBe(true);
    // the way from there was kept: the next hint is at once, without a search
    hintButton().click();
    expect(asks).toBe(1);
    expect(status()).toMatch(/^Hint: /);
    expect(app.hints).toBe(1);
  });

  it('the offer goes with the next action; with no way from anywhere it offers nothing', async () => {
    const { hinter, asked } = manual();
    localStorage.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2-sq-sk', hints: 0 }));
    start({ hinter, storage: localStorage });
    hintButton().click();
    asked[0].resolve({ back: 2, way: WAY.split('-').slice(1) });
    await flush();
    expect($('.no-way-text').textContent).toBe('No short way from here. Go back 2 moves?');
    btn('.count-row [data-action="undo"]').click();
    expect($('.no-way').hidden).toBe(true);
    // at the start, which the way found does not pass, Hint searches again
    btn('.count-row [data-action="undo"]').click();
    btn('.count-row [data-action="undo"]').click();
    hintButton().click();
    asked[1].resolve({ back: 0, way: null });
    await flush();
    expect($('.no-way-text').textContent).toBe('No short way found from here.');
    expect(btn('[data-action="go-back"]').hidden).toBe(true);
    expect(document.activeElement).toBe($('.status'));
  });
});

describe('AC-34 the hint count', () => {
  it('shows in the winning panel; Undo does not lower it; Start again resets it and the kept game goes (R2.1-3)', async () => {
    const local = localHinter();
    localStorage.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: WAY.split('-').slice(0, 16).join('-'), hints: 0 }));
    start({ storage: localStorage, hinter: local });
    for (let i = 0; i < 2; i++) {
      hintButton().click();
      await vi.waitFor(() => expect(status()).toMatch(/^Hint: /), { timeout: 10_000 });
      (document.activeElement as HTMLButtonElement).click();
    }
    expect(app.hints).toBe(2);
    expect(JSON.parse(localStorage.getItem(KEY) as string).hints).toBe(2);
    btn('.count-row [data-action="undo"]').click();
    expect(app.hints).toBe(2);
    hintButton().click();
    (document.activeElement as HTMLButtonElement).click();
    expect(app.hints).toBe(3);
    expect(app.game.solved).toBe(true);
    expect($('.win-facts').textContent).toBe('18 moves, peak 12 crossings, 3 hints used.');
    // kept over a reload, Undo back to the start included
    start({ storage: localStorage, hinter: local });
    expect(app.hints).toBe(3);
    for (let i = 0; i < 18; i++) btn('.count-row [data-action="undo"]').click();
    expect(app.game.moves).toBe(0);
    expect(JSON.parse(localStorage.getItem(KEY) as string)).toMatchObject({ replay: '', hints: 3 });
    start({ storage: localStorage, hinter: local });
    expect(app.hints).toBe(3);
  });

  it('R2.1-3: a kept game with hints 2; Start again (asked twice) resets the count and removes the key', () => {
    localStorage.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2-sq', hints: 2, turn: 0 }));
    start({ storage: localStorage });
    expect(app.hints).toBe(2);
    btn('.controls [data-action="restart"]').click();
    btn('.controls [data-action="restart"]').click();
    expect(app.game.moves).toBe(0);
    expect(app.hints).toBe(0);
    expect(localStorage.getItem(KEY)).toBeNull();
    start({ storage: localStorage });
    expect(app.hints).toBe(0);
    // the nearest case the old code got right: hints 0, Start again removes the key
    localStorage.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2', hints: 0, turn: 0 }));
    start({ storage: localStorage });
    btn('.controls [data-action="restart"]').click();
    btn('.controls [data-action="restart"]').click();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('a replay hides Hint, and Play from here starts with none', () => {
    localStorage.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2', hints: 4, turn: 0 }));
    start({ storage: localStorage }, '#r=1:tr.2-sq');
    expect(hintButton().hidden).toBe(true);
    btn('[data-action="from-here"]').click();
    expect(hintButton().hidden).toBe(false);
    expect(app.hints).toBe(0);
  });
});

describe('the hinters', () => {
  /** A stand-in Worker: answers when the test says, counts the ones made and stopped. */
  class FakeWorker extends EventTarget {
    static made: FakeWorker[] = [];
    posted: { id: number; tokens: string[] }[] = [];
    terminated = false;
    constructor() {
      super();
      FakeWorker.made.push(this);
    }
    postMessage(data: { id: number; tokens: string[] }) {
      this.posted.push(data);
    }
    terminate() {
      this.terminated = true;
    }
    reply(id: number, hint: Hint) {
      this.dispatchEvent(new MessageEvent('message', { data: { id, hint } }));
    }
  }
  beforeEach(() => {
    FakeWorker.made = [];
  });
  const make = () => new FakeWorker() as unknown as Worker;

  it('a worker answers by request id; cancel stops the worker, and the next ask makes a new one', async () => {
    const h = workerHinter(make);
    const a = h.ask({ start: START, tokens: ['tr.2'], limit: 7 });
    const w = FakeWorker.made[0];
    expect(w.posted[0]).toMatchObject({ id: 1, tokens: ['tr.2'], limit: 7 });
    w.reply(99, { back: 0, way: ['x'] }); // another request's answer: ignored
    w.reply(1, { back: 0, way: ['sq'] });
    await expect(a.answer).resolves.toEqual({ back: 0, way: ['sq'] });
    const b = h.ask({ start: START, tokens: [], limit: 7 });
    expect(FakeWorker.made).toHaveLength(1); // the same worker
    b.cancel();
    b.cancel();
    expect(w.terminated).toBe(true);
    w.reply(2, { back: 0, way: ['late'] });
    let settled = false;
    void b.answer.then(() => (settled = true));
    await flush();
    expect(settled).toBe(false);
    h.ask({ start: START, tokens: [], limit: 7 });
    expect(FakeWorker.made).toHaveLength(2);
  });

  it('a worker that fails answers null and is made again next time', async () => {
    const h = workerHinter(make);
    const a = h.ask({ start: START, tokens: [], limit: 7 });
    FakeWorker.made[0].dispatchEvent(new Event('error'));
    await expect(a.answer).resolves.toBeNull();
    expect(FakeWorker.made[0].terminated).toBe(true);
    h.ask({ start: START, tokens: [], limit: 7 });
    expect(FakeWorker.made).toHaveLength(2);
  });

  it('the page uses a worker where there is one, the page itself where there is none; the local one can be cancelled', async () => {
    expect(typeof Worker).toBe('undefined');
    const local = defaultHinter();
    const r = local.ask({ start: START, tokens: WAY.split('-').slice(0, 17), limit: LIMIT });
    await expect(r.answer).resolves.toEqual({ back: 0, way: ['u0'] });
    const c = local.ask({ start: START, tokens: [], limit: LIMIT });
    c.cancel();
    let settled = false;
    void c.answer.then(() => (settled = true));
    await flush();
    await flush();
    expect(settled).toBe(false);
    const made: unknown[] = [];
    vi.stubGlobal(
      'Worker',
      class {
        constructor(url: URL, options: unknown) {
          made.push([String(url), options]);
        }
        addEventListener() {}
        removeEventListener() {}
        postMessage() {}
        terminate() {}
      },
    );
    try {
      defaultHinter().ask({ start: START, tokens: [], limit: LIMIT });
      expect(made).toHaveLength(1);
      expect(made[0]).toEqual([expect.stringMatching(/hint\.worker\.ts(\?|$)/), { type: 'module' }]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
