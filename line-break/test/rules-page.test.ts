// @vitest-environment jsdom
/**
 * `#/rules` in jsdom (AC-29, AC-65 to AC-67): the screen loads on its own, the editor and its keys, the rule kept on
 * the device and in the account (S3-3's offer at sign-in), a change of person (the worker ended, the editor, the
 * results table and the error line the new person's), a run with a fake worker (the table, a row's view, "Stop", the
 * backstop on a fake clock), and "Submit" with each of the server's answers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { all, control, FakeApi, FakeStorage, flush, go, key, mount, type Page } from './helpers/page';
import { FakeServer } from './helpers/account';
import { FakeClock, FakeWorker } from './helpers/rules';
import { indent, RULES_TEXT, runDeps, withVariant } from '../src/ui/rules';
import { mountLazyRules } from '../src/ui/app';
import { STARTER_RULE } from '../src/rules/starter';
import { STEP_LIMIT } from '../src/rules/limits';
import { RULE_PARAGRAPHS, SET_GREEDY, SET_KEY, SET_OPTIMUM } from '../src/levels/world4';
import { RECORDED_KEY, RULE_KEY, ruleKey } from '../src/lib/rule-store';
import { AccountError } from '../src/lib/account-api';
import type { RuleApi } from '../src/lib/rule-api';
import type { ParagraphResult } from '../src/rules/run';
import type { SetHistogram, SetPostAnswer } from '../src/lib/answers-api';
import { greedy } from '../src/core/penalties';
import { binsOf } from '../src/core/histogram';
import { STORED } from '../src/ui/about';
import { CLASS_SET_TEXT, SET_TEXT } from '../src/ui/set-histogram';

const ANN = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com', name: 'Ann' };
const BOB = { id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com', name: 'Bob' };
const MINE = 'function breakLines(p) {\n  return [];\n}\n';

let page: Page | null = null;
let workers: FakeWorker[] = [];
let clock: FakeClock;

beforeEach(() => {
  window.scrollTo = () => undefined;
  workers = [];
  clock = new FakeClock();
  runDeps.options = {
    worker: () => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    },
    clock,
  };
});
afterEach(() => {
  page?.app.destroy();
  page = null;
  runDeps.options = {};
});

/** Waits until World 4's screen has loaded (it is its own chunk). */
async function loaded() {
  for (let k = 0; k < 50 && !document.querySelector('.world4'); k++) await flush();
  expect(document.querySelector('.world4')).not.toBeNull();
}
const area = () => document.getElementById('rule-source') as HTMLTextAreaElement;
const type = (text: string) => {
  area().value = text;
  area().dispatchEvent(new Event('input', { bubbles: true }));
};
const rows = () => all('table.results tbody tr');
const cell = (i: number, k: number) => rows()[i].querySelectorAll('td')[k].textContent;

/** The worker's answer for paragraph i: the optimum, or greedy. */
const okResult = (i: number, optimal: boolean, steps = 1000): ParagraphResult => ({
  ok: true,
  answer: [...(optimal ? RULE_PARAGRAPHS[i].optimalAnswer : (greedy(RULE_PARAGRAPHS[i].scoring) as number[]))],
  total: optimal ? RULE_PARAGRAPHS[i].optimum : RULE_PARAGRAPHS[i].greedy,
  steps,
});
/** Runs the rule with the fake worker answering every paragraph. */
async function runAll(results: (i: number) => ParagraphResult) {
  control('Run').click();
  const w = workers.at(-1) as FakeWorker;
  for (let i = 0; i < 10; i++) {
    w.say({ type: 'start', index: i });
    w.say({ type: 'done', index: i, result: results(i), ms: 1 });
  }
  w.say({ type: 'end' });
  await flush();
  return w;
}

/** The account's `rules` row for the page tests: kept in the FakeServer (so "Delete my data" counts it), as row level security allows. */
class FakeRules implements RuleApi {
  readonly fail = new Set<'load' | 'save'>();
  readonly calls: string[] = [];
  holding = false;
  private held: (() => void)[] = [];
  constructor(private readonly server: FakeServer, private readonly who: () => string | null) {}
  release() {
    const h = this.held;
    this.held = [];
    for (const go of h) go();
  }
  private async step(what: 'load' | 'save', userId: string) {
    this.calls.push(`${what} ${userId}`);
    if (this.holding) await new Promise<void>((r) => this.held.push(r));
    if (this.fail.has(what)) throw new AccountError('rules: could not reach the database');
  }
  async load(userId: string) {
    await this.step('load', userId);
    return this.who() === userId ? (this.server.rules.get(userId) ?? null) : null;
  }
  async save(userId: string, source: string) {
    await this.step('save', userId);
    if (this.who() !== userId) throw new AccountError('rules: refused');
    this.server.rules.set(userId, source);
  }
}

/** A page with an account: `sign` signs a person in (or out), and every call is made as whoever is signed in. */
function signedPage(hash: string, storage = new FakeStorage(), server = new FakeServer(), api = new FakeApi()) {
  const holder: { p: Page | null } = { p: null };
  const who = () => holder.p?.ctx.cloud.person()?.id ?? null;
  const rules = new FakeRules(server, who);
  const p = mount(hash, storage, api, undefined, { account: server.as(who), rules });
  holder.p = p;
  const sign = (person: typeof ANN | null) => p.ctx.cloud.setPerson(person);
  return { p, server, rules, sign };
}

