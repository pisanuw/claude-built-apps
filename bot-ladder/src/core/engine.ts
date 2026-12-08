/**
 * The deterministic game engine (US-1). Integer arithmetic only, no clock and
 * no randomness of its own: the same map, seed and commands give the same
 * states in the page, in a Web Worker and on the hub (AC-2, AC-7).
 *
 * One tick, in order (rules.json `answers.tickOrder`): the commands of the side
 * that goes first this tick are checked and applied, then the other side's;
 * then movement, combat, mining and building, production and deaths.
 */
import { getMap, type GameMap, type Point } from './maps/index.ts';
import { COMBAT_TYPES, isUnitType, RULES, statsOf, type BuildingType, type EntityType, type UnitType } from './rules.ts';
import { sha256 } from './sha256.ts';

export type Side = 0 | 1;
export const SIDE_NAMES = ['a', 'b'] as const;
export type SideName = (typeof SIDE_NAMES)[number];

export type Order =
  | { t: 'idle' }
  | { t: 'move'; x: number; y: number }
  | { t: 'attack'; target: number }
  | { t: 'attackMove'; x: number; y: number }
  | { t: 'mine'; node: number }
  | { t: 'build'; x: number; y: number };

export interface Entity {
  id: number;
  side: Side;
  type: EntityType;
  x: number;
  y: number;
  hp: number;
  /** Units: the current order. Buildings: always idle. */
  order: Order;
  moveCd: number;
  atkCd: number;
  /** Workers: ore carried. */
  carry: number;
  /** Workers: ticks of mining done on the current load. */
  work: number;
  /** Workers on a mine order: 0 going to the node, 1 mining, 2 going to the base. */
  phase: number;
  /** Buildings: ticks of construction done (equal to buildTicks when finished; the base starts finished). */
  built: number;
  /** Buildings: the unit being trained and the ticks left. */
  training: { type: UnitType; left: number } | null;
}

export interface OreNode {
  id: number;
  x: number;
  y: number;
  amount: number;
}

export interface RememberedNode {
  id: number;
  x: number;
  y: number;
  amount: number;
  seen: number;
}

export interface Result {
  winner: SideName | 'draw';
  reason: 'base' | 'cap' | 'forfeit';
  /** The tick at which the match ended (the number of ticks played). */
  ticks: number;
  /** Who forfeited; 'both' when both bots forfeit on the same tick, which is a draw. */
  forfeit: SideName | 'both' | null;
  /** Why; for 'both', 'memory' if either ran out of memory, else 'fuel'. */
  forfeitReason: 'fuel' | 'memory' | null;
  /** Each player's value at the tick cap (AC-3), else null. */
  value: [number, number] | null;
}

export interface GameState {
  map: GameMap;
  seed: number;
  tick: number;
  /** The next id of each side's units and buildings: FIRST_ENTITY_ID[side], then up by 1 (R1.2-5, R1.3-5). */
  nextIds: [number, number];
  ore: [number, number];
  /** Units and buildings, in the order they were made (each side's own ids grow along it). */
  entities: Entity[];
  /** Ore nodes still holding ore, in id order. */
  nodes: OreNode[];
  /** The nodes each side has seen, with the amount last seen (AC-4). */
  memory: [RememberedNode[], RememberedNode[]];
  /** Bumped whenever a building or a node appears or goes, so cached paths are recomputed. */
  obstacles: number;
  result: Result | null;
}

/** An accepted command, in the replay's form (AC-6). */
export type Command =
  | ['move', number, number, number]
  | ['attack', number, number]
  | ['attackMove', number, number, number]
  | ['mine', number, number]
  | ['build', number, 'barracks', number, number]
  | ['train', number, UnitType];

export const COMMAND_NAMES = ['move', 'attack', 'attackMove', 'mine', 'build', 'train'] as const;

export type DropReason =
  | 'unknown_command'
  | 'bad_arg'
  | 'unknown_id'
  | 'not_owner'
  | 'wrong_type'
  | 'out_of_map'
  | 'bad_target'
  | 'no_ore'
  | 'blocked'
  | 'busy'
  | 'supply_full'
  | 'unchanged'
  | 'superseded'
  | 'too_many';

export interface Drop {
  side: Side;
  reason: DropReason;
  /** The command's name when it had one, for the tick's log. */
  name: string;
  /** The command as the bot sent it, for MatchOptions.onDrop (AC-95, CR-28); nothing else reads it. */
  raw: unknown;
}

/** The drops a bot writer is told of (AC-95): all but `superseded` and `unchanged`. */
export type ShownDropReason = Exclude<DropReason, 'superseded' | 'unchanged'>;

/** What a sentence of DROP_SENTENCES may read: the state at the start of the drop's tick, and the bot's side. */
export interface DropContext {
  state: GameState;
  side: Side;
}

const plural = (t: string) => (t.endsWith('s') ? t : `${t}s`);
const listOf = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const argAt = (raw: unknown, i: number): unknown => (Array.isArray(raw) ? raw[i] : undefined);
const shown = (v: unknown) => (typeof v === 'string' ? JSON.stringify(v.slice(0, 20)) : typeof v === 'number' || typeof v === 'boolean' || v === null ? String(v) : typeof v);
const typeOf = (c: DropContext, id: unknown) => (isInt(id) ? findEntity(c.state, id) : undefined);
const MOVERS = (Object.keys(RULES.units) as UnitType[]).filter((t) => RULES.units[t].moveTicks);
const TRAINERS = (Object.keys(RULES.buildings) as BuildingType[]).filter((t) => RULES.buildings[t].trains.length > 0);

/**
 * The plain reason for each drop a bot writer is told of (AC-95), from the engine's reason code, the raw command and
 * the state at the tick's start. One sentence a reason; `wrong_type` and `bad_arg` say what the command needs.
 */
