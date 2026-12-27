/** Helpers for the jsdom page tests: mount the app on a fake storage, change the route, find controls by their text. */
import { makeCtx, mountApp, type App, type Ctx } from '../../src/ui/app';
import { localStore, STORAGE_KEY } from '../../src/lib/store';

export class FakeStorage {
  map = new Map<string, string>();
  throwing = false;
  /** Readable but not writable: every write refused, as a full quota does (R1a.2-1). */
  readOnly = false;
  getItem(k: string) {
    if (this.throwing) throw new Error('blocked');
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.throwing) throw new Error('blocked');
    if (this.readOnly) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  progress() {
    return JSON.parse(this.map.get(STORAGE_KEY) ?? 'null');
  }
}

export interface Page {
  app: App;
  ctx: Ctx;
  main: HTMLElement;
  storage: FakeStorage;
}

/** Changes the route the way the browser does, once (jsdom's own hashchange for location.hash would come later). */
export function go(hash: string): void {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function mount(hash = '#/', storage = new FakeStorage()): Page {
  document.body.innerHTML = '<main id="main"></main>';
  history.replaceState(null, '', hash);
  const main = document.getElementById('main') as HTMLElement;
  const ctx = makeCtx(localStore(() => storage as unknown as Storage));
  const app = mountApp(main, ctx, window);
  return { app, ctx, main, storage };
}

export const all = (sel: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(sel)];

/** A button or link whose text (or aria-label) starts with `name`. */
export function control(name: string, root: ParentNode = document): HTMLElement {
  const el = all('button, a', root).find((e) => (e.textContent ?? '').trim() === name || (e.getAttribute('aria-label') ?? '').startsWith(name));
  if (!el) throw new Error(`no control "${name}"`);
  return el;
}

export const word = (i: number) => document.querySelector<HTMLElement>(`.play .editor .w[data-i="${i}"]`) as HTMLElement;
export const clickWord = (i: number) => word(i).click();
export const rowsOfPage = () => all('.play .editor .row');
export const live = () => document.getElementById('lb-live')?.textContent ?? '';

/** Gives every word span a box: x by its place in its row (10 px a character), y by its row (40 px a row). */
export function stubLayout(): void {
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const el = this as HTMLElement;
    if (el.classList?.contains('w')) {
      const row = el.closest('.row') as HTMLElement;
      const rows = [...(row.parentElement?.children ?? [])];
      const r = rows.indexOf(row);
      const spans = [...row.querySelectorAll('.w')];
      let x = 0;
      for (const s of spans) {
        if (s === el) break;
        x += ((s.textContent ?? '').length + 1) * 10;
      }
      const w = (el.textContent ?? '').length * 10;
      return { left: x, right: x + w, top: r * 40, bottom: r * 40 + 30, width: w, height: 30, x, y: r * 40, toJSON: () => ({}) } as DOMRect;
    }
    return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  };
}

export function pointer(type: string, target: Element, x: number, y: number, id = 1): void {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(e, 'pointerId', { value: id });
  target.dispatchEvent(e);
}

export function key(target: Element, k: string): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}
