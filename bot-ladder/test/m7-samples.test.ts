// @vitest-environment jsdom
/**
 * AC-102 (the owner's directive of 2026-12-09): at least five sample bots in page code (src/ui/samples.ts), each
 * (a) commented, (b) a different plan, (c) run to the end against Idle and the Rusher on the page's practice runner and
 * default map with no forfeit, (d) opened from the home page's "Samples" list, asking first over unsaved text, and
 * (e) listed on /docs from the same list.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { API_FUNCTIONS } from '../src/core/api.ts';
import { resimulate, type Replay } from '../src/core/replay.ts';
import { sha256 } from '../src/core/sha256.ts';
import type { BotStore } from '../src/lib/store.ts';
import { SIGN_IN_TO_SAVE, type Person } from '../src/ui/account.ts';
import { mountApp, OPEN_CONFIRM, type AccountDeps } from '../src/ui/app.ts';
import { INFO_FIELDS, VIEW_FIELDS } from '../src/ui/bot-io.ts';
import { mountDocsPage } from '../src/ui/docs.ts';
import { DRAFT_KEY, markPendingSave, PENDING_SAVE_KEY, readDraft, type KeyStore } from '../src/ui/draft.ts';
import type { RunMatch } from '../src/ui/runner.ts';
import { SAMPLE_BOTS, sampleConfirm, sampleOpened } from '../src/ui/samples.ts';
import { STARTER_BOT } from '../src/ui/starter.ts';
import { runRequest } from '../src/worker/run-match.ts';
import { factory } from './helpers.ts';

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return new Proxy({}, { get: (_t, k) => (k === 'canvas' ? this : () => {}), set: () => true });
  } as unknown as HTMLCanvasElement['getContext'];
});
afterEach(() => document.body.replaceChildren());

const API_CALL = /\bapi\.([A-Za-z_$][\w$]*)\s*\(/g;
const isComment = (line: string) => /^\s*\/\//.test(line);

/** The lines of a source that call the api, with whether each has a comment on it or on the line directly above. */
function apiCalls(source: string): { line: string; names: string[]; commented: boolean }[] {
  const lines = source.split('\n');
  const out: { line: string; names: string[]; commented: boolean }[] = [];
  lines.forEach((line, i) => {
    if (isComment(line)) return;
    const names = [...line.matchAll(API_CALL)].map((m) => m[1]);
    if (names.length === 0) return;
    out.push({ line, names, commented: /\/\/.+/.test(line.slice(line.search(API_CALL))) || (i > 0 && isComment(lines[i - 1])) });
  });
  return out;
}

/** The comment the source begins with: its first lines while each starts with `//`. */
function header(source: string): string[] {
  const lines = source.split('\n');
  const end = lines.findIndex((l) => !isComment(l));
  return lines.slice(0, end === -1 ? lines.length : end).map((l) => l.replace(/^\s*\/\/\s?/, ''));
}

describe('AC-102: the list', () => {
  it('has at least five samples, each with a key, a plan name and a one-line blurb, all different', () => {
    expect(SAMPLE_BOTS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(SAMPLE_BOTS.map((s) => s.key)).size).toBe(SAMPLE_BOTS.length);
    expect(new Set(SAMPLE_BOTS.map((s) => s.name.toLowerCase())).size).toBe(SAMPLE_BOTS.length);
    expect(new Set(SAMPLE_BOTS.map((s) => s.source)).size).toBe(SAMPLE_BOTS.length);
    for (const s of SAMPLE_BOTS) {
      expect(s.name.length, s.key).toBeGreaterThan(0);
      expect(s.name.length, `${s.key}: a short plan name`).toBeLessThanOrEqual(20);
      expect(s.blurb, s.key).not.toMatch(/\n/);
      expect(s.blurb.length, s.key).toBeGreaterThan(10);
    }
  });
});

