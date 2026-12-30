// The card link (AC-29, AC-31, AC-32): each solved hole's best network in the
// part of the address after `#`, as `#/card/v1/2-12~4-1234132423`.
//
// A card link is input from anyone. Its length is capped before anything else
// is done with it, it is read in one pass, and nothing it claims is believed:
// each hole's wire count, each comparator and the sorting are checked again
// here, and the strokes and over par are counted from the network itself.
import { HOLES, MAX_COMPARATORS, type Hole } from './course';
import { sorts, type Comparator, type Network } from './network';
import { encodePairs } from './progress';

/** The route prefix of a card: `#/card/` and then the card's data. */
export const CARD_ROUTE = '#/card/';
/** The only version this app writes and reads. */
export const CARD_VERSION = 'v1';

/**
 * The longest card data read (everything after `#/card/`). The longest valid
 * card, seven holes of 40 comparators with `~` written as `%7E`, is 3 + 7 x 82
 * + 6 x 3 = 595 characters; anything longer is refused before it is read.
 */
export const MAX_CARD_LENGTH = 1024;

export interface CardHole {
  readonly hole: Hole;
  readonly network: Network;
  /** Counted from the network, never read from the link. */
  readonly strokes: number;
  readonly over: number;
}

export interface Card {
  /** The holes in the link, in course order. */
  readonly holes: readonly CardHole[];
  readonly solved: number;
  /** The sum of strokes over par. */
  readonly over: number;
}

/** Why a card was refused; the page says only "This link is not a valid scorecard." */
export type CardRefusal = 'length' | 'escape' | 'version' | 'empty' | 'form' | 'wires' | 'twice' | 'pair' | 'limit' | 'unsorted';

export type CardResult = { readonly kind: 'ok'; readonly card: Card } | { readonly kind: 'invalid'; readonly reason: CardRefusal };

/** The data of a card (`v1/2-12~4-1234132423`) for the holes that have a best, in course order. */
export function encodeCard(bestOf: (hole: number) => Network | null): string | null {
  const parts: string[] = [];
  for (const hole of HOLES) {
    const best = bestOf(hole.number);
    if (best && best.length > 0) parts.push(`${hole.wires}-${encodePairs(best)}`);
  }
  return parts.length === 0 ? null : `${CARD_VERSION}/${parts.join('~')}`;
}

/** The full link: the app's address (no query, no hash) followed by the card's route. */
export function cardLink(appAddress: string, data: string): string {
  return `${appAddress}${CARD_ROUTE}${data}`;
}

const refuse = (reason: CardRefusal): CardResult => ({ kind: 'invalid', reason });

/** '0' to '9' as 0 to 9; -1 for anything else. */
const digitAt = (text: string, i: number): number => {
  const c = text.charCodeAt(i);
  return c >= 48 && c <= 57 ? c - 48 : -1;
};

/**
 * Reads a card's data (everything after `#/card/`). Refuses, with no partial
 * result, anything that is not exactly the form `encodeCard` writes: a
 * version other than v1, no hole, a wire count outside the course or given
 * twice, a pair that is not two wires a < b of the hole, an odd number of
 * digits, more than 40 comparators, or a network that does not sort.
 */
export function readCard(data: string): CardResult {
  // The cap comes first: nothing longer is decoded, split or scanned.
  if (data.length > MAX_CARD_LENGTH) return refuse('length');
  let text: string;
  try {
    // A messenger may write `~` as `%7E`; any escape is read once, then the text must be plain.
    text = decodeURIComponent(data);
  } catch {
    return refuse('escape');
  }
  const prefix = `${CARD_VERSION}/`;
  if (!text.startsWith(prefix)) return refuse('version');
  const body = text.slice(prefix.length);
  if (body === '') return refuse('empty');

  const byWires = new Map<number, Network>();
  // Each hole is `<wires>-<pairs>`, the holes joined by `~`; each part is read once, left to right.
  for (const part of body.split('~')) {
    const wires = digitAt(part, 0);
    if (wires < 0 || part[1] !== '-') return refuse('form');
    const hole = HOLES.find((x) => x.wires === wires);
    if (!hole) return refuse('wires');
    if (byWires.has(wires)) return refuse('twice');
    // More than 40 comparators is refused before they are read; an odd last digit fails the pair below.
    if (part.length - 2 > 2 * MAX_COMPARATORS) return refuse('limit');
    const network: Comparator[] = [];
    for (let i = 2; i < part.length; i += 2) {
      const a = digitAt(part, i);
      const b = digitAt(part, i + 1);
      if (a < 0 || b < 0) return refuse('form');
      if (a < 1 || b > wires || a >= b) return refuse('pair');
      network.push([a - 1, b - 1]);
    }
    if (!sorts(network, wires)) return refuse('unsorted');
    byWires.set(wires, network);
  }

  const holes: CardHole[] = [];
  for (const hole of HOLES) {
    const network = byWires.get(hole.wires);
    if (network) holes.push({ hole, network, strokes: network.length, over: network.length - hole.par });
  }
  return { kind: 'ok', card: { holes, solved: holes.length, over: holes.reduce((sum, x) => sum + x.over, 0) } };
}