describe('AC-29 and AC-65: the screen', () => {
  it('opens on #/rules, after "Loading World 4.", with the heading focused on a route change and the title', async () => {
    page = mount('#/');
    go('#/rules');
    expect(document.querySelector('h1')?.textContent).toBe('World 4: Write the rule');
    expect(document.querySelector('.screen.loading [role="status"]')?.textContent).toBe('Loading World 4.');
    await loaded();
    expect(page.app.route().name).toBe('rules');
    expect(document.title).toBe('World 4: Write the rule · Line Break');
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });

  it('says when World 4 did not load, with "Try again"', async () => {
    page = mount('#/');
    const main = document.createElement('main');
    document.body.append(main);
    let fail = true;
    const screen = mountLazyRules(main, page.ctx, window, () => (fail ? Promise.reject(new Error('offline')) : import('../src/ui/rules')));
    await flush();
    expect(main.textContent).toContain('World 4 did not load. Check your connection and try again.');
    fail = false;
    control('Try again', main).click();
    for (let k = 0; k < 20 && !main.querySelector('.world4'); k++) await flush();
    expect(main.querySelector('.world4')).not.toBeNull();
    screen.destroy();
    // A screen left before it loads draws nothing.
    const gone = mountLazyRules(main, page.ctx, window, () => import('../src/ui/rules'));
    gone.destroy();
    gone.sync();
    await flush();
    expect(main.querySelector('.world4')).toBeNull();
  });

  it('shows a labelled editor with line numbers and the greedy starter, a reference of p, three closed hints, Run and Reset; empty: a sentence', async () => {
    page = mount('#/rules');
    await loaded();
    const label = document.querySelector('label[for="rule-source"]');
    expect(label?.textContent).toBe('Your rule');
    expect(area().value).toBe(STARTER_RULE);
    expect(area().getAttribute('aria-describedby')).toBe('rule-keys');
    expect(document.getElementById('rule-keys')?.textContent).toBe('Tab indents, and Enter keeps the line’s indentation. To leave the editor, press Escape, then Tab.');
    expect(document.querySelector('.gutter')?.textContent).toBe(Array.from({ length: STARTER_RULE.split('\n').length }, (_, i) => i + 1).join('\n'));
    expect(document.querySelector('.gutter')?.getAttribute('aria-hidden')).toBe('true');
    const hints = all('details.hint');
    expect(hints.map((d) => d.querySelector('summary')?.textContent)).toEqual(['Hint 1: look one line ahead', 'Hint 2: the best up to every place', 'Hint 3: the line before']);
    expect(all('details').every((d) => !(d as HTMLDetailsElement).open)).toBe(true);
    expect(document.querySelector('details.reference')?.textContent).toContain('p.join(before, after)');
    expect(control('Run')).toBeTruthy();
    expect(control('Reset to the starter')).toBeTruthy();
    expect(document.querySelector('.results-empty')?.textContent).toBe(RULES_TEXT.empty);
    expect(control('Submit').getAttribute('aria-disabled')).toBe('true');
    expect(document.querySelector('.submit-note')?.textContent).toBe(RULES_TEXT.submitNeeds);
    // Typing updates the line numbers.
    type('a\nb\nc');
    expect(document.querySelector('.gutter')?.textContent).toBe('1\n2\n3');
    area().dispatchEvent(new Event('scroll'));
  });

  it('Tab indents at the caret and Shift+Tab takes the indent back; Escape, then Tab, leaves the editor', async () => {
    page = mount('#/rules');
    await loaded();
    type('ab\n  cd');
    area().setSelectionRange(0, 0);
    const tab = (shift = false) => {
      const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true });
      area().dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(tab()).toBe(true);
    expect(area().value).toBe('  ab\n  cd');
    expect(page.storage.map.get(RULE_KEY)).toContain('  ab');
    area().setSelectionRange(area().value.length, area().value.length);
    expect(tab(true)).toBe(true);
    expect(area().value).toBe('  ab\ncd');
    // A whole selection takes its indent back line by line.
    area().setSelectionRange(0, area().value.length);
    indent(area(), true);
    expect(area().value).toBe('ab\ncd');
    key(area(), 'Escape');
    expect(tab()).toBe(false);
    // Only the next Tab leaves; any other key in between keeps Tab for indenting.
    expect(tab()).toBe(true);
    key(area(), 'Escape');
    key(area(), 'a');
    expect(tab()).toBe(true);
    key(area(), 'Escape');
    key(area(), 'Shift');
    expect(tab(true)).toBe(false);
    const ctrl = new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true, cancelable: true });
    area().dispatchEvent(ctrl);
    expect(ctrl.defaultPrevented).toBe(false);
  });

  it('keeps the rule on the device: a new page shows it; with storage blocked, the page keeps it', async () => {
    const storage = new FakeStorage();
    page = mount('#/rules', storage);
    await loaded();
    type(MINE);
    expect(JSON.parse(storage.map.get(RULE_KEY) ?? 'null')).toEqual({ source: MINE });
    page.app.destroy();
    page = mount('#/rules', storage);
    await loaded();
    expect(area().value).toBe(MINE);
    page.app.destroy();
    const blocked = new FakeStorage();
    blocked.throwing = true;
    page = mount('#/rules', blocked);
    await loaded();
    type(MINE);
    go('#/');
    go('#/rules');
    await loaded();
    expect(area().value).toBe(MINE);
  });

  it('“Reset to the starter” after one confirmation; “Keep my rule” keeps it', async () => {
    page = mount('#/rules');
    await loaded();
    type(MINE);
    control('Reset to the starter').click();
    expect(document.querySelector('.world4 .confirm')?.hasAttribute('hidden')).toBe(false);
    expect(document.querySelector('.world4 .confirm')?.textContent).toContain(RULES_TEXT.resetWhat);
    control('Keep my rule').click();
    expect(area().value).toBe(MINE);
    control('Reset to the starter').click();
    control('Yes, use the starter').click();
    expect(area().value).toBe(STARTER_RULE);
    expect(JSON.parse(page.storage.map.get(RULE_KEY) ?? 'null')).toEqual({ source: STARTER_RULE });
  });
});

