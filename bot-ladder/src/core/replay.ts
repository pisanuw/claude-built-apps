/**
 * The replay format (AC-6), version 1: JSON with the map, the seed, the two
 * bots' source hashes, `rulesSha256` (rules.json and the map), the accepted
 * commands per tick and the result. Re-simulating it reproduces the result and
 * the final state hash; when it does not, the replay was made with other rules.
 */
import { cloneState, forfeit, forfeitBoth, newGame, SIDE_NAMES, stateHash, step, type Command, type GameState, type Result, type Side, type SideName } from './engine.ts';
import { getMap } from './maps/index.ts';
import { RULES_TEXT } from './rules.ts';
import { sha256 } from './sha256.ts';

export interface BotRef {
  name: string;
  /** The house bot's key (`idle`, `rusher`, ...) or null for a user's bot. */
  house: string | null;
  sha256: string;
}

export interface MatchResult extends Result {
  /** Ticks on which each bot used its whole fuel budget (AC-11). */
  overBudget: [number, number];
  /** Ticks on which each bot threw (AC-13). */
  errors: [number, number];
  finalStateHash: string;
}

/** [tick, side A's accepted commands, side B's]. Only ticks with a command are written. */
export type ReplayTick = [number, Command[], Command[]];

export interface Replay {
  v: 1;
  mapId: string;
  seed: number;
  a: BotRef;
  b: BotRef;
  rulesSha256: string;
  ticks: ReplayTick[];
  /** Practice replays only: the bots' api.log lines, [tick, side, line]. A ladder replay holds none. */
  logs?: [number, SideName, string][];
  /** Practice replays only: true for a side whose log was cut off. */
  logCut?: [boolean, boolean];
  /** Practice replays only: the errors the bots threw, [tick, side, message, line]. */
  errors?: [number, SideName, string, number | null][];
  result: MatchResult;
}

/** SHA-256 of rules.json and the map: a replay made under other rules is refused (AC-6). */
export function rulesSha256(mapId: string): string {
  return sha256(`${RULES_TEXT}\n${getMap(mapId).text}`);
}

export function replayText(r: Replay): string {
  return JSON.stringify(r);
}

export function replayHash(r: Replay): string {
  return sha256(replayText(r));
}

export type Resimulated =
  | { ok: true; states: TickStates; final: GameState }
  | { ok: false; reason: 'rules' | 'mismatch' | 'format'; message: string };

/** Fast access to the state at any tick of a replay: snapshots every SNAPSHOT_EVERY ticks, stepped forward on demand. */
export const SNAPSHOT_EVERY = 50;

export class TickStates {
  private readonly snapshots: GameState[] = [];
  private readonly byTick = new Map<number, ReplayTick>();
  readonly last: number;
  private readonly replay: Replay;

  constructor(replay: Replay, snapshots: GameState[]) {
    this.replay = replay;
    this.snapshots = snapshots;
    for (const t of replay.ticks) this.byTick.set(t[0], t);
    this.last = replay.result.ticks;
  }

  /** The state at the start of tick `t` (0 to `last`). */
  at(t: number): GameState {
    const tick = Math.max(0, Math.min(this.last, Math.trunc(t)));
    let i = this.snapshots.length - 1;
    while (i > 0 && this.snapshots[i].tick > tick) i--;
    const s = cloneState(this.snapshots[i]);
    while (s.tick < tick) advance(s, this.byTick.get(s.tick));
    if (tick === this.last && this.replay.result.reason === 'forfeit') applyForfeit(s, this.replay.result);
    return s;
  }
}

function advance(s: GameState, t: ReplayTick | undefined): void {
  step(s, t ? t[1] : null, t ? t[2] : null);
}

function applyForfeit(s: GameState, r: MatchResult): void {
  if (s.result || !r.forfeit) return;
  const why = r.forfeitReason ?? 'fuel';
  if (r.forfeit === 'both') forfeitBoth(s, [why, why]);
  else if (SIDE_NAMES.includes(r.forfeit)) forfeit(s, SIDE_NAMES.indexOf(r.forfeit) as Side, why);
}