describe('AC-102 (a): each sample is a complete, commented bot', () => {
  for (const s of SAMPLE_BOTS) {
    it(`${s.name}: onTick(view, api), a header that names the plan and says how it plays, and a comment for every api call`, () => {
      expect(s.source).toMatch(/^function onTick\(view, api\) \{$/m);
      const head = header(s.source);
      expect(head.length, 'the header comment has at least two lines').toBeGreaterThanOrEqual(2);
      expect(head[0].startsWith(`${s.name}:`), `the first line names the plan: ${head[0]}`).toBe(true);
      // A sentence on how it plays: words after the first line, ending with a full stop.
      expect(head.slice(1).join(' ')).toMatch(/\w+ \w+ .*\.$/);
      const calls = apiCalls(s.source);
      // Each sample gives orders: at least the miner's, the builder's and the trainer's.
      expect(calls.length, 'api calls counted').toBeGreaterThanOrEqual(5);
      const bare = calls.filter((c) => !c.commented).map((c) => c.line.trim());
      expect(bare, 'api calls with no comment on or directly above them').toEqual([]);
    });

    it(`${s.name}: uses only the documented api, view and info`, () => {
      const documented = new Set(API_FUNCTIONS.map((f) => f.name));
      const code = s.source.split('\n').filter((l) => !isComment(l)).join('\n');
      for (const [, name] of code.matchAll(API_CALL)) expect(documented.has(name), `api.${name}`).toBe(true);
      const viewNames = new Set(VIEW_FIELDS.map((f) => f.name));
      for (const [, name] of code.matchAll(/\bview\.(\w+)/g)) expect(viewNames.has(name), `view.${name}`).toBe(true);
      const infoNames = new Set(INFO_FIELDS.map((f) => f.name));
      for (const [, name] of code.matchAll(/\b(?:info|startInfo)\.(\w+)/g)) expect(infoNames.has(name), `info.${name}`).toBe(true);
      // No name of a file the visitor cannot open (the owner's directive of 2026-12-02, as for the starter).
      expect(s.source).not.toMatch(/\w+\.json/);
    });
  }

  it('the counting sees a missing comment: a bare api call is reported, a commented one is not', () => {
    const src = 'function onTick(view, api) {\n  // api.log: a line\n  api.log(1);\n  api.log(2);\n  api.log(3); // beside it\n}\n';
    expect(apiCalls(src).map((c) => c.commented)).toEqual([true, false, true]);
  });
});

/** The page's practice runner (the worker's runRequest) on the page's default map and seed (the first map, seed 1). */
async function practice(source: string, opponent: string): Promise<Replay> {
  await new Promise<void>((r) => setImmediate(r));
  const r = await runRequest(factory, { type: 'run', mapId: 'open-field', seed: 1, source, opponent, drops: true });
  if (r.type !== 'replay') throw new Error(`no replay: ${JSON.stringify(r)}`);
  return r.replay;
}

describe('AC-102 (b), (c): each sample plays Idle and the Rusher to the end, and no two play alike', () => {
  /** Every sample against Idle and against the Rusher: 2 matches a sample, at least 10. */
  const played = new Map<string, Replay>();
  beforeAll(async () => {
    for (const s of SAMPLE_BOTS) for (const opponent of ['idle', 'rusher']) played.set(`${s.key} ${opponent}`, await practice(s.source, opponent));
  }, 300_000);

  it('the page defaults are the ones played here: the first map and seed 1', () => {
    const root = document.createElement('div');
    document.body.append(root);
    mountApp(root, { runMatch: () => ({ done: new Promise(() => {}), cancel: () => {} }), readToken: () => '#888888', raf: () => 0, cancelRaf: () => {}, storage: null, location: { hash: '' } });
    expect((root.querySelector('#map') as HTMLSelectElement).value).toBe('open-field');
    expect((root.querySelector('#seed') as HTMLInputElement).value).toBe('1');
  });

  for (const s of SAMPLE_BOTS) {
    for (const opponent of ['idle', 'rusher']) {
      it(`${s.name} against ${opponent}: a result with no forfeit, ended by a base or the tick cap`, () => {
        const r = played.get(`${s.key} ${opponent}`)!.result;
        expect(r.forfeit, `${s.key} v ${opponent}`).toBeNull();
        expect(r.forfeitReason ?? null).toBeNull();
        expect(['base', 'cap']).toContain(r.reason);
        // Better than the criterion asks: no tick over the time budget and no error thrown, as an example should be.
        expect(r.overBudget[0]).toBe(0);
        expect(r.errors[0]).toBe(0);
        if (opponent === 'idle') expect(r.winner, 'every sample beats Idle').toBe('a');
      });
    }
  }

  it('against the Rusher, the replays are pairwise different: other commands and another final state', () => {
    expect(played.size).toBeGreaterThanOrEqual(10);
    const list = SAMPLE_BOTS.map((s): [string, Replay] => [s.key, played.get(`${s.key} rusher`)!]);
    // Side A's accepted commands, tick by tick.
    const sideA = (r: Replay) => JSON.stringify(r.ticks.filter(([, mine]) => mine.length > 0).map(([t, mine]) => [t, mine]));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [ka, a] = list[i];
        const [kb, b] = list[j];
        expect(sideA(a) === sideA(b), `${ka} and ${kb} give the same commands`).toBe(false);
        expect(a.result.finalStateHash === b.result.finalStateHash, `${ka} and ${kb} end in the same state`).toBe(false);
      }
    }
  });
});

function memStore(): KeyStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

const noRun: RunMatch = () => ({ done: new Promise(() => {}), cancel: () => {} });

function page(storage: KeyStore, answers: boolean[] = []) {
  const asked: string[] = [];
  const root = document.createElement('div');
  document.body.append(root);
  mountApp(root, {
    runMatch: noRun,
    readToken: () => '#888888',
    raf: () => 0,
    cancelRaf: () => {},
    storage,
    location: { hash: '' },
    confirm: (t) => {
      asked.push(t);
      return answers.shift() ?? true;
    },
  });
  const editor = root.querySelector('#bot-source') as HTMLTextAreaElement;
  const choose = (key: string) => (root.querySelector(`#samples button[data-sample="${key}"]`) as HTMLButtonElement).click();
  const typeText = (v: string) => {
    editor.value = v;
    editor.dispatchEvent(new Event('input'));
  };
  return { root, editor, asked, choose, typeText };
}

