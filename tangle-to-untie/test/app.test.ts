// @vitest-environment jsdom
/**
 * The puzzle page: AC-8, AC-11 to AC-21 under jsdom. The board is drawn at 343 px (jsdom has no layout). Moves are
 * made as a player makes them: a lit move by its button, a twist by a tap on the strand and a picture in the picker.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as engineModule from '../src/engine/engine';
import { keyHex, size, START, WAY } from '../src/engine/engine';
import { DAMAGED, FIRST_MOVE, FULL, GOAL, LIT_LINE, mount, NO_LIT, SHORTEST, TOO_LONG, UNTIED, type App, type Deps } from '../src/ui/app';
import { readReplay } from '../src/ui/game';
import { TWIST_NOTHING, TWIST_OPENED, TWIST_TIP } from '../src/ui/game';

let root: HTMLElement;
let app: App;
let copied: string[];
let refuse = false;

const clipboard = {
  writeText: async (t: string) => {
    if (refuse) throw new Error('NotAllowedError');
    copied.push(t);
  },
};

function start(hash = '', deps: Deps = {}) {
  history.replaceState(null, '', `/${hash}`);
  root = document.createElement('div');
  document.body.replaceChildren(root);
  app = mount(root, { clipboard, ...deps });
}

const $ = (sel: string) => root.querySelector(sel) as HTMLElement;
const $$ = (sel: string) => [...root.querySelectorAll(sel)] as HTMLElement[];
const button = (name: string) => $$('button').find((b) => b.textContent === name || b.getAttribute('aria-label') === name) as HTMLButtonElement;
const status = () => $('.status').textContent;
const count = () => Number($('.count').textContent);

/** Taps the strand of the token's dart at its number spot, as a finger would. */
function tapStrand(dart: number) {
  const spot = $(`[data-strand-spot="${dart}"]`);
  app.tap([Number(spot.getAttribute('cx')), Number(spot.getAttribute('cy'))]);
}

/** Makes one move of a replay text through the page. */
function move(token: string) {
  if (token[0] === 't') {
    tapStrand(parseInt(token.slice(1, token.indexOf('.')), 36));
    ($(`.choice[data-token="${token}"]`) as HTMLButtonElement).click();
  } else {
    ($(`.move[data-token="${token}"]`) as HTMLButtonElement).click();
  }
}
const moves = (line: string) => line.split('-').forEach(move);
/** The drawing itself: the board's SVG without the fade's class and the two mark layers, which focus and time change. */
function still(): string {
  const svg = $('svg.board-svg').cloneNode(true) as SVGSVGElement;
  svg.classList.remove('fade-in');
  for (const g of svg.querySelectorAll('g.under, g.overlay')) g.replaceChildren();
  return svg.outerHTML;
}

beforeEach(() => {
  copied = [];
  refuse = false;
  localStorage.clear(); // a game kept by one test is not the next one's (AC-27)
});
afterEach(() => {
  vi.useRealTimers();
});

describe('AC-11 a first visit shows the goal, the first move and the 11-crossing drawing', () => {
  it('has the drawing, the count 11 and the two sentences', () => {
    start();
    expect($('.goal').textContent).toBe(GOAL);
    expect($('.goal').textContent).toBe('This loop is not really knotted. Get it to 0 crossings.');
    expect($('.goal-next').textContent).toBe('No move makes it smaller yet. Make it bigger first: tap a strand to twist it.');
    expect($('.goal-next').textContent).toBe(FIRST_MOVE);
    expect(count()).toBe(11);
    expect($$('svg.board-svg')).toHaveLength(1);
    expect($('h1').textContent).toBe('Tangle to Untie');
  });
});