export const DROP_SENTENCES: Readonly<Record<ShownDropReason, (raw: unknown, c: DropContext) => string>> = {
  unknown_command: (raw) => (Array.isArray(raw) && typeof raw[0] === 'string' ? `${shown(raw[0])} is not a command; the commands are ${listOf(COMMAND_NAMES)}` : 'it is not a command: a command is a list that starts with its name'),
  bad_arg: (raw) => {
    const name = argAt(raw, 0);
    if (name === 'train') return 'train needs a building id and a unit type: worker, marine or brute';
    if (name === 'build') return "build needs a worker id, 'barracks' and the cell's x and y as whole numbers";
    if (name === 'attack') return 'attack needs your unit id and the target id as whole numbers';
    if (name === 'mine') return 'mine needs a worker id and a node id as whole numbers';
    return `${typeof name === 'string' ? name : 'the command'} needs a unit id, x and y as whole numbers`;
  },
  unknown_id: (raw) => `there is no unit or building ${shown(argAt(raw, 1))}`,
  not_owner: (raw) => `${shown(argAt(raw, 1))} is not one of your units or buildings`,
  wrong_type: (raw, c) => {
    const name = argAt(raw, 0);
    const e = typeOf(c, argAt(raw, 1));
    const t = e ? e.type : 'that';
    if (name === 'train') {
      if (!e || isUnitType(e.type)) return `a ${t} cannot train; ${listOf(TRAINERS.map(plural))} train units`;
      const trains: readonly string[] = RULES.buildings[e.type as BuildingType].trains;
      if (!trains.includes(argAt(raw, 2) as string)) return `a ${t} trains only ${listOf(trains.map(plural))}`;
      return `the ${t} is not finished yet`;
    }
    if (name === 'move') return `a ${t} cannot move; only ${listOf(MOVERS.map(plural))} move`;
    if (name === 'attackMove') return `a ${t} cannot attackMove; only ${listOf(COMBAT_TYPES.map(plural))} do`;
    if (name === 'mine') return `a ${t} cannot mine; only workers mine`;
    if (name === 'build') return `a ${t} cannot build; only workers build`;
    return `a ${t} cannot attack; only ${listOf(COMBAT_TYPES.map(plural))} attack`;
  },
  out_of_map: (raw, c) => {
    const at = argAt(raw, 0) === 'build' ? 3 : 2;
    return `${shown(argAt(raw, at))}, ${shown(argAt(raw, at + 1))} is outside the map, which is ${c.state.map.width} by ${c.state.map.height} (x and y from 0)`;
  },
  bad_target: (raw, c) => {
    if (argAt(raw, 0) === 'mine') return `your side knows no ore node ${shown(argAt(raw, 2))}`;
    if (typeOf(c, argAt(raw, 2))?.side === c.side) return `${shown(argAt(raw, 2))} is one of your own`;
    return `your side cannot see an enemy ${shown(argAt(raw, 2))} now`;
  },
  no_ore: (raw) => {
    const type = argAt(raw, 0) === 'build' ? 'barracks' : argAt(raw, 2);
    const cost = type === 'barracks' ? RULES.buildings.barracks.cost : typeof type === 'string' && isUnitType(type) ? RULES.units[type].cost : null;
    return `a ${typeof type === 'string' ? type : 'unit'} costs ${cost ?? 'more'} ore, more than you have`;
  },
  blocked: (raw) => `the cell ${shown(argAt(raw, 3))}, ${shown(argAt(raw, 4))} is a wall or taken, as far as your side knows`,
  busy: (raw, c) => `the ${typeOf(c, argAt(raw, 1))?.type ?? 'building'} is already training a unit`,
  supply_full: () => `you have ${RULES.maxUnitsPerPlayer} units, the most a player may have (units in training count)`,
  too_many: () => `only the first ${MAX_COMMANDS_PER_TICK} commands of a tick are read`,
};

/** The sentence for a drop, or null for the two a bot writer is not told of (`superseded`, `unchanged`). */
export function dropSentence(reason: DropReason, raw: unknown, c: DropContext): string | null {
  if (reason === 'superseded' || reason === 'unchanged') return null;
  return DROP_SENTENCES[reason](raw, c);
}

export interface StepOutcome {
  accepted: [Command[], Command[]];
  dropped: Drop[];
}

/** At most this many commands a side a tick are looked at; the rest are dropped as `too_many`. */
export const MAX_COMMANDS_PER_TICK = 1000;

const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
/** The cells next to a cell (Chebyshev distance 1), in a fixed order: up, right, down, left, then the corners. */
const RING: readonly (readonly [number, number])[] = [...NEIGHBOURS, [1, -1], [1, 1], [-1, 1], [-1, -1]];

export const cheb = (a: Point, b: Point): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/**
 * Ids: the ore nodes are 1 to N, and each side numbers its own units and buildings in a range of its
 * own, side A from 1,000 and side B from 361,360, in steps of one. A bot's own new ids say nothing of
 * what the hidden enemy made (AC-4, R1.2-5), and a bot that splits roles by `id % n` plays the same on
 * either side for every n up to 15 (R1.3-5, R1.F1-4 (1)). A side makes far fewer than the 360,360 ids
 * of side A's range: each id is a unit or a building, each paid for in ore.
 */
export const FIRST_ENTITY_ID = 1000;
/** Side B starts 360,360 (the least common multiple of 1 to 15) after side A, so `id % n` agrees on both sides for every n up to 15 (R1.F1-4 (1)). */
export const SIDE_B_OFFSET = 360_360;
export const FIRST_ENTITY_IDS: readonly [number, number] = [FIRST_ENTITY_ID, FIRST_ENTITY_ID + SIDE_B_OFFSET];

/** The next id for an entity of `side`. */
export function takeId(state: GameState, side: Side): number {
  const id = state.nextIds[side];
  state.nextIds[side] = id + 1;
  return id;
}

