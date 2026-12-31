/** The home screen (AC-1): the name, one sentence, and the starter decks as buttons with their title and card count. */
import { cardCount, MESSAGES, PRIVACY } from '../core/messages';
import { routeHash } from '../core/router';
import { STARTERS } from '../core/starters';
import { el } from './dom';

export function homeScreen(go: (hash: string) => void, signInFailed = false): HTMLElement {
  const list = el('ul', { class: 'deck-list', 'aria-label': MESSAGES.starterHeading });
  for (const d of STARTERS) {
    const b = el('button', { type: 'button', 'data-deck': d.id }, el('span', { class: 'deck-title' }, d.title), el('span', { class: 'deck-count' }, cardCount(d.cards.length)));
    b.addEventListener('click', () => go(routeHash({ name: 'deck', deck: { kind: 'starter', id: d.id } })));
    list.append(el('li', {}, b));
  }
  return el(
    'section',
    { class: 'home' },
    el('h1', { tabindex: '-1' }, MESSAGES.appName),
    el('p', { class: 'tagline' }, MESSAGES.tagline),
    signInFailed ? el('p', { class: 'notice', role: 'status' }, MESSAGES.signInUnfinished) : null,
    el('div', { class: 'actions home-actions' }, el('a', { href: '#/make', class: 'button primary' }, MESSAGES.makeDeck), el('a', { href: '#/mine', class: 'button' }, MESSAGES.myDecks)),
    // AC-58: the sign-in is for adults; children play without it.
    el('p', { class: 'muted small adults-line' }, MESSAGES.adultsOnly),
    el('h2', {}, MESSAGES.starterHeading),
    list,
    el('p', { class: 'link-row' }, el('a', { href: '#/privacy' }, PRIVACY.link)),
  );
}