describe('AC-66: Run, the table, Stop and the backstop', () => {
  it('a refused form is said with its line and column, and no worker starts', async () => {
    page = mount('#/rules');
    await loaded();
    type('function breakLines(p) {\n  return new Array(3);\n}');
    control('Run').click();
    expect(document.querySelector('.rule-error')?.textContent).toBe('Line 2, column 10: `new` is not part of the rule language.');
    expect(document.querySelector('.rule-error')?.hasAttribute('hidden')).toBe(false);
    expect(document.querySelector('.run-status')?.textContent).toBe('Your rule could not be read.');
    expect(workers).toHaveLength(0);
    // A good rule clears the line.
    type(STARTER_RULE);
    control('Run').click();
    expect(document.querySelector('.rule-error')?.hasAttribute('hidden')).toBe(true);
  });

  it('runs in the worker with the ten paragraphs; the table shows each paragraph’s demerits, optimum, steps and result, then the totals', async () => {
    page = mount('#/rules');
    await loaded();
    control('Run').click();
    const w = workers[0];
    expect(w.sent[0]).toMatchObject({ type: 'run', source: STARTER_RULE, limit: STEP_LIMIT });
    expect(w.sent[0].paragraphs).toHaveLength(10);
    // While running: Stop instead of Run, Reset marked unavailable, Submit not offered.
    expect((control('Stop') as HTMLButtonElement).hidden).toBe(false);
    expect((control('Run') as HTMLButtonElement).hidden).toBe(true);
    expect(control('Reset to the starter').getAttribute('aria-disabled')).toBe('true');
    w.say({ type: 'start', index: 0 });
    expect(document.querySelector('.run-status')?.textContent).toBe('Running paragraph 1 of 10.');
    expect(cell(1, 0)).toBe('Waiting');
    w.say({ type: 'done', index: 0, result: okResult(0, true, 41121), ms: 1 });
    expect([cell(0, 1), cell(0, 2), cell(0, 3), cell(0, 0)]).toEqual([RULE_PARAGRAPHS[0].optimum.toLocaleString('en-US'), RULE_PARAGRAPHS[0].optimum.toLocaleString('en-US'), '41,121', '★ Optimal']);
    for (let i = 1; i < 10; i++) {
      w.say({ type: 'start', index: i });
      w.say({ type: 'done', index: i, result: i === 3 ? { ok: false, kind: 'not_allowed', message: 'Line 2 of the setting is overfull, so the setting is not allowed.', steps: 50, line: 2, answer: [1] } : okResult(i, i % 2 === 0, 10), ms: 1 });
    }
    w.say({ type: 'end' });
    expect(document.querySelector('.run-status')?.textContent).toBe('Done: 9 of 10 paragraphs allowed.');
    expect(cell(1, 0)).toBe(`${(RULE_PARAGRAPHS[1].greedy - RULE_PARAGRAPHS[1].optimum).toLocaleString('en-US')} over the optimum`);
    expect(cell(3, 0)).toBe('Line 2 of the setting is overfull, so the setting is not allowed.');
    expect(cell(3, 1)).toBe('—');
    const foot = all('table.results tfoot td').map((c) => c.textContent);
    expect(foot).toEqual(['9 of 10 allowed', '—', SET_OPTIMUM.toLocaleString('en-US'), (41121 + 50 + 8 * 10).toLocaleString('en-US')]);
    expect(control('Submit').getAttribute('aria-disabled')).toBe('true');
    expect((control('Run') as HTMLButtonElement).hidden).toBe(false);
    expect(w.terminated).toBe(true);
    // A row shows that paragraph as the rule set it, beside the optimal setting.
    (all('table.results tbody th button')[2] as HTMLButtonElement).click();
    expect(document.querySelector('.rule-view h3')?.textContent).toBe('3. Alone in the woods');
    expect(document.activeElement).toBe(document.querySelector('.rule-view h3'));
    const figs = all('.rule-view figure.setting');
    expect(figs.map((f) => f.querySelector('figcaption')?.textContent)).toEqual([`Set by your rule${'Total '}${RULE_PARAGRAPHS[2].optimum.toLocaleString('en-US')}`, `The best setting${'Total '}${RULE_PARAGRAPHS[2].optimum.toLocaleString('en-US')}`]);
    expect(all('.rule-view .row-diff')).toHaveLength(0);
    expect(rows()[2].classList.contains('selected')).toBe(true);
    // A paragraph the rule set worse: the lines that differ are marked; one not allowed: "Not allowed".
    (all('table.results tbody th button')[1] as HTMLButtonElement).click();
    expect(all('.rule-view figure.setting')[0].querySelector('figcaption')?.textContent).toBe(`Set by your ruleTotal ${RULE_PARAGRAPHS[1].greedy.toLocaleString('en-US')}`);
    expect(all('.rule-view .row-diff').length).toBeGreaterThan(0);
    expect(all('.rule-view .sr-only li').some((li) => li.textContent?.endsWith(', differs from the other setting'))).toBe(true);
    (all('table.results tbody th button')[3] as HTMLButtonElement).click();
    expect(all('.rule-view figure.setting')[0].querySelector('figcaption')?.textContent).toBe('Set by your ruleNot allowed');
  });

  it('“Stop” ends the worker; the paragraphs not reached say "Not run"', async () => {
    page = mount('#/rules');
    await loaded();
    control('Run').click();
    const w = workers[0];
    w.say({ type: 'start', index: 0 });
    w.say({ type: 'done', index: 0, result: okResult(0, true), ms: 1 });
    w.say({ type: 'start', index: 1 });
    control('Stop').click();
    expect(w.terminated).toBe(true);
    expect(document.querySelector('.run-status')?.textContent).toBe('Stopped.');
    expect(cell(0, 0)).toBe('★ Optimal');
    expect(all('table.results tbody td.result').slice(1).map((c) => c.textContent)).toEqual(Array(9).fill('Not run'));
    expect(control('Submit').getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(control('Run'));
  });

  it('the backstop: a paragraph over 10 seconds (fake clock) ends the worker, says the run was stopped on this device, no score', async () => {
    page = mount('#/rules');
    await loaded();
    control('Run').click();
    const w = workers[0];
    w.say({ type: 'start', index: 0 });
    w.say({ type: 'done', index: 0, result: okResult(0, true), ms: 1 });
    w.say({ type: 'start', index: 1 });
    clock.advance(9_999);
    expect(w.terminated).toBe(false);
    clock.advance(1);
    expect(w.terminated).toBe(true);
    expect(document.querySelector('.run-status')?.textContent).toBe('The run was stopped on this device: paragraph 2 took more than 10 seconds.');
    expect(cell(1, 0)).toBe(RULES_TEXT.stoppedHere);
    expect([cell(1, 1), cell(1, 3)]).toEqual(['—', '—']);
    expect(cell(2, 0)).toBe('Not run');
  });

  it('the worker’s own syntax refusal and a fault are said', async () => {
    page = mount('#/rules');
    await loaded();
    control('Run').click();
    workers[0].say({ type: 'syntax', line: 1, column: 2, message: 'Line 1, column 2: no.' });
    expect(document.querySelector('.rule-error')?.textContent).toBe('Line 1, column 2: no.');
    control('Run').click();
    workers[1].say({ type: 'start', index: 0 });
    workers[1].fail();
    expect(document.querySelector('.run-status')?.textContent).toBe(RULES_TEXT.fault);
    expect(cell(0, 0)).toBe(RULES_TEXT.fault);
    // A second press while a run is going starts nothing.
    control('Run').click();
    control('Run').click();
    expect(workers).toHaveLength(3);
  });

  it('leaving the screen ends a running worker', async () => {
    page = mount('#/rules');
    await loaded();
    control('Run').click();
    go('#/');
    expect(workers[0].terminated).toBe(true);
  });
});

describe('Fix round 1: the editor, the end of a run, Reset and Submit (R5.1-10, R5.1-12, Manager’s observations 1, 5, 6, 7)', () => {
  it('R5.1-10: Tab and Shift+Tab insert as typing does (execCommand, which keeps undo), and fall back where it is missing', async () => {
    page = mount('#/rules');
    await loaded();
    type('ab\n  cd');
    const typed: string[] = [];
    const doc = document as unknown as { execCommand: (cmd: string, ui: boolean, text: string) => boolean };
    const before = doc.execCommand;
    doc.execCommand = (cmd, _ui, text) => {
      typed.push(`${cmd}:${JSON.stringify(text)}`);
      area().setRangeText(text, area().selectionStart, area().selectionEnd, 'end');
      return true;
    };
    try {
      area().setSelectionRange(0, 0);
      indent(area(), false);
      expect(area().value).toBe('  ab\n  cd');
      area().setSelectionRange(area().value.length, area().value.length);
      indent(area(), true);
      expect(area().value).toBe('  ab\ncd');
      // Nothing to take back: nothing is typed.
      indent(area(), true);
      expect(typed).toEqual(['insertText:"  "', 'insertText:"cd"']);
    } finally {
      doc.execCommand = before;
    }
  });

  it('observation 7: Enter keeps the line’s indentation; with Shift or another key it is the browser’s own', async () => {
    page = mount('#/rules');
    await loaded();
    type('function f() {\n    return 1;');
    area().setSelectionRange(area().value.length, area().value.length);
    const enter = (opts: KeyboardEventInit = {}) => {
      const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...opts });
      area().dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(enter()).toBe(true);
    expect(area().value).toBe('function f() {\n    return 1;\n    ');
    expect(page.storage.map.get(RULE_KEY)).toContain('return 1;\\n    ');
    expect(document.querySelector('.gutter')?.textContent).toBe('1\n2\n3');
    expect(enter({ shiftKey: true })).toBe(false);
    expect(enter({ ctrlKey: true })).toBe(false);
  });

  it('observation 1: when a run ends with the focus on Stop, the focus goes to Run; observation 5: Reset does nothing during a run', async () => {
    page = mount('#/rules');
    await loaded();
    control('Run').click();
    expect(document.activeElement).toBe(control('Stop'));
    control('Reset to the starter').click();
    expect(document.querySelector('.world4 .confirm')?.hasAttribute('hidden')).toBe(true);
    const w = workers[0];
    for (let i = 0; i < 10; i++) {
      w.say({ type: 'start', index: i });
      w.say({ type: 'done', index: i, result: okResult(i, true), ms: 1 });
    }
    w.say({ type: 'end' });
    expect(document.activeElement).toBe(control('Run'));
    // Focus elsewhere is left alone.
    control('Run').click();
    area().focus();
    workers[1].fail();
    expect(document.activeElement).toBe(area());
    control('Reset to the starter').click();
    expect(document.querySelector('.world4 .confirm')?.hasAttribute('hidden')).toBe(false);
  });

  it('observation 6: an edit after a run holds Submit until the rule is run again, and says so', async () => {
    page = mount('#/rules', new FakeStorage(), new FakeApi());
    await loaded();
    await runAll((i) => okResult(i, true));
    expect(control('Submit').getAttribute('aria-disabled')).toBe('false');
    type(`${area().value}// changed\n`);
    expect(control('Submit').getAttribute('aria-disabled')).toBe('true');
    expect(document.querySelector('.submit-note')?.textContent).toBe(RULES_TEXT.submitStale);
    control('Submit').click();
    expect((page.api as FakeApi).submits).toHaveLength(0);
    // Back to the rule that ran: Submit is offered again; a new run of the new rule too.
    type(area().value.replace('// changed\n', ''));
    expect(control('Submit').getAttribute('aria-disabled')).toBe('false');
    type(`${area().value}// changed\n`);
    await runAll((i) => okResult(i, true));
    expect(control('Submit').getAttribute('aria-disabled')).toBe('false');
    control('Reset to the starter').click();
    control('Yes, use the starter').click();
    expect(document.querySelector('.submit-note')?.textContent).toBe(RULES_TEXT.submitStale);
  });

  it('R5.1-12: a worker that never starts is ended after 10 seconds, with words that say so', async () => {
    page = mount('#/rules');
    await loaded();
    control('Run').click();
    clock.advance(10_000);
    expect(workers[0].terminated).toBe(true);
    expect(document.querySelector('.run-status')?.textContent).toBe(RULES_TEXT.noStart);
    expect(all('table.results tbody td.result').map((c) => c.textContent)).toEqual(Array(10).fill('Not run'));
  });

  it('R5.2-2: a worker quiet after a paragraph says which paragraph did not start; a script not loaded in 60 seconds says so, and "Loading" shows until it is ready', async () => {
    page = mount('#/rules');
    await loaded();
    control('Run').click();
    workers[0].say({ type: 'start', index: 0 });
    workers[0].say({ type: 'done', index: 0, result: okResult(0, false), ms: 1 });
    clock.advance(10_000);
    expect(document.querySelector('.run-status')?.textContent).toBe('The run was stopped on this device: paragraph 2 did not start within 10 seconds. No score.');
    // A script still loading.
    runDeps.options = { worker: () => {
      const w = new FakeWorker(false);
      workers.push(w);
      return w;
    }, clock };
    control('Run').click();
    expect(document.querySelector('.run-status')?.textContent).toBe(RULES_TEXT.loadingRunner);
    clock.advance(10_000);
    expect(workers[1].terminated).toBe(false);
    clock.advance(50_000);
    expect(workers[1].terminated).toBe(true);
    expect(document.querySelector('.run-status')?.textContent).toBe(RULES_TEXT.noLoad);
    // Loaded: "Running."
    control('Run').click();
    workers[2].say({ type: 'ready' });
    expect(document.querySelector('.run-status')?.textContent).toBe('Running.');
    // R6.2-2: a script that fails to load outright gets the connection words, not the browser's failure.
    control('Stop').click();
    control('Run').click();
    workers[3].fail();
    expect(document.querySelector('.run-status')?.textContent).toBe(RULES_TEXT.loadFailed);
    expect(document.querySelector('.run-status')?.textContent).not.toBe(RULES_TEXT.fault);
  });
});