/** A new match on a map: each side has a base, rules.startWorkers workers next to it and rules.startOre ore. */
export function newGame(mapId: string, seed: number): GameState {
  const map = getMap(mapId);
  const state: GameState = {
    map,
    seed,
    tick: 0,
    nextIds: [FIRST_ENTITY_IDS[0], FIRST_ENTITY_IDS[1]],
    ore: [RULES.startOre, RULES.startOre],
    entities: [],
    nodes: [],
    memory: [[], []],
    obstacles: 0,
    result: null,
  };
  for (const side of [0, 1] as const) addEntity(state, side, 'base', map.bases[side].x, map.bases[side].y);
  map.nodes.forEach((n, i) => state.nodes.push({ id: i + 1, x: n.x, y: n.y, amount: RULES.nodeOre }));
  // Side B's workers stand where side A's stand, turned 180 degrees, so the start is fair.
  const startCells: Point[] = [];
  const a = map.bases[0];
  for (let r = 1; startCells.length < RULES.startWorkers && r < 4; r++) {
    for (let dy = -r; dy <= r && startCells.length < RULES.startWorkers; dy++) {
      for (let dx = -r; dx <= r && startCells.length < RULES.startWorkers; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const c = { x: a.x + dx, y: a.y + dy };
        const m = { x: map.width - 1 - c.x, y: map.height - 1 - c.y };
        if (staticFree(state, c) && staticFree(state, m)) startCells.push(c);
      }
    }
  }
  for (const c of startCells) {
    addEntity(state, 0, 'worker', c.x, c.y);
    addEntity(state, 1, 'worker', map.width - 1 - c.x, map.height - 1 - c.y);
  }
  updateMemory(state);
  return state;
}

function addEntity(state: GameState, side: Side, type: EntityType, x: number, y: number, built?: number): Entity {
  const e: Entity = {
    id: takeId(state, side),
    side,
    type,
    x,
    y,
    hp: statsOf(type).hp,
    order: { t: 'idle' },
    moveCd: 0,
    atkCd: 0,
    carry: 0,
    work: 0,
    phase: 0,
    built: built ?? (type === 'barracks' ? 0 : 1),
    training: null,
  };
  state.entities.push(e);
  indexes.get(state.entities)?.set(e.id, e);
  if (!isUnitType(type)) state.obstacles++;
  moved(state, e, null, e);
  return e;
}

export function isFinished(e: Entity): boolean {
  if (e.type === 'barracks') return e.built >= (RULES.buildings.barracks.buildTicks as number);
  return true;
}

const inMap = (state: GameState, x: number, y: number): boolean => x >= 0 && y >= 0 && x < state.map.width && y < state.map.height;

/** True when no wall, building or ore node stands on the cell (units are not counted). */
/**
 * Two grids kept beside each state (never inside it, so they are not part of
 * its hash or its copies): what stands still (walls, nodes, buildings),
 * rebuilt when `obstacles` changes, and which entity stands on each cell,
 * built on first use and kept up to date by every move, birth and death.
 */
interface Grids {
  obstacles: number;
  blocked: Uint8Array;
  occ: Int32Array | null;
}
const grids = new WeakMap<GameState, Grids>();

function gridsOf(state: GameState): Grids {
  let g = grids.get(state);
  if (!g || g.obstacles !== state.obstacles) {
    const { width, height } = state.map;
    const blocked = new Uint8Array(width * height);
    blocked.set(state.map.walls);
    for (const n of state.nodes) blocked[n.y * width + n.x] = 1;
    for (const e of state.entities) if (!isUnitType(e.type)) blocked[e.y * width + e.x] = 1;
    g = { obstacles: state.obstacles, blocked, occ: g?.occ ?? null };
    grids.set(state, g);
  }
  return g;
}

function occGrid(state: GameState): Int32Array {
  const g = gridsOf(state);
  if (!g.occ) {
    g.occ = new Int32Array(state.map.width * state.map.height);
    for (const e of state.entities) g.occ[e.y * state.map.width + e.x] = e.id;
  }
  return g.occ;
}

/** Keeps the occupancy grid right after an entity moves, appears (from null) or goes (to null). */
function moved(state: GameState, e: Entity, from: Point | null, to: Point | null): void {
  const g = grids.get(state);
  if (!g?.occ) return;
  const w = state.map.width;
  if (from && g.occ[from.y * w + from.x] === e.id) g.occ[from.y * w + from.x] = 0;
  if (to) g.occ[to.y * w + to.x] = e.id;
}

/** Drops the grids of a state whose entities were changed from outside the engine (a test or a measurement). */
export function resetGrids(state: GameState): void {
  grids.delete(state);
}

/** True when no wall, building or ore node stands on the cell (units are not counted). */
function staticFree(state: GameState, p: Point): boolean {
  return inMap(state, p.x, p.y) && gridsOf(state).blocked[p.y * state.map.width + p.x] === 0;
}

/**
 * True when, as far as `side` knows, nothing stands still on the cell: no wall, none of its own buildings, no
 * enemy building it sees, no ore node it remembers (R1.3-4). A build order is checked against this, not against
 * the true grid, so a dropped order tells the bot nothing it could not see; work() ends the order when the
 * worker arrives and finds the cell taken.
 */
function knownFree(state: GameState, side: Side, x: number, y: number): boolean {
  if (!inMap(state, x, y) || state.map.walls[y * state.map.width + x]) return false;
  for (const e of state.entities) {
    if (isUnitType(e.type) || e.x !== x || e.y !== y) continue;
    if (e.side === side || sees(state, side, e)) return false;
  }
  for (const m of state.memory[side]) if (m.x === x && m.y === y) return false;
  return true;
}

/** The node as `side` remembers it (seen now, or last seen), or undefined. */
function rememberedNode(state: GameState, side: Side, id: number): RememberedNode | undefined {
  for (const m of state.memory[side]) if (m.id === id) return m;
  return undefined;
}