describe('AC-102 (d): the Samples list on the home page', () => {
  it('is a disclosure with a summary and one button per sample, named by its plan and described by its blurb', () => {
    const { root } = page(memStore());
    const details = root.querySelector('#home details#samples') as HTMLDetailsElement;
    expect(details).not.toBeNull();
    expect(details.querySelector('summary')!.textContent).toMatch(/^Samples/);
    // Above the editor, inside its pane.
    expect(details.closest('.editor-pane')).not.toBeNull();
    expect(details.compareDocumentPosition(root.querySelector('#bot-source')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const buttons = [...details.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual(SAMPLE_BOTS.map((s) => s.name));
    buttons.forEach((b, i) => {
      expect(b.type).toBe('button');
      expect(b.tabIndex).toBe(0);
      const blurb = root.querySelector(`#${b.getAttribute('aria-describedby')}`)!;
      expect(blurb.textContent).toBe(SAMPLE_BOTS[i].blurb);
      expect(b.closest('li')!.textContent).toBe(`${SAMPLE_BOTS[i].name} ${SAMPLE_BOTS[i].blurb}`);
    });
  });

  it('over the starter, a sample opens at once, asks nothing, and is the draft a reload brings back', () => {
    const storage = memStore();
    const p = page(storage);
    expect(p.editor.value).toBe(STARTER_BOT);
    p.choose(SAMPLE_BOTS[0].key);
    expect(p.asked).toEqual([]);
    expect(p.editor.value).toBe(SAMPLE_BOTS[0].source);
    expect(readDraft(storage)).toMatchObject({ source: SAMPLE_BOTS[0].source, bot: null, loaded: sha256(SAMPLE_BOTS[0].source) });
    document.body.replaceChildren();
    const again = page(storage);
    expect(again.editor.value).toBe(SAMPLE_BOTS[0].source);
    // Unchanged, it is not unsaved text: another sample opens at once too.
    again.choose(SAMPLE_BOTS[1].key);
    expect(again.asked).toEqual([]);
    expect(again.editor.value).toBe(SAMPLE_BOTS[1].source);
  });

  it('over unsaved text it asks first: Cancel leaves the editor, the kept draft and its saved mark as they were; OK opens it', () => {
    const storage = memStore();
    const p = page(storage, [false, true]);
    p.typeText('function onTick(view, api) { /* mine */ }');
    const before = storage.map.get(DRAFT_KEY);
    const s = SAMPLE_BOTS[2];
    p.choose(s.key);
    expect(p.asked).toEqual([sampleConfirm(s.name)]);
    expect(sampleConfirm(s.name)).toContain(s.name);
    expect(sampleConfirm(s.name)).not.toBe(OPEN_CONFIRM);
    expect(p.editor.value).toBe('function onTick(view, api) { /* mine */ }');
    expect(storage.map.get(DRAFT_KEY)).toBe(before);
    expect(readDraft(storage)!.loaded).toBe(sha256(STARTER_BOT));
    p.choose(s.key);
    expect(p.asked).toEqual([sampleConfirm(s.name), sampleConfirm(s.name)]);
    expect(p.editor.value).toBe(s.source);
    expect(readDraft(storage)).toMatchObject({ source: s.source, bot: null, loaded: sha256(s.source) });
  });

  it('a sample edited is unsaved text: choosing another asks', () => {
    const p = page(memStore(), [false]);
    p.choose(SAMPLE_BOTS[3].key);
    p.typeText(`${SAMPLE_BOTS[3].source}// mine now\n`);
    p.choose(SAMPLE_BOTS[4].key);
    expect(p.asked).toEqual([sampleConfirm(SAMPLE_BOTS[4].name)]);
    expect(p.editor.value).toBe(`${SAMPLE_BOTS[3].source}// mine now\n`);
  });

  it("over a saved bot's unchanged text it opens at once, as a new bot (Save then names it)", () => {
    const storage = memStore();
    const saved = 'function onTick(view, api) { /* saved */ }';
    storage.setItem(DRAFT_KEY, JSON.stringify({ source: saved, bot: { id: 'b1', name: 'Mine' }, name: 'Mine', owner: null, loaded: sha256(saved) }));
    const p = page(storage);
    expect(p.root.querySelector('#editing-note')!.textContent).toBe('Editing Mine: Save adds a version.');
    p.choose(SAMPLE_BOTS[1].key);
    expect(p.asked).toEqual([]);
    expect(p.editor.value).toBe(SAMPLE_BOTS[1].source);
    expect(p.root.querySelector('#editing-note')!.textContent).toBe('A new bot: Save names it and keeps version 1.');
    expect(readDraft(storage)).toMatchObject({ source: SAMPLE_BOTS[1].source, bot: null });
  });
});

describe('AC-102 (e): /docs lists every sample from the same list', () => {
  function docs(): HTMLElement {
    const root = document.createElement('div');
    document.body.append(root);
    mountDocsPage(root);
    return root;
  }

  it('each sample by plan name with its blurb, and none of their code', () => {
    const root = docs();
    const list = root.querySelector('#docs-samples')!;
    expect(list.querySelectorAll('dt').length).toBe(SAMPLE_BOTS.length);
    for (const s of SAMPLE_BOTS) {
      const dt = list.querySelector(`dt[data-sample="${s.key}"]`);
      expect(dt, `${s.name} is missing from /docs`).not.toBeNull();
      expect(dt!.textContent).toBe(s.name);
      expect(dt!.nextElementSibling!.textContent).toBe(`${s.blurb.charAt(0).toUpperCase()}${s.blurb.slice(1)}.`);
      // Not the code: no line of the source past its header is on the page.
      const codeLines = s.source.split('\n').filter((l) => l.trim().length > 20 && !isComment(l));
      for (const l of codeLines) expect(root.textContent, `${s.key}: ${l}`).not.toContain(l.trim());
      expect(root.textContent).not.toContain(header(s.source)[1]);
    }
    expect(root.querySelector('#docs-samples-heading')!.textContent).toBe('Sample bots');
    expect(root.querySelector('a[href="#/"]')).not.toBeNull();
  });
});

/** A sample's onStart and onTick, run as plain JavaScript in this process (for a view the matches rarely reach). */
function botOf(source: string): { onStart: (info: unknown) => void; onTick: (view: unknown, api: unknown) => void } {
  return new Function(`${source}\nreturn { onStart: onStart, onTick: onTick };`)();
}

/** An api that records every call as [name, ...args]. */
function recorder() {
  const calls: unknown[][] = [];
  const api = new Proxy({}, { get: (_t, name) => (...args: unknown[]) => void calls.push([name, ...args]) });
  return { api, calls };
}

const INFO = { side: 'a', map: { id: 'open-field', name: 'Open field', width: 32, height: 32, walls: Array.from({ length: 32 }, () => '.'.repeat(32)) }, start: { x: 4, y: 4 }, enemyStart: { x: 27, y: 27 }, rules: {} };
const BASE = { id: 1, type: 'base', x: 4, y: 4, hp: 500, done: true, progress: 0, training: null };
function viewWith(units: unknown[], extra: Record<string, unknown> = {}) {
  return { tick: 400, side: 'a', ore: 200, supply: { used: units.length, max: 40 }, units, buildings: [BASE], enemies: [], nodes: [{ id: 9, x: 8, y: 3, amount: 300, visible: true, seenAt: 400 }], ...extra };
}

describe('R7.F2-1: Guard post with no worker and no barracks', () => {
  it('throws nothing and trains a worker again, where it threw on every tick', () => {
    const b = botOf(SAMPLE_BOTS.find((s) => s.key === 'guard-post')!.source);
    b.onStart(INFO);
    const { api, calls } = recorder();
    expect(() => b.onTick(viewWith([]), api)).not.toThrow();
    expect(calls).toEqual([['train', 1, 'worker']]);
  });

  it('the nearest case: with a worker it still places the barracks first', () => {
    const b = botOf(SAMPLE_BOTS.find((s) => s.key === 'guard-post')!.source);
    b.onStart(INFO);
    const { api, calls } = recorder();
    b.onTick(viewWith([{ id: 5, type: 'worker', x: 5, y: 5, hp: 20, order: { type: 'mine', node: 9 }, carry: 0 }]), api);
    expect(calls[0]).toEqual(['build', 5, 'barracks', 7, 7]);
  });

  it('no sample throws on a view with a base and nothing else, with ore to spend', () => {
    for (const s of SAMPLE_BOTS) {
      const b = botOf(s.source);
      b.onStart(INFO);
      const { api } = recorder();
      expect(() => b.onTick(viewWith([]), api), s.key).not.toThrow();
      expect(() => b.onTick(viewWith([], { tick: 0, nodes: [] }), api), `${s.key} at tick 0 with no node`).not.toThrow();
    }
  });
});

describe("R7.F2-3: Brute push's console line counts only the brutes not yet sent", () => {
  const brute = (id: number, x: number, y: number, order: Record<string, unknown> = { type: 'idle' }) => ({ id, type: 'brute', x, y, hp: 120, order, carry: 0 });
  const barracks = { id: 2, type: 'barracks', x: 6, y: 7, hp: 250, done: true, progress: 120, training: null };

  it('the second wave says 0 at home while the first is out, and 1 with a brute still on its way to the rally point', () => {
    const b = botOf(SAMPLE_BOTS.find((s) => s.key === 'brute-push')!.source);
    b.onStart(INFO);
    // The rally point is 4 cells from the base toward the enemy: (8, 8).
    const first = recorder();
    b.onTick(viewWith([brute(11, 8, 8), brute(12, 8, 9), brute(13, 9, 8)], { buildings: [BASE, barracks], ore: 0 }), first.api);
    expect(first.calls.filter((c) => c[0] === 'log')).toEqual([['log', 'Three brutes set off; brutes still at home:', 0]]);
    const out = { type: 'attackMove', x: 27, y: 27 };
    const second = recorder();
    b.onTick(viewWith([brute(11, 15, 15, out), brute(12, 15, 16, out), brute(13, 16, 15, out), brute(14, 8, 8), brute(15, 8, 9), brute(16, 9, 8), brute(17, 5, 6)], { buildings: [BASE, barracks], ore: 0 }), second.api);
    // The old count (brutes.length - 3) said 4 here.
    expect(second.calls.filter((c) => c[0] === 'log')).toEqual([['log', 'Three brutes set off; brutes still at home:', 1]]);
  });
});

function tabStore(): KeyStore & { map: Map<string, string> } {
  return memStore();
}

/** The page with an account whose store records saves, signed out at first; `signIn` reports Ann. */
function accountPage(storage: KeyStore, answers: boolean[] = []) {
  let report: (p: Person | null) => void = () => {};
  const saved: string[] = [];
  const ok = <T>(value: T) => Promise.resolve({ ok: true as const, value });
  const store = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) => {
      if (k === 'userId') return 'ann';
      if (k === 'displayName') return () => ok('Ann');
      if (k === 'saveNewBot')
        return (name: string, source: string) => {
          saved.push(source);
          return ok({ bot: { id: 'b1', name }, version: { id: 'v1', version: 1, createdAt: '2026-12-09T12:00:00Z', sourceSha256: sha256(source) } });
        };
      if (k === 'touchVisit') return () => Promise.resolve();
      return () => ok([]);
    },
  }) as unknown as BotStore;
  const account: AccountDeps = {
    onPerson: (cb) => {
      report = cb;
      cb(null);
    },
    storeFor: () => store,
    signInWithGoogle: () => {},
    openEmailCode: () => {},
  };
  const asked: string[] = [];
  const root = document.createElement('div');
  document.body.append(root);
  mountApp(root, { runMatch: noRun, readToken: () => '#888888', raf: () => 0, cancelRaf: () => {}, storage, tabStorage: tabStore(), account, location: { hash: '' }, visible: () => true, confirm: (t) => (asked.push(t), answers.shift() ?? true) });
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const typeIn = (sel: string, v: string) => {
    const e = $<HTMLInputElement>(sel);
    e.value = v;
    e.dispatchEvent(new Event('input'));
  };
  const signIn = async () => {
    report({ id: 'ann', email: 'ann@example.org' });
    for (let i = 0; i < 10; i++) await new Promise<void>((r) => setTimeout(r, 0));
  };
  return { root, $, typeIn, saved, signIn, asked, choose: (key: string) => $<HTMLButtonElement>(`#samples button[data-sample="${key}"]`).click() };
}