describe('AC-8 the under strand is broken at each crossing', () => {
  it('has one [data-crossing] per crossing and one strand piece from gap to gap, along the way', () => {
    start();
    for (const t of [null, ...WAY.split('-')]) {
      if (t) move(t);
      const n = count();
      expect($$('[data-crossing]')).toHaveLength(n);
      const d = $('path.strand').getAttribute('d') as string;
      expect((d.match(/M /g) ?? []).length).toBe(n || 1);
    }
  });
});

describe('AC-12 lit regions, their buttons and focus', () => {
  it('tints exactly the regions with a lit move, one button each, named by kind and number', () => {
    start();
    expect($$('.tint')).toHaveLength(0);
    expect($('.no-moves').hidden).toBe(false);
    expect($('.no-moves').textContent).toBe(NO_LIT);
    expect($('.no-moves').textContent).toBe('None. Add a twist: tap a strand.');
    moves('tr.2-sq-sk');
    const buttons = $$('.move');
    expect(buttons.map((b) => (b.textContent as string).replace(/\d+$/, '#')).sort()).toEqual(['Pull apart region #', 'Slide across region #']);
    expect(buttons.map((b) => b.dataset.region)).toEqual(['1', '2']);
    expect($$('.tint').map((t) => t.dataset.token).sort()).toEqual(buttons.map((b) => b.dataset.token).sort());
    expect($('.no-moves').hidden).toBe(true);
    expect($('.goal-next').textContent).toBe(LIT_LINE);
    for (const t of [null, ...'pk-sk-so-u13'.split('-')]) {
      if (t) move(t);
      for (const b of $$('.move')) expect(b.textContent).toMatch(/^(Untwist loop|Pull apart region|Slide across region) \d+$/);
      expect($$('.tint')).toHaveLength($$('.move').length);
    }
  });

  it('after a move, focus goes to the first button of the new list, or to the status line when it is empty', () => {
    start();
    move('tr.2');
    expect(document.activeElement).toBe($$('.move')[0]);
    // the untwist of the new loop: the start again, with no lit move
    ($$('.move').find((b) => b.textContent?.startsWith('Untwist')) as HTMLButtonElement).click();
    expect($$('.move')).toHaveLength(0);
    expect(document.activeElement).toBe($('.status'));
  });

  it('a button with focus or the pointer outlines its region and shows its number', () => {
    start();
    moves('tr.2');
    expect($$('.outline')).toHaveLength(1); // the first button took the focus
    const second = $$('.move')[1];
    second.focus();
    expect($$('.outline')).toHaveLength(1);
    expect($('.disc.focused').dataset.number).toBe(second.dataset.region);
    second.blur();
    expect($$('.outline')).toHaveLength(0);
    second.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect($('.disc.focused').dataset.number).toBe(second.dataset.region);
    second.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    expect($$('.outline')).toHaveLength(0);
  });

  it('M1-D1: focus and pointer changes redraw only the overlay; the board nodes a tap starts on stay', () => {
    start();
    move('tr.2');
    const svg = $('svg.board-svg');
    const tint = $('.tint');
    const strand = $('path.strand');
    const second = $$('.move')[1];
    second.focus();
    second.blur();
    second.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    second.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    expect($('svg.board-svg')).toBe(svg);
    expect(svg.contains(tint) && svg.contains(strand)).toBe(true);
    // the layer that changes takes no pointer events, and holds the outline and the numbers
    expect($('g.overlay').getAttribute('pointer-events')).toBe('none');
    expect($('g.overlay').querySelectorAll('.disc').length).toBe($$('.tint').length);
    // a picker choice losing focus changes only the overlay too
    tapStrand(27);
    const withPicker = $('svg.board-svg');
    ($('.choice') as HTMLButtonElement).blur();
    expect($('svg.board-svg')).toBe(withPicker);
  });

  it('on a nested drawing a number too small to read is left out until its button has focus (S3-1)', () => {
    const spiral = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-t0.0-k1.4.2-k9.e.0-kh.m.0-kp.u.0-kx.12.0-k15.1a.0';
    start(`#r=1:${spiral}`);
    for (let k = 0; k < 24; k++) button('Next').click();
    button('Play from here').click();
    expect(count()).toBe(14);
    const lit = $$('.move');
    expect(lit.length).toBeGreaterThan(0);
    expect($$('.disc')).toHaveLength(0);
    lit[0].focus();
    expect($$('.disc')).toHaveLength(1);
    expect(Number($('.disc text').getAttribute('font-size'))).toBeGreaterThanOrEqual(13);
  });

  it('a held key does nothing: a keydown with repeat is stopped', () => {
    start();
    move('tr.2');
    const b = $$('.move')[0];
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    b.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    const once = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    b.dispatchEvent(once);
    expect(once.defaultPrevented).toBe(false);
  });
});

