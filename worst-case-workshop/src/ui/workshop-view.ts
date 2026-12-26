/**
 * The workshop (SPEC section 4, screen 1; AC-1, AC-5 to AC-9): the sentence, the count and its change line, the
 * targets and the best, the 20 cards, and the buttons. The cards are 20 buttons, one per place, made once and
 * updated in place, so the focus stays where it is across a swap.
 *
 * - Press (click, tap, Enter or Space) one card, then another: the two swap (AC-6). Press the picked card again to
 *   clear the pick; Escape clears it too.
 * - Drag one card onto another with a mouse or a finger: the two swap (AC-5). A drag released outside any card, or on
 *   the card it started from, changes nothing.
 * - The cards are one tab stop with arrow keys inside (AC-7).
 */
import type { Random } from '../core/arrangements';
import { canUndo, pressReversed, pressShuffle, pressSorted, showBest, swap, undo, type WorkshopState } from '../core/workshop';
import { el } from './dom';
import {
  BUTTONS,
  CARDS_GROUP,
  CARDS_KEYS,
  COUNT_UNIT,
  HOW_IT_WORKS,
  LEDE,
  SAID,
  TARGETS,
  bestText,
  cardName,
  changeText,
  changedSaid,
  swappedSaid,
} from './states';

export interface WorkshopHost {
  get(): WorkshopState;
  /** Takes the new state (the host keeps it in storage). */
  set(state: WorkshopState): void;
  random: Random;
  /** Cards in one row of the current layout: 10, or 5 below 640 px. */
  columns(): number;
}

/** How far a pointer must move before a press becomes a drag, in CSS pixels. */
export const DRAG_START = 8;

export const NARROW_QUERY = '(max-width: 639.98px)';

/** Cards in a row, from the same width the stylesheet uses. */
export const layoutColumns = (): number => (typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches ? 5 : 10);

export interface WorkshopView {
  /** Draws the state the host holds now (another tab raised the best). */
  redraw(): void;
  destroy(): void;
}

