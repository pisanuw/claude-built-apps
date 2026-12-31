// The page: the play screen, "How it works" and "not found" (SPEC.md, section 4).
import { cardLink, encodeCard, readCard, type Card } from '../core/card';
import { HOLES, OPENING_HOLE, type Hole } from '../core/course';
import { Game, type Change, type PressOutcome } from '../core/game';
import type { Random } from '../core/numbers';
import { countFailing, idleComparators, maskToBits, trace } from '../core/network';
import { ProgressStore, STORAGE_KEY, decodeProgress, type Progress, type StorageLike } from '../core/progress';
import { scorecard } from '../core/scorecard';
import {
  COPY_BY_HAND,
  COPY_LINK,
  IDLE_NOTE,
  INSTRUCTION,
  INVALID_CARD,
  INVALID_CARD_NOTE,
  LINK_COPIED,
  LIST_EMPTY,
  LIST_HEADING,
  NO_HOLE_SOLVED,
  PLAY_THE_COURSE,
  RESET_BUTTON,
  RESET_QUESTION,
  SCORECARD_TABLE,
  SHARE_NEEDS_SOLVE,
  STORAGE_BLOCKED,
  STORAGE_UNREADABLE,
  THEIR_CARD,
  THEIR_CARD_NOTE,
  THEIR_SCORES_TABLE,
  THEIR_NETWORKS,
  announcement,
  chosenHint,
  comparatorRow,
  failingLine,
  numbersMessage,
  parMessage,
  proofMessage,
  removeLabel,
  shareText,
  showNetworkLabel,
  solvedMessage,
  sortedLine,
  theirNetwork,
  theirNetworkBox,
  totalsLine,
  traceMessage,
  type NetworkChange,
} from '../core/words';
import { boardHeight, contentWidth, drawBoard, inputValues, wireAtY, wireY } from './board';
import { h, s } from './dom';
import { afterContentLoaded, sendEvent } from './events';
import { report, showFailure } from './failure';
import { renderHow } from './how';
import { addPlan, animateBoard, replayPlan, type MotionPlan } from './motion';
import { attachPress, createPressHandler } from './press';
import { holeHash, parseRoute } from './route';

export interface AppOptions {
  /** Where the page is drawn (index.html's `<main id="app">`). */
  readonly root: HTMLElement;
  /** The page's window; tests pass jsdom's. */
  readonly win?: Window;
  /** The source of the real numbers (AC-19); tests pass a seeded one. */
  readonly random?: Random;
  /** Where progress is kept (AC-26); read at each access, since reading `localStorage` itself can throw (AC-27). */
  readonly storage?: () => StorageLike;
  /** Runs work after `DOMContentLoaded` (AC-33); tests pass their own gate. */
  readonly afterLoad?: (work: () => void) => void;
}

/** One row of the comparator list (AC-23), kept and reused by its position. */
interface ListRow {
  readonly li: HTMLLIElement;
  readonly text: HTMLSpanElement;
  readonly note: HTMLSpanElement;
  readonly remove: HTMLButtonElement;
}

/** One row of the scorecard (AC-25). */
interface ScoreCells {
  readonly best: HTMLTableCellElement;
  readonly over: HTMLTableCellElement;
}

interface PlayView {
  readonly el: HTMLElement;
  readonly storageNote: HTMLParagraphElement;
  readonly holeButtons: HTMLButtonElement[];
  readonly title: HTMLHeadingElement;
  readonly undo: HTMLButtonElement;
  readonly clear: HTMLButtonElement;
  readonly replay: HTMLButtonElement;
  readonly strokes: HTMLElement;
  readonly par: HTMLElement;
  readonly failing: HTMLElement;
  readonly board: HTMLDivElement;
  readonly wireButtons: HTMLDivElement;
  /** The traced input's value on each wire, beside its button in the sticky column (one per wire). */
  inputDigits: HTMLSpanElement[];
  readonly svg: SVGSVGElement;
  readonly hint: HTMLParagraphElement;
  readonly notice: HTMLParagraphElement;
  /** The status panel. Its parts are built once, so a focused "Another list" or "Next hole" survives a draw (R2.1-1). */
  readonly status: HTMLDivElement;
  readonly traceMsg: HTMLParagraphElement;
  readonly solvedParts: readonly HTMLElement[];
  readonly solvedMsg: HTMLParagraphElement;
  readonly numbersMsg: HTMLParagraphElement;
  readonly proofMsg: HTMLParagraphElement;
  readonly parText: Text;
  readonly actions: HTMLDivElement;
  readonly next: HTMLButtonElement;
  /** The one polite live region (AC-22). It is in the page from the first draw, empty until a change. */
  readonly live: HTMLDivElement;
  /** The comparator list (AC-23, AC-24). */
  readonly listHeading: HTMLHeadingElement;
  readonly listEmpty: HTMLParagraphElement;
  readonly list: HTMLOListElement;
  readonly rows: ListRow[];
  /** The scorecard (AC-25) and "Reset all progress" (AC-28). */
  readonly scorecard: HTMLElement;
  readonly scoreCells: readonly ScoreCells[];
  readonly totals: HTMLParagraphElement;
  readonly resetButton: HTMLButtonElement;
  readonly question: HTMLDivElement;
  readonly questionText: HTMLParagraphElement;
  /** "Copy link" (AC-29, AC-30), its note with no solved hole, what it says, and the field shown when the clipboard refuses. */
  readonly copyButton: HTMLButtonElement;
  readonly shareNote: HTMLSpanElement;
  readonly copyStatus: HTMLParagraphElement;
  readonly copyFallback: HTMLDivElement;
  readonly copyField: HTMLInputElement;
  /** The card's data when "Copy link" was last pressed: a change of the bests takes away what it said. */
  sharedData: string | null;
  /** Whether the text in the field has been copied by hand once (one `card_copied` for each text shown). */
  copiedByHand: boolean;
  wires: number;
  /** The hole and network length the box was last scrolled for (R1.1-1). */
  scrolledFor: string;
  /** Which part the status panel shows. */
  statusMode: 'trace' | 'solved' | '';
  /** The box's width when the board was last drawn: a resize that keeps it draws nothing (R2.1-2). */
  drawnWidth: number;
  /** Whether the box sat at its end when last drawn or scrolled (R2.1-2). */
  atEnd: boolean;
}

