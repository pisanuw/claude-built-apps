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
 * - Milestone 2: the rung the best has reached (AC-19), "Copy link" (AC-21), the line a link leaves (AC-22) and the
 *   workings panel, "Where the comparisons go" (AC-18), redrawn with every change.
 * - Milestone 3: the link "Watch the adversary" (AC-24). Milestone 4: the link "What happens with 1,000 cards?" (AC-28).
 * - Milestone 5: "Save" and the slot where the page draws "Saved arrangements" (AC-30 to AC-33).
 */
import type { Random } from '../core/arrangements';
import { linkHash } from '../core/link';
import { workings } from '../core/sort';
import { canUndo, change as changeCards, pressReversed, pressShuffle, pressSorted, showBest, swap, undo, type WorkshopState } from '../core/workshop';
import { el } from './dom';
import { REPEAT_GAP } from './saved-view';
import {
  ALREADY,
  ADVERSARY,
  BUTTONS,
  COPY,
  CARDS_GROUP,
  CARDS_KEYS,
  COUNT_UNIT,
  HOW_IT_WORKS,
  LEDE,
  SAID,
  SAVED,
  SCALE,
  TARGETS_LINK,
  WORKINGS,
  bestText,
  cardName,
  changeText,
  changedSaid,
  costText,
  pivotWords,
  rungText,
  sidesText,
  swappedSaid,
  targetsText,
  NAV_MORE,
} from './states';

/** The part of the Clipboard API "Copy link" uses. */
export interface Clipboard {
  writeText(text: string): Promise<void>;
}

export interface WorkshopHost {
  get(): WorkshopState;
  /** Takes the new state (the host keeps it in storage). */
  set(state: WorkshopState): void;
  /** The state with any higher best another tab stored (before "Show it" reads the best). */
  refresh(): WorkshopState;
  /** The line a link leaves under the count, or ''. */
  note(): string;
  random: Random;
  /** Cards in one row of the current layout: 10, or 5 below 640 px. */
  columns(): number;
  /** Where "Copy link" writes; null when there is none. */
  clipboard: Clipboard | null;
  /** The link is on the clipboard (AC-40's `link_copied`). */
  linkCopied?: () => void;
  /** "Save" (AC-30): keeps the cards on screen in this browser or the account. */
  save?: (cards: number[]) => void;
  /** Draws "Saved arrangements" into the workshop's slot, and takes it away when the workshop goes. */
  mountSaved?: (slot: HTMLElement) => void;
  unmountSaved?: () => void;
}

/** `text` with its first `words` made a link to `href` (the words stay as they are; a link inside a sentence). */
export function linkWithin(text: string, words: string, href: string): (string | HTMLAnchorElement)[] {
  const at = text.indexOf(words);
  if (at < 0) return [text];
  return [text.slice(0, at), el('a', { href }, words), text.slice(at + words.length)].filter((x) => x !== '');
}

/** The address of a link to `cards` (AC-21): `<origin>/#/c/` and the numbers joined by dots. */
export const linkTo = (cards: readonly number[]): string => `${location.origin}/${linkHash(cards)}`;

/** How far a pointer must move before a press becomes a drag, in CSS pixels. */
export const DRAG_START = 8;

export const NARROW_QUERY = '(max-width: 639.98px)';

/** Cards in a row, from the same width the stylesheet uses. */
export const layoutColumns = (): number => (typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches ? 5 : 10);

export interface WorkshopView {
  /** Draws the state the host holds now (another tab raised the best). */
  redraw(): void;
  /** Puts `cards` on the workshop as a load (a saved arrangement's "Load"), said as `what`. */
  load(cards: number[], what: string): void;
  destroy(): void;
}

