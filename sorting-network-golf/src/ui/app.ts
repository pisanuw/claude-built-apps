// The page: the play screen, "How it works" and "not found" (SPEC.md, section 4).
import { HOLES } from '../core/course';
import { Game, type PressOutcome } from '../core/game';
import type { Random } from '../core/numbers';
import { countFailing, maskToBits, trace } from '../core/network';
import {
  INSTRUCTION,
  announcement,
  chosenHint,
  failingLine,
  numbersMessage,
  parMessage,
  proofMessage,
  solvedMessage,
  sortedLine,
  traceMessage,
  type NetworkChange,
} from '../core/words';
import { boardHeight, contentWidth, drawBoard, wireAtY, wireY } from './board';
import { h, s } from './dom';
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
}

interface PlayView {
  readonly el: HTMLElement;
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
  readonly svg: SVGSVGElement;
  readonly hint: HTMLParagraphElement;
  readonly notice: HTMLParagraphElement;
  readonly status: HTMLDivElement;
  /** The one polite live region (AC-22). It is in the page from the first draw, empty until a change. */
  readonly live: HTMLDivElement;
  wires: number;
  /** The hole and network length the box was last scrolled for (R1.1-1). */
  scrolledFor: string;
}

export interface App {
  readonly game: Game;
  /** Draws the screen for the current address. */
  render(): void;
}

