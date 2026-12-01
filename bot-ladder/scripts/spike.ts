/**
 * The milestone-1 spike (AC-39): runs in a container limited to 0.5 CPU and
 * 512 MB, with no hub deploy, and prints its measurements as JSON. Run it with
 *
 *   docker run --rm --cpus 0.5 --memory 512m --memory-swap 512m --pids-limit 1024 \
 *     -v "$PWD":/repo:ro -w /repo/bot-ladder node:24-slim \
 *     node scripts/spike.ts --fuel 1,2,3 [--hub ../backend-hub/dist/index.js]
 *
 * (a) one 3000-tick match of two house bots; (b) the extra resident memory of
 * two sandboxes at 16 MB each and the engine; (d) the stop tick of a looping
 * bot on two runs; (e) the worst legal match for each candidate FUEL_PER_TICK;
 * (f) the time to pass one tick's view into the sandbox with 40 units a side;
 * (g) the whole resident memory of a hub-like process during the worst legal
 * match; (h) a catastrophic regular expression and a huge BigInt.
 */
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import fs from 'node:fs';
import { quickjsForNode } from '../src/worker/quickjs-node.ts';
import { BotSandbox, buildView, houseBot, newGame, playMatch, RULE_LIMITS, startInfo, step, takeId, type Entity, type GameState, type SandboxLimits, type Side } from '../src/core/index.ts';

const args = process.argv.slice(2);
const arg = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const fuels = (arg('--fuel') ?? '1,2,3').split(',').map(Number);
const hubEntry = arg('--hub');
const only = arg('--only');

const mb = (n: number): number => Math.round((n / 1048576) * 10) / 10;
const rss = (): number => process.memoryUsage.rss();
const now = (): number => performance.now();
const ms = (t: number): number => Math.round(now() - t);

function cgroupPeak(): number | null {
  for (const f of ['/sys/fs/cgroup/memory/memory.max_usage_in_bytes', '/sys/fs/cgroup/memory.peak']) {
    try {
      return mb(Number(fs.readFileSync(f, 'utf8').trim()));
    } catch {
      /* not this cgroup version */
    }
  }
  return null;
}

const factory = quickjsForNode();

/** A module of its own for each sandbox, with its own capped WebAssembly memory (src/core/sandbox.ts). */
async function freshModule(): Promise<QuickJSWASMModule> {
  return factory();
}

const limitsWith = (fuelPerTick: number): SandboxLimits => ({ ...RULE_LIMITS, fuelPerTick });

/** Loop iterations of the burn loop per interrupt unit, measured in one long call. */
function itersPerUnit(qjs: QuickJSWASMModule): number {
  const lim = { ...RULE_LIMITS, fuelPerTick: 1e9 };
  const l = BotSandbox.load(qjs, 'function onTick() {}', { seed: 1, side: 0, info: {}, limits: lim });
  if (!l.ok) throw new Error('load');
  const n = 4_000_000;
  let units = 0;
  const before = (l.sandbox as unknown as { used: number }).used;
  const r = l.sandbox.evalForTest(`var s = 0; for (var i = 0; i < ${n}; i++) s = (s + i) | 0; s`);
  units = (l.sandbox as unknown as { used: number }).used - before;
  l.sandbox.dispose();
  if (!r.ok) throw new Error('burn');
  return n / units;
}

/**
 * The worst legal bot: every own unit gets a new move order every tick (an
 * accepted command, so the engine's work and the replay grow too), and the
 * rest of the tick's fuel is burnt in a loop of `burn` iterations.
 */