describe('R7.F2-2: a sample ends a Save this tab pressed signed out', () => {
  const sample = SAMPLE_BOTS[1];

  it('unchanged: the mark and the sign-in line go, and the sign-in saves nothing', async () => {
    const storage = memStore();
    const p = accountPage(storage);
    p.typeIn('#bot-name', 'Mine');
    p.typeIn('#bot-source', 'function onTick(view, api) { /* X */ }');
    p.$<HTMLButtonElement>('#save').click();
    await vi.waitFor(() => expect(p.$('#save-area').textContent).toContain(SIGN_IN_TO_SAVE));
    expect(storage.map.has(PENDING_SAVE_KEY)).toBe(true);
    p.choose(sample.key);
    expect(p.asked).toEqual([sampleConfirm(sample.name)]);
    expect(p.$<HTMLTextAreaElement>('#bot-source').value).toBe(sample.source);
    expect(storage.map.has(PENDING_SAVE_KEY)).toBe(false);
    expect(p.$('#save-area').textContent).toBe('');
    await p.signIn();
    expect(p.saved).toEqual([]);
  });

  it('edited after it opened, with a name typed: the sign-in still saves nothing the visitor did not press Save for', async () => {
    const storage = memStore();
    const p = accountPage(storage);
    p.typeIn('#bot-name', 'Mine');
    p.typeIn('#bot-source', 'function onTick(view, api) { /* X */ }');
    p.$<HTMLButtonElement>('#save').click();
    await vi.waitFor(() => expect(storage.map.has(PENDING_SAVE_KEY)).toBe(true));
    p.choose(sample.key);
    p.typeIn('#bot-source', `${sample.source}// mine\n`);
    p.typeIn('#bot-name', 'Copied');
    await p.signIn();
    expect(p.saved).toEqual([]);
  });

  it('the nearest case: Cancel keeps the press, and the sign-in saves the text Save was pressed for', async () => {
    const storage = memStore();
    const p = accountPage(storage, [false]);
    p.typeIn('#bot-name', 'Mine');
    p.typeIn('#bot-source', 'function onTick(view, api) { /* X */ }');
    p.$<HTMLButtonElement>('#save').click();
    await vi.waitFor(() => expect(storage.map.has(PENDING_SAVE_KEY)).toBe(true));
    p.choose(sample.key);
    expect(storage.map.has(PENDING_SAVE_KEY)).toBe(true);
    expect(p.$('#save-area').textContent).toContain(SIGN_IN_TO_SAVE);
    await p.signIn();
    expect(p.saved).toEqual(['function onTick(view, api) { /* X */ }']);
  });

  it("another tab's press stays: a mark this tab did not write is left for that tab", () => {
    const storage = memStore();
    markPendingSave(storage, true, Date.now(), sha256('other tab text'));
    const before = storage.map.get(PENDING_SAVE_KEY);
    const p = accountPage(storage);
    p.choose(sample.key);
    expect(p.$<HTMLTextAreaElement>('#bot-source').value).toBe(sample.source);
    expect(storage.map.get(PENDING_SAVE_KEY)).toBe(before);
  });
});

