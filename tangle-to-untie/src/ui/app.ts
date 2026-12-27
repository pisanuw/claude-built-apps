/**
 * The puzzle page (SPEC.md section 4; AC-8, AC-11 to AC-21): the board, the count, the chart, the lit moves, the
 * twist picker, Undo and Start again, the winning panel, Copy link and the replay view.
 */
import { litMoves, size, START, type Move } from '../engine/engine';
import {
  discFont,
  discRadius,
  litRegions,
  onBoard,
  regionPathData,
  SMALLEST_TEXT,
  strandPathData,
  strands,
  tapAt,
  twistChoices,
  twistPicture,
  type Board,
  type Drawn,
  type LitRegion,
  type TwistChoice,
} from '../draw/board';
import { CAP } from '../engine/engine';
import type { Point } from '../draw/layout';
import { chartSvg, chartText } from './chart';
import { Game, MAX_MOVES, readReplay, shareLink } from './game';

export const GOAL = 'This loop is not really knotted. Get it to 0 crossings.';
export const FIRST_MOVE = 'No move makes it smaller yet. Make it bigger first: tap a strand to twist it.';
export const LIT_LINE = 'Tap a lit region, or tap a strand to twist it.';
export const NO_LIT = 'None. Add a twist: tap a strand.';
export const FULL = `${CAP} crossings is the most this board holds. Undo, or use a lit move.`;
export const UNTIED = 'Untied. It was never knotted.';
export const SHORTEST = 'Without going above 12 crossings, no way here is shorter than 18 moves.';
export const DAMAGED = 'This replay link is damaged or too long.';
export const TOO_LONG = `Lines over ${MAX_MOVES} moves cannot be shared. Start again to share a shorter one.`;
export const BOARD_FALLBACK = 343;

