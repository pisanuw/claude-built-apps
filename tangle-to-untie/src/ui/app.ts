/**
 * The puzzle page (SPEC.md section 4): the board, the count, the chart, the lit moves, the twist picker, Add a twist
 * and its numbered strands, Undo and Start again, the winning panel, Copy link and the replay view. Milestone 1:
 * AC-8, AC-11 to AC-21. Milestone 2: AC-23 (phone), AC-24 (keyboard), AC-25 (screen reader), AC-26 (fade and mark),
 * AC-27 (a game survives a reload), AC-28 (a drawing that fails).
 */
import { CAP, litMoves, size, START, type Kind } from '../engine/engine';
import {
  discFont,
  discRadius,
  litRegions,
  numberedStrands,
  onBoard,
  regionPathData,
  SMALLEST_TEXT,
  strandCurveData,
  strandPathData,
  tapAt,
  twistChoices,
  twistPicture,
  type Board,
  type LitRegion,
  type NumberedStrand,
  type TwistChoice,
} from '../draw/board';
import { moveMark, type Mark } from '../draw/marks';
import { boardSvg } from '../draw/svg';
import type { Point } from '../draw/layout';
import { chartSvg, chartText } from './chart';
import { Game, MAX_MOVES, readReplay, shareLink, type Position } from './game';
import { browserStore, load, save, type Store } from './store';
import { boardLabel, crossings, litCount, THE_MOVE } from './words';

export const GOAL = 'This loop is not really knotted. Get it to 0 crossings.';
export const FIRST_MOVE = 'No move makes it smaller yet. Make it bigger first: tap a strand to twist it.';
export const LIT_LINE = 'Tap a lit region, or tap a strand to twist it.';
export const NO_LIT = 'None. Add a twist: tap a strand.';
export const FULL = `${CAP} crossings is the most this board holds. Undo, or use a lit move.`;
export const UNTIED = 'Untied. It was never knotted.';
export const SHORTEST = 'Without going above 12 crossings, no way here is shorter than 18 moves.';
export const DAMAGED = 'This replay link is damaged or too long.';
export const TOO_LONG = `Lines over ${MAX_MOVES} moves cannot be shared. Start again to share a shorter one.`;
export const FAULT = 'The loop could not be drawn. Undo the last move, or reload.';
export const PICK_STRAND = 'Pick a strand to twist. Its number is on the drawing.';
export const BOARD_FALLBACK = 343;
/** AC-26: the cross-fade (at most 400 ms) and how long the move's outline stays. */
export const FADE_MS = 300;
export const MARK_MS = 1500;

export interface Deps {
  /** Where the page is: its hash and origin; history to drop the hash; timers. */
  win?: Pick<Window, 'location' | 'history' | 'addEventListener' | 'setInterval' | 'clearInterval' | 'setTimeout' | 'clearTimeout'>;
  clipboard?: { writeText(text: string): Promise<void> } | null;
  /** Where the current game is kept (AC-27); null when storage is blocked. Default: the browser's localStorage. */
  storage?: Store | null;
  /** prefers-reduced-motion: reduce (AC-26). Default: the browser's setting. */
  reducedMotion?: boolean;
}

export interface App {
  readonly game: Game;
  /** Takes a tap at a point of the board, in board px (the board's click handler calls it). */
  tap(p: Point): void;
  /** The board's size in px, as last drawn. */
  boardSize(): number;
  /** The board as last drawn. */
  board(): Board;
  readonly mode: 'play' | 'replay';
}

/** A lit move in the past tense, for the live region (AC-25): "Slid across region 2". */
const DONE: Record<Kind, string> = {
  'R1-': 'Untwisted loop',
  'R2-': 'Pulled apart region',
  R3: 'Slid across region',
  'R1+': 'Twisted a strand',
  'R2+': 'Pushed two strands',
};

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
}

