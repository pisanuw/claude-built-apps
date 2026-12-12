// @vitest-environment jsdom
/**
 * Milestone 5a on the page, under jsdom, with the in-memory repository behind a fake account: Save with its name
 * and the sign-in path from signed out, the waiting save (AC-55); "My models" (AC-56); Save's target through edits
 * and Save as new (AC-57); a change of person (AC-58); export and "Delete all my data" (AC-64); the visit (AC-66);
 * and the per-person drafts (AC-29, D-29) with History.update on a first Save (S3-2). Google's real round trip and
 * the Supabase requests are the Playwright steps' (e2e/m5-account.spec.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseLayerText, serializeLayerText } from '../src/core/layer-text';
import type { Model } from '../src/core/model';
import { brickText, tileGreedy, type Brick } from '../src/core/tiling';
import { BLOCKED_SENTENCE, LIMIT_SENTENCE, MemoryModels, type ModelFields } from '../src/lib/models';
import { sampleNamed } from '../src/samples';
import { mountApp, MY_MODELS, nameAllowed, NOT_NOW, SAVE, SAVE_AS_NEW, START_OVER, START_OVER_YES, UNDO, REDO, type AppOptions } from '../src/ui/app';
import { DraftStore, DRAFT_KEY } from '../src/ui/draft';
import { DELETE_ALL, EXPORT, EXPORT_FILE, SETTINGS_NOTE, SHARE_SENTENCE } from '../src/ui/models-view';
import { RETURN_MS, WAITING_KEY } from '../src/ui/return-route';
import { openedText, savedNamedText, STATES } from '../src/ui/states';
import { ANN, BOB, fakeAccount, fakeCtx, FakeWorker, memoryStorage, settle } from './m5-fakes';

const modelOf = (name: string) => (parseLayerText(sampleNamed(name)!.text) as { ok: true; model: Model }).model;
const buttons = (scope: ParentNode = document) => [...scope.querySelectorAll('button')];
const button = (name: string, scope: ParentNode = document) => buttons(scope).find((b) => b.textContent === name && !b.closest('[hidden]')) as HTMLButtonElement;
const sampleButton = (name: string) => [...document.querySelectorAll('.samples button')].find((b) => b.textContent === name) as HTMLButtonElement;
const text = (sel: string) => document.querySelector(sel)?.textContent ?? '';
const textBox = () => document.getElementById('layer-text') as HTMLTextAreaElement;
const nameBox = () => document.getElementById('save-name') as HTMLInputElement;
const prompt = () => document.querySelector('.save-prompt') as HTMLFormElement;
const type = (value: string) => {
  textBox().value = value;
  textBox().dispatchEvent(new Event('input', { bubbles: true }));
};
const submitName = (name?: string) => {
  if (name !== undefined) nameBox().value = name;
  prompt().dispatchEvent(new Event('submit', { cancelable: true }));
};
const row = (name: string) => [...document.querySelectorAll('.model-row')].find((li) => li.querySelector('.model-name')?.textContent === name) as HTMLElement;
const rowButton = (name: string, label: string) => buttons(row(name)).find((b) => b.textContent === label) as HTMLButtonElement;

let root: HTMLElement;
let storage: ReturnType<typeof memoryStorage>;
let tab: ReturnType<typeof memoryStorage>;
let downloads: { file: string; text: string }[];
let workers: FakeWorker[];
let hold: boolean;
let clock: number;

function mount(acc: ReturnType<typeof fakeAccount>, opts: AppOptions = {}) {
  return mountApp(root, {
    download: (f, _t, s) => downloads.push({ file: f, text: s }),
    yieldToPage: () => Promise.resolve(),
    drafts: new DraftStore(() => storage, () => (clock += 1)),
    reducedMotion: () => true,
    track: () => undefined,
    createWorker: () => {
      const w = new FakeWorker(hold);
      workers.push(w);
      return w;
    },
    loadTurnView: () => new Promise(() => undefined),
    copyText: async () => undefined,
    account: acc.deps,
    tabStorage: tab,
    now: () => clock,
    ...opts,
  });
}

async function go(hash: string): Promise<void> {
  window.location.hash = hash;
  await settle();
}

/** A tiling of Tower with a window that is not the greedy one: its first two bricks of layer 0 split differently. */
function notGreedy(m: Model): Brick[] {
  const greedy = tileGreedy(m);
  const i = greedy.findIndex((b) => b.w * b.d >= 2);
  const b = greedy[i];
  const halves: Brick[] = b.w >= 2 ? [{ ...b, w: 1 }, { ...b, x: b.x + 1, w: b.w - 1 }] : [{ ...b, d: 1 }, { ...b, y: b.y + 1, d: b.d - 1 }];
  const out = [...greedy.slice(0, i), ...halves, ...greedy.slice(i + 1)];
  // A 1 x n brick split in two leaves a 1 x (n - 1) brick, which must be a kind: n of 2, 3, 4 and 8 all are or make one.
  return out;
}

async function saveRow(acc: ReturnType<typeof fakeAccount>, person: string, f: Partial<ModelFields> & { sample?: string } = {}) {
  const s = sampleNamed(f.sample ?? 'Arch')!;
  const m = modelOf(s.name);
  return acc.mem.forPerson(person).create({
    name: f.name ?? s.name,
    source: 'sample',
    voxels: f.voxels ?? s.text,
    bricks: f.bricks ?? brickText(tileGreedy(m)),
    settings: f.settings ?? {},
    metrics: f.metrics ?? { bricks: tileGreedy(m).length, verdict: 'Holds together' },
  });
}