export interface Deps {
  /** Where the page is: its hash and origin; history to drop the hash. */
  win?: Pick<Window, 'location' | 'history' | 'addEventListener' | 'setInterval' | 'clearInterval'>;
  clipboard?: { writeText(text: string): Promise<void> } | null;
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

const VERBS: Record<Move['kind'], string> = {
  'R1-': 'Untwisted',
  'R2-': 'Pulled apart',
  R3: 'Slid across',
  'R1+': 'Twisted',
  'R2+': 'Pushed',
};

const crossings = (n: number) => `${n} ${n === 1 ? 'crossing' : 'crossings'}`;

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
        <p class="count-line"><span class="count" aria-hidden="true"></span><span class="count-word"></span></p>
        <div class="board" data-board></div>
      </div>
      <div class="side">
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
        <div class="row controls">
          <button type="button" class="btn" data-action="undo">Undo</button>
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
    <div class="sheet" role="dialog" aria-labelledby="picker-title" hidden>
      <h2 id="picker-title">Twist this strand</h2>
      <p class="sheet-hint">Each picture shows the strand as it lies on the board.</p>
      <div class="choices"></div>
      <button type="button" class="btn" data-action="cancel">Cancel</button>
    </div>
  </main>
`;

export function mount(root: HTMLElement, deps: Deps = {}): App {
  const win = deps.win ?? window;
  const clipboard = deps.clipboard === undefined ? (typeof navigator !== 'undefined' ? navigator.clipboard ?? null : null) : deps.clipboard;
  root.innerHTML = SKELETON;
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const boardEl = $('[data-board]');
  const statusEl = $('.status');
  const listEl = $('.move-list');
  const sheet = $('.sheet');
  const choicesEl = $('.choices');

  let game = new Game();
  let mode: 'play' | 'replay' = 'play';
  let step = 0; // the position shown in a replay
  let timer: ReturnType<typeof setInterval> | null = null;
  let picker: { dart: number; segment: number; choices: TwistChoice[] } | null = null;
  let focusRegion: number | null = null; // a lit region's number whose button has focus or the pointer
  let focusChoice: TwistChoice | null = null;
  let confirmRestart = false;
  let lit: LitRegion[] = [];
  let board: Board = onBoard(game.current.drawn, BOARD_FALLBACK);
  const hints: number = 0; // hints arrive in milestone 3

  const shown = (): Drawn => (mode === 'replay' ? game.line[step].drawn : game.current.drawn);
  const measure = () => Math.round(boardEl.clientWidth) || BOARD_FALLBACK;

  function say(text: string) {
    statusEl.textContent = text;
  }

  // ------------------------------------------------------------------------------------------- the board

  function drawBoard() {
    const drawn = shown();
    const S = measure();
    board = onBoard(drawn, S);
    const n = size(drawn.diagram);
    lit = mode === 'play' && n ? litRegions(drawn, board, litMoves(drawn.diagram)) : [];
    const out: string[] = [
      `<svg class="board-svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}" role="img" aria-label="The loop: ${crossings(n)}${n ? `, ${lit.length === 0 ? 'no lit move' : lit.length === 1 ? 'one lit move' : `${lit.length} lit moves`}` : ''}.">`,
      `<rect class="board-bg" width="${S}" height="${S}"/>`,
    ];
    for (const r of lit) {
      out.push(
        `<path class="tint" data-region="${r.number}" data-token="${r.move.token}" data-spot="${r.spot.map((v) => v.toFixed(1)).join(',')}" d="${regionPathData(drawn, board, r.region)}"/>`,
      );
    }
    if (picker && drawn.layout) {
      const s = strands(drawn, board).find((x) => x.dart === picker?.dart);
      if (s) out.push(`<polyline class="highlight" data-strand="${s.dart}" points="${s.points.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}"/>`);
    }
    out.push(`<path class="strand" d="${strandPathData(drawn, board)}"/>`);
    for (let c = 0; c < n; c++) {
      const [x, y] = board.at[c];
      out.push(`<circle class="crossing" data-crossing="${c}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2"/>`);
    }
    if (drawn.layout) {
      for (const s of strands(drawn, board)) {
        out.push(`<circle class="strand-spot" data-strand-spot="${s.dart}" cx="${s.spot[0].toFixed(1)}" cy="${s.spot[1].toFixed(1)}" r="0"/>`);
      }
    }
    // The outline and the numbers sit in a layer that takes no pointer events and is redrawn on its own: a focus
    // or hover change never replaces the node a tap started on (M1-D1).
    out.push('<g class="overlay" pointer-events="none"></g>');
    out.push('</svg>');
    boardEl.innerHTML = out.join('');
    drawOverlay();
  }

  /** The focused region's outline and the number discs (AC-12, S3-1; D-8). Only this layer changes on focus. */
  function drawOverlay() {
    const layer = boardEl.querySelector('g.overlay');
    if (!layer) return;
    const drawn = shown();
    const out: string[] = [];
    const outlined = focusChoice?.region ?? lit.find((r) => r.number === focusRegion)?.region;
    if (outlined && drawn.layout) out.push(`<path class="outline" d="${regionPathData(drawn, board, outlined)}"/>`);
    const font = discFont(board.unit);
    for (const r of lit) {
      const focused = r.number === focusRegion;
      if (!focused && font < SMALLEST_TEXT) continue; // too small to read: shown while its button has focus (S3-1)
      const radius = focused ? Math.max(discRadius(board.unit), 11) : discRadius(board.unit);
      const size_ = focused ? Math.max(font, 13) : font;
      const [x, y] = r.spot;
      out.push(
        `<g class="disc${focused ? ' focused' : ''}" data-number="${r.number}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius.toFixed(1)}"/>` +
          `<text x="${x.toFixed(1)}" y="${(y + size_ * 0.36).toFixed(1)}" font-size="${size_.toFixed(1)}" text-anchor="middle">${r.number}</text></g>`,
      );
    }
    layer.innerHTML = out.join('');
  }

  // ------------------------------------------------------------------------------------------- the side

  function drawSide() {
    const drawn = shown();
    const n = size(drawn.diagram);
    const solved = mode === 'play' && game.solved;
    $('.count').textContent = String(n);
    $('.count-word').textContent = ` ${n === 1 ? 'crossing' : 'crossings'}`;
    $('.count-line').setAttribute('aria-label', crossings(n));
    const next = $('.goal-next');
    if (mode === 'replay') next.textContent = `A replay of ${game.moves === 1 ? 'one move' : `${game.moves} moves`}. Step through it, or play on from any step.`;
    else if (solved) next.textContent = 'Done: the loop is a plain circle.';
    else next.textContent = lit.length ? LIT_LINE : FIRST_MOVE;

    // the lit moves
    $('.moves').hidden = mode === 'replay' || solved;
    listEl.innerHTML = lit
      .map((r) => `<li><button type="button" class="btn move" data-token="${r.move.token}" data-region="${r.number}">${esc(r.name)}</button></li>`)
      .join('');
    $('.no-moves').hidden = lit.length > 0;

    // the buttons
    $('.controls').hidden = mode === 'replay';
    ($('[data-action="undo"]') as HTMLButtonElement).disabled = game.moves === 0;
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

  function draw() {
    drawBoard();
    drawSide();
  }

  // ------------------------------------------------------------------------------------------- the picker

  function openPicker(dart: number, segment: number) {
    picker = { dart, segment, choices: twistChoices(shown(), board, dart, segment) };
    focusChoice = null;
    choicesEl.innerHTML = picker.choices
      .map((c) => `<button type="button" class="choice" data-token="${c.token}" aria-label="${esc(c.name)}" title="${esc(c.name)}">${twistPicture(c)}</button>`)
      .join('');
    sheet.hidden = false;
    drawBoard();
    (choicesEl.querySelector('button') as HTMLButtonElement).focus();
  }

  function closePicker() {
    if (!picker) return;
    picker = null;
    focusChoice = null;
    sheet.hidden = true;
    drawBoard();
  }

  // ------------------------------------------------------------------------------------------- actions

  function afterMove(text: string) {
    confirmRestart = false;
    picker = null;
    focusChoice = null;
    focusRegion = null;
    sheet.hidden = true;
    $('.copy-fallback').hidden = true;
    draw();
    say(text);
    const first = listEl.querySelector('button') as HTMLButtonElement | null;
    if (first && !$('.moves').hidden) first.focus();
    else statusEl.focus();
  }

  function play(token: string) {
    if (mode !== 'play' || game.solved) return;
    const r = game.play(token);
    /* c8 ignore next */
    if (!r.ok) return say(r.error.message);
    const n = size(game.diagram);
    const verb = `${VERBS[r.move.kind]}: ${crossings(n)}.`;
    afterMove(n === 0 ? `${verb} ${UNTIED}` : r.message ? `${verb} ${r.message}` : verb);
  }

  function undo() {
    if (!game.undo()) return;
    confirmRestart = false;
    closePickerQuietly();
    draw();
    say(`Undone: ${crossings(size(game.diagram))}.`);
    const b = $('[data-action="undo"]') as HTMLButtonElement;
    if (b.disabled) statusEl.focus();
  }

  function closePickerQuietly() {
    picker = null;
    focusChoice = null;
    sheet.hidden = true;
  }

  function restart(button: HTMLButtonElement) {
    if (game.moves === 0) return;
    if (!confirmRestart) {
      confirmRestart = true;
      drawSide();
      say(`Press "Sure? Start again" to go back to ${crossings(size(game.start))}; your moves will be lost.`);
      button.focus();
      return;
    }
    confirmRestart = false;
    game.restart();
    closePickerQuietly();
    $('.copy-fallback').hidden = true;
    draw();
    say(`Back to the start: ${crossings(size(game.diagram))}.`);
    statusEl.focus();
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
    if (mode !== 'play' || game.solved) return;
    const drawn = game.current.drawn;
    const t = tapAt(drawn, board, lit, p);
    if (t.kind === 'region') return play(t.lit.move.token);
    if (t.kind === 'strand') {
      if (size(drawn.diagram) >= CAP) {
        closePickerQuietly();
        drawBoard();
        say(FULL);
        return;
      }
      openPicker(t.dart, t.segment);
    }
  }

  // ------------------------------------------------------------------------------------------- the replay

  function stopTimer() {
    if (timer) win.clearInterval(timer as unknown as number);
    timer = null;
  }

  function show(k: number) {
    step = Math.max(0, Math.min(game.moves, k));
    if (step === game.moves) stopTimer();
    draw();
  }

  function openFromHash() {
    stopTimer();
    const r = readReplay(win.location.hash);
    const damagedEl = $('.damaged');
    closePickerQuietly();
    confirmRestart = false;
    if (r === null) {
      damagedEl.hidden = true;
      if (mode === 'replay') {
        // the replay's address is gone (Back, or an edited address): the page is the puzzle again (R1.1-1)
        mode = 'play';
        game = new Game();
        step = 0;
        draw();
        say(`${GOAL}`);
      }
      return;
    }
    if (r === 'damaged') {
      mode = 'play';
      game = new Game();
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
  win.addEventListener('keydown', (e: Event) => {
    const k = e as KeyboardEvent;
    if (k.key !== 'Escape') return;
    if (picker) {
      closePicker();
      say('No twist made.');
      statusEl.focus();
    } else if (confirmRestart) {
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
      const action = button.dataset.action;
      if (action !== 'restart' && confirmRestart) {
        confirmRestart = false;
        drawSide();
      }
      switch (action) {
        case 'undo':
          return undo();
        case 'restart':
          return restart(button);
        case 'copy':
          return void copyLink();
        case 'cancel':
          closePicker();
          say('No twist made.');
          return statusEl.focus();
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
          mode = 'play';
          dropHash();
          draw();
          say(`Playing on from step ${step}: ${crossings(size(game.diagram))}.`);
          return statusEl.focus();
        case 'puzzle':
          $('.damaged').hidden = true;
          dropHash();
          draw();
          say(`${GOAL}`);
          return statusEl.focus();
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
        drawBoard();
      }
    }).observe(boardEl);
  }

  draw();
  openFromHash();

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
