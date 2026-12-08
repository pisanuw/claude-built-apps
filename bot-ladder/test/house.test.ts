/**
 * AC-21: the house bots. Rusher and Turtler each beat Idle on 10 fixed seeds on
 * the first map, running through the same sandbox as any user's bot, from plain
 * files in src/core/house/.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOUSE_BOTS, MAP_FILES } from '../src/core/index.ts';
import { house, replayOf } from './helpers.ts';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const FIRST_MAP = MAP_FILES[0].id;

describe('AC-21: the house bots', () => {
  it('are Idle, Rusher, Turtler and (milestone 4, AC-22) Scout and counter, each a plain source file in src/core/house/', () => {
    expect(HOUSE_BOTS.map((b) => [b.key, b.name])).toEqual([
      ['idle', 'Idle'],
      ['rusher', 'Rusher'],
      ['turtler', 'Turtler'],
      ['scout', 'Scout and counter'],
    ]);
    for (const b of HOUSE_BOTS) {
      expect(fs.existsSync(`src/core/house/${b.key}.ts`)).toBe(true);
      expect(b.source).toMatch(/function onTick\(view, api\)/);
    }
    expect(FIRST_MAP).toBe('open-field');
  });

  for (const key of ['rusher', 'turtler']) {
    it(`${key} beats Idle on each of 10 fixed seeds on ${FIRST_MAP}`, async () => {
      for (const seed of SEEDS) {
        const r = await replayOf(house(key), house('idle'), FIRST_MAP, seed);
        expect(r.result.winner, `${key} seed ${seed}: ${JSON.stringify(r.result)}`).toBe('a');
        expect(r.result.reason).toBe('base');
        expect(r.result.errors).toEqual([0, 0]);
        expect(r.result.overBudget).toEqual([0, 0]);
        expect(r.a.house).toBe(key);
      }
    }, 120_000);
  }

  it('plays from either side: Idle as side A loses to Rusher as side B', async () => {
    const r = await replayOf(house('idle'), house('rusher'), FIRST_MAP, 3);
    expect(r.result.winner).toBe('b');
  });
});
