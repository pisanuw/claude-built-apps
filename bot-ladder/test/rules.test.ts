/** AC-1: rules.json holds every number the game uses, as positive integers, and the rules questions' answers. */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUILDING_TYPES, RULES, UNIT_TYPES } from '../src/core/rules.ts';

const file = JSON.parse(fs.readFileSync('src/core/rules.json', 'utf8'));
const posInt = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0;

describe('AC-1: rules.json', () => {
  it('is what the engine reads', () => {
    expect(RULES).toEqual(file);
  });

  it('every unit has hit points, vision, move speed, cost and train time; combat units have range, damage and cooldown; all positive integers', () => {
    expect(Object.keys(file.units).sort()).toEqual([...UNIT_TYPES].sort());
    for (const t of UNIT_TYPES) {
      const u = file.units[t];
      for (const k of ['hp', 'vision', 'moveTicks', 'cost', 'buildTicks']) expect(posInt(u[k]), `${t}.${k}`).toBe(true);
    }
    for (const t of ['marine', 'brute']) for (const k of ['range', 'damage', 'cooldown']) expect(posInt(file.units[t][k]), `${t}.${k}`).toBe(true);
    for (const k of ['carry', 'mineTicks']) expect(posInt(file.units.worker[k]), `worker.${k}`).toBe(true);
  });

  it('every building has hit points and vision; the barracks has a cost and a build time; the base has neither (null)', () => {
    expect(Object.keys(file.buildings).sort()).toEqual([...BUILDING_TYPES].sort());
    for (const t of BUILDING_TYPES) for (const k of ['hp', 'vision']) expect(posInt(file.buildings[t][k]), `${t}.${k}`).toBe(true);
    expect(posInt(file.buildings.barracks.cost)).toBe(true);
    expect(posInt(file.buildings.barracks.buildTicks)).toBe(true);
    expect(file.buildings.base.cost).toBeNull();
    expect(file.buildings.base.buildTicks).toBeNull();
  });

  it('holds the fuel per tick, the memory limit, the tick cap and the other limits, as positive integers', () => {
    for (const k of ['tickCap', 'fuelPerTick', 'fuelAtLoad', 'memoryLimitBytes', 'sandboxMemoryMaxBytes', 'maxStackBytes', 'overBudgetForfeitTicks', 'maxUnitsPerPlayer', 'startOre', 'startWorkers', 'nodeOre', 'logLinesPerMatch', 'logLineChars']) {
      expect(posInt(file[k]), k).toBe(true);
    }
    expect(file.tickCap).toBe(3000);
    expect(file.memoryLimitBytes).toBe(16 * 1024 * 1024);
    // Set by the spike (AC-39 (e), build/DECISIONS.md).
    expect(file.fuelPerTick).toBe(1);
  });

  it('answers the rules questions of SPEC section 4', () => {
    const keys = ['unitsShareCell', 'walls', 'pathfinding', 'targeting', 'valueAtCap', 'baseCost', 'commandsPerTick', 'tickOrder', 'matchEnd'];
    for (const k of keys) expect(typeof file.answers[k] === 'string' && file.answers[k].length > 20, k).toBe(true);
    expect(file.answers.pathfinding).toMatch(/up, right, down, left/);
    expect(file.answers.targeting).toMatch(/lower entity id/);
  });

  it('keeps the round cap and the cross-ladder budget out (they belong in limits.json, milestone 4)', () => {
    for (const k of Object.keys(file)) expect(k, k).not.toMatch(/^(round|matchesPer|daily|crossLadder|ladder)/i);
  });
});