beforeEach(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
  storage = memoryStorage();
  tab = memoryStorage();
  downloads = [];
  workers = [];
  hold = false;
  clock = Date.parse('2026-12-12T09:00:00Z');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return fakeCtx(this) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  Element.prototype.scrollIntoView = () => undefined;
  window.location.hash = '';
  await settle();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('AC-55: Save, signed in', () => {
  it('asks for a name (the sample\'s by default), saves the model with its tiling as shown, and says "Saved"', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    const shown = app.page().bricks!;
    button(SAVE).click();
    expect(prompt().hidden).toBe(false);
    expect(nameBox().value).toBe('Arch');
    expect(document.activeElement).toBe(nameBox());
    submitName('My arch');
    expect(text('#save-status')).toBe(STATES.save.loading);
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe(STATES.save.done);
    expect(prompt().hidden).toBe(true);
    const rows = acc.rowsOf(ANN.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'My arch', source: 'sample', voxels: serializeLayerText(modelOf('Arch')), bricks: brickText(shown), settings: {} });
    expect(rows[0].metrics).toEqual({ bricks: 10, pieces: 1, floating: 0, hung: 0, weak: 0, stackedSeams: rows[0].metrics.stackedSeams, verdict: 'Holds together' });
    expect(app.page()).toMatchObject({ row: rows[0].id, owner: ANN.id, name: 'My arch' });
    expect(button(SAVE_AS_NEW)).toBeTruthy();
  });

  it('a model typed from nothing is named "Model" by default; a model without bricks saves with empty bricks', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    type('layer 0\n11\n');
    button(SAVE).click();
    expect(nameBox().value).toBe('Model');
    submitName();
    await app.saved();
    expect(acc.rowsOf(ANN.id)[0]).toMatchObject({ name: 'Model', source: 'drawn', bricks: '', metrics: {}, settings: {} });
  });

  it('refuses a name it cannot keep (empty, over 60, a tab) with words, and saves nothing; "Not now" closes the prompt', async () => {
    const acc = fakeAccount();
    mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    button(SAVE).click();
    for (const bad of ['   ', 'x'.repeat(61), 'a\tb']) {
      submitName(bad);
      expect(text('#save-status')).toBe(STATES.save.badName);
    }
    expect(acc.calls.filter((c) => c.call === 'create')).toHaveLength(0);
    button(NOT_NOW).click();
    expect(prompt().hidden).toBe(true);
    expect(nameAllowed('x'.repeat(60))).toBe(true);
  });

  it('a failed save says so and keeps the model; Save works again after', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    acc.fail.add('create');
    button(SAVE).click();
    submitName();
    await app.saved();
    expect(text('#save-status')).toBe(STATES.save.error);
    expect(app.page().bricks).toHaveLength(10);
    expect(app.page().row).toBeNull();
    acc.fail.clear();
    submitName();
    await app.saved();
    expect(acc.rowsOf(ANN.id)).toHaveLength(1);
  });
});

describe('AC-55: Save, signed out, and the waiting save', () => {
  it('says "Sign in to save this model.", opens the sign-in panel and offers Google, and keeps the waiting save with its time', () => {
    const acc = fakeAccount();
    mount(acc);
    acc.set(null);
    sampleButton('Arch').click();
    button(SAVE).click();
    expect(text('#save-status')).toBe(STATES.save.signIn);
    expect(acc.signIns.email).toBe(1);
    expect(tab.getItem(WAITING_KEY)).toBe(String(clock));
    const google = document.querySelector<HTMLButtonElement>('.save-signin .hw-signin-google')!;
    expect(google.closest('[hidden]')).toBeNull();
    google.click();
    expect(acc.signIns.google).toBe(1);
    expect(acc.calls).toEqual([]);
  });

  it('the first sign-in within 10 minutes asks for the name; the save stores the layout shown; the mark is used once', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(null);
    sampleButton('Arch').click();
    button(SAVE).click();
    clock += RETURN_MS - 1000;
    acc.set(ANN);
    expect(prompt().hidden).toBe(false);
    expect(nameBox().value).toBe('Arch');
    expect(tab.getItem(WAITING_KEY)).toBeNull();
    submitName();
    await app.saved();
    expect(acc.rowsOf(ANN.id)[0].bricks).toBe(brickText(app.page().bricks!));
  });

  it('after 10 minutes the sign-in does not ask; a sign-out, Start over and a new model clear the waiting save', async () => {
    for (const clearIt of ['age', 'start over', 'new model'] as const) {
      document.body.innerHTML = '<div id="app"></div>';
      root = document.getElementById('app')!;
      tab = memoryStorage();
      const acc = fakeAccount();
      mount(acc);
      acc.set(null);
      sampleButton('Arch').click();
      button(SAVE).click();
      if (clearIt === 'age') clock += RETURN_MS;
      if (clearIt === 'start over') {
        button(START_OVER).click();
        button(START_OVER_YES).click();
        sampleButton('Arch').click();
      }
      if (clearIt === 'new model') sampleButton('Pyramid').click();
      if (clearIt !== 'age') expect(tab.getItem(WAITING_KEY), clearIt).toBeNull();
      acc.set(ANN);
      expect(prompt().hidden, clearIt).toBe(true);
    }
    // A sign-out clears it: A signs out after pressing Save signed out in another way is not possible, so the mark
    // is set, then a person signs in and out before it is used.
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    tab = memoryStorage();
    tab.setItem(WAITING_KEY, String(clock));
    const acc = fakeAccount();
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: sampleNamed('Arch')!.text, bricks: null, settings: {}, name: 'Arch', source: 'sample', sampleId: null, at: 1 }));
    mount(acc);
    acc.set(BOB);
    button(NOT_NOW).click();
    acc.set(null);
    acc.set(ANN);
    expect(prompt().hidden).toBe(true);
  });

  it('across a reload (Google\'s round trip): the draft brings back the improved layout and its settings, and the waiting save asks once', async () => {
    const acc = fakeAccount();
    const tower = modelOf('Tower with a window');
    const improved = notGreedy(tower);
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: serializeLayerText(tower), bricks: brickText(improved), settings: { seed: 3, effort: 'normal', engine: 1 }, name: 'Tower with a window', source: 'sample', sampleId: null, at: 1 }));
    tab.setItem(WAITING_KEY, String(clock - 60_000));
    const app = mount(acc);
    expect(tab.getItem(WAITING_KEY)).toBeNull();
    acc.set(ANN);
    expect(prompt().hidden).toBe(false);
    submitName();
    await app.saved();
    const saved = acc.rowsOf(ANN.id)[0];
    expect(saved.bricks).toBe(brickText(improved));
    expect(saved.bricks).not.toBe(brickText(tileGreedy(tower)));
    expect(saved.settings).toEqual({ seed: 3, effort: 'normal', engine: 1 });
  });

  it('a waiting save older than 10 minutes at the reload is dropped', () => {
    const acc = fakeAccount();
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: sampleNamed('Arch')!.text, bricks: null, settings: {}, name: 'Arch', source: 'sample', sampleId: null, at: 1 }));
    tab.setItem(WAITING_KEY, String(clock - RETURN_MS));
    mount(acc);
    acc.set(ANN);
    expect(prompt().hidden).toBe(true);
  });
});

