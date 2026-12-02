/**
 * The bot API, one entry per `api` function (AC-7: later milestones read this
 * list for the docs page and the file for coding agents, so it is exported from
 * milestone 1 and does not change). The sandbox builds `api` from the same names.
 */
export interface ApiFunction {
  name: string;
  signature: string;
  doc: string;
}

export const API_FUNCTIONS: readonly ApiFunction[] = [
  { name: 'move', signature: 'api.move(unitId, x, y)', doc: 'Walk a unit to a cell (or next to it, when the cell is a wall, a building or a node). It ignores enemies on the way.' },
  { name: 'attack', signature: 'api.attack(unitId, targetId)', doc: 'A marine or brute chases an enemy it can see and attacks it until it dies or goes out of sight.' },
  { name: 'attackMove', signature: 'api.attackMove(unitId, x, y)', doc: 'A marine or brute walks to a cell and stops to fight any enemy that comes in range.' },
  { name: 'mine', signature: 'api.mine(workerId, nodeId)', doc: 'A worker mines an ore node it has seen, carries the ore to your base and goes back, until the node is empty.' },
  { name: 'build', signature: "api.build(workerId, 'barracks', x, y)", doc: 'A worker walks next to a free cell, pays for a barracks there and builds it. Another build on the same cell resumes a site.' },
  { name: 'train', signature: "api.train(buildingId, 'worker' | 'marine' | 'brute')", doc: 'A finished base trains workers; a finished barracks trains marines and brutes. One at a time; the cost is paid at the start.' },
  { name: 'random', signature: 'api.random(n)', doc: 'A whole number from 0 to n - 1, from a source seeded by the match. The only randomness a bot has.' },
  { name: 'log', signature: 'api.log(...values)', doc: 'A line for the bot console of practice matches (at most 200 lines a match, 200 characters a line).' },
];

export const API_NAMES: readonly string[] = API_FUNCTIONS.map((f) => f.name);
