/**
 * Decks as the page holds them. A `PlayDeck` is what the modes play (the phone, the classroom screen, the imposter
 * game, the print sheet): a title, a topic note and the cards with their optional clues. A starter deck is one. A
 * `Draft` is the editor's unsaved deck (AC-48, AC-57), kept in the tab under `share-a-deck.draft`; the `#/draft` routes
 * play `playDeckOf(draft)`, which leaves out what the kid-safe check marks (AC-47).
 */
import { checkText, drawable, type CardIn } from './kidsafe';
import { LIMITS } from './limits';

export interface PlayDeck {
  title: string;
  topic: string;
  cards: CardIn[];
}

/** Where a deck came from (section 5, `decks.source`). */
export type Source = 'typed' | 'pasted' | 'generated' | 'copied';
export const SOURCES: readonly Source[] = ['typed', 'pasted', 'generated', 'copied'];

/** The editor's unsaved deck. The title may be empty and the cards fewer than 5 while it is being made. */
export interface Draft extends PlayDeck {
  source: Source;
}

/** The tab's draft deck: `sessionStorage` under this key (AC-57). */
export const DRAFT_KEY = 'share-a-deck.draft';
/** A stored draft longer than this is not read (200 cards of 40 characters with clues of 60 are about 30,000). */
export const DRAFT_MAX_CHARS = 100_000;
/** The title the modes show for a draft with no title, or with a title the check marks. */
export const UNTITLED = 'Your deck';

const chars = (s: string) => Array.from(s).length;
const isText = (v: unknown, min: number, max: number): v is string => typeof v === 'string' && chars(v.trim()) >= min && chars(v) <= max;
/** A person's text as the page keeps it: no direction controls that reorder what is drawn (TR-sad-1), trimmed. */
const kept = (s: string) => drawable(s).trim();

/**
 * Reads a stored draft: `{ title, topic?, cards: [{ t, h? }], source? }` within the limits of section 4 (a title of 0
 * to 60 characters, a topic note up to 120, 0 to 200 cards of 1 to 40 characters with clues up to 60, by code points),
 * or null for anything else. The length is capped before parsing, and the parse is JSON's, linear in the length.
 */
export function parseDraft(raw: string | null | undefined): Draft | null {
  if (typeof raw !== 'string' || raw.length > DRAFT_MAX_CHARS) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!isText(o.title, 0, LIMITS.deckTitle)) return null;
  const topic = o.topic === undefined || o.topic === null ? '' : o.topic;
  if (!isText(topic, 0, LIMITS.topicNote)) return null;
  if (!Array.isArray(o.cards) || o.cards.length > LIMITS.cardsPerDeck) return null;
  const cards: CardIn[] = [];
  for (const c of o.cards as unknown[]) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
    const { t, h } = c as Record<string, unknown>;
    if (!isText(t, 1, LIMITS.cardText) || kept(t) === '') return null;
    if (h !== undefined && h !== null && h !== '' && !isText(h, 0, LIMITS.hintText)) return null;
    const hint = typeof h === 'string' ? kept(h) : '';
    cards.push(hint ? { t: kept(t), h: hint } : { t: kept(t) });
  }
  const source = SOURCES.includes(o.source as Source) ? (o.source as Source) : 'typed';
  return { title: kept(o.title), topic: kept(topic), cards, source };
}

/** The draft in the tab's storage, or null (none, broken, or a storage that throws). */
export function readDraft(storage: () => Pick<Storage, 'getItem'> | null): Draft | null {
  try {
    return parseDraft(storage()?.getItem(DRAFT_KEY));
  } catch {
    return null;
  }
}

/** The draft as stored: only its four fields. */
export function draftJson(d: Draft): string {
  return JSON.stringify({ title: d.title, topic: d.topic, cards: d.cards.map((c) => (c.h ? { t: c.t, h: c.h } : { t: c.t })), source: d.source });
}

const flagged = (text: string | undefined) => !!text && checkText(text).length > 0;

/**
 * The deck the `#/draft` routes play (AC-47, AC-48): the cards the check passes, a clue the check marks left out, and a
 * marked or empty title shown as "Your deck" and a marked topic note left out.
 */
export function playDeckOf(d: Draft): PlayDeck {
  return {
    title: d.title && !flagged(d.title) ? d.title : UNTITLED,
    topic: flagged(d.topic) ? '' : d.topic,
    cards: d.cards.filter((c) => !flagged(c.t)).map((c) => (c.h && !flagged(c.h) ? { t: c.t, h: c.h } : { t: c.t })),
  };
}

/**
 * The deck Save and Share are handed (AC-47, R4.1-8): the draft without the cards the check marks. The editor keeps
 * showing them, so the adult can change them; a marked title, topic note or clue blocks Save and Share instead
 * (`blockersOf`), so they are never handed one.
 */
export function saveDeckOf(d: Draft): Draft {
  return { title: d.title, topic: d.topic, cards: d.cards.filter((c) => !flagged(c.t)).map((c) => ({ ...c })), source: d.source };
}