describe('AC-13 tapping a strand opens the twist picker', () => {
  it('highlights the strand and offers four pictures with names; a focused one outlines its region', () => {
    start();
    tapStrand(27);
    expect($('.sheet').hidden).toBe(false);
    expect($('.highlight').dataset.strand).toBe('27');
    const choices = $$('.choice');
    expect(choices).toHaveLength(4);
    for (const c of choices) {
      expect(c.getAttribute('aria-label')).toMatch(/^Loop (up|down|left|right), (left|right|top|bottom) end crosses over$/);
      expect(c.querySelectorAll('svg path')).toHaveLength(3);
    }
    expect(document.activeElement).toBe(choices[0]);
    expect($$('.outline')).toHaveLength(1);
    choices[0].blur();
    expect($$('.outline')).toHaveLength(0);
    choices[2].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect($$('.outline')).toHaveLength(1);
  });

  it('Escape closes it with nothing changed; Cancel too', () => {
    start();
    const before = $('[data-board]').innerHTML;
    tapStrand(27);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect($('.sheet').hidden).toBe(true);
    expect(count()).toBe(11);
    expect($('[data-board]').innerHTML).toBe(before);
    tapStrand(27);
    button('Cancel').click();
    expect($('.sheet').hidden).toBe(true);
    expect(app.game.moves).toBe(0);
  });

  it('a choice applies its twist (+1)', () => {
    start();
    tapStrand(27);
    ($('.choice[data-token="tr.2"]') as HTMLButtonElement).click();
    expect(count()).toBe(12);
    expect(app.game.tokens).toEqual(['tr.2']);
    expect($('.sheet').hidden).toBe(true);
  });

  it('a tap in a tinted region takes its move; a tap on the board element is turned into board px', () => {
    start();
    move('tr.2');
    const lit = app.board();
    expect(lit.size).toBe(343);
    const disc = $('.disc');
    const [x, y] = [Number(disc.querySelector('circle')?.getAttribute('cx')), Number(disc.querySelector('circle')?.getAttribute('cy'))];
    // the board's click handler, with the svg 686 px wide on the page
    const svg = $('svg.board-svg');
    svg.getBoundingClientRect = () => ({ left: 10, top: 20, width: 686, height: 686, right: 696, bottom: 706, x: 10, y: 20, toJSON: () => ({}) });
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10 + 2 * x, clientY: 20 + 2 * y }));
    expect(app.game.moves).toBe(2);
  });

  it('a tap far from the curve does nothing', () => {
    start();
    app.tap([1, 1]);
    expect($('.sheet').hidden).toBe(true);
    // with no size (jsdom's default), a click is ignored
    $('svg.board-svg').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(app.game.moves).toBe(0);
  });
});

