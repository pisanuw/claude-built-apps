// @vitest-environment jsdom
/**
 * Milestone 4 under jsdom: AC-34 ("Make your own"), AC-35 ("Ask the referee", the worker and its 10-second limit),
 * AC-36 (the challenge code and its link), AC-37 (a challenge opened in a fresh browser) and AC-38 (analytics).
 * e2e/m4.spec.ts plays the same in a real browser, with the real worker.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { CODE_MAX, decodeProgram, encodeProgram } from '../src/core/challenge';
import { ACTION_OPS, CONDITION_OPS, EXAMPLE, fixActions, fixProgram, withJars } from '../src/core/make';
import { checkProgram, type Action, type Condition, type Program } from '../src/core/program';
import { judge as judgeHere } from '../src/core/referee';
import { proofSentences } from '../src/core/messages';
import { programSentences } from '../src/core/render';
import { seeded, randomProgram } from '../src/gen/random';
import type { KV } from '../src/lib/day-store';
import { mountApp, routeOf, type App, type AppOptions, type Track } from '../src/ui/app';
import { answer, defaultJudge, JUDGE_MS, pageJudge, workerJudge, type Judge, type Judged, type WorkerAnswer, type WorkerLike } from '../src/ui/judge';
import type { Schedule } from '../src/ui/run';
import { F } from './fixtures';

const noClock: Schedule = () => () => undefined;
const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};
const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const text = (sel: string) => $(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name);
const press = (name: string) => button(name)!.click();
const cardLines = () => [...document.querySelectorAll('.mk-card .program li, .challenge-play .program li')].map((li) => li.textContent);
const options = (id: string) => [...($(`#${id}`) as HTMLSelectElement).options].map((o) => o.value);
const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};

let app: App | null = null;
afterEach(() => {
  app?.stop();
  app = null;
});

function page(opts: AppOptions = {}, hash = '#/make') {
  history.replaceState(null, '', hash);
  document.body.innerHTML = '<div id="app"><header><nav class="menu"><a href="#/">Today</a><a href="#/make">Make your own</a></nav></header><main id="main"></main></div>';
  const store = (opts.store as ReturnType<typeof memory>) ?? memory();
  app = mountApp(document.getElementById('app')!, { now: () => Date.parse('2026-12-26T12:00:00Z'), clock: noClock, reducedMotion: () => true, judge: pageJudge, store, ...opts });
  return { app, store };
}

/** A judge the test answers by hand. */
function handJudge() {
  const calls: Program[] = [];
  /** The judgings not yet answered or cancelled, oldest first. */
  const answers: ((j: Judged) => void)[] = [];
  let cancels = 0;
  const judge: Judge = (p) => {
    calls.push(p);
    let settle!: (j: Judged) => void;
    const result = new Promise<Judged>((r) => (settle = r));
    answers.push(settle);
    return {
      result,
      cancel: () => {
        cancels++;
        answers.splice(answers.indexOf(settle), 1);
        settle({ kind: 'cancelled' });
      },
    };
  };
  return {
    judge,
    calls,
    cancels: () => cancels,
    give: (j: Judged) => answers.shift()!(j),
    real: () => answers.shift()!({ kind: 'verdict', verdict: judgeHere(calls[calls.length - 1]) }),
  };
}

/** Picks `value` in the list `id`, which must offer it. */
function choose(id: string, value: string) {
  const s = $(`#${id}`) as HTMLSelectElement;
  expect(options(id), `${id} offers ${value}`).toContain(value);
  s.value = value;
  s.dispatchEvent(new Event('change'));
}
function setCondition(prefix: string, c: Condition) {
  choose(`${prefix}-jar`, c.jar);
  choose(`${prefix}-op`, c.op);
  if ('k' in c) choose(`${prefix}-k`, String(c.k));
}
function setAction(prefix: string, a: Action) {
  choose(`${prefix}-op`, a.op);
  if (a.op === 'pour') {
    choose(`${prefix}-jar`, a.from);
    choose(`${prefix}-to`, a.to);
  } else {
    choose(`${prefix}-jar`, a.jar);
    if ('k' in a) choose(`${prefix}-k`, String(a.k));
  }
}
function setActions(prefix: string, list: Action[]) {
  setAction(`${prefix}-a0`, list[0]);
  if (list.length > 1) {
    if (!$(`#${prefix}-a1-op`)) ($(`#${prefix}-a1-add`) as HTMLButtonElement).click();
    setAction(`${prefix}-a1`, list[1]);
  } else if ($(`#${prefix}-a1-op`)) choose(`${prefix}-a1-op`, 'none');
}
/** Builds `p` in the form, through its lists and buttons only. */
function build(p: Program) {
  choose('mk-jars', String(p.start.length));
  p.start.forEach((v, i) => choose(`mk-start-${i}`, String(v)));
  setCondition('mk-stop', p.stop);
  while ($('#mk-l0-remove')) ($('#mk-l0-remove') as HTMLButtonElement).click();
  p.lines.forEach((l, i) => {
    ($('#mk-add-line') as HTMLButtonElement).click();
    setCondition(`mk-l${i}`, l.if);
    setActions(`mk-l${i}`, l.do);
  });
  setActions('mk-o', p.otherwise);
}