describe('R7.F2-4: a sample clears the last error and says that it opened', () => {
  const failing: RunMatch = () => ({ done: Promise.resolve({ type: 'load-error', side: 'a', status: 'syntax', error: { message: 'SyntaxError: unexpected token', line: 1 } }), cancel: () => {} });

  function errorPage(answers: boolean[] = []) {
    const root = document.createElement('div');
    document.body.append(root);
    const app = mountApp(root, { runMatch: failing, readToken: () => '#888888', raf: () => 0, cancelRaf: () => {}, storage: memStore(), location: { hash: '' }, confirm: () => answers.shift() ?? true });
    const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
    return { app, $ };
  }

  it('the error line and aria-invalid go, the status line names the sample, and the editor has the focus', async () => {
    const { app, $ } = errorPage();
    const editor = $<HTMLTextAreaElement>('#bot-source');
    editor.value = 'function onTick(view, api) { ) }';
    editor.dispatchEvent(new Event('input'));
    await app.run();
    expect($('#editor-error').hidden).toBe(false);
    expect($('#editor-error').textContent).toBe('Line 1: SyntaxError: unexpected token');
    expect(editor.getAttribute('aria-invalid')).toBe('true');
    $<HTMLButtonElement>(`#samples button[data-sample="${SAMPLE_BOTS[0].key}"]`).click();
    expect(editor.value).toBe(SAMPLE_BOTS[0].source);
    expect($('#editor-error').hidden).toBe(true);
    expect($('#editor-error').textContent).toBe('');
    expect(editor.hasAttribute('aria-invalid')).toBe(false);
    expect($('#samples-status').getAttribute('role')).toBe('status');
    expect($('#samples-status').textContent).toBe(sampleOpened(SAMPLE_BOTS[0].name));
    expect(document.activeElement).toBe(editor);
  });

  it('the nearest case: Cancel keeps the error, says nothing and leaves the focus on the button', async () => {
    const { app, $ } = errorPage([false]);
    const editor = $<HTMLTextAreaElement>('#bot-source');
    editor.value = 'function onTick(view, api) { ) }';
    editor.dispatchEvent(new Event('input'));
    await app.run();
    const button = $<HTMLButtonElement>(`#samples button[data-sample="${SAMPLE_BOTS[2].key}"]`);
    button.focus();
    button.click();
    expect($('#editor-error').hidden).toBe(false);
    expect(editor.getAttribute('aria-invalid')).toBe('true');
    expect($('#samples-status').textContent).toBe('');
    expect(document.activeElement).toBe(button);
  });

  it('another way the text is replaced, Reset to starter, clears it too', async () => {
    const { app, $ } = errorPage([true]);
    const editor = $<HTMLTextAreaElement>('#bot-source');
    editor.value = 'function onTick(view, api) { ) }';
    editor.dispatchEvent(new Event('input'));
    await app.run();
    $<HTMLButtonElement>('#reset-starter').click();
    expect(editor.value).toBe(STARTER_BOT);
    expect($('#editor-error').hidden).toBe(true);
    expect(editor.hasAttribute('aria-invalid')).toBe(false);
  });
});