function occupant(state: GameState, x: number, y: number): Entity | undefined {
  if (!inMap(state, x, y)) return undefined;
  const id = occGrid(state)[y * state.map.width + x];
  return id ? findEntity(state, id) : undefined;
}

/**
 * An index of the entities by id, kept beside each list (a death makes a new list; a birth is added).
 * Rebuilt when its size is not the list's, as after a test pushes an entity of its own.
 */
const indexes = new WeakMap<Entity[], Map<number, Entity>>();

export function findEntity(state: GameState, id: number): Entity | undefined {
  const list = state.entities;
  let index = indexes.get(list);
  if (!index || index.size !== list.length) {
    index = new Map(list.map((e) => [e.id, e]));
    indexes.set(list, index);
  }
  return index.get(id);
}

function findNode(state: GameState, id: number): OreNode | undefined {
  for (const n of state.nodes) if (n.id === id) return n;
  return undefined;
}

/** True when an entity of `side` sees the point (Chebyshev distance within its vision radius; walls do not block). */
export function sees(state: GameState, side: Side, p: Point): boolean {
  for (const e of state.entities) if (e.side === side && cheb(e, p) <= statsOf(e.type).vision) return true;
  return false;
}

/** The cells a player sees at this tick: 1 where seen, row-major (AC-7: the vision overlay of milestone 2 reads it). */
export function visibleCells(state: GameState, side: Side): Uint8Array {
  const { width, height } = state.map;
  const out = new Uint8Array(width * height);
  for (const e of state.entities) {
    if (e.side !== side) continue;
    const r = statsOf(e.type).vision;
    for (let y = Math.max(0, e.y - r); y <= Math.min(height - 1, e.y + r); y++) {
      for (let x = Math.max(0, e.x - r); x <= Math.min(width - 1, e.x + r); x++) out[y * width + x] = 1;
    }
  }
  return out;
}

function updateMemory(state: GameState): void {
  for (const side of [0, 1] as const) {
    const kept: RememberedNode[] = [];
    const known = new Map(state.memory[side].map((m) => [m.id, m]));
    for (const n of state.nodes) {
      if (sees(state, side, n)) kept.push({ id: n.id, x: n.x, y: n.y, amount: n.amount, seen: state.tick });
      else {
        const m = known.get(n.id);
        if (m) kept.push(m);
      }
    }
    // A remembered node that is gone stays remembered until its cell is seen again.
    for (const m of state.memory[side]) {
      if (state.nodes.some((n) => n.id === m.id)) continue;
      if (!sees(state, side, m)) kept.push(m);
    }
    kept.sort((p, q) => p.id - q.id);
    state.memory[side] = kept;
  }
}

// ---- Commands ---------------------------------------------------------------

interface Checked {
  ok: true;
  /** The command as the bot sent it (AC-95). */
  raw?: unknown;
  /** The entity the command is for: at most one command an entity a tick. */
  key: number;
  cmd: Command;
}

type CheckResult = Checked | { ok: false; reason: DropReason; name: string };

function drop(reason: DropReason, name: string): CheckResult {
  return { ok: false, reason, name };
}

function ownUnit(state: GameState, side: Side, id: unknown, name: string, types: readonly UnitType[]): Entity | CheckResult {
  if (!isInt(id)) return drop('bad_arg', name);
  const e = findEntity(state, id);
  if (!e) return drop('unknown_id', name);
  if (e.side !== side) return drop('not_owner', name);
  if (!(types as readonly string[]).includes(e.type)) return drop('wrong_type', name);
  return e;
}

const isCheck = (v: Entity | CheckResult): v is CheckResult => 'ok' in v;

/** Checks one raw command from a bot against the state at the tick's start (AC-5). Never throws. */
export function checkCommand(state: GameState, side: Side, raw: unknown): CheckResult {
  if (!Array.isArray(raw) || typeof raw[0] !== 'string') return drop('unknown_command', '');
  const name = raw[0];
  if (!(COMMAND_NAMES as readonly string[]).includes(name)) return drop('unknown_command', name.slice(0, 20));
  if (name === 'move' || name === 'attackMove') {
    const e = ownUnit(state, side, raw[1], name, name === 'move' ? ['worker', 'marine', 'brute'] : COMBAT_TYPES);
    if (isCheck(e)) return e;
    if (!isInt(raw[2]) || !isInt(raw[3])) return drop('bad_arg', name);
    if (!inMap(state, raw[2], raw[3])) return drop('out_of_map', name);
    return { ok: true, key: e.id, cmd: [name, e.id, raw[2], raw[3]] as Command };
  }
  if (name === 'attack') {
    const e = ownUnit(state, side, raw[1], name, COMBAT_TYPES);
    if (isCheck(e)) return e;
    if (!isInt(raw[2])) return drop('bad_arg', name);
    const t = findEntity(state, raw[2]);
    if (!t || t.side === side || !sees(state, side, t)) return drop('bad_target', name);
    return { ok: true, key: e.id, cmd: ['attack', e.id, t.id] };
  }
  if (name === 'mine') {
    const e = ownUnit(state, side, raw[1], name, ['worker']);
    if (isCheck(e)) return e;
    if (!isInt(raw[2])) return drop('bad_arg', name);
    // Checked against what the side remembers, not the true list (R1.3-4): a node emptied out of sight is still
    // a target; the worker walks to it and the order ends when the side sees it is gone (movementGoals).
    const n = rememberedNode(state, side, raw[2]);
    if (!n) return drop('bad_target', name);
    return { ok: true, key: e.id, cmd: ['mine', e.id, n.id] };
  }
  if (name === 'build') {
    const e = ownUnit(state, side, raw[1], name, ['worker']);
    if (isCheck(e)) return e;
    if (raw[2] !== 'barracks' || !isInt(raw[3]) || !isInt(raw[4])) return drop('bad_arg', name);
    const x = raw[3];
    const y = raw[4];
    if (!inMap(state, x, y)) return drop('out_of_map', name);
    const there = occupant(state, x, y);
    const resuming = there && there.side === side && there.type === 'barracks' && !isFinished(there);
    if (!resuming) {
      if (!knownFree(state, side, x, y)) return drop('blocked', name);
      if (state.ore[side] < (RULES.buildings.barracks.cost as number)) return drop('no_ore', name);
    }
    return { ok: true, key: e.id, cmd: ['build', e.id, 'barracks', x, y] };
  }
  // train
  if (!isInt(raw[1])) return drop('bad_arg', name);
  const b = findEntity(state, raw[1]);
  if (!b) return drop('unknown_id', name);
  if (b.side !== side) return drop('not_owner', name);
  const type = raw[2];
  if (typeof type !== 'string' || !isUnitType(type)) return drop('bad_arg', name);
  if (isUnitType(b.type) || !RULES.buildings[b.type as BuildingType].trains.includes(type) || !isFinished(b)) return drop('wrong_type', name);
  if (b.training) return drop('busy', name);
  if (state.ore[side] < RULES.units[type].cost) return drop('no_ore', name);
  if (supplyUsed(state, side) >= RULES.maxUnitsPerPlayer) return drop('supply_full', name);
  return { ok: true, key: b.id, cmd: ['train', b.id, type] };
}