describe('AC-56: My models', () => {
  it('lists the models (name, how made, saved time, bricks, verdict) with Open, Rename, Delete and Share; states in words', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Castle' });
    mount(acc);
    acc.set(ANN);
    const release = acc.hold('list');
    await go('#/models');
    expect(text('#models-status')).toBe(STATES.models.loading);
    expect((document.getElementById('models') as HTMLElement).hidden).toBe(false);
    expect((document.querySelector('.workspace') as HTMLElement).hidden).toBe(true);
    release();
    await settle();
    expect(text('#models-status')).toBe('');
    expect(row('Castle').querySelector('.model-facts')!.textContent).toMatch(/^Sample · saved .+ · 10 bricks · Holds together$/);
    for (const b of ['Open', 'Rename', 'Delete', 'Share']) expect(rowButton('Castle', b), b).toBeTruthy();
  });

  it('with none: "No saved models yet. Make one and press Save."; on an error, the sentence and "Try again"', async () => {
    const acc = fakeAccount();
    mount(acc);
    acc.set(ANN);
    await go('#/models');
    expect(text('#models-status')).toBe(STATES.models.empty);
    await go('#/');
    acc.fail.add('list');
    await go('#/models');
    expect(text('#models-status')).toBe(STATES.models.error);
    acc.fail.clear();
    await saveRow(acc, ANN.id, { name: 'Castle' });
    button('Try again').click();
    await settle();
    expect(row('Castle')).toBeTruthy();
  });

  it('signed out, the page asks for a sign-in instead of a list', async () => {
    const acc = fakeAccount();
    mount(acc);
    acc.set(null);
    await go('#/models');
    expect(text('#models-status')).toBe(STATES.models.signedOut);
    expect((document.getElementById('my-models-link') as HTMLElement).hidden).toBe(true);
    acc.set(ANN);
    expect((document.getElementById('my-models-link') as HTMLElement).hidden).toBe(false);
    expect(document.getElementById('my-models-link')!.textContent).toBe(MY_MODELS);
  });

  it('"Open" loads the saved tiling, not a new one, and goes to the workspace; "Make bricks" starts again from the voxels', async () => {
    const acc = fakeAccount();
    const tower = modelOf('Tower with a window');
    const layout = notGreedy(tower);
    const saved = await saveRow(acc, ANN.id, { sample: 'Tower with a window', name: 'My tower', bricks: brickText(layout), settings: { seed: 2, effort: 'quick', engine: 1 } });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    await settle();
    rowButton('My tower', 'Open').click();
    await settle();
    expect(window.location.hash).toBe('#/');
    expect((document.querySelector('.workspace') as HTMLElement).hidden).toBe(false);
    expect(brickText(app.page().bricks!)).toBe(brickText(layout));
    expect(app.page()).toMatchObject({ row: saved.id, owner: ANN.id, name: 'My tower', settings: { seed: 2, effort: 'quick', engine: 1 } });
    expect(text('#results-status')).toBe(openedText('My tower', layout.length, String, 'Holds, with notes').replace(String(layout.length), String(layout.length)));
    button('Make bricks').click();
    await settle();
    expect(brickText(app.page().bricks!)).toBe(brickText(tileGreedy(tower)));
    expect(app.page().settings).toEqual({});
  });

  it('"Open" checks the bricks against the voxels: bad bricks open the model without them and say so; bad voxels do not open', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Broken bricks', bricks: '0,0,0,9,9,1' });
    await saveRow(acc, ANN.id, { name: 'Broken voxels', voxels: 'layer 0\nzz\n', bricks: '' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Broken voxels', 'Open').click();
    await settle();
    expect(row('Broken voxels').querySelector('.row-status')!.textContent).toBe(STATES.modelAction.unreadable);
    expect(app.page().model).toBeNull();
    rowButton('Broken bricks', 'Open').click();
    await settle();
    expect(app.page().model).not.toBeNull();
    expect(app.page().bricks).toBeNull();
    expect(text('#results-status')).toBe(STATES.kept.error);
  });

  it('Rename, Delete after a confirmation, Share and Stop sharing; each failure has its words and leaves the list as it was', async () => {
    const acc = fakeAccount();
    const castle = await saveRow(acc, ANN.id, { name: 'Castle' });
    mount(acc);
    acc.set(ANN);
    await go('#/models');
    // Share: the link, the sentence, "Copy link".
    rowButton('Castle', 'Share').click();
    expect(row('Castle').querySelector('.row-status')!.textContent).toBe(STATES.modelAction.loading);
    await settle();
    const code = acc.mem.shares.get(castle.id)!;
    expect((row('Castle').querySelector('.share-link') as HTMLInputElement).value).toBe(`${window.location.origin}/#/s/${code}`);
    expect(row('Castle').querySelector('.share-sentence')!.textContent).toBe(SHARE_SENTENCE);
    expect(rowButton('Castle', 'Copy link')).toBeTruthy();
    // Stop sharing.
    rowButton('Castle', 'Stop sharing').click();
    await settle();
    expect(acc.mem.shares.has(castle.id)).toBe(false);
    expect(row('Castle').querySelector('.share-link')).toBeNull();
    // Rename.
    rowButton('Castle', 'Rename').click();
    (row('Castle').querySelector('.rename-field') as HTMLInputElement).value = 'Keep';
    row('Castle').querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(row('Keep')).toBeTruthy();
    // Delete asks first; "Keep it" keeps it.
    rowButton('Keep', 'Delete').click();
    buttons(row('Keep')).find((b) => b.textContent === 'Keep it')!.click();
    expect(acc.rowsOf(ANN.id)).toHaveLength(1);
    // Failures.
    for (const [call, label, words] of [
      ['share', 'Share', STATES.modelAction.share],
      ['update', 'Rename', STATES.modelAction.rename],
      ['remove', 'Delete', STATES.modelAction.delete],
    ] as const) {
      acc.fail.add(call);
      rowButton('Keep', label).click();
      if (label === 'Rename') row('Keep').querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      if (label === 'Delete') buttons(row('Keep')).find((b) => b.textContent === 'Yes, delete')!.click();
      await settle();
      expect(row('Keep').querySelector('.row-status')!.textContent, call).toBe(words);
      expect(acc.rowsOf(ANN.id), call).toHaveLength(1);
      acc.fail.clear();
    }
    await acc.mem.forPerson(ANN.id).share(castle.id);
    rowButton('Keep', 'Share').click();
    await settle();
    acc.fail.add('unshare');
    rowButton('Keep', 'Stop sharing').click();
    await settle();
    expect(row('Keep').querySelector('.row-status')!.textContent).toBe(STATES.modelAction.unshare);
    acc.fail.clear();
    // Delete for real.
    rowButton('Keep', 'Delete').click();
    buttons(row('Keep')).find((b) => b.textContent === 'Yes, delete')!.click();
    await settle();
    expect(acc.rowsOf(ANN.id)).toHaveLength(0);
    expect(text('#models-status')).toBe(STATES.models.empty);
  });

  it('a person whose sharing is switched off reads "Sharing is switched off for your account."', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Castle' });
    acc.mem.block(ANN.id);
    mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Castle', 'Share').click();
    await settle();
    expect(row('Castle').querySelector('.row-status')!.textContent).toBe(BLOCKED_SENTENCE);
  });

  it("renaming or deleting the model that is open changes the open model's name or forgets its row", async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Castle' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Castle', 'Open').click();
    await settle();
    await go('#/models');
    rowButton('Castle', 'Rename').click();
    (row('Castle').querySelector('.rename-field') as HTMLInputElement).value = 'Fort';
    row('Castle').querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(app.page().name).toBe('Fort');
    rowButton('Fort', 'Delete').click();
    buttons(row('Fort')).find((b) => b.textContent === 'Yes, delete')!.click();
    await settle();
    expect(app.page().row).toBeNull();
    expect(app.page().model).not.toBeNull();
  });
});