describe('AC-14 what a twist says', () => {
  it('"A new move lit up." when it lights a move beside the new crossing', () => {
    start();
    move('tr.2');
    expect(status()).toContain(TWIST_OPENED);
    expect(status()).toBe('Twisted a strand: 12 crossings, 2 lit moves. A new move lit up.');
  });

  it('a twist that opens nothing says so, and the second in a row from the start adds the tip', () => {
    start();
    move('t0.0');
    expect(status()).toBe(`Twisted a strand: 12 crossings, 1 lit move. ${TWIST_NOTHING}`);
    expect(status()).not.toContain('Tip:');
    button('Undo').click();
    move('t0.1');
    expect(status()).toBe(`Twisted a strand: 12 crossings, 1 lit move. ${TWIST_NOTHING} ${TWIST_TIP}`);
    expect(TWIST_TIP).toBe(
      'Tip: twist a strand beside a region with two crossings, with the loop away from it. The region then has three, and you can slide across it if the new crossing goes the right way.',
    );
    expect(TWIST_NOTHING).toBe('That twist opens nothing. Undo it, or try another strand.');
  });

  it('a useful twist between them breaks the row; a twist away from the start never adds the tip', () => {
    start();
    move('t0.0');
    button('Undo').click();
    move('tr.2');
    button('Undo').click();
    move('t0.0');
    expect(status()).not.toContain('Tip:');
    move('t0.0');
    move('t0.0');
    expect(status()).not.toContain('Tip:');
  });
});

describe('AC-15 Undo and Start again', () => {
  it('Undo is disabled at the start, and brings back the previous position drawn as it was', () => {
    start();
    expect(button('Undo').disabled).toBe(true);
    moves('tr.2-sq');
    const drawn = still();
    move('sk');
    button('Undo').click();
    expect(still()).toBe(drawn);
    expect(count()).toBe(12);
    expect(status()).toBe('Undone: the slide. 12 crossings, 3 lit moves.');
    button('Undo').click();
    button('Undo').click();
    expect(button('Undo').disabled).toBe(true);
    expect(count()).toBe(11);
    expect(document.activeElement).toBe($('.status'));
  });

  it('Start again asks once on the same button, then returns to 11', () => {
    start();
    expect(button('Start again').disabled).toBe(true);
    moves('tr.2-sq-sk-pk');
    expect(count()).toBe(10);
    const b = $('.controls [data-action="restart"]') as HTMLButtonElement;
    b.click();
    expect(b.textContent).toBe('Sure? Start again');
    expect(count()).toBe(10);
    expect(document.activeElement).toBe(b);
    b.click();
    expect(count()).toBe(11);
    expect(app.game.moves).toBe(0);
    expect(b.textContent).toBe('Start again');
  });

  it('the question goes away with another action or Escape', () => {
    start();
    move('tr.2');
    const b = $('.controls [data-action="restart"]') as HTMLButtonElement;
    b.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(b.textContent).toBe('Start again');
    b.click();
    button('Copy link').click();
    expect(b.textContent).toBe('Start again');
    b.click();
    $$('.move')[0].click();
    expect(b.textContent).toBe('Start again');
    expect(app.game.moves).toBe(2);
  });
});

describe('AC-16 the board holds at most 14 crossings', () => {
  it('at 14 a tap on a strand offers no twist and says why', () => {
    start();
    moves('t0.0-t0.0-t0.0');
    expect(count()).toBe(14);
    tapStrand(0);
    expect($('.sheet').hidden).toBe(true);
    expect(status()).toBe(FULL);
    expect(FULL).toBe('14 crossings is the most this board holds. Undo, or use a lit move.');
  });
});

describe('AC-17 the chart', () => {
  it('has one point per position, a dashed line at 11 labelled start, the peak labelled, and the numbers as text', () => {
    start();
    expect($$('.chart-point')).toHaveLength(1);
    expect($('.chart-start')).not.toBeNull();
    expect($('.chart-start-label').textContent).toBe('start');
    moves('tr.2-sq-sk-pk');
    expect($$('.chart-point').map((p) => Number(p.dataset.value))).toEqual([11, 12, 12, 12, 10]);
    expect($('.chart-peak').textContent).toBe('peak 12');
    expect($('.chart-text').textContent).toBe('Crossings after each move, from the start (4 moves): 11, 12, 12, 12, 10. Highest: 12.');
    button('Undo').click();
    expect($$('.chart-point')).toHaveLength(4);
  });

  it('after the 18-move way its values are AC-3\'s table', () => {
    start();
    moves(WAY);
    expect($$('.chart-point').map((p) => Number(p.dataset.value))).toEqual([11, 12, 12, 12, 10, 10, 10, 9, 10, 10, 10, 8, 8, 6, 6, 4, 3, 1, 0]);
  });
});