describe('R5.2-4 on the page', () => {
  it('says the account’s rule was deleted on another device, keeps the work shown, and saves it at Run', async () => {
    const storage = new FakeStorage();
    storage.map.set(ruleKey(ANN.id), JSON.stringify({ source: MINE, held: 'old' }));
    const { p, sign, rules, server } = signedPage('#/rules', storage);
    page = p;
    sign(ANN);
    await loaded();
    for (let k = 0; k < 5; k++) await flush();
    expect(area().value).toBe(MINE);
    expect(document.body.textContent).toContain(RULES_TEXT.deletedElsewhere);
    expect(rules.calls.filter((c) => c.startsWith('save'))).toEqual([]);
    control('Run').click();
    for (let k = 0; k < 5; k++) await flush();
    expect(server.rules.get(ANN.id)).toBe(MINE);
    expect(document.body.textContent).not.toContain(RULES_TEXT.deletedElsewhere);
    expect(STORED.ruleAccount).toContain('that work stays here, the page says so');
  });
});

describe('AC-67: Submit', () => {
  const histogram = (over: Partial<SetHistogram> = {}): SetHistogram => {
    const scores = [{ score: SET_OPTIMUM, count: 2 }, { score: SET_GREEDY, count: 3 }];
    return { kind: 'set', optimum: SET_OPTIMUM, greedy: SET_GREEDY, bins: binsOf(SET_OPTIMUM, SET_GREEDY, scores), scores, results: [{ total: SET_OPTIMUM, steps: 500, count: 1 }, { total: SET_OPTIMUM, steps: 20_000, count: 1 }, { total: SET_GREEDY, steps: 30, count: 3 }], count: 5, optimalSteps: [{ steps: 500, count: 1 }, { steps: 20_000, count: 1 }], omitted: 0, drawn: 5, ...over };
  };
  const posted = (h: SetHistogram, over: Partial<SetPostAnswer> = {}): SetPostAnswer => ({ ...h, recorded: true, score: SET_OPTIMUM, steps: 10_000, betterThan: 60, place: 2, ...over });

  it('posts the set key, the ten answers, the steps and the hash, never the rule; shows the place and the steps line, and keeps the recorded best', async () => {
    const api = new FakeApi();
    page = mount('#/rules', new FakeStorage(), api);
    await loaded();
    type(`${MINE}// a comment\n`);
    await runAll((i) => okResult(i, true, 1000));
    expect(control('Submit').getAttribute('aria-disabled')).toBe('false');
    expect(document.querySelector('.submit-note')?.textContent).toBe(RULES_TEXT.neverSent);
    api.autoSet = { post: { kind: 'ok', body: posted(histogram()) } };
    control('Submit').click();
    await flush();
    expect(api.submits).toEqual([{ key: SET_KEY, answer: RULE_PARAGRAPHS.map((p) => [...p.optimalAnswer]), steps: 10_000, hash: page.ctx.device.hashFor(SET_KEY) }]);
    expect(JSON.stringify(api.submits)).not.toContain('breakLines');
    const box = document.querySelector('.set-histogram') as HTMLElement;
    // The player's own result is added when the read lacks it (6 counted): place 2 of 6, by demerits then steps.
    expect(box.querySelector('.hist-facts')?.textContent).toBe('Your place: 2 of 6 (by total demerits, then steps) · Better than 50% of players · 6 players counted');
    expect(box.textContent).toContain(SET_TEXT.stepsNote);
    expect(box.querySelectorAll('.score-bars li.you')).toHaveLength(1);
    const OPT_TEXT = JSON.stringify(RULE_PARAGRAPHS.map((p) => [...p.optimalAnswer]));
    expect(JSON.parse(page.storage.map.get(RECORDED_KEY) ?? 'null')).toEqual({ key: SET_KEY, hash: page.ctx.device.hashFor(SET_KEY), total: SET_OPTIMUM, steps: 10_000, optimal: true, canon: OPT_TEXT, variant: 0 });
    // The same result again: not posted; the recorded best's place is read and shown.
    api.autoSet = { get: { kind: 'ok', body: histogram({ omitted: 3, drawn: 5 }) } };
    control('Submit').click();
    await flush();
    expect(api.submits).toHaveLength(1);
    expect(api.setGets).toEqual([SET_KEY]);
    // The read names the recorded best's total, so the answer holds the bests its place needs (R5.1-11).
    expect(api.setGetBests).toEqual([SET_OPTIMUM]);
    expect(document.querySelector('.submit-view')?.textContent).toContain(`${RULES_TEXT.notBetter} Your recorded best: ${SET_OPTIMUM.toLocaleString('en-US')} demerits in 10,000 steps.`);
    expect(document.querySelector('.set-histogram .hist-drawn')?.textContent).toBe('Drawn from the newest 5 results.');
    // A worse result: not posted either.
    await runAll((i) => okResult(i, false, 10));
    control('Submit').click();
    await flush();
    expect(api.submits).toHaveLength(1);
    // Equal demerits with fewer steps is better: posted, as the next variant of the same settings (R5.1-4): the first
    // paragraph's list ends with p.n, which the server drops before scoring.
    await runAll((i) => okResult(i, true, 999));
    api.autoSet = { post: { kind: 'ok', body: posted(histogram(), { steps: 9_990 }) } };
    control('Submit').click();
    await flush();
    expect(api.submits).toHaveLength(2);
    expect(api.submits[1].steps).toBe(9_990);
    expect(api.submits[1].answer).toEqual(withVariant(RULE_PARAGRAPHS.map((p) => p.optimalAnswer), 1));
    expect(api.submits[1].answer[0].at(-1)).toBe(RULE_PARAGRAPHS[0].scoring.words.length);
    expect(JSON.parse(page.storage.map.get(RECORDED_KEY) ?? 'null')).toMatchObject({ steps: 9_990, canon: OPT_TEXT, variant: 1 });
  });

  it('R5.1-4: an answer the hash already holds is not kept as the best; the page sends the next variant, and says so if none is taken', async () => {
    const api = new FakeApi();
    page = mount('#/rules', new FakeStorage(), api);
    await loaded();
    await runAll((i) => okResult(i, true, 1000));
    // The server holds variants 0 and 1 already (another session of this browser sent them): two answers "same".
    api.autoSet = null;
    control('Submit').click();
    await flush();
    api.answer({ kind: 'ok', body: posted(histogram(), { recorded: false, code: 'same', place: null }) });
    await flush();
    api.answer({ kind: 'ok', body: posted(histogram(), { recorded: false, code: 'same', place: null }) });
    await flush();
    expect(page.storage.map.get(RECORDED_KEY)).toBeUndefined();
    expect(document.querySelector('.set-histogram')).toBeNull();
    api.answer({ kind: 'ok', body: posted(histogram(), { steps: 10_000 }) });
    await flush();
    expect(api.submits.map((b) => b.answer)).toEqual([0, 1, 2].map((v) => withVariant(RULE_PARAGRAPHS.map((p) => p.optimalAnswer), v)));
    expect(JSON.parse(page.storage.map.get(RECORDED_KEY) ?? 'null')).toMatchObject({ steps: 10_000, variant: 2 });
    expect(document.querySelector('.set-histogram .hist-facts')?.textContent).toContain('Your place');
    // Every variant taken (the server says "same" 21 times): no best kept, and the words say why.
    page.storage.map.delete(RECORDED_KEY);
    api.autoSet = { post: { kind: 'ok', body: posted(histogram(), { recorded: false, code: 'same', place: null }) } };
    control('Submit').click();
    for (let k = 0; k < 30; k++) await flush();
    expect(api.submits).toHaveLength(3 + 22);
    expect(page.storage.map.get(RECORDED_KEY)).toBeUndefined();
    expect(document.querySelector('.set-histogram .hist-note')?.textContent).toBe(SET_TEXT.same);
    expect(document.querySelector('.set-histogram .hist-facts')?.textContent).not.toContain('Your place');
  });

  it('observation 3: World 4’s histogram groups its digits, in the bars, the table and the steps chart', async () => {
    const api = new FakeApi();
    page = mount('#/rules', new FakeStorage(), api);
    await loaded();
    await runAll((i) => okResult(i, true, 100_000));
    api.autoSet = { post: { kind: 'ok', body: posted(histogram(), { steps: 1_000_000 }) } };
    control('Submit').click();
    await flush();
    const labels = all('.set-histogram .score-bars .range').map((e) => e.textContent);
    expect(labels[0]).toBe(SET_OPTIMUM.toLocaleString('en-US'));
    expect(labels.every((l) => !/\d{4}/.test(l ?? ''))).toBe(true);
    expect(all('.set-histogram .bins-table th[scope="row"]').every((e) => !/\d{4}/.test(e.textContent ?? ''))).toBe(true);
    expect(all('.set-histogram .move-bars .range').map((e) => e.textContent)).toContain('1,000,000');
  });

  it('“limit”, “full” and “busy” are said with the criterion’s words; after “busy”, Submit sends it again', async () => {
    const api = new FakeApi();
    page = mount('#/rules', new FakeStorage(), api);
    await loaded();
    await runAll((i) => okResult(i, true));
    const words: Record<string, string> = {
      limit: 'World 4 has counted 20 of your results; this one is not counted.',
      full: 'World 4 has as many results as it can hold. Your result still counts for you.',
      busy: 'Your setting is not counted yet; it will be sent again.',
    };
    for (const code of ['limit', 'full', 'busy'] as const) {
      api.autoSet = { post: { kind: 'ok', body: posted(histogram(), { recorded: false, code }) } };
      control('Submit').click();
      await flush();
      expect(document.querySelector('.set-histogram .hist-note')?.textContent).toBe(words[code]);
      expect(document.querySelector('.set-histogram .hist-facts')?.textContent).not.toContain('Your place');
      expect(page.storage.map.get(RECORDED_KEY)).toBeUndefined();
    }
    expect(control('Submit').getAttribute('aria-disabled')).toBe('false');
    const before = api.submits.length;
    control('Submit').click();
    await flush();
    expect(api.submits.length).toBe(before + 1);
  });

  it('R5.1-11 (review): a better result not counted shows the recorded best’s place from a read naming its total, not from the trimmed answer', async () => {
    const api = new FakeApi();
    page = mount('#/rules', new FakeStorage(), api);
    await loaded();
    // A greedy result recorded first: the device's recorded best is SET_GREEDY in 30 steps.
    await runAll((i) => okResult(i, false, 3));
    api.autoSet = { post: { kind: 'ok', body: posted(histogram(), { score: SET_GREEDY, steps: 30 }) } };
    control('Submit').click();
    await flush();
    // The optimum now, not counted ("busy"): as the server trims it (R7.1-2), the answer holds no bests in `results`:
    // the optimal ones are its optimalSteps.
    await runAll((i) => okResult(i, true, 1000));
    const trimmed = histogram({ results: [] });
    // Everyone's read at the recorded best's total: two of the three greedy players took fewer steps than 30.
    const read = histogram({ results: [{ total: SET_GREEDY, steps: 10, count: 2 }, { total: SET_GREEDY, steps: 30, count: 1 }] });
    api.autoSet = null;
    control('Submit').click();
    await flush();
    api.answer({ kind: 'ok', body: posted(trimmed, { recorded: false, code: 'busy', place: null }) });
    await flush();
    expect(document.querySelector('.set-hist-slot')?.textContent).toBe("Loading other players' results");
    expect(api.setGetBests).toEqual([SET_GREEDY]);
    api.answer({ kind: 'ok', body: read });
    await flush();
    // Place 5 of 5: two optimal players (from optimalSteps), then two greedy ones with fewer steps; never 6 counted.
    expect(document.querySelector('.set-histogram .hist-facts')?.textContent).toBe('Your place: 5 of 5 (by total demerits, then steps) · Better than 0% of players · 5 players counted');
    // The steps chart is drawn from optimalSteps: two optimal players.
    expect(all('.set-histogram .moves-chart .sr-only li').map((e) => e.textContent).join(' ')).toMatch(/1 player.*1 player|2 players/);
    expect(document.querySelector('.set-histogram .hist-note')?.textContent).toBe(SET_TEXT.busy);
    // The read failing: the answer's histogram, with no place.
    control('Submit').click();
    await flush();
    api.answer({ kind: 'ok', body: posted(trimmed, { recorded: false, code: 'busy', place: null }) });
    await flush();
    api.answer({ kind: 'unavailable' });
    await flush();
    expect(document.querySelector('.set-histogram .hist-facts')?.textContent).toBe('5 players counted');
  });

  it('not available (with Try again, which sends it again), a changed World 4 and a refusal are said; no server text', async () => {
    const api = new FakeApi();
    page = mount('#/rules', new FakeStorage(), api);
    await loaded();
    await runAll((i) => okResult(i, true));
    api.autoSet = { post: { kind: 'unavailable' } };
    control('Submit').click();
    await flush();
    expect(document.querySelector('.submit-view')?.textContent).toContain(RULES_TEXT.unavailable);
    api.autoSet = { post: { kind: 'ok', body: posted(histogram()) } };
    control("Try again: load other players' results").click();
    await flush();
    expect(api.submits).toHaveLength(2);
    expect(document.querySelector('.set-histogram')).not.toBeNull();
    page.storage.map.delete(RECORDED_KEY);
    api.autoSet = { post: { kind: 'changed' } };
    control('Submit').click();
    await flush();
    expect(document.querySelector('.submit-view')?.textContent).toBe(RULES_TEXT.changed);
    api.autoSet = { post: { kind: 'refused' } };
    control('Submit').click();
    await flush();
    expect(document.querySelector('.submit-view')?.textContent).toBe(RULES_TEXT.refused);
    // The recorded best's read failing: not available, and Try again reads it again.
    page.storage.map.set(RECORDED_KEY, JSON.stringify({ key: SET_KEY, hash: page.ctx.device.hashFor(SET_KEY), total: 1, steps: 1, optimal: false }));
    api.autoSet = { get: { kind: 'unavailable' } };
    control('Submit').click();
    await flush();
    expect(document.querySelector('.submit-view')?.textContent).toContain(RULES_TEXT.unavailable);
    api.autoSet = { get: { kind: 'ok', body: histogram() } };
    control("Try again: load other players' results").click();
    await flush();
    expect(api.setGets).toHaveLength(2);
    expect(document.querySelector('.set-histogram')).not.toBeNull();
  });

  it('a submission still out when the screen goes draws nothing; the first player and a histogram of one are said', async () => {
    const api = new FakeApi();
    page = mount('#/rules', new FakeStorage(), api);
    await loaded();
    await runAll((i) => okResult(i, true));
    api.autoSet = null;
    control('Submit').click();
    expect(control('Submit').getAttribute('aria-disabled')).toBe('true');
    go('#/');
    api.answer({ kind: 'ok', body: posted(histogram()) });
    await flush();
    expect(document.querySelector('.set-histogram')).toBeNull();
    go('#/rules');
    await loaded();
    await runAll((i) => okResult(i, true));
    page.storage.map.delete(RECORDED_KEY);
    api.autoSet = { post: { kind: 'ok', body: posted(histogram({ results: [], scores: [], count: 0 })) } };
    control('Submit').click();
    await flush();
    expect(document.querySelector('.set-histogram .first')?.textContent).toBe(SET_TEXT.first);
    page.storage.map.delete(RECORDED_KEY);
    api.autoSet = { post: { kind: 'ok', body: posted(histogram({ results: [], scores: [], count: 0 }), { recorded: false, code: 'busy' }) } };
    control('Submit').click();
    await flush();
    expect(document.querySelector('.set-histogram .first')?.textContent).toBe('0 results counted');
  });

  it('the home screen shows this device’s recorded best for World 4, only under this device’s id', async () => {
    const storage = new FakeStorage();
    page = mount('#/', storage);
    const hash = page.ctx.device.hashFor(SET_KEY);
    storage.map.set(RECORDED_KEY, JSON.stringify({ key: SET_KEY, hash, total: 300000, steps: 5, optimal: false }));
    go('#/about');
    go('#/');
    expect(document.querySelector('.rules-link')?.textContent).toBe('Write the ruleTen paragraphs, one program● Submitted · best 300,000');
    storage.map.set(RECORDED_KEY, JSON.stringify({ key: SET_KEY, hash: 'f'.repeat(64), total: 300000, steps: 5, optimal: false }));
    go('#/about');
    go('#/');
    expect(document.querySelector('.rules-link')?.textContent).toBe('Write the ruleTen paragraphs, one programNot submitted yet');
  });
});

