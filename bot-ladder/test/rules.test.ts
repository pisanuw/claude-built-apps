/** AC-1: rules.json holds every number the game uses, as positive integers, and the rules questions' answers. */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUILDING_TYPES, RULES, UNIT_TYPES } from '../src/core/rules.ts';
import { BotSandbox, NO_ASYNC, NO_ON_TICK_ASYNC } from '../src/core/sandbox.ts';
import { factory } from './helpers.ts';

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

describe('AC-91: the answers say what is not available, and a bot that uses each gets the words of AC-10', () => {
  const load = async (src: string) => BotSandbox.load(await factory(), src, { seed: 1, side: 0, info: {} });

  it('BigInt numbers: the answer, and a bot that uses one is refused at load with its line', async () => {
    expect(file.answers.bigint).toMatch(/BigInt numbers \(like 10n\) are not available to bots/);
    expect(await load('function onTick() {\n  var x = 10n;\n}')).toEqual({ ok: false, status: 'bigint', error: { message: 'BigInt numbers (like 10n) are not available to bots.', line: 2 } });
  });

  it('making code from a string: the answer names eval, Function and the constructor of generators, and each throws the message', async () => {
    expect(file.answers.codeFromString).toMatch(/Making code from a string is not available to bots/);
    for (const w of ['eval', 'Function', 'generators']) expect(file.answers.codeFromString).toContain(w);
    // The answer quotes the exact words a bot gets, and each of the three gets them (R2.1-3, AC-91).
    expect(file.answers.codeFromString).toContain('"Making code from a string is not available to bots"');
    for (const call of ['eval("1")', 'Function("return 1")()', '(function* () {}).constructor("yield 1")', 'new Function("x")']) {
      const l = await load(`function onTick() { ${call}; }`);
      if (!l.ok) throw new Error(JSON.stringify(l));
      expect(l.sandbox.tick('{}').error?.message, call).toBe('TypeError: Making code from a string is not available to bots');
      l.sandbox.dispose();
    }
  });

  it('Promise, async functions, await and import(): the answer, and each use gets the words of AC-10', async () => {
    for (const w of ['Promise', 'async functions', 'await', 'import()', 'not available to bots', 'runs out of memory']) expect(file.answers.async).toContain(w);
    expect(await load('async function onTick(view, api) {}')).toEqual({ ok: false, status: 'error', error: { message: NO_ON_TICK_ASYNC, line: null } });
    const l = await load('async function f() {} function onTick() { if (typeof Promise !== "undefined") throw 1; f(); }');
    if (!l.ok) throw new Error(JSON.stringify(l));
    expect(l.sandbox.tick('{}').error?.message).toBe(`TypeError: not a function. ${NO_ASYNC}`);
    l.sandbox.dispose();
    const i = await load('// async later\nfunction onTick() { import("fs"); }');
    if (!i.ok) throw new Error(JSON.stringify(i));
    expect(i.sandbox.tick('{}').error?.message).toBe(`TypeError: not a function. ${NO_ASYNC}`);
    i.sandbox.dispose();
  });

  it('the fuel answer says a tick gets between one and two units, and what array methods cost; the hidden-orders answer is there', () => {
    expect(file.answers.fuel).toMatch(/between one and two units/);
    expect(file.answers.fuel).toMatch(/spend fuel for every element/);
    expect(file.answers.hiddenOrders).toMatch(/what the bot knows/);
  });
});
