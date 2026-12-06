/**
 * The house bots (US-4). Each is a plain JavaScript source that runs through
 * the same sandbox as any user's bot; its hash in a replay is the SHA-256 of
 * that source (AC-6). "Scout and counter" came with the hub's milestone 4 (AC-22).
 */
import idle from './idle.ts';
import rusher from './rusher.ts';
import scout from './scout.ts';
import turtler from './turtler.ts';

export interface HouseBot {
  key: string;
  name: string;
  /** One line for the opponent picker. */
  blurb: string;
  source: string;
}

export const HOUSE_BOTS: readonly HouseBot[] = [
  { key: 'idle', name: 'Idle', blurb: 'does nothing', source: idle },
  { key: 'rusher', name: 'Rusher', blurb: 'workers, then marines at once, attacks early', source: rusher },
  { key: 'turtler', name: 'Turtler', blurb: 'economy first, defends, attacks late', source: turtler },
  { key: 'scout', name: 'Scout and counter', blurb: 'looks at your base, then trains what beats what it saw', source: scout },
];

export function houseBot(key: string): HouseBot | undefined {
  return HOUSE_BOTS.find((b) => b.key === key);
}
