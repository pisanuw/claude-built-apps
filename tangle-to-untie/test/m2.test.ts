// @vitest-environment jsdom
/**
 * Milestone 2 under jsdom: AC-24 (Add a twist, the numbered strands, the keyboard), AC-25 (the live region and the
 * board's description), AC-26 (the cross-fade and the move's outline), AC-27 (a game survives a reload), AC-28 (the
 * static start drawing; the injected fault is in test/fault.test.ts) and R1.1-2 (keyboard alone can start). The board is
 * 343 px (jsdom has no layout).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAP, faces, increases, litMoves, moves as allMoves, size, START, WAY, type Diagram } from '../src/engine/engine';
import { chooseTurn, numberedStrands, onBoard, strands, twistChoices } from '../src/draw/board';
import { moveMark } from '../src/draw/marks';
import { BOARD_FALLBACK, FADE_MS, FULL, MARK_MS, mount, PICK_STRAND, type App, type Deps } from '../src/ui/app';
import { follow, Game, startPosition, type Position } from '../src/ui/game';
import { NEEDS_JS, staticApp, withStaticApp } from '../src/ui/static';
import { KEEP_MOVES, KEY, browserStore, load, save, type Store } from '../src/ui/store';
import { boardLabel } from '../src/ui/words';
import { walk } from './helpers';

let root: HTMLElement;
let app: App;

function start(hash = '', deps: Deps = {}) {
  history.replaceState(null, '', `/${hash}`);
  root = document.createElement('div');
  document.body.replaceChildren(root);
  app = mount(root, { clipboard: null, ...deps });
}

const $ = (sel: string) => root.querySelector(sel) as HTMLElement;
const $$ = (sel: string) => [...root.querySelectorAll(sel)] as HTMLElement[];
const btn = (sel: string) => $(sel) as HTMLButtonElement;
const status = () => $('.status').textContent;
const count = () => Number($('.count').textContent);
const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

/** A move as a keyboard player makes it: a lit move's button; a twist by Add a twist, the strand's number, a picture. */
function keyMove(token: string) {
  if (token[0] === 't') {
    const dart = parseInt(token.slice(1, token.indexOf('.')), 36);
    btn('[data-action="twist"]').click();
    btn(`.strand-pick[data-dart="${dart}"]`).click();
    btn(`.choice[data-token="${token}"]`).click();
  } else btn(`.move[data-token="${token}"]`).click();
}