describe('AC-57: Save\'s target, and Save as new', () => {
  it('an opened model saves over its row (no name asked), through typing, Apply text, Add supports, Improve, Undo and Redo', async () => {
    const acc = fakeAccount();
    const saved = await saveRow(acc, ANN.id, { sample: 'Tower with a window', name: 'Tower' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Tower', 'Open').click();
    await settle();
    // Improve the layout (the real runner in a fake worker).
    button('Improve the layout').click();
    await workers[0].finish();
    await settle();
    expect(app.page().row).toBe(saved.id);
    button(UNDO).click();
    button(REDO).click();
    expect(app.page().row).toBe(saved.id);
    // Typing and Apply text change the model; the row stays the target.
    type(`${sampleNamed('Tower with a window')!.text}\n# a note\n`);
    (document.getElementById('apply-text') as HTMLButtonElement).click();
    expect(app.page().row).toBe(saved.id);
    button('Make bricks').click();
    await settle();
    button(SAVE).click();
    expect(prompt().hidden).toBe(true);
    await app.saved();
    expect(acc.rowsOf(ANN.id)).toHaveLength(1);
    expect(acc.rowsOf(ANN.id)[0]).toMatchObject({ id: saved.id, name: 'Tower', bricks: brickText(app.page().bricks!) });
    // Add supports on a model that floats, opened from the account.
    const floating = await saveRow(acc, ANN.id, { sample: 'Floating bit', name: 'Floater' });
    await go('#/models');
    rowButton('Floater', 'Open').click();
    await settle();
    button('Add supports').click();
    await app.settled();
    expect(app.page().row).toBe(floating.id);
    button(SAVE).click();
    await app.saved();
    expect(acc.rowsOf(ANN.id)).toHaveLength(2);
    expect(acc.rowsOf(ANN.id).find((r) => r.id === floating.id)!.voxels).toBe(serializeLayerText(app.page().model!));
  });

  it('"Save as new" asks for a name and makes another row; at 30 the database sentence shows and the model stays', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Castle' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Castle', 'Open').click();
    await settle();
    button(SAVE_AS_NEW).click();
    expect(prompt().hidden).toBe(false);
    submitName('Castle two');
    await app.saved();
    expect(acc.rowsOf(ANN.id).map((r) => r.name).sort()).toEqual(['Castle', 'Castle two']);
    expect(app.page().name).toBe('Castle two');
    for (let i = 0; i < 28; i += 1) await saveRow(acc, ANN.id, { name: `M${i}` });
    button(SAVE_AS_NEW).click();
    submitName('One too many');
    await app.saved();
    expect(text('#save-status')).toBe(LIMIT_SENTENCE);
    expect(app.page().bricks).toHaveLength(10);
    expect(acc.rowsOf(ANN.id)).toHaveLength(30);
  });

  it('a sample, a file and Start over make a new model: Save asks for a name and the saved row is unchanged', async () => {
    const acc = fakeAccount();
    const saved = await saveRow(acc, ANN.id, { name: 'Castle' });
    const before = { ...acc.mem.rows.get(saved.id)! };
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Castle', 'Open').click();
    await settle();
    sampleButton('Pyramid').click();
    expect(app.page().row).toBeNull();
    button(SAVE).click();
    expect(prompt().hidden).toBe(false);
    expect(nameBox().value).toBe('Pyramid');
    button(NOT_NOW).click();
    expect(acc.mem.rows.get(saved.id)).toEqual(before);
    // Undo brings back the opened model and its row (AC-28), so Save goes to that row again.
    button(UNDO).click();
    expect(app.page().row).toBe(saved.id);
    button(START_OVER).click();
    button(START_OVER_YES).click();
    expect(app.page().row).toBeNull();
  });

  it('a first Save sets its row on the states of its model in the History (S3-2): Undo then Save updates that row', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    type(`${sampleNamed('Arch')!.text}# edited\n`);
    button(SAVE).click();
    submitName('Arch edit');
    await app.saved();
    const id = acc.rowsOf(ANN.id)[0].id;
    button(UNDO).click();
    expect(app.page()).toMatchObject({ row: id, owner: ANN.id, name: 'Arch edit', sampleId: 'arch' });
    button(SAVE).click();
    expect(prompt().hidden).toBe(true);
    await app.saved();
    expect(acc.rowsOf(ANN.id)).toHaveLength(1);
    // A state of another model in the History keeps no row.
    button(UNDO).click();
    expect(app.page().row).toBeNull();
  });

  it('a row deleted elsewhere: Save says so and the next Save makes a new row', async () => {
    const acc = fakeAccount();
    const saved = await saveRow(acc, ANN.id, { name: 'Castle' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Castle', 'Open').click();
    await settle();
    await acc.mem.forPerson(ANN.id).remove(saved.id);
    button(SAVE).click();
    await app.saved();
    expect(text('#save-status')).toBe(STATES.save.gone);
    expect(app.page().row).toBeNull();
    button(SAVE).click();
    expect(prompt().hidden).toBe(false);
  });
});

describe('AC-58: a change of person', () => {
  it("A opens a saved model and signs out: it closes with its results and words, the list and Undo go; B's editor is empty and B's Save makes nothing from A's model", async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { sample: 'Mushroom', name: 'Ann secret' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Ann secret', 'Open').click();
    await settle();
    expect(app.page().owner).toBe(ANN.id);
    await go('#/models');
    await settle();
    acc.set(null);
    expect(app.page().model).toBeNull();
    expect(app.page().row).toBeNull();
    expect(text('#results-status')).toBe(STATES.person.closed);
    expect(document.querySelectorAll('.model-row')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('Ann secret');
    expect((document.getElementById('result') as HTMLElement).hidden).toBe(true);
    expect(app.history()).toEqual({ undo: 0, redo: 0 });
    acc.set(BOB);
    await go('#/');
    expect(app.page().model).toBeNull();
    expect(textBox().value).toBe('');
    expect((document.getElementById('save') as HTMLButtonElement).disabled).toBe(true);
    expect(acc.rowsOf(BOB.id)).toHaveLength(0);
    // A's draft is kept under A's id, hidden from B, and back for A.
    expect(storage.getItem(`${DRAFT_KEY}.${ANN.id}`)).toContain('Ann secret');
    expect(storage.getItem(DRAFT_KEY) ?? '').not.toContain('Ann secret');
    acc.set(null);
    acc.set(ANN);
    expect(app.page()).toMatchObject({ name: 'Ann secret', owner: ANN.id });
  });

  it('A to B directly, with the in-memory repository holding A\'s rows: B sees nothing of A, in the editor, the list or Undo', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { sample: 'Mushroom', name: 'Ann secret' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Ann secret', 'Open').click();
    await settle();
    acc.set(BOB);
    await settle();
    expect(app.page().model).toBeNull();
    button(UNDO).click();
    expect(app.page().model).toBeNull();
    await go('#/models');
    expect(text('#models-status')).toBe(STATES.models.empty);
    expect(document.body.textContent).not.toContain('Ann secret');
  });

  it('after A saves a model and signs out, the signed-out draft does not hold it', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Mushroom').click();
    button(SAVE).click();
    submitName('Ann mushroom');
    await app.saved();
    expect(storage.getItem(DRAFT_KEY)).toBeNull();
    acc.set(null);
    expect(app.page().model).toBeNull();
    // A reload signed out brings nothing of A's back.
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    const again = mount(fakeAccount(acc.mem));
    expect(again.page().model).toBeNull();
  });

  it('signed-out work stays on a sign-out (it is the browser\'s, not the account\'s)', () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    acc.set(null);
    expect(app.page().bricks).toHaveLength(10);
    expect(text('#results-status')).not.toBe(STATES.person.closed);
  });

  it('a sign-out while the worker runs ends it, and its result is never drawn or saved', async () => {
    hold = true;
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { sample: 'Tower with a window', name: 'Tower' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Tower', 'Open').click();
    await settle();
    button('Improve the layout').click();
    await workers[0].next();
    expect(app.improving()).toBe(true);
    acc.set(null);
    expect(workers[0].terminated).toBe(true);
    expect(app.improving()).toBe(false);
    await workers[0].finish();
    await settle();
    expect(app.page().model).toBeNull();
    expect(document.querySelector('.improve-result')!.textContent).toBe('');
    expect(acc.calls.filter((c) => c.call === 'update' || c.call === 'create')).toHaveLength(0);
  });

  it('a Save that answers after the change of person sets no row and says nothing', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    const release = acc.hold('create');
    button(SAVE).click();
    submitName();
    acc.set(BOB);
    release();
    await app.saved();
    await settle();
    expect(app.page().row).toBeNull();
    expect(app.page().owner).toBeNull();
    expect(text('#save-status')).toBe('');
  });

  it("A's list, left behind the workspace, is gone before B's list arrives", async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Ann secret' });
    mount(acc);
    acc.set(ANN);
    await go('#/models');
    expect(row('Ann secret')).toBeTruthy();
    await go('#/');
    acc.set(BOB);
    const release = acc.hold('list');
    await go('#/models');
    expect(document.body.textContent).not.toContain('Ann secret');
    expect(text('#models-status')).toBe(STATES.models.loading);
    release();
    await settle();
    expect(text('#models-status')).toBe(STATES.models.empty);
  });

  it('a list that answers after the change of person is not shown', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Ann secret' });
    mount(acc);
    acc.set(ANN);
    const release = acc.hold('list');
    await go('#/models');
    acc.set(BOB);
    release();
    await settle();
    expect(document.body.textContent).not.toContain('Ann secret');
  });

  it('a repeated SIGNED_IN for the same person clears nothing; a failed refresh (nobody) hides the draft without deleting it', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Castle' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Castle', 'Open').click();
    await settle();
    button(SAVE_AS_NEW).click();
    acc.set({ ...ANN });
    expect(prompt().hidden).toBe(false);
    expect(app.page().row).not.toBeNull();
    acc.set(null);
    expect(storage.getItem(`${DRAFT_KEY}.${ANN.id}`)).toContain('Castle');
    expect(app.page().model).toBeNull();
  });
});