const SKELETON = `
  <header class="top-bar">
    <h1>Tangle to Untie</h1>
    <hw-theme-toggle></hw-theme-toggle>
  </header>
  <main class="puzzle">
    <section class="damaged" hidden>
      <p class="damaged-text"></p>
      <button type="button" class="btn" data-action="puzzle">Play the puzzle</button>
    </section>
    <p class="goal">${esc(GOAL)}</p>
    <p class="goal-next"></p>
    <div class="play">
      <div class="board-col">
        <div class="count-row">
          <p class="count-line"><span class="count" aria-hidden="true"></span><span class="count-word"></span></p>
          <button type="button" class="btn" data-action="undo">Undo</button>
        </div>
        <div class="board" data-board></div>
        <section class="fault" role="alert" hidden>
          <p>${esc(FAULT)}</p>
          <button type="button" class="btn" data-action="undo">Undo</button>
        </section>
      </div>
      <div class="side">
        <div class="sheet" role="dialog" aria-labelledby="picker-title" hidden>
          <div class="sheet-head">
            <h2 id="picker-title">Twist this strand</h2>
            <button type="button" class="btn" data-action="cancel">Cancel</button>
          </div>
          <p class="sheet-hint">Each picture shows the strand as it lies on the board.</p>
          <div class="choices"></div>
        </div>
        <section class="replay" hidden aria-label="Replay">
          <p class="replay-step" aria-live="polite"></p>
          <div class="row">
            <button type="button" class="btn" data-action="back">Back</button>
            <button type="button" class="btn" data-action="play">Play</button>
            <button type="button" class="btn" data-action="next">Next</button>
            <button type="button" class="btn" data-action="from-here">Play from here</button>
          </div>
        </section>
        <section class="win" hidden aria-labelledby="win-title">
          <h2 id="win-title">${esc(UNTIED)}</h2>
          <p class="win-facts"></p>
          <p class="win-shortest"></p>
          <div class="row">
            <button type="button" class="btn primary" data-action="copy">Copy replay link</button>
            <button type="button" class="btn" data-action="restart">Start again</button>
          </div>
        </section>
        <section class="moves" aria-labelledby="moves-title">
          <h2 id="moves-title">Moves you can make now</h2>
          <ul class="move-list"></ul>
          <p class="no-moves" hidden>${esc(NO_LIT)}</p>
        </section>
        <section class="strands" hidden aria-labelledby="strands-title">
          <h2 id="strands-title">Add a twist</h2>
          <p class="strands-hint">${esc(PICK_STRAND)}</p>
          <ul class="strand-list"></ul>
          <button type="button" class="btn" data-action="strands-cancel">Cancel</button>
        </section>
        <div class="row controls">
          <button type="button" class="btn" data-action="twist">Add a twist</button>
          <button type="button" class="btn" data-action="copy">Copy link</button>
          <button type="button" class="btn" data-action="restart">Start again</button>
        </div>
        <p class="status" role="status" tabindex="-1"></p>
        <p class="copy-fallback" hidden>
          <label>Replay link <input type="text" readonly class="copy-field" /></label>
        </p>
        <section class="chart" aria-labelledby="chart-title">
          <h2 id="chart-title">Crossings, move by move</h2>
          <div class="chart-box"></div>
          <p class="sr-only chart-text"></p>
        </section>
      </div>
    </div>
  </main>
`;

/** The old drawing, kept on top while it fades out (AC-26): a picture only, with nothing a test or a tap can find. */
function retire(old: Element): Element {
  for (const e of old.querySelectorAll('g.overlay, g.under, circle, polyline.highlight')) e.remove();
  for (const e of [old, ...old.querySelectorAll('*')]) {
    for (const a of [...e.attributes]) if (a.name.startsWith('data-')) e.removeAttribute(a.name);
    const cls = e.getAttribute('class');
    if (cls) e.setAttribute('class', cls.split(/\s+/).map((c) => `o-${c}`).join(' '));
  }
  old.setAttribute('class', 'board-old');
  old.setAttribute('aria-hidden', 'true');
  old.setAttribute('pointer-events', 'none');
  old.removeAttribute('role');
  old.removeAttribute('aria-label');
  return old;
}

