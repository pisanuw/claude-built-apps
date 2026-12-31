/**
 * `#/rules`, World 4 (AC-65 to AC-67): the rule editor with the greedy starter, a reference of `p`, three hints,
 * "Run" (in a Web Worker, with "Stop" and the backstop), the results table, a paragraph set by the rule beside the
 * optimal setting, and "Submit" with World 4's histogram.
 *
 * The rule is kept on the device and, signed in, in the account (src/lib/rule-store.ts). A change of person draws
 * this screen again (src/ui/app.ts), and `destroy` ends a running worker, so the editor, the results table and the
 * error line are the new person's (AC-50, AC-65).
 */
import { linesOf, score as scorePenalties } from '../core/penalties';
import type { AnyLine } from '../core/model';
import type { Row } from '../core/editor';
import { compileRule, RuleSyntaxError } from '../rules/language';
import { RuleRun, type RunOptions } from '../rules/runner';
import { STARTER_RULE } from '../rules/starter';
import { BACKSTOP_MS, MAX_RULE_CHARACTERS, STEP_LIMIT } from '../rules/limits';
import type { ParagraphResult } from '../rules/run';
import { RULE_PARAGRAPHS, SET_KEY, SET_OPTIMUM } from '../levels/world4';
import type { Level } from '../levels';
import type { ApiResult, ClassFields, SetHistogram, SetPostAnswer } from '../lib/answers-api';
import { renderSetHistogram, type SetNote } from './set-histogram';
import { fullnessOf, RULES_LINK, type ShareFacts } from '../core/share';
import { renderShare } from './share';
import { columnStyle, rowEl, stateWords } from './level';
import type { Ctx, Screen } from './app';
import { h } from './dom';

const num = (n: number) => n.toLocaleString('en-US');

export const RULES_TEXT = {
  intro: 'Write a small program, breakLines(p), that sets ten paragraphs on its own. It starts as greedy filling; make it find the best setting, with as few steps as you can.',
  keys: 'Tab indents, and Enter keeps the line’s indentation. To leave the editor, press Escape, then Tab.',
  loading: 'Loading your saved rule from your account.',
  unloaded: 'Your saved rule could not be loaded from your account. Your rule is kept in this browser, and nothing is saved to your account until it loads.',
  unsaved: 'Your rule is not saved to your account yet.',
  offer: 'This browser has a rule written before you signed in. Your account’s rule is shown.',
  offerUnsaved: 'This browser has a version of your rule that is not saved in your account. Your account’s rule is shown.',
  resetWhat: 'Replace your rule with the greedy starter? Your rule is not kept anywhere else.',
  notRun: 'Not run',
  stoppedHere: 'The run was stopped on this device: this paragraph took more than 10 seconds. No score.',
  stopped: 'Stopped.',
  fault: 'The run failed in this browser. No score.',
  empty: 'Press Run to set the ten paragraphs with your rule.',
  submitNeeds: 'Submit needs a run with all ten paragraphs allowed.',
  submitStale: 'Your rule has changed since this run. Run it again to submit it.',
  noStart: 'The run was stopped on this device: it did not start within 10 seconds. No score.',
  deletedElsewhere: 'Your saved rule was deleted from your account on another device. The rule shown is the work kept in this browser; it is saved to your account again when you run it or leave the editor.',
  noLoad: 'The run could not start: the part of the game that runs rules did not load within 60 seconds. Check your connection and press Run again.',
  loadFailed: 'The run could not start: the part of the game that runs rules did not load. Check your connection and press Run again.',
  loadingRunner: 'Loading the part of the game that runs rules.',
  notBetter: 'This run does not beat your recorded best, so it is not sent.',
  unavailable: "Other players' results are not available right now.",
  changed: 'World 4 has changed. Reload the page to get the new one.',
  refused: 'This result was not accepted. Run your rule again and submit the new result.',
  neverSent: 'Your rule itself is never sent: only the ten settings it made and its steps.',
} as const;

/** A paragraph's outcome in the table: a result, stopped by the backstop or by Stop, or not run. */
type Outcome = ParagraphResult | { readonly ok: false; readonly kind: 'stopped' | 'not_run' | 'fault'; readonly message: string; readonly steps: null };

/** World 4's paragraphs as levels, so the reveal's rows can draw them. */
const PARAGRAPH_LEVELS: readonly Level[] = RULE_PARAGRAPHS.map((p) => ({
  id: p.id,
  world: 4,
  number: p.number,
  title: p.title,
  text: p.text,
  edition: 1,
  source: p.source,
  scoring: p.scoring,
  key: SET_KEY,
}));

/** A recorded best: its total and steps, and the ten settings it was sent with when this device kept them. */
interface Best {
  readonly total: number;
  readonly steps: number;
  readonly canon?: string;
}