describe('AC-29 with milestone 5: the person\'s own draft', () => {
  it('a reload signed in brings back the person\'s draft, with its row, when it is newer; another person never gets it', () => {
    const tower = sampleNamed('Tower with a window')!.text;
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: sampleNamed('Arch')!.text, bricks: null, settings: {}, name: 'Arch', source: 'sample', sampleId: null, at: 1 }));
    storage.setItem(`${DRAFT_KEY}.${ANN.id}`, JSON.stringify({ v: 1, text: tower, bricks: null, settings: {}, name: 'Ann tower', source: 'sample', sampleId: null, row: 'row-1', at: 2 }));
    const acc = fakeAccount();
    const app = mount(acc);
    expect(app.page().name).toBe('Arch');
    acc.set(ANN);
    expect(app.page()).toMatchObject({ name: 'Ann tower', row: 'row-1', owner: ANN.id });
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    const acc2 = fakeAccount();
    const other = mount(acc2);
    acc2.set(BOB);
    expect(other.page().name).toBe('Arch');
  });

  it('the person\'s draft does not replace work begun before the sign-in was known', () => {
    storage.setItem(`${DRAFT_KEY}.${ANN.id}`, JSON.stringify({ v: 1, text: sampleNamed('Arch')!.text, bricks: null, settings: {}, name: 'Ann arch', source: 'sample', sampleId: null, row: null, at: 2 }));
    const acc = fakeAccount();
    const app = mount(acc);
    sampleButton('Pyramid').click();
    acc.set(ANN);
    expect(app.page().name).toBe('Pyramid');
  });

  it('Start over on a model from the account empties that person\'s draft too', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Castle' });
    mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Castle', 'Open').click();
    await settle();
    expect(storage.getItem(`${DRAFT_KEY}.${ANN.id}`)).not.toBeNull();
    button(START_OVER).click();
    button(START_OVER_YES).click();
    expect(storage.getItem(`${DRAFT_KEY}.${ANN.id}`)).toBeNull();
  });
});

