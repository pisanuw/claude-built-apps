// @vitest-environment jsdom
/**
 * AC-92's part of milestone 7 (CR-29): in the page, the browser's own stack for the worker can run out inside the
 * interpreter before maxStackBytes stops a recursion. call()'s catch in src/core/sandbox.ts tells that apart from a
 * full memory: the bot still forfeits ('memory' in the replay, as on the hub), and the page says it recursed deeper
 * than this browser allows, with the console's line for that tick naming the recursion. A real out-of-memory still
 * reads as one.
 *
 * Node's stack is not the browser's, and an idle machine does not run it out (D-197), so these tests make the
 * interpreter's host side throw each browser's own error: the context's callFunction, which the sandbox calls for
 * every call into the interpreter, throws it on a chosen call, as the WebAssembly does when the host's stack runs out.
 */
import { describe, expect, it } from 'vitest';
import type { QuickJSContext, QuickJSHandle, QuickJSRuntime } from 'quickjs-emscripten-core';
import { playMatch, rulesSha256 } from '../src/core/index.ts';
import { BotSandbox, HOST_STACK_ERROR, isHostStackError, type BotModule, type QuickJSFactory } from '../src/core/sandbox.ts';
import RULES_JSON from '../src/core/rules.json';
import { hostStackForfeit, loadErrorText, memoryNote, resultLines } from '../src/ui/app.ts';
import { BotConsole } from '../src/ui/console.ts';
import { runRequest, withHostStack, YOUR_BOT } from '../src/worker/run-match.ts';
import { factory, house } from './helpers.ts';

/** Firefox's error class for "too much recursion" (Node has none). */
class InternalError extends Error {
  override name = 'InternalError';
}

/** The three browsers' own stack errors, as AC-92 names them. */
const BROWSER_STACK_ERRORS: [string, () => Error][] = [
  ['Chromium', () => new RangeError('Maximum call stack size exceeded')],
  ['WebKit', () => new RangeError('Maximum call stack size exceeded.')],
  ['Firefox', () => new InternalError('too much recursion')],
];

/** Host-side throws that are a full memory, or anything else: they keep the old words. */
const NOT_STACK_ERRORS: [string, () => unknown][] = [
  ['a WebAssembly memory that cannot grow (also a RangeError)', () => new RangeError('WebAssembly.Memory.grow(): Maximum memory size exceeded')],
  ["Firefox's out of memory (also an InternalError)", () => new InternalError('out of memory')],
  ["the interpreter's abort", () => new WebAssembly.RuntimeError('Aborted(OOM)')],
  ['a TypeError with the stack words', () => new TypeError('Maximum call stack size exceeded')],
  ['the words inside a longer message', () => new RangeError('Maximum call stack size exceeded in a worker')],
  ['a string', () => 'Maximum call stack size exceeded'],
  ['null', () => null],
];

/**
 * A module whose context throws `make()` on its `nth` call of `kind` (0 onStart, 1 onTick), from the host's side,
 * before the interpreter runs the call. Every other call is untouched.
 */
async function throwingModule(make: () => unknown, kind: 0 | 1, nth: number): Promise<BotModule> {
  const m = await factory();
  const newRuntime = m.newRuntime.bind(m);
  let seen = 0;
  m.newRuntime = ((...args: Parameters<typeof newRuntime>) => {
    const rt: QuickJSRuntime = newRuntime(...args);
    const newContext = rt.newContext.bind(rt);
    rt.newContext = ((...cargs: Parameters<typeof newContext>) => {
      const vm: QuickJSContext = newContext(...cargs);
      const callFunction = vm.callFunction.bind(vm);
      vm.callFunction = ((fn: QuickJSHandle, self: QuickJSHandle, ...rest: QuickJSHandle[]) => {
        if (rest.length === 2 && vm.typeof(rest[0]) === 'number' && vm.getNumber(rest[0]) === kind && seen++ === nth) throw make();
        return callFunction(fn, self, ...rest);
      }) as typeof vm.callFunction;
      return vm;
    }) as typeof rt.newContext;
    return rt;
  }) as typeof m.newRuntime;
  return m;
}

/** Side A's module throws on its tick `tick` (side A is called on every tick, from tick 0); side B's is plain. */
function factoryThrowingAt(make: () => unknown, tick: number, kind: 0 | 1 = 1): QuickJSFactory {
  let n = 0;
  return () => (n++ === 0 ? throwingModule(make, kind, tick) : factory());
}

const RECURSE = 'function down(n) { return down(n + 1) + 1; } function onTick(view) { if (view.tick === 2) down(0); }';
const STEADY = 'function onTick(view, api) { var u = view.units[0]; if (u) api.move(u.id, 3, 3); }';
const run = (newModule: QuickJSFactory, source: string, drops = false) => runRequest(newModule, { type: 'run', mapId: 'open-field', seed: 1, source, opponent: 'idle', ...(drops ? { drops: true } : {}) });
const WORDS = 'Idle wins: Your bot recursed deeper than this browser allows on tick 2 and forfeits.';

