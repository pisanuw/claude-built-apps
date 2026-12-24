/** A deck's page (`#/starter/<id>`, `#/draft`): its title, card count and topic note, and its four ways to play. */
import { cardCount, MESSAGES } from '../core/messages';
import { routeHash, type DeckMode, type DeckRef } from '../core/router';
import type { PlayDeck } from '../core/deck';
import { button, el } from './dom';

export function deckScreen(ref: DeckRef, deck: PlayDeck, go: (hash: string) => void): HTMLElement {
  const mode = (m: DeckMode, label: string, primary = false) => button(label, () => go(routeHash({ name: 'mode', deck: ref, mode: m })), { class: primary ? 'primary' : undefined });
  return el(
    'section',
    { class: 'deck-page' },
    el('h1', { tabindex: '-1', dir: 'auto' }, deck.title),
    el('p', { class: 'deck-count muted' }, cardCount(deck.cards.length)),
    deck.topic ? el('p', { class: 'topic', dir: 'auto' }, deck.topic) : null,
    el('div', { class: 'actions mode-buttons' }, mode('phone', MESSAGES.playOnPhone, true), mode('screen', MESSAGES.playOnScreen), mode('imposter', MESSAGES.playImposter), mode('print', MESSAGES.printCards)),
    ref.kind === 'draft' ? el('p', {}, el('a', { href: '#/edit/new' }, MESSAGES.backToEditor)) : null,
    el('p', {}, el('a', { href: '#/' }, MESSAGES.backToDecks)),
  );
}

export function notFoundScreen(): HTMLElement {
  return el('section', { class: 'not-found' }, el('h1', { tabindex: '-1' }, MESSAGES.notFoundTitle), el('p', {}, el('a', { href: '#/', class: 'button' }, MESSAGES.backToDecks)));
}

/** Section 4: a mode of a deck with fewer than 5 cards, with a link to the editor for the unsaved deck. */
export function tooFewScreen(title: string, draft = false): HTMLElement {
  const back = draft ? el('a', { href: '#/edit/new', class: 'button' }, MESSAGES.backToEditor) : el('a', { href: '#/', class: 'button' }, MESSAGES.backToDecks);
  return el('section', {}, el('h1', { tabindex: '-1', dir: 'auto' }, title), el('p', {}, MESSAGES.tooFewCards), el('p', {}, back));
}