describe('AC-64: Export my data, and Delete all my data', () => {
  it('downloads brick-by-constraint-data.json with the visit, the block and each model, equal to the saved rows', async () => {
    const acc = fakeAccount();
    const castle = await saveRow(acc, ANN.id, { name: 'Castle', settings: { seed: 4, effort: 'thorough', engine: 1 } });
    await saveRow(acc, ANN.id, { name: 'Pyramid', sample: 'Pyramid' });
    const code = await acc.mem.forPerson(ANN.id).share(castle.id);
    mount(acc);
    acc.set(ANN);
    await go('#/models');
    const release = acc.hold('personData');
    button(EXPORT).click();
    expect(text('#data-status')).toBe(STATES.exportData.loading);
    release();
    await settle();
    expect(downloads.map((d) => d.file)).toEqual([EXPORT_FILE]);
    const data = JSON.parse(downloads[0].text) as Record<string, unknown> & { models: Record<string, unknown>[]; visit: Record<string, string> };
    expect(data.exportedAt).toBe(new Date(clock).toISOString());
    expect(data.visit.firstSeen).toBe(acc.mem.visits.get(ANN.id)!.firstSeen);
    expect(data.sharingBlockedAt).toBeNull();
    const rows = acc.rowsOf(ANN.id);
    expect(data.models).toEqual(
      rows.map((r) => ({ name: r.name, source: r.source, voxels: r.voxels, bricks: r.bricks, settings: r.settings, metrics: r.metrics, createdAt: r.createdAt, shareCode: r.id === castle.id ? code : null })),
    );
    expect(data.notes).toEqual({ settings: SETTINGS_NOTE });
    acc.mem.block(ANN.id);
    button(EXPORT).click();
    await settle();
    expect(JSON.parse(downloads[1].text).sharingBlockedAt).toBe(acc.mem.blocks.get(ANN.id));
    acc.fail.add('personData');
    button(EXPORT).click();
    await settle();
    expect(text('#data-status')).toBe(STATES.exportData.error);
    expect(downloads).toHaveLength(2);
  });

  it('"Delete all my data" asks, says how many models and shares went, empties the list and keeps the account; a failure removes nothing', async () => {
    const acc = fakeAccount();
    const castle = await saveRow(acc, ANN.id, { name: 'Castle' });
    await saveRow(acc, ANN.id, { name: 'Two' });
    await acc.mem.forPerson(ANN.id).share(castle.id);
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Castle', 'Open').click();
    await settle();
    await go('#/models');
    acc.fail.add('deleteMyData');
    button(DELETE_ALL).click();
    button('Yes, delete all my data').click();
    await settle();
    expect(text('#data-status')).toBe(STATES.deleteAll.error);
    expect(acc.rowsOf(ANN.id)).toHaveLength(2);
    acc.fail.clear();
    button(DELETE_ALL).click();
    button('Keep my data').click();
    expect(acc.rowsOf(ANN.id)).toHaveLength(2);
    button(DELETE_ALL).click();
    const release = acc.hold('deleteMyData');
    button('Yes, delete all my data').click();
    expect(text('#data-status')).toBe(STATES.deleteAll.loading);
    release();
    await settle();
    expect(text('#data-status')).toBe('Removed 2 models and 1 share.');
    expect(document.querySelectorAll('.model-row')).toHaveLength(0);
    expect(acc.rowsOf(ANN.id)).toHaveLength(0);
    expect(app.person()).toEqual(ANN);
    // The open model stays in the editor, as work no longer saved: its row is forgotten.
    expect(app.page().row).toBeNull();
    expect(app.page().model).not.toBeNull();
  });
});