describe('CR-32: Scout and raid and Economy boom play the plan their header names (page runner, default map)', () => {
  const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const logsOf = (r: Replay) => (r.logs ?? []).filter(([, side]) => side === 'a').map(([, , line]) => line);

  it("Scout and raid's scout sees an enemy building against the Rusher, and the bot then knows the barracks", async () => {
    const replay = await practice(SAMPLE_BOTS.find((s) => s.key === 'scout-and-raid')!.source, 'rusher');
    const sim = resimulate(replay);
    if (!sim.ok) throw new Error('the replay did not re-simulate');
    // The first tick on which a worker of ours, away from home (more than 10 cells from our base), has an enemy
    // building within a worker's sight (rules.json: vision 5).
    let seen = -1;
    for (let t = 0; t <= replay.result.ticks && seen < 0; t++) {
      const st = sim.states.at(t);
      const base = st.entities.find((e) => e.side === 0 && e.type === 'base');
      if (!base) break;
      const away = st.entities.filter((e) => e.side === 0 && e.type === 'worker' && cheb(e, base) > 10);
      if (away.some((w) => st.entities.some((e) => e.side === 1 && (e.type === 'base' || e.type === 'barracks') && cheb(e, w) <= 5))) seen = t;
    }
    expect(seen, 'a tick on which the scout sees an enemy building').toBeGreaterThanOrEqual(300);
    const report = logsOf(replay).find((l) => l.startsWith('Scout at the lookout'));
    expect(report).toMatch(/knows [1-9]\d* enemy buildings, [1-9]\d* of them barracks$/);
  }, 60_000);

  it("Economy boom's wave against Idle is at least 6 units", async () => {
    const replay = await practice(SAMPLE_BOTS.find((s) => s.key === 'economy-boom')!.source, 'idle');
    const wave = logsOf(replay).map((l) => /^Wave of (\d+) units on tick (\d+)$/.exec(l)).find((m) => m);
    expect(wave, 'the wave went').toBeTruthy();
    expect(Number(wave![1])).toBeGreaterThanOrEqual(6);
    expect(replay.result.winner).toBe('a');
  }, 60_000);

  it('the two headers say what the bots do now: a lookout within sight of the start, and a worker that looks for ore', () => {
    const scout = header(SAMPLE_BOTS.find((s) => s.key === 'scout-and-raid')!.source).join(' ');
    expect(scout).toContain("4 cells from the enemy's start, inside a worker's sight of 5 cells");
    const boom = header(SAMPLE_BOTS.find((s) => s.key === 'economy-boom')!.source).join(' ');
    expect(boom).toContain('one worker walks out across the map to find more nodes');
  });
});

