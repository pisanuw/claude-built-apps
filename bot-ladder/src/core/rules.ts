/**
 * The game's rules, read from rules.json (AC-1). Every tunable number lives in
 * the file; code reads it from here. rules.json is fixed after milestone 1,
 * except by a change request, because every replay carries its hash (AC-6).
 */
import rulesJson from './rules.json' with { type: 'json' };

export type UnitType = 'worker' | 'marine' | 'brute';
export type BuildingType = 'base' | 'barracks';
export type EntityType = UnitType | BuildingType;

export interface UnitRules {
  hp: number;
  vision: number;
  moveTicks: number;
  cost: number;
  buildTicks: number;
  trainedAt: BuildingType;
  carry?: number;
  mineTicks?: number;
  range?: number;
  damage?: number;
  cooldown?: number;
}

export interface BuildingRules {
  hp: number;
  vision: number;
  cost: number | null;
  buildTicks: number | null;
  builtBy?: UnitType;
  trains: UnitType[];
}

export interface Rules {
  version: number;
  tickCap: number;
  fuelPerTick: number;
  fuelAtLoad: number;
  memoryLimitBytes: number;
  sandboxMemoryMaxBytes: number;
  maxStackBytes: number;
  overBudgetForfeitTicks: number;
  maxUnitsPerPlayer: number;
  startOre: number;
  startWorkers: number;
  nodeOre: number;
  logLinesPerMatch: number;
  logLineChars: number;
  units: Record<UnitType, UnitRules>;
  buildings: Record<BuildingType, BuildingRules>;
  answers: Record<string, string>;
}

export const RULES: Rules = rulesJson as Rules;

export const UNIT_TYPES: readonly UnitType[] = ['worker', 'marine', 'brute'];
export const BUILDING_TYPES: readonly BuildingType[] = ['base', 'barracks'];
export const COMBAT_TYPES: readonly UnitType[] = ['marine', 'brute'];

export function isUnitType(t: string): t is UnitType {
  return t === 'worker' || t === 'marine' || t === 'brute';
}

export function isBuildingType(t: string): t is BuildingType {
  return t === 'base' || t === 'barracks';
}

/** Hit points, vision and (where it has one) cost of any entity type. */
export function statsOf(type: EntityType): { hp: number; vision: number; cost: number | null } {
  if (isUnitType(type)) {
    const u = RULES.units[type];
    return { hp: u.hp, vision: u.vision, cost: u.cost };
  }
  const b = RULES.buildings[type];
  return { hp: b.hp, vision: b.vision, cost: b.cost };
}

/** The canonical text of rules.json: the part of rulesSha256 that is not the map. */
export const RULES_TEXT: string = JSON.stringify(rulesJson);