export function mount(root: HTMLElement, deps: Deps = {}): App {
  const win = deps.win ?? window;
  const clipboard = deps.clipboard === undefined ? (typeof navigator !== 'undefined' ? navigator.clipboard ?? null : null) : deps.clipboard;
  const store = deps.storage === undefined ? browserStore() : deps.storage;
  const reduced = () =>
    deps.reducedMotion ?? (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  root.innerHTML = SKELETON;
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const boardEl = $('[data-board]');
  const statusEl = $('.status');
  const listEl = $('.move-list');
  const strandListEl = $('.strand-list');
  const sheet = $('.sheet');
  const choicesEl = $('.choices');
  const twistButton = $<HTMLButtonElement>('[data-action="twist"]');

  let game = new Game();
  let hints = 0; // hints arrive in milestone 3; kept with the game (AC-27)
  let mode: 'play' | 'replay' = 'play';
  let step = 0; // the position shown in a replay
  let timer: ReturnType<typeof setInterval> | null = null;
  let picker: { dart: number; segment: number; choices: TwistChoice[]; fromList: boolean } | null = null;
  let choosing = false; // "Add a twist": the strands are numbered and listed (AC-24)
  let focusRegion: number | null = null; // a lit region's number whose button has focus or the pointer
  let focusChoice: TwistChoice | null = null;
  let focusStrand: number | null = null; // a strand's dart whose button has focus or the pointer (S3-1)
  let confirmRestart = false;
  let lit: LitRegion[] = [];
  let numbered: NumberedStrand[] = [];
  let mark: { at: Position; mark: Mark } | null = null; // the move just made, outlined for MARK_MS (AC-26)
  let markTimer: ReturnType<typeof setTimeout> | null = null;
  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  let faulted = false; // the drawing threw (AC-28)
  // set by the first drawBoard(); until then an empty board, so that a fault in the first drawing is caught (AC-28)
  let board: Board = { size: BOARD_FALLBACK, unit: 1, at: [], toBoard: (p) => p };

  const shownAt = (): Position => (mode === 'replay' ? game.line[step] : game.current);
  const measure = () => Math.round(boardEl.clientWidth) || BOARD_FALLBACK;
  const focus = (el: HTMLElement) => el.focus({ preventScroll: true });

  function say(text: string) {
    statusEl.textContent = text;
  }

  /** The facts of a position for the live region (AC-25): the count and how many lit moves. */
  function facts(at: Position): string {
    const n = size(at.diagram);
    return n === 0 ? crossings(0) : `${crossings(n)}, ${litCount(litMoves(at.diagram).length)}`;
  }

  function keep() {
    if (mode === 'play') save(store, game, hints);
  }

  /** Restores the kept game (AC-27), or a new one. */
  function restore() {
    const kept = load(store);
    game = kept ? kept.game : new Game();
    hints = kept ? kept.hints : 0;
  }

  // ------------------------------------------------------------------------------------------- the board

  function drawBoard(fade = false) {
    if (fadeTimer) win.clearTimeout(fadeTimer as unknown as number);
    fadeTimer = null;
    const at = shownAt();
    let markup: string;
    try {
      const drawn = at.drawn;
      const S = measure();
      board = onBoard(drawn, S);
      const n = size(drawn.diagram);
      lit = mode === 'play' && n ? litRegions(drawn, board, litMoves(drawn.diagram)) : [];
      numbered = mode === 'play' && drawn.layout ? numberedStrands(drawn, board) : [];
      markup = boardSvg({
        drawn,
        board,
        lit,
        highlight: picker ? picker.dart : null,
        label: boardLabel(n, litMoves(drawn.diagram).length, at.move ? at.move.kind : null),
      });
      faulted = false;
    } catch {
      faulted = true;
      lit = [];
      numbered = [];
      choosing = false;
      markup = '';
    }
    const old = fade && !faulted && !reduced() ? boardEl.querySelector('svg.board-svg') : null;
    boardEl.innerHTML = markup;
    if (old) {
      boardEl.querySelector('svg.board-svg')?.classList.add('fade-in');
      boardEl.appendChild(retire(old));
      fadeTimer = win.setTimeout(() => {
        boardEl.querySelector('.board-old')?.remove();
        boardEl.querySelector('svg.board-svg')?.classList.remove('fade-in');
        fadeTimer = null;
      }, FADE_MS + 50) as unknown as ReturnType<typeof setTimeout>;
    }
    $('.fault').hidden = !faulted;
    drawOverlay();
  }

  /**
   * The marks (AC-24, AC-26) and the outline and numbers (AC-12, S3-1; D-8). Only these two layers change on focus.
   * Under the strand: the move just made, and the strand a strand button names. Over it: the focused region's or
   * choice's outline, and the numbers of the lit regions, or of the strands while they are listed.
   */
  function drawOverlay() {
    const layer = boardEl.querySelector('svg.board-svg g.overlay');
    const under = boardEl.querySelector('svg.board-svg g.under');
    if (!layer || !under) return;
    const at = shownAt();
    const drawn = at.drawn;
    const below: string[] = [];
    if (mark && mark.at === at) {
      for (const region of mark.mark.regions) below.push(`<path class="move-mark" d="${regionPathData(drawn, board, region)}"/>`);
      for (const dart of mark.mark.strands) below.push(`<path class="move-mark" d="${strandCurveData(drawn, board, dart)}"/>`);
      if (mark.mark.circle) below.push(`<path class="move-mark" d="${strandPathData(drawn, board)}"/>`);
    }
    if (choosing && focusStrand !== null && !picker) below.push(`<path class="highlight" data-strand="${focusStrand}" d="${strandCurveData(drawn, board, focusStrand)}"/>`);
    under.innerHTML = below.join('');

    const out: string[] = [];
    const outlined = focusChoice?.region ?? lit.find((r) => r.number === focusRegion)?.region;
    if (outlined && drawn.layout) out.push(`<path class="outline" d="${regionPathData(drawn, board, outlined)}"/>`);
    const font = discFont(board.unit);
    const discs: { number: number; spot: Point; focused: boolean }[] = choosing
      ? numbered.map((s) => ({ number: s.number, spot: s.spot, focused: s.dart === focusStrand }))
      : lit.map((r) => ({ number: r.number, spot: r.spot, focused: r.number === focusRegion }));
    for (const { number, spot, focused } of discs) {
      if (!focused && font < SMALLEST_TEXT) continue; // too small to read: shown while its button has focus (S3-1)
      const radius = focused ? Math.max(discRadius(board.unit), 11) : discRadius(board.unit);
      const size_ = focused ? Math.max(font, 13) : font;
      const [x, y] = spot;
      out.push(
        `<g class="disc${focused ? ' focused' : ''}${choosing ? ' strand-disc' : ''}" data-number="${number}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius.toFixed(1)}"/>` +
          `<text x="${x.toFixed(1)}" y="${(y + size_ * 0.36).toFixed(1)}" font-size="${size_.toFixed(1)}" text-anchor="middle">${number}</text></g>`,
      );
    }
    layer.innerHTML = out.join('');
  }

  // ------------------------------------------------------------------------------------------- the side

  function drawSide() {
    const at = shownAt();
    const n = size(at.diagram);
    const solved = mode === 'play' && game.solved;
    $('.count').textContent = String(n);
    $('.count-word').textContent = ` ${n === 1 ? 'crossing' : 'crossings'}`;
    $('.count-line').setAttribute('aria-label', crossings(n));
    const next = $('.goal-next');
    if (mode === 'replay') next.textContent = `A replay of ${game.moves === 1 ? 'one move' : `${game.moves} moves`}. Step through it, or play on from any step.`;
    else if (solved) next.textContent = 'Done: the loop is a plain circle.';
    else next.textContent = litMoves(at.diagram).length ? LIT_LINE : FIRST_MOVE;

    // the lit moves, or the strands to twist
    $('.moves').hidden = mode === 'replay' || solved || choosing;
    listEl.innerHTML = lit
      .map((r) => `<li><button type="button" class="btn move" data-token="${r.move.token}" data-region="${r.number}">${esc(r.name)}</button></li>`)
      .join('');
    $('.no-moves').hidden = lit.length > 0;
    $('.strands').hidden = !choosing;
    strandListEl.innerHTML = choosing
      ? numbered.map((s) => `<li><button type="button" class="btn strand-pick" data-dart="${s.dart}" aria-label="Strand ${s.number}">${s.number}</button></li>`).join('')
      : '';

    // the buttons
    $('.controls').hidden = mode === 'replay';
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-action="undo"]')) b.disabled = game.moves === 0;
    $('.count-row [data-action="undo"]').hidden = mode === 'replay';
    twistButton.disabled = solved || faulted;
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-action="restart"]')) {
      b.disabled = game.moves === 0;
      b.textContent = confirmRestart ? 'Sure? Start again' : 'Start again';
    }

    // the winning panel
    const winEl = $('.win');
    winEl.hidden = !solved;
    if (solved) {
      $('.win-facts').textContent = `${game.moves} ${game.moves === 1 ? 'move' : 'moves'}, peak ${game.peak} crossings, ${hints} ${hints === 1 ? 'hint' : 'hints'} used.`;
      $('.win-shortest').textContent = game.start === START ? SHORTEST : '';
      $('.win-shortest').hidden = game.start !== START;
    }

    // the replay controls
    const replayEl = $('.replay');
    replayEl.hidden = mode !== 'replay';
    if (mode === 'replay') {
      $('.replay-step').textContent = `Step ${step} of ${game.moves}`;
      ($('[data-action="back"]') as HTMLButtonElement).disabled = step === 0;
      ($('[data-action="next"]') as HTMLButtonElement).disabled = step === game.moves;
      ($('[data-action="play"]') as HTMLButtonElement).textContent = timer ? 'Pause' : 'Play';
      ($('[data-action="play"]') as HTMLButtonElement).disabled = step === game.moves && !timer;
    }

    // the chart
    const counts = mode === 'replay' ? game.counts.slice(0, step + 1) : game.counts;
    $('.chart-box').innerHTML = chartSvg(counts);
    $('.chart-text').textContent = chartText(counts);
  }

  function draw(fade = false) {
    drawBoard(fade);
    drawSide();
  }

  /** Outlines the move that led to the position shown, for MARK_MS (AC-26); null outlines nothing (Undo). */
  function setMark(at: Position | null) {
    if (markTimer) win.clearTimeout(markTimer as unknown as number);
    markTimer = null;
    mark = at && at.before && at.move ? { at, mark: moveMark(at.before.diagram, at.move) } : null;
    if (mark) {
      markTimer = win.setTimeout(() => {
        mark = null;
        markTimer = null;
        drawOverlay();
      }, MARK_MS) as unknown as ReturnType<typeof setTimeout>;
    }
  }

  /**
   * After a press, the board with its count is in view (AC-23), and, when it fits beside it, the element that matters
   * next. The page scrolls only when one of them is out of view, and never for the focus move itself.
   */
  function keepInView(also: Element | null = null) {
    if (typeof window === 'undefined' || typeof window.scrollBy !== 'function') return;
    const col = $('.board-col').getBoundingClientRect();
    const h = window.innerHeight;
    if (!col.height || !h) return;
    let dy = 0;
    if (col.height > h) dy = col.top;
    else if (col.top < 0) dy = col.top;
    else if (col.bottom > h) dy = col.bottom - h;
    if (also && col.height <= h) {
      const r = also.getBoundingClientRect();
      const over = r.bottom - dy - h;
      if (r.height && over > 0) dy += Math.min(over, col.top - dy);
    }
    if (Math.abs(dy) >= 1) window.scrollBy(0, dy);
  }

  // ------------------------------------------------------------------------------------------- the picker

  function openPicker(dart: number, segment: number, fromList: boolean) {
    picker = { dart, segment, choices: twistChoices(shownAt().drawn, board, dart, segment), fromList };
    focusChoice = null;
    if (!fromList) choosing = false;
    choicesEl.innerHTML = picker.choices
      .map((c) => `<button type="button" class="choice" data-token="${c.token}" aria-label="${esc(c.name)}" title="${esc(c.name)}">${twistPicture(c)}</button>`)
      .join('');
    sheet.hidden = false;
    drawBoard();
    if (!fromList) drawSide();
    focus(choicesEl.querySelector('button') as HTMLButtonElement);
    revealAboveSheet();
  }

  /** On a phone the picker is a sheet at the bottom: the page moves so that the tapped strand is above it. */
  function revealAboveSheet() {
    if (typeof window === 'undefined' || typeof window.scrollBy !== 'function') return;
    if (getComputedStyle(sheet).position !== 'fixed') return;
    const main = $('main');
    main.style.paddingBottom = `${sheet.offsetHeight}px`;
    const hl = boardEl.querySelector('polyline.highlight');
    if (!hl) return;
    const r = hl.getBoundingClientRect();
    const top = sheet.getBoundingClientRect().top;
    let dy = 0;
    if (r.top < 8) dy = r.top - 8;
    else if (r.bottom + 8 > top) dy = Math.min(r.bottom + 8 - top, r.top - 8);
    if (Math.abs(dy) >= 1) window.scrollBy(0, dy);
  }

  function hideSheet() {
    picker = null;
    focusChoice = null;
    sheet.hidden = true;
    $('main').style.paddingBottom = '';
  }

  /** Escape or Cancel in the picker: nothing changes; back to the strand's button when it was picked by number. */
  function cancelPicker() {
    if (!picker) return;
    const from = picker.fromList ? picker.dart : null;
    hideSheet();
    drawBoard();
    say('No twist made.');
    const back = from !== null && choosing ? strandListEl.querySelector<HTMLButtonElement>(`[data-dart="${from}"]`) : null;
    if (back) {
      focusStrand = from;
      focus(back);
      drawOverlay();
    } else focus(statusEl);
  }

  /** "Add a twist" (AC-24): number the strands on the drawing and list them as buttons. */
  function startChoosing() {
    if (mode !== 'play' || game.solved || faulted) return;
    if (size(game.diagram) >= CAP) {
      say(FULL);
      return;
    }
    hideSheet();
    choosing = true;
    focusStrand = null;
    focusRegion = null;
    drawBoard();
    drawSide();
    say(PICK_STRAND);
    const first = strandListEl.querySelector<HTMLButtonElement>('button');
    if (first) focus(first);
  }

  function stopChoosing() {
    choosing = false;
    focusStrand = null;
    drawSide();
    drawOverlay();
    say('No twist made.');
    focus(twistButton);
  }

  // ------------------------------------------------------------------------------------------- actions

  function afterMove(text: string) {
    confirmRestart = false;
    choosing = false;
    focusRegion = null;
    focusStrand = null;
    hideSheet();
    $('.copy-fallback').hidden = true;
    setMark(game.current);
    draw(true);
    say(text);
    keep();
    const first = listEl.querySelector('button') as HTMLButtonElement | null;
    if (faulted) focus($<HTMLButtonElement>('.fault [data-action="undo"]'));
    else if (first && !$('.moves').hidden) focus(first);
    else focus(statusEl);
    keepInView(game.solved ? $('.win') : null);
  }

  function play(token: string) {
    if (mode !== 'play' || game.solved) return;
    const r0 = lit.find((x) => x.move.token === token);
    const r = game.play(token);
    /* c8 ignore next */
    if (!r.ok) return say(r.error.message);
    const name = r0 ? `${DONE[r.move.kind]} ${r0.number}` : DONE[r.move.kind];
    const n = size(game.diagram);
    const verb = `${name}: ${facts(game.current)}.`;
    afterMove(n === 0 ? `${verb} ${UNTIED}` : r.message ? `${verb} ${r.message}` : verb);
  }

  function undo(from: HTMLButtonElement | null) {
    const undone = game.current.move;
    if (!undone || !game.undo()) return;
    confirmRestart = false;
    choosing = false;
    focusStrand = null;
    hideSheet();
    setMark(null);
    draw(true);
    say(`Undone: ${THE_MOVE[undone.kind]}. ${facts(game.current)}.`);
    keep();
    const main = $<HTMLButtonElement>('.count-row [data-action="undo"]');
    if (main.disabled) focus(statusEl);
    else if (!from || from !== main) focus(main);
    keepInView();
  }

  function restart(button: HTMLButtonElement) {
    if (game.moves === 0) return;
    if (!confirmRestart) {
      confirmRestart = true;
      drawSide();
      say(`Press "Sure? Start again" to go back to ${crossings(size(game.start))}; your moves will be lost.`);
      focus(button);
      return;
    }
    confirmRestart = false;
    choosing = false;
    game.restart();
    hideSheet();
    setMark(null);
    $('.copy-fallback').hidden = true;
    draw(true);
    say(`Back to the start: ${facts(game.current)}.`);
    keep();
    focus(statusEl);
    keepInView();
  }

  async function copyLink() {
    // Copy link is offered only in play (the replay hides both buttons), so the line is the game's (R1.1-5).
    const link = shareLink(win.location.origin, game.tokens);
    const fallback = $('.copy-fallback');
    if (!link) {
      fallback.hidden = true;
      say(TOO_LONG);
      return;
    }
    try {
      if (!clipboard) throw new Error('no clipboard');
      await clipboard.writeText(link);
      fallback.hidden = true;
      say('Link copied. Anyone who opens it can replay your moves.');
    } catch {
      const field = $<HTMLInputElement>('.copy-field');
      field.value = link;
      fallback.hidden = false;
      field.focus();
      field.select();
      say('Copying was not allowed. The link is selected below: copy it from there.');
    }
  }

  function tap(p: Point) {
    if (mode !== 'play' || game.solved || faulted) return;
    const drawn = game.current.drawn;
    const t = tapAt(drawn, board, lit, p);
    if (t.kind === 'region') return play(t.lit.move.token);
    if (t.kind === 'strand') {
      if (size(drawn.diagram) >= CAP) {
        hideSheet();
        drawBoard();
        say(FULL);
        return;
      }
      openPicker(t.dart, t.segment, false);
    }
  }

  // ------------------------------------------------------------------------------------------- the replay

  function stopTimer() {
    if (timer) win.clearInterval(timer as unknown as number);
    timer = null;
  }

  function show(k: number) {
    const from = step;
    step = Math.max(0, Math.min(game.moves, k));
    if (step === game.moves) stopTimer();
    // a step forward outlines its move; a step back outlines nothing (AC-26)
    setMark(step === from + 1 ? game.line[step] : null);
    draw(step !== from);
  }

  function openFromHash(first = false) {
    stopTimer();
    const r = readReplay(win.location.hash);
    const damagedEl = $('.damaged');
    hideSheet();
    choosing = false;
    confirmRestart = false;
    if (r === null) {
      damagedEl.hidden = true;
      if (mode === 'replay') {
        // the replay's address is gone (Back, or an edited address): the page is the puzzle again, as it was kept
        // (R1.1-1, AC-27)
        mode = 'play';
        restore();
        step = 0;
        setMark(null);
        draw();
        say(`${GOAL}`);
      } else if (first) {
        draw();
        if (game.moves) say(`Your game is back: ${facts(game.current)}.`);
      }
      return;
    }
    if (r === 'damaged') {
      if (mode === 'replay') restore();
      mode = 'play';
      setMark(null);
      $('.damaged-text').textContent = DAMAGED;
      damagedEl.hidden = false;
      draw();
      say(DAMAGED);
      return;
    }
    damagedEl.hidden = true;
    mode = 'replay';
    game = r;
    step = 0;
    setMark(null);
    draw();
    say(`Replay: step 0 of ${game.moves}.`);
  }

  function dropHash() {
    const { pathname, search } = win.location;
    win.history.replaceState(null, '', `${pathname}${search}`);
  }

  // ------------------------------------------------------------------------------------------- events

  root.addEventListener(
    'keydown',
    (e) => {
      // a held key does nothing (AC-12)
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  // Tab stays in the open picker (AC-24); Escape leaves it
  sheet.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const items = [...sheet.querySelectorAll<HTMLButtonElement>('button')];
    const [first, last] = [items[0], items[items.length - 1]];
    const active = document.activeElement;
    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  });
  win.addEventListener('keydown', (e: Event) => {
    const k = e as KeyboardEvent;
    if (k.key !== 'Escape') return;
    if (picker) cancelPicker();
    else if (choosing) stopChoosing();
    else if (confirmRestart) {
      confirmRestart = false;
      drawSide();
    }
  });
  win.addEventListener('hashchange', () => openFromHash());

  root.addEventListener('click', (e) => {
    const target = e.target as Element;
    const button = target.closest('button') as HTMLButtonElement | null;
    if (button && root.contains(button)) {
      if (button.disabled) return;
      if (button.classList.contains('move') || button.classList.contains('choice')) return play(button.dataset.token as string);
      if (button.classList.contains('strand-pick')) {
        const s = numbered.find((x) => x.dart === Number(button.dataset.dart));
        return s ? openPicker(s.dart, s.segment, true) : undefined;
      }
      const action = button.dataset.action;
      if (action !== 'restart' && confirmRestart) {
        confirmRestart = false;
        drawSide();
      }
      switch (action) {
        case 'undo':
          return undo(button);
        case 'restart':
          return restart(button);
        case 'copy':
          return void copyLink();
        case 'twist':
          return startChoosing();
        case 'strands-cancel':
          return stopChoosing();
        case 'cancel':
          return cancelPicker();
        case 'back':
          stopTimer();
          return show(step - 1);
        case 'next':
          stopTimer();
          return show(step + 1);
        case 'play':
          if (timer) {
            stopTimer();
            return drawSide();
          }
          timer = win.setInterval(() => show(step + 1), 800) as unknown as ReturnType<typeof setInterval>;
          return drawSide();
        case 'from-here':
          stopTimer();
          game.truncate(step);
          hints = 0;
          mode = 'play';
          dropHash();
          draw();
          keep();
          say(`Playing on from step ${step}: ${facts(game.current)}.`);
          return focus(statusEl);
        case 'puzzle':
          $('.damaged').hidden = true;
          dropHash();
          draw();
          say(`${GOAL}`);
          return focus(statusEl);
      }
      return;
    }
    const svg = target.closest('svg.board-svg');
    if (svg && e instanceof MouseEvent) {
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      tap([((e.clientX - rect.left) * board.size) / rect.width, ((e.clientY - rect.top) * board.size) / rect.height]);
    }
  });

  const hover = (e: Event, on: boolean) => {
    const b = (e.target as Element).closest?.('button');
    if (!b) return;
    if (b.classList.contains('move')) {
      const n = Number(b.dataset.region);
      const next = on ? n : focusRegion === n ? null : focusRegion;
      if (next !== focusRegion) {
        focusRegion = next;
        drawOverlay();
      }
    } else if (b.classList.contains('strand-pick')) {
      const d = Number(b.dataset.dart);
      const next = on ? d : focusStrand === d ? null : focusStrand;
      if (next !== focusStrand) {
        focusStrand = next;
        drawOverlay();
      }
    } else if (b.classList.contains('choice') && picker) {
      const c = picker.choices.find((x) => x.token === b.dataset.token) ?? null;
      const next = on ? c : focusChoice === c ? null : focusChoice;
      if (next !== focusChoice) {
        focusChoice = next;
        drawOverlay();
      }
    }
  };
  root.addEventListener('focusin', (e) => hover(e, true));
  root.addEventListener('focusout', (e) => hover(e, false));
  root.addEventListener('mouseover', (e) => hover(e, true));
  root.addEventListener('mouseout', (e) => hover(e, false));

  if (typeof ResizeObserver !== 'undefined') {
    let last = 0;
    new ResizeObserver(() => {
      const s = measure();
      if (s !== last) {
        last = s;
        drawBoard(); // the strands keep their numbers: a resize scales the drawing and changes no order
      }
    }).observe(boardEl);
  }

  restore();
  openFromHash(true);

  return {
    get game() {
      return game;
    },
    get mode() {
      return mode;
    },
    tap,
    boardSize: () => board.size,
    board: () => board,
  };
}