const worstBot = (burn: number): string => `
var info = null, flip = 0;
function onStart(i) { info = i; }
function onTick(view, api) {
  flip++;
  var b = null;
  for (var i = 0; i < view.buildings.length; i++) if (view.buildings[i].type === 'base') b = view.buildings[i];
  if (b && !b.training && view.ore >= 50) api.train(b.id, 'worker');
  for (var j = 0; j < view.units.length; j++) {
    var u = view.units[j];
    // A far target, different for every unit and every tick: a new search of the map each time the unit steps.
    var x = (u.id * 7 + flip * 13) % info.map.width, y = (u.id * 11 + flip * 5) % info.map.height;
    // Each army stays on its own side of the diagonal, at least 6 cells from the other (out of range, so all 40 live).
    var sum = x + y, lim = info.map.width + info.map.height;
    if (info.side === 'a' && sum > lim / 2 - 7) { x = Math.max(0, x - (sum - (lim / 2 - 7))); }
    if (info.side === 'b' && sum < lim / 2 + 5) { x = Math.min(info.map.width - 1, x + ((lim / 2 + 5) - sum)); }
    api.move(u.id, x, y);
  }
  var s = 0; for (var k = 0; k < ${burn}; k++) s = (s + k) | 0;
}`;

/** Adds units to each side until it has 40, on its own half, as marines, brutes and workers. */
function fillTo40(state: GameState): void {
  const { width, height } = state.map;
  for (const side of [0, 1] as const) {
    let count = state.entities.filter((e) => e.side === side && (e.type === 'worker' || e.type === 'marine' || e.type === 'brute')).length;
    const base = state.map.bases[side];
    for (let r = 1; r < 12 && count < 40; r++) {
      for (let dy = -r; dy <= r && count < 40; dy++) {
        for (let dx = -r; dx <= r && count < 40; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = base.x + dx;
          const y = base.y + dy;
          if (x < 0 || y < 0 || x >= width || y >= height || state.map.walls[y * width + x]) continue;
          // Side A below the diagonal, side B above it, at least 6 cells apart (see worstBot).
          if (side === 0 ? x + y > (width + height) / 2 - 7 : x + y < (width + height) / 2 + 5) continue;
          if (state.entities.some((e) => e.x === x && e.y === y) || state.nodes.some((n) => n.x === x && n.y === y)) continue;
          const type = count % 3 === 0 ? 'marine' : count % 3 === 1 ? 'brute' : 'worker';
          const e: Entity = { id: takeId(state, side), side, type, x, y, hp: type === 'marine' ? 40 : type === 'brute' ? 120 : 20, order: { t: 'idle' }, moveCd: 0, atkCd: 0, carry: 0, work: 0, phase: 0, built: 1, training: null };
          state.entities.push(e);
          count++;
        }
      }
    }
  }
}

interface WorstRun {
  fuelPerTick: number;
  burnIterations: number;
  wallMs: number;
  ticks: number;
  meanFuelPerCall: number;
  maxFuelPerCall: number;
  overBudgetCalls: number;
  minUnits: [number, number];
  peakRssMb: number;
  viewBytesMax: number;
  engineMs: number;
  viewMs: number;
  sandboxMs: number;
}