describe('AC-18 winning', () => {
  it('draws a plain circle and the panel with moves, peak, hints, the 18-move sentence and two buttons', () => {
    start();
    moves(WAY);
    expect(count()).toBe(0);
    expect($$('[data-crossing]')).toHaveLength(0);
    expect($('path.strand').getAttribute('d')).toMatch(/ A .* Z$/);
    const win = $('.win');
    expect(win.hidden).toBe(false);
    expect($('#win-title').textContent).toBe(UNTIED);
    expect($('#win-title').textContent).toBe('Untied. It was never knotted.');
    expect($('.win-facts').textContent).toBe('18 moves, peak 12 crossings, 0 hints used.');
    expect($('.win-shortest').textContent).toBe(SHORTEST);
    expect(SHORTEST).toBe('Without going above 12 crossings, no way here is shorter than 18 moves.');
    expect([...win.querySelectorAll('button')].filter((b) => !b.hidden).map((b) => b.textContent)).toEqual(['Copy replay link', 'Start again']);
    expect($('.moves').hidden).toBe(true);
    // the board takes no taps now
    app.tap([171, 171]);
    expect($('.sheet').hidden).toBe(true);
  });

  it('counts only the moves of the line: undone ones are not counted', () => {
    start();
    move('t0.0');
    button('Undo').click();
    moves(WAY);
    expect($('.win-facts').textContent).toBe('18 moves, peak 12 crossings, 0 hints used.');
  });

  it('Start again in the panel asks once, then returns to 11', () => {
    start();
    moves(WAY);
    const b = $('.win [data-action="restart"]') as HTMLButtonElement;
    b.click();
    b.click();
    expect(count()).toBe(11);
    expect($('.win').hidden).toBe(true);
  });
});

describe('AC-19 Copy link', () => {
  it('puts <origin>/#r=1:<the moves> on the clipboard', async () => {
    start();
    moves('tr.2-sq');
    button('Copy link').click();
    await vi.waitFor(() => expect(copied).toEqual([`${location.origin}/#r=1:tr.2-sq`]));
    expect(status()).toMatch(/^Link copied/);
    expect($('.copy-fallback').hidden).toBe(true);
  });

  it('the winning panel copies the whole line', async () => {
    start();
    moves(WAY);
    button('Copy replay link').click();
    await vi.waitFor(() => expect(copied).toEqual([`${location.origin}/#r=1:${WAY}`]));
  });

  it('if the clipboard is refused, the link is shown selected in a text field', async () => {
    refuse = true;
    start();
    move('tr.2');
    button('Copy link').click();
    await vi.waitFor(() => expect($('.copy-fallback').hidden).toBe(false));
    const field = $('.copy-field') as HTMLInputElement;
    expect(field.value).toBe(`${location.origin}/#r=1:tr.2`);
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
  });

  it('with no clipboard at all, the same', async () => {
    start('', { clipboard: null });
    button('Copy link').click();
    await vi.waitFor(() => expect($('.copy-fallback').hidden).toBe(false));
    expect(($('.copy-field') as HTMLInputElement).value).toBe(`${location.origin}/#r=1:`);
  });

  it('a line of more than 600 moves cannot be shared, and the page says so', async () => {
    start();
    for (let i = 0; i < 301; i++) {
      app.game.play('t0.0');
      app.game.play(engineModule.litMoves(app.game.diagram).find((m) => m.kind === 'R1-')?.token as string);
    }
    expect(app.game.moves).toBe(602);
    button('Copy link').click();
    await vi.waitFor(() => expect(status()).toBe(TOO_LONG));
    expect(copied).toEqual([]);
    app.game.undo();
    app.game.undo();
    button('Copy link').click();
    await vi.waitFor(() => expect(copied).toHaveLength(1));
  });
});