/** The drawing itself, without the fade's class and the two mark layers. */
function still(): string {
  const svg = $('svg.board-svg').cloneNode(true) as SVGSVGElement;
  svg.classList.remove('fade-in');
  for (const g of svg.querySelectorAll('g.under, g.overlay')) g.replaceChildren();
  return svg.outerHTML;
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('AC-24 Add a twist: the strands are numbered and listed; a number opens the picker', () => {
  it('lists one button per strand, numbered by place, and says what to do (R1.1-2: a keyboard alone can start)', () => {
    start();
    expect(btn('[data-action="twist"]').disabled).toBe(false);
    expect($('.strands').hidden).toBe(true);
    btn('[data-action="twist"]').click();
    expect($('.strands').hidden).toBe(false);
    expect($('.moves').hidden).toBe(true);
    const list = $$('.strand-pick');
    expect(list).toHaveLength(22); // 2 strands a crossing
    const want = numberedStrands(app.game.current.drawn, app.board());
    expect(list.map((b) => [b.textContent, b.getAttribute('aria-label'), Number(b.dataset.dart)])).toEqual(
      want.map((s) => [String(s.number), `Strand ${s.number}`, s.dart]),
    );
    // numbered top to bottom, then left to right
    for (let i = 1; i < want.length; i++) {
      const [p, q] = [want[i - 1].spot, want[i].spot];
      expect(p[1] < q[1] || (p[1] === q[1] && p[0] <= q[0])).toBe(true);
    }
    expect(document.activeElement).toBe(list[0]);
    expect(status()).toBe(PICK_STRAND);
  });

  it('the numbers are on the drawing; focus highlights the strand and enlarges its number (S3-1)', () => {
    start();
    btn('[data-action="twist"]').click();
    // at the start on the 343 px board a unit is about 32 px: every number is readable
    expect(app.board().unit).toBeGreaterThan(30);
    const numbers = $$('.disc.strand-disc');
    expect(numbers.map((d) => d.dataset.number)).toEqual($$('.strand-pick').map((b) => b.textContent));
    const first = $$('.strand-pick')[0];
    expect($('.disc.focused').dataset.number).toBe(first.textContent);
    expect($('path.highlight').dataset.strand).toBe(first.dataset.dart);
    // the pointer on another
    const third = $$('.strand-pick')[2];
    third.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect($('path.highlight').dataset.strand).toBe(third.dataset.dart);
    expect($('.disc.focused').dataset.number).toBe('3');
    third.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    first.blur();
    expect($$('path.highlight')).toHaveLength(0);
    expect($$('.disc.focused')).toHaveLength(0);
  });

  it('on a nested drawing a number too small to read waits for its button\'s focus, then shows large (S3-1, D-8)', () => {
    const line = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-t0.0-k1.4.2-k9.e.0-kh.m.0-kp.u.0-kx.12.0';
    start(`#r=1:${line}`);
    for (let i = 0; i < 23; i++) btn('[data-action="next"]').click();
    btn('[data-action="from-here"]').click();
    expect(count()).toBe(12); // a unit of 13.3 px
    btn('[data-action="twist"]').click();
    expect(app.board().unit).toBeLessThan(19.7);
    const shown = $$('.disc.strand-disc');
    expect(shown).toHaveLength(1);
    expect(shown[0].classList.contains('focused')).toBe(true);
    expect(Number(shown[0].querySelector('text')?.getAttribute('font-size'))).toBeGreaterThanOrEqual(13);
    expect(Number(shown[0].querySelector('circle')?.getAttribute('r'))).toBeGreaterThanOrEqual(11);
  });

  it('on a large board every strand\'s number is drawn', () => {
    start('', {});
    const wide = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(576);
    try {
      start();
      btn('[data-action="twist"]').click();
      expect(app.board().size).toBe(576);
      expect($$('.disc.strand-disc')).toHaveLength(22);
    } finally {
      wide.mockRestore();
    }
  });

  it('a number opens the picker drawn along that strand\'s longest segment', () => {
    start();
    btn('[data-action="twist"]').click();
    for (const s of numberedStrands(app.game.current.drawn, app.board())) {
      btn(`.strand-pick[data-dart="${s.dart}"]`).click();
      expect($('.sheet').hidden).toBe(false);
      expect($('polyline.highlight').dataset.strand).toBe(String(s.dart));
      const want = twistChoices(app.game.current.drawn, app.board(), s.dart, s.segment).map((c) => [c.token, c.name]);
      expect($$('.choice').map((c) => [c.dataset.token, c.getAttribute('aria-label')])).toEqual(want);
      // the longest segment
      const lengths = s.points.slice(1).map((p, i) => Math.hypot(p[0] - s.points[i][0], p[1] - s.points[i][1]));
      expect(lengths[s.segment]).toBeCloseTo(Math.max(...lengths), 6);
      expect(document.activeElement).toBe($$('.choice')[0]);
      // Escape: back to the strand's button, the list still shown, nothing changed
      escape();
      expect($('.sheet').hidden).toBe(true);
      expect($('.strands').hidden).toBe(false);
      expect(document.activeElement).toBe(btn(`.strand-pick[data-dart="${s.dart}"]`));
      expect(app.game.moves).toBe(0);
    }
  });

  it('Escape or Cancel leaves the list for Add a twist; the picker\'s Cancel goes back to the strand', () => {
    start();
    btn('[data-action="twist"]').click();
    escape();
    expect($('.strands').hidden).toBe(true);
    expect($('.moves').hidden).toBe(false);
    expect(document.activeElement).toBe(btn('[data-action="twist"]'));
    expect(status()).toBe('No twist made.');
    btn('[data-action="twist"]').click();
    btn('[data-action="strands-cancel"]').click();
    expect($('.strands').hidden).toBe(true);
    expect(document.activeElement).toBe(btn('[data-action="twist"]'));
    btn('[data-action="twist"]').click();
    const s = $$('.strand-pick')[4];
    s.click();
    btn('.sheet [data-action="cancel"]').click();
    expect(document.activeElement).toBe(btn(`.strand-pick[data-dart="${s.dataset.dart}"]`));
    expect(app.game.moves).toBe(0);
  });

  it('Tab stays inside the open picker, both ways', () => {
    start();
    btn('[data-action="twist"]').click();
    $$('.strand-pick')[0].click();
    const items = [...$('.sheet').querySelectorAll('button')] as HTMLButtonElement[];
    expect(items.map((b) => b.dataset.action ?? 'choice')).toEqual(['cancel', 'choice', 'choice', 'choice', 'choice']);
    const last = items[items.length - 1];
    last.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    last.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[0]);
    const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    items[0].dispatchEvent(back);
    expect(back.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
    // in the middle, Tab is the browser's
    const mid = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    items[2].focus();
    items[2].dispatchEvent(mid);
    expect(mid.defaultPrevented).toBe(false);
    const other = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    items[2].dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
  });

  it('a tap on a strand while the list is shown opens the picker and leaves the list', () => {
    start();
    btn('[data-action="twist"]').click();
    const spot = $('[data-strand-spot="27"]');
    app.tap([Number(spot.getAttribute('cx')), Number(spot.getAttribute('cy'))]);
    expect($('.sheet').hidden).toBe(false);
    expect($('.strands').hidden).toBe(true);
    escape();
    expect(document.activeElement).toBe($('.status'));
  });

  it('the whole 18-move way by Add a twist, numbers, pictures and lit-move buttons', () => {
    start();
    for (const t of WAY.split('-')) keyMove(t);
    expect(count()).toBe(0);
    expect($('.win').hidden).toBe(false);
    expect(app.game.tokens.join('-')).toBe(WAY);
    expect(btn('[data-action="twist"]').disabled).toBe(true);
  });

  it('at 14 crossings Add a twist offers no strand and says AC-16\'s sentence', () => {
    start();
    keyMove('t0.0');
    keyMove('t0.0');
    keyMove('t0.0');
    expect(count()).toBe(CAP);
    btn('[data-action="twist"]').click();
    expect($('.strands').hidden).toBe(true);
    expect(status()).toBe(FULL);
  });

  it('in a replay there is no Add a twist', () => {
    start('#r=1:tr.2');
    expect($('.controls').hidden).toBe(true);
    expect($('.count-row [data-action="undo"]').hidden).toBe(true);
  });
});

describe('AC-25 the live region and the board\'s description', () => {
  /** The facts the engine gives for a diagram: the count and the lit moves. */
  const facts = (d: Diagram) => {
    const n = size(d);
    const k = litMoves(d).length;
    return n === 0 ? '0 crossings' : `${n} ${n === 1 ? 'crossing' : 'crossings'}, ${k === 0 ? 'no lit move' : k === 1 ? '1 lit move' : `${k} lit moves`}`;
  };
  const NAMES: Record<string, RegExp> = {
    u: /^Untwisted loop \d+: /,
    p: /^Pulled apart region \d+: /,
    s: /^Slid across region \d+: /,
    t: /^Twisted a strand: /,
  };

  it('every move of the way says the move, the new count and how many lit moves; the board says the same', () => {
    start();
    expect($('svg.board-svg').getAttribute('aria-label')).toBe('The loop: 11 crossings, no lit move. This is the start.');
    expect($('.status').getAttribute('role')).toBe('status');
    for (const t of WAY.split('-')) {
      const lit = $$('.move').find((b) => b.dataset.token === t);
      keyMove(t);
      const d = app.game.diagram;
      expect(status()).toMatch(NAMES[t[0]]);
      if (lit) expect(status().startsWith(`${lit.textContent?.replace(/^Untwist/, 'Untwisted').replace(/^Pull/, 'Pulled').replace(/^Slide/, 'Slid')}: `)).toBe(true);
      expect(status()).toContain(`: ${facts(d)}.`);
      const kind = { u: 'an untwist', p: 'a pull apart', s: 'a slide', t: 'a twist' }[t[0]];
      const label = $('svg.board-svg').getAttribute('aria-label');
      expect(label).toBe(size(d) ? `The loop: ${facts(d)}. Last move: ${kind}.` : `The loop: a plain circle, 0 crossings. Last move: ${kind}.`);
    }
    expect(status()).toBe('Untwisted loop 1: 0 crossings. Untied. It was never knotted.');
  });

  it('Undo says the move undone, the count and the lit moves; so does Start again', () => {
    start();
    keyMove('tr.2');
    keyMove('sq');
    btn('.count-row [data-action="undo"]').click();
    expect(status()).toBe('Undone: the slide. 12 crossings, 2 lit moves.');
    expect($('svg.board-svg').getAttribute('aria-label')).toBe('The loop: 12 crossings, 2 lit moves. Last move: a twist.');
    btn('.count-row [data-action="undo"]').click();
    expect(status()).toBe('Undone: the twist. 11 crossings, no lit move.');
    expect($('svg.board-svg').getAttribute('aria-label')).toBe('The loop: 11 crossings, no lit move. This is the start.');
    keyMove('tr.2');
    const again = btn('.controls [data-action="restart"]');
    again.click();
    again.click();
    expect(status()).toBe('Back to the start: 11 crossings, no lit move.');
  });

  it('boardLabel names each kind', () => {
    expect(boardLabel(13, 1, 'R2+')).toBe('The loop: 13 crossings, 1 lit move. Last move: a push.');
    expect(boardLabel(1, 1, 'R1-')).toBe('The loop: 1 crossing, 1 lit move. Last move: an untwist.');
  });
});

describe('AC-26 the cross-fade and the outline of the move', () => {
  it('a move cross-fades: the old drawing is a picture on top that fades out in at most 400 ms, then goes', () => {
    vi.useFakeTimers();
    start('', { reducedMotion: false });
    keyMove('tr.2');
    const old = $('.board-old');
    expect(old).not.toBeNull();
    expect(old.getAttribute('aria-hidden')).toBe('true');
    expect(old.getAttribute('pointer-events')).toBe('none');
    // nothing in it can be found as part of the board: no data-*, no board classes, no crossings or spots
    expect(old.outerHTML).not.toMatch(/data-|class="(tint|strand|board-svg)"/);
    expect(old.querySelectorAll('circle, g')).toHaveLength(0);
    expect($$('[data-crossing]')).toHaveLength(12);
    expect($$('svg.board-svg')).toHaveLength(1);
    expect($('svg.board-svg').classList.contains('fade-in')).toBe(true);
    expect(FADE_MS).toBeLessThanOrEqual(400);
    vi.advanceTimersByTime(FADE_MS + 50);
    expect($$('.board-old')).toHaveLength(0);
    expect($('svg.board-svg').classList.contains('fade-in')).toBe(false);
  });

  it('a second change during a fade drops the first fade; with reduced motion there is no fade at all', () => {
    vi.useFakeTimers();
    start('', { reducedMotion: false });
    keyMove('tr.2');
    keyMove('sq');
    expect($$('.board-old')).toHaveLength(1);
    start('', { reducedMotion: true });
    keyMove('tr.2');
    expect($$('.board-old')).toHaveLength(0);
    expect($('svg.board-svg').classList.contains('fade-in')).toBe(false);
  });

  it('the browser\'s reduced-motion setting is read when no choice is passed', () => {
    const mm = vi.fn().mockReturnValue({ matches: true });
    vi.stubGlobal('matchMedia', mm);
    try {
      start();
      keyMove('tr.2');
      expect(mm).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
      expect($$('.board-old')).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('every move of the way outlines its place for 1.5 s; Undo outlines nothing', () => {
    vi.useFakeTimers();
    start('', { reducedMotion: true });
    for (const t of WAY.split('-')) {
      keyMove(t);
      expect($$('.move-mark').length).toBeGreaterThan(0);
      vi.advanceTimersByTime(MARK_MS - 1);
      expect($$('.move-mark').length).toBeGreaterThan(0);
      vi.advanceTimersByTime(1);
      expect($$('.move-mark')).toHaveLength(0);
    }
    btn('.count-row [data-action="undo"]').click();
    expect($$('.move-mark')).toHaveLength(0);
    keyMove('u0');
    btn('.count-row [data-action="undo"]').click();
    expect($$('.move-mark')).toHaveLength(0);
  });

  it('a mark stays through a redraw of its own position (the picker opening) and goes with a change of position', () => {
    vi.useFakeTimers();
    start('', { reducedMotion: true });
    keyMove('tr.2');
    expect($$('.move-mark')).toHaveLength(1);
    btn('[data-action="twist"]').click();
    $$('.strand-pick')[0].click();
    expect($$('.move-mark')).toHaveLength(1);
    escape();
    btn('.count-row [data-action="undo"]').click();
    expect($$('.move-mark')).toHaveLength(0);
  });

  it('a replay outlines each step forward, and nothing on a step back', () => {
    vi.useFakeTimers();
    start(`#r=1:${WAY}`, { reducedMotion: true });
    expect($$('.move-mark')).toHaveLength(0);
    btn('[data-action="next"]').click();
    expect($$('.move-mark')).toHaveLength(1);
    btn('[data-action="next"]').click();
    btn('[data-action="back"]').click();
    expect($$('.move-mark')).toHaveLength(0);
  });

  it('what is outlined: the new loop, the new two-crossing region, the same three crossings, the strands through the removed ones', () => {
    // on every move of the way and of a seeded random walk of 800 moves (pushes included)
    const steps: [Position, Position][] = [];
    let p = startPosition();
    const g = new Game();
    for (const t of WAY.split('-')) {
      g.play(t);
      steps.push([p, g.current]);
      p = g.current;
    }
    for (const s of walk(800, 11)) {
      const from = s.before === START ? startPosition() : startPosition(s.before);
      steps.push([from, follow(from, s.move)]);
    }
    const seen = new Set<string>();
    for (const [before, after] of steps) {
      const move = after.move!;
      const m = moveMark(before.diagram, move);
      const n = size(before.diagram);
      const all = faces(after.diagram.theta);
      const corners = (f: number[]) => new Set(f.map((d) => Math.floor(d / 4)));
      seen.add(move.kind);
      if (move.kind === 'R1+') {
        expect(m.regions).toHaveLength(1);
        expect(m.regions[0]).toHaveLength(1);
        expect(Math.floor(m.regions[0][0] / 4)).toBe(n);
      } else if (move.kind === 'R2+') {
        expect(m.regions).toHaveLength(1);
        expect([...corners(m.regions[0])].sort((a, b) => a - b)).toEqual([n, n + 1]);
        expect(m.regions[0]).toHaveLength(2);
      } else if (move.kind === 'R3') {
        expect(m.regions).toHaveLength(1);
        expect([...corners(m.regions[0])].sort((a, b) => a - b)).toEqual([...corners(move.where as number[])].sort((a, b) => a - b));
        expect(m.regions[0]).toHaveLength(3);
      } else {
        expect(m.regions).toHaveLength(0);
        if (size(after.diagram) === 0) {
          expect(m.circle).toBe(true);
          continue;
        }
        // each outlined strand joins two crossings (by stable id) that, before the move, were joined through the
        // removed crossings; and every such pair is outlined
        const gone = new Set(before.ids.filter((id) => !after.ids.includes(id)));
        const idAt = (pos: Position, dart: number) => pos.ids[Math.floor(dart / 4)];
        const want = new Set<string>();
        const th = before.diagram.theta;
        for (let x = 0; x < th.length; x++) {
          if (gone.has(idAt(before, x)) || !gone.has(idAt(before, th[x]))) continue;
          // walk through the removed crossings, straight on, to the next kept one
          let y = th[x];
          while (gone.has(idAt(before, y))) y = th[(y - (y % 4)) + ((y % 4) + 2) % 4];
          want.add([idAt(before, x), idAt(before, y)].sort((a, b) => a - b).join('-'));
        }
        const got = new Set(m.strands.map((d) => [idAt(after, d), idAt(after, after.diagram.theta[d])].sort((a, b) => a - b).join('-')));
        expect(got).toEqual(want);
        expect(m.strands.length).toBeGreaterThan(0);
        expect(m.strands.length).toBeLessThanOrEqual(move.kind === 'R1-' ? 1 : 2);
        for (const d of m.strands) expect(d).toBeLessThan(after.diagram.theta[d]);
      }
      // every region outlined is a region of the new drawing
      for (const f of m.regions) expect(all.some((x) => x.length === f.length && x.every((d, i) => d === f[i]))).toBe(true);
    }
    expect([...seen].sort()).toEqual(['R1+', 'R1-', 'R2+', 'R2-', 'R3']);
  });

  it('the outlined strands and regions are drawn on the board for a push in a replay too', () => {
    vi.useFakeTimers();
    const push = increases(START, CAP).find((m) => m.kind === 'R2+')!;
    start(`#r=1:${push.token}`, { reducedMotion: true });
    btn('[data-action="next"]').click();
    expect(count()).toBe(13);
    expect($$('.move-mark')).toHaveLength(1);
    expect($('.move-mark').getAttribute('d')).toMatch(/^M .* Z$/);
  });
});

describe('AC-27 a game in progress survives a reload', () => {
  it('a reload brings back the same line, drawn as it was, and Undo goes on from it', () => {
    start();
    const line = 'tr.2-sq-sk-pk';
    line.split('-').forEach(keyMove);
    const drawn = still();
    const turn = app.game.current.drawn.frame.turn;
    expect(JSON.parse(localStorage.getItem(KEY) as string)).toEqual({ puzzle: 'goeritz', replay: line, hints: 0, turn });
    start(); // the reload
    expect(app.game.tokens.join('-')).toBe(line);
    expect(still()).toBe(drawn);
    expect(count()).toBe(10);
    expect($$('.chart-point')).toHaveLength(5);
    expect(status()).toBe('Your game is back: 10 crossings, 1 lit move.');
    btn('.count-row [data-action="undo"]').click();
    expect(count()).toBe(12);
    expect(JSON.parse(localStorage.getItem(KEY) as string).replay).toBe('tr.2-sq-sk');
  });

  it('a reload lays out only the position shown, by its kept turn; each Undo lays out one more, following the drawing after it (D-30)', () => {
    const g = new Game();
    for (let i = 0; g.moves < 2000; i++) {
      const options = allMoves(g.diagram).filter((m) => size(m.result) >= 10);
      g.play(options[(i * 7919) % options.length].token);
    }
    const mem = new Map<string, string>();
    const store: Store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
    // the turn of the drawing shown is kept: here it is whatever the whole line gives (laid out once, in play)
    const turnInPlay = g.current.drawn.frame.turn;
    const pointsInPlay = [...g.current.drawn.byId.entries()];
    save(store, g, 0);
    const kept = load(store)!;
    start('', { storage: store, reducedMotion: true });
    expect(app.game.moves).toBe(2000);
    expect(app.game.line.filter((p) => p.isDrawn)).toHaveLength(1);
    expect(app.game.current.drawn.frame.turn).toBe(turnInPlay);
    expect([...app.game.current.drawn.byId.entries()]).toEqual(pointsInPlay);
    expect(kept.game.line.filter((p) => p.isDrawn)).toHaveLength(0);
    const last = app.game.current;
    btn('.count-row [data-action="undo"]').click();
    expect(app.game.line.filter((p) => p.isDrawn)).toHaveLength(1);
    // the drawing after Undo turns to stay nearest the one just shown (AC-9)
    const now = app.game.current;
    expect(now.drawn.frame.turn).toBe(chooseTurn(last.drawn.byId, now.drawn.layout!.points, now.ids, last.drawn.frame.turn));
    btn('.count-row [data-action="undo"]').click();
    // the line is one shorter, and again only the position shown has been laid out
    expect(app.game.line.filter((p) => p.isDrawn)).toEqual([app.game.current]);
    expect(app.game.moves).toBe(1998);
  });

  it('a finished game comes back finished; Start again forgets it', () => {
    start();
    WAY.split('-').forEach(keyMove);
    start();
    expect($('.win').hidden).toBe(false);
    expect($('.win-facts').textContent).toBe('18 moves, peak 12 crossings, 0 hints used.');
    const again = btn('.win [data-action="restart"]');
    again.click();
    again.click();
    expect(localStorage.getItem(KEY)).toBeNull();
    start();
    expect(app.game.moves).toBe(0);
    expect(status()).toBe('');
  });

  it('a replay link does not replace the kept game; Play from here does', () => {
    start();
    keyMove('tr.2');
    start(`#r=1:${WAY}`);
    expect(app.mode).toBe('replay');
    btn('[data-action="next"]').click();
    btn('[data-action="next"]').click();
    expect(JSON.parse(localStorage.getItem(KEY) as string).replay).toBe('tr.2');
    btn('[data-action="from-here"]').click();
    expect(JSON.parse(localStorage.getItem(KEY) as string).replay).toBe('tr.2-sq');
  });

  it('a damaged link keeps the game the player had', () => {
    start();
    keyMove('tr.2');
    start('#r=1:u0');
    expect($('.damaged').hidden).toBe(false);
    expect(app.game.tokens).toEqual(['tr.2']);
    // and from a replay
    start(`#r=1:${WAY}`);
    history.replaceState(null, '', '/#r=9:x');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app.mode).toBe('play');
    expect(app.game.tokens).toEqual(['tr.2']);
  });

  it('with storage blocked the game works and starts fresh', () => {
    const blocked: Store = {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
      removeItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    };
    start('', { storage: blocked });
    keyMove('tr.2');
    keyMove('sq');
    expect(count()).toBe(12);
    btn('.count-row [data-action="undo"]').click();
    expect(count()).toBe(12);
    start('', { storage: blocked });
    expect(app.game.moves).toBe(0);
    start('', { storage: null });
    keyMove('tr.2');
    expect(count()).toBe(12);
  });

  it('a localStorage that throws when reached is no storage', () => {
    const spy = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    try {
      expect(browserStore()).toBeNull();
      start();
      keyMove('tr.2');
      expect(count()).toBe(12);
    } finally {
      spy.mockRestore();
    }
    expect(browserStore()).toBe(localStorage);
  });

  it('a kept value that is not a playable line is dropped, and the game starts fresh', () => {
    for (const bad of [
      'not json',
      'null',
      '"text"',
      JSON.stringify({ puzzle: 'warmup', replay: 'tr.2', hints: 0 }),
      JSON.stringify({ puzzle: 'goeritz', replay: 5, hints: 0 }),
      JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2', hints: -1 }),
      JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2', hints: 1.5 }),
      JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2', hints: 0, turn: 4 }),
      JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2', hints: 0, turn: '1' }),
      JSON.stringify({ puzzle: 'goeritz', replay: 'u0', hints: 0 }),
      JSON.stringify({ puzzle: 'goeritz', replay: `${WAY}-tr.2`, hints: 0 }),
      JSON.stringify({ puzzle: 'goeritz', replay: 'x'.repeat(KEEP_MOVES * 14 + 100), hints: 0 }),
      JSON.stringify({ puzzle: 'goeritz', replay: Array(KEEP_MOVES + 1).fill('t0.0').join('-'), hints: 0 }),
    ]) {
      localStorage.setItem(KEY, bad);
      start();
      expect(app.game.moves).toBe(0);
      expect(localStorage.getItem(KEY)).toBeNull();
    }
  });

  it('keeps hints with the line, and lines past 600 moves (up to KEEP_MOVES)', () => {
    const mem = new Map<string, string>();
    const store: Store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
    const g = new Game();
    for (let i = 0; g.moves < 700; i++) {
      const options = allMoves(g.diagram).filter((m) => size(m.result) > 0);
      g.play(options[(i * 7919) % options.length].token);
    }
    save(store, g, 3);
    const kept = load(store);
    expect(kept?.game.moves).toBe(700);
    expect(kept?.hints).toBe(3);
    // past KEEP_MOVES the line is not kept
    const big = { moves: KEEP_MOVES + 1, tokens: [], hints: 0 } as unknown as Game;
    save(store, big, 0);
    expect(load(store)).toBeNull();
    // at the start with no hints, nothing is kept
    save(store, g, 0);
    save(store, new Game(), 0);
    expect(mem.size).toBe(0);
    save(null, g, 0);
    expect(load(null)).toBeNull();
    // a store whose removeItem throws while a bad value is dropped
    const stuck: Store = { getItem: () => '{', setItem: () => undefined, removeItem: () => {
      throw new Error('no');
    } };
    expect(load(stuck)).toBeNull();
  });
});

describe('AC-28 without JavaScript, the static start drawing', () => {
  it('is the page\'s own start drawing at 343 px, with 11 crossings, the goal and a note that it needs JavaScript', () => {
    const html = staticApp();
    const box = document.createElement('div');
    box.innerHTML = html;
    expect(box.querySelectorAll('[data-crossing]')).toHaveLength(11);
    expect(box.querySelector('.goal')?.textContent).toBe('This loop is not really knotted. Get it to 0 crossings.');
    expect(box.querySelector('.count')?.textContent).toBe('11');
    expect(box.querySelector('noscript')?.textContent).toContain(NEEDS_JS);
    expect(NEEDS_JS).toContain('needs JavaScript');
    // the same drawing code: the page's first board, strand and crossings equal the static ones
    start();
    const page = $('svg.board-svg');
    const fixed = box.querySelector('svg.board-svg') as SVGSVGElement;
    expect(fixed.getAttribute('viewBox')).toBe(`0 0 ${BOARD_FALLBACK} ${BOARD_FALLBACK}`);
    expect(fixed.querySelector('path.strand')?.getAttribute('d')).toBe(page.querySelector('path.strand')?.getAttribute('d'));
    expect(fixed.getAttribute('aria-label')).toBe(page.getAttribute('aria-label'));
    const drawn = startPosition().drawn;
    expect(strands(drawn, onBoard(drawn, BOARD_FALLBACK))).toHaveLength(22);
  });

  it('is written into index.html once, in #app', () => {
    const html = '<body><div id="app"></div><script></script></body>';
    const out = withStaticApp(html);
    expect(out.startsWith('<body><div id="app"><header class="top-bar">')).toBe(true);
    expect(out.endsWith('</main></div><script></script></body>')).toBe(true);
    expect(() => withStaticApp('<body></body>')).toThrow(/needs exactly one/);
    expect(() => withStaticApp(html + html)).toThrow(/needs exactly one/);
  });
});

describe('AC-27 on lines other than the way', () => {
  it('a seeded line of up to 120 moves (twists and pushes included) is kept and restored at every 20th', () => {
    start('', { reducedMotion: true });
    let d = START;
    let made = 0;
    for (let i = 0; made < 120 && i < 2000; i++) {
      const options = allMoves(d).filter((m) => size(m.result) > 0);
      const m = options[(i * 7919) % options.length];
      app.game.play(m.token);
      d = m.result;
      made++;
      if (made % 20 === 0) {
        save(browserStore(), app.game, 0);
        const tokens = app.game.tokens;
        start('', { reducedMotion: true });
        expect(app.game.tokens).toEqual(tokens);
      }
    }
    expect(made).toBeGreaterThan(40);
  });
});
