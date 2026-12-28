// @vitest-environment jsdom
/**
 * Push a strand: AC-29 (pick a strand, then one on a region with it, the region when there are two, then over or under
 * and, through the outside, which way round; by tap, by keyboard; disabled above 12 crossings with AC-16's sentence)
 * and AC-30 (either order of picking gives the same position and the same replay token).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { apply, faceOf, faces, increases, keyHex, size, START, WAY, type Diagram } from '../src/engine/engine';
import { numberedStrands, onBoard, tintPolygon } from '../src/draw/board';
import { partners, pushChoices, pushOfToken, pushPicture, sharedRegions, strandOf } from '../src/draw/push';
import { FULL, mount, PICK_FIRST, PICK_REGION, type App } from '../src/ui/app';
import { lineOf } from '../src/engine/search';
import { startPosition } from '../src/ui/game';
import { KEY } from '../src/ui/store';

const allStrands = (d: Diagram) => [...new Set(d.theta.map((_, x) => strandOf(d.theta, x)))].sort((a, b) => a - b);
const positions = (lineOf(START, WAY.split('-')) as Diagram[]).filter((d) => size(d) > 0);

describe('AC-30 the choices: either order gives the same token and the same position', () => {
  it('every pair of strands on a region, along the 18-move way: each choice in one order has its twin in the other', () => {
    let pairs = 0;
    for (const d of positions) {
      const listed = new Set(increases(d, 99).filter((m) => m.kind === 'R2+').map((m) => m.token));
      const made = new Set<string>();
      for (const a of allStrands(d)) {
        for (const b of partners(d, a)) {
          const regions = sharedRegions(d, a, b);
          expect(regions.length).toBeGreaterThanOrEqual(1);
          expect(regions.length).toBeLessThanOrEqual(2);
          for (const r of regions) {
            const there = sharedRegions(d, b, a).find((q) => q.face[0] === r.face[0]);
            expect(there).toBeDefined();
            const ab = pushChoices(r, 'Strand A', 'Strand B');
            const ba = pushChoices(there as never, 'Strand B', 'Strand A');
            expect(ab).toHaveLength(r.outer ? 4 : 2);
            for (const c of ab) {
              made.add(c.token);
              // "A over B" picked A first is "B under A" picked B first, the same way round
              const twin = ba.find((q) => q.over !== c.over && q.way === (c.way === null ? null : c.way === 'clockwise' ? 'anticlockwise' : 'clockwise'));
              const same = ba.find((q) => q.token === c.token);
              expect(same).toBeDefined();
              expect(same?.over).toBe(!c.over);
              // going round from B to A the other way passes the same strands
              if (c.way) expect(twin?.token).toBe(c.token);
              const one = apply(d, c.token, 99);
              const two = apply(d, (same as { token: string }).token, 99);
              expect(one.ok && two.ok && keyHex(one.diagram) === keyHex(two.diagram)).toBe(true);
              pairs++;
            }
          }
        }
      }
      // and every push the engine lists is offered
      expect([...made].sort()).toEqual([...listed].sort());
    }
    expect(pairs).toBeGreaterThan(1000);
  });

  it('through the outside: the strands a choice goes round end up inside, the others stay outside', () => {
    let checked = 0;
    for (const d of positions) {
      const outer = faceOf(d.theta, d.outer as number);
      for (const a of allStrands(d)) {
        for (const b of partners(d, a)) {
          for (const r of sharedRegions(d, a, b).filter((x) => x.outer)) {
            expect(new Set(r.face)).toEqual(new Set(outer));
            for (const c of pushChoices(r, 'A', 'B')) {
              const res = apply(d, c.token, 99);
              if (!res.ok) throw res.error;
              const outside = new Set(faceOf(res.diagram.theta, res.diagram.outer as number));
              for (const x of c.wraps) expect(outside.has(x)).toBe(false);
              for (const x of r.face) if (x !== r.first && x !== r.second && !c.wraps.includes(x)) expect(outside.has(x)).toBe(true);
              checked++;
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('the outer region, walked in its dart order, goes clockwise round the drawing as shown (so the words are right)', () => {
    for (const d of positions) {
      const drawn = startPosition(d).drawn;
      const board = onBoard(drawn, 343);
      // the outer region's edge as drawn, in dart order; on the screen (y down) a clockwise walk has a positive area
      const poly = tintPolygon(drawn, board, faces(d.theta).find((f) => f.includes(d.outer as number)) as number[]);
      let area = 0;
      for (let i = 0; i < poly.length; i++) {
        const [p, q] = [poly[i], poly[(i + 1) % poly.length]];
        area += p[0] * q[1] - q[0] * p[1];
      }
      expect(area).toBeGreaterThan(0);
    }
  });

  it('names, pictures and tokens read back', () => {
    const r = sharedRegions(START, 3, 37)[0]; // k3.16: darts 3 and 42 (base 36), strands 3 and 37 (theta[42] = 37)
    const names = pushChoices(r, 'Strand 1', 'Strand 2').map((c) => c.name);
    expect(names).toEqual([
      'Strand 1 over strand 2, clockwise round the outside',
      'Strand 1 over strand 2, anticlockwise round the outside',
      'Strand 1 under strand 2, clockwise round the outside',
      'Strand 1 under strand 2, anticlockwise round the outside',
    ]);
    expect(pushPicture(true)).not.toBe(pushPicture(false));
    expect(pushPicture(true)).toMatch(/aria-hidden="true"/);
    expect(pushOfToken(START, 'k3.16.2')).toEqual({ region: { face: r.face, outer: true, first: 3, second: 42 }, variant: 2 });
    expect(pushOfToken(START, 'tr.2')).toBeNull();
    expect(pushOfToken(START, 'k0.1.0')).toBeNull(); // not on one region
    expect(sharedRegions(START, 3, 3)).toEqual([]);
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
const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
const pushButton = () => btn('[data-action="push"]');

function start(hash = '') {
  history.replaceState(null, '', `/${hash}`);
  root = document.createElement('div');
  document.body.replaceChildren(root);
  app = mount(root, { clipboard: null, reducedMotion: true, storage: localStorage });
}
function at(line: string) {
  localStorage.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: line, hints: 0 }));
  start();
}
const number = (dart: number) => numberedStrands(app.game.current.drawn, app.board()).find((s) => s.dart === dart)?.number;
function tapStrand(dart: number) {
  const spot = $(`[data-strand-spot="${dart}"]`);
  app.tap([Number(spot.getAttribute('cx')), Number(spot.getAttribute('cy'))]);
}
/** Two positions with a pair of strands on two regions: both inner (after tr.2), and one of them the outside. */
const TWO_INNER = 'tr.2';
const TWO_OUTER = 'kx.t.1-pt-tq.0-u1a-k3.h.3-p1b-tx.3-u1a-k6.a.0-p18-kn.h.0-p18-kq.14.1-pq-ko.12.1-po-k0.g.1-p1b-k10.s.0-sq-u1f-sr';
/** A pair of strands of a position that shares exactly k regions (the outside among them, or not). */
function pairSharing(d: Diagram, k: number, outer?: boolean): [number, number] {
  for (const a of allStrands(d)) {
    for (const b of partners(d, a)) {
      const r = sharedRegions(d, a, b);
      if (r.length === k && (outer === undefined || r.some((x) => x.outer) === outer)) return [a, b];
    }
  }
  throw new Error('no such pair');
}

