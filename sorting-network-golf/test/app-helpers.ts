import { mountApp, type App } from '../src/ui/app';
import { TOP, GAP } from '../src/ui/board';

export interface Page {
  app: App;
  root: HTMLElement;
  $: <T extends Element = HTMLElement>(sel: string) => T;
  $$: <T extends Element = HTMLElement>(sel: string) => T[];
  text: (sel: string) => string;
  wireButton: (wire: number) => HTMLButtonElement;
  button: (name: string) => HTMLButtonElement | undefined;
  holeButton: (hole: number) => HTMLButtonElement;
  /** Waits for the address to change and the page to draw it. */
  go: (hash: string) => Promise<void>;
  click: (el: Element) => Promise<void>;
  key: (target: Element, key: string, init?: KeyboardEventInit) => KeyboardEvent;
  pointer: (type: string, wire: number, init?: { pointerType?: string; x?: number; dy?: number; pointerId?: number }) => void;
  strokes: () => number;
  network: () => string;
}

/** A fresh page at the given address (the game holds no storage in M1). */
export async function openPage(hash = '#/'): Promise<Page> {
  document.body.replaceChildren();
  const root = document.createElement('main');
  root.id = 'app';
  document.body.append(root);
  if (window.location.hash !== hash) {
    const changed = new Promise((r) => window.addEventListener('hashchange', r, { once: true }));
    window.location.hash = hash;
    await changed;
  }
  const app = mountApp({ root });
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll(sel)] as T[];
  const go = async (h: string) => {
    if (window.location.hash === h) return;
    const changed = new Promise((r) => window.addEventListener('hashchange', r, { once: true }));
    window.location.hash = h;
    await changed;
  };
  const svgRect = () => {
    const svg = $<SVGSVGElement>('svg');
    const w = Number(svg.getAttribute('width'));
    const ht = Number(svg.getAttribute('height'));
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, right: w, bottom: ht, width: w, height: ht, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    return svg;
  };
  return {
    app,
    root,
    $,
    $$,
    text: (sel) => $(sel)?.textContent ?? '',
    wireButton: (wire) => $<HTMLButtonElement>(`.wire-buttons button:nth-child(${wire})`),
    button: (name) => $$<HTMLButtonElement>('button').find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name),
    holeButton: (hole) => $$<HTMLButtonElement>('.holes button')[hole - 1],
    go,
    click: async (el) => {
      const before = window.location.hash;
      (el as HTMLElement).click();
      if (window.location.hash !== before) await new Promise((r) => window.addEventListener('hashchange', r, { once: true }));
    },
    key: (target, key, init = {}) => {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(e);
      return e;
    },
    pointer: (type, wire, { pointerType = 'mouse', x = 120, dy = 0, pointerId = 1 } = {}) => {
      const svg = svgRect();
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { pointerId, pointerType, clientX: x, clientY: TOP + wire * GAP + dy, button: 0, isPrimary: true });
      svg.dispatchEvent(e);
    },
    strokes: () => Number($('.strokes b').textContent),
    network: () => $$('[data-comparator]').map((g) => g.getAttribute('data-comparator')).join(' '),
  };
}