/** Living units plus units in training. */
export function supplyUsed(state: GameState, side: Side): number {
  let n = 0;
  for (const e of state.entities) {
    if (e.side !== side) continue;
    if (isUnitType(e.type)) n++;
    else if (e.training) n++;
  }
  return n;
}

function orderOf(cmd: Command): Order | null {
  switch (cmd[0]) {
    case 'move':
      return { t: 'move', x: cmd[2], y: cmd[3] };
    case 'attack':
      return { t: 'attack', target: cmd[2] };
    case 'attackMove':
      return { t: 'attackMove', x: cmd[2], y: cmd[3] };
    case 'mine':
      return { t: 'mine', node: cmd[2] };
    case 'build':
      return { t: 'build', x: cmd[3], y: cmd[4] };
    default:
      return null;
  }
}

export function sameOrder(a: Order, b: Order): boolean {
  if (a.t !== b.t) return false;
  switch (a.t) {
    case 'idle':
      return true;
    case 'attack':
      return a.target === (b as typeof a).target;
    case 'mine':
      return a.node === (b as typeof a).node;
    default:
      return a.x === (b as typeof a).x && a.y === (b as typeof a).y;
  }
}

function applySide(state: GameState, side: Side, raw: readonly unknown[] | null, out: StepOutcome): void {
  if (!raw) return;
  const winners = new Map<number, Checked>();
  const order: number[] = [];
  raw.forEach((r, i) => {
    if (i >= MAX_COMMANDS_PER_TICK) {
      out.dropped.push({ side, reason: 'too_many', name: '', raw: r });
      return;
    }
    const c = checkCommand(state, side, r);
    if (!c.ok) {
      out.dropped.push({ side, reason: c.reason, name: c.name, raw: r });
      return;
    }
    c.raw = r;
    const prev = winners.get(c.key);
    if (prev) out.dropped.push({ side, reason: 'superseded', name: prev.cmd[0], raw: prev.raw });
    else order.push(c.key);
    winners.set(c.key, c);
  });
  for (const key of order) {
    const c = winners.get(key) as Checked;
    const e = findEntity(state, key) as Entity;
    if (c.cmd[0] === 'train') {
      // Checked again: an earlier train this tick may have spent the ore or the last supply.
      const type = c.cmd[2];
      if (state.ore[side] < RULES.units[type].cost) {
        out.dropped.push({ side, reason: 'no_ore', name: 'train', raw: c.raw });
        continue;
      }
      if (supplyUsed(state, side) >= RULES.maxUnitsPerPlayer) {
        out.dropped.push({ side, reason: 'supply_full', name: 'train', raw: c.raw });
        continue;
      }
      state.ore[side] -= RULES.units[type].cost;
      e.training = { type, left: RULES.units[type].buildTicks };
      out.accepted[side].push(c.cmd);
      continue;
    }
    const next = orderOf(c.cmd) as Order;
    if (sameOrder(e.order, next)) {
      out.dropped.push({ side, reason: 'unchanged', name: c.cmd[0], raw: c.raw });
      continue;
    }
    e.order = next;
    if (next.t === 'mine') {
      e.phase = e.carry >= (RULES.units.worker.carry as number) ? 2 : 0;
      e.work = 0;
    }
    out.accepted[side].push(c.cmd);
  }
}

// ---- Paths ------------------------------------------------------------------

/** Scratch space for the searches, reused between calls: a cell's distance is valid only when its stamp is the current search's. */
let scratch: { size: number; dist: Int32Array; stamp: Int32Array; qx: Int32Array; qy: Int32Array; gen: number } | null = null;

/** For a test only: sets the path search's stamp counter, so the wrap at 2^31 can be reached. Returns the counter before. */
export function setPathSearchCounter(n: number): number {
  const before = scratch?.gen ?? 0;
  if (scratch) scratch.gen = n;
  return before;
}

interface PathInfo {
  /** Distance from the unit's cell to the nearest goal, or -1 when no goal can be reached. */
  here: number;
  /** The distances of the cells up, right, down and left of the unit (-1: off the map, blocked, unreachable or farther than here + 1). */
  nb: [number, number, number, number];
}

/**
 * A breadth-first search from the goals over open ground (walls, buildings and
 * nodes block; units do not), stopped once every cell no farther than the
 * unit's own has its distance. That gives the same first step as a search of
 * the whole map, for a fraction of the cells when the goal is near.
 */
