/**
 * A deck's page (`#/starter/<id>`, `#/draft`, `#/mine/<id>`): its title, card count and topic note, and its four ways
 * to play; a saved deck's page also links to its editor and to My decks.
 */
import { cardCount, MESSAGES, shownTitle } from '../core/messages';
import { routeHash, type DeckMode, type DeckRef } from '../core/router';
import type { PlayDeck } from '../core/deck';
import { button, el } from './dom';

export function deckScreen(ref: DeckRef, deck: PlayDeck, go: (hash: string) => void): HTMLElement {
  const mode = (m: DeckMode, label: string, primary = false) => button(label, () => go(routeHash({ name: 'mode', deck: ref, mode: m })), { class: primary ? 'primary' : undefined });
  return el(
    'section',
    { class: 'deck-page' },
    el('h1', { tabindex: '-1', dir: 'auto' }, shownTitle(deck.title)),
    el('p', { class: 'deck-count muted' }, cardCount(deck.cards.length)),
    deck.topic ? el('p', { class: 'topic', dir: 'auto' }, deck.topic) : null,
    el('div', { class: 'actions mode-buttons' }, mode('phone', MESSAGES.playOnPhone, true), mode('screen', MESSAGES.playOnScreen), mode('imposter', MESSAGES.playImposter), mode('print', MESSAGES.printCards)),
    ref.kind === 'draft' ? el('p', { class: 'link-row' }, el('a', { href: '#/edit/new' }, MESSAGES.backToEditor)) : null,
    ref.kind === 'mine' ? el('p', { class: 'link-row' }, el('a', { href: `#/edit/${ref.id}` }, MESSAGES.edit)) : null,
    ref.kind === 'mine' ? el('p', { class: 'link-row' }, el('a', { href: '#/mine' }, MESSAGES.backToMine)) : null,
    el('p', { class: 'link-row' }, el('a', { href: '#/' }, MESSAGES.backToDecks)),
  );
}

export function notFoundScreen(): HTMLElement {
  return el('section', { class: 'not-found' }, el('h1', { tabindex: '-1' }, MESSAGES.notFoundTitle), el('p', { class: 'link-row' }, el('a', { href: '#/', class: 'button' }, MESSAGES.backToDecks)));
}

/** Section 4: a mode of a deck with fewer than 5 cards, with a link to the deck's editor where it has one. */
export function tooFewScreen(title: string, editHash: string | null = null): HTMLElement {
  const back = editHash ? el('a', { href: editHash, class: 'button' }, MESSAGES.backToEditor) : el('a', { href: '#/', class: 'button' }, MESSAGES.backToDecks);
  return el('section', {}, el('h1', { tabindex: '-1', dir: 'auto' }, shownTitle(title)), el('p', {}, MESSAGES.tooFewCards), el('p', {}, back));
}

/** A screen that reads its data first: "Opening the deck..." (or its own words), then the screen, or a failure. */
/**
 * `focusHeading`: once drawn, the screen's heading takes the focus when nothing on it asks for the focus, as a screen
 * drawn at once would have (a mode whose chunk loads first, AC-79).
 */
export function loadingScreen(text: string, load: () => Promise<{ node: HTMLElement; mounted?(): void; dispose(): void; busy?(): boolean; saveWaiting?(action: 'save' | 'share'): void } | HTMLElement>, retry: () => void, focusHeading = false): { node: HTMLElement; dispose(): void; busy(): boolean; saveWaiting(action: 'save' | 'share'): void } {
  const node = el('section', { class: 'loading-screen' }, el('p', { role: 'status' }, text));
  let inner: { dispose(): void; busy?(): boolean; saveWaiting?(action: 'save' | 'share'): void } | null = null;
  let live = true;
  load().then(
    (got) => {
      if (!live) return (got as { dispose?(): void }).dispose?.();
      const s = got instanceof HTMLElement ? { node: got, dispose: () => undefined } : got;
      inner = s;
      node.replaceChildren(s.node);
      (s as { mounted?(): void }).mounted?.();
      (node.querySelector<HTMLElement>('[data-autofocus]') ?? (focusHeading ? node.querySelector<HTMLElement>('h1') : null))?.focus();
    },
    () => {
      if (!live) return;
      node.replaceChildren(el('h1', { tabindex: '-1' }, MESSAGES.deckFailed), el('div', { class: 'actions' }, el('button', { type: 'button', class: 'try-again' }, MESSAGES.tryAgain)));
      node.querySelector('.try-again')!.addEventListener('click', retry);
    },
  );
  return {
    node,
    dispose() {
      live = false;
      inner?.dispose();
    },
    busy: () => inner?.busy?.() ?? false,
    saveWaiting: (action) => inner?.saveWaiting?.(action),
  };
}