describe('AC-66: the visit', () => {
  it('touch_visit once per page load and person, after sign-in; a failure is silent; none signed out', async () => {
    const acc = fakeAccount();
    mount(acc);
    acc.set(null);
    expect(acc.calls).toEqual([]);
    acc.set(ANN);
    acc.set({ ...ANN });
    await settle();
    expect(acc.calls.filter((c) => c.call === 'touchVisit')).toEqual([{ person: ANN.id, call: 'touchVisit' }]);
    acc.fail.add('touchVisit');
    acc.set(BOB);
    await settle();
    expect(acc.calls.filter((c) => c.call === 'touchVisit')).toHaveLength(2);
    acc.set(ANN);
    await settle();
    expect(acc.calls.filter((c) => c.call === 'touchVisit')).toHaveLength(2);
    expect(acc.mem.visits.has(ANN.id)).toBe(true);
  });
});

describe('a build without the Supabase values', () => {
  it('has no Save and no "My models" link', () => {
    mountApp(root, { drafts: null, account: null, tabStorage: null });
    expect((document.querySelector('.save-area') as HTMLElement).hidden).toBe(true);
    expect((document.getElementById('my-models-link') as HTMLElement).hidden).toBe(true);
  });
});

describe('MemoryModels as the page uses it', () => {
  it('is the same object the account hands out per person', () => {
    const mem = new MemoryModels();
    expect(fakeAccount(mem).mem).toBe(mem);
  });
});

describe('the smaller paths of "My models" and Save', () => {
  it('"Copy link" copies the link, or says how to copy it by hand; "Keep the name" leaves the link shown', async () => {
    const acc = fakeAccount();
    const castle = await saveRow(acc, ANN.id, { name: 'Castle' });
    await acc.mem.forPerson(ANN.id).share(castle.id);
    const copied: string[] = [];
    let copyFails = false;
    mount(acc, {
      copyText: async (t) => {
        if (copyFails) throw new Error('no clipboard');
        copied.push(t);
      },
    });
    acc.set(ANN);
    await go('#/models');
    rowButton('Castle', 'Copy link').click();
    await settle();
    expect(copied).toEqual([`${window.location.origin}/#/s/${acc.mem.shares.get(castle.id)}`]);
    expect(row('Castle').querySelector('.row-status')!.textContent).toBe('Copied the link.');
    copyFails = true;
    rowButton('Castle', 'Copy link').click();
    await settle();
    expect(row('Castle').querySelector('.row-status')!.textContent).toBe('Could not copy. Select the link and copy it.');
    rowButton('Castle', 'Rename').click();
    expect(row('Castle').querySelector('.share-link')).toBeNull();
    buttons(row('Castle')).find((b) => b.textContent === 'Keep the name')!.click();
    expect(row('Castle').querySelector('.share-link')).not.toBeNull();
    rowButton('Castle', 'Delete').click();
    buttons(row('Castle')).find((b) => b.textContent === 'Keep it')!.click();
    expect(row('Castle').querySelector('.share-link')).not.toBeNull();
    rowButton('Castle', 'Rename').click();
    (row('Castle').querySelector('.rename-field') as HTMLInputElement).value = '';
    row('Castle').querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(row('Castle').querySelector('.row-status')!.textContent).toBe(STATES.save.badName);
  });

  it('"Open" of a row deleted elsewhere, or a failed read, says it could not open', async () => {
    const acc = fakeAccount();
    const castle = await saveRow(acc, ANN.id, { name: 'Castle' });
    mount(acc);
    acc.set(ANN);
    await go('#/models');
    acc.fail.add('get');
    rowButton('Castle', 'Open').click();
    await settle();
    expect(row('Castle').querySelector('.row-status')!.textContent).toBe(STATES.modelAction.open);
    acc.fail.clear();
    await acc.mem.forPerson(ANN.id).remove(castle.id);
    rowButton('Castle', 'Open').click();
    await settle();
    expect(row('Castle').querySelector('.row-status')!.textContent).toBe(STATES.modelAction.open);
  });

  it('openEmailPanel opens the top bar\'s email form a task later, or focuses it when open', async () => {
    const { openEmailPanel } = await import('../src/ui/app');
    document.body.innerHTML = '<div id="signin"><button class="hw-signin-magic" aria-expanded="false"></button><input type="email"></div>';
    const b = document.querySelector('button')!;
    let clicks = 0;
    b.addEventListener('click', () => (clicks += 1));
    const later: (() => void)[] = [];
    openEmailPanel(document, (f) => later.push(f));
    expect(clicks).toBe(0);
    later.shift()!();
    expect(clicks).toBe(1);
    b.setAttribute('aria-expanded', 'true');
    openEmailPanel(document, (f) => f());
    expect(clicks).toBe(1);
    expect(document.activeElement).toBe(document.querySelector('input'));
    document.body.innerHTML = '';
    expect(() => openEmailPanel(document, (f) => f())).not.toThrow();
  });
});

