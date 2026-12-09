// @vitest-environment jsdom
/**
 * AC-102 (the owner's directive of 2026-12-09): at least five sample bots in page code (src/ui/samples.ts), each
 * (a) commented, (b) a different plan, (c) run to the end against Idle and the Rusher on the page's practice runner and
 * default map with no forfeit, (d) opened from the home page's "Samples" list, asking first over unsaved text, and
 * (e) listed on /docs from the same list.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { API_FUNCTIONS } from '../src/core/api.ts';
import type { Replay } from '../src/core/replay.ts';
import { sha256 } from '../src/core/sha256.ts';
import { mountApp, OPEN_CONFIRM } from '../src/ui/app.ts';
import { INFO_FIELDS, VIEW_FIELDS } from '../src/ui/bot-io.ts';
import { mountDocsPage } from '../src/ui/docs.ts';
import { DRAFT_KEY, readDraft, type KeyStore } from '../src/ui/draft.ts';
import type { RunMatch } from '../src/ui/runner.ts';
import { SAMPLE_BOTS, sampleConfirm } from '../src/ui/samples.ts';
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
