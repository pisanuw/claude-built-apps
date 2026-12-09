/**
 * Plays one match between two bot sources in two sandboxes and writes its
 * replay (AC-2, AC-6, AC-11 to AC-13). The same function runs in the page's
 * Web Worker and, from milestone 3, on the hub.
 */
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { forfeit, forfeitBoth, newGame, SIDE_NAMES, stateHash, step, type DropReason, type GameState, type Side } from './engine.ts';
import { RULES } from './rules.ts';
import { rulesSha256, type MatchResult, type Replay, type ReplayTick } from './replay.ts';
import { LIMITS } from './limits.ts';
import { BotSandbox, RULE_LIMITS, type BotError, type CallResult, type LoadFailure, type QuickJSFactory, type SandboxLimits } from './sandbox.ts';
import { sha256 } from './sha256.ts';
import { buildView, startInfo } from './view.ts';

export interface BotSpec {
  name: string;
  source: string;
  house: string | null;
}

export interface MatchOptions {
  mapId: string;
  seed: number;
  a: BotSpec;
  b: BotSpec;
  /** Practice matches keep the bots' log lines and errors; ladder matches do not (AC-6, AC-14). */
  keepLogs: boolean;
  limits?: SandboxLimits;
  /** Called after every tick, for a progress bar; it may not change anything. */
  onTick?: (tick: number) => void;
  /** Called with each bot call's result (the spike reads fuel and timing from it). */
  onCall?: (side: Side, result: CallResult) => void;
  /**
   * Called right before and right after each bot call: its load (the source's evaluation and `onStart`) and each
   * tick. The hub's runner times the calls with it, from outside the thread (AC-46); it may not change anything.
   */
  callClock?: { start: (side: Side, kind: 'load' | 'tick') => void; end: (side: Side) => void };
  /**
   * Practice only (AC-95, CR-28): called for each command the engine drops, with the tick, the side, the command as
   * the bot sent it and the reason code. It may not change anything; the hub's runner passes none.
   */
  onDrop?: (tick: number, side: Side, raw: unknown, reason: DropReason) => void;
}

export type MatchOutcome =
  | { kind: 'replay'; replay: Replay; final: GameState }
  | { kind: 'load-error'; side: Side; status: LoadFailure['status']; error: BotError };

/**
 * Plays a match. `newModule` makes one QuickJS module for each bot, so each has
 * its own capped WebAssembly memory (sandbox.ts).
 */
export async function playMatch(newModule: QuickJSFactory, opts: MatchOptions): Promise<MatchOutcome> {
  const modules = [await newModule(), await newModule()];
  return playMatchWith(modules[0], modules[1], opts);
}

/** The match itself, synchronous, with the two bots' modules already made. */
export function playMatchWith(qa: QuickJSWASMModule, qb: QuickJSWASMModule, opts: MatchOptions): MatchOutcome {
  const state = newGame(opts.mapId, opts.seed);
  const specs = [opts.a, opts.b];
  const qjs = [qa, qb];
  const boxes: BotSandbox[] = [];
  try {
    for (const side of [0, 1] as const) {
      opts.callClock?.start(side, 'load');
      const loaded = BotSandbox.load(qjs[side], specs[side].source, { seed: opts.seed, side, info: startInfo(state, side), limits: opts.limits ?? RULE_LIMITS });
      opts.callClock?.end(side);
      if (!loaded.ok) return { kind: 'load-error', side, status: loaded.status, error: loaded.error };
      boxes.push(loaded.sandbox);
    }
    const ticks: ReplayTick[] = [];
    const logs: [number, 'a' | 'b', string][] = [];
    const errors: [number, 'a' | 'b', string, number | null][] = [];
    const overBudget: [number, number] = [0, 0];
    const fuelPerTick = (opts.limits ?? RULE_LIMITS).fuelPerTick;
    const errorCount: [number, number] = [0, 0];
    while (!state.result) {
      const order: Side[] = state.tick % 2 === 0 ? [0, 1] : [1, 0];
      const raw: [unknown[] | null, unknown[] | null] = [null, null];
      // Both bots are called on every tick before a forfeit is decided, so the order of the calls never picks the winner.
      const forfeits: ('fuel' | 'memory' | null)[] = [null, null];
      for (const side of order) {
        const view = JSON.stringify(buildView(state, side));
        opts.callClock?.start(side, 'tick');
        const r = boxes[side].tick(view);
        opts.callClock?.end(side);
        opts.onCall?.(side, r);
        if (opts.keepLogs) for (const line of r.logs) logs.push([state.tick, SIDE_NAMES[side], line]);
        if (r.status === 'ok') raw[side] = r.commands;
        else if (r.status === 'fuel') {
          overBudget[side]++;
          if (overBudget[side] >= RULES.overBudgetForfeitTicks) forfeits[side] = 'fuel';
          // A call that ran on far past its fuel (a stop swallowed by frame after frame) forfeits at once (R1.F1-1, D-50).
          else if (r.fuel > fuelPerTick + LIMITS.runOnUnits) forfeits[side] = 'fuel';
        } else if (r.status === 'memory') forfeits[side] = 'memory';
        else {
          errorCount[side]++;
          if (opts.keepLogs && errors.length < 200) errors.push([state.tick, SIDE_NAMES[side], (r.error?.message ?? 'Error').slice(0, 300), r.error?.line ?? null]);
        }
      }
      const [fa, fb] = forfeits;
      if (fa && fb) forfeitBoth(state, [fa, fb]);
      else if (fa) forfeit(state, 0, fa);
      else if (fb) forfeit(state, 1, fb);
      if (state.result) break;
      const tick = state.tick;
      const out = step(state, raw[0], raw[1]);
      if (opts.onDrop) for (const d of out.dropped) opts.onDrop(tick, d.side, d.raw, d.reason);
      if (out.accepted[0].length || out.accepted[1].length) ticks.push([tick, out.accepted[0], out.accepted[1]]);
      opts.onTick?.(state.tick);
    }
    const res = state.result as NonNullable<GameState['result']>;
    const result: MatchResult = { ...res, overBudget, errors: errorCount, finalStateHash: stateHash(state) };
    const replay: Replay = {
      v: 1,
      mapId: opts.mapId,
      seed: opts.seed,
      a: { name: opts.a.name, house: opts.a.house, sha256: sha256(opts.a.source) },
      b: { name: opts.b.name, house: opts.b.house, sha256: sha256(opts.b.source) },
      rulesSha256: rulesSha256(opts.mapId),
      ticks,
      ...(opts.keepLogs ? { logs, logCut: [boxes[0].logWasCut, boxes[1].logWasCut] as [boolean, boolean], errors } : {}),
      result,
    };
    return { kind: 'replay', replay, final: state };
  } finally {
    for (const b of boxes) b.dispose();
  }
}
