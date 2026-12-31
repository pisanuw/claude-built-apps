// @vitest-environment jsdom
/**
 * Milestone 5b on the page, under jsdom, with the in-memory repository behind a fake account: Share and Stop sharing
 * against the shared page (AC-59); the shared page (AC-60); text from others as text and the payload's checks
 * (AC-61); the events (AC-62); admin (AC-65); About (AC-67). Then the findings carried from m5a: R5a.2-1 to R5a.2-3,
 * M5a-O1 (`waitForSession`) and M5a-O2. Real requests, beacons and dialogs are the Playwright steps'
 * (e2e/m5b.spec.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseLayerText, serializeLayerText } from '../src/core/layer-text';
import type { Model } from '../src/core/model';
import { brickText, tileGreedy } from '../src/core/tiling';
import { MemoryModels, SESSION_MOVED, SessionMoved, waitForSession, type ModelFields } from '../src/lib/models';
import { sampleNamed } from '../src/samples';
import { DISCLAIMER, ABOUT } from '../src/ui/about-view';
import { mountApp, SAVE, START_OVER, START_OVER_YES, UNDO, type AppOptions } from '../src/ui/app';
import { DraftStore, DRAFT_KEY } from '../src/ui/draft';
import { DELETE_ALL } from '../src/ui/models-view';
import { I_BUILT_THIS, isShareCode, MAKE_YOUR_OWN, OPEN_COPY, readSharedPayload } from '../src/ui/shared-view';
import { BUILT_THANKS, CHECK, savedNamedText, STATES } from '../src/ui/states';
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
const shared = () => document.getElementById('shared') as HTMLElement;
/** No lone surrogate (String.prototype.isWellFormed, which the tests' library target does not type). */
const wellFormed = (s: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

let root: HTMLElement;
let storage: ReturnType<typeof memoryStorage>;
let tab: ReturnType<typeof memoryStorage>;
let downloads: { file: string; text: string }[];
let tracked: [string, Record<string, string>][];
let workers: FakeWorker[];
let clock: number;

function mount(acc: ReturnType<typeof fakeAccount>, opts: AppOptions = {}) {
  return mountApp(root, {
    download: (f, _t, s) => downloads.push({ file: f, text: s }),
    yieldToPage: () => Promise.resolve(),
    drafts: new DraftStore(() => storage, () => (clock += 1)),
    reducedMotion: () => true,
    track: (n, p) => tracked.push([n, p]),
    createWorker: () => {
      const w = new FakeWorker(false);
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

/** A saved and shared model of Ann's; its code. */
async function sharedModel(acc: ReturnType<typeof fakeAccount>, f: Partial<ModelFields> & { sample?: string } = {}) {
  const m = await saveRow(acc, ANN.id, f);
  return { id: m.id, code: await acc.mem.forPerson(ANN.id).share(m.id) };
}

/** Puts a fake `shared_model` answer behind the account's reader. */
function answer(acc: ReturnType<typeof fakeAccount>, row: unknown) {
  acc.deps.shared = () => ({ shared: async () => row as never });
}

beforeEach(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  document.title = 'Brick by Constraint';
  root = document.getElementById('app')!;
  storage = memoryStorage();
  tab = memoryStorage();
  downloads = [];
  tracked = [];
  workers = [];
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

describe('AC-60: the shared page', () => {
  it('signed out: loading words, then the name, the check, the flags, the 3D view with its turns, the steps, the parts and the downloads; no author', async () => {
    const acc = fakeAccount();
    acc.mem.people.set(ANN.id, { email: ANN.email!, name: 'Ann Example' });
    const { code } = await sharedModel(acc, { sample: 'Tower with a window', name: 'Ann tower' });
    mount(acc);
    acc.set(null);
    const release = acc.hold('shared');
    await go(`#/s/${code}`);
    expect(shared().hidden).toBe(false);
    expect((document.querySelector('.workspace') as HTMLElement).hidden).toBe(true);
    expect(text('#shared-status')).toBe(STATES.shared.loading);
    release();
    await settle();
    expect(text('#shared-heading')).toBe('Ann tower');
    expect(document.title).toBe('Ann tower · Brick by Constraint');
    expect(text('#shared .summary-card .verdict')).toBe('Holds, with notes');
    expect(text('#shared .what-this-checks p')).toBe(CHECK.disclosure);
    expect(text('#shared .what-this-checks summary')).toBe('What this checks');
    expect(shared().querySelector('.flag-list')!.textContent).toContain('Hung');
    expect(buttons(shared()).some((b) => b.textContent === 'Turn right')).toBe(true);
    expect(text('#shared .step-count')).toMatch(/^Step 1 of \d+$/);
    expect(shared().querySelectorAll('.print-step').length).toBeGreaterThan(1);
    expect(shared().querySelector('table.parts tfoot td')!.textContent).toBe('30');
    expect(shared().textContent).not.toContain(ANN.email!);
    expect(shared().textContent).not.toContain('Ann Example');
    button('LDraw file', shared()).click();
    button('Parts list (CSV)', shared()).click();
    expect(downloads.map((d) => d.file)).toEqual(['Ann-tower.ldr', 'Ann-tower-parts.csv']);
    expect((shared().querySelector('a.button-link') as HTMLAnchorElement).textContent).toBe(MAKE_YOUR_OWN);
    expect(shared().querySelector('a.button-link')!.getAttribute('href')).toBe('#/');
    // Leaving the page gives the title back.
    await go('#/');
    expect(document.title).toBe('Brick by Constraint');
  });

  it('the check and the steps come from the shared tiling, never the stored metrics: "Holds together" in metrics, a floating brick in the bricks, "Will fall"', async () => {
    const acc = fakeAccount();
    const floating = sampleNamed('Floating bit')!;
    answer(acc, { name: 'Liar', voxels: floating.text, bricks: brickText(tileGreedy(modelOf('Floating bit'))), metrics: { verdict: 'Holds together', bricks: 1 }, settings: {}, createdAt: '2026-12-12T00:00:00Z' });
    mount(acc);
    await go('#/s/0123456789abcdef');
    expect(text('#shared .summary-card .verdict')).toBe('Will fall');
    expect(text('#shared .steps-error')).toBe(STATES.steps.error);
  });

  it('an unknown, a stopped and a blocked code read the same words; a code that is not one is not asked for; a network error has its words and "Try again"', async () => {
    const acc = fakeAccount();
    const stopped = await sharedModel(acc, { name: 'Stopped' });
    await acc.mem.forPerson(ANN.id).unshare(stopped.id);
    const blocked = await saveRow(acc, BOB.id, { name: 'Bob' });
    const bobCode = await acc.mem.forPerson(BOB.id).share(blocked.id);
    acc.mem.block(BOB.id);
    mount(acc);
    for (const c of ['ffffffffffffffff', stopped.code, bobCode, 'not-a-code']) {
      await go(`#/s/${c}`);
      expect(text('#shared-status'), c).toBe(STATES.shared.empty);
      expect((shared().querySelector('.shared-body') as HTMLElement).hidden).toBe(true);
    }
    expect(acc.calls.filter((c) => c.call === 'shared')).toHaveLength(3);
    acc.fail.add('shared');
    await go('#/s/abcdefabcdefabcd');
    expect(text('#shared-status')).toBe(STATES.shared.error);
    acc.fail.clear();
    const { code } = await sharedModel(acc, { name: 'Back' });
    await go(`#/s/${code}`);
    acc.fail.add('shared');
    await go('#/s/abcdefabcdefabcd');
    acc.fail.clear();
    answer(acc, null);
    button('Try again', shared()).click();
    await settle();
    expect(text('#shared-status')).toBe(STATES.shared.empty);
  });

  it('"Open a copy" puts the voxels and the shared tiling in the editor as a new model, not saved, kept in the draft; then the workspace', async () => {
    const acc = fakeAccount();
    const tower = modelOf('Tower with a window');
    const greedy = tileGreedy(tower);
    const other = [...greedy];
    const i = other.findIndex((b) => b.w === 2 && b.d === 1);
    other.splice(i, 1, { ...other[i], w: 1 }, { ...other[i], x: other[i].x + 1, w: 1 });
    const { code } = await sharedModel(acc, { sample: 'Tower with a window', name: 'Ann tower', bricks: brickText(other), settings: { seed: 5, effort: 'quick', engine: 1 } });
    const app = mount(acc);
    acc.set(BOB);
    await go(`#/s/${code}`);
    button(OPEN_COPY, shared()).click();
    await settle();
    expect(window.location.hash).toBe('#/');
    expect(app.page()).toMatchObject({ name: 'Ann tower', row: null, owner: null, settings: { seed: 5, effort: 'quick', engine: 1 } });
    expect(brickText(app.page().bricks!)).toBe(brickText(other));
    expect(serializeLayerText(app.page().model!)).toBe(serializeLayerText(tower));
    expect(JSON.parse(storage.getItem(DRAFT_KEY)!).bricks).toBe(brickText(other));
    expect(acc.rowsOf(BOB.id)).toHaveLength(0);
    // Save then makes Bob's own new row.
    button(SAVE).click();
    expect(prompt().hidden).toBe(false);
  });

  it('a model shared without bricks shows the greedy tiling of its voxels', () => {
    const p = readSharedPayload({ name: 'Bare', voxels: sampleNamed('Arch')!.text, bricks: '', metrics: {}, settings: {}, createdAt: '' });
    expect(brickText(p!.bricks)).toBe(brickText(tileGreedy(modelOf('Arch'))));
  });
});

describe('AC-59: Share and Stop sharing, against the shared page', () => {
  it('Share shows the link; the link opens the model; after Stop sharing the old code reads the not-found words', async () => {
    const acc = fakeAccount();
    const m = await saveRow(acc, ANN.id, { name: 'Castle' });
    mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Castle', 'Share').click();
    await settle();
    const link = (row('Castle').querySelector('.share-link') as HTMLInputElement).value;
    const code = acc.mem.shares.get(m.id)!;
    expect(link).toBe(`${window.location.origin}/#/s/${code}`);
    await go(`#/s/${code}`);
    expect(text('#shared-heading')).toBe('Castle');
    await go('#/models');
    rowButton('Castle', 'Stop sharing').click();
    await settle();
    await go(`#/s/${code}`);
    expect(text('#shared-status')).toBe(STATES.shared.empty);
  });
});

describe('AC-61: text from others, and the payload\'s checks', () => {
  const XSS = '<img src=x onerror=alert(1)>';

  it('a model named with markup shows as text on the shared page and in the title; no element is made from it', async () => {
    const acc = fakeAccount();
    const { code } = await sharedModel(acc, { name: XSS });
    mount(acc);
    await go(`#/s/${code}`);
    expect(text('#shared-heading')).toBe(XSS);
    expect(document.title).toBe(`${XSS} · Brick by Constraint`);
    expect(document.querySelectorAll('img[src="x"]')).toHaveLength(0);
  });

  it('a payload with wrong types, a brick outside the grid, an unknown kind, an overlap, a gap, more than 8,000 cells or a string over the limits: "This model could not be read.", no throw, no download', async () => {
    const arch = sampleNamed('Arch')!.text;
    const good = brickText(tileGreedy(modelOf('Arch')));
    const big = `layer 0\n${`${'1'.repeat(48)}\n`.repeat(48)}`.repeat(1) + [1, 2, 3, 4].map((z) => `layer ${z}\n${`${'1'.repeat(48)}\n`.repeat(48)}`).join('');
    const parts = good.split(';');
    const bad: [string, unknown][] = [
      ['not an object', 'Arch'],
      ['a number for a name', { name: 7, voxels: arch, bricks: good, metrics: {}, settings: {} }],
      ['null voxels', { name: 'A', voxels: null, bricks: good, metrics: {}, settings: {} }],
      ['metrics an array', { name: 'A', voxels: arch, bricks: good, metrics: [], settings: {} }],
      ['outside the grid', { name: 'A', voxels: arch, bricks: `${good};40,0,0,1,1,1`, metrics: {}, settings: {} }],
      ['an unknown kind', { name: 'A', voxels: arch, bricks: good.replace(/,(\d),(\d),(\d)(;|$)/, ',1,5,$3$4'), metrics: {}, settings: {} }],
      ['an overlap', { name: 'A', voxels: arch, bricks: `${good};${parts[0]}`, metrics: {}, settings: {} }],
      ['a gap', { name: 'A', voxels: arch, bricks: parts.slice(1).join(';'), metrics: {}, settings: {} }],
      ['over 8,000 cells', { name: 'A', voxels: big, bricks: '', metrics: {}, settings: {} }],
      ['a name over 60', { name: 'x'.repeat(61), voxels: arch, bricks: good, metrics: {}, settings: {} }],
      ['bricks over 300,000', { name: 'A', voxels: arch, bricks: 'x'.repeat(300_001), metrics: {}, settings: {} }],
    ];
    expect(readSharedPayload({ name: 'A', voxels: arch, bricks: good, metrics: {}, settings: {} })).not.toBeNull();
    for (const [why, payload] of bad) {
      expect(() => readSharedPayload(payload), why).not.toThrow();
      expect(readSharedPayload(payload), why).toBeNull();
    }
    const acc = fakeAccount();
    mount(acc);
    for (const [why, payload] of bad) {
      answer(acc, payload);
      await go('#/');
      await go('#/s/0123456789abcdef');
      expect(text('#shared-status'), why).toBe(STATES.shared.unreadable);
      expect(buttons(shared()).filter((b) => b.closest('.downloads')), why).toHaveLength(0);
    }
  });

  it('no HTML sink in src/ takes anything but a constant (innerHTML, outerHTML, insertAdjacentHTML, document.write)', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of fs.readdirSync(d)) {
        const p = path.join(d, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|js)$/.test(f)) files.push(p);
      }
    };
    walk(path.join(__dirname, '..', 'src'));
    // The two sinks of the template's sign-in panel take constants of that file: its icons, and the bundled Google "G".
    const allowed = ["glyph.innerHTML = icon; // static markup from this file", 'logo.innerHTML = `<span class="hw-g-light">${googleLogoSvg()}</span><span class="hw-g-dark">${googleLogoSvg(\'dark\')}</span>`; // static assets bundled with the app'];
    const found: string[] = [];
    for (const f of files) {
      for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
        if (!/\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/.test(line)) continue;
        if (/^\s*(\*|\/\/)/.test(line)) continue;
        if (allowed.includes(line.trim())) continue;
        if (/(innerHTML|outerHTML)\s*=\s*(['"`])[^'"`$]*\2\s*;/.test(line)) continue;
        found.push(`${path.relative(path.join(__dirname, '..'), f)}: ${line.trim()}`);
      }
    }
    expect(found).toEqual([]);
    // The scan finds a sink fed by a variable.
    expect(/\b(innerHTML)\b/.test('el.innerHTML = name;')).toBe(true);
  });

  it('the share code is a code only when it is 16 hexadecimal characters', () => {
    expect(isShareCode('0123456789abcdef')).toBe(true);
    for (const c of ['0123456789ABCDEF', '0123456789abcde', '0123456789abcdefa', '<script>', '']) expect(isShareCode(c), c).toBe(false);
  });
});

describe('AC-62: the events', () => {
  it('model_made, improved, ldraw_downloaded, csv_downloaded, saved, shared and built, with props from fixed lists and never a name, a text or a code', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Tower with a window').click();
    button('LDraw file').click();
    button('Parts list (CSV)').click();
    button('Improve the layout').click();
    await workers[0].finish();
    await settle();
    button(SAVE).click();
    submitName('Secret name');
    await app.saved();
    button(SAVE).click();
    await app.saved();
    await go('#/models');
    buttons(document.querySelector('.model-row')!).find((b) => b.textContent === 'Share')!.click();
    await settle();
    const code = [...acc.mem.shares.values()][0];
    await go(`#/s/${code}`);
    button(I_BUILT_THIS, shared()).click();
    button('LDraw file', shared()).click();
    expect(tracked.map(([n]) => n)).toEqual(['model_made', 'ldraw_downloaded', 'csv_downloaded', 'improved', 'saved', 'saved', 'shared', 'built', 'ldraw_downloaded']);
    expect(tracked.map(([, p]) => p)).toEqual([{ source: 'sample' }, { from: 'workspace' }, { from: 'workspace' }, { effort: 'normal' }, { kind: 'new' }, { kind: 'update' }, {}, { from: 'shared' }, { from: 'shared' }]);
    const all = JSON.stringify(tracked);
    for (const secret of ['Secret name', code, 'Tower', 'layer']) expect(all).not.toContain(secret);
  });

  it('"I built this" counts once for the page view and turns into "Thank you. Counted."; on the Steps tab too', async () => {
    const acc = fakeAccount();
    const { code } = await sharedModel(acc, { name: 'Castle' });
    mount(acc);
    await go(`#/s/${code}`);
    const built = button(I_BUILT_THIS, shared());
    built.click();
    built.click();
    expect(built.textContent).toBe(BUILT_THANKS);
    expect(built.disabled).toBe(true);
    // A new view of the page counts again.
    await go('#/');
    await go(`#/s/${code}`);
    button(I_BUILT_THIS, shared()).click();
    await go('#/');
    sampleButton('Arch').click();
    const tabSteps = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === 'Steps') as HTMLElement;
    tabSteps.click();
    const stepsBuilt = button(I_BUILT_THIS);
    stepsBuilt.click();
    expect(stepsBuilt.textContent).toBe(BUILT_THANKS);
    // Another tab and back: still counted, the button stays thanked.
    ([...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === 'Parts') as HTMLElement).click();
    tabSteps.click();
    expect(buttons().find((b) => b.classList.contains('built') && !b.closest('[hidden]'))!.textContent).toBe(BUILT_THANKS);
    expect(tracked.filter(([n]) => n === 'built')).toEqual([
      ['built', { from: 'shared' }],
      ['built', { from: 'shared' }],
      ['built', { from: 'steps' }],
    ]);
  });

  it('with the deploy\'s window.hintwise the page calls it; without it nothing fails', async () => {
    const calls: unknown[] = [];
    (window as unknown as { hintwise?: unknown }).hintwise = { track: (n: string, p: unknown) => calls.push([n, p]) };
    mountApp(root, { drafts: null, account: null, tabStorage: null, yieldToPage: () => Promise.resolve(), download: () => undefined });
    sampleButton('Arch').click();
    expect(calls).toEqual([['model_made', { source: 'sample' }]]);
    delete (window as unknown as { hintwise?: unknown }).hintwise;
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    mountApp(root, { drafts: null, account: null, tabStorage: null, yieldToPage: () => Promise.resolve(), download: () => undefined });
    expect(() => sampleButton('Arch').click()).not.toThrow();
  });
});

describe('AC-65: admin', () => {
  async function adminWorld() {
    const acc = fakeAccount();
    acc.mem.admins.add(BOB.id);
    acc.mem.people.set(ANN.id, { email: 'ann@example.com', name: '<b onmouseover=x>Ann</b>' });
    acc.mem.people.set(BOB.id, { email: 'bob@example.com', name: 'Bob' });
    const { code } = await sharedModel(acc, { name: '<img src=x onerror=alert(1)>' });
    await saveRow(acc, ANN.id, { name: 'Second' }).then((m) => acc.mem.forPerson(ANN.id).share(m.id));
    await acc.mem.forPerson(ANN.id).touchVisit();
    // Ann was last seen before Bob signs in, whatever the clock's resolution: the newest last-seen comes first.
    acc.mem.visits.set(ANN.id, { firstSeen: '2026-12-01T00:00:00.000Z', lastSeen: '2026-12-01T00:00:00.000Z' });
    return { acc, code };
  }
  const adminStatus = () => text('#admin-status');

  it('the link shows for an admin only; a non-admin reads "This page is for HintWise admins." and no data function is called', async () => {
    const { acc } = await adminWorld();
    mount(acc);
    acc.set(ANN);
    await settle();
    expect((document.getElementById('admin-link') as HTMLElement).hidden).toBe(true);
    await go('#/admin');
    expect(adminStatus()).toBe(STATES.admin.notAdmin);
    expect(acc.calls.filter((c) => c.person === ANN.id && ['users', 'shares', 'blockShare', 'unblock'].includes(c.call))).toEqual([]);
    acc.set(null);
    await settle();
    expect(adminStatus()).toBe(STATES.admin.notAdmin);
    acc.set(BOB);
    await settle();
    expect((document.getElementById('admin-link') as HTMLElement).hidden).toBe(false);
  });

  it("an admin's answer that arrives after a change to a non-admin does not show the link", async () => {
    const { acc } = await adminWorld();
    mount(acc);
    acc.holdEach('isAdmin');
    acc.set(BOB);
    acc.set(null);
    acc.set(ANN);
    await settle();
    expect(acc.queued.map((q) => q.call)).toEqual(['isAdmin', 'isAdmin']);
    // Ann's answer (no) first, then Bob's late yes.
    acc.queued[1].release();
    await settle();
    acc.queued[0].release();
    await settle();
    expect((document.getElementById('admin-link') as HTMLElement).hidden).toBe(true);
  });

  it('an admin sees the people and the shares, as text; Stop sharing asks with its sentence, blocks the person and reloads; Allow sharing again lifts it', async () => {
    const { acc, code } = await adminWorld();
    mount(acc);
    acc.set(BOB);
    const release = acc.hold('users');
    await go('#/admin');
    expect(adminStatus()).toBe(STATES.admin.loading);
    release();
    await settle();
    const people = [...document.querySelectorAll('.admin-person')].map((r) => [...r.querySelectorAll('td')].slice(0, 8).map((c) => c.textContent));
    const annRow = people.find((p) => p[0] === 'ann@example.com')!;
    expect(annRow.slice(0, 2)).toEqual(['ann@example.com', '<b onmouseover=x>Ann</b>']);
    expect(annRow.slice(4, 7)).toEqual(['2', '2', 'No']);
    expect(people.map((p) => p[0])).toEqual(['bob@example.com', 'ann@example.com']);
    const shareNames = [...document.querySelectorAll('.admin-share-name')].map((n) => n.textContent);
    expect(shareNames).toContain('<img src=x onerror=alert(1)>');
    expect(document.querySelectorAll('#admin img, #admin b')).toHaveLength(0);
    const li = [...document.querySelectorAll('.admin-share')].find((l) => l.textContent!.includes('<img'))!;
    buttons(li).find((b) => b.textContent === 'Stop sharing')!.click();
    expect(li.querySelector('.confirm p')!.textContent).toBe(STATES.admin.confirm);
    buttons(li).find((b) => b.textContent === 'Keep sharing')!.click();
    expect(acc.mem.blocks.has(ANN.id)).toBe(false);
    buttons(li).find((b) => b.textContent === 'Stop sharing')!.click();
    buttons(li).find((b) => b.textContent === 'Yes, stop sharing')!.click();
    expect(text('#admin-action-status')).toBe(STATES.admin.actionLoading);
    await settle();
    expect(acc.mem.blocks.has(ANN.id)).toBe(true);
    expect(acc.mem.sharedRow(code)).toBeNull();
    expect(text('#admin .admin-shares')).toBe(STATES.admin.noShares);
    const ann = [...document.querySelectorAll('.admin-person')].find((r) => r.textContent!.includes('ann@'))!;
    expect(ann.querySelectorAll('td')[6].textContent).toBe('Yes');
    buttons(ann).find((b) => b.textContent === 'Allow sharing again')!.click();
    await settle();
    expect(acc.mem.blocks.has(ANN.id)).toBe(false);
  });

  it("the m5b review's note: a second press while an admin action runs sends nothing; the button keeps the focus, and after the answer it works again", async () => {
    const { acc } = await adminWorld();
    mount(acc);
    acc.set(BOB);
    await go('#/admin');
    const li = [...document.querySelectorAll('.admin-share')].find((l) => l.textContent!.includes('<img'))!;
    buttons(li).find((b) => b.textContent === 'Stop sharing')!.click();
    const yes = buttons(li).find((b) => b.textContent === 'Yes, stop sharing')!;
    acc.fail.add('blockShare');
    const release = acc.hold('blockShare');
    yes.focus();
    yes.click();
    yes.click();
    expect(yes.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(yes);
    release();
    await settle();
    expect(acc.calls.filter((c) => c.call === 'blockShare')).toHaveLength(1);
    expect(yes.hasAttribute('aria-disabled')).toBe(false);
    expect(text('#admin-action-status')).toBe(STATES.admin.actionError);
    // The nearest case: pressed again after the answer, it is sent again.
    yes.click();
    await settle();
    expect(acc.calls.filter((c) => c.call === 'blockShare')).toHaveLength(2);
  });

  it('a click on a share already gone changes nothing and reloads the list; a failure says so and the list is unchanged', async () => {
    const { acc, code } = await adminWorld();
    mount(acc);
    acc.set(BOB);
    await go('#/admin');
    const li = [...document.querySelectorAll('.admin-share')].find((l) => l.textContent!.includes('<img'))!;
    for (const [id, c] of acc.mem.shares) if (c === code) acc.mem.shares.delete(id);
    buttons(li).find((b) => b.textContent === 'Stop sharing')!.click();
    buttons(li).find((b) => b.textContent === 'Yes, stop sharing')!.click();
    await settle();
    expect(acc.mem.blocks.has(ANN.id)).toBe(false);
    expect([...document.querySelectorAll('.admin-share-name')].map((n) => n.textContent)).toEqual(['Second']);
    acc.fail.add('blockShare');
    const li2 = document.querySelector('.admin-share')!;
    buttons(li2).find((b) => b.textContent === 'Stop sharing')!.click();
    buttons(li2).find((b) => b.textContent === 'Yes, stop sharing')!.click();
    await settle();
    expect(text('#admin-action-status')).toBe(STATES.admin.actionError);
    expect(document.querySelectorAll('.admin-share')).toHaveLength(1);
  });

  it('empty: "Nobody has signed in yet."; an error: "Could not load the list. Try again." and "Try again"', async () => {
    const acc = fakeAccount();
    acc.mem.admins.add(BOB.id);
    mount(acc);
    acc.set(BOB);
    await go('#/admin');
    // Bob's own visit is counted at his sign-in; take it away to see the empty list.
    acc.mem.visits.clear();
    acc.fail.add('users');
    await go('#/');
    await go('#/admin');
    expect(adminStatus()).toBe(STATES.admin.error);
    acc.fail.clear();
    button('Try again', document.getElementById('admin')!).click();
    await settle();
    expect(text('#admin .admin-people')).toBe(STATES.admin.empty);
  });
});

describe('AC-67: About', () => {
  it('says what is stored and what is not, sharing and the block, what stays in this browser, how to delete, and the disclaimer once', async () => {
    const acc = fakeAccount();
    mount(acc);
    await go('#/about');
    const about = document.getElementById('about')!;
    expect(about.hidden).toBe(false);
    const t = about.textContent!;
    for (const words of [
      'the models you save are stored',
      'first and last used the app',
      'US East',
      'Nothing is scanned or sold.',
      'can be read by anyone who has its link',
      'can stop every link a person has shared and stop them sharing',
      'lasts until an admin allows it again',
      'stays after "Delete all my data", and goes with the account',
      'is shown only while you are signed in',
      'stays in this browser for whoever uses it next, so press Start over on a shared computer',
      'Page views are counted without cookies',
      '"Delete all my data" deletes what your account keeps, not what this browser keeps',
      'Export my data',
      'Delete my account',
    ])
      expect(t, words).toContain(words);
    expect(t.match(/LEGO/g)).toHaveLength(1);
    expect(about.querySelector('.disclaimer')!.textContent).toBe(DISCLAIMER);
    expect(DISCLAIMER).toBe('Not affiliated with, sponsored or endorsed by the LEGO Group.');
    for (const never of ['no tracking', 'nothing is sent anywhere']) expect(t.toLowerCase()).not.toContain(never);
    expect(ABOUT.length).toBeGreaterThan(3);
    expect(document.getElementById('about-link')!.getAttribute('href')).toBe('#/about');
  });
});

describe('findings carried from m5a', () => {
  it('R5a.2-1: a failure that answers after the page moved to another model writes nothing over it (P1, P3); on the same model it keeps its words', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    let release = acc.hold('create');
    acc.fail.add('create');
    button(SAVE).click();
    submitName('Mine');
    button(START_OVER).click();
    button(START_OVER_YES).click();
    release();
    await app.saved();
    await settle();
    expect(app.page().model).toBeNull();
    // R5b.1-1: never silent; after Start over the History no longer holds it, so no way back is offered.
    expect(text('#save-status')).toBe('Could not save "Mine".');
    // The nearest case: the same model still shown keeps its failure words.
    sampleButton('Arch').click();
    release = acc.hold('create');
    button(SAVE).click();
    submitName('Mine');
    release();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe(STATES.save.error);
    acc.fail.clear();
    // P3: an update answers "gone" after a pick: the row is forgotten, nothing is said over Pyramid.
    const m = await saveRow(acc, ANN.id, { name: 'Castle' });
    await go('#/models');
    rowButton('Castle', 'Open').click();
    await settle();
    release = acc.hold('update');
    button(SAVE).click();
    await acc.mem.forPerson(ANN.id).remove(m.id);
    sampleButton('Pyramid').click();
    release();
    await app.saved();
    await settle();
    // R5b.1-1: "gone" over another model is named too, with Undo as the way back.
    expect(text('#save-status')).toBe('Could not save "Castle". Undo to get it back and try again.');
    button(UNDO).click();
    expect(app.page().row).toBeNull();
  });

  it('R5a.2-2: a rename alone while the update runs still says "Saved" (P14); an Undo inside the model names the earlier state', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Mine' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    rowButton('Mine', 'Open').click();
    await settle();
    acc.holdEach('update');
    button(SAVE).click();
    await go('#/models');
    rowButton('Mine', 'Rename').click();
    (row('Mine').querySelector('.rename-field') as HTMLInputElement).value = 'Mine 2';
    row('Mine').querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    acc.queued[1].release();
    await settle();
    expect(app.page().name).toBe('Mine 2');
    acc.queued[0].release();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe(STATES.save.done);
    // Undo inside the model during a save: what is shown is not what was saved.
    await go('#/');
    type(`${sampleNamed('Arch')!.text}# one\n`);
    button(SAVE).click();
    button(UNDO).click();
    acc.queued[2].release();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe(STATES.save.earlier);
    expect(STATES.save.earlier).toBe('Saved as it was when you pressed Save. Press Save again to keep what is shown now.');
  });

  it('R5a.2-3 (P7): a list asked before "Delete all my data" that answers after it is not drawn', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'One' });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    acc.holdEach('list');
    // A reload of the list is asked (held, answered with "One"), then everything is deleted.
    app.models().load();
    await settle();
    expect(acc.queued.map((q) => q.call)).toEqual(['list']);
    button(DELETE_ALL).click();
    button('Yes, delete all my data').click();
    await settle();
    acc.queued[0].release();
    await settle();
    expect(document.querySelectorAll('.model-row')).toHaveLength(0);
    expect(text('#models-status')).toBe(STATES.models.empty);
  });

  it('R5a.2-3: an older list that fails after a newer one answered leaves the newer on the screen', async () => {
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'One' });
    const lists: { ok: (v: unknown) => void; no: (e: unknown) => void }[] = [];
    const base = acc.deps.repoFor;
    acc.deps.repoFor = (id) =>
      new Proxy(base(id), {
        get: (t, k) => (k === 'list' ? () => new Promise((ok, no) => lists.push({ ok, no })) : (t as unknown as Record<string | symbol, unknown>)[k]),
      });
    const app = mount(acc);
    acc.set(ANN);
    await go('#/models');
    app.models().load();
    await settle();
    expect(lists).toHaveLength(2);
    lists[1].ok(await acc.mem.forPerson(ANN.id).list());
    await settle();
    lists[0].no(new Error('late failure'));
    await settle();
    expect(text('#models-status')).toBe('');
    expect(document.querySelectorAll('.model-row')).toHaveLength(1);
    expect((document.querySelector('.models-retry') as HTMLElement).hidden).toBe(true);
  });

  it('R5a.2-3 (P10): Undo to another model after a save clears "Saved"', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    sampleButton('Pyramid').click();
    button(SAVE).click();
    submitName('Pyr');
    await app.saved();
    expect(text('#save-status')).toBe(STATES.save.done);
    button(UNDO).click();
    expect(app.page().sampleId).toBe('arch');
    expect(text('#save-status')).toBe('');
  });

  it("R5a.2-3 (P11): the person's draft replacing the page is not joined to the visitor's typing: typing after it is its own Undo step", () => {
    storage.setItem(`${DRAFT_KEY}.${ANN.id}`, JSON.stringify({ v: 1, text: sampleNamed('Arch')!.text, bricks: null, settings: {}, name: 'Ann arch', source: 'sample', sampleId: null, row: null, at: 2 }));
    const acc = fakeAccount();
    const app = mount(acc);
    type('layer 0\n11\n1\n');
    const before = app.history().undo;
    acc.set(ANN);
    expect(app.page().name).toBe('Ann arch');
    type(`${sampleNamed('Arch')!.text}# Ann types\n`);
    expect(app.history().undo).toBe(before + 1);
    button(UNDO).click();
    expect(app.page().name).toBe('Ann arch');
  });

  it('M5a-O2: "Saving..." stays through edits while the save runs; the sign-in words stay through edits of the same model', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    const release = acc.hold('create');
    button(SAVE).click();
    submitName('Mine');
    type(`${sampleNamed('Arch')!.text}# edit\n`);
    expect(text('#save-status')).toBe(STATES.save.loading);
    sampleButton('Pyramid').click();
    expect(text('#save-status')).toBe(STATES.save.loading);
    release();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe(savedNamedText('Mine'));
    acc.set(null);
    sampleButton('Arch').click();
    button(SAVE).click();
    type(`${sampleNamed('Arch')!.text}# edit\n`);
    expect(text('#save-status')).toBe(STATES.save.signIn);
    sampleButton('Pyramid').click();
    expect(text('#save-status')).toBe('');
  });

  it('M5a-O1: waitForSession holds a call until this tab holds the person\'s session, checks again before every call, and after its tries makes no call', async () => {
    const mem = new MemoryModels();
    const seen: (string | null)[] = [null, null, 'someone else', ANN.id];
    const pauses: number[] = [];
    let now: string | null = ANN.id;
    const repo = waitForSession(mem.forPerson(ANN.id), ANN.id, async () => (seen.length > 0 ? (seen.shift() as string | null) : now), async (ms) => void pauses.push(ms));
    await repo.touchVisit();
    expect(pauses).toEqual([50, 50, 50]);
    expect(mem.visits.has(ANN.id)).toBe(true);
    await repo.list();
    expect(pauses).toHaveLength(3);
    // The next call checks again: someone else's session now, then the person's again.
    now = BOB.id;
    await expect(repo.deleteMyData()).rejects.toBeInstanceOf(SessionMoved);
    expect(mem.visits.has(ANN.id)).toBe(true);
    now = ANN.id;
    await repo.deleteMyData();
    expect(mem.visits.has(ANN.id)).toBe(false);
    let asked = 0;
    const never = waitForSession(mem.forPerson(BOB.id), BOB.id, async () => {
      asked += 1;
      return null;
    }, async () => undefined, 5);
    await expect(never.touchVisit()).rejects.toMatchObject({ code: 'failed', message: SESSION_MOVED });
    expect(asked).toBe(5);
    expect(mem.visits.has(BOB.id)).toBe(false);
    const throws = waitForSession(mem.forPerson('c'), 'c', () => Promise.reject(new Error('no storage')), async () => undefined, 2);
    await expect(throws.list()).rejects.toBeInstanceOf(SessionMoved);
  });
});