/** A match of `ticks` ticks between two worst bots from a start with 40 units a side, on the largest map. */
async function worstMatch(fuelPerTick: number, burn: number, ticks = 3000): Promise<WorstRun> {
  const state = newGame('open-field', 7);
  fillTo40(state);
  const limits = limitsWith(fuelPerTick);
  const boxes: BotSandbox[] = [];
  for (const side of [0, 1] as const) {
    const l = BotSandbox.load(await freshModule(), worstBot(burn), { seed: 7, side, info: startInfo(state, side), limits });
    if (!l.ok) throw new Error(`load ${l.error.message}`);
    boxes.push(l.sandbox);
  }
  let calls = 0;
  let fuel = 0;
  let maxFuel = 0;
  let over = 0;
  let peak = rss();
  let viewMax = 0;
  const minUnits: [number, number] = [99, 99];
  let engineMs = 0;
  let viewMs = 0;
  let sandboxMs = 0;
  const t0 = now();
  for (let t = 0; t < ticks && !state.result; t++) {
    const raw: [unknown[] | null, unknown[] | null] = [null, null];
    for (const side of (t % 2 === 0 ? [0, 1] : [1, 0]) as Side[]) {
      const tv = now();
      const json = JSON.stringify(buildView(state, side));
      const ts = now();
      viewMs += ts - tv;
      viewMax = Math.max(viewMax, json.length);
      const r = boxes[side].tick(json);
      sandboxMs += now() - ts;
      calls++;
      fuel += r.fuel;
      maxFuel = Math.max(maxFuel, r.fuel);
      if (r.status === 'ok') raw[side] = r.commands;
      else over++;
    }
    const te = now();
    step(state, raw[0], raw[1]);
    engineMs += now() - te;
    for (const side of [0, 1] as const) minUnits[side] = Math.min(minUnits[side], state.entities.filter((e) => e.side === side && e.type !== 'base' && e.type !== 'barracks').length);
    if (t % 25 === 0) peak = Math.max(peak, rss());
  }
  const wall = ms(t0);
  for (const b of boxes) b.dispose();
  return {
    fuelPerTick,
    burnIterations: burn,
    wallMs: wall,
    ticks: state.tick,
    meanFuelPerCall: Math.round((fuel / calls) * 1000) / 1000,
    maxFuelPerCall: maxFuel,
    overBudgetCalls: over,
    minUnits,
    peakRssMb: mb(peak),
    viewBytesMax: viewMax,
    engineMs: Math.round(engineMs),
    viewMs: Math.round(viewMs),
    sandboxMs: Math.round(sandboxMs),
  };
}

/** The burn that keeps the worst bot at about 97% of `fuelPerTick`: the bot's own work is measured first, then the loop fills the rest. */
async function calibrate(fuelPerTick: number, perUnit: number): Promise<number> {
  const probe = await worstMatch(1e9, 0, 200);
  const own = probe.meanFuelPerCall;
  const target = 0.97 * fuelPerTick - own;
  return Math.max(0, Math.floor(target * perUnit));
}

async function houseMatch(a: string, b: string, mapId: string, seed: number) {
  const A = houseBot(a)!;
  const B = houseBot(b)!;
  const t0 = now();
  const o = await playMatch(factory, { mapId, seed, a: { name: A.name, source: A.source, house: A.key }, b: { name: B.name, source: B.source, house: B.key }, keepLogs: false });
  const wall = ms(t0);
  if (o.kind !== 'replay') throw new Error('house bot failed to load');
  return { pair: `${a} v ${b}`, mapId, seed, wallMs: wall, ticks: o.replay.result.ticks, winner: o.replay.result.winner, reason: o.replay.result.reason };
}

/** A bot whose work grows each tick: the first tick it runs out of fuel is its stop tick. */
const LOOPER = `var n = 0; function onTick(view, api) { n++; var s = 0; for (var i = 0; i < n * 40; i++) s = (s + i) | 0; }`;

async function stopTick(): Promise<{ stopTick: number; fuelTrace: string }> {
  const qjs = await freshModule();
  const state = newGame('open-field', 3);
  const l = BotSandbox.load(qjs, LOOPER, { seed: 3, side: 0, info: startInfo(state, 0) });
  if (!l.ok) throw new Error('load');
  const trace: number[] = [];
  let stop = -1;
  for (let t = 0; t < 3000; t++) {
    const r = l.sandbox.tick(JSON.stringify(buildView(state, 0)));
    trace.push(r.fuel);
    if (r.status === 'fuel') {
      stop = t;
      break;
    }
  }
  l.sandbox.dispose();
  return { stopTick: stop, fuelTrace: trace.join('') };
}