describe('AC-65 and S3-3: the rule in the account, and a change of person', () => {
  it('at sign-in the account’s rule is shown and the browser’s is offered, never written over it; “Use this browser’s rule” takes it and saves it', async () => {
    const storage = new FakeStorage();
    storage.map.set(RULE_KEY, JSON.stringify({ source: MINE }));
    const s = signedPage('#/rules', storage);
    s.server.rules.set(ANN.id, 'function breakLines(p) {\n  return [1];\n}\n');
    page = s.p;
    s.sign(null);
    await loaded();
    expect(area().value).toBe(MINE);
    s.sign(ANN);
    await loaded();
    await flush();
    expect(area().value).toBe('function breakLines(p) {\n  return [1];\n}\n');
    expect(document.querySelector('.rule-account .offer')?.textContent).toContain(RULES_TEXT.offer);
    // The signed-out copy moved to Ann's copy (with the offer), and the account was not written.
    expect(storage.map.has(RULE_KEY)).toBe(false);
    expect(JSON.parse(storage.map.get(ruleKey(ANN.id)) ?? 'null')).toEqual({ source: 'function breakLines(p) {\n  return [1];\n}\n', held: 'function breakLines(p) {\n  return [1];\n}\n', offer: MINE, offerWhy: 'before' });
    expect(s.rules.calls).toEqual([`load ${ANN.id}`]);
    control('Use this browser’s rule').click();
    await flush();
    expect(area().value).toBe(MINE);
    expect(s.server.rules.get(ANN.id)).toBe(MINE);
    expect(document.querySelector('.rule-account .offer')).toBeNull();
  });

  it('“Keep my account’s rule” drops the offer; with no rule in the account, the browser’s is taken and saved there', async () => {
    const storage = new FakeStorage();
    storage.map.set(RULE_KEY, JSON.stringify({ source: MINE }));
    const s = signedPage('#/rules', storage);
    s.server.rules.set(ANN.id, 'function breakLines(p) {\n  return [3];\n}\n');
    page = s.p;
    s.sign(ANN);
    await loaded();
    await flush();
    control('Keep my account’s rule').click();
    expect(document.querySelector('.rule-account .offer')).toBeNull();
    expect(area().value).toBe('function breakLines(p) {\n  return [3];\n}\n');
    s.sign(null);
    await loaded();
    // Ann's copy left with her; the signed-out visitor has the starter.
    expect(storage.map.has(ruleKey(ANN.id))).toBe(false);
    expect(area().value).toBe(STARTER_RULE);
    type(MINE);
    s.sign(BOB);
    await loaded();
    await flush();
    expect(s.server.rules.get(BOB.id)).toBe(MINE);
    expect(area().value).toBe(MINE);
    expect(document.querySelector('.rule-account .offer')).toBeNull();
  });

  it('a change of person ends a running worker and clears the editor, the results table and the error line', async () => {
    const s = signedPage('#/rules');
    s.server.rules.set(ANN.id, MINE);
    page = s.p;
    s.sign(ANN);
    await loaded();
    await flush();
    expect(area().value).toBe(MINE);
    type('function breakLines(p) {\n  return eval(1);\n}');
    control('Run').click();
    expect(document.querySelector('.rule-error')?.hasAttribute('hidden')).toBe(false);
    type(MINE);
    control('Run').click();
    const w = workers[0];
    w.say({ type: 'start', index: 0 });
    w.say({ type: 'done', index: 0, result: okResult(0, true), ms: 1 });
    s.sign(BOB);
    await loaded();
    await flush();
    expect(w.terminated).toBe(true);
    expect(area().value).toBe(STARTER_RULE);
    expect(document.querySelector('.results-empty')).not.toBeNull();
    expect(document.querySelector('.rule-error')?.hasAttribute('hidden')).toBe(true);
    // Nothing of Ann's reached Bob's account or this browser's copy for Bob.
    expect(s.server.rules.has(BOB.id)).toBe(false);
    expect(page.storage.map.get(ruleKey(BOB.id))).toBeUndefined();
    expect(page.storage.map.has(ruleKey(ANN.id))).toBe(false);
    // A repeated event for the same person clears nothing.
    type('function breakLines(p) {\n  return [2];\n}\n');
    s.sign(BOB);
    expect(area().value).toBe('function breakLines(p) {\n  return [2];\n}\n');
  });

  it('the account’s rule loading, not loaded (with Try again), and not saved (with Try again) are said in plain words', async () => {
    const s = signedPage('#/rules');
    page = s.p;
    s.rules.fail.add('load');
    s.rules.holding = true;
    s.sign(ANN);
    await loaded();
    expect(document.querySelector('.rule-account')?.textContent).toBe(RULES_TEXT.loading);
    s.rules.holding = false;
    s.rules.release();
    await flush();
    expect(document.querySelector('.rule-account')?.textContent).toBe(`${RULES_TEXT.unloaded} Try again`);
    s.rules.fail.delete('load');
    s.server.rules.set(ANN.id, MINE);
    control('Try again').click();
    await flush();
    expect(area().value).toBe(MINE);
    expect(document.querySelector('.rule-account')?.textContent).toBe('');
    s.rules.fail.add('save');
    type('function breakLines(p) {\n  return [4];\n}\n');
    area().dispatchEvent(new Event('change'));
    await flush();
    expect(document.querySelector('.rule-account')?.textContent).toBe(`${RULES_TEXT.unsaved} Try again`);
    s.rules.fail.delete('save');
    control('Try again').click();
    await flush();
    expect(s.server.rules.get(ANN.id)).toBe('function breakLines(p) {\n  return [4];\n}\n');
    expect(document.querySelector('.rule-account')?.textContent).toBe('');
    // Run saves too.
    type(MINE);
    control('Run').click();
    await flush();
    expect(s.server.rules.get(ANN.id)).toBe(MINE);
  });

  it('“Clear it” (signed out) removes the rule and the recorded best from this browser; “Delete my data” removes the account’s and this browser’s copy', async () => {
    const storage = new FakeStorage();
    storage.map.set(RULE_KEY, JSON.stringify({ source: MINE }));
    storage.map.set(RECORDED_KEY, JSON.stringify({ key: SET_KEY, hash: 'a'.repeat(64), total: 1, steps: 1, optimal: false }));
    page = mount('#/me', storage);
    control('Clear it').click();
    expect(document.body.textContent).toContain('your World 4 rule');
    control('Yes, clear it').click();
    expect(storage.map.has(RULE_KEY)).toBe(false);
    expect(storage.map.has(RECORDED_KEY)).toBe(false);
    page.app.destroy();
    const s = signedPage('#/me', storage);
    page = s.p;
    s.sign(ANN);
    await flush();
    s.server.rules.set(ANN.id, MINE);
    page.ctx.rules.set(MINE);
    expect(storage.map.has(ruleKey(ANN.id))).toBe(true);
    control('Delete my data').click();
    control('Yes, delete my data').click();
    for (let k = 0; k < 10; k++) await flush();
    expect(document.body.textContent).toContain('1 saved rule');
    expect(storage.map.has(ruleKey(ANN.id))).toBe(false);
    expect(s.server.rules.has(ANN.id)).toBe(false);
  });

  it('R5.1-6: Run while the account’s rule is loading saves nothing; R5.1-7: "Delete my data" waits for a save already out', async () => {
    const s = signedPage('#/rules');
    s.server.rules.set(ANN.id, 'function breakLines(p) {\n  return [7];\n}\n');
    page = s.p;
    s.rules.holding = true;
    s.sign(ANN);
    await loaded();
    type(MINE);
    control('Run').click();
    area().dispatchEvent(new Event('change'));
    await flush();
    expect(s.rules.calls).toEqual([`load ${ANN.id}`]);
    s.rules.holding = false;
    s.rules.release();
    await flush();
    expect(s.server.rules.get(ANN.id)).toBe('function breakLines(p) {\n  return [7];\n}\n');
    expect(document.querySelector('.rule-account .offer')?.textContent).toContain(RULES_TEXT.offerUnsaved);
    // A save held on the network when "Delete my data" is pressed: the delete waits for it, so the row stays deleted.
    control('Keep my account’s rule').click();
    type(MINE);
    s.rules.holding = true;
    area().dispatchEvent(new Event('change'));
    go('#/me');
    control('Delete my data').click();
    control('Yes, delete my data').click();
    await flush();
    expect(s.server.calls).not.toContain('delete');
    s.rules.holding = false;
    s.rules.release();
    for (let k = 0; k < 10; k++) await flush();
    expect(s.server.calls).toContain('delete');
    expect(s.server.rules.has(ANN.id)).toBe(false);
    expect(document.body.textContent).toContain('1 saved rule');
  });

  it('a change of person while "Delete my data" waits for a rule save sends no delete (D-95 kept with R5.1-7)', async () => {
    const s = signedPage('#/rules');
    s.server.rules.set(BOB.id, 'bob');
    s.server.rows.set(BOB.id, new Map([['w1-01', { level_id: 'w1-01', level_key: 'w1-01.1', answer: [5], moves: 1 }]]));
    page = s.p;
    s.sign(ANN);
    await loaded();
    type(MINE);
    s.rules.holding = true;
    area().dispatchEvent(new Event('change'));
    go('#/me');
    control('Delete my data').click();
    control('Yes, delete my data').click();
    await flush();
    // Another tab signs Bob in while Ann's delete waits for her rule save.
    s.sign(BOB);
    await flush();
    s.rules.holding = false;
    s.rules.release();
    for (let k = 0; k < 10; k++) await flush();
    expect(s.server.calls).not.toContain('delete');
    expect(s.server.rules.get(BOB.id)).toBe('bob');
    expect(s.server.rowsOf(BOB.id)).toHaveLength(1);
  });

  it('`#/about` covers the rule in this browser, in the account, and World 4’s results', () => {
    page = mount('#/about');
    const text = document.body.textContent ?? '';
    for (const s of [STORED.rule, STORED.results, STORED.ruleAccount]) expect(text).toContain(s);
    expect(STORED.results).toMatch(/your rule itself is never sent/);
    expect(STORED.ruleAccount).toMatch(/“Delete my data” deletes it/);
    expect(STORED.ruleAccount).toMatch(/nothing is replaced until you choose/);
    expect(STORED.processors).toMatch(/World 4 results/);
    for (const p of RULE_PARAGRAPHS) expect(text).toContain(`${p.title} (${p.id}): ${p.source.author}`);
  });
});