describe('findings carried to m6 (R5b.1-1, R5b.1-3, R5b.1-4, M5a-O3; m5b observation 3)', () => {
  const steps = () => [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === 'Steps') as HTMLElement;
  const shownBuilt = () => buttons().find((b) => b.classList.contains('built') && !b.closest('[hidden]'))!;

  it('R5b.1-1: a save that fails after a pick names the model and the way back (Q1c); after Start over the name alone (Q1); on the same model its own words', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    sampleButton('Arch').click();
    acc.fail.add('create');
    let release = acc.hold('create');
    button(SAVE).click();
    submitName('Castle');
    sampleButton('Pyramid').click();
    expect(text('#save-status')).toBe(STATES.save.loading);
    release();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe('Could not save "Castle". Undo to get it back and try again.');
    // The way back is true: Undo brings Arch back.
    button(UNDO).click();
    expect(app.page().name).toBe('Arch');
    // Redo is the way back when Undo has gone past it.
    sampleButton('Mushroom').click();
    release = acc.hold('create');
    button(SAVE).click();
    submitName('Cap');
    button(UNDO).click();
    release();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe('Could not save "Cap". Redo to get it back and try again.');
    // At the 30-model limit too (Q5's form): over another model it is named.
    acc.fail.clear();
    for (let k = 0; k < 30; k += 1) await saveRow(acc, ANN.id, { name: `M${k}` });
    sampleButton('Letter F').click();
    release = acc.hold('create');
    button(SAVE).click();
    submitName('Thirty-one');
    sampleButton('Arch').click();
    release();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe('Could not save "Thirty-one". Undo to get it back and try again.');
    // The nearest case, the same model still shown: the limit's own sentence (unchanged).
    release = acc.hold('create');
    button(SAVE).click();
    submitName('Again');
    release();
    await app.saved();
    await settle();
    expect(text('#save-status')).toBe('You have 30 saved models. Delete one to save another.');
  });

  it('R5b.1-3: "Open a copy" keeps a 41-character and a 60-character astral name whole, never half of a character; a plain 60-character name stays whole', async () => {
    const brickChar = '\u{1F9F1}';
    const cases = [
      { name: `a${brickChar.repeat(40)}`, want: `a${brickChar.repeat(40)}` },
      // 60 characters, 120 UTF-16 units: the shared page takes it (AC-61 counts characters), and so does the copy.
      { name: brickChar.repeat(60), want: brickChar.repeat(60) },
      { name: 'b'.repeat(60), want: 'b'.repeat(60) },
    ];
    for (const c of cases) {
      const acc = fakeAccount();
      answer(acc, [{ name: c.name, voxels: sampleNamed('Arch')!.text, bricks: '', metrics: {}, settings: {}, createdAt: '' }][0]);
      const app = mount(acc);
      await go('#/s/0123456789abcdef');
      button(OPEN_COPY, shared()).click();
      await settle();
      expect(app.page().name).toBe(c.want);
      expect(wellFormed(app.page().name)).toBe(true);
      // The Save prompt's default is the same name, whole (the box takes 120 UTF-16 units: 60 astral characters).
      acc.set(ANN);
      await settle();
      button(SAVE).click();
      expect(nameBox().value).toBe(c.want);
      expect(Number(nameBox().getAttribute('maxlength'))).toBeGreaterThanOrEqual(c.want.length);
      document.body.innerHTML = '<div id="app"></div>';
      root = document.getElementById('app')!;
      window.location.hash = '';
      await settle();
    }
  });

  it('R5b.1-3: Open from "My models" and a kept draft cut by characters too', async () => {
    const acc = fakeAccount();
    const long = '\u{1F9F1}'.repeat(61);
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: sampleNamed('Arch')!.text, bricks: null, settings: {}, name: long, source: 'drawn', sampleId: null, row: null, at: 1 }));
    const app = mount(acc);
    expect(app.page().name).toBe('\u{1F9F1}'.repeat(60));
    acc.set(ANN);
    await settle();
    // A row whose stored name is over the limit (the database refuses one; a stand-in can hold it) opens cut whole.
    acc.mem.forPerson(ANN.id);
    const m = await saveRow(acc, ANN.id, { name: 'Short' });
    (acc.mem as unknown as { rows: Map<string, { name: string }> }).rows.get(m.id)!.name = long;
    await go('#/models');
    rowButton(long, 'Open').click();
    await settle();
    expect(app.page().name).toBe('\u{1F9F1}'.repeat(60));
    expect(wellFormed(app.page().name)).toBe(true);
  });

  it('R6.1-2 (reopened): the name boxes cut what goes in where it goes in, never from the end; IME composition is cut once at its end; leading spaces do not count', async () => {
    const brickChar = '\u{1F9F1}';
    /** What a browser does: beforeinput, and the edit at the selection unless the page prevents it. */
    const insert = (box: HTMLInputElement, data: string, at: [number, number], inputType = 'insertText') => {
      box.setSelectionRange(at[0], at[1]);
      const e = new InputEvent('beforeinput', { inputType, data, cancelable: true, bubbles: true });
      if (box.dispatchEvent(e)) {
        box.setRangeText(data, at[0], at[1], 'end');
        box.dispatchEvent(new InputEvent('input', { inputType, data, bubbles: true }));
      }
    };
    const compose = (box: HTMLInputElement, steps: string[], at: number) => {
      box.setSelectionRange(at, at);
      box.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      let shown = '';
      for (const t of steps) {
        // The composition's own beforeinput is left alone: nothing is cut while it runs.
        const e = new InputEvent('beforeinput', { inputType: 'insertCompositionText', data: t, isComposing: true, cancelable: true, bubbles: true });
        expect(box.dispatchEvent(e)).toBe(true);
        box.setRangeText(t, at, at + shown.length, 'end');
        shown = t;
      }
      box.dispatchEvent(new CompositionEvent('compositionend', { data: shown }));
    };
    const full = `Castle${'x'.repeat(54)}`;
    const acc = fakeAccount();
    await saveRow(acc, ANN.id, { name: 'Mine' });
    mount(acc);
    acc.set(ANN);
    await settle();
    sampleButton('Arch').click();
    button(SAVE).click();
    const save = nameBox();
    expect(save.maxLength).toBe(120);
    // The finding's case: a letter typed after "Castle" in a full 60-letter name is refused; the name and the caret stay.
    save.value = full;
    insert(save, 'X', [6, 6]);
    expect(save.value).toBe(full);
    expect(save.selectionStart).toBe(6);
    // Typing over a selected letter still works at 60 (the count does not grow).
    insert(save, 'K', [0, 1]);
    expect(save.value).toBe(`Kastle${'x'.repeat(54)}`);
    // A paste past 60 keeps its start, at the caret, and the rest of the name.
    save.value = 'a'.repeat(50);
    insert(save, 'b'.repeat(30), [10, 10], 'insertFromPaste');
    expect(save.value).toBe(`${'a'.repeat(10)}${'b'.repeat(10)}${'a'.repeat(40)}`);
    expect(save.selectionStart).toBe(20);
    // The nearest cases: an 80-letter paste into an empty box gives 60; 60 astral characters (120 UTF-16 units) go in whole.
    save.value = '';
    insert(save, 'c'.repeat(80), [0, 0], 'insertFromPaste');
    expect(save.value).toBe('c'.repeat(60));
    save.value = '';
    insert(save, brickChar.repeat(60), [0, 0], 'insertFromPaste');
    expect(save.value).toBe(brickChar.repeat(60));
    insert(save, brickChar, [120, 120]);
    expect(save.value).toBe(brickChar.repeat(60));
    // A leading space does not cost a letter (Save trims it).
    save.value = '';
    insert(save, ` ${'d'.repeat(59)}Z`, [0, 0], 'insertFromPaste');
    expect(save.value).toBe(` ${'d'.repeat(59)}Z`);
    // IME at 59 characters: the kana being composed stay whole while it runs; of the committed "漢字" the first is kept.
    save.value = 'e'.repeat(59);
    compose(save, ['か', 'かん', '漢字'], 59);
    expect(save.value).toBe(`${'e'.repeat(59)}漢`);
    // In the middle of a full name a commit adds nothing, and the rest of the name is kept.
    save.value = full;
    compose(save, ['か', '漢'], 6);
    expect(save.value).toBe(full);
    // A commit that fits is untouched.
    save.value = 'f'.repeat(50);
    compose(save, ['か', '漢字'], 50);
    expect(save.value).toBe(`${'f'.repeat(50)}漢字`);
    // The rename box in "My models" does the same, and checks with nameAllowed (R6.2-3).
    await go('#/models');
    rowButton('Mine', 'Rename').click();
    const field = row('Mine').querySelector('.rename-field') as HTMLInputElement;
    expect(field.maxLength).toBe(120);
    field.value = full;
    insert(field, 'X', [6, 6]);
    expect(field.value).toBe(full);
    field.value = '';
    insert(field, 'g'.repeat(80), [0, 0], 'insertFromPaste');
    expect(field.value).toBe('g'.repeat(60));
  });

  it('R6.F-1 and R6.F-2: a cut paste goes in through the browser\'s editing (on its undo stack), with a stand-in for execCommand; line breaks become spaces before the count; a 61-character rename is refused', async () => {
    const insert = (box: HTMLInputElement, data: string, at: [number, number], inputType = 'insertFromPaste') => {
      box.focus();
      box.setSelectionRange(at[0], at[1]);
      const e = new InputEvent('beforeinput', { inputType, data, cancelable: true, bubbles: true });
      if (box.dispatchEvent(e)) {
        box.setRangeText(data.replace(/\r\n|\r|\n/g, ' '), at[0], at[1], 'end');
        box.dispatchEvent(new InputEvent('input', { inputType, data, bubbles: true }));
      }
    };
    // jsdom has no editing commands: a stand-in that does what Chromium does for insertText in a focused box, and keeps an undo list.
    const undo: string[] = [];
    const exec = vi.fn((cmd: string, _ui?: boolean, text?: string) => {
      const box = document.activeElement as HTMLInputElement;
      if (cmd !== 'insertText' || !(box instanceof HTMLInputElement)) return false;
      undo.push(box.value);
      box.setRangeText(text ?? '', box.selectionStart ?? 0, box.selectionEnd ?? 0, 'end');
      box.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: text ?? '', bubbles: true }));
      return true;
    });
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true, writable: true });
    try {
      const acc = fakeAccount();
      await saveRow(acc, ANN.id, { name: 'Mine' });
      mount(acc);
      acc.set(ANN);
      await settle();
      sampleButton('Arch').click();
      button(SAVE).click();
      const save = nameBox();
      // R6.F-1: the cut paste of the finding goes in through insertText, once, and the undo list holds the name before it.
      save.value = 'Tower ';
      insert(save, 'z'.repeat(80), [6, 6]);
      expect(save.value).toBe(`Tower ${'z'.repeat(54)}`);
      expect(exec).toHaveBeenCalledTimes(1);
      expect(exec).toHaveBeenCalledWith('insertText', false, 'z'.repeat(54));
      expect(undo).toEqual(['Tower ']);
      // The nearest case: a paste that fits is the browser's own, with no command.
      save.value = 'Tower ';
      insert(save, 'of Light', [6, 6]);
      expect(save.value).toBe('Tower of Light');
      expect(exec).toHaveBeenCalledTimes(1);
      // R6.F-2: line breaks are spaces before the count, so the words keep their spaces and the name reaches 60.
      save.value = 'a'.repeat(50);
      insert(save, 'Tower\nof\r\nLight end', [50, 50]);
      expect(save.value).toBe(`${'a'.repeat(50)}Tower of L`);
      // Where it fits, the browser makes the spaces (the stand-in above does what Chromium does).
      save.value = 'a'.repeat(40);
      insert(save, 'Tower\nof\r\nLight end', [40, 40]);
      expect(save.value).toBe(`${'a'.repeat(40)}Tower of Light end`);
      // A rename of 61 characters (reachable by Undo or a script) is refused with the badName sentence; 60 is sent.
      await go('#/models');
      rowButton('Mine', 'Rename').click();
      const field = row('Mine').querySelector('.rename-field') as HTMLInputElement;
      field.value = 'r'.repeat(61);
      row('Mine').querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await settle();
      expect(row('Mine').querySelector('.row-status')!.textContent).toBe(STATES.save.badName);
      expect([...(acc.mem as unknown as { rows: Map<string, { name: string }> }).rows.values()].map((r) => r.name)).toEqual(['Mine']);
    } finally {
      delete (document as unknown as { execCommand?: unknown }).execCommand;
    }
  });

  it('R5b.1-4: "I built this" on the Steps tab stays counted after an edit and Undo bring the same bricks back; new bricks count again', () => {
    mount(fakeAccount());
    sampleButton('Arch').click();
    steps().click();
    shownBuilt().click();
    expect(tracked.filter(([n]) => n === 'built')).toHaveLength(1);
    type(`${sampleNamed('Arch')!.text}layer 9\n`);
    button(UNDO).click();
    steps().click();
    expect(shownBuilt().textContent).toBe(BUILT_THANKS);
    expect(shownBuilt().disabled).toBe(true);
    shownBuilt().click();
    expect(tracked.filter(([n]) => n === 'built')).toHaveLength(1);
    // The nearest case: other bricks (another sample) count once more.
    sampleButton('Pyramid').click();
    steps().click();
    expect(shownBuilt().textContent).toBe(I_BUILT_THIS);
    shownBuilt().click();
    expect(tracked.filter(([n]) => n === 'built')).toHaveLength(2);
  });

  it('M5a-O3: after Open in "My models", and after "Open a copy", the focus is on the results heading of the workspace now shown', async () => {
    const acc = fakeAccount();
    const app = mount(acc);
    acc.set(ANN);
    await saveRow(acc, ANN.id, { name: 'Castle' });
    await go('#/models');
    rowButton('Castle', 'Open').click();
    await settle();
    expect(app.page().name).toBe('Castle');
    expect((document.querySelector('.workspace') as HTMLElement).hidden).toBe(false);
    expect(document.activeElement).toBe(document.getElementById('results-heading'));
    expect(text('#results-status')).toMatch(/^Castle: opened \d+ bricks\./);
    const { code } = await sharedModel(acc, { name: 'Shared arch' });
    (document.activeElement as HTMLElement).blur();
    await go(`#/s/${code}`);
    button(OPEN_COPY, shared()).click();
    expect(document.activeElement).toBe(document.getElementById('results-heading'));
    expect((document.querySelector('.workspace') as HTMLElement).hidden).toBe(false);
  });

  it('m5b observation 3: a shared_model answer that is not a list of rows is unreadable, not "not found"; an empty list is "not found"', async () => {
    const { SupabaseShared } = await import('../src/lib/models');
    const reader = (data: unknown) => new SupabaseShared({ rpc: (async () => ({ data, error: null })) as never });
    expect(await reader([]).shared('0123456789abcdef')).toBeNull();
    for (const odd of ['a string', [1, 2], null, [null], [[1]], { name: 'x' }]) {
      const row = await reader(odd).shared('0123456789abcdef');
      expect(row, JSON.stringify(odd)).not.toBeNull();
      expect(readSharedPayload(row!)).toBeNull();
    }
    // The nearest case: a real row reads as before.
    const real = await reader([{ name: 'Arch', voxels: sampleNamed('Arch')!.text, bricks: '', metrics: {}, settings: {}, created_at: '' }]).shared('0123456789abcdef');
    expect(readSharedPayload(real!)?.name).toBe('Arch');
  });
});
