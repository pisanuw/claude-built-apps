// The page: the play screen and "not found" (SPEC.md, section 4; M1).
import { HOLES } from '../core/course';
import { Game, type PressOutcome } from '../core/game';
import { countFailing, maskToBits, trace } from '../core/network';
import { INSTRUCTION, chosenHint, failingLine, solvedMessage, sortedLine, traceMessage } from '../core/words';
import { boardHeight, contentWidth, drawBoard, wireAtY, wireY } from './board';
import { h, s } from './dom';
import { attachPress, createPressHandler } from './press';
import { holeHash, parseRoute } from './route';

export interface AppOptions {
  /** Where the page is drawn (index.html's `<main id="app">`). */
  readonly root: HTMLElement;
  /** The page's window; tests pass jsdom's. */
  readonly win?: Window;
}

interface PlayView {
  readonly el: HTMLElement;
  readonly holeButtons: HTMLButtonElement[];
  readonly title: HTMLHeadingElement;
  readonly undo: HTMLButtonElement;
  readonly clear: HTMLButtonElement;
  readonly strokes: HTMLElement;
  readonly par: HTMLElement;
  readonly failing: HTMLElement;
  readonly board: HTMLDivElement;
  readonly wireButtons: HTMLDivElement;
  readonly svg: SVGSVGElement;
  readonly hint: HTMLParagraphElement;
  readonly notice: HTMLParagraphElement;
  readonly status: HTMLDivElement;
  wires: number;
}

export interface App {
  readonly game: Game;
  /** Draws the screen for the current address. */
  render(): void;
}

export function mountApp({ root, win = window }: AppOptions): App {
  const doc = root.ownerDocument;
  const game = new Game();
  let view: PlayView | null = null;
  let hover: number | null = null;

  const go = (hash: string) => {
    if (win.location.hash === hash) render();
    else win.location.hash = hash;
  };

  // ---- actions ----
  const afterPress = (o: PressOutcome) => {
    render();
    if (o.kind === 'added' && view) view.board.scrollLeft = view.board.scrollWidth;
  };
  const pressWire = (wire: number) => afterPress(game.press(wire));
  const undo = () => {
    game.undo();
    render();
  };
  const clear = () => {
    game.clear();
    render();
  };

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
    undoBtn.addEventListener('click', undo);
    clearBtn.addEventListener('click', clear);
    const strokes = h('span', { class: 'strokes' });
    const par = h('span', { class: 'par' });
    const failing = h('span', { class: 'failing' });
    const wireButtons = h('div', { class: 'wire-buttons' });
    const svg = s('svg', { class: 'board-drawing', 'aria-hidden': 'true', focusable: 'false' });
    const board = h('div', { class: 'board', tabindex: '0', role: 'group' }, h('div', { class: 'board-inner' }, wireButtons, svg));
    const hint = h('p', { class: 'hint' });
    const notice = h('p', { class: 'notice', role: 'status' });
    const status = h('div', { class: 'status' });

    const el = h(
      'section',
      { class: 'play' },
      h('nav', { class: 'holes', 'aria-label': 'Holes' }, ...holeButtons),
      h('div', { class: 'title-row' }, title, h('div', { class: 'tools' }, undoBtn, clearBtn)),
      h('p', { class: 'score' }, strokes, par, failing),
      board,
      hint,
      notice,
      status,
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
          hover = wire;
          drawCurrentBoard();
        },
      }),
    );

    return { el, holeButtons, title, undo: undoBtn, clear: clearBtn, strokes, par, failing, board, wireButtons, svg, hint, notice, status, wires: 0 };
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
    // Fill the box when the network is short; the wire buttons' column takes its own width.
    const room = view.board.clientWidth - view.wireButtons.offsetWidth;
    drawBoard(view.svg, {
      n,
      network: net,
      trace: traced === null ? null : trace(net, maskToBits(traced, n)),
      solved: game.solved,
      chosen: game.chosen,
      hover,
      width: Math.max(contentWidth(net.length), room),
    });
  }

  function renderPlay(): void {
    if (!view) view = buildPlay();
    if (root.firstElementChild !== view.el) root.replaceChildren(view.el);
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

    v.hint.textContent = game.chosen !== null ? chosenHint(game.chosen) : net.length === 0 ? INSTRUCTION : '';
    v.notice.textContent = game.notice ?? '';

    if (game.solved) {
      const parts: Node[] = [h('p', { class: 'solved-message' }, solvedMessage(net.length, hole.par))];
      if (hole.number < HOLES.length) {
        const next = h('button', { type: 'button', class: 'primary' }, 'Next hole');
        next.addEventListener('click', () => {
          go(holeHash(hole.number + 1));
          view?.board.focus();
        });
        parts.push(next);
      }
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

  function renderNotFound(): void {
    view = null;
    hover = null;
    root.replaceChildren(
      h('section', { class: 'not-found' }, h('h1', {}, 'There is no such page.'), h('p', {}, h('a', { href: '#/' }, 'Go to the course'))),
    );
  }

  function render(): void {
    const route = parseRoute(win.location.hash);
    if (route.kind === 'not-found') {
      renderNotFound();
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