describe('AC-70: a World 4 result in a class', () => {
  const CODE = 'abcdefgh';
  const OPT_CANON = JSON.stringify(RULE_PARAGRAPHS.map((p) => [...p.optimalAnswer]));
  const NOTE = { code: CODE, name: 'Period 3', adjective: 1, noun: 2, hash: 'e'.repeat(64), levels: {} };
  const histogram = (over: Partial<SetHistogram> = {}): SetHistogram => {
    const scores = [{ score: SET_OPTIMUM, count: 1 }, { score: SET_GREEDY, count: 2 }];
    return { kind: 'set', optimum: SET_OPTIMUM, greedy: SET_GREEDY, bins: binsOf(SET_OPTIMUM, SET_GREEDY, scores), scores, results: [{ total: SET_OPTIMUM, steps: 500, count: 1 }, { total: SET_GREEDY, steps: 30, count: 2 }], count: 3, optimalSteps: [{ steps: 500, count: 1 }], omitted: 0, drawn: 3, ...over };
  };
  const posted = (over: Partial<SetPostAnswer> = {}): SetPostAnswer => ({ ...histogram(), recorded: true, score: SET_OPTIMUM, steps: 10_000, betterThan: 60, place: 2, class_recorded: true, class: histogram({ count: 1, scores: [{ score: SET_OPTIMUM, count: 1 }], results: [{ total: SET_OPTIMUM, steps: 10_000, count: 1 }] }), ...over });
  async function inClass(storage = new FakeStorage(), note: object = NOTE) {
    storage.map.set('line-break:class', JSON.stringify(note));
    const api = new FakeApi();
    page = mount('#/rules', storage, api);
    await loaded();
    return { api, storage };
  }

  it('a result that beats this device’s best goes with the class’s fields; the class’s histogram is drawn and its best kept', async () => {
    const { api, storage } = await inClass();
    await runAll((i) => okResult(i, true, 1000));
    api.autoSet = { post: { kind: 'ok', body: posted() } };
    control('Submit').click();
    await flush();
    expect(api.submitClasses).toEqual([{ code: CODE, member: NOTE.hash, only: false }]);
    expect(document.querySelector('.class-histogram h3')?.textContent).toBe('Your class');
    expect(JSON.parse(storage.map.get('line-break:class') ?? 'null').best).toEqual({ key: SET_KEY, total: SET_OPTIMUM, steps: 10_000, canon: OPT_CANON, variant: 0 });
    expect(control('Share')).toBeTruthy();
    expect(control('Save picture')).toBeTruthy();
  });

  it('R6.1-3: the picture of a run that is not better draws the recorded best’s settings, not this run’s', async () => {
    const rects: string[][] = [];
    let cur: string[] = [];
    const ctx2d = { fillStyle: '', font: '', textAlign: 'left', textBaseline: 'alphabetic', fillRect(x: number, y: number, w: number, hh: number) { cur.push(`${this.fillStyle} ${x} ${y} ${w} ${hh}`); }, fillText() {} };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx2d) as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
      cb(new Blob(['png'], { type: 'image/png' }));
    });
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const picture = async () => {
      cur = [];
      control('Save picture').click();
      await flush();
      await flush();
      rects.push(cur);
    };
    const api = new FakeApi();
    page = mount('#/rules', new FakeStorage(), api);
    await loaded();
    await runAll((i) => okResult(i, true, 1000));
    api.autoSet = { post: { kind: 'ok', body: posted({ class_recorded: undefined, class: undefined }) }, get: { kind: 'ok', body: histogram() } };
    control('Submit').click();
    await flush();
    await picture();
    // A worse run (greedy): not posted; the recorded best (the optimum) is shown, and its picture is the optimum's.
    await runAll((i) => okResult(i, false, 10));
    control('Submit').click();
    await flush();
    await flush();
    expect(api.submits).toHaveLength(1);
    await picture();
    expect(rects[1].length).toBeGreaterThan(20);
    expect(rects[1]).toEqual(rects[0]);
    vi.restoreAllMocks();
  });

  it('D-154: the same ten settings with fewer steps go to the class as the next variant; a class "same" sends the next one for the class alone', async () => {
    const storage = new FakeStorage();
    const { api } = await inClass(storage, { ...NOTE, best: { key: SET_KEY, total: SET_OPTIMUM, steps: 10_000, canon: OPT_CANON, variant: 0 } });
    await runAll((i) => okResult(i, true, 999));
    api.autoSet = null;
    control('Submit').click();
    await flush();
    // Everyone records variant 1; the class already holds it (another session): "same".
    api.answer({ kind: 'ok', body: posted({ steps: 9_990, class_recorded: false, class_code: 'same' }) });
    await flush();
    api.answer({ kind: 'ok', body: posted({ steps: 9_990, recorded: false }) });
    await flush();
    const opt = RULE_PARAGRAPHS.map((p) => p.optimalAnswer);
    expect(api.submits.map((b) => b.answer)).toEqual([withVariant(opt, 1), withVariant(opt, 2)]);
    expect(api.submitClasses).toEqual([{ code: CODE, member: NOTE.hash, only: false }, { code: CODE, member: NOTE.hash, only: true }]);
    expect(JSON.parse(storage.map.get('line-break:class') ?? 'null').best).toEqual({ key: SET_KEY, total: SET_OPTIMUM, steps: 9_990, canon: OPT_CANON, variant: 2 });
    expect(JSON.parse(storage.map.get(RECORDED_KEY) ?? 'null')).toMatchObject({ steps: 9_990, variant: 1 });
    // Every variant held in the class: the class's words say so, and its best is not changed.
    api.autoSet = { post: { kind: 'ok', body: posted({ steps: 9_000, recorded: false, class_recorded: false, class_code: 'same' }) } };
    await runAll((i) => okResult(i, true, 900));
    control('Submit').click();
    for (let k = 0; k < 30; k++) await flush();
    expect(document.querySelector('.class-histogram')?.textContent).toContain(CLASS_SET_TEXT.same);
    expect(JSON.parse(storage.map.get('line-break:class') ?? 'null').best).toMatchObject({ steps: 9_990, variant: 2 });
  });

  it('a result that beats only the class’s best goes to the class alone (class_only); one that beats neither is not posted', async () => {
    const storage = new FakeStorage();
    const { api } = await inClass(storage);
    // this device's recorded best is optimal with 5,000 steps; the class has none
    storage.map.set(RECORDED_KEY, JSON.stringify({ key: SET_KEY, hash: page!.ctx.device.hashFor(SET_KEY), total: SET_OPTIMUM, steps: 5_000, optimal: true }));
    await runAll((i) => okResult(i, true, 1000));
    api.autoSet = { post: { kind: 'ok', body: posted({ recorded: false }) } };
    control('Submit').click();
    await flush();
    expect(api.submitClasses).toEqual([{ code: CODE, member: NOTE.hash, only: true }]);
    // everyone's histogram shows this device's recorded best; no note for an answer that was never posted for everyone
    expect(document.querySelector('.set-histogram:not(.class-histogram) .hist-note')).toBeNull();
    expect(JSON.parse(storage.map.get(RECORDED_KEY) ?? 'null').steps).toBe(5_000);
    // the same again: beats neither; the recorded places are read with the class
    api.autoSet = { get: { kind: 'ok', body: { ...histogram(), class: histogram({ count: 1 }) } } };
    control('Submit').click();
    await flush();
    expect(api.submits).toHaveLength(1);
    expect(api.setGetClasses).toEqual([CODE]);
    expect(document.querySelector('.class-histogram')).not.toBeNull();
  });

  it('not_member forgets the class and says so; busy is said in the class’s words', async () => {
    const { api, storage } = await inClass();
    await runAll((i) => okResult(i, true, 1000));
    api.autoSet = { post: { kind: 'ok', body: posted({ class_recorded: false, class_code: 'busy' }) } };
    control('Submit').click();
    await flush();
    expect(document.querySelector('.class-histogram .hist-note')?.textContent).toBe('Your result is not counted in your class yet; Submit sends it again.');
    expect(JSON.parse(storage.map.get('line-break:class') ?? 'null').best).toBeUndefined();
    api.autoSet = { post: { kind: 'ok', body: posted({ recorded: false, class_recorded: false, class_code: 'not_member', class: null }) } };
    control('Submit').click();
    await flush();
    expect(document.querySelector('.class-gone')?.textContent).toBe('You are no longer in this class.');
    expect(storage.map.has('line-break:class')).toBe(false);
  });
});
