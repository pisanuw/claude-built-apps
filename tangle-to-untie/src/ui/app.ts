/**
 * The puzzle page (SPEC.md section 4): the board, the count, the chart, the lit moves, the twist picker, Add a twist
 * and its numbered strands, Undo and Start again, the winning panel, Copy link and the replay view. Milestone 1:
 * AC-8, AC-11 to AC-21. Milestone 2: AC-23 (phone), AC-24 (keyboard), AC-25 (screen reader), AC-26 (fade and mark),
 * AC-27 (a game survives a reload), AC-28 (a drawing that fails). Milestone 3: AC-29 and AC-30 (Push a strand), AC-31
 * to AC-34 (Hint, searched in a Web Worker), AC-35 (the warm-up, `#w`), AC-36 (Watch a solution). Milestone 4: the
 * sign-in buttons' place in the header, the winning panel's place for keeping a solve and the hooks the signed-in
 * layer uses (src/ui/account.ts: AC-38, AC-40), and the analytics events (AC-43).
 */
import { apply, CAP, faces, litMoves, size, START, WARM_UP, WAY, type Diagram, type Kind } from '../engine/engine';
import {
  discFont,
  discRadius,
  inside,
  litRegions,
  numberedStrands,
  onBoard,
  regionPathData,
  SMALLEST_TEXT,
  strandCurveData,
  strandPathData,
  tapAt,
  tintPolygon,
  twistChoices,
  twistPicture,
  type Board,
  type LitRegion,
  type NumberedStrand,
  type TwistChoice,
} from '../draw/board';
import { moveMark, type Mark } from '../draw/marks';
import { partners, pushChoices, pushOfToken, pushPicture, sharedRegions, strandOf, type PushChoice, type PushRegion } from '../draw/push';
import { boardSvg } from '../draw/svg';
import type { Point } from '../draw/layout';
import { LIMIT } from '../engine/search';
import { chartSvg, chartText } from './chart';
import { Game, MAX_MOVES, readReplay, shareLink, type Position } from './game';
import { defaultHinter, type Asked, type Hinter } from './hints';
import { browserStore, forget, load, puzzleOf, save, startOf, type Puzzle, type Store } from './store';
import { boardLabel, crossings, litCount, THE_MOVE } from './words';

export const GOAL = 'This loop is not really knotted. Get it to 0 crossings.';
export const FIRST_MOVE = 'No move makes it smaller yet. Make it bigger first: tap a strand to twist it.';
export const LIT_LINE = 'Tap a lit region, or tap a strand to twist it.';
export const NO_LIT = 'None. Add a twist: tap a strand.';
export const FULL = `${CAP} crossings is the most this board holds. Undo, or use a lit move.`;
export const UNTIED = 'Untied. It was never knotted.';
/** The warm-up's winning panel (AC-35): without AC-18's sentences. */
export const UNTIED_WARM = 'Untied.';
export const SHORTEST = 'Without going above 12 crossings, no way here is shorter than 18 moves.';
export const DAMAGED = 'This replay link is damaged or too long.';
export const TOO_LONG = `Lines over ${MAX_MOVES} moves cannot be shared. Start again to share a shorter one.`;
export const FAULT = 'The loop could not be drawn. Undo the last move, or reload.';
/** In a replay the failed drawing's box offers no Undo: the replay's own Back steps back (R2.1-1). */
export const FAULT_REPLAY = 'The loop could not be drawn. Step back, or reload.';
export const PICK_STRAND = 'Pick a strand to twist. Its number is on the drawing.';
export const PICK_FIRST = 'Pick the first strand to push. Its number is on the drawing.';
export const PICK_REGION = 'These two strands share two regions. Pick the one to push through.';
export const LOOKING = 'Looking for a way…';
export const WARM_NOTE = 'Warm-up: a smaller loop that lit moves alone untie.';
export const WATCH_ASK = 'Watch a solution? It shows one whole way to the circle, so it gives the puzzle away.';
export const WATCH_LABEL = 'One shortest way without going above 12 crossings (18 moves)';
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
  /** Where hints are searched (AC-32). Default: a Web Worker. */
  hinter?: Hinter;
  /** The hint search's limit in positions (AC-33's test sets a small one). Default: 60,000 (section 5.5). */
  hintLimit?: number;
  /** AC-43: where events go. Default: the deploy's analytics script, `window.hintwise?.track`. */
  track?: Track;
  /** The build has sign-in (the Supabase values): the header keeps a place for its two buttons (AC-38). */
  signIn?: boolean;
}

/** AC-43: an event name and counts only, never the moves or anything about the person. */
export type Track = (name: string, counts?: Record<string, number>) => void;

type Tracker = { hintwise?: { track?: (n: string, x?: Record<string, number>) => void } };
/** Events sent before the deploy's analytics script has run (L-1, D-77), at most this many. */
export const WAITING_MAX = 20;
const waiting: [string, Record<string, number> | undefined][] = [];
let waitHooked = false;

/**
 * The deploy's analytics script (`scripts/site-analytics.mjs`, `hw-events.js`). The deploy puts its deferred tag after
 * Vite's module script, so the page's own script runs first: an event sent while the first view is drawn (a replay
 * link opened as a fresh page sends `replay_open` then) would find no tracker. Such events wait, and go when the
 * document has been parsed (`DOMContentLoaded`, which follows every deferred script) or, at the latest, on `load`;
 * with no tracker by `load` (a build without the deploy's script) they are dropped (L-1, M5-D1; D-77).
 */
export const pageTrack: Track = (name, counts) => {
  if (typeof window === 'undefined') return;
  const tracker = (window as Tracker).hintwise?.track;
  if (tracker) return void tracker(name, counts);
  if (document.readyState === 'complete') return; // the page has loaded with no tracker: nothing to wait for
  if (waiting.length < WAITING_MAX) waiting.push([name, counts]);
  if (waitHooked) return;
  waitHooked = true;
  const flush = (last: boolean) => {
    const t = (window as Tracker).hintwise?.track;
    if (!t && !last) return;
    for (const [n, x] of waiting.splice(0)) t?.(n, x);
    if (last || t) {
      document.removeEventListener('DOMContentLoaded', early);
      window.removeEventListener('load', late);
      waitHooked = false;
    }
  };
  const early = () => flush(false);
  const late = () => flush(true);
  document.addEventListener('DOMContentLoaded', early);
  window.addEventListener('load', late);
};