describe('routes and the menu', () => {
  it('#/make and #/c/<code> are routes; the menu offers "Make your own"', () => {
    expect(routeOf('#/make')).toEqual({ name: 'make' });
    expect(routeOf('#/c/1.5.re0.oar1')).toEqual({ name: 'c', code: '1.5.re0.oar1' });
    expect(routeOf('#/c/')).toEqual({ name: 'c', code: '' });
    expect(routeOf('#/maker')).toEqual({ name: 'today' });
    page();
    expect($('.menu a[href="#/make"]')!.getAttribute('aria-current')).toBe('page');
    expect(text('#make-heading')).toBe('Make your own');
  });
});

describe('AC-34 "Make your own"', () => {
  it('opens on a working example (F6), with the game\'s program card beside the form', () => {
    page();
    expect(EXAMPLE).toEqual(F.F6);
    expect(cardLines()).toEqual(programSentences(F.F6));
    expect(text('.mk-card .note')).toBe('Before each turn, check the stop rule. Each turn, do the first line that fits.');
    expect(($('#mk-jars') as HTMLSelectElement).value).toBe('2');
    expect(($('#mk-start-0') as HTMLSelectElement).value).toBe('5');
    expect(button('Ask the referee')).toBeDefined();
  });

  it('the lists offer only section 2\'s words and ranges', () => {
    page();
    expect(options('mk-jars')).toEqual(['1', '2', '3']);
    expect(options('mk-start-0')).toEqual(Array.from({ length: 100 }, (_, i) => String(i)));
    expect(options('mk-stop-jar')).toEqual(['red', 'blue']);
    expect(options('mk-stop-op')).toEqual(['eq', 'ge', 'lt', 'even', 'odd']);
    expect([...($('#mk-stop-op') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(CONDITION_OPS.map(([, w]) => w));
    expect(options('mk-stop-k')).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    choose('mk-stop-op', 'ge');
    expect(options('mk-stop-k')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    // No second "or more" after the number (milestone 6, D-69): the list's word holds it.
    expect($('.mk-part:nth-of-type(2) .mk-word')).toBeNull();
    choose('mk-stop-op', 'lt');
    expect(options('mk-stop-k')[0]).toBe('1');
    choose('mk-stop-op', 'even');
    expect($('#mk-stop-k')).toBeNull();
    // The first action: every word (a pour has two jars to use); add and take take 1 to 9.
    expect(options('mk-o-a0-op')).toEqual(ACTION_OPS.map(([op]) => op));
    expect(options('mk-o-a0-k')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    choose('mk-o-a0-op', 'double');
    expect($('#mk-o-a0-k')).toBeNull();
    choose('mk-o-a0-op', 'triple');
    expect([...document.querySelectorAll('#mk-o-a0-op ~ *')].map((e) => (e.tagName === 'SELECT' ? `[${(e as HTMLSelectElement).value}]` : e.textContent))).toEqual(['[red]', 'and add 1']);
    expect(cardLines().at(-1)).toBe('Otherwise: triple red and add 1, add 2 to blue.');
    // One jar: no pour, and every list names red only.
    choose('mk-jars', '1');
    expect(options('mk-o-a0-op')).toEqual(['add', 'take', 'double', 'triple', 'halve']);
    expect(options('mk-stop-jar')).toEqual(['red']);
    expect($('#mk-start-1')).toBeNull();
    choose('mk-jars', '3');
    expect(options('mk-start-2')).toHaveLength(100);
    expect(options('mk-stop-jar')).toEqual(['red', 'blue', 'gold']);
  });

  it('zero to three "if" lines: added and removed with buttons', () => {
    page();
    expect(document.querySelectorAll('.mk-line')).toHaveLength(1);
    press('Add an "if" line');
    press('Add an "if" line');
    expect(document.querySelectorAll('.mk-line')).toHaveLength(3);
    expect(button('Add an "if" line')).toBeUndefined();
    expect(cardLines()).toHaveLength(6);
    expect(cardLines()[4]).toBe('3. If red is 0: add 1 to red.');
    press('Remove line 1');
    press('Remove line 1');
    press('Remove line 1');
    expect(document.querySelectorAll('.mk-line')).toHaveLength(0);
    expect(cardLines()).toEqual(['Start: red 5, blue 0.', 'Stop when red is 0.', 'Otherwise: take 1 from red, add 2 to blue.']);
    expect(document.activeElement).toBe($('#mk-add-line'));
  });

  it('a line\'s two actions cannot name the same jar: the second lists only free jars, and moves or goes when the first takes its jar', () => {
    page();
    // Otherwise: take 1 from red, add 2 to blue.
    expect(options('mk-o-a1-jar')).toEqual(['blue']);
    expect(options('mk-o-a0-jar')).toEqual(['red', 'blue']);
    choose('mk-o-a0-jar', 'blue'); // the first now takes blue: the second moves to red
    expect(cardLines().at(-1)).toBe('Otherwise: take 1 from blue, add 2 to red.');
    choose('mk-o-a0-op', 'pour'); // a pour changes both jars: no jar is left for a second action
    expect(cardLines().at(-1)).toBe('Otherwise: pour all of blue into red.');
    expect($('#mk-o-a1-op')).toBeNull();
    expect(button('Add a second action')).toBeUndefined();
    // Nearest case: three jars leave gold for a second action.
    choose('mk-jars', '3');
    expect(options('mk-o-a0-op')).toContain('pour');
    press('Add a second action');
    expect(options('mk-o-a1-jar')).toEqual(['gold']);
    expect(options('mk-o-a1-op')).not.toContain('pour');
    expect(cardLines().at(-1)).toBe('Otherwise: pour all of blue into red, add 1 to gold.');
    choose('mk-o-a1-op', 'none');
    expect(cardLines().at(-1)).toBe('Otherwise: pour all of blue into red.');
    // A pour lists two different jars, each without the other.
    expect(options('mk-o-a0-jar')).toEqual(['blue', 'gold']);
    expect(options('mk-o-a0-to')).toEqual(['red', 'gold']);
  });

  it('the card updates with each change, and the focus stays on the list that changed', () => {
    page();
    choose('mk-start-0', '42');
    expect(cardLines()[0]).toBe('Start: red 42, blue 0.');
    expect(document.activeElement).toBe($('#mk-start-0'));
    choose('mk-l0-op', 'odd');
    expect(cardLines()[2]).toBe('1. If blue is odd: take 3 from blue, add 1 to red.');
    expect(document.activeElement).toBe($('#mk-l0-op'));
    choose('mk-jars', '1');
    expect(cardLines()).toEqual(['Start: red 42.', 'Stop when red is 0.', '1. If red is odd: take 3 from red.', 'Otherwise: take 1 from red.']);
    expect(document.activeElement).toBe($('#mk-jars'));
  });

  it('builds any fixture through the lists alone; the card is the game\'s renderer each time', () => {
    page();
    for (const id of ['F1', 'F2', 'F3', 'F4', 'F5', 'F7', 'F8', 'F9']) {
      build(F[id]);
      expect(cardLines(), id).toEqual(programSentences(F[id]));
    }
  });

  it('fixProgram keeps every program valid: 500 random programs, each edited at random, stay inside the language', () => {
    const r = seeded(4);
    const jarsOf = ['red', 'blue', 'gold'] as const;
    for (let n = 0; n < 500; n++) {
      const p = randomProgram(r);
      expect(fixProgram(p)).toEqual(p); // a valid program is left as it is
      const j = jarsOf[Math.floor(r() * 3)];
      const edited: Program = {
        ...p,
        start: Array.from({ length: 1 + Math.floor(r() * 3) }, () => Math.floor(r() * 150) - 20),
        stop: { ...p.stop, jar: j },
        otherwise: [{ op: 'pour', from: j, to: jarsOf[Math.floor(r() * 3)] }, ...p.otherwise],
      };
      const fixed = fixProgram(edited);
      expect(checkProgram(fixed), JSON.stringify(edited)).toBeNull();
      expect(checkProgram(withJars(p, 1 + Math.floor(r() * 3)))).toBeNull();
    }
    expect(fixActions([{ op: 'pour', from: 'red', to: 'blue' }], ['red'])).toEqual([{ op: 'add', jar: 'red', k: 1 }]);
  });
});

describe('AC-35 "Ask the referee"', () => {
  it('judging shows "Checking..." and "Cancel"; F1, F3, F4 and F8 give their verdict and proof', async () => {
    const h = handJudge();
    page({ judge: h.judge });
    for (const id of ['F1', 'F3', 'F4', 'F8']) {
      build(F[id]);
      press('Ask the referee');
      expect(h.calls.at(-1)).toEqual(F[id]);
      expect(text('.checking')).toBe('Checking...');
      expect(document.activeElement).toBe(button('Cancel'));
      h.real();
      await flush();
      const v = judgeHere(F[id]);
      expect(text('.mk-verdict'), id).toBe(v.kind === 'stops' ? 'The referee proves it stops.' : 'The referee proves it never stops.');
      expect([...document.querySelectorAll('.mk-referee .proof p')].map((p) => p.textContent), id).toEqual(proofSentences(F[id], v));
      expect(document.activeElement).toBe($('#mk-said'));
      expect(button('Copy the challenge link')).toBeDefined();
    }
    expect(judgeHere(F.F1).kind).toBe('stops');
    expect(judgeHere(F.F3).kind).toBe('circle');
    expect(judgeHere(F.F4).kind).toBe('grows');
    expect(judgeHere(F.F8).kind).toBe('trapped');
  });

  it('F7: "The referee cannot prove this one, so it cannot be a challenge." and no link', async () => {
    page();
    build(F.F7);
    press('Ask the referee');
    await flush();
    expect(text('.mk-problem')).toBe('The referee cannot prove this one, so it cannot be a challenge.');
    expect(button('Copy the challenge link')).toBeUndefined();
  });

  it('a program stopped at the start says so, and is not sent to the referee', () => {
    const h = handJudge();
    page({ judge: h.judge });
    choose('mk-start-0', '0'); // red 0, and the stop rule is "red is 0"
    press('Ask the referee');
    expect(text('.mk-problem')).toBe('It has stopped before the first turn. Change a start number or the stop rule.');
    expect(h.calls).toEqual([]);
    // Nearest case: red 1 is judged.
    choose('mk-start-0', '1');
    press('Ask the referee');
    expect(h.calls).toHaveLength(1);
  });

  it('a worker that does not answer in 10 seconds is ended, and the program treated as one the referee cannot prove', async () => {
    const workers: FakeWorker[] = [];
    const timers: { fn: () => void; ms: number }[] = [];
    page({ judge: workerJudge(() => (workers.push(new FakeWorker()), workers.at(-1)!), (fn, ms) => (timers.push({ fn, ms }), () => undefined)) });
    press('Ask the referee');
    expect(workers[0].posted).toEqual([F.F6]);
    expect(timers.map((t) => t.ms)).toEqual([10_000]);
    timers[0].fn();
    await flush();
    expect(workers[0].terminated).toBe(true);
    expect(text('.mk-problem')).toBe('The referee cannot prove this one, so it cannot be a challenge.');
    // Its late answer changes nothing.
    workers[0].reply({ verdict: judgeHere(F.F6) });
    await flush();
    expect(text('.mk-problem')).toBe('The referee cannot prove this one, so it cannot be a challenge.');
  });

  it('"Cancel" ends the judging and gives back "Ask the referee"; a change to the program ends it too', async () => {
    const h = handJudge();
    page({ judge: h.judge });
    press('Ask the referee');
    press('Cancel');
    expect(h.cancels()).toBe(1);
    expect(document.activeElement).toBe(button('Ask the referee'));
    press('Ask the referee');
    choose('mk-start-0', '6');
    expect(h.cancels()).toBe(2);
    expect(button('Ask the referee')).toBeDefined();
    expect($('.checking')).toBeNull();
    // A verdict is cleared by a change too.
    press('Ask the referee');
    h.real();
    await flush();
    expect($('.mk-verdict')).not.toBeNull();
    choose('mk-start-0', '7');
    expect($('.mk-verdict')).toBeNull();
  });

  it('a verdict that comes after the player left "Make your own" is kept for the way back, and draws nothing elsewhere', async () => {
    const h = handJudge();
    page({ judge: h.judge });
    press('Ask the referee');
    go('#/why');
    h.real();
    await flush();
    expect($('#why-heading')).not.toBeNull();
    go('#/make');
    expect(text('.mk-verdict')).toBe('The referee proves it stops.');
  });
});

class FakeWorker implements WorkerLike {
  posted: Program[] = [];
  terminated = false;
  onmessage: ((e: MessageEvent<WorkerAnswer>) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  postMessage(p: Program) {
    this.posted.push(p);
  }
  terminate() {
    this.terminated = true;
  }
  reply(a: WorkerAnswer) {
    this.onmessage?.({ data: a } as MessageEvent<WorkerAnswer>);
  }
}

describe('the worker and its client (judge.ts, referee.worker.ts)', () => {
  const run = (setup: (w: FakeWorker, timers: (() => void)[]) => void, make?: () => WorkerLike) => {
    const w = new FakeWorker();
    const timers: (() => void)[] = [];
    let stopped = 0;
    const j = workerJudge(make ?? (() => w), (fn) => (timers.push(fn), () => void stopped++))(F.F1);
    setup(w, timers);
    return { j, w, stopped: () => stopped };
  };

  it('a verdict ends the worker and the timer', async () => {
    const r = run((w) => w.reply({ verdict: judgeHere(F.F1) }));
    expect(await r.j.result).toEqual({ kind: 'verdict', verdict: judgeHere(F.F1) });
    expect(r.w.terminated).toBe(true);
    expect(r.stopped()).toBe(1);
  });

  it('an answer that the program is not one, or an error after the worker started: failed', async () => {
    expect(await run((w) => w.reply({ invalid: 'x' })).j.result).toEqual({ kind: 'failed' });
    const r = run((w) => (w.reply({ ready: true }), w.onerror!(new Event('error'))));
    expect(await r.j.result).toEqual({ kind: 'failed' });
    expect(r.w.terminated).toBe(true);
  });

  it('a worker that cannot start (its script not fetched, offline) or cannot be made: the page\'s referee judges (D-83)', async () => {
    const r = run((w) => w.onerror!(new Event('error')));
    expect(await r.j.result).toEqual({ kind: 'verdict', verdict: judgeHere(F.F1) });
    expect(r.w.terminated).toBe(true);
    expect(r.stopped()).toBeGreaterThanOrEqual(1);
    const thrown = run(
      () => undefined,
      () => {
        throw new Error('no worker');
      },
    );
    expect(await thrown.j.result).toEqual({ kind: 'verdict', verdict: judgeHere(F.F1) });
    // A program the page's referee refuses is still "failed", as from the worker.
    const bad = workerJudge(() => {
      const w = new FakeWorker();
      queueMicrotask(() => w.onerror!(new Event('error')));
      return w;
    }, () => () => undefined)({ ...F.F1, start: [100] } as Program);
    expect(await bad.result).toEqual({ kind: 'failed' });
  });

  it('nearest cases: cancel while the page judges gives cancelled; the worker\'s "started" alone settles nothing', async () => {
    const c = run((w) => w.onerror!(new Event('error')));
    c.j.cancel();
    expect(await c.j.result).toEqual({ kind: 'cancelled' });
    let settled = false;
    const s = run((w) => w.reply({ ready: true }));
    void s.j.result.then(() => (settled = true));
    await flush();
    expect(settled).toBe(false);
    s.w.reply({ verdict: judgeHere(F.F1) });
    expect(await s.j.result).toEqual({ kind: 'verdict', verdict: judgeHere(F.F1) });
  });

  it('the limit ends it as a timeout; cancel ends it as cancelled; whatever comes after is ignored', async () => {
    const t = run((_w, timers) => timers[0]());
    expect(await t.j.result).toEqual({ kind: 'timeout' });
    t.w.reply({ verdict: judgeHere(F.F1) });
    const c = run(() => undefined);
    c.j.cancel();
    c.w.reply({ verdict: judgeHere(F.F1) });
    expect(await c.j.result).toEqual({ kind: 'cancelled' });
    expect(c.w.terminated).toBe(true);
    expect(JUDGE_MS).toBe(10_000);
  });

  it('answer(): the verdict of a program, and a refusal of anything else; the worker posts it', async () => {
    expect(answer(F.F4)).toEqual({ verdict: judgeHere(F.F4) });
    expect(answer({ ...F.F4, verdict: 'stops' })).toEqual({ invalid: expect.any(String) });
    const posted: unknown[] = [];
    const g = globalThis as unknown as { self: unknown };
    const before = g.self;
    const fakeSelf: { onmessage: ((e: MessageEvent) => void) | null; postMessage: (m: unknown) => void } = { onmessage: null, postMessage: (m) => posted.push(m) };
    g.self = fakeSelf;
    try {
      await import('../src/ui/referee.worker');
      fakeSelf.onmessage!({ data: F.F1 } as MessageEvent);
    } finally {
      g.self = before;
    }
    expect(posted).toEqual([{ ready: true }, { verdict: judgeHere(F.F1) }]);
  });

  it('pageJudge (no Worker): the verdict, a refusal as failed, and cancel before it runs', async () => {
    expect(await pageJudge(F.F3).result).toEqual({ kind: 'verdict', verdict: judgeHere(F.F3) });
    expect(await pageJudge({ ...F.F3, start: [100] }).result).toEqual({ kind: 'failed' });
    const j = pageJudge(F.F3);
    j.cancel();
    expect(await j.result).toEqual({ kind: 'cancelled' });
  });

  it('defaultJudge: the page judges where there is no Worker, a worker where there is one', () => {
    const g = globalThis as unknown as { Worker?: unknown };
    const before = g.Worker;
    try {
      delete g.Worker;
      expect(defaultJudge()).toBe(pageJudge);
      g.Worker = function () {};
      expect(defaultJudge()).not.toBe(pageJudge);
    } finally {
      g.Worker = before;
    }
  });
});

describe('AC-36 the challenge link', () => {
  it('"Copy the challenge link": #/c/<code>, at most 600 characters, encoding only the program', async () => {
    const copied: string[] = [];
    page({ nav: { clipboard: { writeText: async (t) => void copied.push(t) } } });
    press('Ask the referee');
    await flush();
    press('Copy the challenge link');
    await flush();
    expect(text('.challenge-status')).toBe('Copied');
    expect(copied).toEqual(['https://will-it-stop.hintwise.org/#/c/1.5-0.re0.bg3_tb3~ar1.otr1~ab2']);
    const code = copied[0].split('#/c/')[1];
    expect(code.length).toBeLessThanOrEqual(CODE_MAX);
    expect(decodeProgram(code)).toEqual(F.F6);
    expect(code).toMatch(/^[0-9a-z.~_-]+$/);
  });

  it('a clipboard that fails shows the link to copy by hand', async () => {
    page({ nav: { clipboard: { writeText: () => Promise.reject(new Error('denied')) } } });
    press('Ask the referee');
    await flush();
    press('Copy the challenge link');
    await flush();
    expect(text('.challenge-status')).toBe('The link could not be copied. Here it is to copy yourself:');
    expect(text('.challenge-text')).toBe('https://will-it-stop.hintwise.org/#/c/1.5-0.re0.bg3_tb3~ar1.otr1~ab2');
    press('Copy the challenge link');
    await flush();
    expect(document.querySelectorAll('.challenge-text')).toHaveLength(1);
  });

  it('500 random programs decode back to equal ones; the longest program fits well under 600', () => {
    const r = seeded(36);
    for (let n = 0; n < 500; n++) {
      const p = randomProgram(r);
      const code = encodeProgram(p);
      expect(code.length).toBeLessThanOrEqual(CODE_MAX);
      expect(decodeProgram(code), code).toEqual(p);
    }
    const line = { if: { jar: 'gold' as const, op: 'ge' as const, k: 9 }, do: [{ op: 'pour' as const, from: 'gold' as const, to: 'blue' as const }, { op: 'take' as const, jar: 'red' as const, k: 9 }] };
    const longest: Program = { start: [99, 99, 99], stop: { jar: 'gold', op: 'lt', k: 9 }, lines: [line, line, line], otherwise: line.do };
    expect(checkProgram(longest)).toBeNull();
    expect(encodeProgram(longest).length).toBeLessThan(100);
  });

  it.each([
    ['', 'empty'],
    ['1.5-0', 'too few parts'],
    ['2.5-0.re0.otr1', 'unknown version'],
    ['1.5-0.re0.otr1'.padEnd(601, 'x'), 'too long'],
    ['1.100.re0.otr1', 'a start over 99'],
    ['1.05.re0.otr1', 'a leading zero'],
    ['1.1-2-3-4.re0.otr1', 'four jars'],
    ['1.5.rg0.otr1', '"or more" with 0'],
    ['1.5.re0.otr0', 'take 0'],
    ['1.5.be0.otr1', 'a jar the program does not have'],
    ['1.5-0.re0.otr1~ar2', 'two actions on one jar'],
    ['1.5-0.re0.ttr1~ab2', 'no such action'],
    ['1.5-0.re0.otr1~ab2~ab3', 'three actions'],
    ['1.5-0.re0.rv_ar1.rv_ar1.rv_ar1.rv_ar1.otr1', 'four lines'],
    ['1.5-0.re0.otr1~ab2.s17', 'a verdict added'],
    ['1.5-0.re0.otr1~ab2.v', 'something after Otherwise'],
    ['1.5-0.re0.otr1%7Cab2', 'an escaped character the grammar does not have'],
    ['1.5.re0.rv_.otr1', 'a line with no action'],
    ['1.5.re0.rv_ar1_ar2.otr1', 'two "_"'],
  ])('%j (%s): "This challenge link is broken." with a button to today\'s set, and nothing is run', (code) => {
    expect(decodeProgram(code)).toBeNull();
    const h = handJudge();
    page({ judge: h.judge }, `#/c/${code}`);
    expect(text('#program-heading')).toBe('This challenge link is broken.');
    expect($('.missing a.button-link')!.getAttribute('href')).toBe('#/');
    expect(h.calls).toEqual([]);
  });

  it('a program stopped at the start is a broken link too (no link to one is ever made), and is not run', () => {
    const h = handJudge();
    page({ judge: h.judge }, '#/c/1.0.re0.oar1');
    expect(decodeProgram('1.0.re0.oar1')).not.toBeNull();
    expect(text('#program-heading')).toBe('This challenge link is broken.');
    expect(h.calls).toEqual([]);
  });
});

describe('AC-37 a challenge opened in a fresh browser', () => {
  const F4code = encodeProgram(F.F4);

  it('"A friend bets you cannot call this one.", the program, the two buttons and "Checking..."; the verdict is this browser\'s', async () => {
    const h = handJudge();
    const { store } = page({ judge: h.judge }, `#/c/${F4code}`);
    expect(text('#program-heading')).toBe('A friend bets you cannot call this one.');
    expect(cardLines()).toEqual(programSentences(F.F4));
    expect(button('It stops')).toBeDefined();
    expect(button('It never stops')).toBeDefined();
    expect(text('.checking')).toBe('Checking...');
    expect(h.calls).toEqual([F.F4]);
    expect($('.balance')).toBeNull();
    expect($('input[name="stake"]')).toBeNull();
    h.real();
    await flush();
    expect($('.checking')).toBeNull();
    press('It never stops');
    expect($('.bonus')).toBeNull();
    expect(text('.result-heading')).toBe('You were right');
    expect([...document.querySelectorAll('.result .proof p')].map((p) => p.textContent)).toEqual(proofSentences(F.F4, judgeHere(F.F4)));
    expect($('.result a[href="#/make"]')!.textContent).toBe('Make your own');
    expect($('.crowd')).toBeNull();
    expect($('.send')).toBeNull();
    // Nothing is stored for a challenge.
    expect([...store.map.keys()].sort()).toEqual(['wis.day.guest']);
  });

  it('with motion: the run, then the result with the jars after the run (and the cut-short line for a program that never stops)', async () => {
    const jobs: (() => void)[] = [];
    page({ reducedMotion: () => false, schedule: (fn) => (jobs.push(fn), () => undefined) }, `#/c/${F4code}`);
    await flush();
    press('It stops');
    expect(text('#run-heading')).toBe('You said it stops.');
    expect(document.activeElement).toBe($('#run-heading'));
    press('Skip to the result');
    expect(text('.result-heading')).toBe('You were wrong');
    expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    expect(text('.run-end')).toMatch(/^The run stops showing at turn \d+\. It would go on like this for ever\.$/);
  });

  it('a bet before the verdict: "You said it stops." with "Checking...", then the result when it comes', async () => {
    const h = handJudge();
    page({ judge: h.judge }, `#/c/${encodeProgram(F.F1)}`);
    press('It stops');
    expect(text('#run-heading')).toBe('You said it stops.');
    expect(text('.checking')).toBe('Checking...');
    expect(button('It never stops')).toBeUndefined();
    h.real();
    await flush();
    expect(text('.result-heading')).toBe('You were right');
    expect(document.activeElement).toBe($('.result-heading'));
  });

  it.each([
    [{ kind: 'verdict', verdict: { kind: 'unknown', lastTurn: 1, passedAt: null } } as Judged, 'unknown'],
    [{ kind: 'timeout' } as Judged, 'no answer in 10 seconds'],
    [{ kind: 'failed' } as Judged, 'a failed worker'],
  ])('%#: %s gives "The referee cannot prove this one." and no bet', async (judged) => {
    const h = handJudge();
    page({ judge: h.judge }, `#/c/${encodeProgram(F.F7)}`);
    h.give(judged);
    await flush();
    expect(text('.mk-problem')).toBe('The referee cannot prove this one.');
    expect(button('It stops')).toBeUndefined();
    expect($('.challenge-play a[href="#/make"]')).not.toBeNull();
  });

  it('a bet placed before a verdict the referee cannot prove ends on that message', async () => {
    const h = handJudge();
    page({ judge: h.judge }, `#/c/${encodeProgram(F.F7)}`);
    press('It stops');
    h.give({ kind: 'timeout' });
    await flush();
    expect(text('.mk-problem')).toBe('The referee cannot prove this one.');
    expect(document.activeElement).toBe($('#result-c'));
  });

  it('leaving the challenge ends its judging; coming back judges it again; another code is another challenge', async () => {
    const h = handJudge();
    page({ judge: h.judge }, `#/c/${F4code}`);
    go('#/');
    expect(h.cancels()).toBe(1);
    go(`#/c/${F4code}`);
    expect(h.calls).toHaveLength(2);
    go(`#/c/${encodeProgram(F.F1)}`);
    expect(h.cancels()).toBe(2);
    expect(h.calls.at(-1)).toEqual(F.F1);
    h.real();
    await flush();
    expect($('.checking')).toBeNull();
    // The cancelled judging's answer, had it come, would draw nothing: it is already settled as cancelled.
  });

  it('"Show the first turn" and "Check it yourself" work here too', async () => {
    page({}, `#/c/${encodeProgram(F.F6)}`);
    await flush();
    press('Show the first turn');
    expect(text('.first-turn')).toContain('Turn 1');
    press('It stops');
    press('Check it yourself');
    expect($('.check')).not.toBeNull();
  });
});

describe('AC-38 analytics', () => {
  function recorder() {
    const calls: [string, Record<string, unknown> | undefined][] = [];
    const track: Track = (name, props) => void calls.push([name, props]);
    return { calls, track };
  }

  it('bet (tier, side, right) for each daily bet, day_done (chips) after the fifth; More bets too; nothing for a challenge bet', async () => {
    const r = recorder();
    page({ track: r.track }, '#/');
    for (let k = 0; k < 5; k++) {
      press('It stops');
      press('Just run it');
      if (button('Next program')) press('Next program');
    }
    expect(r.calls.map(([n]) => n)).toEqual(['bet', 'bet', 'bet', 'bet', 'bet', 'day_done']);
    expect(r.calls.slice(0, 5).map(([, p]) => p)).toEqual([
      { tier: 1, side: 'stops', right: true },
      { tier: 2, side: 'stops', right: false },
      { tier: 3, side: 'stops', right: true },
      { tier: 4, side: 'stops', right: false },
      { tier: 5, side: 'stops', right: true },
    ]);
    expect(r.calls[5][1]).toEqual({ chips: Number(text('.day-chips strong')) });
    go('#/more');
    press('It never stops');
    expect(r.calls.at(-1)).toEqual(['bet', { tier: 1, side: 'forever', right: false }]);
    go(`#/c/${encodeProgram(F.F1)}`);
    await flush();
    press('It stops');
    expect(r.calls).toHaveLength(7);
  });

  it('challenge_made when the link is copied, with nothing in it; every call holds no program, code or typed number', async () => {
    const r = recorder();
    const copied: string[] = [];
    page({ track: r.track, nav: { clipboard: { writeText: async (t) => void copied.push(t) } } }, '#/');
    for (let k = 0; k < 5; k++) {
      press('It stops');
      press('Just run it');
      if (button('Next program')) press('Next program');
    }
    go('#/make');
    choose('mk-start-0', '37');
    choose('mk-start-1', '61');
    press('Ask the referee');
    await flush();
    press('Copy the challenge link');
    await flush();
    expect(r.calls.at(-1)).toEqual(['challenge_made', undefined]);
    const code = copied[0].split('#/c/')[1];
    for (const [name, props] of r.calls) {
      expect(['bet', 'day_done', 'challenge_made']).toContain(name);
      const keys = Object.keys(props ?? {}).sort();
      if (name === 'bet') {
        expect(keys).toEqual(['right', 'side', 'tier']);
        expect([1, 2, 3, 4, 5]).toContain(props!.tier);
        expect(['stops', 'forever']).toContain(props!.side);
        expect(typeof props!.right).toBe('boolean');
      } else if (name === 'day_done') {
        expect(keys).toEqual(['chips']);
        expect(typeof props!.chips).toBe('number');
      } else expect(props).toBeUndefined();
      const json = JSON.stringify([name, props]);
      expect(json).not.toContain(code);
      expect(json).not.toMatch(/37|61|red|blue|gold|Start|Stop/);
    }
  });

  it('the names pass the analytics script\'s rule (lower case, digits, "_"), and the default call goes to window.hintwise.track', async () => {
    for (const name of ['bet', 'day_done', 'challenge_made']) expect(name).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
    const sent: unknown[] = [];
    window.hintwise = { track: (n, p) => void sent.push([n, p]) };
    try {
      page({ track: undefined }, '#/');
      press('It stops');
      press('Just run it');
      expect(sent).toEqual([['bet', { tier: 1, side: 'stops', right: true }]]);
      app!.stop();
      delete window.hintwise;
      page({ track: undefined }, '#/');
      press('It stops');
      press('Just run it'); // no analytics script: nothing to call, and no error
      expect(text('.result-heading')).not.toBeNull();
    } finally {
      delete window.hintwise;
    }
  });
});
