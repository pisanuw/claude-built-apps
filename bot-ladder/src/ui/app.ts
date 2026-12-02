/**
 * The home page (screen 1 of SPEC section 4): the editor with the starter bot,
 * the opponent, map and seed, Run, the replay viewer, the result and the bot
 * console. Everything here works signed out (AC-9).
 */
import { HOUSE_BOTS } from '../core/house/index.ts';
import { MAP_FILES } from '../core/maps/index.ts';
import { resimulate, type Replay } from '../core/replay.ts';
import { RULES } from '../core/rules.ts';
import { ASYNC_MEMORY, ASYNC_WORD } from '../core/sandbox.ts';
import type { RunResult } from '../worker/protocol.ts';
import type { RunHandle, RunMatch } from './runner.ts';
import { STARTER_BOT } from './starter.ts';
import { Viewer, type ViewerDeps } from './viewer.ts';

export interface AppDeps extends Pick<ViewerDeps, 'readToken' | 'raf' | 'cancelRaf'> {
  runMatch: RunMatch;
  /** Mounts the sign-in controls in the top bar (only when the build has the Supabase values). */
  mountSignIn?: (el: HTMLElement) => void;
}

export interface App {
  editor: HTMLTextAreaElement;
  viewer: Viewer;
  run(): Promise<void>;
}

const DEFAULT_OPPONENT = 'rusher';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const c of children) e.append(c);
  return e;
}