async function memoryOfTwo(): Promise<Record<string, number>> {
  const before = rss();
  const modules = [await freshModule(), await freshModule()];
  const afterModule = rss();
  const state = newGame('open-field', 5);
  fillTo40(state);
  // Fills each interpreter with objects, a tick at a time, until it is out of memory (its whole 16 MB memory is then in use).
  const filler = `var keep = []; function onTick(v, api) { try { for (;;) keep.push({ a: keep.length, b: 'x' + keep.length }); } catch (e) {} }`;
  const boxes: BotSandbox[] = [];
  for (const side of [0, 1] as const) {
    const l = BotSandbox.load(modules[side], filler, { seed: 5, side, info: startInfo(state, side) });
    if (!l.ok) throw new Error(`load ${l.error.message}`);
    boxes.push(l.sandbox);
  }
  const statuses: string[] = ['', ''];
  const ticksToFull = [0, 0];
  for (let t = 0; t < 2000 && (statuses[0] !== 'memory' || statuses[1] !== 'memory'); t++) {
    for (const side of [0, 1] as const) {
      if (statuses[side] === 'memory') continue;
      statuses[side] = boxes[side].tick(JSON.stringify(buildView(state, side))).status;
      ticksToFull[side] = t;
    }
    step(state, null, null);
  }
  const full = rss();
  for (const b of boxes) b.dispose();
  return { rssBeforeMb: mb(before), rssAfterModulesMb: mb(afterModule), rssTwoFullSandboxesMb: mb(full), extraMb: mb(full - before), lastStatusA: statuses[0], lastStatusB: statuses[1], ticksToFullA: ticksToFull[0], ticksToFullB: ticksToFull[1] } as unknown as Record<string, number>;
}

async function viewPassing(): Promise<Record<string, number>> {
  const qjs = await freshModule();
  const state = newGame('open-field', 9);
  fillTo40(state);
  // Move the two armies next to each other so every enemy is in view.
  for (const e of state.entities) {
    if (e.side !== 1 || e.type === 'base') continue;
    e.x = Math.max(0, e.x - 14);
    e.y = Math.max(0, e.y - 14);
  }
  const l = BotSandbox.load(qjs, 'function onTick(view, api) {}', { seed: 9, side: 0, info: startInfo(state, 0) });
  if (!l.ok) throw new Error('load');
  const n = 2000;
  let build = 0;
  let call = 0;
  let bytes = 0;
  for (let i = 0; i < n; i++) {
    const t0 = now();
    const json = JSON.stringify(buildView(state, 0));
    const t1 = now();
    l.sandbox.tick(json);
    const t2 = now();
    build += t1 - t0;
    call += t2 - t1;
    bytes = json.length;
  }
  l.sandbox.dispose();
  const v = buildView(state, 0);
  return { viewBytes: bytes, ownUnits: v.units.length, enemiesInView: v.enemies.length, buildViewMsPerTick: Math.round((build / n) * 1000) / 1000, passAndCallMsPerTick: Math.round((call / n) * 1000) / 1000 };
}

