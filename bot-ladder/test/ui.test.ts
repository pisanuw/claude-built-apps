// @vitest-environment jsdom
/**
 * The page under jsdom: the viewer (AC-17, AC-20), the drawing, the home page
 * with a real match through the worker's own code and the Node interpreter
 * (AC-9, AC-11 to AC-13), and the worker runner with a fake worker.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { resimulate, RULES, type Replay } from '../src/core/index.ts';
import { loadErrorText, mountApp, resultLines } from '../src/ui/app.ts';
import { drawList, paint, paletteFrom, TOKENS, type Palette } from '../src/ui/draw.ts';
import { LOAD_MS, LOAD_TEXT, STALL_MS, STALL_TEXT, workerRunner, type RunMatch, type WorkerLike } from '../src/ui/runner.ts';
import { STARTER_BOT } from '../src/ui/starter.ts';
import { EMPTY_TEXT, RUNNING_TEXT, TICKS_PER_SECOND, tickSummary, Viewer } from '../src/ui/viewer.ts';
import type { RunAnswer, RunResult } from '../src/worker/protocol.ts';
import { DOWNLOAD_FAILED_TEXT, downloadInterpreter, handleRun, InterpreterDownloadError, runRequest } from '../src/worker/run-match.ts';
import { bot, factory, house, replayOf } from './helpers.ts';

/** A 2D context that records what it was asked to do. */
function fakeContext() {
  const calls: [string, unknown[]][] = [];
  const fills: string[] = [];
  const ctx: Record<string, unknown> = { fillStyle: '', strokeStyle: '', lineWidth: 1 };
  for (const m of ['fillRect', 'strokeRect', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'fill', 'closePath', 'arc', 'rect']) {
    ctx[m] = (...args: unknown[]) => {
      calls.push([m, args]);
      if (m === 'fillRect' || m === 'fill') fills.push(ctx.fillStyle as string);
    };
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, fills };
}

let lastCtx = fakeContext();
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function () {
    lastCtx = fakeContext();
    return lastCtx.ctx;
  } as unknown as HTMLCanvasElement['getContext'];
});

const LIGHT: Record<string, string> = { '--bl-grid': '#f4f1e8', '--bl-gridline': '#ddd', '--bl-wall': '#555', '--bl-node': '#b8860b', '--bl-a': '#1f5fbf', '--bl-b': '#b3261e', '--bl-hp': '#2e7d32', '--bl-hp-low': '#c62828', '--bl-fog': '#888' };
const DARK: Record<string, string> = { ...LIGHT, '--bl-grid': '#111', '--bl-a': '#7fb0ff' };

/** A fake animation clock: frames run when the test says. */
function clock() {
  let next = 1;
  const pending = new Map<number, (t: number) => void>();
  return {
    raf: (cb: (t: number) => void) => {
      pending.set(next, cb);
      return next++;
    },
    cancelRaf: (id: number) => void pending.delete(id),
    frame(t: number) {
      const cbs = [...pending.values()];
      pending.clear();
      for (const cb of cbs) cb(t);
    },
    get waiting() {
      return pending.size;
    },
  };
}

let rusherReplay: Replay;
beforeAll(async () => {
  rusherReplay = await replayOf(house('rusher'), house('idle'), 'open-field', 2);
});