/** The result in plain words, for the visitor's bot (side A) against the house bot (AC-11, AC-12). */
export function resultLines(replay: Replay): string[] {
  const r = replay.result;
  const lines: string[] = [];
  const opp = replay.b.name;
  if (r.winner === 'draw') {
    if (r.reason === 'cap') lines.push(`A draw at the tick cap (${r.ticks} ticks): equal value on both sides.`);
    else if (r.reason === 'forfeit') lines.push(`A draw: both bots forfeited on tick ${r.ticks} (${r.forfeitReason === 'memory' ? 'out of memory' : 'their whole time budget'}).`);
    else lines.push(`A draw: both bases fell on tick ${r.ticks}.`);
  }
  else {
    const who = r.winner === 'a' ? 'Your bot wins' : `${opp} wins`;
    if (r.reason === 'base') lines.push(`${who}: ${r.winner === 'a' ? `the ${opp}'s` : 'your'} base was destroyed on tick ${r.ticks}.`);
    else if (r.reason === 'cap') lines.push(`${who} on value at the tick cap (${r.ticks} ticks): ${r.value?.[0] ?? 0} to ${r.value?.[1] ?? 0}.`);
    else {
      const loser = r.forfeit === 'a' ? 'Your bot' : opp;
      lines.push(
        r.forfeitReason === 'memory'
          ? `${who}: ${loser} ran out of memory (${RULES.memoryLimitBytes / 1048576} MB) on tick ${r.ticks} and forfeits.`
          : `${who}: ${loser} used its whole time budget on ${RULES.overBudgetForfeitTicks} ticks and forfeits (tick ${r.ticks}).`,
      );
    }
  }
  if (r.overBudget[0] > 0) {
    const n = r.overBudget[0];
    lines.push(`Bot used its whole time budget on ${n} ${n === 1 ? 'tick' : 'ticks'}${n >= RULES.overBudgetForfeitTicks ? '' : `; at ${RULES.overBudgetForfeitTicks} it forfeits`}. ${n === 1 ? "That tick's" : "Those ticks'"} commands were not used.`);
  }
  if (r.errors[0] > 0) lines.push(`Your bot threw an error on ${r.errors[0]} ${r.errors[0] === 1 ? 'tick' : 'ticks'}; those ticks' commands were not used (see the bot console).`);
  return lines;
}

/** For a visitor's bot that forfeited for memory and mentions `async`: why, since an async function is never freed (R1.F1-2). */
export function memoryNote(replay: Replay, source: string): string | null {
  const r = replay.result;
  const mine = r.forfeit === 'a' || r.forfeit === 'both';
  return mine && r.forfeitReason === 'memory' && ASYNC_WORD.test(source) ? ASYNC_MEMORY : null;
}

/** What the editor shows for a bot that could not start, with its line (AC-13). */
export function loadErrorText(r: Extract<RunResult, { type: 'load-error' }>): string {
  const at = r.error.line ? `Line ${r.error.line}: ` : '';
  switch (r.status) {
    case 'fuel':
      return 'Your bot used its whole time budget while loading (its code outside onTick, and onStart).';
    case 'memory':
      return 'Your bot ran out of memory while loading.';
    default:
      return `${at}${r.error.message}`;
  }
}

export function mountApp(root: HTMLElement, deps: AppDeps): App {
  const signin = el('div', { id: 'signin', class: 'signin-slot', role: 'region', 'aria-label': 'Account' });
  const header = el('header', { class: 'top-bar' }, el('h1', {}, 'Bot Ladder'), el('hw-theme-toggle'), signin);

  const editor = el('textarea', { id: 'bot-source', class: 'code', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', rows: '24', 'aria-describedby': 'editor-error' });
  editor.value = STARTER_BOT;
  const editorError = el('p', { id: 'editor-error', class: 'editor-error', role: 'alert' });
  editorError.hidden = true;
  const opponent = el('select', { id: 'opponent' });
  for (const b of HOUSE_BOTS) {
    const o = el('option', { value: b.key }, `${b.name}: ${b.blurb}`);
    if (b.key === DEFAULT_OPPONENT) o.selected = true;
    opponent.append(o);
  }
  const map = el('select', { id: 'map' });
  for (const m of MAP_FILES) map.append(el('option', { value: m.id }, `${m.name} (${m.width} by ${m.height})`));
  const seed = el('input', { id: 'seed', type: 'number', min: '1', max: '999999', step: '1', value: '1', inputmode: 'numeric' });
  const runBtn = el('button', { id: 'run', type: 'button', class: 'primary' }, 'Run');
  const editorPane = el(
    'section',
    { class: 'pane editor-pane', 'aria-labelledby': 'editor-heading' },
    el('h2', { id: 'editor-heading' }, 'Your bot'),
    el('label', { for: 'bot-source' }, "Your bot's JavaScript: onTick(view, api) runs every tick"),
    editor,
    editorError,
    el(
      'div',
      { class: 'run-bar' },
      el('label', { for: 'opponent' }, 'Opponent'),
      opponent,
      el('label', { for: 'map' }, 'Map'),
      map,
      el('label', { for: 'seed' }, 'Seed'),
      seed,
      runBtn,
    ),
  );

  const viewerBox = el('div', { id: 'viewer' });
  const result = el('div', { id: 'result', class: 'result', role: 'status' });
  result.hidden = true;
  const consoleList = el('ol', { id: 'bot-console', class: 'console', 'aria-label': 'Bot console' });
  const consoleEmpty = el('p', { class: 'console-empty' }, 'Lines your bot logs with api.log, and errors it throws, appear here with their tick.');
  const viewerPane = el(
    'section',
    { class: 'pane viewer-pane', 'aria-labelledby': 'viewer-heading' },
    el('h2', { id: 'viewer-heading' }, 'Replay'),
    viewerBox,
    result,
    el('h3', {}, 'Bot console'),
    consoleEmpty,
    consoleList,
  );

  const main = el(
    'main',
    {},
    el('p', { class: 'promise' }, 'Write a bot for a tiny real-time strategy game, run it against a house bot in your browser and watch the replay. No sign-in needed.'),
    el('div', { class: 'layout' }, editorPane, viewerPane),
  );
  root.replaceChildren(header, main);

  let current: RunHandle | null = null;
  const viewer = new Viewer(viewerBox, {
    readToken: deps.readToken,
    raf: deps.raf,
    cancelRaf: deps.cancelRaf,
    onRunAgain: () => void run(),
    onCancel: () => current?.cancel(),
  });

  /** Your bot's log lines and errors, in tick order (a log line before an error of the same tick). */
  function showConsole(replay: Replay | null): void {
    consoleList.replaceChildren();
    const rows: [number, number, string, string][] = [];
    for (const [tick, side, text] of replay?.logs ?? []) if (side === 'a') rows.push([tick, 0, text, 'console-log']);
    for (const [tick, side, message, line] of replay?.errors ?? []) if (side === 'a') rows.push([tick, 1, `${message}${line ? ` (line ${line})` : ''}`, 'console-error']);
    rows.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    for (const [tick, , text, cls] of rows) consoleList.append(el('li', { class: cls }, `Tick ${tick}: ${text}`));
    if (replay?.logCut?.[0]) consoleList.append(el('li', { class: 'console-note' }, 'Log cut off'));
    consoleEmpty.hidden = rows.length > 0;
  }

  async function run(): Promise<void> {
    current?.cancel();
    editorError.hidden = true;
    editorError.textContent = '';
    editor.removeAttribute('aria-invalid');
    result.hidden = true;
    showConsole(null);
    viewer.setRunning();
    runBtn.disabled = true;
    const seedValue = Math.max(1, Math.min(999999, Math.trunc(Number(seed.value)) || 1));
    const req = { mapId: map.value, seed: seedValue, source: editor.value, opponent: opponent.value };
    const handle = deps.runMatch(req);
    current = handle;
    const r = await handle.done;
    if (current !== handle) return;
    current = null;
    runBtn.disabled = false;
    if (r.type === 'cancelled') {
      viewer.setEmpty('Match cancelled. Run a match to see it here');
      return;
    }
    if (r.type === 'failed') {
      viewer.setError(r.message);
      return;
    }
    if (r.type === 'load-error') {
      const text = loadErrorText(r);
      if (r.side === 'a') {
        editorError.textContent = text;
        editorError.hidden = false;
        editor.setAttribute('aria-invalid', 'true');
        viewer.setError('Your bot could not start, so no match was played. The reason is under the editor.');
      } else viewer.setError(`The house bot could not start: ${text}`);
      return;
    }
    const sim = resimulate(r.replay);
    if (!sim.ok) {
      viewer.setError(sim.reason === 'format' ? 'The replay could not be read.' : sim.message);
      return;
    }
    viewer.show(r.replay, sim.states);
    const note = memoryNote(r.replay, req.source);
    result.replaceChildren(...[...resultLines(r.replay), ...(note ? [note] : [])].map((t) => el('p', {}, t)));
    result.hidden = false;
    showConsole(r.replay);
  }

  runBtn.addEventListener('click', () => void run());
  if (deps.mountSignIn) deps.mountSignIn(signin);
  else signin.append(el('span', { class: 'signin-note' }, 'Sign-in is off in this preview.'));
  return { editor, viewer, run };
}