/** A finished line, as a solve is kept (section 5.6): the puzzle, its replay text, moves, peak and hints. */
export interface Finished {
  puzzle: Puzzle;
  replay: string;
  moves: number;
  peak: number;
  hints: number;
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
  /** The hints taken in this game (AC-34). */
  readonly hints: number;
  /** The finished line shown in play, or null (AC-40). */
  finished(): Finished | null;
  /** Called right after the move that finishes a puzzle, never for a line brought back by a page load (AC-40). */
  onWin(listener: (f: Finished) => void): void;
  /** Called after every redraw of the side: the winning panel may have opened or closed (AC-40). */
  onDraw(listener: () => void): void;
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
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const sameDiagram = (a: Diagram, b: Diagram) =>
  a.outer === b.outer && a.theta.length === b.theta.length && a.theta.every((x, i) => x === b.theta[i]);

/** The header's place for the two sign-in buttons, reserved from the first paint (AC-38; src/ui/static.ts). */
export const SIGN_IN_SLOT = '<div class="signin-slot"></div>';

const skeleton = (signIn: boolean) => `
  <header class="top-bar">
    <h1>Tangle to Untie</h1>
    <div class="top-links"><a class="top-link" href="about.html">How it works</a><hw-theme-toggle></hw-theme-toggle>${signIn ? SIGN_IN_SLOT : ''}</div>
  </header>
  <main class="puzzle">
    <section class="damaged" hidden>
      <p class="damaged-text"></p>
      <button type="button" class="btn" data-action="puzzle">Play the puzzle</button>
    </section>
    <section class="warm-note" hidden>
      <p>${esc(WARM_NOTE)}</p>
      <button type="button" class="btn" data-action="real">Back to the real puzzle</button>
    </section>
    <p class="goal">${esc(GOAL)}</p>
    <p class="goal-next"></p>
    <div class="play">
      <div class="board-col">
        <div class="count-row">
          <p class="count-line"><span class="count"></span><span class="count-word"></span></p>
          <div class="count-buttons">
            <button type="button" class="btn" data-action="hint">Hint</button>
            <button type="button" class="btn" data-action="undo">Undo</button>
          </div>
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
          <p class="sheet-hint"></p>
          <div class="choices"></div>
        </div>
        <section class="replay" hidden aria-label="Replay">
          <h2 class="replay-label" hidden></h2>
          <p class="replay-step" aria-live="polite"></p>
          <div class="row">
            <button type="button" class="btn" data-action="back">Back</button>
            <button type="button" class="btn" data-action="play">Play</button>
            <button type="button" class="btn" data-action="next">Next</button>
            <button type="button" class="btn" data-action="from-here">Play from here</button>
          </div>
        </section>
        <section class="win" hidden aria-labelledby="win-title">
          <h2 id="win-title" tabindex="-1">${esc(UNTIED)}</h2>
          <p class="win-facts"></p>
          <p class="win-shortest"></p>
          <div class="win-keep"></div>
          <div class="row">
            <button type="button" class="btn primary" data-action="copy">Copy replay link</button>
            <button type="button" class="btn primary" data-action="real">Now the real one</button>
            <button type="button" class="btn" data-action="restart">Start again</button>
          </div>
        </section>
        <section class="no-way" hidden>
          <p class="no-way-text"></p>
          <button type="button" class="btn" data-action="go-back">Go back</button>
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
        <section class="push" hidden aria-labelledby="push-title">
          <h2 id="push-title">Push a strand</h2>
          <p class="push-hint"></p>
          <ul class="push-list"></ul>
          <button type="button" class="btn" data-action="push-cancel">Cancel</button>
        </section>
        <div class="row controls">
          <button type="button" class="btn" data-action="twist">Add a twist</button>
          <button type="button" class="btn" data-action="push">Push a strand</button>
          <button type="button" class="btn" data-action="copy">Copy link</button>
          <button type="button" class="btn" data-action="restart">Start again</button>
        </div>
        <p class="push-full" id="push-full" hidden>${esc(FULL)}</p>
        <section class="watch-ask" hidden>
          <p>${esc(WATCH_ASK)}</p>
          <div class="row">
            <button type="button" class="btn" data-action="watch-yes">Show the solution</button>
            <button type="button" class="btn" data-action="watch-no">Not now</button>
          </div>
        </section>
        <div class="row links">
          <a class="btn" href="#w" data-link="warm">Warm up (1 minute)</a>
          <button type="button" class="btn" data-action="watch">Watch a solution</button>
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

type Picker =
  | { kind: 'twist'; dart: number; segment: number; choices: TwistChoice[]; fromList: boolean; hinted: string | null }
  | { kind: 'push'; first: number; second: number; region: PushRegion; choices: PushChoice[]; hinted: string | null };

/** Push a strand (AC-29): the first strand, then the second, then (when they share two) the region. */
interface Pushing {
  first: number | null;
  /** Set when the two strands share two regions and the region is being asked. */
  second: number | null;
  regions: PushRegion[] | null;
}

/** A region offered when two strands share two (AC-29): numbered on the board, or "The outside". */
interface RegionOption {
  region: PushRegion;
  number: number | null;
  spot: Point | null;
  name: string;
}

/** The diagram after one token of a way the search found (legal by construction). */
function after(d: Diagram, token: string): Diagram {
  const r = apply(d, token);
  /* c8 ignore next */
  if (!r.ok) throw r.error;
  return r.diagram;
}

export function mount(root: HTMLElement, deps: Deps = {}): App {
  const win = deps.win ?? window;
  const clipboard = deps.clipboard === undefined ? (typeof navigator !== 'undefined' ? navigator.clipboard ?? null : null) : deps.clipboard;
  const store = deps.storage === undefined ? browserStore() : deps.storage;
  const hinter = deps.hinter ?? defaultHinter();
  const hintLimit = deps.hintLimit ?? LIMIT;
  const reduced = () =>
    deps.reducedMotion ?? (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const track = deps.track ?? pageTrack;
  root.innerHTML = skeleton(deps.signIn ?? false);
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const boardEl = $('[data-board]');
  const statusEl = $('.status');
  const winTitle = $('#win-title');
  const listEl = $('.move-list');
  const strandListEl = $('.strand-list');
  const pushListEl = $('.push-list');
  const sheet = $('.sheet');
  const choicesEl = $('.choices');
  const twistButton = $<HTMLButtonElement>('[data-action="twist"]');
  const pushButton = $<HTMLButtonElement>('[data-action="push"]');
  const hintButton = $<HTMLButtonElement>('[data-action="hint"]');

  let game = new Game();
  let hints = 0; // the hints taken in this game (AC-34), kept with it (AC-27)
  let mode: 'play' | 'replay' = 'play';
  let step = 0; // the position shown in a replay
  let timer: ReturnType<typeof setInterval> | null = null;
  let picker: Picker | null = null;
  let choosing = false; // "Add a twist": the strands are numbered and listed (AC-24)
  let pushing: Pushing | null = null; // "Push a strand" (AC-29)
  let focusRegion: number | null = null; // a lit region's number whose button has focus or the pointer
  let focusChoice: { region: number[] | null; wraps: number[] } | null = null;
  let focusStrand: number | null = null; // a strand's dart whose button has focus or the pointer (S3-1)
  let focusOption: RegionOption | null = null; // a region offered for a push, whose button has focus or the pointer
  let hintRegion: number[] | null = null; // the region a hint names, outlined until the next action (AC-31)
  let confirmRestart = false;
  let watchAsk = false; // "Watch a solution" asks first (AC-36)
  let lit: LitRegion[] = [];
  let numbered: NumberedStrand[] = [];
  let options: RegionOption[] = [];
  let mark: { at: Position; mark: Mark } | null = null; // the move just made, outlined for MARK_MS (AC-26)
  let markTimer: ReturnType<typeof setTimeout> | null = null;
  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  let faulted = false; // the drawing threw (AC-28)
  let looking: Asked | null = null; // a hint search under way (AC-32)
  /** The way the last search found, as the positions it passes and the move to make at each (section 5.5). */
  let plan: { diagram: Diagram; token: string }[] = [];
  let noWay: number | null = null; // AC-33: how many moves back a way was found, while the offer is shown
  // set by the first drawBoard(); until then an empty board, so that a fault in the first drawing is caught (AC-28)
  let board: Board = { size: BOARD_FALLBACK, unit: 1, at: [], toBoard: (p) => p };
  const winListeners: ((f: Finished) => void)[] = [];
  const drawListeners: (() => void)[] = [];
  /**
   * AC-43: the games whose first twist was counted in this page (Start again counts it again; Undo does not). A line
   * that already holds a twist is never counted again either: a game brought back by a reload or by "Play from here"
   * had its first twist before (R4.1-4, D-64).
   */
  const twisted = new WeakSet<Game>();

  const shownAt = (): Position => (mode === 'replay' ? game.line[step] : game.current);
  const measure = () => Math.round(boardEl.clientWidth) || BOARD_FALLBACK;
  const focus = (el: HTMLElement) => el.focus({ preventScroll: true });
  const warm = () => game.start === WARM_UP;
  const strandNumber = (dart: number) => numbered.find((s) => s.dart === dart)?.number ?? 0;

  function say(text: string) {
    statusEl.textContent = text;
  }

  /** AC-43: an event with counts only; analytics never breaks the game. */
  function count(name: string, counts?: Record<string, number>) {
    try {
      track(name, counts);
    } catch {
      // nothing: the event is lost
    }
  }

  function finished(): Finished | null {
    if (mode !== 'play' || !game.solved) return null;
    return { puzzle: puzzleOf(game), replay: game.tokens.join('-'), moves: game.moves, peak: game.peak, hints };
  }

  /** The facts of a position for the live region (AC-25): the count and how many lit moves. */
  function facts(at: Position): string {
    const n = size(at.diagram);
    return n === 0 ? crossings(0) : `${crossings(n)}, ${litCount(litMoves(at.diagram).length)}`;
  }

  function keep() {
    if (mode === 'play') save(store, game, hints);
  }

  /** Restores the kept game of a puzzle (AC-27), or a new one. */
  function restore(puzzle: Puzzle = 'goeritz') {
    const kept = load(store, puzzle);
    game = kept ? kept.game : new Game(startOf(puzzle));
    hints = kept ? kept.hints : 0;
  }

  /** Stops a hint search under way; its answer, if one still comes, is dropped (AC-32). */
  function stopLooking() {
    if (looking) looking.cancel();
    looking = null;
  }

  /** Closes the picker, Add a twist, Push a strand and the hint's offers, before another action. */
  function closeTools() {
    hideSheet();
    choosing = false;
    pushing = null;
    focusStrand = null;
    focusOption = null;
    hintRegion = null;
    noWay = null;
    watchAsk = false;
  }

  // ------------------------------------------------------------------------------------------- the board

  function highlights(): number[] {
    if (picker?.kind === 'twist') return [picker.dart];
    if (picker?.kind === 'push') return [picker.first, picker.second];
    if (pushing?.first != null) return pushing.second != null ? [pushing.first, pushing.second] : [pushing.first];
    return [];
  }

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
      options = pushing?.regions ? regionOptions(pushing.regions) : [];
      markup = boardSvg({
        drawn,
        board,
        lit: pushing ? [] : lit,
        highlight: highlights(),
        label: boardLabel(n, litMoves(drawn.diagram).length, at.move ? at.move.kind : null),
      });
      faulted = false;
    } catch {
      faulted = true;
      lit = [];
      numbered = [];
      options = [];
      choosing = false;
      pushing = null;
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
    $('.fault p').textContent = mode === 'replay' ? FAULT_REPLAY : FAULT;
    $('.fault [data-action="undo"]').hidden = mode === 'replay';
    drawOverlay();
  }

  /** The regions two strands share, as offered for a push: inner ones numbered on the board, the outer one by name. */
  function regionOptions(regions: PushRegion[]): RegionOption[] {
    const drawn = shownAt().drawn;
    const all = faces(drawn.diagram.theta);
    let k = 0;
    return regions.map((region) => {
      if (region.outer) return { region, number: null, spot: null, name: 'The outside' };
      const index = all.findIndex((f) => f[0] === region.face[0]);
      const [lx, ly, hx, hy] = drawn.layout?.rects.get(index) as [number, number, number, number];
      const number = ++k;
      return { region, number, spot: board.toBoard([(lx + hx) / 2, (ly + hy) / 2]), name: `Region ${number}` };
    });
  }

  /** The strands whose numbers are drawn and listed: all of them, or, for a push's second pick, the first's partners. */
  function strandsOffered(): NumberedStrand[] {
    if (choosing) return numbered;
    if (!pushing || picker || pushing.regions) return [];
    if (pushing.first === null) return numbered;
    const ok = new Set(partners(shownAt().diagram, pushing.first));
    return numbered.filter((s) => ok.has(s.dart));
  }

  /**
   * The marks (AC-24, AC-26) and the outline and numbers (AC-12, S3-1; D-8). Only these two layers change on focus.
   * Under the strand: the move just made, and the strand a strand button names. Over it: the focused region's or
   * choice's outline, a hint's region, and the numbers of the lit regions, or of the strands while they are listed.
   * They are a help, not the move: if drawing them throws, they are left out (R2.1-2).
   */
  function drawOverlay() {
    const layer = boardEl.querySelector('svg.board-svg g.overlay');
    const under = boardEl.querySelector('svg.board-svg g.under');
    if (!layer || !under) return;
    try {
      const at = shownAt();
      const drawn = at.drawn;
      const below: string[] = [];
      if (mark && mark.at === at) {
        for (const region of mark.mark.regions) below.push(`<path class="move-mark" d="${regionPathData(drawn, board, region)}"/>`);
        for (const dart of mark.mark.strands) below.push(`<path class="move-mark" d="${strandCurveData(drawn, board, dart)}"/>`);
        if (mark.mark.circle) below.push(`<path class="move-mark" d="${strandPathData(drawn, board)}"/>`);
      }
      if ((choosing || pushing) && focusStrand !== null && !picker) {
        below.push(`<path class="highlight" data-strand="${focusStrand}" d="${strandCurveData(drawn, board, focusStrand)}"/>`);
      }
      under.innerHTML = below.join('');

      const out: string[] = [];
      // a push through the outside outlines the strands it goes round, not the whole outside
      const wraps = focusChoice?.wraps ?? [];
      const outerFocus = !!focusOption?.region.outer || (!!focusChoice && picker?.kind === 'push' && picker.region.outer);
      const outlined = focusChoice?.region ?? focusOption?.region.face ?? lit.find((r) => r.number === focusRegion)?.region ?? hintRegion;
      if (outlined && drawn.layout && !outerFocus) out.push(`<path class="outline" data-outline="region" d="${regionPathData(drawn, board, outlined)}"/>`);
      for (const dart of wraps) out.push(`<path class="outline" data-outline="wraps" d="${strandCurveData(drawn, board, dart)}"/>`);
      const font = discFont(board.unit);
      const strandDiscs = choosing || (!!pushing && !pushing.regions);
      const discs: { number: number; spot: Point; focused: boolean }[] = pushing?.regions
        ? options.flatMap((o) => (o.number !== null && o.spot ? [{ number: o.number, spot: o.spot, focused: o === focusOption }] : []))
        : strandDiscs
          ? strandsOffered().map((s) => ({ number: s.number, spot: s.spot, focused: s.dart === focusStrand }))
          : lit.map((r) => ({ number: r.number, spot: r.spot, focused: r.number === focusRegion }));
      for (const { number, spot, focused } of discs) {
        if (!focused && font < SMALLEST_TEXT) continue; // too small to read: shown while its button has focus (S3-1)
        const radius = focused ? Math.max(discRadius(board.unit), 11) : discRadius(board.unit);
        const size_ = focused ? Math.max(font, 13) : font;
        const [x, y] = spot;
        out.push(
          `<g class="disc${focused ? ' focused' : ''}${strandDiscs ? ' strand-disc' : ''}" data-number="${number}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius.toFixed(1)}"/>` +
            `<text x="${x.toFixed(1)}" y="${(y + size_ * 0.36).toFixed(1)}" font-size="${size_.toFixed(1)}" text-anchor="middle">${number}</text></g>`,
        );
      }
      layer.innerHTML = out.join('');
    } catch {
      mark = null;
      under.innerHTML = '';
      layer.innerHTML = '';
    }
  }

  // ------------------------------------------------------------------------------------------- the side

  function drawSide() {
    const at = shownAt();
    const n = size(at.diagram);
    const solved = mode === 'play' && game.solved;
    const playing = mode === 'play' && !solved;
    $('.count').textContent = String(n);
    $('.count-word').textContent = ` ${n === 1 ? 'crossing' : 'crossings'}`;
    const next = $('.goal-next');
    if (mode === 'replay') next.textContent = `A replay of ${game.moves === 1 ? 'one move' : `${game.moves} moves`}. Step through it, or play on from any step.`;
    else if (solved) next.textContent = 'Done: the loop is a plain circle.';
    else next.textContent = litMoves(at.diagram).length ? LIT_LINE : FIRST_MOVE;
    $('.warm-note').hidden = !(mode === 'play' && warm());

    // the lit moves, or the strands to twist, or the strands to push
    $('.moves').hidden = !playing || choosing || !!pushing || faulted;
    listEl.innerHTML = lit
      .map((r) => `<li><button type="button" class="btn move" data-token="${r.move.token}" data-region="${r.number}">${esc(r.name)}</button></li>`)
      .join('');
    $('.no-moves').hidden = lit.length > 0;
    $('.strands').hidden = !choosing;
    strandListEl.innerHTML = choosing
      ? numbered.map((s) => `<li><button type="button" class="btn strand-pick" data-dart="${s.dart}" aria-label="Strand ${s.number}">${s.number}</button></li>`).join('')
      : '';
    drawPush();

    // the buttons
    $('.controls').hidden = mode === 'replay';
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-action="undo"]')) b.disabled = game.moves === 0;
    $('.count-row [data-action="undo"]').hidden = mode === 'replay';
    hintButton.hidden = mode === 'replay';
    hintButton.disabled = !playing || faulted || looking !== null;
    twistButton.disabled = solved || faulted;
    const full = n > CAP - 2;
    pushButton.disabled = !playing || faulted || full;
    $('.push-full').hidden = !(playing && full);
    if (playing && full) pushButton.setAttribute('aria-describedby', 'push-full');
    else pushButton.removeAttribute('aria-describedby');
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-action="restart"]')) {
      b.disabled = game.moves === 0;
      b.textContent = confirmRestart ? 'Sure? Start again' : 'Start again';
    }
    // a replay link replays Goeritz's loop: the warm-up has none
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-action="copy"]')) b.hidden = warm();
    $('.win [data-action="real"]').hidden = !warm();
    $('.links').hidden = mode === 'replay';
    $('[data-link="warm"]').hidden = warm();
    $('.watch-ask').hidden = !watchAsk;

    // AC-33: no short way from here
    $('.no-way').hidden = noWay === null;
    if (noWay !== null) {
      $('.no-way-text').textContent = noWay > 0 ? `No short way from here. Go back ${plural(noWay, 'move')}?` : 'No short way found from here.';
      const back = $<HTMLButtonElement>('[data-action="go-back"]');
      back.textContent = `Go back ${plural(noWay, 'move')}`;
      back.hidden = noWay === 0;
    }

    // the winning panel
    const winEl = $('.win');
    winEl.hidden = !solved;
    if (solved) {
      $('#win-title').textContent = warm() ? UNTIED_WARM : UNTIED;
      $('.win-facts').textContent = `${plural(game.moves, 'move')}, peak ${game.peak} crossings, ${plural(hints, 'hint')} used.`;
      $('.win-shortest').textContent = game.start === START ? SHORTEST : '';
      $('.win-shortest').hidden = game.start !== START;
    }

    // the replay controls
    $('.replay').hidden = mode !== 'replay';
    if (mode === 'replay') {
      const label = $('.replay-label');
      label.hidden = game.tokens.join('-') !== WAY;
      label.textContent = label.hidden ? '' : WATCH_LABEL;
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

    // the signed-in layer redraws the winning panel's place for keeping the solve (AC-40); it never breaks the game
    for (const listener of drawListeners) {
      try {
        listener();
      } catch {
        // nothing more to do
      }
    }
  }

  /** The Push a strand panel (AC-29): what to pick next, and the strands or regions that may be picked. */
  function drawPush() {
    $('.push').hidden = !pushing || picker !== null;
    if (!pushing || picker) {
      pushListEl.innerHTML = '';
      return;
    }
    const hint = $('.push-hint');
    if (pushing.regions) {
      hint.textContent = PICK_REGION;
      pushListEl.innerHTML = options
        .map((o, i) => `<li><button type="button" class="btn region-pick" data-option="${i}">${esc(o.name)}</button></li>`)
        .join('');
      return;
    }
    hint.textContent = pushing.first === null ? PICK_FIRST : `Pick the second strand: one on a region with strand ${strandNumber(pushing.first)}.`;
    pushListEl.innerHTML = strandsOffered()
      .map((s) => `<li><button type="button" class="btn push-pick" data-dart="${s.dart}" aria-label="Strand ${s.number}">${s.number}</button></li>`)
      .join('');
  }

  function draw(fade = false) {
    drawBoard(fade);
    drawSide();
  }

  /** Outlines the move that led to the position shown, for MARK_MS (AC-26); null outlines nothing (Undo). */
  function setMark(at: Position | null) {
    if (markTimer) win.clearTimeout(markTimer as unknown as number);
    markTimer = null;
    mark = null;
    if (at && at.before && at.move) {
      try {
        mark = { at, mark: moveMark(at.before.diagram, at.move) };
      } catch {
        mark = null; // the outline is a help: a move whose outline fails is still made, drawn and kept (R2.1-2)
      }
    }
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

  /**
   * A puzzle opened from further down the page (the warm-up's link sits below the board on a phone): its note, count
   * and board come into view, and the focus goes to its first lit move, or to the status line (m3 note 1).
   */
  function showTop() {
    const first = listEl.querySelector<HTMLButtonElement>('button');
    focus(first && !$('.moves').hidden ? first : statusEl);
    if (typeof window === 'undefined' || typeof window.scrollBy !== 'function') return;
    const note = $('.warm-note').getBoundingClientRect();
    if (note.height && note.top < 0) window.scrollBy(0, note.top - 8);
    keepInView();
  }

  // ------------------------------------------------------------------------------------------- the pickers

  function showSheet(title: string, hint: string, buttons: string) {
    $('#picker-title').textContent = title;
    $('.sheet-hint').textContent = hint;
    choicesEl.innerHTML = buttons;
    sheet.hidden = false;
  }

  function choiceButton(token: string, name: string, picture: string, hinted: boolean, text = ''): string {
    const label = hinted ? `${name}, the hint` : name;
    return (
      `<button type="button" class="choice${hinted ? ' hinted' : ''}" data-token="${token}" aria-label="${esc(label)}" title="${esc(name)}">` +
      `${picture}${text ? `<span class="choice-text" aria-hidden="true">${esc(text)}</span>` : ''}${hinted ? '<span class="hint-tag" aria-hidden="true">Hint</span>' : ''}</button>`
    );
  }

  /** After a picker opens: the hinted choice, or the first, has the focus; on a phone the strands stay above the sheet. */
  function afterOpen() {
    const hinted = picker?.hinted ? choicesEl.querySelector<HTMLButtonElement>(`[data-token="${picker.hinted}"]`) : null;
    focus(hinted ?? (choicesEl.querySelector('button') as HTMLButtonElement));
    revealAboveSheet();
  }

  function openPicker(dart: number, segment: number, fromList: boolean, hinted: string | null = null) {
    picker = { kind: 'twist', dart, segment, choices: twistChoices(shownAt().drawn, board, dart, segment), fromList, hinted };
    focusChoice = null;
    if (!fromList) choosing = false;
    showSheet(
      'Twist this strand',
      'Each picture shows the strand as it lies on the board.',
      picker.choices.map((c) => choiceButton(c.token, c.name, twistPicture(c), c.token === hinted)).join(''),
    );
    drawBoard();
    if (!fromList) drawSide();
    afterOpen();
  }

  /** The push picker (AC-29): the first strand over or under the second and, through the outside, which way round. */
  function openPushPicker(first: number, second: number, region: PushRegion, hinted: string | null = null) {
    const [a, b] = [strandNumber(first), strandNumber(second)];
    const choices = pushChoices(region, `Strand ${a}`, `Strand ${b}`);
    picker = { kind: 'push', first, second, region, choices, hinted };
    pushing = { first, second, regions: null };
    focusChoice = null;
    choosing = false;
    const arrow = (c: PushChoice) => (c.way === 'clockwise' ? ' ↻' : c.way === 'anticlockwise' ? ' ↺' : '');
    showSheet(
      `Push strand ${a} across strand ${b}`,
      region.outer ? 'Pick which strand goes on top, and which way round the outside the push goes.' : 'Pick which strand goes on top.',
      choices.map((c) => choiceButton(c.token, c.name, pushPicture(c.over), c.token === hinted, `${c.over ? 'Over' : 'Under'}${arrow(c)}`)).join(''),
    );
    drawBoard();
    drawSide();
    // the status says what the sheet asks (acceptance m3 note 4); a hint says its own words after this
    say(`Push strand ${a} across strand ${b}: pick ${region.outer ? 'over or under, and which way round' : 'over or under'}.`);
    afterOpen();
  }

  /** On a phone the picker is a sheet at the bottom: the page moves so that the highlighted strands are above it. */
  function revealAboveSheet() {
    if (typeof window === 'undefined' || typeof window.scrollBy !== 'function') return;
    if (getComputedStyle(sheet).position !== 'fixed') return;
    const main = $('main');
    main.style.paddingBottom = `${sheet.offsetHeight}px`;
    const boxes = [...boardEl.querySelectorAll('polyline.highlight')].map((e) => e.getBoundingClientRect());
    if (!boxes.length) return;
    const r = { top: Math.min(...boxes.map((x) => x.top)), bottom: Math.max(...boxes.map((x) => x.bottom)) };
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
    if (picker.kind === 'push') return stopPushing();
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

  /**
   * The drawing failed as a tool opened or a hint was asked (R3.3-1): the tool is closed, so the status says AC-28's
   * words, and the focus leaves the button just disabled for the fault's Undo, as after a move (the status line when
   * there is no move to undo).
   */
  function showFault() {
    drawSide();
    say(FAULT);
    const undo = $<HTMLButtonElement>('.fault [data-action="undo"]');
    const target = undo.disabled ? statusEl : undo;
    focus(target);
    // N-m3-1: the focused Undo, or the status line, is brought into view, as after a move (afterMove)
    keepInView($('.fault'));
    reveal(target);
  }

  /** Scrolls the least that puts `el` wholly in view, when it is not (N-m3-1: the focus never lands out of sight). */
  function reveal(el: HTMLElement) {
    if (typeof window === 'undefined' || typeof window.scrollBy !== 'function') return;
    const r = el.getBoundingClientRect();
    const h = window.innerHeight;
    if (!r.height || !h) return;
    const dy = r.top < 0 ? r.top : r.bottom > h ? Math.min(r.bottom - h, r.top) : 0;
    if (Math.abs(dy) >= 1) window.scrollBy(0, dy);
  }

  /** "Add a twist" (AC-24): number the strands on the drawing and list them as buttons. */
  function startChoosing() {
    if (mode !== 'play' || game.solved || faulted) return;
    if (size(game.diagram) >= CAP) {
      say(FULL);
      return;
    }
    stopLooking();
    closeTools();
    choosing = true;
    focusRegion = null;
    drawBoard();
    if (faulted) return showFault();
    drawSide();
    say(PICK_STRAND);
    const first = strandListEl.querySelector<HTMLButtonElement>('button');
    if (first) focus(first);
    keepInView($('.strands')); // pressed below the board on a phone, the board comes back into view (m3 note 4)
  }

  function stopChoosing() {
    choosing = false;
    focusStrand = null;
    drawSide();
    drawOverlay();
    say('No twist made.');
    focus(twistButton);
  }

  /** "Push a strand" (AC-29): number the strands; the first pick limits the second to strands on a region with it. */
  function startPushing() {
    if (mode !== 'play' || game.solved || faulted || size(game.diagram) > CAP - 2) return;
    stopLooking();
    closeTools();
    pushing = { first: null, second: null, regions: null };
    focusRegion = null;
    drawBoard();
    if (faulted) return showFault();
    drawSide();
    say(PICK_FIRST);
    const first = pushListEl.querySelector<HTMLButtonElement>('button');
    if (first) focus(first);
    keepInView($('.push')); // as for Add a twist (m3 note 4)
  }

  function stopPushing() {
    closeTools();
    drawBoard();
    drawSide();
    say('No push made.');
    focus(pushButton.disabled ? statusEl : pushButton);
  }

  /** A strand picked for a push, by its button or by a tap. */
  function pickForPush(dart: number) {
    if (!pushing || picker || pushing.regions) return;
    const d = game.diagram;
    const s = strandOf(d.theta, dart);
    if (pushing.first === null) {
      pushing.first = s;
      focusStrand = null;
      drawBoard();
      drawSide();
      say(`Strand ${strandNumber(s)} picked. Now pick a strand on a region with it.`);
      const first = pushListEl.querySelector<HTMLButtonElement>('button');
      if (first) focus(first);
      return;
    }
    const first = pushing.first;
    if (s === first) return say(`That is strand ${strandNumber(s)} again. Pick a second strand, on a region with it.`);
    if (!partners(d, first).includes(s)) {
      return say(`Strand ${strandNumber(s)} is not on a region with strand ${strandNumber(first)}. Pick another.`);
    }
    const regions = sharedRegions(d, first, s);
    if (regions.length === 1) return openPushPicker(first, s, regions[0]);
    pushing.second = s;
    pushing.regions = regions;
    focusStrand = null;
    drawBoard();
    drawSide();
    say(PICK_REGION);
    focus(pushListEl.querySelector('button') as HTMLButtonElement);
  }

  function pickRegion(option: RegionOption) {
    if (!pushing || pushing.first === null || pushing.second === null) return;
    focusOption = null;
    openPushPicker(pushing.first, pushing.second, option.region);
  }

  // ------------------------------------------------------------------------------------------- hints

  /** Hint (AC-31 to AC-34): the next move of the way found, or a search for one in the worker. */
  function hint() {
    if (mode !== 'play' || game.solved || faulted || looking) return;
    closeTools();
    drawBoard(); // the board as it is with no tool open: the lit tints back, no picked strand (R3.1-2)
    if (faulted) return showFault(); // that drawing failed: the fault box, and no hint shown or counted (R3.2-1, R3.3-1)
    const next = plan.find((e) => sameDiagram(e.diagram, game.diagram));
    if (next) return showHint(next.token);
    const asked = hinter.ask({ start: game.start, tokens: game.tokens, limit: hintLimit });
    looking = asked;
    drawBoard();
    drawSide();
    say(LOOKING);
    void asked.answer.then((h) => {
      if (looking !== asked) return; // cancelled by a move, Undo or Start again: dropped
      looking = null;
      if (!h) {
        drawSide();
        return say('The search for a hint failed. Try again.');
      }
      if (h.way) {
        plan = [];
        let d = game.line[game.moves - h.back].diagram;
        for (const token of h.way) {
          plan.push({ diagram: d, token });
          d = after(d, token);
        }
      }
      if (h.back === 0 && h.way) return showHint(h.way[0]);
      noWay = h.way ? h.back : 0; // with no way from any earlier position either (only a very small limit), no offer
      // and the hint count is not raised: no move was shown
      drawSide();
      say($('.no-way-text').textContent as string);
      const back = $<HTMLButtonElement>('[data-action="go-back"]');
      focus(back.hidden ? statusEl : back);
    });
  }

  /** Shows a hint's move: its region outlined, or its strand with the choice preselected, and says it in words. */
  function showHint(token: string) {
    hints++;
    keep();
    count('hint', { hints });
    if (token[0] === 't') {
      const dart = parseInt(token.slice(1, token.indexOf('.')), 36);
      const s = numbered.find((x) => x.dart === dart) as NumberedStrand;
      openPicker(dart, s.segment, false, token);
      const c = (picker as Extract<Picker, { kind: 'twist' }>).choices.find((x) => x.token === token) as TwistChoice;
      say(`Hint: twist strand ${s.number}, ${lower(c.name)}.`);
    } else if (token[0] === 'k') {
      const p = pushOfToken(game.diagram, token) as { region: PushRegion };
      const { theta } = game.diagram;
      openPushPicker(strandOf(theta, p.region.first), strandOf(theta, p.region.second), p.region, token);
      const c = (picker as Extract<Picker, { kind: 'push' }>).choices.find((x) => x.token === token) as PushChoice;
      say(`Hint: push ${lower(c.name)}.`);
    } else {
      const r = lit.find((x) => x.move.token === token) as LitRegion;
      hintRegion = r.region;
      drawSide();
      drawOverlay();
      say(`Hint: ${lower(r.name)}.`);
      focus(listEl.querySelector<HTMLButtonElement>(`[data-token="${token}"]`) as HTMLButtonElement);
    }
  }

  /** AC-33: back to the newest earlier position from which a way was found. */
  function goBack() {
    if (noWay === null || noWay < 1) return;
    stopLooking();
    const n = noWay;
    for (let i = 0; i < n; i++) game.undo();
    confirmRestart = false;
    closeTools();
    setMark(null);
    draw(true);
    say(`Went back ${plural(n, 'move')}: ${facts(game.current)}. Press Hint for the next move.`);
    keep();
    focus(hintButton.disabled ? statusEl : hintButton);
    keepInView();
  }

  // ------------------------------------------------------------------------------------------- actions

  function afterMove(text: string) {
    confirmRestart = false;
    closeTools();
    focusRegion = null;
    $('.copy-fallback').hidden = true;
    setMark(game.current);
    draw(true);
    say(text);
    keep();
    const first = listEl.querySelector('button') as HTMLButtonElement | null;
    if (faulted) focus($<HTMLButtonElement>('.fault [data-action="undo"]'));
    else if (first && !$('.moves').hidden) focus(first);
    // Manager's launch note (D-78): the winning move's focus goes to the winning panel's title, which is in view with
    // the count and the outline (AC-23); the status line, below the panel, fell under a phone's screen. The status line
    // still says the move (a live region), and Tab goes on to "Copy replay link".
    else if (game.solved) focus(winTitle);
    else focus(statusEl);
    keepInView(game.solved ? $('.win') : null);
  }

  function play(token: string) {
    if (mode !== 'play' || game.solved) return;
    stopLooking();
    const r0 = lit.find((x) => x.move.token === token);
    const hadTwist = game.line.some((p) => p.move?.kind === 'R1+');
    const r = game.play(token);
    /* c8 ignore next */
    if (!r.ok) return say(r.error.message);
    const name = r0 ? `${DONE[r.move.kind]} ${r0.number}` : DONE[r.move.kind];
    const n = size(game.diagram);
    const verb = `${name}: ${facts(game.current)}.`;
    if (r.move.kind === 'R1+' && !hadTwist && !twisted.has(game)) {
      twisted.add(game);
      count('first_twist');
    }
    afterMove(n === 0 ? `${verb} ${warm() ? UNTIED_WARM : UNTIED}` : r.message ? `${verb} ${r.message}` : verb);
    const f = finished();
    if (f) {
      count(f.puzzle === 'warmup' ? 'warmup_solve' : 'solve', { moves: f.moves, peak: f.peak, hints: f.hints });
      for (const listener of winListeners) {
        try {
          listener(f);
        } catch {
          // the game is finished and kept whatever the listener does
        }
      }
    }
  }

  function undo(from: HTMLButtonElement | null) {
    if (mode !== 'play') return; // a replay steps back with Back (R2.1-1)
    const undone = game.current.move;
    if (!undone || !game.undo()) return;
    stopLooking();
    confirmRestart = false;
    closeTools();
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
    stopLooking();
    confirmRestart = false;
    closeTools();
    game.restart();
    twisted.delete(game); // a new attempt: its first twist is counted again (AC-43)
    hints = 0; // AC-34: Start again resets the hint count, and the kept game is removed (R2.1-3)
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
    if (pushing) {
      if (picker) return;
      if (pushing.regions) {
        // a tap inside an offered region picks it; a tap in none of the drawing's inner regions is the outside
        const inner = faces(drawn.diagram.theta).filter((f) => !f.includes(drawn.diagram.outer as number));
        const at = inner.find((f) => inside(p, tintPolygon(drawn, board, f)));
        const o = options.find((x) => (at ? !x.region.outer && x.region.face[0] === at[0] : x.region.outer));
        return o ? pickRegion(o) : say(PICK_REGION);
      }
      const t = tapAt(drawn, board, [], p);
      if (t.kind === 'strand') pickForPush(t.dart);
      return;
    }
    const t = tapAt(drawn, board, lit, p);
    if (t.kind === 'region') return play(t.lit.move.token);
    if (t.kind === 'strand') {
      if (size(drawn.diagram) >= CAP) {
        hideSheet();
        drawBoard();
        say(FULL);
        return;
      }
      stopLooking();
      closeTools();
      openPicker(t.dart, t.segment, false);
    }
  }

  // ------------------------------------------------------------------------------------------- the replay, the warm-up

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

  /**
   * A page that shows anything but the warm-up has gone on from it: a finished warm-up's kept line is removed, as the
   * privacy note says (R3.1-1, D-47, D-61). An unfinished one is kept.
   */
  function wentOn() {
    if (win.location.hash !== '#w' && load(store, 'warmup')?.game.solved) forget(store, 'warmup');
  }

  function openFromHash(first = false) {
    stopTimer();
    stopLooking();
    const hash = win.location.hash;
    const damagedEl = $('.damaged');
    closeTools();
    confirmRestart = false;
    // A page that opens anywhere but the warm-up has gone on from it, whatever way the player left it (a link to another
    // page, an edited address, a closed tab). Leaving it within the page is handled below (R3.1-1, D-47).
    if (first) wentOn();
    if (hash === '#w') {
      // the warm-up (AC-35), with its own kept line
      damagedEl.hidden = true;
      if (mode === 'play' && warm() && !first) return;
      mode = 'play';
      restore('warmup');
      step = 0;
      setMark(null);
      draw();
      say(game.moves ? `Your warm-up is back: ${facts(game.current)}.` : `${WARM_NOTE} ${crossings(size(WARM_UP))}: tap a lit region.`);
      if (!first) showTop(); // opened from the link below the fold on a phone (m3 note 1)
      return;
    }
    const r = readReplay(hash);
    // Every way out of a finished warm-up (Back, an edited address, a replay or a damaged link) removes its kept line,
    // as "Now the real one" does: the privacy note says it goes when the player goes on (R3.1-1)
    if (mode === 'play' && warm() && game.solved) forget(store, 'warmup');
    if (r === null) {
      damagedEl.hidden = true;
      if (mode === 'replay' || warm()) {
        // the replay's or the warm-up's address is gone (Back, or an edited address): the puzzle again, as it was
        // kept (R1.1-1, AC-27)
        mode = 'play';
        restore();
        step = 0;
        setMark(null);
        draw();
        say(GOAL);
      } else if (first) {
        draw();
        if (game.moves) say(`Your game is back: ${facts(game.current)}.`);
      }
      return;
    }
    if (r === 'damaged') {
      if (mode === 'replay' || warm()) restore();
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
    count('replay_open', { moves: game.moves });
  }

  function dropHash() {
    const { pathname, search } = win.location;
    win.history.replaceState(null, '', `${pathname}${search}`);
  }

  /** "Now the real one" or "Back to the real puzzle": leave the warm-up for Goeritz's loop and its kept game. */
  function toRealOne() {
    stopLooking();
    if (warm() && game.solved) forget(store, 'warmup'); // done: the next warm-up starts fresh
    dropHash();
    closeTools();
    confirmRestart = false;
    mode = 'play';
    restore();
    setMark(null);
    draw();
    say(game.moves ? `Your game is back: ${facts(game.current)}.` : `${GOAL} ${FIRST_MOVE}`);
    focus(statusEl);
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
    else if (pushing) stopPushing();
    else if (choosing) stopChoosing();
    else if (watchAsk) {
      watchAsk = false;
      drawSide();
      focus($<HTMLButtonElement>('[data-action="watch"]'));
    } else if (confirmRestart) {
      confirmRestart = false;
      drawSide();
    }
  });
  win.addEventListener('hashchange', () => openFromHash());
  // Back or Forward can show this page again from the browser's back/forward cache: then no script starts and no
  // hashchange fires, only pageshow, with persisted. The warm-up may have been finished on a later page of this tab
  // (R3.1-1, round 3; D-61).
  win.addEventListener('pageshow', (e) => {
    if (e.persisted) wentOn();
  });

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
      if (button.classList.contains('push-pick')) return pickForPush(Number(button.dataset.dart));
      if (button.classList.contains('region-pick')) return pickRegion(options[Number(button.dataset.option)]);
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
        case 'push':
          return startPushing();
        case 'push-cancel':
          return stopPushing();
        case 'cancel':
          return cancelPicker();
        case 'hint':
          return hint();
        case 'go-back':
          return goBack();
        case 'real':
          return toRealOne();
        case 'watch':
          stopLooking(); // a hint's answer must not open its picker under the question (R3.1-3)
          closeTools();
          drawBoard();
          watchAsk = true;
          drawSide();
          say(WATCH_ASK);
          return focus($<HTMLButtonElement>('[data-action="watch-yes"]'));
        case 'watch-no':
          watchAsk = false;
          drawSide();
          say('');
          return focus($<HTMLButtonElement>('[data-action="watch"]'));
        case 'watch-yes':
          watchAsk = false;
          win.history.pushState(null, '', `#r=1:${WAY}`);
          openFromHash();
          focus($<HTMLButtonElement>('[data-action="next"]'));
          return keepInView($('.replay')); // the board, then the replay's controls when they fit (m3 note 1)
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
    } else if (b.classList.contains('strand-pick') || b.classList.contains('push-pick')) {
      const d = Number(b.dataset.dart);
      const next = on ? d : focusStrand === d ? null : focusStrand;
      if (next !== focusStrand) {
        focusStrand = next;
        drawOverlay();
      }
    } else if (b.classList.contains('region-pick')) {
      const o = options[Number(b.dataset.option)] ?? null;
      const next = on ? o : focusOption === o ? null : focusOption;
      if (next !== focusOption) {
        focusOption = next;
        drawOverlay();
      }
    } else if (b.classList.contains('choice') && picker) {
      const c = (picker.choices as (TwistChoice | PushChoice)[]).find((x) => x.token === b.dataset.token);
      if (on && c) focusChoice = { region: c.region, wraps: 'wraps' in c ? c.wraps : [] };
      else if (!on) focusChoice = null;
      drawOverlay();
    }
  };
  // The keyboard's focus keeps its outline while the pointer rests: a mouseover counts only after the mouse has moved
  // since the last key (new buttons drawn under a resting pointer get a mouseover too; acceptance m2, note 6).
  let lastWasKey = false;
  root.addEventListener('keydown', () => (lastWasKey = true), true);
  root.addEventListener('mousemove', () => (lastWasKey = false));
  root.addEventListener('pointerdown', () => (lastWasKey = false), true);
  root.addEventListener('focusin', (e) => hover(e, true));
  root.addEventListener('focusout', (e) => hover(e, false));
  root.addEventListener('mouseover', (e) => {
    if (!lastWasKey) hover(e, true);
  });
  root.addEventListener('mouseout', (e) => {
    if (!lastWasKey) hover(e, false);
  });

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
    get hints() {
      return hints;
    },
    finished,
    onWin: (listener) => void winListeners.push(listener),
    onDraw: (listener) => {
      drawListeners.push(listener);
      listener();
    },
    tap,
    boardSize: () => board.size,
    board: () => board,
  };
}