/** The ten settings kept with a recorded best (`canon`), or null when they are not kept or not ten lists of numbers. */
export function answersOf(canon: string | undefined): number[][] | null {
  if (canon === undefined) return null;
  try {
    const a: unknown = JSON.parse(canon);
    return Array.isArray(a) && a.length === RULE_PARAGRAPHS.length && a.every((x) => Array.isArray(x) && x.every((n) => Number.isInteger(n))) ? (a as number[][]) : null;
  } catch {
    return null;
  }
}

/** The variants of one set of ten settings: one bit for each paragraph, set when its answer ends with p.n. */
const MAX_VARIANT = 2 ** RULE_PARAGRAPHS.length - 1;
/** A hash holds at most 20 rows, so 21 variants include one it does not hold. */
const MAX_VARIANT_TRIES = 21;

/** The ten answers with p.n added to those whose bit is set in `variant` (the same settings, AC-62). */
export function withVariant(answers: readonly (readonly number[])[], variant: number): number[][] {
  return answers.map((a, k) => ((variant >> k) & 1 ? [...a, RULE_PARAGRAPHS[k].scoring.words.length] : [...a]));
}

/** Tests replace the worker and the clock. */
export const runDeps: { options: RunOptions } = { options: {} };

/**
 * Puts `text` in place of the area's characters from `start` to `end` as typing would, so the browser's undo keeps it
 * (R5.1-10); where the browser cannot (jsdom), the text is set directly.
 */
function insert(area: HTMLTextAreaElement, text: string, start: number, end: number): void {
  area.setSelectionRange(start, end);
  let typed = false;
  try {
    typed = area.ownerDocument.execCommand('insertText', false, text);
  } catch {
    typed = false;
  }
  if (!typed) area.setRangeText(text, start, end, 'end');
}

/** Inserts two spaces at the caret (Tab), or takes up to two from the start of each selected line (Shift+Tab). */
export function indent(area: HTMLTextAreaElement, out: boolean): void {
  const { value, selectionStart: a, selectionEnd: b } = area;
  if (!out) {
    insert(area, '  ', a, b);
    return;
  }
  const lineStart = value.lastIndexOf('\n', a - 1) + 1;
  const block = value.slice(lineStart, b);
  const lines = block.split('\n');
  let removedFirst = 0;
  let removed = 0;
  const next = lines
    .map((l, i) => {
      const k = l.startsWith('  ') ? 2 : l.startsWith(' ') ? 1 : 0;
      if (i === 0) removedFirst = k;
      removed += k;
      return l.slice(k);
    })
    .join('\n');
  if (removed === 0) return;
  insert(area, next, lineStart, b);
  area.selectionStart = Math.max(lineStart, a - removedFirst);
  area.selectionEnd = Math.max(area.selectionStart, b - removed);
}

/** Enter: a new line with the same indentation as the line the caret is on (Manager's observation 7). */
export function newLine(area: HTMLTextAreaElement): void {
  const { value, selectionStart: a, selectionEnd: b } = area;
  const lineStart = value.lastIndexOf('\n', a - 1) + 1;
  const lead = /^ */.exec(value.slice(lineStart, a))?.[0] ?? '';
  insert(area, `\n${lead}`, a, b);
}