function pathInfo(state: GameState, from: Point, goals: Point[]): PathInfo {
  const { width, height } = state.map;
  const size = width * height;
  if (!scratch || scratch.size < size) scratch = { size, dist: new Int32Array(size), stamp: new Int32Array(size), qx: new Int32Array(size), qy: new Int32Array(size), gen: 0 };
  const sc = scratch;
  // The stamps are 32-bit: before the counter would wrap (after 2^31 searches in one long-lived process), clear them and start again.
  if (sc.gen >= 0x7fffffff) {
    sc.stamp.fill(0);
    sc.gen = 0;
  }
  sc.gen++;
  const gen = sc.gen;
  const { dist, stamp, qx, qy } = sc;
  const blocked = gridsOf(state).blocked;
  const target = from.y * width + from.x;
  let head = 0;
  let tail = 0;
  let stopAt = -1;
  for (const g of goals) {
    const i = g.y * width + g.x;
    if (blocked[i] || stamp[i] === gen) continue;
    stamp[i] = gen;
    dist[i] = 0;
    qx[tail] = g.x;
    qy[tail++] = g.y;
    if (i === target) stopAt = 0;
  }
  while (head < tail) {
    const x = qx[head];
    const y = qy[head++];
    const d = dist[y * width + x];
    if (stopAt >= 0 && d >= stopAt) break;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const j = ny * width + nx;
      if (blocked[j] || stamp[j] === gen) continue;
      stamp[j] = gen;
      dist[j] = d + 1;
      qx[tail] = nx;
      qy[tail++] = ny;
      if (j === target && stopAt < 0) stopAt = d + 1;
    }
  }
  const at = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= width || y >= height) return -1;
    const i = y * width + x;
    return stamp[i] === gen ? dist[i] : -1;
  };
  return { here: at(from.x, from.y), nb: [at(from.x, from.y - 1), at(from.x + 1, from.y), at(from.x, from.y + 1), at(from.x - 1, from.y)] };
}

/** The open cells next to a point (Chebyshev distance 1), as goals for "go next to it". */
function ringGoals(state: GameState, p: Point): Point[] {
  const out: Point[] = [];
  for (const [dx, dy] of RING) {
    const q = { x: p.x + dx, y: p.y + dy };
    if (staticFree(state, q)) out.push(q);
  }
  return out;
}

/** The cells one step closer to the goals, in the order up, right, down, left. */
function shortestSteps(from: Point, p: PathInfo): Point[] {
  const out: Point[] = [];
  if (p.here <= 0) return out;
  NEIGHBOURS.forEach(([dx, dy], k) => {
    if (p.nb[k] === p.here - 1) out.push({ x: from.x + dx, y: from.y + dy });
  });
  return out;
}

export type Step = Point | { swap: Entity; x: number; y: number } | 'wait' | null;

/**
 * One step along a shortest path to the goals: the first of up, right, down,
 * left that is one closer and free. When every such cell holds a unit, an
 * idle friendly unit there, or a friendly unit whose own shortest step is this
 * unit's cell (two workers meeting head-on), swaps with it; otherwise a free cell no farther from the goals is
 * taken (up, right, down, left), and if there is none the unit waits. Returns
 * null when there is no path at all, and the unit's own cell when it is a goal.
 */
function stepToward(state: GameState, e: Entity, goals: Point[]): Step {
  if (goals.length === 0) return null;
  const p = pathInfo(state, e, goals);
  if (p.here === 0) return { x: e.x, y: e.y };
  if (p.here === -1) {
    // Standing where no path reaches (a building appeared under it): any open neighbour that has one.
    for (let k = 0; k < 4; k++) {
      const [dx, dy] = NEIGHBOURS[k];
      if (p.nb[k] >= 0 && !occupant(state, e.x + dx, e.y + dy)) return { x: e.x + dx, y: e.y + dy };
    }
    return null;
  }
  const steps = shortestSteps(e, p);
  for (const c of steps) if (!occupant(state, c.x, c.y)) return c;
  for (const c of steps) {
    const f = occupant(state, c.x, c.y) as Entity;
    if (f.side !== e.side || !isUnitType(f.type)) continue;
    // An idle friendly unit in the way is pushed: it takes this unit's cell.
    if (f.order.t === 'idle') return { swap: f, x: c.x, y: c.y };
    if (f.moveCd > 0) continue;
    const fGoals = movementGoals(state, f);
    if (!fGoals || fGoals.length === 0) continue;
    if (shortestSteps(f, pathInfo(state, f, fGoals)).some((q) => q.x === e.x && q.y === e.y)) return { swap: f, x: c.x, y: c.y };
  }
  for (let k = 0; k < 4; k++) {
    const [dx, dy] = NEIGHBOURS[k];
    const q = { x: e.x + dx, y: e.y + dy };
    if (p.nb[k] >= 0 && p.nb[k] <= p.here && !occupant(state, q.x, q.y) && staticFree(state, q)) return q;
  }
  return 'wait';
}

// ---- The tick ---------------------------------------------------------------