export interface App {
  readonly game: Game;
  /** Draws the screen for the current address. */
  render(): void;
  /** Stops listening to the window and the document (tests mount many pages in one window). */
  destroy(): void;
}

const isAtEnd = (b: HTMLElement) => b.scrollLeft + b.clientWidth >= b.scrollWidth - 1;

/**
 * R3.1-1, R3.2-1, R3.F1-1, R3.F2-1: a press of a pointer on a "Remove" this
 * soon (in event time) after a press that removed a comparator, on the same
 * row or at the same point on the screen, is the second half of a double-click
 * or a double tap, and takes nothing. A press on another row at another point
 * is taken.
 */
export const DOUBLE_PRESS_MS = 500;

/**
 * R3.F1-1: two pointer presses are at the same point when they are this close
 * on the screen, in CSS px each way, and the page has not scrolled between them
 * except by the removal itself. For a mouse the browser must also count the
 * press as the second click of a double-click (`detail` 2 or more, R3.F2-1).
 * The trade-off for touch and pen (R3.F2-2, D-40): two "Remove" buttons are
 * only about 10.6 px apart, so two quick taps on adjacent rows near their
 * shared edge count as one point, and only the first is taken. A tighter rule
 * (the first button's box) gave double removals back, because a tap's click
 * point is moved into the nearest button by touch adjustment (R3.F3-1).
 */
export const SAME_POINT_PX = 20;

/** A new epoch for the stored value (D-39): unique enough to tell one Reset from the next. */
const newEpoch = () => `${Date.now().toString(36)}-${Math.floor(Math.random() * 2 ** 32).toString(36)}`;

/** What the live region says when another tab has reset all progress (R3.1-2). */
export const RESET_ELSEWHERE = 'All progress was reset in another tab.';