describe('m7 fix 4: the diff check of 0c0ff7c (R7.F3-1 to R7.F3-4) and Manager\'s minors (i) and (ii)', () => {
  const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const source = (key: string) => SAMPLE_BOTS.find((s) => s.key === key)!.source;
  const worker = (id: number, x: number, y: number, order: Record<string, unknown> = { type: 'mine', node: 9 }) => ({ id, type: 'worker', x, y, hp: 20, order, carry: 0 });
  /** Ten mining workers, away from the barracks spots; the last one, id 19, is the one the boom sends to look for ore. */
  const ten = (explorerOrder?: Record<string, unknown>) => Array.from({ length: 10 }, (_, i) => worker(10 + i, 10 + (i % 3), 10 + Math.floor(i / 3), i === 9 && explorerOrder ? explorerOrder : { type: 'mine', node: 9 }));

  it('R7.F3-1: the header says a second trip comes only before the raid, and on the default map against Idle there is one trip', async () => {
    const head = header(source('scout-and-raid')).join(' ');
    expect(head).toContain('it goes again 500 ticks later only while no barracks is known and the raid has not begun');
    expect(head).not.toContain('goes again every 500 ticks until a barracks is found');
    expect(source('scout-and-raid')).toMatch(/so once five marines have set off there is no other trip/);
    // R7.F4-3: the comment beside the console line gives both conditions too.
    expect(source('scout-and-raid')).toContain('may go again 500\n      // ticks later, if no barracks was found and the raid has not begun.');
    expect(source('scout-and-raid')).not.toContain('goes again later\n      // if no barracks was found.');
    const replay = await practice(source('scout-and-raid'), 'idle');
    const trips = (replay.logs ?? []).filter(([, side, line]) => side === 'a' && line.startsWith('Scout at the lookout'));
    // Idle has no barracks to find, and the raid has begun before a second trip is due.
    expect(trips.length).toBe(1);
    expect(trips[0][2]).toMatch(/0 of them barracks$/);
  }, 60_000);

  it('R7.F3-2: the barracks goes to a worker other than the explorer, and the explorer keeps walking', () => {
    const b = botOf(source('economy-boom'));
    b.onStart(INFO);
    const { api, calls } = recorder();
    // 300 ore known (under 600), 200 in the bank, ten workers: an explorer is sent, and a barracks is placed.
    b.onTick(viewWith(ten(), { nodes: [{ id: 9, x: 8, y: 3, amount: 300, visible: true, seenAt: 400 }], supply: { used: 10, max: 40 } }), api);
    const move = calls.find((c) => c[0] === 'move');
    const build = calls.find((c) => c[0] === 'build');
    expect(move?.[1]).toBe(19);
    expect(build, 'a barracks is placed').toBeTruthy();
    expect(build![1]).not.toBe(19);
    // The next tick, the explorer on its way: no order of the build's for it, and it is not sent again.
    const next = recorder();
    b.onTick(viewWith(ten({ type: 'move', x: move![2], y: move![3] }), { tick: 401, ore: 50, nodes: [{ id: 9, x: 8, y: 3, amount: 300, visible: true, seenAt: 401 }], supply: { used: 10, max: 40 } }), next.api);
    expect(next.calls.filter((c) => c[1] === 19)).toEqual([]);
  });

  it('R7.F3-3: the comment says what the scout sees, and it turns home at most 5 cells from the start, the start in sight', async () => {
    const src = source('scout-and-raid');
    expect(src).toContain("so at most 5 cells from the start: it sees the enemy's base and the cells on our side of it");
    expect(src).not.toContain("and what\n// stands around it");
    const replay = await practice(src, 'rusher');
    // Scout and raid sends `move` only to its scout.
    const scoutId = replay.ticks.flatMap(([, mine]) => mine).find((c) => c[0] === 'move')![1] as number;
    const line = (replay.logs ?? []).find(([, side, l]) => side === 'a' && l.startsWith('Scout at the lookout'))!;
    const sim = resimulate(replay);
    if (!sim.ok) throw new Error('the replay did not re-simulate');
    const st = sim.states.at(line[0]);
    const scout = st.entities.find((e) => e.id === scoutId)!;
    const start = st.entities.find((e) => e.side === 1 && e.type === 'base')!;
    expect(cheb(scout, start)).toBeLessThanOrEqual(5);
  }, 60_000);

  it('R7.F4-4: resuming an unfinished barracks goes to a worker other than the explorer, even when it is first', () => {
    const b = botOf(source('economy-boom'));
    b.onStart(INFO);
    const site = { id: 3, type: 'barracks', x: 7, y: 5, hp: 250, done: false, progress: 30, training: null };
    const low = (tick: number) => ({ tick, ore: 0, nodes: [{ id: 9, x: 8, y: 3, amount: 300, visible: true, seenAt: tick }], supply: { used: 10, max: 40 } });
    // Tick 400: worker 19 is sent to walk (last in the list), and a worker resumes the site.
    const first = recorder();
    b.onTick(viewWith(ten(), { ...low(400), buildings: [BASE, site] }), first.api);
    expect(first.calls.find((c) => c[0] === 'move')?.[1]).toBe(19);
    // Tick 401: the explorer now first in the list, walking; no worker has a build order (the builder was killed).
    const walking = worker(19, 12, 12, { type: 'move', x: 1, y: 1 });
    const units = [walking, ...ten().slice(0, 9).filter((w) => w.id !== 10)];
    const next = recorder();
    b.onTick(viewWith(units, { ...low(401), buildings: [BASE, site] }), next.api);
    const resume = next.calls.find((c) => c[0] === 'build');
    expect(resume, 'the site is resumed').toEqual(['build', 11, 'barracks', 7, 5]);
    expect(next.calls.filter((c) => c[1] === 19)).toEqual([]);
  });

  it('R7.F3-4: after an explorer is killed, the next one waits 300 ticks', () => {
    const b = botOf(source('economy-boom'));
    b.onStart(INFO);
    const lowOre = (tick: number) => ({ tick, ore: 0, nodes: [{ id: 9, x: 8, y: 3, amount: 300, visible: true, seenAt: tick }], supply: { used: 10, max: 40 } });
    const movesAt = (tick: number, units: unknown[]) => {
      const r = recorder();
      b.onTick(viewWith(units, lowOre(tick)), r.api);
      return r.calls.filter((c) => c[0] === 'move').map((c) => c[1]);
    };
    expect(movesAt(400, ten())).toEqual([19]);
    // Worker 19 is gone (killed): nine left.
    const nine = ten().slice(0, 9);
    expect(movesAt(401, nine)).toEqual([]);
    expect(movesAt(700, nine)).toEqual([]);
    expect(movesAt(701, nine)).toEqual([18]);
  });

  it("Manager's (i): a sample opens with the caret and the scroll at its start, so its header shows", () => {
    const p = page(memStore());
    p.choose(SAMPLE_BOTS[2].key);
    expect(p.editor.value).toBe(SAMPLE_BOTS[2].source);
    expect([p.editor.selectionStart, p.editor.selectionEnd, p.editor.scrollTop]).toEqual([0, 0, 0]);
    expect(document.activeElement).toBe(p.editor);
  });

  it("Manager's (ii): the status line goes at the next edit, and when other text is put in (Reset)", () => {
    const p = page(memStore(), [true]);
    const status = () => p.root.querySelector('#samples-status')!.textContent;
    p.choose(SAMPLE_BOTS[0].key);
    expect(status()).toBe(sampleOpened(SAMPLE_BOTS[0].name));
    const line = p.root.querySelector('#samples-status') as HTMLElement;
    expect(line.style.minHeight).toBe('');
    p.typeText(`${SAMPLE_BOTS[0].source}// mine\n`);
    expect(status()).toBe('');
    // R7.F4-2: the emptied line keeps the height its text had (jsdom lays nothing out, so 0px here; the Playwright
    // step measures it).
    expect(line.style.minHeight).toBe('0px');
    // The nearest case: opening another sample says so again, at the line's own height.
    p.choose(SAMPLE_BOTS[1].key);
    expect(status()).toBe(sampleOpened(SAMPLE_BOTS[1].name));
    expect(line.style.minHeight).toBe('');
    (p.root.querySelector('#reset-starter') as HTMLButtonElement).click();
    expect(p.editor.value).toBe(STARTER_BOT);
    expect(status()).toBe('');
  });
});