describe('AC-20 a replay link', () => {
  it('shows step 0 with Back, Play, Next and Play from here; k presses of Next show the position after k moves', () => {
    start(`#r=1:${WAY}`);
    expect(app.mode).toBe('replay');
    expect($('.replay').hidden).toBe(false);
    expect($('.replay-step').textContent).toBe('Step 0 of 18');
    for (const name of ['Back', 'Play', 'Next', 'Play from here']) expect(button(name)).toBeTruthy();
    expect(button('Back').disabled).toBe(true);
    expect(count()).toBe(11);
    expect($('.moves').hidden).toBe(true);
    expect($('.controls').hidden).toBe(true);
    const way = readReplay(`#r=1:${WAY}`);
    if (way === null || way === 'damaged') throw new Error('the way is a replay');
    for (let k = 1; k <= 18; k++) {
      button('Next').click();
      expect($('.replay-step').textContent).toBe(`Step ${k} of 18`);
      expect(count()).toBe(size(way.line[k].drawn.diagram));
      expect($$('.chart-point')).toHaveLength(k + 1);
    }
    expect(button('Next').disabled).toBe(true);
    button('Back').click();
    expect($('.replay-step').textContent).toBe('Step 17 of 18');
    // a tap does nothing in a replay
    app.tap([171, 171]);
    expect($('.sheet').hidden).toBe(true);
  });

  it('opening a link lays out only the step shown (R1.1-3)', () => {
    start(`#r=1:${WAY}`);
    expect(app.game.line.map((p) => p.isDrawn)).toEqual([true, ...Array(18).fill(false)]);
    button('Next').click();
    button('Next').click();
    expect(app.game.line.filter((p) => p.isDrawn)).toHaveLength(3);
  });

  it('Play steps on by itself until the end, and Pause stops it', () => {
    vi.useFakeTimers();
    start(`#r=1:tr.2-sq-sk`);
    button('Play').click();
    expect(button('Pause')).toBeTruthy();
    vi.advanceTimersByTime(800);
    expect($('.replay-step').textContent).toBe('Step 1 of 3');
    button('Pause').click();
    vi.advanceTimersByTime(5000);
    expect($('.replay-step').textContent).toBe('Step 1 of 3');
    button('Play').click();
    vi.advanceTimersByTime(5000);
    expect($('.replay-step').textContent).toBe('Step 3 of 3');
    expect(button('Play').disabled).toBe(true);
  });

  it('Play from here continues as a normal game with that history', () => {
    start(`#r=1:${WAY}`);
    for (let k = 0; k < 4; k++) button('Next').click();
    button('Play from here').click();
    expect(app.mode).toBe('play');
    expect(app.game.tokens).toEqual(WAY.split('-').slice(0, 4));
    expect(location.hash).toBe('');
    expect(count()).toBe(10);
    expect($$('.chart-point')).toHaveLength(5);
    expect(button('Undo').disabled).toBe(false);
    moves(WAY.split('-').slice(4).join('-'));
    expect($('.win').hidden).toBe(false);
  });

  it('a replay opened by a change of the hash shows the moves of the link, and offers no Copy link (R1.1-5)', () => {
    start();
    history.replaceState(null, '', `/#r=1:tr.2-sq`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app.mode).toBe('replay');
    button('Next').click();
    const r = engineModule.apply(START, 'tr.2');
    if (!r.ok) throw r.error;
    expect(keyHex(app.game.line[1].drawn.diagram)).toBe(keyHex(r.diagram));
    expect(keyHex(app.game.line[1].drawn.diagram)).not.toBe(keyHex(START));
    // both Copy link buttons are hidden in a replay
    for (const b of $$('[data-action="copy"]')) expect((b.closest('[hidden]') as HTMLElement | null)?.hidden).toBe(true);
  });

  it('when the replay\'s address goes (Back), the page is the puzzle again, as it was kept (R1.1-1, AC-27)', () => {
    start();
    move('tr.2');
    history.replaceState(null, '', `/#r=1:tr.2-sq`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app.mode).toBe('replay');
    history.replaceState(null, '', `/`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app.mode).toBe('play');
    expect($('.replay').hidden).toBe(true);
    expect(count()).toBe(12);
    expect(app.game.tokens).toEqual(['tr.2']);
    expect(status()).toBe(GOAL);
  });

  it('when the replay\'s address goes and nothing was kept (storage blocked), the page is the puzzle at its start (R1.1-1)', () => {
    start('', { storage: null });
    move('tr.2');
    history.replaceState(null, '', `/#r=1:tr.2-sq`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app.mode).toBe('replay');
    history.replaceState(null, '', `/`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app.mode).toBe('play');
    expect($('.replay').hidden).toBe(true);
    expect($('.controls').hidden).toBe(false);
    expect(count()).toBe(11);
    expect(app.game.moves).toBe(0);
    expect(status()).toBe(GOAL);
  });

  it('a hash that stops being a replay while playing changes nothing', () => {
    start();
    move('tr.2');
    history.replaceState(null, '', `/#other`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app.mode).toBe('play');
    expect(app.game.moves).toBe(1);
  });
});