export function mountWorkshop(main: HTMLElement, host: WorkshopHost): WorkshopView {
  let selected: number | null = null;
  let focusPlace = 0;
  let changeLine = '';

  const count = el('strong', { class: 'count-number' });
  const countLine = el('p', { class: 'count', id: 'count' }, count, ' ', el('span', { class: 'count-unit' }, COUNT_UNIT));
  const change = el('p', { class: 'change', id: 'change' });
  const bestValue = el('span', { class: 'best-value' });
  const showIt = el('button', { type: 'button', class: 'small' }, BUTTONS.showBest);
  const group = el('div', { class: 'cards', role: 'group', 'aria-label': CARDS_GROUP, 'aria-describedby': 'cards-keys' });
  const cards = Array.from({ length: host.get().cards.length }, (_, place) => {
    const b = el(
      'button',
      { type: 'button', class: 'card', 'data-place': String(place), 'aria-pressed': 'false', tabindex: '-1' },
      el('span', { class: 'card-number', 'aria-hidden': 'true' }),
      el('span', { class: 'card-bar', 'aria-hidden': 'true' }),
    );
    group.append(b);
    return b;
  });
  const sortedBtn = el('button', { type: 'button' }, BUTTONS.sorted);
  const reversedBtn = el('button', { type: 'button' }, BUTTONS.reversed);
  const shuffleBtn = el('button', { type: 'button' }, BUTTONS.shuffle);
  const undoBtn = el('button', { type: 'button' }, BUTTONS.undo);
  const said = el('p', { class: 'visually-hidden', 'aria-live': 'polite', id: 'said' });

  main.replaceChildren(
    el('p', { class: 'lede' }, LEDE),
    el('div', { class: 'score' }, countLine, change),
    el('p', { class: 'targets' }, TARGETS),
    el('p', { class: 'best' }, bestValue, ' ', showIt),
    group,
    el('p', { class: 'visually-hidden', id: 'cards-keys' }, CARDS_KEYS),
    el('div', { class: 'actions' }, sortedBtn, reversedBtn, shuffleBtn, undoBtn),
    said,
    el('nav', { class: 'more', 'aria-label': 'More' }, el('a', { href: '#/about' }, HOW_IT_WORKS)),
  );

  function draw(): void {
    const s = host.get();
    count.textContent = String(s.count);
    change.textContent = changeLine;
    bestValue.textContent = bestText(s.best.count);
    s.cards.forEach((v, place) => {
      const b = cards[place];
      b.setAttribute('aria-label', cardName(v, place + 1, s.cards.length));
      b.setAttribute('aria-pressed', selected === place ? 'true' : 'false');
      b.tabIndex = place === focusPlace ? 0 : -1;
      b.style.setProperty('--v', String(v));
      (b.firstChild as HTMLElement).textContent = String(v);
    });
    const undoHadFocus = document.activeElement === undoBtn;
    undoBtn.disabled = !canUndo(s);
    // A disabled button drops the focus to the page; keep it in the workshop (AC-39 asks it of milestone 6).
    if (undoHadFocus && undoBtn.disabled) cards[focusPlace].focus();
  }

  function apply(next: WorkshopState, say: (before: number, after: number) => string): void {
    const before = host.get();
    if (next === before) return;
    host.set(next);
    changeLine = changeText(before.count, next.count);
    said.textContent = say(before.count, next.count);
    draw();
  }

  function swapPlaces(i: number, j: number): void {
    const s = host.get();
    const [a, b] = [s.cards[i], s.cards[j]];
    selected = null;
    apply(swap(s, i, j), (x, y) => swappedSaid(a, b, x, y));
  }

  function press(place: number): void {
    focusPlace = place;
    if (selected === null) selected = place;
    else if (selected === place) selected = null;
    else return swapPlaces(selected, place);
    draw();
  }

  function moveFocus(place: number): void {
    focusPlace = Math.max(0, Math.min(cards.length - 1, place));
    draw();
    cards[focusPlace].focus();
  }

  // ---- Pointer drag (mouse and touch) -------------------------------------------------------------

  let drag: { id: number; from: number; x: number; y: number; moved: boolean } | null = null;
  let swallowClick = false;

  const cardAt = (x: number, y: number): number | null => {
    const hit = document.elementFromPoint(x, y)?.closest('.card');
    if (!hit || !group.contains(hit)) return null;
    return Number(hit.getAttribute('data-place'));
  };

  const endDrag = () => {
    if (drag) cards[drag.from].classList.remove('dragging');
    drag = null;
  };

  group.addEventListener('pointerdown', (e) => {
    const card = (e.target as Element).closest('.card');
    if (!card || e.button !== 0) return;
    swallowClick = false;
    drag = { id: e.pointerId, from: Number(card.getAttribute('data-place')), x: e.clientX, y: e.clientY, moved: false };
  });
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_START) return;
    if (!drag.moved) {
      drag.moved = true;
      cards[drag.from].classList.add('dragging');
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { from, moved } = drag;
    endDrag();
    if (!moved) return;
    // A drag is not a press: the click that may follow it (mouse up on the start card) must not pick a card.
    swallowClick = true;
    setTimeout(() => (swallowClick = false), 0);
    const to = cardAt(e.clientX, e.clientY);
    if (to === null || to === from) return;
    focusPlace = to;
    swapPlaces(from, to);
  };
  const onCancel = (e: PointerEvent) => {
    if (drag && e.pointerId === drag.id) endDrag();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);

  group.addEventListener('click', (e) => {
    const card = (e.target as Element).closest('.card');
    if (!card) return;
    if (swallowClick) {
      swallowClick = false;
      return;
    }
    press(Number(card.getAttribute('data-place')));
  });

  group.addEventListener('keydown', (e) => {
    const row = host.columns();
    const moves: Record<string, number> = {
      ArrowLeft: focusPlace - 1,
      ArrowRight: focusPlace + 1,
      ArrowUp: focusPlace - row,
      ArrowDown: focusPlace + row,
      Home: 0,
      End: cards.length - 1,
    };
    if (e.key in moves) {
      e.preventDefault();
      const to = moves[e.key];
      // No wrap: a move past the first or last place, or a row up or down past the edge, stays put.
      if (to >= 0 && to < cards.length) moveFocus(to);
      return;
    }
    if (e.key === 'Escape' && selected !== null) {
      e.preventDefault();
      selected = null;
      draw();
    }
  });
  group.addEventListener('focusin', (e) => {
    const card = (e.target as Element).closest('.card');
    if (card) focusPlace = Number(card.getAttribute('data-place'));
  });

  // ---- Buttons ------------------------------------------------------------------------------------------------

  const button = (b: HTMLButtonElement, act: (s: WorkshopState) => WorkshopState, what: string) =>
    b.addEventListener('click', () => {
      selected = null;
      apply(act(host.get()), (x, y) => changedSaid(what, x, y));
      draw();
    });
  button(sortedBtn, pressSorted, SAID.sorted);
  button(reversedBtn, pressReversed, SAID.reversed);
  button(shuffleBtn, (s) => pressShuffle(s, host.random), SAID.shuffled);
  button(undoBtn, undo, SAID.undone);
  button(showIt, showBest, SAID.best);

  draw();

  return {
    redraw: draw,
    destroy: () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    },
  };
}
