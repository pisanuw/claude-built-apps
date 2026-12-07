/**
 * AC-39 (e)'s worst legal match, as the spike plays it (bot-ladder/scripts/spike.ts): the worst bot gives every own
 * unit a new far move each tick and burns the rest of its fuel in a loop; each side starts with 40 units on its own
 * half (`fillTo40`), out of each other's range, so all 40 live for 3,000 ticks. `playWorst` is playMatchWith's loop
 * from that start, with the same call hooks, so the runner's thread clock times it as it times any match (AC-59,
 * R3b.1-6 (3)). Mounted with probe.ts; never in the image. The core is imported from BL_ROOT, as probe.ts does.
 */
import type * as Core from '../../../bot-ladder/src/core/index.ts';

const ROOT = process.env.BL_ROOT ?? '/app';
const core = (await import(`${ROOT}/bot-ladder/src/core/index.ts`)) as typeof Core;

/** The burn that keeps the worst bot at 96% of its fuel with no call over it (probe.ts's suite worst-burn, D-109; found again after m3b's fix was merged, D-136: 4,218 before). */
export const WORST_BURN = 3750;

export const worstBot = (burn: number): string => `
var info = null, flip = 0;
function onStart(i) { info = i; }
function onTick(view, api) {
  flip++;
  var b = null;
  for (var i = 0; i < view.buildings.length; i++) if (view.buildings[i].type === 'base') b = view.buildings[i];
  if (b && !b.training && view.ore >= 50) api.train(b.id, 'worker');
  for (var j = 0; j < view.units.length; j++) {
    var u = view.units[j];
    var x = (u.id * 7 + flip * 13) % info.map.width, y = (u.id * 11 + flip * 5) % info.map.height;
    var sum = x + y, lim = info.map.width + info.map.height;
    if (info.side === 'a' && sum > lim / 2 - 7) { x = Math.max(0, x - (sum - (lim / 2 - 7))); }
    if (info.side === 'b' && sum < lim / 2 + 5) { x = Math.min(info.map.width - 1, x + ((lim / 2 + 5) - sum)); }
    api.move(u.id, x, y);
  }
  var s = 0; for (var k = 0; k < ${burn}; k++) s = (s + k) | 0;
}`;

function fillTo40(state: Core.GameState): void {
  const { width, height } = state.map;
  for (const side of [0, 1] as const) {
    let count = state.entities.filter((e) => e.side === side && (e.type === 'worker' || e.type === 'marine' || e.type === 'brute')).length;
    const base = state.map.bases[side];
    for (let r = 1; r < 12 && count < 40; r++) for (let dy = -r; dy <= r && count < 40; dy++) for (let dx = -r; dx <= r && count < 40; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = base.x + dx;
      const y = base.y + dy;
      if (x < 0 || y < 0 || x >= width || y >= height || state.map.walls[y * width + x]) continue;
      if (side === 0 ? x + y > (width + height) / 2 - 7 : x + y < (width + height) / 2 + 5) continue;
      if (state.entities.some((e) => e.x === x && e.y === y) || state.nodes.some((n) => n.x === x && n.y === y)) continue;
      const type = count % 3 === 0 ? 'marine' : count % 3 === 1 ? 'brute' : 'worker';
      state.entities.push({ id: core.takeId(state, side), side, type, x, y, hp: type === 'marine' ? 40 : type === 'brute' ? 120 : 20, order: { t: 'idle' }, moveCd: 0, atkCd: 0, carry: 0, work: 0, phase: 0, built: 1, training: null } as Core.Entity);
      count++;
    }
  }
}

export interface WorstResult {
  ticks: number;
  winner: string | null;
  reason: string | null;
  over: [number, number];
  minUnits: [number, number];
  meanFuel: number;
  maxFuel: number;
}

/** The worst legal match from the 40-unit start, `ticks` long, with the call hooks of playMatchWith. */
export async function playWorst(factory: Core.QuickJSFactory, sources: [string, string], mapId: string, seed: number, ticks = 3000, clock?: Core.MatchOptions['callClock']): Promise<WorstResult> {
  const state = core.newGame(mapId, seed);
  fillTo40(state);
  const boxes: Core.BotSandbox[] = [];
  try {
    for (const side of [0, 1] as const) {
      const q = await factory();
      clock?.start(side, 'load');
      const l = core.BotSandbox.load(q, sources[side], { seed, side, info: core.startInfo(state, side), limits: core.RULE_LIMITS });
      clock?.end(side);
      if (!l.ok) throw new Error(`load: ${l.error.message}`);
      boxes.push(l.sandbox);
    }
    const over: [number, number] = [0, 0];
    const minUnits: [number, number] = [99, 99];
    let calls = 0;
    let fuel = 0;
    let maxFuel = 0;
    for (let t = 0; t < ticks && !state.result; t++) {
      const raw: [unknown[] | null, unknown[] | null] = [null, null];
      for (const side of (state.tick % 2 === 0 ? [0, 1] : [1, 0]) as Core.Side[]) {
        const view = JSON.stringify(core.buildView(state, side));
        clock?.start(side, 'tick');
        const r = boxes[side].tick(view);
        clock?.end(side);
        calls++;
        fuel += r.fuel;
        maxFuel = Math.max(maxFuel, r.fuel);
        if (r.status === 'ok') raw[side] = r.commands;
        else over[side]++;
      }
      core.step(state, raw[0], raw[1]);
      for (const s of [0, 1] as const) minUnits[s] = Math.min(minUnits[s], state.entities.filter((e) => e.side === s && e.type !== 'base' && e.type !== 'barracks').length);
    }
    return { ticks: state.tick, winner: state.result?.winner ?? null, reason: state.result?.reason ?? null, over, minUnits, meanFuel: +(fuel / calls).toFixed(3), maxFuel };
  } finally {
    for (const b of boxes) b.dispose();
  }
}