function enemyInRange(state: GameState, e: Entity, range: number): Entity | null {
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const o of state.entities) {
    if (o.side === e.side || o.hp <= 0) continue;
    const d = cheb(e, o);
    if (d <= range && d < bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
}

function ownBase(state: GameState, side: Side): Entity | undefined {
  return state.entities.find((e) => e.side === side && e.type === 'base');
}

/** Where a unit wants to go this tick: the goal cells, or null to stay. Finishes orders that are done. */
function movementGoals(state: GameState, e: Entity): Point[] | null {
  const o = e.order;
  switch (o.t) {
    case 'idle':
      return null;
    case 'move': {
      if (e.x === o.x && e.y === o.y) {
        e.order = { t: 'idle' };
        return null;
      }
      if (staticFree(state, o)) return [{ x: o.x, y: o.y }];
      if (cheb(e, o) <= 1) {
        e.order = { t: 'idle' };
        return null;
      }
      return ringGoals(state, o);
    }
    case 'attackMove': {
      const range = RULES.units[e.type as UnitType].range as number;
      if (enemyInRange(state, e, range)) return null;
      if (e.x === o.x && e.y === o.y) {
        e.order = { t: 'idle' };
        return null;
      }
      if (staticFree(state, o)) return [{ x: o.x, y: o.y }];
      if (cheb(e, o) <= 1) {
        e.order = { t: 'idle' };
        return null;
      }
      return ringGoals(state, o);
    }
    case 'attack': {
      const t = findEntity(state, o.target);
      if (!t || t.hp <= 0 || !sees(state, e.side, t)) {
        e.order = { t: 'idle' };
        return null;
      }
      if (cheb(e, t) <= (RULES.units[e.type as UnitType].range as number)) return null;
      return ringGoals(state, t);
    }
    case 'mine': {
      if (e.phase === 2) {
        const base = ownBase(state, e.side);
        if (!base) {
          e.order = { t: 'idle' };
          return null;
        }
        return cheb(e, base) <= 1 ? null : ringGoals(state, base);
      }
      const n = findNode(state, o.node);
      if (!n) {
        if (e.carry > 0) {
          e.phase = 2;
          return movementGoals(state, e);
        }
        // Gone, but the side may not know yet: walk to where it remembers the node (R1.3-4). Its memory drops the
        // node once the cell is seen, and then the order ends.
        const m = rememberedNode(state, e.side, o.node);
        if (!m) {
          e.order = { t: 'idle' };
          return null;
        }
        return ringGoals(state, m);
      }
      if (cheb(e, n) <= 1) return null;
      e.phase = 0;
      return ringGoals(state, n);
    }
    case 'build': {
      const d = cheb(e, o);
      if (d === 1) return null;
      return ringGoals(state, o);
    }
  }
}

function movement(state: GameState): void {
  for (const e of state.entities) {
    if (!isUnitType(e.type)) continue;
    if (e.moveCd > 0) e.moveCd--;
    const goals = movementGoals(state, e);
    if (!goals || e.moveCd > 0) continue;
    const next = stepToward(state, e, goals);
    if (next === null) {
      if (e.order.t !== 'mine' && e.order.t !== 'attack') e.order = { t: 'idle' };
      continue;
    }
    if (next === 'wait' || (next.x === e.x && next.y === e.y)) continue;
    const from = { x: e.x, y: e.y };
    if ('swap' in next) {
      const f = next.swap;
      f.x = from.x;
      f.y = from.y;
      f.moveCd = RULES.units[f.type as UnitType].moveTicks;
      e.x = next.x;
      e.y = next.y;
      moved(state, f, null, f);
      moved(state, e, null, e);
    } else {
      e.x = next.x;
      e.y = next.y;
      moved(state, e, from, e);
    }
    e.moveCd = RULES.units[e.type as UnitType].moveTicks;
  }
}

function combat(state: GameState): void {
  for (const e of state.entities) {
    if (e.type !== 'marine' && e.type !== 'brute') continue;
    if (e.atkCd > 0) e.atkCd--;
    if (e.atkCd > 0) continue;
    const u = RULES.units[e.type];
    const range = u.range as number;
    let target: Entity | null = null;
    if (e.order.t === 'attack') {
      const t = findEntity(state, e.order.target);
      if (t && t.hp > 0 && cheb(e, t) <= range) target = t;
    } else if (e.order.t !== 'move') {
      target = enemyInRange(state, e, range);
    }
    if (!target) continue;
    target.hp -= u.damage as number;
    e.atkCd = u.cooldown as number;
  }
}

function work(state: GameState): void {
  const cap = RULES.units.worker.carry as number;
  const mineTicks = RULES.units.worker.mineTicks as number;
  for (const e of state.entities) {
    if (e.type !== 'worker') continue;
    const o = e.order;
    if (o.t === 'mine') {
      if (e.phase === 2) {
        const base = ownBase(state, e.side);
        if (base && cheb(e, base) <= 1) {
          state.ore[e.side] += e.carry;
          e.carry = 0;
          e.phase = 0;
          // The worker goes back for more while its side still remembers the node (R1.3-4).
          if (!rememberedNode(state, e.side, o.node)) e.order = { t: 'idle' };
        }
        continue;
      }
      const n = findNode(state, o.node);
      if (!n || cheb(e, n) > 1) continue;
      e.phase = 1;
      e.work++;
      if (e.work >= mineTicks) {
        const take = Math.min(cap - e.carry, n.amount);
        e.carry += take;
        n.amount -= take;
        e.work = 0;
        e.phase = 2;
      }
    } else if (o.t === 'build') {
      if (cheb(e, o) !== 1) continue;
      const site = occupant(state, o.x, o.y);
      if (!site) {
        if (!staticFree(state, o) || state.ore[e.side] < (RULES.buildings.barracks.cost as number)) {
          e.order = { t: 'idle' };
          continue;
        }
        state.ore[e.side] -= RULES.buildings.barracks.cost as number;
        insertEntity(state, e.side, 'barracks', o.x, o.y);
        continue;
      }
      if (site.side !== e.side || site.type !== 'barracks' || isFinished(site)) {
        // A unit standing on the cell: wait for it to move; anything else ends the order.
        if (isUnitType(site.type)) continue;
        e.order = { t: 'idle' };
        continue;
      }
      site.built++;
      if (isFinished(site)) e.order = { t: 'idle' };
    }
  }
}

/** Adds an entity created during the tick, at the end of the list. */
function insertEntity(state: GameState, side: Side, type: EntityType, x: number, y: number): Entity {
  return addEntity(state, side, type, x, y);
}

function production(state: GameState): void {
  const made: Array<[Side, UnitType, Point]> = [];
  for (const e of state.entities) {
    if (!e.training) continue;
    if (e.training.left > 0) e.training.left--;
    if (e.training.left > 0) continue;
    let spot: Point | null = null;
    for (const [dx, dy] of RING) {
      const q = { x: e.x + dx, y: e.y + dy };
      if (staticFree(state, q) && !occupant(state, q.x, q.y) && !made.some(([, , p]) => p.x === q.x && p.y === q.y)) {
        spot = q;
        break;
      }
    }
    if (!spot) continue;
    made.push([e.side, e.training.type, spot]);
    e.training = null;
  }
  for (const [side, type, p] of made) insertEntity(state, side, type, p.x, p.y);
}

function deaths(state: GameState): void {
  const before = state.entities.length;
  const buildingsBefore = state.entities.filter((e) => !isUnitType(e.type)).length;
  for (const e of state.entities) if (e.hp <= 0) moved(state, e, e, null);
  state.entities = state.entities.filter((e) => e.hp > 0);
  if (state.entities.length !== before && state.entities.filter((e) => !isUnitType(e.type)).length !== buildingsBefore) state.obstacles++;
  const nodes = state.nodes.length;
  state.nodes = state.nodes.filter((n) => n.amount > 0);
  if (state.nodes.length !== nodes) state.obstacles++;
}

/** A player's value at the tick cap (AC-3): the ore cost of living units and finished barracks, plus the bank. */
export function playerValue(state: GameState, side: Side): number {
  let v = state.ore[side];
  for (const e of state.entities) {
    if (e.side !== side) continue;
    if (isUnitType(e.type)) v += RULES.units[e.type].cost;
    else if (e.type === 'barracks' && isFinished(e)) v += RULES.buildings.barracks.cost as number;
  }
  return v;
}

function checkEnd(state: GameState): void {
  const aBase = ownBase(state, 0);
  const bBase = ownBase(state, 1);
  if (!aBase || !bBase) {
    const winner = !aBase && !bBase ? 'draw' : aBase ? 'a' : 'b';
    state.result = { winner, reason: 'base', ticks: state.tick, forfeit: null, forfeitReason: null, value: null };
    return;
  }
  if (state.tick >= RULES.tickCap) {
    const value: [number, number] = [playerValue(state, 0), playerValue(state, 1)];
    const winner = value[0] === value[1] ? 'draw' : value[0] > value[1] ? 'a' : 'b';
    state.result = { winner, reason: 'cap', ticks: state.tick, forfeit: null, forfeitReason: null, value };
  }
}

/** The side whose commands are applied first at this tick: A on even ticks, B on odd ticks. */
export const firstSide = (tick: number): Side => ((tick & 1) === 0 ? 0 : 1);

/**
 * Plays one tick. `raw` holds each side's commands as the bot gave them (null
 * when the bot's tick was discarded). Never throws on any input (AC-5).
 */
export function step(state: GameState, rawA: readonly unknown[] | null, rawB: readonly unknown[] | null): StepOutcome {
  const out: StepOutcome = { accepted: [[], []], dropped: [] };
  if (state.result) return out;
  const first = firstSide(state.tick);
  const raws = [rawA, rawB];
  applySide(state, first, raws[first], out);
  applySide(state, (1 - first) as Side, raws[1 - first], out);
  movement(state);
  combat(state);
  work(state);
  production(state);
  deaths(state);
  state.tick++;
  updateMemory(state);
  checkEnd(state);
  return out;
}

/** Ends the match with a forfeit by `side` at the current tick. */
export function forfeit(state: GameState, side: Side, reason: 'fuel' | 'memory'): void {
  if (state.result) return;
  state.result = { winner: SIDE_NAMES[1 - side], reason: 'forfeit', ticks: state.tick, forfeit: SIDE_NAMES[side], forfeitReason: reason, value: null };
}

/** Both bots forfeit on the same tick: a draw, as two bases falling on one tick is (AC-3). */
export function forfeitBoth(state: GameState, reasons: ['fuel' | 'memory', 'fuel' | 'memory']): void {
  if (state.result) return;
  const why = reasons[0] === 'memory' || reasons[1] === 'memory' ? 'memory' : 'fuel';
  state.result = { winner: 'draw', reason: 'forfeit', ticks: state.tick, forfeit: 'both', forfeitReason: why, value: null };
}

/** A deep copy that shares only the immutable map. */
export function cloneState(s: GameState): GameState {
  return {
    map: s.map,
    seed: s.seed,
    tick: s.tick,
    nextIds: [s.nextIds[0], s.nextIds[1]],
    ore: [s.ore[0], s.ore[1]],
    entities: s.entities.map((e) => ({ ...e, order: { ...e.order }, training: e.training ? { ...e.training } : null })),
    nodes: s.nodes.map((n) => ({ ...n })),
    memory: [s.memory[0].map((m) => ({ ...m })), s.memory[1].map((m) => ({ ...m }))],
    obstacles: s.obstacles,
    result: s.result ? { ...s.result, value: s.result.value ? [s.result.value[0], s.result.value[1]] : null } : null,
  };
}

function orderKey(o: Order): (string | number)[] {
  switch (o.t) {
    case 'idle':
      return ['idle'];
    case 'attack':
      return ['attack', o.target];
    case 'mine':
      return ['mine', o.node];
    default:
      return [o.t, o.x, o.y];
  }
}

/** The state as canonical JSON (fixed field order), for the final state hash (AC-6). */
export function stateText(s: GameState): string {
  return JSON.stringify([
    s.map.id,
    s.seed,
    s.tick,
    s.nextIds,
    s.ore,
    s.entities.map((e) => [e.id, e.side, e.type, e.x, e.y, e.hp, orderKey(e.order), e.moveCd, e.atkCd, e.carry, e.work, e.phase, e.built, e.training ? [e.training.type, e.training.left] : null]),
    s.nodes.map((n) => [n.id, n.x, n.y, n.amount]),
    s.memory.map((m) => m.map((r) => [r.id, r.x, r.y, r.amount, r.seen])),
    s.result,
  ]);
}

export function stateHash(s: GameState): string {
  return sha256(stateText(s));
}