const isPair = (p: unknown): boolean => Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && Number.isInteger(p[1]);
const isBotRef = (b: unknown): boolean => {
  const r = b as BotRef;
  return !!r && typeof r === 'object' && typeof r.name === 'string' && (r.house === null || typeof r.house === 'string') && typeof r.sha256 === 'string';
};

/**
 * Everything the page reads from a replay (R1.3-7): the two bots, the result with its counts, and, when present,
 * the practice fields as lists. A saved replay comes back from the database, so it is checked like any input.
 */
function isReplay(v: unknown): v is Replay {
  const r = v as Replay;
  if (!r || typeof r !== 'object' || r.v !== 1 || typeof r.mapId !== 'string' || !Number.isInteger(r.seed) || !Array.isArray(r.ticks)) return false;
  if (!isBotRef(r.a) || !isBotRef(r.b) || typeof r.rulesSha256 !== 'string') return false;
  const res = r.result;
  if (!res || typeof res !== 'object' || !Number.isInteger(res.ticks) || !isPair(res.overBudget) || !isPair(res.errors) || typeof res.finalStateHash !== 'string') return false;
  if (r.logs !== undefined && !(Array.isArray(r.logs) && r.logs.every((l) => Array.isArray(l) && Number.isInteger(l[0]) && (l[1] === 'a' || l[1] === 'b') && typeof l[2] === 'string'))) return false;
  if (r.errors !== undefined && !(Array.isArray(r.errors) && r.errors.every((l) => Array.isArray(l) && Number.isInteger(l[0]) && (l[1] === 'a' || l[1] === 'b') && typeof l[2] === 'string' && (l[3] === null || Number.isInteger(l[3]))))) return false;
  if (r.logCut !== undefined && !(Array.isArray(r.logCut) && r.logCut.length === 2 && r.logCut.every((c) => typeof c === 'boolean'))) return false;
  return true;
}

/**
 * Plays a replay's commands again without the bots. Every recorded command
 * must be accepted again, and the result and final state hash must match.
 */
export function resimulate(replay: unknown): Resimulated {
  if (!isReplay(replay)) return { ok: false, reason: 'format', message: 'This is not a Bot Ladder replay.' };
  let expected: string;
  try {
    expected = rulesSha256(replay.mapId);
  } catch {
    return { ok: false, reason: 'rules', message: 'This replay was made with other rules' };
  }
  if (replay.rulesSha256 !== expected) return { ok: false, reason: 'rules', message: 'This replay was made with other rules' };
  const s = newGame(replay.mapId, replay.seed);
  const snapshots: GameState[] = [cloneState(s)];
  const byTick = new Map<number, ReplayTick>();
  for (const t of replay.ticks) {
    if (!Array.isArray(t) || !Number.isInteger(t[0]) || !Array.isArray(t[1]) || !Array.isArray(t[2]) || byTick.has(t[0])) return { ok: false, reason: 'format', message: 'This replay is damaged.' };
    byTick.set(t[0], t);
  }
  const end = replay.result.ticks;
  if (end < 0 || end > 100_000) return { ok: false, reason: 'format', message: 'This replay is damaged.' };
  while (s.tick < end && !s.result) {
    const t = byTick.get(s.tick);
    const out = step(s, t ? t[1] : null, t ? t[2] : null);
    if (t && (out.accepted[0].length !== t[1].length || out.accepted[1].length !== t[2].length)) return { ok: false, reason: 'mismatch', message: 'This replay was made with other rules' };
    if (s.tick % SNAPSHOT_EVERY === 0) snapshots.push(cloneState(s));
  }
  if (replay.result.reason === 'forfeit') applyForfeit(s, replay.result);
  const r = s.result;
  if (!r || r.winner !== replay.result.winner || r.reason !== replay.result.reason || r.ticks !== end || stateHash(s) !== replay.result.finalStateHash) {
    return { ok: false, reason: 'mismatch', message: 'This replay was made with other rules' };
  }
  return { ok: true, states: new TickStates(replay, snapshots), final: s };
}
