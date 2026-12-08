/**
 * The sizes at which one tick of a bot goes over its fuel for the work AC-79 names (strings and JSON spend fuel by
 * the size of what they read or make): JSON.stringify of unit-like objects, a deep copy with
 * JSON.parse(JSON.stringify(...)), and Object.keys. They follow from `src/core/limits.json`'s native fuel charges
 * and `rules.json`'s fuel a tick, run in the bot sandbox itself, so they are measured, not guessed:
 * `scripts/fuel-sizes.ts` writes them to `src/lib/fuel-sizes.json` with the hash of the constants it used, and
 * `test/m6-docs.test.ts` measures again and fails when a figure is off by more than 10% or the constants changed.
 * The /docs page reads the file (D-178).
 */
import { BotSandbox, LIMITS, RULE_LIMITS, type QuickJSFactory } from '../core/index.ts';
import { RULES } from '../core/rules.ts';
import { sha256 } from '../core/sha256.ts';

export interface FuelSizes {
  /** The hash of `LIMITS.nativeFuel` and `rules.fuelPerTick` the figures were measured with. */
  constants: string;
  stringify: number;
  deepCopy: number;
  keys: number;
}

export const FUEL_KINDS = {
  stringify: (n: number) => `var list = []; for (var i = 0; i < ${n}; i++) list.push({ id: i, type: "marine", x: i % 32, y: 3, hp: 40, order: { type: "idle" } });\nfunction onTick(v, api) { JSON.stringify(list); }`,
  deepCopy: (n: number) => `var list = []; for (var i = 0; i < ${n}; i++) list.push({ id: i, type: "marine", x: i % 32, y: 3, hp: 40, order: { type: "idle" } });\nfunction onTick(v, api) { JSON.parse(JSON.stringify(list)); }`,
  keys: (n: number) => `var o = {}; for (var i = 0; i < ${n}; i++) o["k" + i] = i;\nfunction onTick(v, api) { Object.keys(o); }`,
} as const;

export type FuelKind = keyof typeof FUEL_KINDS;

/** The hash of the constants the sizes depend on. */
export function fuelConstants(): string {
  return sha256(JSON.stringify({ nativeFuel: LIMITS.nativeFuel, fuelPerTick: RULES.fuelPerTick }));
}

/** True when a bot doing this work at size n goes over its fuel on most of 4 ticks. */
async function over(factory: QuickJSFactory, kind: FuelKind, n: number): Promise<boolean> {
  const l = BotSandbox.load(await factory(), FUEL_KINDS[kind](n), { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 100_000 } });
  if (!l.ok) throw new Error(`the measuring bot did not load at ${n}: ${l.status}`);
  try {
    let n2 = 0;
    for (let t = 0; t < 4; t++) if (l.sandbox.tick('{}').status === 'fuel') n2++;
    return n2 >= 2;
  } finally {
    l.sandbox.dispose();
  }
}

/** The smallest size at which one tick goes over its fuel, to within 2%: doubling, then halving the gap. */
export async function measureSize(factory: QuickJSFactory, kind: FuelKind): Promise<number> {
  let lo = 8;
  let hi = 16;
  while (!(await over(factory, kind, hi))) {
    lo = hi;
    hi *= 2;
    if (hi > 1 << 22) throw new Error(`${kind}: never over budget`);
  }
  while (hi - lo > Math.max(1, Math.round(lo * 0.02))) {
    const mid = Math.floor((lo + hi) / 2);
    if (await over(factory, kind, mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

export async function measureAll(factory: QuickJSFactory): Promise<FuelSizes> {
  return { constants: fuelConstants(), stringify: await measureSize(factory, 'stringify'), deepCopy: await measureSize(factory, 'deepCopy'), keys: await measureSize(factory, 'keys') };
}

/** A figure as the page says it: "about" and rounded to two significant digits. */
export function about(n: number): string {
  const d = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return (Math.round(n / d) * d).toLocaleString('en-US');
}

/** AC-79's line beside the answers. */
export function fuelLine(s: Pick<FuelSizes, 'stringify' | 'deepCopy' | 'keys'>): string {
  return `String methods, JSON.stringify, JSON.parse and the key listings (Object.keys, Object.entries, for ... in) spend fuel by the size of what they read or make, so a bot that does this on every tick can go over its time budget. One tick goes over its fuel at about ${about(s.stringify)} unit-like objects stringified, about ${about(s.deepCopy)} deep-copied with JSON.parse(JSON.stringify(...)), or about ${about(s.keys)} keys listed.`;
}
