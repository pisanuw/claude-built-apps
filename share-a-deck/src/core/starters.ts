/** The bundled starter decks (src/data/starters.json), which every visitor can play without signing in. */
import data from '../data/starters.json';
import type { CardIn } from './kidsafe';

export interface StarterDeck {
  id: string;
  title: string;
  topic: string;
  cards: CardIn[];
}

export const STARTERS: readonly StarterDeck[] = (data as { decks: StarterDeck[] }).decks;

export function starterById(id: string): StarterDeck | null {
  return STARTERS.find((d) => d.id === id) ?? null;
}