async function hostile(): Promise<Record<string, unknown>> {
  const qjs = await freshModule();
  const out: Record<string, unknown> = {};
  // Raw QuickJS, without the sandbox's fallback: what the fuel alone does.
  const raw = (code: string, fuel: number) => {
    const rt = qjs.newRuntime();
    rt.setMemoryLimit(RULE_LIMITS.memoryLimitBytes);
    rt.setMaxStackSize(RULE_LIMITS.maxStackBytes);
    let n = 0;
    rt.setInterruptHandler(() => ++n > fuel);
    const vm = rt.newContext();
    const t0 = now();
    const r = vm.evalCode(code);
    const wall = ms(t0);
    let result: string;
    if (r.error) {
      result = JSON.stringify(vm.dump(r.error)?.message ?? vm.dump(r.error)).slice(0, 80);
      r.error.dispose();
    } else {
      result = JSON.stringify(vm.dump(r.value)).slice(0, 80);
      r.value.dispose();
    }
    vm.dispose();
    rt.dispose();
    return { wallMs: wall, unitsUsed: n, stoppedByFuel: n > fuel, result };
  };
  const F = RULE_LIMITS.fuelPerTick;
  out.regexRaw = raw(`/(a+)+$/.test('a'.repeat(40) + 'b')`, F);
  out.bigintPowRaw = raw('(10n ** 10000000n) > 0n', F);
  out.bigintToStringRaw = raw('(7n ** 300000n).toString().length', F);
  out.nativeSortRaw = raw('var a = []; for (var i = 0; i < 300000; i++) a.push((i * 7919) % 300000); a.sort(); a.length', 1e9);
  // Through the sandbox, with its fallbacks.
  const state = newGame('open-field', 1);
  const viaSandbox = (source: string) => {
    const t0 = now();
    const l = BotSandbox.load(qjs, source, { seed: 1, side: 0, info: startInfo(state, 0) });
    if (!l.ok) return { wallMs: ms(t0), load: l.status, message: l.error.message };
    const r = l.sandbox.tick(JSON.stringify(buildView(state, 0)));
    l.sandbox.dispose();
    return { wallMs: ms(t0), status: r.status, fuel: r.fuel, logs: r.logs };
  };
  out.regexSandbox = viaSandbox(`function onTick() { /(a+)+$/.test('a'.repeat(40) + 'b'); }`);
  out.bigintSandbox = viaSandbox('function onTick() { var x = 10n ** 10000000n; }');
  out.bigintRoutes = viaSandbox(`function onTick(v, api) { api.log(typeof BigInt, typeof BigInt64Array, typeof BigUint64Array, typeof new DataView(new ArrayBuffer(8)).getBigInt64); }`);
  out.memoryEscapeSandbox = viaSandbox(`var k = []; function onTick() { for (var i = 0; i < 400; i++) k.push('x'.repeat(65536) + k.length); }`);
  out.sortSandbox = viaSandbox('var a = []; function onTick() { if (!a.length) for (var i = 0; i < 300000; i++) a.push((i * 7919) % 300000); a.sort(); }');
  return out;
}

async function main(): Promise<void> {
  const report: Record<string, unknown> = { node: process.version, startRssMb: mb(rss()) };
  if (hubEntry) {
    process.env.PORT ??= '3999';
    const before = rss();
    await import(new URL(hubEntry, `file://${process.cwd()}/`).href);
    await new Promise((r) => setTimeout(r, 1500));
    report.hub = { entry: hubEntry, rssBeforeHubMb: mb(before), rssWithHubMb: mb(rss()) };
  }
  const qjs = await freshModule();
  const perUnit = itersPerUnit(qjs);
  report.itersPerUnit = Math.round(perUnit);
  if (!only || only === 'a') {
    const pairs: [string, string, string, number][] = [
      ['rusher', 'turtler', 'open-field', 1],
      ['turtler', 'rusher', 'corridor', 2],
      ['turtler', 'turtler', 'open-field', 3],
      ['turtler', 'turtler', 'corridor', 4],
      ['rusher', 'rusher', 'open-field', 5],
      ['turtler', 'idle', 'open-field', 6],
      // The only house pair that lasts the whole 3,000 ticks: two Idles, to the tick cap.
      ['idle', 'idle', 'corridor', 7],
    ];
    report.a_houseMatches = [];
    for (const p of pairs) (report.a_houseMatches as unknown[]).push(await houseMatch(...p));
  }
  if (!only || only === 'd') {
    const r1 = await stopTick();
    const r2 = await stopTick();
    report.d_stopTick = { run1: r1.stopTick, run2: r2.stopTick, sameTrace: r1.fuelTrace === r2.fuelTrace };
  }
  if (!only || only === 'f') report.f_viewPassing = await viewPassing();
  if (!only || only === 'e') {
    const runs: WorstRun[] = [];
    for (const f of fuels) {
      const burn = await calibrate(f, perUnit);
      runs.push(await worstMatch(f, burn));
    }
    report.e_worstLegal = runs;
  }
  if (!only || only === 'h') report.h_hostile = await hostile();
  if (!only || only === 'b') report.b_memory = await memoryOfTwo();
  report.endRssMb = mb(rss());
  report.cgroupPeakMb = cgroupPeak();
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

void main();