function states(r: Replay) {
  const sim = resimulate(r);
  if (!sim.ok) throw new Error(sim.message);
  return sim.states;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('AC-17: the drawing', () => {
  it('lists the grid, walls, nodes, buildings, units and hit-point bars of a state', () => {
    const s = states(rusherReplay).at(300);
    const items = drawList(s);
    const kinds = new Set(items.map((i) => i.kind));
    for (const k of ['grid', 'node', 'building', 'unit', 'hp']) expect(kinds.has(k as never), k).toBe(true);
    expect(items[0]).toEqual({ kind: 'grid', w: s.map.width, h: s.map.height });
    expect(items.filter((i) => i.kind === 'unit').length).toBe(s.entities.filter((e) => ['worker', 'marine', 'brute'].includes(e.type)).length);
    const walls = states(rusherReplay).at(0).map.walls.filter(Boolean).length;
    expect(items.filter((i) => i.kind === 'wall').length).toBe(walls);
  });

  it('paints every kind with the colour from its token', () => {
    const { ctx, fills } = fakeContext();
    const palette = paletteFrom((t) => LIGHT[t]);
    paint(
      ctx,
      [
        { kind: 'grid', w: 2, h: 2 },
        { kind: 'wall', x: 0, y: 0 },
        { kind: 'node', x: 1, y: 0, amount: 100 },
        { kind: 'building', x: 0, y: 1, side: 'a', type: 'base', done: true },
        { kind: 'building', x: 1, y: 1, side: 'b', type: 'barracks', done: false },
        { kind: 'unit', x: 0, y: 0, side: 'a', type: 'worker' },
        { kind: 'unit', x: 0, y: 0, side: 'b', type: 'marine' },
        { kind: 'unit', x: 0, y: 0, side: 'a', type: 'brute' },
        { kind: 'hp', x: 0, y: 0, frac: 1 },
        { kind: 'hp', x: 0, y: 0, frac: 0.5 },
        { kind: 'hp', x: 0, y: 0, frac: 0.2 },
      ],
      palette,
      10,
    );
    expect(fills).toEqual(['#f4f1e8', '#555', '#b8860b', '#1f5fbf', '#f4f1e8', '#1f5fbf', '#b3261e', '#1f5fbf', '#2e7d32', '#c62828']);
  });

  it('falls back to grey for a token the page does not define', () => {
    const p = paletteFrom(() => '  ');
    expect(Object.keys(p).sort()).toEqual(Object.keys(TOKENS).sort());
    expect(Object.values(p).every((c) => c === '#808080')).toBe(true);
  });
});

describe('AC-17 and AC-20: the viewer', () => {
  function viewer(theme: { current: Record<string, string> } = { current: LIGHT }) {
    const box = document.createElement('div');
    document.body.append(box);
    const c = clock();
    const onRunAgain = vi.fn();
    const onCancel = vi.fn();
    const v = new Viewer(box, { readToken: (t) => theme.current[t] ?? '', raf: c.raf, cancelRaf: c.cancelRaf, onRunAgain, onCancel });
    const button = (text: string) => [...box.querySelectorAll('button')].find((b) => b.textContent === text && !b.hidden && !b.closest('[hidden]')) as HTMLButtonElement | undefined;
    return { box, v, c, onRunAgain, onCancel, button };
  }

  it('says "Run a match to see it here" before any match', () => {
    const { box, v } = viewer();
    expect(v.mode).toBe('empty');
    expect(box.textContent).toContain(EMPTY_TEXT);
    expect(EMPTY_TEXT).toBe('Run a match to see it here');
    expect(v.canvas.hidden).toBe(true);
  });

  it('says "Running the match..." with a Cancel button while a match runs', () => {
    const { box, v, onCancel, button } = viewer();
    v.setRunning();
    expect(RUNNING_TEXT).toBe('Running the match...');
    expect(box.querySelector('.viewer-status-text')?.textContent).toBe(RUNNING_TEXT);
    button('Cancel')?.click();
    expect(onCancel).toHaveBeenCalledOnce();
    expect(button('Run again')).toBeUndefined();
  });

  it('says what failed in plain words and offers Run again', () => {
    const { box, v, onRunAgain, button } = viewer();
    v.setError('The sandbox could not start in this browser.');
    expect(box.querySelector('.viewer-status')?.getAttribute('role')).toBe('alert');
    expect(box.textContent).toContain('The sandbox could not start in this browser.');
    button('Run again')?.click();
    expect(onRunAgain).toHaveBeenCalledOnce();
    expect(button('Cancel')).toBeUndefined();
  });

  it('scrubbing to tick T draws the same state as playing to T', () => {
    const T = 137;
    const played = viewer();
    played.v.show(rusherReplay, states(rusherReplay));
    played.v.play();
    let t = 0;
    played.c.frame(t);
    while (played.v.currentTick < T) {
      t += 1000 / TICKS_PER_SECOND;
      played.c.frame(t);
    }
    expect(played.v.currentTick).toBe(T);
    const scrubbed = viewer();
    scrubbed.v.show(rusherReplay, states(rusherReplay));
    const range = scrubbed.box.querySelector('input[type=range]') as HTMLInputElement;
    range.value = String(T);
    range.dispatchEvent(new Event('input'));
    expect(scrubbed.v.currentTick).toBe(T);
    expect(scrubbed.v.drawn?.items).toEqual(played.v.drawn?.items);
    expect(scrubbed.v.drawn?.tick).toBe(T);
    expect(scrubbed.v.canvas.dataset.tick).toBe(String(T));
  });

  it('plays, pauses, steps one tick back and forward, and plays at 1x or 4x', () => {
    const { v, c, box, button } = viewer();
    v.show(rusherReplay, states(rusherReplay));
    expect(v.mode).toBe('replay');
    expect(box.querySelector('.viewer-tick')?.textContent).toBe(`Tick 0 of ${rusherReplay.result.ticks}`);
    button('1 ▶')?.click();
    button('1 ▶')?.click();
    expect(v.currentTick).toBe(2);
    button('◀ 1')?.click();
    expect(v.currentTick).toBe(1);
    button('◀ 1')?.click();
    button('◀ 1')?.click();
    expect(v.currentTick).toBe(0);

    button('Play')?.click();
    expect(v.isPlaying).toBe(true);
    c.frame(0);
    c.frame(1000);
    expect(v.currentTick).toBe(TICKS_PER_SECOND);
    button('1x')?.click();
    expect(v.currentSpeed).toBe(4);
    c.frame(2000);
    expect(v.currentTick).toBe(TICKS_PER_SECOND * 5);
    c.frame(2010);
    c.frame(2020);
    expect(v.currentTick).toBe(TICKS_PER_SECOND * 5);
    c.frame(2025);
    expect(v.currentTick).toBe(TICKS_PER_SECOND * 5 + 1);
    button('Pause')?.click();
    expect(v.isPlaying).toBe(false);
    expect(c.waiting).toBe(0);
    button('4x')?.click();
    expect(v.currentSpeed).toBe(1);
  });

  it('stops at the last tick, and Play from there starts again at tick 0', () => {
    const { v, c } = viewer();
    v.show(rusherReplay, states(rusherReplay));
    v.seek(v.lastTick - 1);
    v.play();
    c.frame(0);
    c.frame(1000);
    expect(v.currentTick).toBe(v.lastTick);
    expect(v.isPlaying).toBe(false);
    v.play();
    expect(v.currentTick).toBe(0);
    expect(v.isPlaying).toBe(true);
    v.seek(-5);
    expect(v.currentTick).toBe(0);
    v.seek(1e9);
    expect(v.currentTick).toBe(v.lastTick);
    expect(v.stateNow()?.tick).toBe(v.lastTick);
    expect(v.shownReplay).toBe(rusherReplay);
  });

  it('redraws in the new theme on hw-themechange, in the middle of a replay', () => {
    const theme = { current: LIGHT };
    const { v } = viewer(theme);
    v.show(rusherReplay, states(rusherReplay));
    v.seek(200);
    const before = v.drawn?.palette as Palette;
    theme.current = DARK;
    document.dispatchEvent(new CustomEvent('hw-themechange', { detail: { theme: 'dark' } }));
    const after = v.drawn?.palette as Palette;
    expect(before.grid).toBe('#f4f1e8');
    expect(after.grid).toBe('#111');
    expect(after.a).toBe('#7fb0ff');
    expect(v.drawn?.tick).toBe(200);
    expect(lastCtx.fills[0]).toBe('#111');
  });

  it('does nothing to play or seek with no replay, and leaves a replay for the error state', () => {
    const { v, c } = viewer();
    v.play();
    v.seek(5);
    v.redraw();
    expect(v.isPlaying).toBe(false);
    expect(v.stateNow()).toBeNull();
    expect(v.lastTick).toBe(0);
    v.show(rusherReplay, states(rusherReplay));
    v.play();
    v.setError('x');
    c.frame(0);
    c.frame(5000);
    expect(v.currentTick).toBe(0);
    expect(v.canvas.hidden).toBe(true);
  });
});

describe('the result in plain words', () => {
  const withResult = (r: Partial<Replay['result']>): Replay => ({ ...rusherReplay, b: { ...rusherReplay.b, name: 'Rusher' }, result: { ...rusherReplay.result, overBudget: [0, 0], errors: [0, 0], ...r } });

  it('names the winner and how', () => {
    expect(resultLines(withResult({ winner: 'a', reason: 'base', ticks: 900 }))).toEqual(["Your bot wins: the Rusher's base was destroyed on tick 900."]);
    expect(resultLines(withResult({ winner: 'b', reason: 'base', ticks: 900 }))).toEqual(['Rusher wins: your base was destroyed on tick 900.']);
    expect(resultLines(withResult({ winner: 'a', reason: 'cap', ticks: 3000, value: [500, 300] }))).toEqual(['Your bot wins on value at the tick cap (3000 ticks): 500 to 300.']);
    expect(resultLines(withResult({ winner: 'draw', reason: 'cap', ticks: 3000 }))[0]).toMatch(/^A draw at the tick cap/);
    expect(resultLines(withResult({ winner: 'draw', reason: 'base', ticks: 12 }))[0]).toBe('A draw: both bases fell on tick 12.');
    expect(resultLines(withResult({ winner: 'draw', reason: 'forfeit', forfeit: 'both', forfeitReason: 'fuel', ticks: 99 }))[0]).toBe('A draw: both bots forfeited on tick 99 (their whole time budget).');
    expect(resultLines(withResult({ winner: 'draw', reason: 'forfeit', forfeit: 'both', forfeitReason: 'memory', ticks: 9 }))[0]).toBe('A draw: both bots forfeited on tick 9 (out of memory).');
  });

  it('says "Bot used its whole time budget on N ticks" and the forfeit (AC-11, AC-12)', () => {
    const fuel = resultLines(withResult({ winner: 'b', reason: 'forfeit', forfeit: 'a', forfeitReason: 'fuel', ticks: 99, overBudget: [100, 0] }));
    expect(fuel[0]).toBe(`Rusher wins: Your bot used its whole time budget on ${RULES.overBudgetForfeitTicks} ticks and forfeits (tick 99).`);
    expect(fuel[1]).toBe('Bot used its whole time budget on 100 ticks. Those ticks\' commands were not used.');
    const some = resultLines(withResult({ winner: 'a', reason: 'base', ticks: 900, overBudget: [7, 0], errors: [1, 0] }));
    expect(some[1]).toBe(`Bot used its whole time budget on 7 ticks; at ${RULES.overBudgetForfeitTicks} it forfeits. Those ticks' commands were not used.`);
    expect(some[2]).toMatch(/^Your bot threw an error on 1 tick;/);
    const mem = resultLines(withResult({ winner: 'a', reason: 'forfeit', forfeit: 'b', forfeitReason: 'memory', ticks: 40 }));
    expect(mem[0]).toBe('Your bot wins: Rusher ran out of memory (16 MB) on tick 40 and forfeits.');
    expect(resultLines(withResult({ winner: 'a', reason: 'base', errors: [3, 0] }))[1]).toMatch(/on 3 ticks;/);
    // One tick: the singular, as the error line has it.
    const one = resultLines(withResult({ winner: 'a', reason: 'base', ticks: 900, overBudget: [1, 0] }));
    expect(one[1]).toBe(`Bot used its whole time budget on 1 tick; at ${RULES.overBudgetForfeitTicks} it forfeits. That tick's commands were not used.`);
  });

  it('explains a bot that could not start', () => {
    expect(loadErrorText({ type: 'load-error', side: 'a', status: 'syntax', error: { message: 'SyntaxError: unexpected token', line: 3 } })).toBe('Line 3: SyntaxError: unexpected token');
    expect(loadErrorText({ type: 'load-error', side: 'a', status: 'error', error: { message: 'Error: x', line: null } })).toBe('Error: x');
    expect(loadErrorText({ type: 'load-error', side: 'a', status: 'fuel', error: { message: '', line: null } })).toMatch(/whole time budget while loading/);
    expect(loadErrorText({ type: 'load-error', side: 'a', status: 'memory', error: { message: '', line: null } })).toMatch(/out of memory while loading/);
  });
});

describe('AC-9, AC-11 to AC-13: the home page', () => {
  /** The worker's own code run on the page's thread with the Node interpreter. */
  const nodeRunner: RunMatch = (req) => ({ done: runRequest(factory, { type: 'run', ...req }), cancel: () => {} });

  function page(runMatch: RunMatch = nodeRunner, mountSignIn?: (el: HTMLElement) => void) {
    const root = document.createElement('div');
    document.body.append(root);
    const app = mountApp(root, { runMatch, readToken: (t) => LIGHT[t] ?? '', raf: () => 0, cancelRaf: () => {}, mountSignIn });
    const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
    return { root, app, $ };
  }

  it('shows the editor with the starter bot, the opponents, maps, seed and Run, signed out', () => {
    const { $, root } = page();
    expect($<HTMLTextAreaElement>('#bot-source').value).toBe(STARTER_BOT);
    expect(STARTER_BOT).toMatch(/function onTick\(view, api\)/);
    // The owner's directive (2026-12-02): the starter points at what a visitor can reach, and names no file they cannot open.
    expect(STARTER_BOT).not.toMatch(/\w+\.json/);
    // Since /docs is live (Manager's minor (d) of acceptance/m6a.md), the starter points at it.
    expect(STARTER_BOT.split('\n')[2]).toBe('// The Docs page (/docs) has the rules and the whole API; each api call is also explained below.');
    // Every api call is explained in the comment just above it (or beside it, for the ideas at the end).
    const lines = STARTER_BOT.split('\n');
    for (const name of ['move', 'attack', 'attackMove', 'mine', 'build', 'train', 'random', 'log']) {
      const explained = lines.some((l) => l.includes(`// api.${name}(`));
      expect(explained, name).toBe(true);
    }
    lines.forEach((l, i) => {
      if (/^\s*api\.\w+\(/.test(l)) expect(lines[i - 1], l).toMatch(/^\s*\/\/ api\./);
    });
    expect([...$<HTMLSelectElement>('#opponent').options].map((o) => o.value)).toEqual(['idle', 'rusher', 'turtler', 'scout']);
    expect($<HTMLSelectElement>('#opponent').value).toBe('rusher');
    expect([...$<HTMLSelectElement>('#map').options].map((o) => o.value)).toEqual(['open-field', 'corridor', 'ore-rush']);
    expect($<HTMLButtonElement>('#run').textContent).toBe('Run');
    expect(root.querySelector('header hw-theme-toggle + #signin')).not.toBeNull();
    expect($('#signin').textContent).toBe('Sign-in is off in this preview.');
    expect(root.textContent).toContain(EMPTY_TEXT);
  });

  it('mounts sign-in in the top bar when the build has it', () => {
    const mount = vi.fn((el: HTMLElement) => el.append('Sign in with Google'));
    const { $ } = page(nodeRunner, mount);
    expect(mount).toHaveBeenCalledWith($('#signin'));
    expect($('#signin').textContent).toBe('Sign in with Google');
  });

  it('runs the starter bot and shows the finished match, the result and the line it logs', async () => {
    const { app, $, root } = page();
    const run = app.run();
    expect(root.textContent).toContain(RUNNING_TEXT);
    expect($<HTMLButtonElement>('#run').disabled).toBe(true);
    await run;
    expect(app.viewer.mode).toBe('replay');
    expect($('#result').hidden).toBe(false);
    expect($('#result').textContent).toMatch(/wins|draw/);
    expect($<HTMLButtonElement>('#run').disabled).toBe(false);
    expect([...$('#bot-console').children].map((li) => li.textContent)).toEqual([expect.stringMatching(/^Tick 1: My base is at \d+ \d+ and the enemy started at \d+ \d+$/)]);
    expect($('.console-empty').hidden).toBe(true);
  });

  it('R1.1-13: the console lists log lines and errors in tick order, and says when the log was cut off', async () => {
    const { app, $ } = page();
    app.editor.value = 'function onTick(view, api) {\n  if (view.tick < 2) api.log("tick", view.tick);\n  if (view.tick === 1) throw new Error("late");\n}';
    $<HTMLSelectElement>('#opponent').value = 'idle';
    await app.run();
    expect([...$('#bot-console').children].map((li) => [li.textContent, li.className])).toEqual([
      ['Tick 0: tick 0', 'console-log console-now'],
      ['Tick 1: tick 1', 'console-log'],
      ['Tick 1: Error: late (line 3)', 'console-error'],
    ]);
    app.editor.value = 'function onTick(view, api) { api.log(view.tick); }';
    await app.run();
    const items = [...$('#bot-console').children].map((li) => li.textContent);
    expect(items.length).toBe(RULES.logLinesPerMatch + 1);
    expect(items.at(-1)).toBe('Log cut off');
    // A match with nothing logged and nothing thrown shows the empty note.
    app.editor.value = 'function onTick() {}';
    await app.run();
    expect($('.console-empty').hidden).toBe(false);
    expect($('#bot-console').children.length).toBe(0);
  });

  it('shows a syntax error with its line under the editor, and no match starts (AC-13)', async () => {
    const { app, $ } = page();
    app.editor.value = 'function onTick(view, api) {\n  var = 1;\n}';
    await app.run();
    expect($('#editor-error').hidden).toBe(false);
    expect($('#editor-error').textContent).toMatch(/^Line 2: SyntaxError/);
    expect(app.editor.getAttribute('aria-invalid')).toBe('true');
    expect(app.viewer.mode).toBe('error');
    expect($('#result').hidden).toBe(true);
    // Fixing it and running again clears the message.
    app.editor.value = 'function onTick() {}';
    $<HTMLSelectElement>('#opponent').value = 'idle';
    await app.run();
    expect($('#editor-error').hidden).toBe(true);
    expect(app.editor.hasAttribute('aria-invalid')).toBe(false);
  });

  it('puts a throw at tick T in the bot console, and the match goes on (AC-13)', async () => {
    const { app, $ } = page();
    app.editor.value = 'function onTick(view) {\n  if (view.tick === 7) throw new Error("oops");\n}';
    $<HTMLSelectElement>('#opponent').value = 'idle';
    $<HTMLInputElement>('#seed').value = '3';
    await app.run();
    expect(app.viewer.mode).toBe('replay');
    expect([...$('#bot-console').children].map((li) => li.textContent)).toEqual(['Tick 7: Error: oops (line 2)']);
    expect($('.console-empty').hidden).toBe(true);
    expect($('#result').textContent).toContain('Your bot threw an error on 1 tick;');
    expect(app.viewer.shownReplay?.seed).toBe(3);
  });

  it('shows "Bot used its whole time budget on N ticks" and the forfeit for a looping bot (AC-11)', async () => {
    const { app, $ } = page();
    app.editor.value = 'function onTick() { for (;;) {} }';
    await app.run();
    expect($('#result').textContent).toContain(`Bot used its whole time budget on ${RULES.overBudgetForfeitTicks} ticks`);
    expect($('#result').textContent).toContain('forfeits');
  });

  it('shows the forfeit for a bot that runs out of memory (AC-12)', async () => {
    const { app, $ } = page();
    app.editor.value = 'var k = []; function onTick() { k.push(new ArrayBuffer(1 << 20)); }';
    await app.run();
    expect($('#result').textContent).toContain('Your bot ran out of memory (16 MB)');
  });

  it('cleans the seed to a whole number from 1 to 999999', async () => {
    const seen: number[] = [];
    const runMatch: RunMatch = (req) => {
      seen.push(req.seed);
      return { done: Promise.resolve({ type: 'failed', message: 'x' } as RunResult), cancel: () => {} };
    };
    const { app, $ } = page(runMatch);
    for (const v of ['0', '12.7', '5000000', 'abc', '-3']) {
      $<HTMLInputElement>('#seed').value = v;
      await app.run();
    }
    expect(seen).toEqual([1, 12, 999999, 1, 1]);
  });

  it('Cancel stops the run and says so; Run again starts a new one (AC-20)', async () => {
    let cancels = 0;
    const runs: ((r: RunResult | { type: 'cancelled' }) => void)[] = [];
    const runMatch: RunMatch = () => {
      let settle!: (r: RunResult | { type: 'cancelled' }) => void;
      const done = new Promise<RunResult | { type: 'cancelled' }>((r) => (settle = r));
      runs.push(settle);
      return {
        done,
        cancel: () => {
          cancels++;
          settle({ type: 'cancelled' });
        },
      };
    };
    const { app, root } = page(runMatch);
    const run = app.run();
    const cancel = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Cancel') as HTMLButtonElement;
    cancel.click();
    await run;
    expect(cancels).toBe(1);
    expect(root.textContent).toContain('Match cancelled.');
    expect(app.viewer.mode).toBe('empty');

    // A failure offers Run again, which runs again.
    const second = app.run();
    runs[1]({ type: 'failed', message: 'The sandbox could not start in this browser.' });
    await second;
    expect(app.viewer.mode).toBe('error');
    const again = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Run again') as HTMLButtonElement;
    again.click();
    expect(runs.length).toBe(3);
    expect(app.viewer.mode).toBe('running');
    // A new run cancels the one still going, and the old answer is ignored.
    const fourth = app.run();
    expect(cancels).toBe(2);
    runs[3]({ type: 'failed', message: 'later' });
    await fourth;
    expect(root.textContent).toContain('later');
  });

  it('says so when the house bot cannot start or the replay will not load', async () => {
    const answers: RunResult[] = [
      { type: 'load-error', side: 'b', status: 'error', error: { message: 'Error: x', line: null } },
      { type: 'replay', replay: { ...rusherReplay, rulesSha256: 'other' } },
      { type: 'replay', replay: { ...rusherReplay, v: 2 } as unknown as Replay },
    ];
    const runMatch: RunMatch = () => ({ done: Promise.resolve(answers.shift() as RunResult), cancel: () => {} });
    const { app, root } = page(runMatch);
    await app.run();
    expect(root.textContent).toContain('The house bot could not start: Error: x');
    await app.run();
    expect(root.textContent).toContain('This replay was made with other rules');
    await app.run();
    expect(root.textContent).toContain('The replay could not be read.');
  });
});

describe('the worker runner and the worker code', () => {
  class FakeWorker implements WorkerLike {
    posted: unknown[] = [];
    terminated = false;
    onmessage: ((e: MessageEvent<RunAnswer>) => void) | null = null;
    onerror: ((e: ErrorEvent) => void) | null = null;
    postMessage(m: unknown) {
      this.posted.push(m);
    }
    terminate() {
      this.terminated = true;
    }
    send(a: RunAnswer) {
      this.onmessage?.({ data: a } as MessageEvent<RunAnswer>);
    }
  }

  it('starts a worker per run, passes progress, and ends the worker with the answer', async () => {
    const workers: FakeWorker[] = [];
    const run = workerRunner(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });
    const progress: number[] = [];
    const h = run({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' }, (t) => progress.push(t));
    expect(workers[0].posted).toEqual([{ type: 'run', mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' }]);
    workers[0].send({ type: 'progress', tick: 100 });
    workers[0].send({ type: 'failed', message: 'x' });
    expect(await h.done).toEqual({ type: 'failed', message: 'x' });
    expect(progress).toEqual([100]);
    expect(workers[0].terminated).toBe(true);
    run({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' });
    expect(workers.length).toBe(2);
  });

  /** A fake clock for the watchdog: timers run when the test says. */
  function fakeTimers() {
    let now = 0;
    let next = 1;
    const due = new Map<number, [number, () => void]>();
    return {
      timers: {
        set: (fn: () => void, ms: number) => {
          due.set(next, [now + ms, fn]);
          return next++;
        },
        clear: (id: unknown) => void due.delete(id as number),
      },
      advance(ms: number) {
        now += ms;
        for (const [id, [at, fn]] of [...due]) {
          if (at > now) continue;
          due.delete(id);
          fn();
        }
      },
      get pending() {
        return due.size;
      },
    };
  }

  it('R1.1-4: the watchdog ends a worker that reports nothing for 15 seconds after ready, and says why in plain words', async () => {
    const clock = fakeTimers();
    const w = new FakeWorker();
    const h = workerRunner(() => w, clock.timers)({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' });
    clock.advance(5000);
    w.send({ type: 'ready' });
    clock.advance(STALL_MS - 1);
    expect(w.terminated).toBe(false);
    clock.advance(1);
    expect(await h.done).toEqual({ type: 'failed', message: STALL_TEXT });
    expect(w.terminated).toBe(true);
    expect(clock.pending).toBe(0);
  });

  it('the watchdog waits again after each progress report, and is cleared by the answer and by Cancel', async () => {
    const clock = fakeTimers();
    const w = new FakeWorker();
    const h = workerRunner(() => w, clock.timers)({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' });
    w.send({ type: 'ready' });
    for (let i = 1; i <= 5; i++) {
      clock.advance(STALL_MS - 1000);
      w.send({ type: 'progress', tick: i * 100 });
    }
    expect(w.terminated).toBe(false);
    w.send({ type: 'failed', message: 'x' });
    expect(await h.done).toEqual({ type: 'failed', message: 'x' });
    expect(clock.pending).toBe(0);
    const w2 = new FakeWorker();
    const h2 = workerRunner(() => w2, clock.timers)({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' });
    h2.cancel();
    expect(await h2.done).toEqual({ type: 'cancelled' });
    expect(clock.pending).toBe(0);
    clock.advance(STALL_MS * 2);
    expect(await h2.done).toEqual({ type: 'cancelled' });
  });

  describe('R1.2-1: a slow download of the interpreter is not blamed on the bot', () => {
    it('sends no message before ready, however long the download takes within its own limit', async () => {
      const clock = fakeTimers();
      const w = new FakeWorker();
      const progress: number[] = [];
      const h = workerRunner(() => w, clock.timers)({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' }, (t) => progress.push(t));
      for (let i = 0; i < 7; i++) clock.advance(STALL_MS);
      clock.advance(LOAD_MS - 7 * STALL_MS - 1);
      expect(w.terminated).toBe(false);
      w.send({ type: 'ready' });
      clock.advance(STALL_MS - 1);
      w.send({ type: 'progress', tick: 100 });
      w.send({ type: 'replay', replay: { v: 1 } as unknown as Replay });
      expect(await h.done).toEqual({ type: 'replay', replay: { v: 1 } });
      expect(progress).toEqual([100]);
      expect(clock.pending).toBe(0);
    });

    it('a download that never finishes ends at its own limit with words that do not blame the bot', async () => {
      const clock = fakeTimers();
      const w = new FakeWorker();
      const h = workerRunner(() => w, clock.timers)({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' });
      clock.advance(LOAD_MS - 1);
      expect(w.terminated).toBe(false);
      clock.advance(1);
      expect(await h.done).toEqual({ type: 'failed', message: LOAD_TEXT });
      expect(LOAD_TEXT).not.toMatch(/your bot/i);
      expect(w.terminated).toBe(true);
    });

    it('a bot that hangs while loading, right after ready, is still stopped after 15 seconds', async () => {
      const clock = fakeTimers();
      const w = new FakeWorker();
      const h = workerRunner(() => w, clock.timers)({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' });
      w.send({ type: 'ready' });
      clock.advance(STALL_MS);
      expect(await h.done).toEqual({ type: 'failed', message: STALL_TEXT });
    });

    it('the worker says ready after the interpreter and before either bot loads, and not at all if it cannot be had', async () => {
      const order: string[] = [];
      const counting: typeof factory = async () => {
        order.push('module');
        return factory();
      };
      const req = { type: 'run' as const, mapId: 'open-field', seed: 1, source: bot('function onTick() {}').source, opponent: 'idle' };
      await handleRun(async () => void order.push('download'), counting, req, (a) => order.push(a.type));
      // R1.3-2: the first module (which loads the interpreter's two script chunks) is made before 'ready', and the match
      // uses it: two modules in all, one for each bot.
      expect(order.slice(0, 4)).toEqual(['download', 'module', 'ready', 'module']);
      expect(order.filter((o) => o === 'module')).toHaveLength(2);
      expect(order[order.length - 1]).toBe('replay');

      // The first module cannot be made (a chunk that does not load): no 'ready', no second try, and the failure in
      // plain words, even when a second try would work (R1.F1-4 (3)).
      const noChunk: RunAnswer[] = [];
      let tries = 0;
      const chunkFails: typeof factory = () => (tries++ === 0 ? Promise.reject(new Error('Failed to fetch dynamically imported module')) : factory());
      await handleRun(async () => {}, chunkFails, req, (a) => noChunk.push(a));
      expect(noChunk).toEqual([{ type: 'failed', message: 'The sandbox could not run the match: Failed to fetch dynamically imported module' }]);
      expect(tries).toBe(1);

      const posted: RunAnswer[] = [];
      const broken: typeof factory = () => Promise.reject(new Error('The interpreter could not be loaded (HTTP 404).'));
      await handleRun(() => Promise.reject(new Error('The interpreter could not be loaded (HTTP 404).')), broken, req, (a) => posted.push(a));
      expect(posted).toEqual([{ type: 'failed', message: 'The sandbox could not run the match: The interpreter could not be loaded (HTTP 404).' }]);
      // Manager's minor (f) of m6b: the .wasm's download failed on the network: the plain words, no 'ready'.
      const offline: RunAnswer[] = [];
      await handleRun(() => Promise.reject(new InterpreterDownloadError()), broken, req, (a) => offline.push(a));
      expect(offline).toEqual([{ type: 'failed', message: DOWNLOAD_FAILED_TEXT }]);
      expect(DOWNLOAD_FAILED_TEXT).not.toContain('Failed to fetch');
      // R7.1-2: the download itself. The network failing before the answer, or while the body arrives (a connection
      // cut part-way, in each browser's words), is the download error; a 404 and a body that is not WebAssembly are not.
      const WASM = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
      const answer = (o: { ok?: boolean; status?: number; body?: () => Promise<ArrayBuffer> }) => async () => ({ ok: o.ok ?? true, status: o.status ?? 200, arrayBuffer: o.body ?? (async () => WASM.buffer) });
      for (const words of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed']) {
        await expect(downloadInterpreter('/x.wasm', () => Promise.reject(new TypeError(words)))).rejects.toBeInstanceOf(InterpreterDownloadError);
      }
      for (const words of ['Failed to fetch', 'Content-Length header of network response exceeds response Body.', 'Load failed']) {
        await expect(downloadInterpreter('/x.wasm', answer({ body: () => Promise.reject(new TypeError(words)) }))).rejects.toBeInstanceOf(InterpreterDownloadError);
      }
      await expect(downloadInterpreter('/x.wasm', answer({ ok: false, status: 404 }))).rejects.toThrow('The interpreter could not be loaded (HTTP 404).');
      await expect(downloadInterpreter('/x.wasm', answer({ body: async () => new Uint8Array([1, 2, 3, 4]).buffer }))).rejects.toBeInstanceOf(WebAssembly.CompileError);
      expect(await downloadInterpreter('/x.wasm', answer({}))).toBeInstanceOf(WebAssembly.Module);
    });
  });

  it('cancel ends the worker; a worker error or a worker that cannot start is a plain failure', async () => {
    const w = new FakeWorker();
    const h = workerRunner(() => w)({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' });
    h.cancel();
    expect(await h.done).toEqual({ type: 'cancelled' });
    expect(w.terminated).toBe(true);

    const w2 = new FakeWorker();
    const h2 = workerRunner(() => w2)({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' });
    const preventDefault = vi.fn();
    w2.onerror?.({ preventDefault } as unknown as ErrorEvent);
    expect(await h2.done).toEqual({ type: 'failed', message: 'The sandbox could not start in this browser.' });
    expect(preventDefault).toHaveBeenCalled();

    const h3 = workerRunner(() => {
      throw new Error('no workers');
    })({ mapId: 'open-field', seed: 1, source: 's', opponent: 'idle' });
    expect(await h3.done).toEqual({ type: 'failed', message: 'The sandbox could not start in this browser.' });
  });

  it('runRequest plays the visitor as side A, posts progress, and refuses an unknown opponent', async () => {
    const posted: RunAnswer[] = [];
    const r = await runRequest(factory, { type: 'run', mapId: 'open-field', seed: 1, source: bot('function onTick() {}').source, opponent: 'rusher' }, (a) => posted.push(a));
    expect(r.type).toBe('replay');
    if (r.type === 'replay') {
      expect(r.replay.a).toMatchObject({ name: 'Your bot', house: null });
      expect(r.replay.b).toMatchObject({ name: 'Rusher', house: 'rusher' });
    }
    expect(posted.length).toBeGreaterThan(0);
    expect(posted.every((p) => p.type === 'progress' && p.tick % 100 === 0)).toBe(true);
    expect(await runRequest(factory, { type: 'run', mapId: 'open-field', seed: 1, source: '', opponent: 'nobody' })).toEqual({ type: 'failed', message: 'That opponent does not exist.' });
    const broken = await runRequest(async () => {
      throw new Error('no memory');
    }, { type: 'run', mapId: 'open-field', seed: 1, source: '', opponent: 'idle' });
    expect(broken).toEqual({ type: 'failed', message: 'The sandbox could not run the match: no memory' });
    const bad = await runRequest(factory, { type: 'run', mapId: 'open-field', seed: 1, source: 'function onTick( {', opponent: 'idle' });
    expect(bad).toMatchObject({ type: 'load-error', side: 'a', status: 'syntax' });
  });
});

describe('AC-19: the viewer by keyboard, and its live region', () => {
  function shown() {
    const box = document.createElement('div');
    document.body.append(box);
    const c = clock();
    const v = new Viewer(box, { readToken: (t) => LIGHT[t] ?? '', raf: c.raf, cancelRaf: c.cancelRaf });
    v.show(rusherReplay, states(rusherReplay));
    const key = (k: string, target: HTMLElement = v.canvas) => {
      const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
      target.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    return { box, v, c, key };
  }

  it('with the focus on the canvas: Space plays and pauses, the arrows step one tick, Home and End go to the first and last tick', () => {
    const { v, key } = shown();
    expect(v.canvas.tabIndex).toBe(0);
    expect(v.canvas.getAttribute('aria-label')).toMatch(/^The replay of the match\. Space plays and pauses/);
    expect(key('ArrowRight')).toBe(true);
    expect(key('ArrowRight')).toBe(true);
    expect(v.currentTick).toBe(2);
    key('ArrowLeft');
    expect(v.currentTick).toBe(1);
    key('End');
    expect(v.currentTick).toBe(v.lastTick);
    key('Home');
    expect(v.currentTick).toBe(0);
    key(' ');
    expect(v.isPlaying).toBe(true);
    key(' ');
    expect(v.isPlaying).toBe(false);
    // Another key is left alone, and a focused button keeps its own keys.
    expect(key('a')).toBe(false);
    const play = [...v.root.querySelectorAll('button')].find((b) => b.textContent === 'Play')!;
    expect(key(' ', play)).toBe(false);
    expect(v.isPlaying).toBe(false);
  });

  it('says the tick and each side\'s units and buildings in a polite live region, at most once a second while playing', () => {
    const { v, c, key } = shown();
    expect(v.live.getAttribute('aria-live')).toBe('polite');
    expect(v.live.textContent).toBe(tickSummary(v.stateNow()!, v.lastTick));
    expect(v.live.textContent).toMatch(/^Tick 0 of \d+: A has \d+ units? and \d+ buildings?, B has \d+ units? and \d+ buildings?$/);
    const s = v.stateNow()!;
    const units = (side: 0 | 1) => s.entities.filter((e) => e.side === side && e.hp > 0 && ['worker', 'marine', 'brute'].includes(e.type)).length;
    expect(v.live.textContent).toContain(`A has ${units(0)} unit`);
    key('End');
    expect(v.live.textContent).toMatch(new RegExp(`^Tick ${v.lastTick} of ${v.lastTick}:`));
    key('Home');
    v.play();
    c.frame(0);
    c.frame(100); // tick 1: tick 0 was just said, so the first line while playing waits its second
    expect(v.currentTick).toBe(1);
    expect(v.live.textContent).toMatch(/^Tick 0 of /);
    c.frame(500); // ticks later, under a second: not said again
    expect(v.currentTick).toBeGreaterThan(1);
    expect(v.live.textContent).toMatch(/^Tick 0 of /);
    c.frame(1200); // a second after play started
    expect(v.live.textContent).toMatch(new RegExp(`^Tick ${v.currentTick} of `));
    const said = v.currentTick;
    c.frame(1500); // ticks on, not yet said
    expect(v.currentTick).toBeGreaterThan(said);
    expect(v.live.textContent).toMatch(new RegExp(`^Tick ${said} of `));
    // A pause says the tick it stopped on, also one not said yet (R6a.1-4 (2)).
    v.pause();
    expect(v.live.textContent).toMatch(new RegExp(`^Tick ${v.currentTick} of `));
    expect(v.currentTick).not.toBe(said);
    // Back to "nothing run yet": the region is emptied.
    v.setEmpty();
    expect(v.live.textContent).toBe('');
  });

  it('a one-word count is singular, and the region is empty before a replay', () => {
    const box = document.createElement('div');
    document.body.append(box);
    const v = new Viewer(box, { readToken: () => '', raf: () => 0, cancelRaf: () => {} });
    expect(v.live.textContent).toBe('');
    const s = states(rusherReplay).at(0);
    const one = { ...s, entities: s.entities.filter((e) => e.side === 1 || e.type === 'base').slice(0, 1) };
    expect(tickSummary(one, 10)).toMatch(/^Tick 0 of 10: A has 0 units and 1 building, B has 0 units and 0 buildings$/);
  });
});

describe('AC-19 after code review round 1 of m6a (R6a.1-4) and Manager\'s minor (b)', () => {
  function shown() {
    const box = document.createElement('div');
    document.body.append(box);
    const c = clock();
    const v = new Viewer(box, { readToken: (t) => LIGHT[t] ?? '', raf: c.raf, cancelRaf: c.cancelRaf });
    v.show(rusherReplay, states(rusherReplay));
    const key = (k: string, mods: KeyboardEventInit = {}) => {
      const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods });
      v.canvas.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    return { v, c, key };
  }

  it('leaves keys with Alt, Ctrl or Meta and Shift+Space to the browser, and a held Space toggles once and does not scroll', () => {
    const { v, key } = shown();
    key('ArrowRight');
    for (const mods of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }]) {
      expect(key('ArrowLeft', mods)).toBe(false);
      expect(key('Home', mods)).toBe(false);
      expect(key(' ', mods)).toBe(false);
    }
    expect(v.currentTick).toBe(1);
    expect(key(' ', { shiftKey: true })).toBe(false);
    expect(v.isPlaying).toBe(false);
    expect(key(' ')).toBe(true);
    expect(v.isPlaying).toBe(true);
    // R6a.2-1: a repeat is taken (no page scroll) and changes nothing.
    expect(key(' ', { repeat: true })).toBe(true);
    expect(v.isPlaying).toBe(true);
    v.pause();
    expect(key(' ', { repeat: true })).toBe(true);
    expect(v.isPlaying).toBe(false);
    v.play();
    // Shift with an arrow is still a step.
    v.pause();
    expect(key('ArrowRight', { shiftKey: true })).toBe(true);
  });

  it('a restart from the last tick says one line, not two in a moment', () => {
    const { v, c, key } = shown();
    key('End');
    const lines: string[] = [];
    new MutationObserver(() => lines.push(v.live.textContent ?? '')).observe(v.live, { childList: true, characterData: true, subtree: true });
    lines.length = 0;
    key(' ');
    c.frame(0);
    c.frame(150);
    c.frame(300);
    return Promise.resolve().then(() => {
      expect(v.currentTick).toBeGreaterThan(0);
      expect(lines.filter((l) => l !== '')).toEqual([expect.stringMatching(/^Tick 0 of /)]);
    });
  });
});