describe('code review m5a round 1', () => {
  const ARCH_DRAFT = (row: string | null, at: number) => JSON.stringify({ v: 1, text: sampleNamed('Arch')!.text, bricks: null, settings: {}, name: 'Ann arch', source: 'sample', sampleId: null, row, at });

  it("R5a.1-1: the person's draft replacing the page ends a running search; its result never lands on the person's model", async () => {
    hold = true;
    const tower = modelOf('Tower with a window');
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: serializeLayerText(tower), bricks: brickText(tileGreedy(tower)), settings: {}, name: 'Tower', source: 'sample', sampleId: null, at: 1 }));
    storage.setItem(`${DRAFT_KEY}.${ANN.id}`, ARCH_DRAFT('row-1', 2));
    const acc = fakeAccount();
    const app = mount(acc);
    button('Improve the layout').click();
    await workers[0].next();
    expect(app.improving()).toBe(true);
    acc.set(ANN);
    expect(app.improving()).toBe(false);
    expect(workers[0].terminated).toBe(true);
    await workers[0].finish();
    await settle();
    expect(app.page()).toMatchObject({ name: 'Ann arch', row: 'row-1', bricks: null });
    expect(text('.improve-result')).toBe('');
  });

  it("R5a.1-1: the person's draft replacing the page clears the box's error, so Make bricks works", () => {
    storage.setItem(`${DRAFT_KEY}.${ANN.id}`, ARCH_DRAFT(null, 2));
    const acc = fakeAccount();
    const app = mount(acc);
    type('layer 0\n11\n1\n');
    expect(document.getElementById('model-status')!.classList.contains('error')).toBe(true);
    acc.set(ANN);
    expect(app.page().name).toBe('Ann arch');
    expect(document.getElementById('model-status')!.classList.contains('error')).toBe(false);
    expect((document.getElementById('make') as HTMLButtonElement).disabled).toBe(false);
  });

  it('R5a.1-2: Undo to another model closes the name prompt of the model left, and drops its waiting save', () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    sampleButton('Pyramid').click();
    button(SAVE).click();
    expect(nameBox().value).toBe('Pyramid');
    button(UNDO).click();
    expect(app.page().sampleId).toBe('arch');
    expect(prompt().hidden).toBe(true);
    // Undo inside one model keeps the prompt open.
    button(SAVE).click();
    type(`${sampleNamed('Arch')!.text}# x\n`);
    button(SAVE).click();
    button(UNDO).click();
    expect(prompt().hidden).toBe(false);
    // Signed out: Save on Pyramid, Undo to Arch, then a sign-in does not ask.
    acc.set(null);
    sampleButton('Arch').click();
    sampleButton('Pyramid').click();
    button(SAVE).click();
    expect(tab.getItem(WAITING_KEY)).not.toBeNull();
    button(UNDO).click();
    expect(tab.getItem(WAITING_KEY)).toBeNull();
    acc.set(ANN);
    expect(prompt().hidden).toBe(true);
  });

  it("R5a.1-4: a late answer for the person who left does not free the next person's Save: one create for Bob", async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    acc.holdEach('create');
    button(SAVE).click();
    submitName('Ann 1');
    acc.set(null);
    acc.set(BOB);
    sampleButton('Pyramid').click();
    button(SAVE).click();
    submitName('Bob 1');
    expect(acc.queued).toHaveLength(2);
    acc.queued[0].release();
    await settle();
    submitName('Bob 1');
    expect(acc.calls.filter((c) => c.person === BOB.id && c.call === 'create')).toHaveLength(1);
    expect((document.getElementById('save') as HTMLButtonElement).disabled).toBe(true);
    acc.queued[1].release();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe(STATES.save.done);
    expect((document.getElementById('save') as HTMLButtonElement).disabled).toBe(false);
  });

  it('R5a.1-5: "Saved" only for what is on the page; after Start over nothing, after a later edit the earlier state is named', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    const release = acc.hold('create');
    button(SAVE).click();
    submitName('Mine');
    button(START_OVER).click();
    button(START_OVER_YES).click();
    // While it runs, the words stay (M5a-O2); when it lands on another model, they name the model saved.
    expect(text('#save-status')).toBe(STATES.save.loading);
    release();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe(savedNamedText('Mine'));
    // An update while the model is edited: the row holds the earlier model, and the page says so.
    await go('#/models');
    rowButton('Mine', 'Open').click();
    await settle();
    const releaseUpdate = acc.hold('update');
    button(SAVE).click();
    type(`${sampleNamed('Arch')!.text}# later\n`);
    releaseUpdate();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe(STATES.save.earlier);
    button(SAVE).click();
    await app.saved();
    expect(text('#save-status')).toBe(STATES.save.done);
  });

  it('R5a.1-6: an older list that answers after a newer one is not drawn', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'One' });
    const two = await saveRow(acc, ANN.id, { name: 'Two' });
    const app = mount(acc);
    acc.set(ANN);
    acc.holdEach('list');
    // The older list is asked while "Two" is there; the newer one after it was deleted.
    await go('#/models');
    await acc.mem.forPerson(ANN.id).remove(two.id);
    app.models().load();
    await settle();
    expect(acc.queued.map((q) => q.call)).toEqual(['list', 'list']);
    acc.queued[1].release();
    await settle();
    const names = () => [...document.querySelectorAll('.model-name')].map((n) => n.textContent);
    expect(names()).toEqual(['One']);
    acc.queued[0].release();
    await settle();
    expect(names()).toEqual(['One']);
  });

  it('R5a.1-7: signed out, "Your data" is not offered; after a sign-out it goes', async () => {
    const acc = fakeAccount();
    mount(acc);
    acc.set(null);
    await go('#/models');
    expect(document.getElementById('export-data')!.closest('[hidden]')).not.toBeNull();
    expect(document.getElementById('delete-all')!.closest('[hidden]')).not.toBeNull();
    acc.set(ANN);
    await settle();
    expect(document.getElementById('export-data')!.closest('[hidden]')).toBeNull();
    acc.set(null);
    await settle();
    expect(document.getElementById('export-data')!.closest('[hidden]')).not.toBeNull();
    (document.getElementById('export-data') as HTMLButtonElement).click();
    expect(text('#data-status')).toBe('');
  });

  it('R5a.1-8: one brick is "1 brick"; "Sign in to save this model." goes once a person signs in, the waiting save fresh or not', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Tiny', metrics: { bricks: 1, verdict: 'Holds together' } });
    mount(acc);
    acc.set(null);
    sampleButton('Arch').click();
    button(SAVE).click();
    expect(text('#save-status')).toBe(STATES.save.signIn);
    clock += 11 * 60_000;
    acc.set(ANN);
    expect(text('#save-status')).toBe('');
    expect(prompt().hidden).toBe(true);
    await go('#/models');
    expect(row('Tiny').querySelector('.model-facts')!.textContent).toMatch(/ · 1 brick · Holds together$/);
  });
});
