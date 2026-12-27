// @vitest-environment jsdom
/**
 * The page over its one sign-in client, wired as src/main.ts wires it (test/shared-client.ts). Another tab signs A
 * out and B in: this tab's client holds B's session, and the page has not heard yet, so it still shows A.
 */
import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onAuth } from '../src/lib/auth';
import { SupabaseShared } from '../src/lib/models';
import { mountApp, SAVE, type AppHandle, type Person } from '../src/ui/app';
import { DELETE_ALL, EXPORT } from '../src/ui/models-view';
import { STATES } from '../src/ui/states';
import { fakeCtx, FakeWorker, memoryStorage, settle } from './m5-fakes';
import { A, B, fieldsOf, sharedWorld, type SharedWorld } from './shared-client';

let w: SharedWorld;
const downloads: string[] = [];
/** While true the page is not told of changes of person. */
let withheld = false;
let queued: (() => void)[] = [];
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name && !b.closest('[hidden]')) as HTMLButtonElement;
const text = (sel: string) => document.querySelector(sel)!.textContent;

beforeEach(async () => {
  downloads.length = 0;
  withheld = false;
  queued = [];
  document.body.innerHTML = '<div id="app"></div>';
  Element.prototype.scrollIntoView = () => undefined;
  window.location.hash = '';
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return fakeCtx(this) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  // PGlite reads its extension bundle through Node's Blob; jsdom's has no arrayBuffer().
  const jsdomBlob = globalThis.Blob;
  globalThis.Blob = NodeBlob as unknown as typeof Blob;
  try {
    w = await sharedWorld();
  } finally {
    globalThis.Blob = jsdomBlob;
  }
}, 30_000);
afterEach(async () => {
  vi.restoreAllMocks();
  await w.close();
});

function mount(): AppHandle {
  return mountApp(document.getElementById('app')!, {
    yieldToPage: () => Promise.resolve(),
    drafts: null,
    reducedMotion: () => true,
    createWorker: () => new FakeWorker(false),
    loadTurnView: () => new Promise(() => undefined),
    copyText: async () => undefined,
    download: (name) => void downloads.push(name),
    tabStorage: memoryStorage(),
    account: {
      onPerson: (cb) =>
        void onAuth((u) => {
          const p: Person | null = u ? { id: u.id, email: u.email ?? null } : null;
          if (withheld) queued.push(() => cb(p));
          else cb(p);
        }, w.shared),
      ...w.repos,
      shared: () => new SupabaseShared(w.shared),
      signInWithGoogle: () => undefined,
      openEmailCode: () => undefined,
    },
  });
}

async function until(cond: () => boolean): Promise<void> {
  await vi.waitFor(() => expect(cond()).toBe(true), { timeout: 5000, interval: 10 });
}

describe('another tab changes the person, and this page has not heard', () => {
  it('Save pressed for A says it could not save, and nothing reaches B\'s account; B\'s own save then does', async () => {
    const app = mount();
    await w.signIn(A);
    await until(() => app.person()?.id === A && w.sent.includes('POST rpc/touch_visit as A'));
    (document.querySelector('.samples button') as HTMLButtonElement).click();
    button(SAVE).click();
    withheld = true;
    await w.changeTo(B);
    const save = async (name: string) => {
      (document.getElementById('save-name') as HTMLInputElement).value = name;
      document.querySelector('.save-prompt')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await app.saved();
      await settle();
    };
    await save('Meant for Ann');
    expect(await w.names(B), `sent: ${w.sent.join(' | ')}`).toEqual([]);
    expect(text('#save-status')).toBe(STATES.save.error);
    // The page hears of B: B's calls go, as B.
    withheld = false;
    for (const q of queued.splice(0)) q();
    await until(() => app.person()?.id === B);
    (document.querySelector('.samples button') as HTMLButtonElement).click();
    button(SAVE).click();
    await save('Bob one');
    expect(text('#save-status')).toBe(STATES.save.done);
    expect(await w.names(B)).toEqual(['Bob one']);
    expect(await w.names(A)).toEqual([]);
  }, 20_000);

  it('on "My models", Open, "Export my data" and "Delete all my data" pressed for A fail in words, and B\'s models are neither read nor deleted', async () => {
    await w.seed(A, fieldsOf(0, 'Ann one'));
    await w.seed(B, fieldsOf(2, 'Bob keeps this'));
    const app = mount();
    await w.signIn(A);
    await until(() => app.person()?.id === A && w.sent.includes('POST rpc/touch_visit as A'));
    window.location.hash = '#/models';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await until(() => document.querySelectorAll('.model-row').length === 1);
    await app.models().settled();
    withheld = true;
    await w.changeTo(B);
    button('Open').click();
    await app.models().settled();
    expect(text('.row-status')).toBe(STATES.modelAction.open);
    button(EXPORT).click();
    await app.models().settled();
    expect(button(EXPORT).closest('section')!.textContent).toContain(STATES.exportData.error);
    expect(downloads).toEqual([]);
    button(DELETE_ALL).click();
    button('Yes, delete all my data').click();
    await app.models().settled();
    expect(button(EXPORT).closest('section')!.textContent).toContain(STATES.deleteAll.error);
    expect(document.querySelectorAll('.model-row')).toHaveLength(1);
    expect(await w.names(A)).toEqual(['Ann one']);
    expect(await w.names(B)).toEqual(['Bob keeps this']);
    expect(w.sent.filter((s) => !s.endsWith(' as A'))).toEqual([]);
  }, 20_000);
});