export function mountWorkshop(main: HTMLElement, host: WorkshopHost): WorkshopView {
  let selected: number | null = null;
  let focusPlace = 0;
  let changeLine = '';
  /**
   * Counts the changes of the cards (and the view's end), so a clipboard answer that comes after one is dropped: the
   * link it carried no longer fits the cards on screen (R2.1-2).
   */
  let copyTurn = 0;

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
  const noteLine = el('p', { class: 'note', id: 'note' });
  const targets = el('p', { class: 'targets', id: 'targets' });
  const rung = el('p', { class: 'rung', id: 'rung' });
  const copyBtn = el('button', { type: 'button' }, COPY.button);
  const saveBtn = host.save ? el('button', { type: 'button' }, SAVED.save) : null;
  const savedSlot = el('div', { class: 'saved-slot' });
  const copyStatus = el('p', { class: 'copy-status', role: 'status', id: 'copy-status' });
  const copyField = el('input', { type: 'text', readonly: true, id: 'copy-field', class: 'copy-field' });
  const copyBox = el('p', { class: 'copy-box', hidden: true }, el('label', { for: 'copy-field' }, COPY.fieldLabel), ' ', copyField);
  const callList = el('ul', { class: 'calls', 'aria-label': WORKINGS.listName });
  const panel = el(
    'details',
    { class: 'workings', id: 'workings' },
    el('summary', {}, WORKINGS.title),
    el('p', {}, WORKINGS.lede),
    callList,
  );

  main.replaceChildren(
    el('p', { class: 'lede' }, LEDE),
    el('div', { class: 'score' }, countLine, change),
    noteLine,
    targets,
    el('p', { class: 'best' }, bestValue, ' ', showIt),
    rung,
    group,
    el('p', { class: 'visually-hidden', id: 'cards-keys' }, CARDS_KEYS),
    el('div', { class: 'actions' }, sortedBtn, reversedBtn, shuffleBtn, undoBtn, saveBtn, copyBtn),
    copyStatus,
    copyBox,
    panel,
    savedSlot,
    said,
    el('nav', { class: 'more', 'aria-label': NAV_MORE }, el('a', { href: '#/adversary' }, ADVERSARY.link), el('a', { href: '#/scale' }, SCALE.link), el('a', { href: '#/about' }, HOW_IT_WORKS)),
  );

  function draw(): void {
    const s = host.get();
    count.textContent = String(s.count);
    change.textContent = changeLine;
    const note = host.note();
    if (note) {
      noteLine.textContent = note;
      noteLine.style.minHeight = '';
      noteLine.hidden = false;
    } else if (noteLine.textContent) {
      // The line goes at the first change: its room stays until the next screen is drawn, so the cards below do not
      // move under the finger or pointer that made the change (R2.1-3).
      noteLine.style.minHeight = `${noteLine.getBoundingClientRect().height}px`;
      noteLine.textContent = '';
    } else noteLine.hidden = !noteLine.style.minHeight;
    // The line is made again only when its words change, and its link keeps the focus then (R6.1-3): a redraw from
    // another tab's best must not drop the focus of a keyboard user on "the adversary".
    const words = targetsText(s.best.count);
    if (targets.textContent !== words) {
      const hadFocus = targets.contains(document.activeElement);
      targets.replaceChildren(...linkWithin(words, TARGETS_LINK, '#/adversary'));
      if (hadFocus) targets.querySelector('a')?.focus();
    }
    bestValue.textContent = bestText(s.best.count);
    rung.textContent = rungText(s.best.count);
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
    drawWorkings(s.cards);
  }

  /** AC-18: every call on two or more cards, nested by depth (`ul` inside `li`), in the order the sort makes them. */
  function drawWorkings(arrangement: number[]): void {
    const lists: HTMLUListElement[] = [callList];
    const items: HTMLLIElement[] = [];
    callList.replaceChildren();
    for (const call of workings(arrangement)) {
      // Close the lists of calls deeper than this one, and open one under the call that split this one.
      lists.length = call.depth + 1;
      items.length = call.depth;
      if (!lists[call.depth]) {
        const ul = el('ul');
        items[call.depth - 1].append(ul);
        lists[call.depth] = ul;
      }
      const candidates = call.candidates.map((i) => call.items[i]);
      const cardsLine = el(
        'span',
        { class: 'call-cards' },
        ...call.items.flatMap((v, i) => [
          i > 0 ? ' ' : '',
          el('span', { class: i === call.pivot ? 'call-card pivot' : call.candidates.includes(i) ? 'call-card candidate' : 'call-card' }, String(v)),
        ]),
      );
      const li = el(
        'li',
        {},
        el(
          'p',
          { class: 'call' },
          cardsLine,
          ': ',
          el('span', { class: 'call-pivot' }, pivotWords(call.items[call.pivot], candidates)),
          '; ',
          el('span', { class: 'call-cost' }, costText(call.choosing, call.splitting)),
          '; ',
          el('span', { class: 'call-sides' }, sidesText(call.smaller, call.larger)),
        ),
      );
      lists[call.depth].append(li);
      items[call.depth] = li;
    }
  }

  function apply(next: WorkshopState, say: (before: number, after: number) => string): void {
    const before = host.get();
    if (next === before) return;
    host.set(next);
    const after = host.get();
    changeLine = changeText(before.count, after.count);
    // A new rung is said with the change that reached it (D-21).
    const reached = rungText(after.best.count);
    if (again) clearTimeout(again);
    again = null;
    said.textContent = [say(before.count, after.count), reached !== rungText(before.best.count) ? reached : ''].filter(Boolean).join(' ');
    // A link copied for the cards before no longer fits them, and an answer still on its way is for those cards.
    copyTurn++;
    copyStatus.textContent = '';
    copyBox.hidden = true;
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
    // A second finger while one drags is not a drag of its own: it cancels the drag in progress (R1.2-2, D-20).
    if (drag) {
      endDrag();
      return;
    }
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
    // The focus and the roving tab stop go to the card dropped on, when the focus is among the cards (R1.2-1, D-19).
    const hadFocus = group.contains(document.activeElement);
    focusPlace = to;
    swapPlaces(from, to);
    if (hadFocus) cards[to].focus();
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

  /** A sentence for the live region that may repeat the last one: emptied first, so it is read again (R5.2-3). */
  let again: ReturnType<typeof setTimeout> | null = null;
  const sayAgain = (text: string) => {
    if (again) clearTimeout(again);
    again = null;
    if (said.textContent !== text) {
      said.textContent = text;
      return;
    }
    said.textContent = '';
    again = setTimeout(() => {
      again = null;
      said.textContent = text;
    }, REPEAT_GAP);
  };

  const button = (b: HTMLButtonElement, act: (s: WorkshopState) => WorkshopState, what: string, already?: string) =>
    b.addEventListener('click', () => {
      selected = null;
      const next = act(host.get());
      // A press that leaves the cards as they were is not a change (D-4), but it is answered: "No change" under the
      // count and a sentence for a screen reader, so the press is never silent (D-61).
      if (next === host.get() && already) {
        changeLine = changeText(next.count, next.count);
        sayAgain(already);
      } else apply(next, (x, y) => changedSaid(what, x, y));
      draw();
    });
  button(sortedBtn, pressSorted, SAID.sorted, ALREADY.sorted);
  button(reversedBtn, pressReversed, SAID.reversed, ALREADY.reversed);
  button(shuffleBtn, (s) => pressShuffle(s, host.random), SAID.shuffled);
  button(undoBtn, undo, SAID.undone);
  button(showIt, () => showBest(host.refresh()), SAID.best, ALREADY.best);

  // ---- Copy link (AC-21) ---------------------------------------------------------------------------------------

  copyBtn.addEventListener('click', () => {
    const link = linkTo(host.get().cards);
    const turn = ++copyTurn;
    const current = () => turn === copyTurn;
    const refused = () => {
      if (!current()) return;
      copyStatus.textContent = COPY.refused;
      copyField.value = link;
      copyBox.hidden = false;
      copyField.focus();
      copyField.select();
    };
    copyStatus.textContent = '';
    copyBox.hidden = true;
    if (!host.clipboard) return refused();
    let write: Promise<void>;
    try {
      write = host.clipboard.writeText(link);
    } catch {
      return refused();
    }
    write.then(
      () => {
        if (!current()) return;
        copyStatus.textContent = COPY.copied;
        host.linkCopied?.();
      },
      refused,
    );
  });

  draw();

  saveBtn?.addEventListener('click', () => host.save?.([...host.get().cards]));
  host.mountSaved?.(savedSlot);

  return {
    redraw: draw,
    load: (cards, what) => {
      selected = null;
      apply(changeCards(host.get(), cards, 'load'), (x, y) => changedSaid(what, x, y));
    },
    destroy: () => {
      if (again) clearTimeout(again);
      host.unmountSaved?.();
      copyTurn++;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    },
  };
}