export function mountApp({ root, win = window, random = Math.random, storage = () => win.localStorage, afterLoad = afterContentLoaded }: AppOptions): App {
  const doc = root.ownerDocument;
  const game = new Game(random);
  const store = new ProgressStore(storage);
  // AC-26, AC-27: put saved progress back, or start fresh and say why.
  const loadedText = store.read();
  const loaded = decodeProgress(loadedText);
  let unreadable = loaded.kind === 'unreadable';
  if (loaded.kind === 'ok') game.restore(loaded.progress);
  // R3.1-2: the stored text this tab last read or wrote, and the epoch of that value. Another text found
  // in the store means another tab saved; no text, or another epoch, where this tab knew one means
  // progress was reset in another tab since (D-39).
  let knownText = loadedText;
  let knownEpoch = loaded.kind === 'ok' ? (loaded.progress.epoch ?? null) : null;
  /** True while this tab draws what another tab did: that draw saves nothing. */
  let quiet = false;
  let view: PlayView | null = null;
  let hover: number | null = null;
  let lastSaid = '';
  /** What another tab had stored, as the last save of this tab found it (null: nothing new); read for the events (D-48). */
  let lastTheirs: Progress | null = null;
  /** The card on the screen, and the data it was drawn from: a draw of the same card keeps it as it is (AC-31). */
  let cardShown: { readonly data: string; readonly el: HTMLElement } | null = null;
  /**
   * Whether this tab has just learnt of a Reset in another tab: the play screen's notice line says so until
   * the next action, as the live region does once (acceptance/m3.md, suggestion 15; D-53).
   */
  let heardReset = false;
  /** The row, the screen point, the page's scroll and the event time of the last "Remove" a pointer pressed that was taken (R3.1-1, R3.2-1, R3.F1-1). */
  let lastPointerRemove = { index: -1, x: NaN, y: NaN, scrollY: NaN, time: -Infinity };
  /**
   * The pointer type of the last `pointerdown` on a "Remove" (R3.F3-2): a `click` carries none in Firefox
   * before 129 and Safari before 18.2, where `pointerdown` does.
   */
  let removeDownType = '';

  const go = (hash: string) => {
    if (win.location.hash === hash) render();
    else win.location.hash = hash;
  };

  const reducedMotion = () => win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  /** Forgets all progress in this tab: "Reset", here or in another tab. */
  const forgetAll = () => {
    game.reset();
    unreadable = false;
    hover = null;
    lastPointerRemove = { index: -1, x: NaN, y: NaN, scrollY: NaN, time: -Infinity };
    if (view) {
      // R3.2-4: a Reset heard from another tab while this tab's question has the focus: the focus goes
      // to the hole's title, as after "Reset" itself, never to the page.
      const inQuestion = !view.question.hidden && view.question.contains(doc.activeElement);
      view.question.hidden = true;
      if (inQuestion) view.title.focus();
    }
  };

  /**
   * R3.1-2: takes in what other tabs saved since this tab last read or wrote the store. Their bests are
   * kept when shorter, and their networks are taken for every hole but `changed` (the hole this tab has
   * just changed). Returns false when progress was reset in another tab since: this tab is then reset
   * too, takes only what was saved after that Reset, and its own change is dropped.
   */
  const sync = (changed: number | null, text: string | null): boolean => {
    if (text === knownText) return true;
    const other = decodeProgress(text);
    const theirs = other.kind === 'ok' ? other.progress : null;
    const resetSince = knownText !== null && (text === null || (theirs !== null && knownEpoch !== null && (theirs.epoch ?? null) !== knownEpoch));
    knownText = text;
    lastTheirs = theirs;
    if (resetSince) {
      forgetAll();
      knownEpoch = null;
      changed = null;
    }
    if (theirs) {
      game.adoptBests(theirs);
      game.adoptNetworks(theirs, changed);
      knownEpoch = theirs.epoch ?? knownEpoch;
    }
    return !resetSince;
  };

  /**
   * Keeps the progress after a change (AC-26); a store that throws is caught and said (AC-27). The store
   * is read first (R3.1-2), so a tab never writes away a best, a network or a Reset made in another tab.
   * `changed` is the hole whose network this tab has just changed, or null for a change of hole alone,
   * which is saved only once there is progress to keep (R3.1-7). Returns false when a Reset elsewhere
   * dropped the change.
   */
  const persist = (changed: number | null): boolean => {
    const text = store.read();
    if (!store.readFailing && !sync(changed, text)) return false;
    if (quiet || (changed === null && !game.hasProgress)) return true;
    const epoch = knownEpoch ?? newEpoch();
    const written = store.save({ ...game.snapshot(), epoch });
    if (written !== null) {
      knownText = written;
      knownEpoch = epoch;
    }
    return true;
  };

  /**
   * After a change to the current hole: save it, or, when a Reset in another tab dropped it, say so.
   * `before` is the hole's best (its strokes) before the change, for the events (D-48).
   */
  const keep = (before: number | null): boolean => {
    const hole = game.hole;
    lastTheirs = null;
    if (persist(hole.number)) {
      reportBest(hole, before);
      return true;
    }
    heardReset = true;
    drawQuietly();
    say(RESET_ELSEWHERE);
    // R3.2-4: the change was dropped and the hole emptied; the focus goes to the hole's title, which names
    // the hole now shown (as after "Reset"), not to a control the draw disabled.
    view?.title.focus();
    return false;
  };

  const bestStrokes = (): number | null => game.best(game.hole.number)?.length ?? null;

  /**
   * S3-2, D-48: `hole_solved` the first time a hole has a best on this device, and `hole_par` the first time
   * its best reaches par, however it got there (an add, a Remove, an Undo). Never at load, when a network
   * returns to a best already kept, or a second time (until "Reset all progress"). A best another tab had
   * stored counts as kept, even when this tab had not heard of it yet.
   */
  const reportBest = (hole: Hole, before: number | null) => {
    const theirs = lastTheirs?.holes[hole.number - 1]?.best?.length ?? null;
    const was = before === null ? theirs : theirs === null ? before : Math.min(before, theirs);
    const now = game.best(hole.number)?.length ?? null;
    if (now === null) return;
    if (was === null) sendEvent(win, { name: 'hole_solved', props: { wires: hole.wires } });
    if (now === hole.par && (was === null || was > hole.par)) sendEvent(win, { name: 'hole_par', props: { wires: hole.wires } });
  };

  /** Draws what another tab did; nothing is saved by that draw, so tabs never answer each other. */
  function drawQuietly(): void {
    quiet = true;
    try {
      render();
    } finally {
      quiet = false;
    }
  }

  /** Says text in the live region, once; the same words twice in a row are told apart by a trailing space. */
  const say = (text: string) => {
    if (!view) return;
    const next = text === lastSaid.trimEnd() && !lastSaid.endsWith('\u00a0') ? `${text}\u00a0` : text;
    lastSaid = next;
    view.live.textContent = next;
  };

  const sayChange = (change: NetworkChange) => {
    const hole = game.hole;
    const n = hole.wires;
    say(announcement(change, { failing: countFailing(game.network, n), total: 1 << n, strokes: game.network.length, par: hole.par }));
  };

  const undoneChange = (c: Change): NetworkChange =>
    c.kind === 'add' ? { kind: 'removed' } : c.kind === 'clear' ? { kind: 'restored' } : { kind: 'put-back', a: c.comparator[0], b: c.comparator[1] };

  // ---- actions: each one changes the game, saves, draws, then says what changed, then starts any movement ----
  const afterPress = (o: PressOutcome, before: number | null) => {
    if (o.kind === 'added' && !keep(before)) return;
    render();
    if (o.kind === 'added') {
      sayChange({ kind: 'added', a: o.comparator[0], b: o.comparator[1] });
      // An add that sorts the hole runs its real numbers (AC-19); any other add moves only its step (AC-18).
      animate(o.solved ? replayPlan(game.network.length) : addPlan(game.network.length));
    } else if (o.kind === 'blocked' && game.notice) {
      say(game.notice);
    }
  };
  const pressWire = (wire: number) => {
    heardReset = false;
    const before = bestStrokes();
    afterPress(game.press(wire), before);
  };
  const undo = () => {
    heardReset = false;
    const before = bestStrokes();
    const undone = game.undo();
    if (undone && !keep(before)) return;
    render();
    if (undone) sayChange(undoneChange(undone));
  };
  const clear = () => {
    heardReset = false;
    const before = bestStrokes();
    const cleared = game.clear();
    if (cleared && !keep(before)) return;
    render();
    if (cleared) sayChange({ kind: 'cleared' });
  };
  /**
   * AC-23: "Remove" re-checks at once; the focus goes to the list's heading, never to another "Remove" or to "Undo".
   * From a pointer the page does not jump to the heading (R3.1-5); from the keyboard it scrolls there, so the focus is seen.
   */
  const removeAt = (index: number, fromPointer: boolean) => {
    // R3.1-5: the focus moves before the draw, so a draw that takes out the focused row (the last one)
    // never hands the focus on itself, which would scroll the page to the heading after a pointer press.
    view?.listHeading.focus({ preventScroll: fromPointer });
    heardReset = false;
    const before = bestStrokes();
    const removed = game.remove(index);
    if (!removed || keep(before)) {
      render();
      if (removed) sayChange({ kind: 'removed' });
    }
  };
  const pressRemove = (index: number, e: MouseEvent) => {
    // A keyboard press has detail 0; a mouse click or a tap, 1 or more.
    const fromPointer = e.detail > 0;
    if (fromPointer) {
      // A double press lands at one point: on the same row, which rows reused by position fill with the
      // next comparator, or on whichever row the removal moved under the pointer (the page clamped at its
      // bottom, moved to the heading, or got shorter above the list), the page not scrolled since (R3.F1-1).
      // A press on another row at another point, or after a scroll, is a choice, and is taken (R3.2-1).
      // A mouse says which press is a double-click's second: the operating system counts it in `detail`.
      // So a quick single click on a row the page moved under the pointer is taken (R3.F2-1). Touch and pen
      // keep the point alone: a tap's detail is not counted alike everywhere. The type is the click's own,
      // or else that of the pointerdown before it (R3.F3-2); with neither, the point alone.
      const pointerType = (e as Partial<PointerEvent>).pointerType || removeDownType;
      const last = lastPointerRemove;
      const samePoint =
        Math.abs(e.clientX - last.x) <= SAME_POINT_PX &&
        Math.abs(e.clientY - last.y) <= SAME_POINT_PX &&
        win.scrollY === last.scrollY &&
        (pointerType !== 'mouse' || e.detail >= 2);
      if (e.timeStamp - last.time < DOUBLE_PRESS_MS && (index === last.index || samePoint)) {
        // The press focused this "Remove"; the focus goes to the list's heading, as after any "Remove" (AC-23).
        view?.listHeading.focus({ preventScroll: true });
        return;
      }
      removeAt(index, true);
      // Where the page settled after the removal (reading it lays the page out, so a clamp is counted).
      lastPointerRemove = { index, x: e.clientX, y: e.clientY, scrollY: win.scrollY, time: e.timeStamp };
      return;
    }
    removeAt(index, false);
  };
  const replay = () => {
    drawCurrentBoard();
    animate(replayPlan(game.network.length));
  };
  const anotherList = () => {
    game.anotherList();
    render();
    animate(replayPlan(game.network.length));
  };
  /** AC-28: "Reset" removes the stored value, empties every hole and the card, and opens the opening hole. */
  const resetAll = () => {
    if (!view) return;
    forgetAll();
    heardReset = false;
    store.remove();
    knownText = null;
    knownEpoch = null;
    // Draw the opening hole now; the address follows. Nothing is saved until the next change,
    // so the stored value stays removed (the hole is already the current one when the address changes).
    renderPlay();
    say('All progress reset.');
    const target = holeHash(OPENING_HOLE);
    if (win.location.hash !== target) win.location.hash = target;
    view.title.focus();
  };

  /** The app's address, with no query and no hash: the start of a card link (AC-29). */
  const appAddress = () => `${win.location.origin}${win.location.pathname}`;

  /**
   * AC-29, AC-30: "Copy link". The card is built from a fresh read of the store, not from this tab's memory,
   * so a tab that missed a Reset (or a better best) in another tab shares what is kept (review-m3-r2.md).
   */
  const copyLink = () => {
    if (!view) return;
    const text = store.read();
    if (!store.readFailing && text !== knownText) {
      const kept = sync(null, text);
      if (!kept) heardReset = true;
      drawQuietly();
      if (!kept) {
        say(RESET_ELSEWHERE);
        return;
      }
    }
    const data = encodeCard((hole) => game.best(hole));
    if (data === null) return;
    const card = scorecard((hole) => game.best(hole));
    const message = `${shareText(card.solved, HOLES.length, card.over)} ${cardLink(appAddress(), data)}`;
    const v = view;
    v.sharedData = data;
    v.copyStatus.hidden = true;
    v.copyFallback.hidden = true;
    const copied = () => {
      if (v.sharedData !== data) return;
      v.copyStatus.textContent = LINK_COPIED;
      v.copyStatus.hidden = false;
      say(LINK_COPIED);
      sendEvent(win, { name: 'card_copied', props: { holes: card.solved } });
    };
    // The clipboard refused (or there is none): the same text in a read-only field, selected, to copy by hand.
    const byHand = () => {
      if (v.sharedData !== data) return;
      v.copyField.value = message;
      v.copiedByHand = false;
      v.copyFallback.hidden = false;
      v.copyField.focus();
      v.copyField.select();
    };
    const clipboard = win.navigator.clipboard as Clipboard | undefined;
    if (typeof clipboard?.writeText !== 'function') {
      byHand();
      return;
    }
    let pending: Promise<void>;
    try {
      pending = clipboard.writeText(message);
    } catch {
      byHand();
      return;
    }
    pending.then(copied, byHand);
  };

  function animate(plan: MotionPlan): void {
    if (!view || reducedMotion()) return;
    animateBoard(view.svg, plan);
  }

  // ---- the play screen, built once and updated on each render ----
  function buildPlay(): PlayView {
    const holeButtons = HOLES.map((hole) => {
      const b = h(
        'button',
        { type: 'button', class: 'hole-button' },
        h('span', { class: 'hole-number' }, String(hole.number)),
        // A space between the two lines, not drawn in the flex column, so the visible text reads "1 2 wires",
        // which the name "Hole 1, 2 wires" contains (axe, label-content-name-mismatch; WCAG 2.5.3).
        ' ',
        h('span', { class: 'hole-wires' }, `${hole.wires} wires`),
        h('span', { class: 'hole-tick', 'aria-hidden': 'true' }, ''),
      );
      b.addEventListener('click', () => go(holeHash(hole.number)));
      return b;
    });
    const storageNote = h('p', { class: 'storage-note' });
    const title = h('h1', { class: 'hole-title', tabindex: '-1' });
    const undoBtn = h('button', { type: 'button', class: 'tool', title: 'Undo (Ctrl+Z)' }, 'Undo');
    const clearBtn = h('button', { type: 'button', class: 'tool' }, 'Clear');
    const replayBtn = h('button', { type: 'button', class: 'tool', title: 'Play the trace again' }, 'Replay');
    undoBtn.addEventListener('click', undo);
    clearBtn.addEventListener('click', clear);
    replayBtn.addEventListener('click', replay);
    const strokes = h('span', { class: 'strokes' });
    const par = h('span', { class: 'par' });
    const failing = h('span', { class: 'failing' });
    const wireButtons = h('div', { class: 'wire-buttons' });
    const svg = s('svg', { class: 'board-drawing', 'aria-hidden': 'true', focusable: 'false' });
    const board = h('div', { class: 'board', tabindex: '0', role: 'group' }, h('div', { class: 'board-inner' }, wireButtons, svg));
    const hint = h('p', { class: 'hint' });
    // The notice is shown here and said by the live region below (R1.1-2).
    const notice = h('p', { class: 'notice' });

    // The status panel's parts, built once (R2.1-1).
    const traceMsg = h('p', { class: 'trace-message' });
    const solvedMsg = h('p', { class: 'solved-message' });
    const numbersMsg = h('p', { class: 'numbers-message' });
    const proofMsg = h('p', { class: 'proof-message' });
    const parText = doc.createTextNode('');
    const parMsg = h('p', { class: 'par-message' }, parText, ' ', h('a', { href: '#/how' }, 'Why 0s and 1s are enough'));
    const another = h('button', { type: 'button' }, 'Another list');
    another.addEventListener('click', anotherList);
    const next = h('button', { type: 'button', class: 'primary' }, 'Next hole');
    next.addEventListener('click', () => {
      go(holeHash(game.hole.number + 1));
      view?.board.focus();
    });
    const actions = h('div', { class: 'actions' }, another, next);
    const status = h('div', { class: 'status' });
    const live = h('div', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });

    // The comparator list (AC-23). Its heading stays when the list is empty (S3-3 (b)).
    const listHeading = h('h2', { id: 'comparators-heading', tabindex: '-1' }, LIST_HEADING);
    const listEmpty = h('p', { class: 'list-empty' }, LIST_EMPTY);
    const list = h('ol', { class: 'comparator-list' });
    const comparators = h('section', { class: 'comparators', 'aria-labelledby': 'comparators-heading' }, listHeading, listEmpty, list);

    // The scorecard (AC-25) and "Reset all progress" (AC-28).
    const scoreCells: ScoreCells[] = [];
    const tbody = h('tbody');
    for (const hole of HOLES) {
      const best = h('td', {});
      const over = h('td', {});
      scoreCells.push({ best, over });
      tbody.append(h('tr', {}, h('th', { scope: 'row' }, String(hole.number)), h('td', {}, String(hole.wires)), h('td', {}, String(hole.par)), best, over));
    }
    const table = h(
      'table',
      { class: 'score-table' },
      h('thead', {}, h('tr', {}, ...['Hole', 'Wires', 'Par', 'Your best', 'Over par'].map((t) => h('th', { scope: 'col' }, t)))),
      tbody,
    );
    const totals = h('p', { class: 'totals' });
    const resetButton = h('button', { type: 'button', class: 'reset-all' }, RESET_BUTTON);
    const questionText = h('p', { id: 'reset-question-text', tabindex: '-1' }, RESET_QUESTION);
    const yes = h('button', { type: 'button', class: 'danger' }, 'Reset');
    const keep = h('button', { type: 'button' }, 'Keep');
    const question = h('div', { class: 'reset-question', role: 'group', 'aria-labelledby': 'reset-question-text' }, questionText, h('div', { class: 'actions' }, yes, keep));
    question.hidden = true;
    // The question takes the focus, not one of its buttons, so a held Enter cannot answer it.
    // "Keep" gives the focus back here; a held Enter's repeats must not open the question again (R3.1-4).
    resetButton.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.repeat) e.preventDefault();
    });
    resetButton.addEventListener('click', () => {
      question.hidden = false;
      questionText.focus();
    });
    keep.addEventListener('click', () => {
      question.hidden = true;
      resetButton.focus();
    });
    yes.addEventListener('click', resetAll);
    // "Copy link" (AC-30): disabled, beside its reason, until a hole is solved.
    const copyButton = h('button', { type: 'button', class: 'copy-link' }, COPY_LINK);
    copyButton.addEventListener('click', copyLink);
    const shareNote = h('span', { class: 'share-note' }, SHARE_NEEDS_SOLVE);
    const copyStatus = h('p', { class: 'copy-status' });
    copyStatus.hidden = true;
    const copyField = h('input', { type: 'text', id: 'share-text', class: 'share-text', readonly: true, spellcheck: 'false' });
    // Copied by hand from the field: the same event as the clipboard's, once for each text shown (AC-33).
    // R4.1-1: the browser copies the selection after this listener returns, so the field, its selection and
    // the focus stay as they are; only "Link copied." is shown beside it. A copy of part of the text is not the link.
    copyField.addEventListener('copy', () => {
      const v = view;
      if (!v || v.sharedData === null || v.copyFallback.hidden) return;
      if (copyField.selectionStart !== 0 || copyField.selectionEnd !== copyField.value.length) return;
      v.copyStatus.textContent = LINK_COPIED;
      v.copyStatus.hidden = false;
      // R4.2-2: said in the live region too, as the clipboard's path does; the field, its selection and the focus stay.
      say(LINK_COPIED);
      if (v.copiedByHand) return;
      v.copiedByHand = true;
      sendEvent(win, { name: 'card_copied', props: { holes: v.sharedData.split('~').length } });
    });
    const copyFallback = h('div', { class: 'copy-fallback' }, h('label', { for: 'share-text' }, COPY_BY_HAND), copyField);
    copyFallback.hidden = true;
    const card = h(
      'section',
      { class: 'scorecard', 'aria-labelledby': 'scorecard-heading' },
      h('h2', { id: 'scorecard-heading' }, 'Scorecard'),
      // CR-5: a box that scrolls is reached by keyboard (the arrow keys then scroll it), with a name and the focus ring.
      h('div', { class: 'table-box', tabindex: '0', role: 'group', 'aria-label': SCORECARD_TABLE }, table),
      totals,
      h('p', { class: 'share-row' }, copyButton, shareNote),
      copyStatus,
      copyFallback,
      h('p', { class: 'reset-row' }, resetButton),
      question,
    );

    const el = h(
      'section',
      { class: 'play' },
      h('nav', { class: 'holes', 'aria-label': 'Holes' }, ...holeButtons),
      storageNote,
      h('div', { class: 'title-row' }, title, h('div', { class: 'tools' }, undoBtn, clearBtn, replayBtn)),
      h('p', { class: 'score' }, strokes, par, failing),
      board,
      hint,
      notice,
      status,
      live,
      comparators,
      card,
    );

    // Digits choose wires while the focus is on the board or one of its wire buttons (AC-5).
    board.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!/^[1-9]$/.test(e.key)) return;
      const wire = Number(e.key) - 1;
      if (wire >= game.hole.wires) return;
      e.preventDefault();
      pressWire(wire);
    });
    // Whether the player's box sits at its end, for a later resize (R2.1-2).
    board.addEventListener('scroll', () => {
      if (view) view.atEnd = isAtEnd(board);
    });

    attachPress(
      svg,
      createPressHandler({
        wireAt: (x, y) => {
          const r = svg.getBoundingClientRect();
          if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
          return wireAtY(y - r.top, game.hole.wires);
        },
        press: pressWire,
        chosen: () => game.chosen,
        hover: (wire) => {
          if (wire === hover) return;
          const shown = game.chosen !== null && (hover !== null || wire !== null);
          hover = wire;
          // Only a chosen wire draws a preview, so only then does a move redraw (and stop a movement).
          if (shown) drawCurrentBoard();
        },
      }),
    );

    return {
      el,
      storageNote,
      holeButtons,
      title,
      undo: undoBtn,
      clear: clearBtn,
      replay: replayBtn,
      strokes,
      par,
      failing,
      board,
      wireButtons,
      inputDigits: [],
      svg,
      hint,
      notice,
      status,
      traceMsg,
      solvedParts: [solvedMsg, numbersMsg, proofMsg, parMsg, actions],
      solvedMsg,
      numbersMsg,
      proofMsg,
      parText,
      actions,
      next,
      live,
      listHeading,
      listEmpty,
      list,
      rows: [],
      scorecard: card,
      scoreCells,
      totals,
      resetButton,
      question,
      questionText,
      copyButton,
      shareNote,
      copyStatus,
      copyFallback,
      copyField,
      sharedData: null,
      copiedByHand: false,
      wires: 0,
      scrolledFor: '',
      statusMode: '',
      drawnWidth: -1,
      atEnd: true,
    };
  }

  function buildWireButtons(v: PlayView, n: number): void {
    v.wires = n;
    v.wireButtons.style.height = `${boardHeight(n)}px`;
    const buttons = Array.from({ length: n }, (_, i) => {
      const b = h('button', { type: 'button', class: 'wire-button', 'aria-label': `Wire ${i + 1}`, 'aria-pressed': 'false' }, String(i + 1));
      b.style.top = `${wireY(i) - 22}px`;
      b.addEventListener('click', () => pressWire(i));
      return b;
    });
    // The input values sit after the buttons, in the same sticky column, so they stay in view when the box
    // scrolls; the status says the same input in words, so they are hidden from screen readers like the drawing.
    v.inputDigits = Array.from({ length: n }, (_, i) => {
      const d = h('span', { class: 'digit input-digit', 'aria-hidden': 'true', 'data-input': String(i + 1) });
      d.style.top = `${wireY(i) - 11}px`;
      // Part of the wire's row: a click or a tap on it chooses the wire, as anywhere along the row (AC-4, R5.1-3).
      // A browser sends no click after a swipe, so a swipe that starts here still only scrolls (AC-15).
      d.addEventListener('click', () => pressWire(i));
      return d;
    });
    v.wireButtons.replaceChildren(...buttons, ...v.inputDigits);
  }

  function drawCurrentBoard(): void {
    if (!view) return;
    const n = game.hole.wires;
    const net = game.network;
    const traced = game.traced;
    const numbers = game.numbers;
    // Fill the box when the network is short; the wire buttons' column takes its own width.
    view.drawnWidth = view.board.clientWidth;
    const room = view.drawnWidth - view.wireButtons.offsetWidth;
    const traceShown = traced !== null ? trace(net, maskToBits(traced, n)) : numbers ? trace(net, numbers) : null;
    const inputs = inputValues(traceShown);
    view.inputDigits.forEach((d, i) => (d.textContent = inputs ? String(inputs[i]) : ''));
    drawBoard(view.svg, {
      n,
      network: net,
      trace: traceShown,
      numbers: traced === null && numbers !== null,
      solved: game.solved,
      chosen: game.chosen,
      hover,
      width: Math.max(contentWidth(net.length), room),
      idle: idleComparators(net, n),
    });
  }

  /** The list under the board (AC-23, AC-24): one row per comparator, reused by position. */
  function renderList(v: PlayView): void {
    const net = game.network;
    const idle = idleComparators(net, game.hole.wires);
    while (v.rows.length < net.length) {
      const index = v.rows.length;
      const text = h('span', { class: 'row-text' });
      const note = h('span', { class: 'idle-note' });
      const remove = h('button', { type: 'button', class: 'remove' }, 'Remove');
      remove.addEventListener('pointerdown', (e) => (removeDownType = e.pointerType));
      remove.addEventListener('click', (e) => pressRemove(index, e));
      const li = h('li', { class: 'comparator-row' }, text, note, remove);
      v.rows.push({ li, text, note, remove });
    }
    v.rows.forEach((row, i) => {
      if (i >= net.length) {
        row.li.remove();
        return;
      }
      const [a, b] = net[i];
      row.text.textContent = comparatorRow(i, a, b);
      row.note.textContent = idle[i] ? IDLE_NOTE : '';
      row.li.classList.toggle('idle', idle[i]);
      row.remove.setAttribute('aria-label', removeLabel(i, a, b));
      if (row.li.parentNode !== v.list) v.list.append(row.li);
    });
    v.listEmpty.hidden = net.length > 0;
  }

  /** The scorecard (AC-25) and the hole buttons' ticks: everything that shows the bests. */
  function renderScorecard(v: PlayView): void {
    v.holeButtons.forEach((b, i) => {
      const number = i + 1;
      // The tick follows the best (AC-25), so a solved hole stays marked after Clear.
      const solved = game.best(number) !== null;
      b.setAttribute('aria-label', `Hole ${number}, ${HOLES[i].wires} wires${solved ? ', solved' : ''}`);
      b.classList.toggle('solved', solved);
      (b.querySelector('.hole-tick') as HTMLElement).textContent = solved ? '\u2713' : '';
    });
    const card = scorecard((hole) => game.best(hole));
    card.rows.forEach((r, i) => {
      v.scoreCells[i].best.textContent = r.best === null ? '-' : String(r.best);
      v.scoreCells[i].over.textContent = r.over === null ? '-' : String(r.over);
    });
    v.totals.textContent = card.solved === 0 ? NO_HOLE_SOLVED : totalsLine(card.solved, HOLES.length, card.over);
    v.copyButton.disabled = card.solved === 0;
    v.shareNote.hidden = card.solved > 0;
    // What "Copy link" said belongs to the card it copied: a change of the bests takes it away.
    if (v.sharedData !== null && v.sharedData !== encodeCard((hole) => game.best(hole))) {
      v.sharedData = null;
      v.copyStatus.hidden = true;
      v.copyFallback.hidden = true;
    }
  }

  function renderStatus(v: PlayView): void {
    const hole = game.hole;
    const n = hole.wires;
    const net = game.network;
    const mode = game.solved ? 'solved' : 'trace';
    // Parts are swapped only when the mode changes, so a focused button is never taken out and put back.
    if (v.statusMode !== mode) {
      v.statusMode = mode;
      v.status.className = mode === 'solved' ? 'status good' : 'status bad';
      v.status.replaceChildren(...(mode === 'solved' ? v.solvedParts : [v.traceMsg]));
    }
    if (game.solved) {
      v.solvedMsg.textContent = solvedMessage(net.length, hole.par);
      const numbers = game.numbers ?? [];
      v.numbersMsg.textContent = numbersMessage(numbers, trace(net, numbers).output);
      v.proofMsg.textContent = proofMessage(n);
      v.parText.textContent = parMessage(hole.par);
      const wantNext = hole.number < HOLES.length;
      if (wantNext && !v.next.isConnected) v.actions.append(v.next);
      else if (!wantNext && v.next.isConnected) v.next.remove();
    } else {
      const input = maskToBits(game.traced as number, n);
      v.traceMsg.textContent = traceMessage(input, trace(net, input).output);
    }
  }

  function renderPlay(): void {
    if (!view) view = buildPlay();
    const attached = root.firstElementChild === view.el;
    if (!attached) root.replaceChildren(view.el);
    const v = view;
    const hole = game.hole;
    const n = hole.wires;
    const net = game.network;
    const total = 1 << n;

    const note = store.failing ? STORAGE_BLOCKED : unreadable ? STORAGE_UNREADABLE : '';
    v.storageNote.textContent = note;
    v.storageNote.hidden = note === '';
    v.holeButtons.forEach((b, i) => {
      const number = i + 1;
      if (number === hole.number) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    // Two parts that each stay whole, so a narrow title breaks as "Hole 7:" / "8 wires" (R5.1-1); the text is unchanged.
    v.title.replaceChildren(h('span', { class: 'title-part' }, `Hole ${hole.number}:`), ' ', h('span', { class: 'title-part' }, `${n} wires`));
    v.undo.disabled = !game.canUndo;
    v.clear.disabled = !game.canClear;
    v.strokes.replaceChildren('Strokes ', h('b', {}, String(net.length)));
    v.par.replaceChildren('Par ', h('b', {}, String(hole.par)));
    v.failing.textContent = game.solved ? sortedLine(total) : failingLine(countFailing(net, n), total);

    if (v.wires !== n) buildWireButtons(v, n);
    v.board.setAttribute('aria-label', `Board: hole ${hole.number}, ${n} wires`);
    v.board.classList.toggle('solved', game.solved);
    [...v.wireButtons.querySelectorAll('button')].forEach((b, i) => b.setAttribute('aria-pressed', String(game.chosen === i)));
    drawCurrentBoard();
    // Keep the newest comparator and the outputs in view whenever the hole or its network's length
    // changes, or the screen comes back: after an add, Remove, Undo, Clear, Undo after Clear, a change of hole (R1.1-1).
    const key = `${hole.number}:${net.length}`;
    if (key !== v.scrolledFor || !attached) {
      v.scrolledFor = key;
      v.board.scrollLeft = v.board.scrollWidth;
    }
    v.atEnd = isAtEnd(v.board);

    v.hint.textContent = game.chosen !== null ? chosenHint(game.chosen) : net.length === 0 ? INSTRUCTION : '';
    v.notice.textContent = game.notice ?? (heardReset ? RESET_ELSEWHERE : '');
    renderStatus(v);
    renderList(v);
    renderScorecard(v);
  }

  function leavePlay(): void {
    hover = null;
    heardReset = false;
    lastSaid = '';
    if (view) {
      view.live.textContent = '';
      view.question.hidden = true;
    }
  }

  /** Whether a focused element can no longer hold the focus: taken out of the page, disabled or hidden. */
  const lostFocus = (el: Element) => !el.isConnected || (el as HTMLButtonElement).disabled === true || el.closest('[hidden]') !== null;

  function render(): void {
    // A focused control that a draw takes out of the page, disables or hides hands the focus on, never to
    // <body> (D-27; milestone 1's Observation 2, D-53): to the list's heading from the list, to the hole's title
    // from the scorecard and its question, else to the board ("Undo" or "Clear" that disabled itself).
    const active = doc.activeElement;
    const screen = root.firstElementChild;
    const inScreen = active !== null && screen !== null && screen.contains(active);
    const fromPlay = view !== null && active !== null && view.el.contains(active) && screen === view.el;
    const fromList = fromPlay && view !== null && view.list.contains(active);
    const fromCard = fromPlay && view !== null && view.scorecard.contains(active);
    try {
      drawRoute();
    } catch (error) {
      failed(error);
      return;
    }
    // AC-34: a link or button that opened another screen ("Back to the course", "Why 0s and 1s are enough")
    // went with its screen; the focus goes to the new screen's heading, never to the page.
    if (inScreen && active && root.firstElementChild !== screen && lostFocus(active)) {
      const heading = root.querySelector('h1');
      if (heading) {
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus();
      }
      return;
    }
    if (!view || !fromPlay || !active || root.firstElementChild !== view.el || !lostFocus(active)) return;
    if (fromList) view.listHeading.focus();
    else if (fromCard) view.title.focus();
    else view.board.focus();
  }

  /** AC-38: an error while the screen is drawn shows one plain sentence, never a stack trace. */
  function failed(error: unknown): void {
    leavePlay();
    showFailure(root);
    report(win, error);
  }

  function drawRoute(): void {
    const route = parseRoute(win.location.hash);
    doc.querySelectorAll<HTMLAnchorElement>('a.how-link').forEach((a) => {
      if (route.kind === 'how') a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (route.kind === 'not-found') {
      leavePlay();
      root.replaceChildren(
        h('section', { class: 'not-found' }, h('h1', {}, 'There is no such page.'), h('p', {}, h('a', { href: '#/' }, 'Go to the course'))),
      );
      return;
    }
    if (route.kind === 'how') {
      leavePlay();
      root.replaceChildren(renderHow());
      return;
    }
    if (route.kind === 'card') {
      // A draw of the card already shown (another tab's save, heard here) keeps what was opened on it.
      if (cardShown && cardShown.data === route.data && root.firstElementChild === cardShown.el) return;
      leavePlay();
      const result = readCard(route.data);
      const el = result.kind === 'ok' ? renderCard(result.card) : renderInvalidCard();
      root.replaceChildren(el);
      cardShown = { data: route.data, el };
      if (result.kind === 'ok') {
        // AC-33: a card opened in a new tab is drawn while the module first runs, before the deploy's
        // deferred hw-events.js has defined `track`; the event waits for DOMContentLoaded.
        const holes = result.card.solved;
        afterLoad(() => sendEvent(win, { name: 'card_opened', props: { holes } }));
      }
      return;
    }
    if (route.hole === null) {
      // `#/` shows the hole last played; the address is made to name it, without a new history entry,
      // so that Back from the next hole returns to this one (D-10).
      win.history.replaceState(win.history.state, '', holeHash(game.hole.number));
    } else if (route.hole !== game.hole.number) {
      game.setHole(route.hole);
      hover = null;
      // A change of hole the player asked for is the next action; the quiet draw that puts back the hole in
      // the address after a Reset elsewhere (which moved the game to the opening hole) is not (R5.1-2).
      if (!quiet) heardReset = false;
      // The hole last played is part of the progress (AC-26), once there is progress to keep:
      // a first visit through a hole's link stores nothing (R3.1-7, D-33).
      if (!persist(null)) {
        game.setHole(route.hole);
        heardReset = true;
        renderPlay();
        say(RESET_ELSEWHERE);
        return;
      }
    }
    renderPlay();
  }

  /** "Play the course" (AC-31, AC-32): the visitor's own course, at the hole they last played; Back returns to the card. */
  const playTheCourse = () => {
    win.history.pushState(null, '', '#/');
    render();
    view?.title.focus();
  };

  /**
   * AC-31: their card. Every number on it comes from `readCard`, which checked each network again; nothing
   * of the link's text is put into the page, and nothing is read from or written to this visitor's progress.
   */
  function renderCard(card: Card): HTMLElement {
    const byHole = new Map(card.holes.map((x) => [x.hole.number, x]));
    const rows = HOLES.map((hole) => {
      const theirs = byHole.get(hole.number);
      return h(
        'tr',
        {},
        h('th', { scope: 'row' }, String(hole.number)),
        h('td', {}, String(hole.wires)),
        h('td', {}, String(hole.par)),
        h('td', {}, theirs ? String(theirs.strokes) : '-'),
        h('td', {}, theirs ? String(theirs.over) : '-'),
      );
    });
    const table = h(
      'table',
      { class: 'score-table' },
      h('thead', {}, h('tr', {}, ...['Hole', 'Wires', 'Par', 'Strokes', 'Over par'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, ...rows),
    );
    // Each network stays hidden until its button is pressed: it would give the hole away.
    const networks = card.holes.map((x) => {
      const item = h('li', { class: 'their-network' });
      const show = h('button', { type: 'button' }, showNetworkLabel(x.hole.number));
      show.addEventListener('click', () => {
        const words = h('p', { tabindex: '-1' }, theirNetwork(x.hole.number, x.network));
        const svg = s('svg', { class: 'board-drawing their-drawing', 'aria-hidden': 'true', focusable: 'false' });
        drawBoard(svg, { n: x.hole.wires, network: x.network, trace: null, solved: true, chosen: null, hover: null, width: contentWidth(x.network.length) });
        // CR-5: the drawing scrolls in its box; the box is reached by keyboard, named, and shows the focus ring.
        item.replaceChildren(words, h('div', { class: 'their-board', tabindex: '0', role: 'group', 'aria-label': theirNetworkBox(x.hole.number) }, svg));
        words.focus();
      });
      item.append(show);
      return item;
    });
    const play = h('button', { type: 'button', class: 'primary' }, PLAY_THE_COURSE);
    play.addEventListener('click', playTheCourse);
    return h(
      'section',
      { class: 'their-card' },
      h('h1', {}, THEIR_CARD),
      h('p', {}, THEIR_CARD_NOTE),
      h('div', { class: 'table-box', tabindex: '0', role: 'group', 'aria-label': THEIR_SCORES_TABLE }, table),
      h('p', { class: 'totals' }, totalsLine(card.solved, HOLES.length, card.over)),
      h('p', {}, play),
      h('h2', {}, THEIR_NETWORKS),
      h('ul', { class: 'their-networks' }, ...networks),
    );
  }

  /** AC-32: a link that is not a valid card shows no score and none of its text, and offers the course. */
  function renderInvalidCard(): HTMLElement {
    const play = h('button', { type: 'button', class: 'primary' }, PLAY_THE_COURSE);
    play.addEventListener('click', playTheCourse);
    return h('section', { class: 'their-card invalid-card' }, h('h1', {}, INVALID_CARD), h('p', {}, INVALID_CARD_NOTE), h('p', {}, play));
  }

  /** R2.1-2: a resize that changes the box's width draws the board again, and keeps the box at its end if it was there. */
  const onResize = () => {
    if (!view || root.firstElementChild !== view.el) return;
    const b = view.board;
    // A resize that keeps the width (a phone's address bar showing or hiding) draws nothing, so a movement runs on.
    if (b.clientWidth === view.drawnWidth) return;
    const wasAtEnd = view.atEnd;
    drawCurrentBoard();
    if (wasAtEnd) b.scrollLeft = b.scrollWidth;
    view.atEnd = isAtEnd(b);
  };
  const onKey = (e: KeyboardEvent) => {
    if (!view || root.firstElementChild !== view.el) return;
    const target = (e.composedPath?.()[0] ?? e.target) as Element | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (e.key === 'Escape') {
      if (game.cancelChoice()) render();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    }
  };
  /**
   * R3.1-2: another tab of the game saved or reset. A reset there (the key removed, or the storage
   * cleared) resets this tab too, so its next action cannot write the progress back. A save there
   * brings its bests here, so this tab's next save keeps them; the board is never changed.
   * R3.2-5: the event's `newValue` is the value as it was when the other tab wrote it, and this tab may
   * have read and written a newer one since; so the store itself is read. Only when that read throws is
   * the event's own value used.
   */
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== STORAGE_KEY) return;
    const read = store.read();
    const text = !store.readFailing ? read : e.key === null ? null : e.newValue;
    if (text === knownText) return;
    const onPlay = view !== null && root.firstElementChild === view.el;
    const kept = sync(null, text);
    if (!kept && onPlay) heardReset = true;
    drawQuietly();
    if (!kept && onPlay) say(RESET_ELSEWHERE);
  };
  /**
   * R3.1-6: a link to `#/` on the play screen (the header's name) would add a history entry for the
   * hole already shown, which D-37 then renames, so Back would seem to do nothing. It does nothing instead.
   */
  const onClick = (e: MouseEvent) => {
    // R3.2-2: a click with a modifier (a new tab or window) or another button is the browser's to handle.
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element | null)?.closest?.('a[href="#/"]');
    if (!link || !view || root.firstElementChild !== view.el) return;
    if (win.location.hash === holeHash(game.hole.number)) e.preventDefault();
  };
  win.addEventListener('hashchange', render);
  win.addEventListener('resize', onResize);
  win.addEventListener('storage', onStorage);
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('click', onClick);

  render();
  return {
    game,
    render,
    destroy: () => {
      win.removeEventListener('hashchange', render);
      win.removeEventListener('resize', onResize);
      win.removeEventListener('storage', onStorage);
      doc.removeEventListener('keydown', onKey);
      doc.removeEventListener('click', onClick);
    },
  };
}
