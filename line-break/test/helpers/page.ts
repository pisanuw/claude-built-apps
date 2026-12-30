/** Helpers for the jsdom page tests: mount the app on a fake storage, change the route, find controls by their text. */
import { makeCtx, mountApp, type App, type Ctx, type CtxDeps } from '../../src/ui/app';
import { localStore, STORAGE_KEY } from '../../src/lib/store';
import type { AnswersApi, ApiResult, ClassFields, FirstAnswerBody, Histogram, LevelReply, PostAnswer, SetHistogram, SetPostAnswer, SetSubmissionBody } from '../../src/lib/answers-api';
import { localDevice, type Device } from '../../src/lib/device';

/**
 * A fake `/api/answers` for the page tests: each call is kept with a promise the test settles (`answer`), or settled
 * at once by `auto` when set.
 */
export class FakeApi implements AnswersApi {
  posts: FirstAnswerBody[] = [];
  /** The class fields sent with each post (AC-70), in the same order as `posts`. */
  postClasses: (ClassFields | undefined)[] = [];
  gets: string[] = [];
  /** The class code asked for with each get, in the same order as `gets`. */
  getClasses: (string | undefined)[] = [];
  auto: { post?: ApiResult<PostAnswer>; get?: ApiResult<LevelReply> } | null = { post: { kind: 'unavailable' }, get: { kind: 'unavailable' } };
  private waiting: ((r: ApiResult<never>) => void)[] = [];
  post(body: FirstAnswerBody, cls?: ClassFields): Promise<ApiResult<PostAnswer>> {
    this.posts.push(body);
    this.postClasses.push(cls);
    return this.next(this.auto?.post);
  }
  get(key: string, classCode?: string): Promise<ApiResult<Histogram>> {
    this.gets.push(key);
    this.getClasses.push(classCode);
    return this.next(this.auto?.get);
  }
  /** World 4's calls (AC-67): kept, and settled by `autoSet` when set or by `answer`. */
  submits: SetSubmissionBody[] = [];
  submitClasses: (ClassFields | undefined)[] = [];
  setGets: string[] = [];
  setGetClasses: (string | undefined)[] = [];
  /** The recorded best's total each World 4 read named (R5.1-11). */
  setGetBests: (number | undefined)[] = [];
  autoSet: { post?: ApiResult<SetPostAnswer>; get?: ApiResult<SetHistogram> } | null = null;
  submitSet(body: SetSubmissionBody, cls?: ClassFields): Promise<ApiResult<SetPostAnswer>> {
    this.submits.push(body);
    this.submitClasses.push(cls);
    return this.next(this.autoSet?.post);
  }
  getSet(key: string, classCode?: string, best?: number): Promise<ApiResult<SetHistogram>> {
    this.setGets.push(key);
    this.setGetClasses.push(classCode);
    this.setGetBests.push(best);
    return this.next(this.autoSet?.get);
  }
  private next<T>(auto: ApiResult<T> | undefined): Promise<ApiResult<T>> {
    if (auto) return Promise.resolve(auto);
    return new Promise((resolve) => this.waiting.push(resolve as (r: ApiResult<never>) => void));
  }
  /** Settles the oldest call still waiting. */
  answer(r: ApiResult<PostAnswer> | ApiResult<Histogram> | ApiResult<LevelReply> | ApiResult<SetPostAnswer> | ApiResult<SetHistogram>): void {
    const next = this.waiting.shift();
    if (!next) throw new Error('no call is waiting');
    next(r as ApiResult<never>);
  }
  get pending(): number {
    return this.waiting.length;
  }
}

/** Lets the page's promises run (a fake answer settles in a microtask). */
export const flush = () => new Promise((r) => setTimeout(r, 0));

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
  get length() {
    if (this.throwing) throw new Error('blocked');
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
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
  api: FakeApi;
}

/** Changes the route the way the browser does, once (jsdom's own hashchange for location.hash would come later). */
export function go(hash: string): void {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function mount(hash = '#/', storage = new FakeStorage(), api = new FakeApi(), device?: Device, extra: Omit<CtxDeps, 'api' | 'device' | 'storage'> = {}): Page {
  document.body.innerHTML = '<main id="main"></main>';
  history.replaceState(null, '', hash);
  const main = document.getElementById('main') as HTMLElement;
  const store = () => storage as unknown as Storage;
  const ctx = makeCtx(localStore(store), { api, device: device ?? localDevice(store, () => 'd'.repeat(32)), storage: store, ...extra });
  // Nobody signed in, known at once, as the preview build does; a page with an account signs in itself.
  if (!extra.account) ctx.cloud.setPerson(null);
  const app = mountApp(main, ctx, window);
  return { app, ctx, main, storage, api };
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

export function pointer(type: string, target: Element, x: number, y: number, id = 1, pointerType = 'mouse'): void {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(e, 'pointerId', { value: id });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  target.dispatchEvent(e);
}

/** A touchstart with one touch point per [x, y]; returns whether the page cancelled its default (pan, zoom, click). */
export function touchStart(target: Element, ...points: [number, number][]): boolean {
  const e = new Event('touchstart', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'touches', { value: points.map(([clientX, clientY], i) => ({ identifier: i, clientX, clientY, target })) });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}

export function key(target: Element, k: string): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}