export function mountApp({ root, win = window, random = Math.random }: AppOptions): App {
  const doc = root.ownerDocument;
  const game = new Game(random);
  let view: PlayView | null = null;
  let hover: number | null = null;
  let lastSaid = '';

  const go = (hash: string) => {
    if (win.location.hash === hash) render();
    else win.location.hash = hash;
  };

  const reducedMotion = () => win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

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

  // ---- actions: each one draws, then says what changed, then starts any movement ----
  const afterPress = (o: PressOutcome) => {
    render();
    if (o.kind === 'added') {
      sayChange({ kind: 'added', a: o.comparator[0], b: o.comparator[1] });
      // An add that sorts the hole runs its real numbers (AC-19); any other add moves only its step (AC-18).
      animate(o.solved ? replayPlan(game.network.length) : addPlan(game.network.length));
    } else if (o.kind === 'blocked' && game.notice) {
      say(game.notice);
    }
  };
  const pressWire = (wire: number) => afterPress(game.press(wire));
  const undo = () => {
    const undone = game.undo();
    render();
    if (undone) sayChange({ kind: undone.kind === 'add' ? 'removed' : 'restored' });
  };
  const clear = () => {
    const cleared = game.clear();
    render();
    if (cleared) sayChange({ kind: 'cleared' });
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
        h('span', { class: 'hole-wires' }, `${hole.wires} wires`),
        h('span', { class: 'hole-tick', 'aria-hidden': 'true' }, ''),
      );
      b.addEventListener('click', () => go(holeHash(hole.number)));
      return b;
    });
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
    const status = h('div', { class: 'status' });
    const live = h('div', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });

    const el = h(
      'section',
      { class: 'play' },
      h('nav', { class: 'holes', 'aria-label': 'Holes' }, ...holeButtons),
      h('div', { class: 'title-row' }, title, h('div', { class: 'tools' }, undoBtn, clearBtn, replayBtn)),
      h('p', { class: 'score' }, strokes, par, failing),
      board,
      hint,
      notice,
      status,
      live,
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
      svg,
      hint,
      notice,
      status,
      live,
      wires: 0,
      scrolledFor: '',
    };
  }

  function buildWireButtons(v: PlayView, n: number): void {
    v.wires = n;
    v.wireButtons.style.height = `${boardHeight(n)}px`;
    v.wireButtons.replaceChildren(
      ...Array.from({ length: n }, (_, i) => {
        const b = h('button', { type: 'button', class: 'wire-button', 'aria-label': `Wire ${i + 1}`, 'aria-pressed': 'false' }, String(i + 1));
        b.style.top = `${wireY(i) - 22}px`;
        b.addEventListener('click', () => pressWire(i));
        return b;
      }),
    );
  }

  function drawCurrentBoard(): void {
    if (!view) return;
    const n = game.hole.wires;
    const net = game.network;
    const traced = game.traced;
    const numbers = game.numbers;
    // Fill the box when the network is short; the wire buttons' column takes its own width.
    const room = view.board.clientWidth - view.wireButtons.offsetWidth;
    drawBoard(view.svg, {
      n,
      network: net,
      trace: traced !== null ? trace(net, maskToBits(traced, n)) : numbers ? trace(net, numbers) : null,
      numbers: traced === null && numbers !== null,
      solved: game.solved,
      chosen: game.chosen,
      hover,
      width: Math.max(contentWidth(net.length), room),
    });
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

    v.holeButtons.forEach((b, i) => {
      const number = i + 1;
      const solved = game.isSolved(number);
      b.setAttribute('aria-label', `Hole ${number}, ${HOLES[i].wires} wires${solved ? ', solved' : ''}`);
      b.classList.toggle('solved', solved);
      (b.querySelector('.hole-tick') as HTMLElement).textContent = solved ? '\u2713' : '';
      if (number === hole.number) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    v.title.textContent = `Hole ${hole.number}: ${n} wires`;
    v.undo.disabled = !game.canUndo;
    v.clear.disabled = !game.canClear;
    v.strokes.replaceChildren('Strokes ', h('b', {}, String(net.length)));
    v.par.replaceChildren('Par ', h('b', {}, String(hole.par)));
    v.failing.textContent = game.solved ? sortedLine(total) : failingLine(countFailing(net, n), total);

    if (v.wires !== n) buildWireButtons(v, n);
    v.board.setAttribute('aria-label', `Board: hole ${hole.number}, ${n} wires`);
    v.board.classList.toggle('solved', game.solved);
    [...v.wireButtons.children].forEach((b, i) => b.setAttribute('aria-pressed', String(game.chosen === i)));
    drawCurrentBoard();
    // Keep the newest comparator and the outputs in view whenever the hole or its network's length
    // changes, or the screen comes back: after an add, Undo, Clear, Undo after Clear, a change of hole (R1.1-1).
    const key = `${hole.number}:${net.length}`;
    if (key !== v.scrolledFor || !attached) {
      v.scrolledFor = key;
      v.board.scrollLeft = v.board.scrollWidth;
    }

    v.hint.textContent = game.chosen !== null ? chosenHint(game.chosen) : net.length === 0 ? INSTRUCTION : '';
    v.notice.textContent = game.notice ?? '';

    if (game.solved) {
      const parts: Node[] = [h('p', { class: 'solved-message' }, solvedMessage(net.length, hole.par))];
      const numbers = game.numbers;
      if (numbers) {
        const out = trace(net, numbers).output;
        parts.push(h('p', { class: 'numbers-message' }, numbersMessage(numbers, out)));
      }
      parts.push(
        h('p', { class: 'proof-message' }, proofMessage(n)),
        h('p', { class: 'par-message' }, parMessage(hole.par), ' ', h('a', { href: '#/how' }, 'Why 0s and 1s are enough')),
      );
      const another = h('button', { type: 'button' }, 'Another list');
      another.addEventListener('click', anotherList);
      const actions = h('div', { class: 'actions' }, another);
      if (hole.number < HOLES.length) {
        const next = h('button', { type: 'button', class: 'primary' }, 'Next hole');
        next.addEventListener('click', () => {
          go(holeHash(hole.number + 1));
          view?.board.focus();
        });
        actions.append(next);
      }
      parts.push(actions);
      v.status.className = 'status good';
      v.status.replaceChildren(...parts);
    } else {
      const traced = game.traced as number;
      const input = maskToBits(traced, n);
      const out = trace(net, input).output;
      v.status.className = 'status bad';
      v.status.replaceChildren(h('p', { class: 'trace-message' }, traceMessage(input, out)));
    }
  }

  function leavePlay(): void {
    hover = null;
    lastSaid = '';
    if (view) view.live.textContent = '';
  }

  function render(): void {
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
    if (route.hole !== null && route.hole !== game.hole.number) {
      game.setHole(route.hole);
      hover = null;
    }
    renderPlay();
  }

  win.addEventListener('hashchange', render);
  win.addEventListener('resize', () => drawCurrentBoard());
  doc.addEventListener('keydown', (e) => {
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
  });

  render();
  return { game, render };
}
