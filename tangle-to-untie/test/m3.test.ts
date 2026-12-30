// @vitest-environment jsdom
/**
 * Milestone 3 under jsdom: AC-35 (the warm-up, `#w`), AC-36 (Watch a solution), the header's "How it works", and
 * Manager's notes on milestone 2 taken here (acceptance/m2.md, "For Builder" 1, 2 and 6). Push a strand and hints are
 * in test/push.test.ts and test/hints.test.ts; R2.1-1 and R2.1-2 in test/fault.test.ts.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { faces, keyHex, litMoves, size, WARM_UP, WAY, type Diagram } from '../src/engine/engine';
import { mount, SHORTEST, UNTIED_WARM, WARM_NOTE, WATCH_ASK, WATCH_LABEL, type App } from '../src/ui/app';
import { readLine } from '../src/ui/game';
import { staticApp } from '../src/ui/static';
import { KEY, load, WARM_KEY } from '../src/ui/store';

let root: HTMLElement;
let app: App;
const $ = (sel: string) => root.querySelector(sel) as HTMLElement;
const $$ = (sel: string) => [...root.querySelectorAll(sel)] as HTMLElement[];
const btn = (sel: string) => $(sel) as HTMLButtonElement;
const status = () => $('.status').textContent as string;
const count = () => Number($('.count').textContent);
const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
const visible = (sel: string) => $$(sel).filter((e) => !e.hidden && !e.closest('[hidden]'));

function start(hash = '') {
  history.replaceState(null, '', `/${hash}`);
  root = document.createElement('div');
  document.body.replaceChildren(root);
  app = mount(root, { clipboard: null, reducedMotion: true, storage: localStorage });
}
/** The address changes as a link or Back changes it (jsdom fires hashchange late, so the test fires it). */
function go(hash: string) {
  history.replaceState(null, '', `/${hash}`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}
const WARM_WAY = WAY.split('-').slice(13); // the last 5 moves of the 18-move way
const load_ = () => load(localStorage, 'warmup')?.game.moves;

beforeEach(() => localStorage.clear());

describe('AC-35 the warm-up', () => {
  it('is the 6-crossing position of section 5.1: 5 lit moves finish it, and every lit-move position can still be finished', () => {
    expect(size(WARM_UP)).toBe(6);
    expect(WARM_UP.outer).toBe(3);
    expect(readLine(WAY.split('-').slice(0, 13).join('-'), 13)?.diagram).toEqual(WARM_UP);
    // every position lit moves reach, and the moves between them
    const found = new Map<string, Diagram>([[keyHex(WARM_UP), WARM_UP]]);
    const next = new Map<string, string[]>();
    const stack = [WARM_UP];
    while (stack.length) {
      const d = stack.pop() as Diagram;
      const k = keyHex(d);
      next.set(k, []);
      for (const m of litMoves(d)) {
        const r = keyHex(m.result);
        (next.get(k) as string[]).push(r);
        if (!found.has(r)) {
          found.set(r, m.result);
          stack.push(m.result);
        }
      }
    }
    expect(found.size).toBe(61); // goeritz-output.txt: 61 positions reachable by lit moves
    // from every one of them the circle can still be reached by lit moves
    const good = new Set(['']);
    for (let changed = true; changed; ) {
      changed = false;
      for (const [k, v] of next) {
        if (!good.has(k) && v.some((x) => good.has(x))) {
          good.add(k);
          changed = true;
        }
      }
    }
    expect([...found.keys()].every((k) => good.has(k))).toBe(true);
    // the fewest lit moves: 5
    let layer = [WARM_UP];
    let depth = 0;
    while (layer.every((d) => d.theta.length)) {
      depth++;
      layer = layer.flatMap((d) => litMoves(d).map((m) => m.result));
    }
    expect(depth).toBe(5);
    expect(faces(WARM_UP.theta)).toHaveLength(8);
  });

  it('"Warm up (1 minute)" opens it at #w; finishing says "Untied." without the 18-move sentence, and offers "Now the real one"', () => {
    start();
    const link = $('[data-link="warm"]') as HTMLAnchorElement;
    expect(link.textContent).toBe('Warm up (1 minute)');
    expect(link.getAttribute('href')).toBe('#w');
    go('#w');
    expect(count()).toBe(6);
    expect($$('[data-crossing]')).toHaveLength(6);
    expect($('.warm-note').hidden).toBe(false);
    expect($('.warm-note p').textContent).toBe(WARM_NOTE);
    expect(status()).toBe(`${WARM_NOTE} 6 crossings: tap a lit region.`);
    expect(link.hidden).toBe(true);
    // a replay link would replay Goeritz's loop: the warm-up has no Copy link
    expect(btn('.controls [data-action="copy"]').hidden).toBe(true);
    for (const t of WARM_WAY) btn(`.move[data-token="${t}"]`).click();
    expect(app.game.solved).toBe(true);
    expect($('.win').hidden).toBe(false);
    expect($('#win-title').textContent).toBe(UNTIED_WARM);
    expect(UNTIED_WARM).toBe('Untied.');
    expect($('.win-shortest').hidden).toBe(true);
    expect($('.win').textContent).not.toContain(SHORTEST);
    expect($('.win').textContent).not.toContain('never knotted');
    expect($('.win-facts').textContent).toBe('5 moves, peak 6 crossings, 0 hints used.');
    expect(status()).toMatch(/: 0 crossings\. Untied\.$/);
    expect(visible('.win button').map((b) => b.textContent)).toEqual(['Now the real one', 'Start again']);
    btn('.win [data-action="real"]').click();
    expect(location.hash).toBe('');
    expect(count()).toBe(11);
    expect($('.warm-note').hidden).toBe(true);
    // the finished warm-up is not kept: the next one starts fresh
    expect(localStorage.getItem(WARM_KEY)).toBeNull();
    go('#w');
    expect(app.game.moves).toBe(0);
  });

  it('keeps its own line: a reload brings it back, and it never replaces the game in progress', () => {
    start();
    btn('[data-action="twist"]').click();
    btn('.strand-pick').click();
    btn('.choice').click();
    const kept = localStorage.getItem(KEY);
    expect(JSON.parse(kept as string).replay).toMatch(/^t/);
    go('#w');
    btn(`.move[data-token="${WARM_WAY[0]}"]`).click();
    expect(JSON.parse(localStorage.getItem(WARM_KEY) as string)).toMatchObject({ puzzle: 'warmup', replay: WARM_WAY[0], hints: 0 });
    expect(localStorage.getItem(KEY)).toBe(kept);
    // a reload at #w
    start('#w');
    expect(app.game.moves).toBe(1);
    expect(count()).toBe(6);
    expect(status()).toMatch(/^Your warm-up is back: 6 crossings, \d+ lit moves\.$/);
    // Back to the real puzzle: the game in progress is back
    btn('.warm-note [data-action="real"]').click();
    expect(count()).toBe(12);
    expect(status()).toMatch(/^Your game is back: 12 crossings/);
    // the warm-up, not finished, is still kept
    expect(load(localStorage, 'warmup')?.game.moves).toBe(1);
    // a warm-up value under the real one's key is not read as the real game, and the other way round
    localStorage.setItem(KEY, localStorage.getItem(WARM_KEY) as string);
    start();
    expect(count()).toBe(11);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('Back from the warm-up (the address loses #w) returns to the real puzzle; a replay over it, and Back, return to it', () => {
    start();
    go('#w');
    expect(count()).toBe(6);
    go('');
    expect(count()).toBe(11);
    go('#w');
    go('#w'); // the same address again changes nothing
    expect(count()).toBe(6);
    go(`#r=1:${WAY}`);
    expect(app.mode).toBe('replay');
    go('#w');
    expect(app.mode).toBe('play');
    expect(count()).toBe(6);
    // a damaged link from the warm-up shows the real puzzle and says so
    go('#r=9:x');
    expect($('.damaged').hidden).toBe(false);
    expect(count()).toBe(11);
  });

  it('R3.1-1: a finished warm-up left by Back, by a replay link or by a damaged link is removed, as the note says', () => {
    for (const away of ['', '#x', `#r=1:${WAY}`, '#r=9:x']) {
      localStorage.clear();
      start('#w');
      for (const t of WARM_WAY) btn(`.move[data-token="${t}"]`).click();
      expect(app.game.solved).toBe(true);
      expect(localStorage.getItem(WARM_KEY)).not.toBeNull();
      go(away);
      expect(localStorage.getItem(WARM_KEY), `left by "${away}"`).toBeNull();
      // and the next warm-up starts fresh
      go('#w');
      expect(app.game.moves, `after "${away}"`).toBe(0);
    }
  });

  it('R3.1-1, the nearest cases: an unfinished warm-up left by Back, or a replay, is kept; a reload of a finished one keeps it', () => {
    start('#w');
    btn(`.move[data-token="${WARM_WAY[0]}"]`).click();
    go('');
    expect(load(localStorage, 'warmup')?.game.moves).toBe(1);
    go('#w');
    go(`#r=1:${WAY}`);
    expect(load(localStorage, 'warmup')?.game.moves).toBe(1);
    go('#w');
    for (const t of WARM_WAY.slice(1)) btn(`.move[data-token="${t}"]`).click();
    expect(app.game.solved).toBe(true);
    // a reload stays in the warm-up: it is not a way out
    start('#w');
    expect(app.game.solved).toBe(true);
    expect(localStorage.getItem(WARM_KEY)).not.toBeNull();
    // "Now the real one" removes it (milestone 3's first round)
    btn('.win [data-action="real"]').click();
    expect(localStorage.getItem(WARM_KEY)).toBeNull();
  });

  it('R3.1-1 (round 2): a finished warm-up is removed by a new page that does not open it (another page, an edited address, a closed tab)', () => {
    for (const load of ['', '#x', `#r=1:${WAY}`, '#r=9:x']) {
      localStorage.clear();
      start('#w');
      for (const t of WARM_WAY) btn(`.move[data-token="${t}"]`).click();
      expect(localStorage.getItem(WARM_KEY)).not.toBeNull();
      start(load); // a new page: How it works then Play the puzzle, an address edited to "/", a tab opened again
      expect(localStorage.getItem(WARM_KEY), `a page at "${load}"`).toBeNull();
      go('#w');
      expect(app.game.moves, `after a page at "${load}"`).toBe(0);
      expect(count()).toBe(6);
    }
  });

  it('R3.1-1 (round 2), the nearest cases: an unfinished warm-up survives a new page; a finished one survives a reload at #w', () => {
    start('#w');
    btn(`.move[data-token="${WARM_WAY[0]}"]`).click();
    for (const load of ['', `#r=1:${WAY}`, '#r=9:x']) {
      start(load);
      expect(load_(), `unfinished, a page at "${load}"`).toBe(1);
    }
    start('#w');
    for (const t of WARM_WAY.slice(1)) btn(`.move[data-token="${t}"]`).click();
    expect(app.game.solved).toBe(true);
    start('#w');
    expect(app.game.solved).toBe(true);
    expect(localStorage.getItem(WARM_KEY)).not.toBeNull();
    // the real game is not touched by any of this
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  /**
   * A page shown again from the browser's back/forward cache (R3.1-1, round 3; D-61): page A at "/" stays in memory
   * while the tab goes on to a page B at "#w", where the warm-up is finished; Back then shows A again with only a
   * pageshow (no new page, no hashchange).
   */
  function backToCachedPage(aHash: string, finish: number, persisted: boolean) {
    start(aHash);
    const a = { root, app };
    start('#w'); // page B, the warm-up as its own page
    for (const t of WARM_WAY.slice(0, finish)) btn(`.move[data-token="${t}"]`).click();
    expect(load_()).toBe(finish);
    history.replaceState(null, '', `/${aHash}`); // Back: page A's address, with no hashchange
    ({ root, app } = a);
    document.body.replaceChildren(root);
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }));
  }

  it('R3.1-1 (round 3): a page shown again by Back from the back/forward cache removes a finished warm-up', () => {
    for (const away of ['', `#r=1:${WAY}`, '#r=9:x']) {
      localStorage.clear();
      backToCachedPage(away, WARM_WAY.length, true);
      expect(localStorage.getItem(WARM_KEY), `page A at "${away}"`).toBeNull();
      // and the warm-up then opens fresh, not "Your warm-up is back: 0 crossings."
      go('#w');
      expect(app.game.moves, `after page A at "${away}"`).toBe(0);
      expect(count()).toBe(6);
      expect(status()).toBe(`${WARM_NOTE} 6 crossings: tap a lit region.`);
    }
  });

  it('R3.1-1 (round 3), the nearest cases: a pageshow that is not from the cache, at #w, or of an unfinished warm-up keeps it', () => {
    // a pageshow with persisted false (every new page has one) changes nothing: openFromHash(true) has done the work
    backToCachedPage('', WARM_WAY.length, false);
    expect(load_()).toBe(WARM_WAY.length);
    // the finished warm-up itself shown again from the cache at #w keeps its line
    localStorage.clear();
    backToCachedPage('#w', WARM_WAY.length, true);
    expect(load_()).toBe(WARM_WAY.length);
    // an unfinished warm-up is kept by a page from the cache, as by every way out
    localStorage.clear();
    backToCachedPage('', 2, true);
    expect(load_()).toBe(2);
    go('#w');
    expect(status()).toMatch(/^Your warm-up is back: /);
    // the real game is not touched
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('hints and pushes work in the warm-up too', () => {
    start('#w');
    expect(btn('[data-action="hint"]').disabled).toBe(false);
    expect(btn('[data-action="push"]').disabled).toBe(false);
  });
});

describe('AC-36 Watch a solution', () => {
  it('asks first that it gives the puzzle away; then the replay of the 18-move way opens, labelled', () => {
    start();
    const watch = btn('[data-action="watch"]');
    expect(watch.textContent).toBe('Watch a solution');
    watch.click();
    expect($('.watch-ask').hidden).toBe(false);
    expect($('.watch-ask p').textContent).toBe(WATCH_ASK);
    expect(WATCH_ASK).toContain('gives the puzzle away');
    expect(status()).toBe(WATCH_ASK);
    expect(app.mode).toBe('play');
    expect(document.activeElement).toBe(btn('[data-action="watch-yes"]'));
    // Not now, or Escape: nothing opens
    btn('[data-action="watch-no"]').click();
    expect($('.watch-ask').hidden).toBe(true);
    expect(document.activeElement).toBe(watch);
    watch.click();
    escape();
    expect($('.watch-ask').hidden).toBe(true);
    expect(app.mode).toBe('play');
    // yes
    watch.click();
    btn('[data-action="watch-yes"]').click();
    expect(app.mode).toBe('replay');
    expect(location.hash).toBe(`#r=1:${WAY}`);
    expect($('.replay-label').hidden).toBe(false);
    expect($('.replay-label').textContent).toBe(WATCH_LABEL);
    expect(WATCH_LABEL).toBe('One shortest way without going above 12 crossings (18 moves)');
    expect($('.replay-step').textContent).toBe('Step 0 of 18');
    expect(document.activeElement).toBe(btn('[data-action="next"]'));
    for (let i = 0; i < 18; i++) btn('[data-action="next"]').click();
    expect(count()).toBe(0);
    // another replay is not labelled
    go('#r=1:tr.2-sq');
    expect($('.replay-label').hidden).toBe(true);
  });

  it('the game in progress is kept while watching, and Back returns to it', () => {
    start();
    btn('[data-action="twist"]').click();
    btn('.strand-pick').click();
    btn('.choice').click();
    btn('[data-action="watch"]').click();
    btn('[data-action="watch-yes"]').click();
    expect(app.mode).toBe('replay');
    go('');
    expect(app.mode).toBe('play');
    expect(count()).toBe(12);
  });
});

describe('the header links to How it works', () => {
  it('on the page and on the static page', () => {
    start();
    const a = $('.top-bar a.top-link') as HTMLAnchorElement;
    expect(a.textContent).toBe('How it works');
    expect(a.getAttribute('href')).toBe('about.html');
    expect(staticApp()).toContain('<a class="top-link" href="about.html">How it works</a>');
  });
});

describe('Manager\'s notes on milestone 2 (acceptance/m2.md, "For Builder")', () => {
  it('note 1: the count reads as text, with its number, in a reader\'s reading mode', () => {
    start();
    const line = $('.count-line');
    expect(line.hasAttribute('aria-label')).toBe(false);
    expect($('.count').hasAttribute('aria-hidden')).toBe(false);
    expect(line.textContent).toBe('11 crossings');
    expect(staticApp()).toContain('<p class="count-line"><span class="count">11</span><span class="count-word"> crossings</span></p>');
  });

  it('note 6: after a key, a pointer resting over another button does not take the outline until the mouse moves', () => {
    start();
    btn('[data-action="twist"]').click();
    const [first, , third] = $$('.strand-pick');
    first.focus();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    third.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect($('path.highlight').dataset.strand).toBe(first.dataset.dart);
    third.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    expect($('path.highlight').dataset.strand).toBe(first.dataset.dart);
    // the mouse moves: the pointer counts again
    third.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    third.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect($('path.highlight').dataset.strand).toBe(third.dataset.dart);
    // and a press of the pointer too
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    third.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    third.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    expect($$('path.highlight').map((p) => p.dataset.strand)).toEqual([]);
  });
});