beforeEach(() => localStorage.clear());

describe('AC-29 Push a strand', () => {
  it('by keyboard: the strands, then the strands on a region with the first, then over or under; +2 crossings', () => {
    start();
    expect(pushButton().disabled).toBe(false);
    pushButton().click();
    expect(status()).toBe(PICK_FIRST);
    expect($('.push').hidden).toBe(false);
    expect($('.moves').hidden).toBe(true);
    const all = $$('.push-pick');
    expect(all).toHaveLength(22);
    expect(document.activeElement).toBe(all[0]);
    expect($$('.disc.strand-disc')).toHaveLength(22); // numbered on the drawing
    const [a, b] = pairSharing(START, 1, false);
    btn(`.push-pick[data-dart="${a}"]`).click();
    expect($$('polyline.highlight').map((p) => Number(p.dataset.strand))).toEqual([a]);
    expect($('.push-hint').textContent).toBe(`Pick the second strand: one on a region with strand ${number(a)}.`);
    // only strands on a region with the first can be picked
    const offered = $$('.push-pick').map((x) => Number(x.dataset.dart));
    expect(offered.sort((p, q) => p - q)).toEqual(partners(START, a));
    expect(offered).not.toContain(a);
    expect($$('.disc.strand-disc')).toHaveLength(offered.length);
    btn(`.push-pick[data-dart="${b}"]`).click();
    expect($('.sheet').hidden).toBe(false);
    expect($('#picker-title').textContent).toBe(`Push strand ${number(a)} across strand ${number(b)}`);
    expect(status()).toBe(`Push strand ${number(a)} across strand ${number(b)}: pick over or under.`);
    expect($$('polyline.highlight').map((p) => Number(p.dataset.strand)).sort()).toEqual([a, b].sort());
    const choices = $$('.choice');
    expect(choices.map((c) => c.getAttribute('aria-label'))).toEqual([
      `Strand ${number(a)} over strand ${number(b)}`,
      `Strand ${number(a)} under strand ${number(b)}`,
    ]);
    expect(document.activeElement).toBe(choices[0]);
    // focusing a choice outlines its region
    expect($$('path.outline[data-outline="region"]')).toHaveLength(1);
    (choices[1] as HTMLButtonElement).click();
    expect(count()).toBe(13);
    expect(app.game.current.move?.kind).toBe('R2+');
    expect(status()).toMatch(/^Pushed two strands: 13 crossings/);
    expect($('.push').hidden).toBe(true);
    expect($('.sheet').hidden).toBe(true);
  });

  it('two shared regions: the region is asked, by number on the board or "The outside"; through the outside, which way round', () => {
    at(TWO_OUTER);
    const [a, b] = pairSharing(app.game.diagram, 2, true);
    pushButton().click();
    btn(`.push-pick[data-dart="${a}"]`).click();
    btn(`.push-pick[data-dart="${b}"]`).click();
    expect(status()).toBe(PICK_REGION);
    const options = $$('.region-pick');
    expect(options.map((o) => o.textContent).sort()).toEqual(['Region 1', 'The outside']);
    expect(document.activeElement).toBe(options[0]);
    // the inner region's number is on the board, and focusing its button outlines it
    const inner = options.find((o) => o.textContent === 'Region 1') as HTMLButtonElement;
    inner.focus();
    expect($$('.disc').map((d) => d.dataset.number)).toEqual(['1']);
    expect($$('path.outline[data-outline="region"]')).toHaveLength(1);
    (options.find((o) => o.textContent === 'The outside') as HTMLButtonElement).click();
    // the status says what the sheet now asks, not "Pick the one to push through" (acceptance m3 note 4)
    expect(status()).toBe(`Push strand ${number(a)} across strand ${number(b)}: pick over or under, and which way round.`);
    const names = $$('.choice').map((c) => c.getAttribute('aria-label'));
    expect(names).toHaveLength(4);
    expect(names.filter((n) => /clockwise round the outside$/.test(n as string))).toHaveLength(4);
    expect($$('.choice-text').map((t) => t.textContent)).toEqual(['Over ↻', 'Over ↺', 'Under ↻', 'Under ↺']);
    const n = count();
    ($$('.choice')[3] as HTMLButtonElement).click();
    expect(count()).toBe(n + 2);
  });

  it('two inner regions: both are numbered on the board and named by number', () => {
    at(TWO_INNER);
    const [a, b] = pairSharing(app.game.diagram, 2, false);
    pushButton().click();
    btn(`.push-pick[data-dart="${a}"]`).click();
    btn(`.push-pick[data-dart="${b}"]`).click();
    expect($$('.region-pick').map((o) => o.textContent)).toEqual(['Region 1', 'Region 2']);
    expect($$('.disc').map((d) => d.dataset.number)).toEqual(['1', '2']);
    expect($$('.disc.focused').map((d) => d.dataset.number)).toEqual(['1']);
    const second = $$('.region-pick')[1];
    second.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect($$('.disc.focused').map((d) => d.dataset.number)).toEqual(['2']);
    second.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    expect($$('.disc.focused')).toHaveLength(0);
  });

  it('by tap: strands by their spots, a strand not on a region with the first is refused, the region by a tap in it', () => {
    at(TWO_OUTER);
    const d = app.game.diagram;
    const n = count();
    const [a, b] = pairSharing(d, 2, true);
    pushButton().click();
    tapStrand(a);
    tapStrand(a);
    expect(status()).toBe(`That is strand ${number(a)} again. Pick a second strand, on a region with it.`);
    const stranger = allStrands(d).find((s) => s !== a && !partners(d, a).includes(s)) as number;
    tapStrand(stranger);
    expect(status()).toBe(`Strand ${number(stranger)} is not on a region with strand ${number(a)}. Pick another.`);
    app.tap([1, 1]); // nothing near: nothing
    tapStrand(b);
    expect(status()).toBe(PICK_REGION);
    // a tap inside the inner region picks it
    const region = sharedRegions(d, a, b).find((r) => !r.outer)?.face as number[];
    const poly = tintPolygon(app.game.current.drawn, app.board(), region);
    const mid = poly.reduce((s, p) => [s[0] + p[0] / poly.length, s[1] + p[1] / poly.length], [0, 0]);
    app.tap(mid as [number, number]);
    expect($('.sheet').hidden).toBe(false);
    expect($$('.choice')).toHaveLength(2);
    // a tap on the board while the choices are open does nothing
    tapStrand(a);
    expect($$('.choice')).toHaveLength(2);
    ($$('.choice')[0] as HTMLButtonElement).click();
    expect(count()).toBe(n + 2);
    // the outside by a tap at the board's corner
    btn('.count-row [data-action="undo"]').click();
    pushButton().click();
    tapStrand(a);
    tapStrand(b);
    app.tap([3, 3]);
    expect($$('.choice')).toHaveLength(4);
  });

  it('a tap in a region that is not offered asks again', () => {
    at(TWO_INNER);
    const [a, b] = pairSharing(app.game.diagram, 2, false);
    pushButton().click();
    tapStrand(a);
    tapStrand(b);
    app.tap([3, 3]); // the outside, not one of the two
    expect(status()).toBe(PICK_REGION);
    expect($('.sheet').hidden).toBe(true);
    btn('.region-pick').click();
    expect($$('.choice')).toHaveLength(2);
  });

  it('Escape cancels at every step, and Cancel too: nothing changes', () => {
    at(TWO_INNER);
    const [a, b] = pairSharing(app.game.diagram, 2, false);
    const steps: (() => void)[] = [
      () => undefined,
      () => btn(`.push-pick[data-dart="${a}"]`).click(),
      () => btn(`.push-pick[data-dart="${b}"]`).click(),
      () => btn('.region-pick').click(),
    ];
    for (let k = 0; k < steps.length; k++) {
      pushButton().click();
      for (let i = 1; i <= k; i++) steps[i]();
      escape();
      expect(status()).toBe('No push made.');
      expect($('.push').hidden).toBe(true);
      expect($('.sheet').hidden).toBe(true);
      expect($$('polyline.highlight')).toHaveLength(0);
      expect(document.activeElement).toBe(pushButton());
      expect(app.game.moves).toBe(1);
    }
    pushButton().click();
    btn('[data-action="push-cancel"]').click();
    expect(status()).toBe('No push made.');
    pushButton().click();
    steps[1]();
    steps[2]();
    steps[3]();
    btn('.sheet [data-action="cancel"]').click();
    expect(status()).toBe('No push made.');
    expect(app.game.moves).toBe(1);
    // focus on a strand's button highlights it
    pushButton().click();
    const first = $$('.push-pick')[0];
    expect($$('path.highlight').map((p) => p.dataset.strand)).toEqual([first.dataset.dart]);
  });

  it('above 12 crossings the button is disabled with AC-16\'s sentence; at 12 it works', () => {
    at('tr.2'); // 12
    expect(pushButton().disabled).toBe(false);
    expect($('.push-full').hidden).toBe(true);
    expect(pushButton().hasAttribute('aria-describedby')).toBe(false);
    at('tr.2-t0.0'); // 13
    expect(count()).toBe(13);
    expect(pushButton().disabled).toBe(true);
    expect($('.push-full').hidden).toBe(false);
    expect($('.push-full').textContent).toBe(FULL);
    expect(FULL).toBe('14 crossings is the most this board holds. Undo, or use a lit move.');
    expect(pushButton().getAttribute('aria-describedby')).toBe('push-full');
    // AC-16 itself, at 14: no twist, the same sentence
    at('tr.2-t0.0-t0.0');
    expect(count()).toBe(14);
    tapStrand(0);
    expect($('.sheet').hidden).toBe(true);
    expect(status()).toBe(FULL);
    btn('[data-action="twist"]').click();
    expect(status()).toBe(FULL);
  });

  it('AC-30 on the page: picked in either order, the matching choices make the same move', () => {
    for (const outer of [false, true]) {
      const [a, b] = pairSharing(START, 1, outer);
      const tokens: string[] = [];
      for (const [x, y, label] of [
        [a, b, 'over'],
        [b, a, 'under'],
      ] as const) {
        localStorage.clear();
        start();
        pushButton().click();
        btn(`.push-pick[data-dart="${x}"]`).click();
        btn(`.push-pick[data-dart="${y}"]`).click();
        const way = outer ? (label === 'over' ? 'clockwise' : 'anticlockwise') : null;
        const choice = $$('.choice').find((c) => {
          const n = c.getAttribute('aria-label') as string;
          return n.includes(` ${label} `) && (way === null || n.endsWith(`, ${way} round the outside`));
        }) as HTMLButtonElement;
        choice.click();
        tokens.push(app.game.tokens[0]);
      }
      expect(tokens[0]).toBe(tokens[1]);
    }
  });

  it('at 375 px the push panel\'s buttons are the page\'s 44 px buttons (Playwright measures them)', () => {
    start();
    pushButton().click();
    for (const b of $$('.push-pick')) expect(b.classList.contains('btn')).toBe(true);
  });
});