export function mountRules(main: HTMLElement, ctx: Ctx): Screen {
  const keeper = ctx.rules;
  let run: RuleRun | null = null;
  let outcomes: (Outcome | null)[] = RULE_PARAGRAPHS.map(() => null);
  let selected: number | null = null;
  /** The rule the table's run was of. */
  let ranSource: string | null = null;
  let closed = false;

  // ---- the editor (AC-65) ----------------------------------------------------------------------------------------
  const area = h('textarea', {
    id: 'rule-source',
    class: 'rule-source',
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    wrap: 'off',
    rows: '20',
    maxlength: String(MAX_RULE_CHARACTERS),
    'aria-describedby': 'rule-keys',
  });
  area.value = keeper.source();
  const gutter = h('pre', { class: 'gutter', 'aria-hidden': 'true' });
  const drawGutter = () => {
    const n = area.value.split('\n').length;
    gutter.textContent = Array.from({ length: n }, (_, i) => String(i + 1)).join('\n');
    gutter.scrollTop = area.scrollTop;
  };
  drawGutter();
  let leaving = false;
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      leaving = true;
      return;
    }
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      // After Escape, Tab leaves the editor as it does anywhere else.
      if (leaving) {
        leaving = false;
        return;
      }
      e.preventDefault();
      indent(area, e.shiftKey);
      keeper.set(area.value);
      drawGutter();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) {
      e.preventDefault();
      newLine(area);
      keeper.set(area.value);
      drawGutter();
    }
    if (e.key !== 'Shift') leaving = false;
  });
  area.addEventListener('input', () => {
    keeper.set(area.value);
    drawGutter();
    // An edit after a run: the table is that run's, and Submit waits for a new run (observation 6).
    drawSubmit();
  });
  area.addEventListener('scroll', () => {
    gutter.scrollTop = area.scrollTop;
  });
  // Leaving the editor with changes saves them to the account (signed in).
  area.addEventListener('change', () => void keeper.save());

  // ---- the account's line and the offer (S3-3) -------------------------------------------------------------------
  const accountLine = h('div', { class: 'rule-account', role: 'status' });
  const drawAccount = () => {
    accountLine.replaceChildren();
    const st = keeper.status();
    if (st === 'loading') accountLine.append(h('p', {}, RULES_TEXT.loading));
    else if (st === 'unloaded' || st === 'unsaved') {
      const again = h('button', { type: 'button', class: 'button small' }, 'Try again');
      again.addEventListener('click', () => void (st === 'unloaded' ? keeper.load() : keeper.save()));
      accountLine.append(h('p', {}, st === 'unloaded' ? RULES_TEXT.unloaded : RULES_TEXT.unsaved, ' ', again));
    }
    if (keeper.deletedElsewhere()) accountLine.append(h('p', { class: 'note' }, RULES_TEXT.deletedElsewhere));
    const offer = keeper.offer();
    if (offer !== null) {
      const use = h('button', { type: 'button', class: 'button small' }, 'Use this browser’s rule');
      const keep = h('button', { type: 'button', class: 'button small' }, 'Keep my account’s rule');
      use.addEventListener('click', () => keeper.useOffer());
      keep.addEventListener('click', () => keeper.dropOffer());
      accountLine.append(h('div', { class: 'note offer' }, h('p', {}, keeper.offerWhy() === 'unsaved' ? RULES_TEXT.offerUnsaved : RULES_TEXT.offer), h('div', { class: 'buttons' }, use, keep)));
    }
  };
  drawAccount();
  const offKeeper = keeper.on(() => {
    if (closed) return;
    // The account's rule arrived, or the offered rule was taken: the editor shows what is kept.
    if (area.value !== keeper.source()) {
      area.value = keeper.source();
      drawGutter();
    }
    drawAccount();
  });

  // ---- run, stop, reset (AC-66) ----------------------------------------------------------------------------------
  const runBtn = h('button', { type: 'button', class: 'button primary' }, 'Run');
  const stopBtn = h('button', { type: 'button', class: 'button' }, 'Stop');
  stopBtn.hidden = true;
  const resetBtn = h('button', { type: 'button', class: 'button' }, 'Reset to the starter');
  const resetBox = h('div', { class: 'confirm' });
  resetBox.hidden = true;
  const resetYes = h('button', { type: 'button', class: 'button' }, 'Yes, use the starter');
  const resetNo = h('button', { type: 'button', class: 'button' }, 'Keep my rule');
  resetBox.append(h('p', {}, RULES_TEXT.resetWhat), h('div', { class: 'buttons' }, resetYes, resetNo));
  resetBtn.addEventListener('click', () => {
    // Marked unavailable while a run goes (observation 5).
    if (run) return;
    resetBox.hidden = false;
    resetNo.focus();
  });
  resetNo.addEventListener('click', () => {
    resetBox.hidden = true;
    resetBtn.focus();
  });
  resetYes.addEventListener('click', () => {
    resetBox.hidden = true;
    area.value = STARTER_RULE;
    keeper.set(STARTER_RULE);
    void keeper.save();
    drawGutter();
    drawSubmit();
    area.focus();
  });
  const runStatus = h('p', { class: 'run-status', role: 'status' });
  const errorLine = h('p', { class: 'rule-error', role: 'alert' });
  errorLine.hidden = true;

  const showError = (text: string | null) => {
    errorLine.textContent = text ?? '';
    errorLine.hidden = text === null;
  };

  // ---- the results table ------------------------------------------------------------------------------------------
  const tableSlot = h('div', { class: 'results-slot' });
  const viewSlot = h('div', { class: 'view-slot' });
  const allOk = () => outcomes.every((o) => o !== null && o.ok);
  const totals = () => {
    let total = 0;
    let steps = 0;
    for (const o of outcomes) if (o && o.ok) {
      total += o.total;
      steps += o.steps;
    }
    return { total, steps };
  };
  const resultText = (o: Outcome | null, i: number): string => {
    if (!o) return run ? 'Waiting' : RULES_TEXT.notRun;
    if (o.ok) return o.total === RULE_PARAGRAPHS[i].optimum ? 'Optimal' : `${num(o.total - RULE_PARAGRAPHS[i].optimum)} over the optimum`;
    return o.message;
  };
  const drawTable = () => {
    if (outcomes.every((o) => o === null) && !run) {
      tableSlot.replaceChildren(h('p', { class: 'results-empty' }, RULES_TEXT.empty));
      return;
    }
    const rows = RULE_PARAGRAPHS.map((p, i) => {
      const o = outcomes[i];
      const show = h('button', { type: 'button', class: 'link-button', 'aria-pressed': String(selected === i), 'data-i': String(i) }, `${p.number}. ${p.title}`);
      show.addEventListener('click', () => select(i));
      const cls = o && o.ok ? (o.total === p.optimum ? 'optimal' : 'gap') : o ? 'failed' : 'waiting';
      return h('tr', { class: `result-${cls}${selected === i ? ' selected' : ''}` },
        h('th', { scope: 'row' }, show),
        h('td', { class: 'result' }, o && o.ok && o.total === p.optimum ? h('span', { class: 'mark mark-optimal' }, h('span', { class: 'mark-icon', 'aria-hidden': 'true' }, '★'), ' Optimal') : resultText(o, i)),
        h('td', { class: 'num' }, o && o.ok ? num(o.total) : '—'),
        h('td', { class: 'num' }, num(p.optimum)),
        h('td', { class: 'num' }, o && o.steps !== null ? num(o.steps) : '—'),
      );
    });
    const t = totals();
    const done = outcomes.every((o) => o !== null);
    const optimal = outcomes.filter((o, i) => o && o.ok && o.total === RULE_PARAGRAPHS[i].optimum).length;
    tableSlot.replaceChildren(
      h('div', { class: 'table-box', tabindex: '0', role: 'region', 'aria-label': 'Results, scrolls sideways' },
        h('table', { class: 'results' },
          h('caption', {}, 'Your rule on the ten paragraphs'),
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Paragraph'), h('th', { scope: 'col' }, 'Result'), h('th', { scope: 'col' }, 'Demerits'), h('th', { scope: 'col' }, 'Optimum'), h('th', { scope: 'col' }, 'Steps'))),
          h('tbody', {}, ...rows),
          h('tfoot', {}, h('tr', {},
            h('th', { scope: 'row' }, 'Total'),
            h('td', { class: 'result' }, done ? (allOk() ? (t.total === SET_OPTIMUM ? 'Optimal on all ten' : `Optimal on ${optimal} of 10; ${num(t.total - SET_OPTIMUM)} over the optimum in all`) : `${outcomes.filter((o) => o && o.ok).length} of 10 allowed`) : ''),
            h('td', { class: 'num' }, done && allOk() ? num(t.total) : '—'),
            h('td', { class: 'num' }, num(SET_OPTIMUM)),
            h('td', { class: 'num' }, num(outcomes.reduce((s, o) => s + (o && o.steps !== null ? o.steps : 0), 0))),
          )),
        ),
      ),
    );
  };

  /** Choosing a row: that paragraph set by the rule beside the optimal setting (AC-66). */
  function select(i: number) {
    selected = i;
    drawTable();
    drawView();
    (viewSlot.querySelector('h3') as HTMLElement | null)?.focus();
  }
  const figure = (level: Level, title: string, lines: readonly AnyLine[], other: Set<string>, sum: number | null) => {
    const n = level.scoring.words.length;
    const keyOf = (l: AnyLine) => `${l.from}-${l.to}`;
    const rowsEls = lines.map((l) => {
      const row: Row = { kind: l.to === n ? 'last' : 'set', words: Array.from({ length: l.to - l.from }, (_, k) => l.from + k), line: l };
      return rowEl(level, row, { handles: false, diff: !other.has(keyOf(l)) });
    });
    const fig = h('figure', { class: 'setting' },
      h('figcaption', {}, h('span', {}, title), h('span', { class: 'sum' }, sum === null ? 'Not allowed' : `Total ${num(sum)}`)),
      h('div', { class: 'page small-page', 'aria-hidden': 'true' }, h('div', { class: 'editor static' }, ...rowsEls)),
      h('ol', { class: 'sr-only' }, ...lines.map((l, k) => h('li', {}, `Line ${k + 1}: ${l.words.join(' ')} (${stateWords(l)})${other.has(keyOf(l)) ? '' : ', differs from the other setting'}`))),
    );
    const small = fig.querySelector('.page') as HTMLElement;
    columnStyle(small, small.firstElementChild as HTMLElement, level.scoring);
    return fig;
  };
  const drawView = () => {
    if (selected === null) {
      viewSlot.replaceChildren();
      return;
    }
    const i = selected;
    const level = PARAGRAPH_LEVELS[i];
    const p = RULE_PARAGRAPHS[i];
    const o = outcomes[i];
    const best = linesOf(p.scoring, p.optimalAnswer);
    const answer = o && 'answer' in o && o.answer ? o.answer : null;
    const mine = answer ? linesOf(p.scoring, answer) : null;
    const keyOf = (l: AnyLine) => `${l.from}-${l.to}`;
    const bestKeys = new Set(best.map(keyOf));
    const mineKeys = new Set((mine ?? []).map(keyOf));
    const s = answer ? scorePenalties(p.scoring, answer) : null;
    viewSlot.replaceChildren(
      h('section', { class: 'rule-view', 'aria-labelledby': 'view-title' },
        h('h3', { id: 'view-title', tabindex: '-1' }, `${p.number}. ${p.title}`),
        h('p', { class: 'small' }, `${p.source.author}, `, h('cite', {}, p.source.work), ` (${p.source.published}).`),
        h('div', { class: 'compare' },
          mine ? figure(level, 'Set by your rule', mine, bestKeys, s && s.ok ? s.total : null) : h('p', {}, o && !o.ok ? o.message : RULES_TEXT.notRun),
          figure(level, 'The best setting', best, mine ? mineKeys : bestKeys, p.optimum),
        ),
      ),
    );
  };

  const setRunning = (on: boolean) => {
    // When a run ends with the focus on Stop, which hides, the focus goes back to Run (observation 1).
    const onStop = !on && stopBtn === main.ownerDocument.activeElement;
    runBtn.hidden = on;
    stopBtn.hidden = !on;
    if (onStop) runBtn.focus();
    resetBtn.setAttribute('aria-disabled', String(on));
    drawSubmit();
  };

  runBtn.addEventListener('click', () => {
    if (run) return;
    const source = area.value;
    keeper.set(source);
    void keeper.save();
    showError(null);
    submitView.replaceChildren();
    // The page reads the rule first, so a refused form is said at once with its line and column.
    try {
      compileRule(source);
    } catch (e) {
      if (!(e instanceof RuleSyntaxError)) throw e;
      showError(e.message);
      runStatus.textContent = 'Your rule could not be read.';
      return;
    }
    outcomes = RULE_PARAGRAPHS.map(() => null);
    ranSource = source;
    selected = null;
    drawView();
    runStatus.textContent = RULES_TEXT.loadingRunner;
    const started = new RuleRun(source, RULE_PARAGRAPHS.map((p) => p.scoring), {
      syntax: (_line, _column, message) => {
        run = null;
        showError(message);
        runStatus.textContent = 'Your rule could not be read.';
        setRunning(false);
        drawTable();
      },
      start: (i) => {
        runStatus.textContent = `Running paragraph ${i + 1} of 10.`;
      },
      result: (i, r) => {
        outcomes[i] = r;
        drawTable();
      },
      end: () => {
        run = null;
        const ok = outcomes.filter((o) => o && o.ok).length;
        runStatus.textContent = `Done: ${ok} of 10 paragraphs allowed.`;
        setRunning(false);
        drawTable();
      },
      ready: () => {
        runStatus.textContent = 'Running.';
      },
      stopped: (index, why, done) => {
        run = null;
        outcomes = outcomes.map((o, k) => o ?? (k === index && why === 'backstop' ? { ok: false, kind: 'stopped', message: RULES_TEXT.stoppedHere, steps: null } : k === index && why === 'fault' ? { ok: false, kind: 'fault', message: RULES_TEXT.fault, steps: null } : { ok: false, kind: 'not_run', message: RULES_TEXT.notRun, steps: null }));
        // Each way a run ends has its own words: the script not loaded, no paragraph started, the paragraph after the
        // done ones not started, or one paragraph too long (R5.2-2).
        runStatus.textContent =
          why === 'load'
            ? RULES_TEXT.noLoad
            : why === 'unloaded'
              ? RULES_TEXT.loadFailed
              : why === 'backstop'
                ? index !== null
                  ? `The run was stopped on this device: paragraph ${index + 1} took more than ${BACKSTOP_MS / 1000} seconds.`
                  : done === 0
                    ? RULES_TEXT.noStart
                    : `The run was stopped on this device: paragraph ${done + 1} did not start within ${BACKSTOP_MS / 1000} seconds. No score.`
                : why === 'fault'
                  ? RULES_TEXT.fault
                  : RULES_TEXT.stopped;
        setRunning(false);
        drawTable();
      },
    }, runDeps.options);
    run = started;
    setRunning(true);
    drawTable();
    stopBtn.focus();
  });
  stopBtn.addEventListener('click', () => {
    run?.stop();
    runBtn.focus();
  });

  // ---- submit (AC-67) ----------------------------------------------------------------------------------------------
  const submitBtn = h('button', { type: 'button', class: 'button primary', 'aria-disabled': 'true' }, 'Submit');
  const submitNote = h('p', { class: 'small submit-note' });
  const submitView = h('div', { class: 'submit-view', 'aria-live': 'polite' });
  let sending = false;
  function drawSubmit() {
    const stale = ranSource !== null && area.value !== ranSource;
    const can = !run && allOk() && !sending && !stale;
    submitBtn.setAttribute('aria-disabled', String(!can));
    submitNote.textContent = can ? RULES_TEXT.neverSent : !run && allOk() && stale ? RULES_TEXT.submitStale : RULES_TEXT.submitNeeds;
  }
  const histView = (hist: SetHistogram, you: { total: number; steps: number } | null, note: SetNote | null) => renderSetHistogram(hist, you, note);
  const showFailure = (r: ApiResult<unknown>, retry: () => void) => {
    if (r.kind === 'changed') submitView.replaceChildren(h('p', { class: 'hist-state' }, RULES_TEXT.changed));
    else if (r.kind === 'refused') submitView.replaceChildren(h('p', { class: 'hist-state' }, RULES_TEXT.refused));
    else {
      const again = h('button', { type: 'button', class: 'button small', 'aria-label': "Try again: load other players' results" }, 'Try again');
      again.addEventListener('click', retry);
      submitView.replaceChildren(h('p', { class: 'hist-state' }, RULES_TEXT.unavailable), again);
    }
  };
  const better = (a: { total: number; steps: number }, b: { total: number; steps: number }) => a.total < b.total || (a.total === b.total && a.steps < b.steps);

  /** The facts "Share" and "Save picture" use for a submitted result (AC-72, AC-73): no break position, no word. */
  const shareFacts = (mine: { total: number; steps: number }, answers: readonly (readonly number[])[] | null, hist: SetHistogram | null): ShareFacts => {
    const counted = hist && hist.count >= 2 ? hist : null;
    const higher = counted ? counted.scores.reduce((s, x) => s + (x.score > mine.total ? x.count : 0), 0) : 0;
    return {
      what: 'World 4',
      link: RULES_LINK,
      score: mine.total,
      optimum: SET_OPTIMUM,
      unit: 'demerits',
      steps: mine.steps,
      // The bars of the settings that made this score (R6.1-3): none when they are not known on this device.
      fullness: answers ? answers.map((a, i) => fullnessOf(linesOf(RULE_PARAGRAPHS[i].scoring, a), RULE_PARAGRAPHS[i].scoring.width)) : [],
      histogram: counted ? { optimum: counted.optimum, greedy: counted.greedy, scores: counted.scores, you: mine.total, betterThan: Math.floor((100 * higher) / counted.count) } : null,
    };
  };

  /** The class's World 4 histogram (AC-70), or its farewell when the member is gone. */
  const classView = (hist: SetHistogram | null | undefined, you: { total: number; steps: number } | null, note: SetNote | null): HTMLElement | null => {
    if (hist === undefined) return null;
    if (hist === null) return h('p', { class: 'hist-state class-gone' }, 'You are no longer in this class.');
    return renderSetHistogram(hist, you, note, 'class');
  };

  /** The recorded best's place (this device's, and in a class the class's), without posting. */
  const showRecorded = (rec: Best | null, inClass: { code: string; best: Best | null } | null) => {
    const said = rec ? h('p', {}, RULES_TEXT.notBetter, ` Your recorded best: ${num(rec.total)} demerits in ${num(rec.steps)} steps.`) : h('p', {}, RULES_TEXT.notBetter);
    submitView.replaceChildren(said, h('p', { class: 'hist-state' }, "Loading other players' results"));
    void ctx.api.getSet(SET_KEY, inClass?.code, rec?.total).then((r) => {
      if (closed) return;
      if (r.kind !== 'ok') {
        showFailure(r, () => showRecorded(rec, inClass));
        return;
      }
      if (inClass && r.body.class_code === 'not_found') ctx.classes.forget(inClass.code);
      const cls = inClass ? classView(r.body.class ?? null, inClass.best, null) : null;
      const mine = rec ?? inClass?.best ?? null;
      // The picture draws the recorded result's own settings, never this run's (R6.1-3).
      submitView.replaceChildren(said, histView(r.body, rec, null), ...(cls ? [cls] : []), ...(mine ? [renderShare(() => shareFacts(mine, answersOf(mine.canon), rec ? r.body : null))] : []));
    });
  };

  const submit = () => {
    if (submitBtn.getAttribute('aria-disabled') === 'true') return;
    const { total, steps } = totals();
    const mine = { total, steps };
    const hash = ctx.device.hashFor(SET_KEY);
    const rec = keeper.recorded(SET_KEY, hash);
    // Only a result better than this device's recorded best is posted: a lower total, or the same with fewer steps.
    // In a class, a result that beats only the class's recorded best is posted for the class alone (AC-70).
    const note = ctx.classes.current();
    const classBest = note ? ctx.classes.best(SET_KEY) : null;
    const forAll = !rec || better(mine, rec);
    const forClass = !!note && (!classBest || better(mine, classBest));
    if (!forAll && !forClass) {
      showRecorded(rec, note ? { code: note.code, best: classBest } : null);
      return;
    }
    const canon = outcomes.map((o) => (o && o.ok ? o.answer : []));
    const canonText = JSON.stringify(canon);
    // The same ten settings again (fewer steps) go as a new variant: the database keeps one row for an answer, for
    // everyone and in the class alike (R5.1-4, D-135, D-154). One variant serves both: the first that neither holds.
    const after = (b: { canon?: string; variant?: number } | null) => (b && b.canon === canonText ? (b.variant ?? 0) + 1 : 0);
    let variant = Math.max(forAll ? after(rec) : 0, forClass ? after(classBest) : 0);
    let tries = 0;
    // What is still to be recorded, for everyone and for the class; a `same` answer sends the next variant to that side.
    let needAll = forAll;
    let needClass = forClass;
    let allRecorded = false;
    let allNote: SetNote | null = null;
    let classHist: SetHistogram | null | undefined;
    let classRecorded = false;
    let classNote: SetNote | null = null;
    sending = true;
    drawSubmit();
    submitView.replaceChildren(h('p', { class: 'hist-state' }, 'Sending your result.'));
    const send = () => {
      const cls: ClassFields | undefined = note && needClass ? { code: note.code, member: note.hash, only: !needAll } : undefined;
      const sent = variant;
      void ctx.api.submitSet({ key: SET_KEY, answer: withVariant(canon, sent), steps, hash }, cls).then((r: ApiResult<SetPostAnswer>) => {
        if (closed) {
          sending = false;
          return;
        }
        if (r.kind !== 'ok') {
          sending = false;
          drawSubmit();
          showFailure(r, submit);
          return;
        }
        const b = r.body;
        let again = false;
        if (needAll) {
          if (b.recorded) {
            keeper.setRecorded({ key: SET_KEY, hash, total: b.score, steps: b.steps, optimal: b.score === SET_OPTIMUM, canon: canonText, variant: sent });
            allRecorded = true;
            allNote = null;
            needAll = false;
          } else if (b.code === 'same') {
            allNote = 'same';
            again = true;
          } else {
            allNote = b.code ?? 'busy';
            needAll = false;
          }
        }
        if (cls && note) {
          if (b.class_code === 'not_member' || b.class === null) {
            ctx.classes.forget(note.code);
            classHist = null;
            needClass = false;
          } else {
            classHist = b.class;
            if (b.class_recorded) {
              ctx.classes.setBest(note.code, { key: SET_KEY, total: b.score, steps: b.steps, canon: canonText, variant: sent });
              classRecorded = true;
              classNote = null;
              needClass = false;
            } else if (b.class_code === 'same') {
              classNote = 'same';
              again = true;
            } else {
              classNote = b.class_code === 'busy' || b.class_code === 'full' || b.class_code === 'limit' ? b.class_code : null;
              needClass = false;
            }
          }
        }
        // That variant is held already (for example from another session of this browser): the next one, a bounded
        // number of times (a hash, and a member, holds at most 20 rows a key).
        if (again && tries < MAX_VARIANT_TRIES && variant < MAX_VARIANT) {
          tries++;
          variant++;
          send();
          return;
        }
        sending = false;
        drawSubmit();
        const classPart = classView(classHist, classRecorded ? mine : null, classNote);
        // A result not recorded for everyone leaves everyone's histogram showing this device's recorded best.
        const youAll = allRecorded ? mine : rec ? { total: rec.total, steps: rec.steps } : null;
        const share = renderShare(() => shareFacts(mine, canon, youAll && youAll.total === mine.total ? b : null));
        if (!youAll || youAll.total === b.score || youAll.total === b.optimum) {
          submitView.replaceChildren(histView(b, youAll, allNote), ...(classPart ? [classPart] : []), share);
          return;
        }
        // The answer holds the bests at the total just sent, not at the recorded best's: that one's place and count are
        // read again with its total (R5.1-11). Should the read fail, the histogram is drawn without a place.
        const slot = h('div', { class: 'set-hist-slot' }, h('p', { class: 'hist-state' }, "Loading other players' results"));
        submitView.replaceChildren(slot, ...(classPart ? [classPart] : []), share);
        void ctx.api.getSet(SET_KEY, undefined, youAll.total).then((g) => {
          if (closed || !slot.isConnected) return;
          slot.replaceChildren(g.kind === 'ok' ? histView(g.body, youAll, allNote) : histView(b, null, allNote));
        });
      });
    };
    send();
  };
  submitBtn.addEventListener('click', submit);

  // ---- the page --------------------------------------------------------------------------------------------------
  const pRef = h('details', { class: 'reference' },
    h('summary', {}, 'The reference: p and a line'),
    h('ul', {},
      h('li', {}, h('code', {}, 'p.n'), ': the paragraph’s end. Break positions are 1 to p.n − 1: after each word, or inside a word at a hyphenation point.'),
      h('li', {}, h('code', {}, 'p.width'), ': the column, in units of a thousandth of an em.'),
      h('li', {}, h('code', {}, 'p.line(i, j)'), ': the line from position i to position j (0 ≤ i < j ≤ p.n). Its fields: ', h('code', {}, 'allowed'), ' (true or false), ', h('code', {}, 'demerits'), ' (its own: (10 + badness)², plus the hyphen’s term and the short last line’s; Infinity when not allowed), ', h('code', {}, 'fitness'), ' (0 very loose, 1 loose, 2 decent, 3 tight), ', h('code', {}, 'hyphen'), ' (it ends inside a word) and ', h('code', {}, 'width'), ' (its natural width, with the hyphen).'),
      h('li', {}, h('code', {}, 'p.line(0, 0)'), ': the line before the first: allowed, no demerits, decent, no hyphen.'),
      h('li', {}, h('code', {}, 'p.join(before, after)'), ': the demerits between two neighbouring lines: two hyphens in a row, a hyphen before the last line, and fitness classes more than one apart. In paragraphs 1 to 6 it is always 0.'),
      h('li', {}, 'A setting costs, line by line, ', h('code', {}, 'p.line(i, j).demerits + p.join(the line before, this line)'), '. Return the list of positions where lines end, with or without p.n.'),
    ),
  );
  const langRef = h('details', { class: 'reference' },
    h('summary', {}, 'What the language allows'),
    h('p', {}, 'A small part of JavaScript: ', h('code', {}, 'function'), ' (declared at the top level or directly inside another function), ', h('code', {}, 'let'), ' and ', h('code', {}, 'const'), ' with a starting value, ', h('code', {}, 'if'), ', ', h('code', {}, 'else'), ', ', h('code', {}, 'for (…; …; …)'), ', ', h('code', {}, 'while'), ', ', h('code', {}, 'break'), ', ', h('code', {}, 'continue'), ', ', h('code', {}, 'return'), '; numbers, ', h('code', {}, 'true'), ', ', h('code', {}, 'false'), ', ', h('code', {}, 'Infinity'), '; ', h('code', {}, '+ - * / %'), ', ', h('code', {}, '< <= > >= === !== == !='), ' (', h('code', {}, '=='), ' and ', h('code', {}, '!='), ' only between values of one kind), ', h('code', {}, '&& || !'), ', ', h('code', {}, '= += -= *= /= %= ++ --'), '; arrays with ', h('code', {}, '[ ]'), ', ', h('code', {}, 'length'), ', ', h('code', {}, 'push'), ', ', h('code', {}, 'pop'), ' and ', h('code', {}, 'reverse'), '; ', h('code', {}, 'Math.min'), ', ', h('code', {}, 'Math.max'), ', ', h('code', {}, 'Math.abs'), ', ', h('code', {}, 'Math.floor'), '. Anything else is refused with its line and column.'),
    h('p', {}, `Every piece of your rule that runs counts as a step; a call also counts one for each name its function declares, entering a block one for each name the block declares, and reverse one for each element. Each paragraph may take ${num(STEP_LIMIT)} steps, calls nested at most 1,000 deep and 200,000 array elements in all; your rule runs in this browser only.`),
  );
  const hints = [
    ['Hint 1: look one line ahead', 'Greedy looks only at the line it is filling. Choose each line by what it costs together with the best line after it, and the totals already drop.'],
    ['Hint 2: the best up to every place', 'The best setting of the words up to position j ends with some line from i to j. If you know the best total up to every i, the best up to j is the least of best[i] + p.line(i, j).demerits. Work j from 1 to p.n, remember each choice, and follow the choices back from p.n.'],
    ['Hint 3: the line before', 'From paragraph 7 on, p.join(before, line) puts a price on the line before. Keep the best total for each fitness class of the line ending at j (four places for each j), remember that line, and add p.join(that line, the next one).'],
  ].map(([title, body]) => h('details', { class: 'hint' }, h('summary', {}, title), h('p', {}, body)));

  const section = h('section', { class: 'screen world4', 'aria-labelledby': 'rules-title' },
    h('h1', { id: 'rules-title', tabindex: '-1' }, 'World 4: Write the rule'),
    h('p', { class: 'lead' }, RULES_TEXT.intro),
    accountLine,
    h('div', { class: 'rule-editor' },
      h('label', { for: 'rule-source' }, 'Your rule'),
      h('p', { id: 'rule-keys', class: 'small' }, RULES_TEXT.keys),
      h('div', { class: 'code' }, gutter, area),
    ),
    h('div', { class: 'buttons' }, runBtn, stopBtn, resetBtn),
    resetBox,
    runStatus,
    errorLine,
    pRef,
    h('div', { class: 'hints' }, h('h2', {}, 'Hints'), ...hints),
    langRef,
    h('h2', {}, 'Results'),
    tableSlot,
    viewSlot,
    h('h2', {}, 'Submit'),
    h('div', { class: 'buttons' }, submitBtn),
    submitNote,
    submitView,
  );
  main.replaceChildren(section);
  drawTable();
  drawSubmit();
  return {
    sync: () => undefined,
    destroy: () => {
      closed = true;
      offKeeper();
      run?.cancel();
      run = null;
    },
  };
}