describe('AC-92 (CR-29): the host\'s own stack error is told apart', () => {
  it('each browser\'s stack error is read as one, and nothing else is', () => {
    for (const [what, make] of BROWSER_STACK_ERRORS) expect(isHostStackError(make()), what).toBe(true);
    for (const [what, make] of NOT_STACK_ERRORS) expect(isHostStackError(make()), what).toBe(false);
    // A thrown object whose name or message cannot be read is not the stack error (and does not throw).
    const hostile = new Proxy({}, { get() { throw new Error('no'); } });
    expect(isHostStackError(hostile)).toBe(false);
  });

  for (const [browser, make] of BROWSER_STACK_ERRORS) {
    it(`${browser}'s "${make().message}" from the host's side: the call is a forfeit with the recursion's words, and the sandbox stays stopped`, async () => {
      const l = BotSandbox.load(await throwingModule(make, 1, 1), STEADY, { seed: 1, side: 0, info: {} });
      if (!l.ok) throw new Error(JSON.stringify(l));
      expect(l.sandbox.tick('{"units":[]}').status).toBe('ok');
      const r = l.sandbox.tick('{"units":[]}');
      expect(r).toMatchObject({ status: 'memory', commands: [], error: { message: HOST_STACK_ERROR, line: null } });
      expect(r.error?.message).not.toContain('memory');
      // The interpreter is broken after a host throw: every later call is refused, as before.
      expect(l.sandbox.tick('{"units":[]}').status).toBe('memory');
      l.sandbox.dispose();
    });
  }

  for (const [what, make] of NOT_STACK_ERRORS) {
    it(`another host-side failure (${what}) is still out of memory, in the same words as before`, async () => {
      const l = BotSandbox.load(await throwingModule(make, 1, 0), STEADY, { seed: 1, side: 0, info: {} });
      if (!l.ok) throw new Error(JSON.stringify(l));
      expect(l.sandbox.tick('{"units":[]}')).toMatchObject({ status: 'memory', error: { message: 'The bot ran out of memory.', line: null } });
      l.sandbox.dispose();
    });
  }
});

