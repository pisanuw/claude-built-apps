/**
 * What a bot sees (AC-4): its own entities, the enemy entities within the
 * vision radius of one of its entities (a hidden enemy is absent, not flagged),
 * and the ore nodes it has seen, with the amount last seen.
 */
import { isFinished, SIDE_NAMES, sees, supplyUsed, type GameState, type Order, type Side, type SideName } from './engine.ts';
import { isUnitType, RULES, type UnitType } from './rules.ts';

export interface ViewOrder {
  type: Order['t'];
  x?: number;
  y?: number;
  target?: number;
  node?: number;
}

export interface ViewUnit {
  id: number;
  type: UnitType;
  x: number;
  y: number;
  hp: number;
  order: ViewOrder;
  carry: number;
}

export interface ViewBuilding {
  id: number;
  type: 'base' | 'barracks';
  x: number;
  y: number;
  hp: number;
  done: boolean;
  /** Ticks of construction done. */
  progress: number;
  training: { type: UnitType; ticksLeft: number } | null;
}

export interface ViewEnemy {
  id: number;
  type: string;
  x: number;
  y: number;
  hp: number;
}

export interface ViewNode {
  id: number;
  x: number;
  y: number;
  amount: number;
  /** False for a node remembered from an earlier tick. */
  visible: boolean;
  seenAt: number;
}

export interface PlayerView {
  tick: number;
  side: SideName;
  ore: number;
  supply: { used: number; max: number };
  units: ViewUnit[];
  buildings: ViewBuilding[];
  enemies: ViewEnemy[];
  nodes: ViewNode[];
}

export interface StartInfo {
  side: SideName;
  map: { id: string; name: string; width: number; height: number; walls: string[] };
  start: { x: number; y: number };
  enemyStart: { x: number; y: number };
  rules: { tickCap: number; maxUnitsPerPlayer: number; units: typeof RULES.units; buildings: typeof RULES.buildings };
}

function viewOrder(o: Order): ViewOrder {
  switch (o.t) {
    case 'idle':
      return { type: 'idle' };
    case 'attack':
      return { type: 'attack', target: o.target };
    case 'mine':
      return { type: 'mine', node: o.node };
    default:
      return { type: o.t, x: o.x, y: o.y };
  }
}

export function buildView(state: GameState, side: Side): PlayerView {
  const units: ViewUnit[] = [];
  const buildings: ViewBuilding[] = [];
  const enemies: ViewEnemy[] = [];
  for (const e of state.entities) {
    if (e.side === side) {
      if (isUnitType(e.type)) units.push({ id: e.id, type: e.type, x: e.x, y: e.y, hp: e.hp, order: viewOrder(e.order), carry: e.carry });
      else
        buildings.push({
          id: e.id,
          type: e.type as 'base' | 'barracks',
          x: e.x,
          y: e.y,
          hp: e.hp,
          done: isFinished(e),
          progress: e.built,
          training: e.training ? { type: e.training.type, ticksLeft: e.training.left } : null,
        });
    } else if (sees(state, side, e)) enemies.push({ id: e.id, type: e.type, x: e.x, y: e.y, hp: e.hp });
  }
  const nodes: ViewNode[] = state.memory[side].map((m) => ({ id: m.id, x: m.x, y: m.y, amount: m.amount, visible: m.seen === state.tick, seenAt: m.seen }));
  return { tick: state.tick, side: SIDE_NAMES[side], ore: state.ore[side], supply: { used: supplyUsed(state, side), max: RULES.maxUnitsPerPlayer }, units, buildings, enemies, nodes };
}

export function startInfo(state: GameState, side: Side): StartInfo {
  const m = state.map;
  const walls: string[] = [];
  for (let y = 0; y < m.height; y++) {
    let row = '';
    for (let x = 0; x < m.width; x++) row += m.walls[y * m.width + x] ? '#' : '.';
    walls.push(row);
  }
  return {
    side: SIDE_NAMES[side],
    map: { id: m.id, name: m.name, width: m.width, height: m.height, walls },
    start: { ...m.bases[side] },
    enemyStart: { ...m.bases[1 - side] },
    rules: { tickCap: RULES.tickCap, maxUnitsPerPlayer: RULES.maxUnitsPerPlayer, units: RULES.units, buildings: RULES.buildings },
  };
}
