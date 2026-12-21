/** A deck's page (`#/starter/<id>`): its title, card count and topic note, and the ways to play it built so far. */
import { cardCount, MESSAGES } from '../core/messages';
import { routeHash, type DeckRef } from '../core/router';
import type { StarterDeck } from '../core/starters';
import { button, el } from './dom';

export function deckScreen(ref: DeckRef, deck: StarterDeck, go: (hash: string) => void): HTMLElement {
  return el(
    'section',
    { class: 'deck-page' },
    el('h1', { tabindex: '-1' }, deck.title),
    el('p', { class: 'deck-count muted' }, cardCount(deck.cards.length)),
    deck.topic ? el('p', { class: 'topic' }, deck.topic) : null,
    el('div', { class: 'actions' }, button(MESSAGES.playOnPhone, () => go(routeHash({ name: 'mode', deck: ref, mode: 'phone' })), { class: 'primary' })),
    el('p', {}, el('a', { href: '#/' }, MESSAGES.backToDecks)),
  );
}

export function notFoundScreen(): HTMLElement {
  return el('section', { class: 'not-found' }, el('h1', { tabindex: '-1' }, MESSAGES.notFoundTitle), el('p', {}, el('a', { href: '#/', class: 'button' }, MESSAGES.backToDecks)));
}