describe('AC-92 (CR-29): the page\'s words for a bot that recursed past the browser\'s stack', () => {
  for (const [browser, make] of BROWSER_STACK_ERRORS) {
    it(`${browser}: "${WORDS}", not out of memory, and the console's line for tick 2 names the recursion`, async () => {
      const a = await run(factoryThrowingAt(make, 2), RECURSE);
      if (a.type !== 'replay') throw new Error(JSON.stringify(a).slice(0, 300));
      const { replay } = a;
      expect(replay.result).toMatchObject({ winner: 'b', reason: 'forfeit', forfeit: 'a', forfeitReason: 'memory', ticks: 2 });
      const lines = resultLines(replay);
      expect(lines).toContain(WORDS);
      expect(lines.join(' ')).not.toContain('out of memory');
      expect(hostStackForfeit(replay, 0)).toBe(true);
      expect(memoryNote(replay, `${RECURSE} // async`)).toBeNull();
      expect(replay.errors?.at(-1)).toEqual([2, 'a', HOST_STACK_ERROR, null]);
      // The error count in the result is unchanged: the forfeit is not one of the bot's thrown errors.
      expect(replay.result.errors).toEqual([0, 0]);
      const box = document.createElement('div');
      document.body.append(box);
      const c = new BotConsole(box);
      c.setReplay(replay);
      expect([...c.list.querySelectorAll('li.console-error')].map((li) => li.textContent)).toEqual([`Tick 2: ${HOST_STACK_ERROR}`]);
      box.remove();
    }, 60_000);
  }

  it('the replay is the one the match made, but for that one console line: the same moves, result, rules and hashes', async () => {
    const make = BROWSER_STACK_ERRORS[0][1];
    const a = await run(factoryThrowingAt(make, 2), RECURSE);
    const direct = await playMatch(factoryThrowingAt(make, 2), { mapId: 'open-field', seed: 1, a: { name: YOUR_BOT, source: RECURSE, house: null }, b: house('idle'), keepLogs: true });
    if (a.type !== 'replay' || direct.kind !== 'replay') throw new Error('no replay');
    expect({ ...a.replay, errors: a.replay.errors?.slice(0, -1) }).toEqual(direct.replay);
    expect(a.replay.rulesSha256).toBe(rulesSha256('open-field'));
  }, 60_000);

  it('with the drops asked for too, the answer carries both the line and the drops', async () => {
    const a = await run(factoryThrowingAt(BROWSER_STACK_ERRORS[2][1], 2), RECURSE, true);
    if (a.type !== 'replay') throw new Error('no replay');
    expect(resultLines(a.replay)).toContain(WORDS);
    expect(a.drops).toEqual({ list: [], cut: [false, false] });
  }, 60_000);

  it('in onStart: the load error says the bot recursed too deep, not that it ran out of memory', async () => {
    const a = await run(factoryThrowingAt(BROWSER_STACK_ERRORS[1][1], 0, 0), 'function onStart() {} function onTick() {}');
    expect(a).toMatchObject({ type: 'load-error', side: 'a', status: 'memory', error: { message: HOST_STACK_ERROR } });
    if (a.type !== 'load-error') throw new Error('no load error');
    expect(loadErrorText(a)).toBe('Your bot recursed deeper than this browser allows while loading (in onStart).');
    // The nearest case: a memory failure at load keeps its words.
    expect(loadErrorText({ ...a, error: { message: 'The bot ran out of memory.', line: null } })).toBe('Your bot ran out of memory while loading.');
  }, 60_000);

  it('both sides out of the browser\'s stack on one tick: a draw that says so', () => {
    const replay = {
      v: 1 as const, mapId: 'open-field', seed: 1, a: { name: YOUR_BOT, house: null, sha256: '' }, b: { name: 'Idle', house: 'idle', sha256: '' }, rulesSha256: '', ticks: [],
      result: { winner: 'draw' as const, reason: 'forfeit' as const, ticks: 5, forfeit: 'both' as const, forfeitReason: 'memory' as const, value: null, overBudget: [0, 0] as [number, number], errors: [0, 0] as [number, number], finalStateHash: '' },
      logs: [], logCut: [false, false] as [boolean, boolean], errors: [],
    };
    const both = withHostStack(replay, [true, true]);
    expect(both.errors).toEqual([[5, 'a', HOST_STACK_ERROR, null], [5, 'b', HOST_STACK_ERROR, null]]);
    expect(resultLines(both)[0]).toBe('A draw: both bots forfeited on tick 5 (your bot recursed deeper than this browser allows).');
    expect(hostStackForfeit(both, 1)).toBe(true);
    // Neither: the same object back, and the old words.
    expect(withHostStack(replay, [false, false])).toBe(replay);
    expect(resultLines(replay)[0]).toBe('A draw: both bots forfeited on tick 5 (out of memory).');
    // A line on another tick, or for the other side, is not this forfeit's.
    expect(hostStackForfeit({ ...replay, result: { ...replay.result, forfeit: 'b' }, errors: [[5, 'a', HOST_STACK_ERROR, null]] }, 0)).toBe(false);
    expect(hostStackForfeit({ ...replay, errors: [[4, 'a', HOST_STACK_ERROR, null]] }, 0)).toBe(false);
    expect(hostStackForfeit({ ...replay, result: { ...replay.result, forfeitReason: 'fuel' }, errors: [[5, 'a', HOST_STACK_ERROR, null]] }, 0)).toBe(false);
  });
});

describe('AC-92 (CR-29): a real out-of-memory still reads as one, and nothing else changes', () => {
  it('a bot that allocates without end: "ran out of memory (16 MB)", no recursion line', async () => {
    const a = await run(factory, 'var keep = []; function onTick() { keep.push(new ArrayBuffer(1 << 20)); }');
    if (a.type !== 'replay') throw new Error('no replay');
    expect(a.replay.result).toMatchObject({ forfeit: 'a', forfeitReason: 'memory' });
    expect(resultLines(a.replay)[0]).toBe(`Idle wins: Your bot ran out of memory (16 MB) on tick ${a.replay.result.ticks} and forfeits.`);
    expect(hostStackForfeit(a.replay, 0)).toBe(false);
    expect(JSON.stringify(a.replay.errors)).not.toContain(HOST_STACK_ERROR);
  }, 60_000);

  it('a host-side failure that is not the stack, in a whole match: out of memory, as before', async () => {
    const a = await run(factoryThrowingAt(NOT_STACK_ERRORS[0][1], 2), RECURSE);
    if (a.type !== 'replay') throw new Error('no replay');
    expect(resultLines(a.replay)[0]).toBe('Idle wins: Your bot ran out of memory (16 MB) on tick 2 and forfeits.');
    expect(JSON.stringify(a.replay)).not.toContain(HOST_STACK_ERROR);
  }, 60_000);

  it('QuickJS\'s own stack limit still stops the same recursion as an ordinary error, and the match goes on', async () => {
    const a = await run(factory, RECURSE);
    if (a.type !== 'replay') throw new Error('no replay');
    expect(a.replay.result.reason).not.toBe('forfeit');
    expect(a.replay.errors?.[0]).toEqual([2, 'a', 'InternalError: stack overflow', 1]);
    expect(a.replay.result.errors[0]).toBe(1);
  }, 60_000);

  it('rules.json still holds the stack limit of M2 (D-29)', () => {
    expect(RULES_JSON.maxStackBytes).toBe(131072);
  });
});