describe('AC-21 a damaged link', () => {
  const cases = [
    ['an unknown version', '#r=2:tr.2'],
    ['an illegal move', '#r=1:tr.2-u0-zz'],
    ['an illegal first move', '#r=1:u0'],
    ['a move after the circle', `#r=1:${WAY}-t0.0`],
    ['more than 600 moves', `#r=1:${Array.from({ length: 601 }, (_, i) => (i % 2 ? 'u0' : 't0.0')).join('-')}`],
    ['a text far too long', `#r=1:${'t0.0-'.repeat(3000)}`],
    ['no colon', '#r=1'],
    ['bad escapes', '#r=1:%E0%A4%A'],
  ];
  it.each(cases)('%s says so and offers the puzzle', (_name, hash) => {
    start(hash);
    expect(app.mode).toBe('play');
    expect($('.damaged').hidden).toBe(false);
    expect($('.damaged-text').textContent).toBe(DAMAGED);
    expect(DAMAGED).toBe('This replay link is damaged or too long.');
    button('Play the puzzle').click();
    expect($('.damaged').hidden).toBe(true);
    expect(location.hash).toBe('');
    expect(count()).toBe(11);
  });

  it('600 moves is not too long, and an empty line is step 0 of 0', () => {
    const six = Array.from({ length: 600 }, (_, i) => (i % 2 ? 'u0' : 't0.0')).join('-');
    // t0.0 at the start, then the untwist of its loop: find the loop's token once
    const first = readReplay('#r=1:t0.0');
    if (first === null || first === 'damaged') throw new Error('t0.0 is legal');
    const u = engineModule.litMoves(first.diagram).find((m) => m.kind === 'R1-')?.token as string;
    const line = six.replaceAll('u0', u);
    start(`#r=1:${line}`);
    expect(app.mode).toBe('replay');
    expect($('.replay-step').textContent).toBe('Step 0 of 600');
    start('#r=1:');
    expect($('.replay-step').textContent).toBe('Step 0 of 0');
    expect(START.theta.length).toBe(44);
  });

  it('a hash that is not a replay is the puzzle', () => {
    start('#something');
    expect(app.mode).toBe('play');
    expect($('.damaged').hidden).toBe(true);
  });
});
