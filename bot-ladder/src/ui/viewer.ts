/**
 * The replay viewer (US-3): a canvas with play, pause, a step back and
 * forward, a scrub bar and 1x or 4x speed (AC-17), and its states: nothing
 * run yet, a match running with Cancel, and a failure with Run again (AC-20).
 * Colours come from the page's CSS tokens and are read again on every draw,
 * so `hw-themechange` redraws in the new theme at once.
 */
import type { GameState, Side } from '../core/engine.ts';
import type { Replay, TickStates } from '../core/replay.ts';
import { isUnitType } from '../core/rules.ts';
import { drawList, paint, paletteFrom, type DrawItem, type Palette } from './draw.ts';

export const EMPTY_TEXT = 'Run a match to see it here';
export const RUNNING_TEXT = 'Running the match...';
/** Ticks a second at 1x (rules.json: a nominal 10 a second in the viewer). */
export const TICKS_PER_SECOND = 10;

export interface ViewerDeps {
  /** Reads a CSS custom property (defaults to the document's computed style). */
  readToken?: (name: string) => string;
  /** requestAnimationFrame and a clock, swapped in tests. */
  raf?: (cb: (t: number) => void) => number;
  cancelRaf?: (id: number) => void;
  onRunAgain?: () => void;
  onCancel?: () => void;
  /** Called with the tick each time one is drawn (the bot console follows it, AC-14). */
  onTickShown?: (tick: number) => void;
}

/** The vision overlay's choices (AC-18): none, or the cells player A or B sees. */
export const VISION_CHOICES: readonly [string, string][] = [
  ['none', 'none'],
  ['a', 'player A'],
  ['b', 'player B'],
];

type Mode = 'empty' | 'running' | 'error' | 'replay';

/** The live region's least time between two updates while playing (AC-19: at most once a second). */
export const LIVE_EVERY_MS = 1000;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "Tick 812 of 2040: A has 9 units and 2 buildings, B has 7 units and 1 building" (AC-19). */
export function tickSummary(state: GameState, last: number): string {
  const side = (s: Side) => {
    const mine = state.entities.filter((e) => e.side === s && e.hp > 0);
    const units = mine.filter((e) => isUnitType(e.type)).length;
    return `${s === 0 ? 'A' : 'B'} has ${count(units, 'unit')} and ${count(mine.length - units, 'building')}`;
  };
  return `Tick ${state.tick} of ${last}: ${side(0)}, ${side(1)}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

export class Viewer {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  private readonly status: HTMLElement;
  private readonly statusText: HTMLElement;
  private readonly cancelBtn: HTMLButtonElement;
  private readonly againBtn: HTMLButtonElement;
  private readonly controls: HTMLElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly fwdBtn: HTMLButtonElement;
  private readonly scrub: HTMLInputElement;
  private readonly speedBtn: HTMLButtonElement;
  private readonly tickLabel: HTMLElement;
  private readonly visionSelect: HTMLSelectElement;
  /** The polite live region under the canvas (AC-19). */
  readonly live: HTMLElement;
  private liveAt = Number.NEGATIVE_INFINITY;
  private startQuiet = false;
  private frameNow: number | null = null;
  private vision: Side | null = null;
  private readonly deps: Required<Pick<ViewerDeps, 'readToken' | 'raf' | 'cancelRaf'>> & ViewerDeps;
  private states: TickStates | null = null;
  private replay: Replay | null = null;
  private tick = 0;
  private speed: 1 | 4 = 1;
  private playing = false;
  private rafId: number | null = null;
  private lastTime: number | null = null;
  private carry = 0;
  mode: Mode = 'empty';
  private readonly onTheme = () => this.redraw();
  /** What the last draw drew, and with which colours (tests read these). */
  drawn: { tick: number; items: DrawItem[]; palette: Palette } | null = null;

  constructor(root: HTMLElement, deps: ViewerDeps = {}) {
    this.root = root;
    // The defaults come last: an option passed as undefined must not hide them.
    this.deps = {
      ...deps,
      readToken: deps.readToken ?? ((name) => getComputedStyle(document.documentElement).getPropertyValue(name)),
      raf: deps.raf ?? ((cb) => requestAnimationFrame(cb)),
      cancelRaf: deps.cancelRaf ?? ((id) => cancelAnimationFrame(id)),
    };
    root.classList.add('viewer');
    this.status = el('div', { class: 'viewer-status' });
    this.statusText = el('p', { class: 'viewer-status-text' });
    this.cancelBtn = el('button', { type: 'button' }, 'Cancel');
    this.againBtn = el('button', { type: 'button' }, 'Run again');
    this.status.append(this.statusText, this.cancelBtn, this.againBtn);
    // Focusable, so the keys of AC-19 work on it; its name says how.
    this.canvas = el('canvas', { class: 'viewer-canvas', role: 'img', tabindex: '0', 'aria-label': 'The replay of the match. Space plays and pauses, the arrows step a tick, Home and End go to the first and last tick.' });
    // role="status" names it for assistive technology and in an accessibility snapshot (AC-75); it is polite.
    this.live = el('p', { class: 'viewer-live', role: 'status', 'aria-live': 'polite' });
    this.controls = el('div', { class: 'viewer-controls', role: 'group', 'aria-label': 'Replay controls' });
    // The name holds the visible "1" (AC-75: axe's label-content-name-mismatch); the arrow is a picture of the direction.
    this.backBtn = el('button', { type: 'button', 'aria-label': 'Back 1 tick' }, '◀ 1');
    this.playBtn = el('button', { type: 'button', 'aria-label': 'Play' }, 'Play');
    this.fwdBtn = el('button', { type: 'button', 'aria-label': 'Forward 1 tick' }, '1 ▶');
    this.speedBtn = el('button', { type: 'button', 'aria-label': 'Speed 1x, press for 4x' }, '1x');
    this.scrub = el('input', { type: 'range', min: '0', max: '0', value: '0', step: '1', 'aria-label': 'Tick' });
    this.tickLabel = el('span', { class: 'viewer-tick', 'aria-hidden': 'true' });
    this.visionSelect = el('select', { class: 'viewer-vision', 'aria-label': 'Vision overlay' });
    for (const [value, label] of VISION_CHOICES) this.visionSelect.append(el('option', { value }, label));
    const visionLabel = el('label', { class: 'viewer-vision-label' }, 'Vision ');
    visionLabel.append(this.visionSelect);
    this.controls.append(this.backBtn, this.playBtn, this.fwdBtn, this.speedBtn, this.scrub, this.tickLabel, visionLabel);
    root.append(this.status, this.canvas, this.live, this.controls);
    root.addEventListener('keydown', (ev) => this.onKey(ev));

    this.cancelBtn.addEventListener('click', () => this.deps.onCancel?.());
    this.againBtn.addEventListener('click', () => this.deps.onRunAgain?.());
    this.playBtn.addEventListener('click', () => (this.playing ? this.pause() : this.play()));
    this.backBtn.addEventListener('click', () => this.stepBy(-1));
    this.fwdBtn.addEventListener('click', () => this.stepBy(1));
    this.speedBtn.addEventListener('click', () => this.setSpeed(this.speed === 1 ? 4 : 1));
    this.scrub.addEventListener('input', () => this.seek(Number(this.scrub.value)));
    this.visionSelect.addEventListener('change', () => this.setVision(this.visionSelect.value === 'a' ? 0 : this.visionSelect.value === 'b' ? 1 : null));
    document.addEventListener('hw-themechange', this.onTheme);
    this.setEmpty();
  }

  private showStatus(text: string, opts: { cancel?: boolean; again?: boolean; error?: boolean }): void {
    this.statusText.textContent = text;
    this.status.hidden = false;
    this.status.classList.toggle('viewer-error', !!opts.error);
    this.status.setAttribute('role', opts.error ? 'alert' : 'status');
    this.cancelBtn.hidden = !opts.cancel;
    this.againBtn.hidden = !opts.again;
  }

  setEmpty(text = EMPTY_TEXT): void {
    this.pause();
    this.mode = 'empty';
    this.showStatus(text, {});
    this.canvas.hidden = true;
    this.controls.hidden = true;
    this.live.textContent = '';
  }

  setRunning(): void {
    this.pause();
    this.mode = 'running';
    this.showStatus(RUNNING_TEXT, { cancel: true });
    this.canvas.hidden = true;
    this.controls.hidden = true;
    this.live.textContent = '';
  }

  /** A failed run, in plain words, with Run again (AC-20) when this viewer has a way to run again (R5.1-9 (4)). */
  setError(text: string): void {
    this.pause();
    this.mode = 'error';
    this.showStatus(text, { again: this.deps.onRunAgain !== undefined, error: true });
    this.canvas.hidden = true;
    this.controls.hidden = true;
    this.live.textContent = '';
  }

  /**
   * AC-19's keys, with the focus on the canvas or the viewer itself: Space plays and pauses, the arrows step one tick,
   * Home and End go to the first and last tick. A focused button, the scrub bar and the vision list keep their own keys.
   */
  onKey(ev: KeyboardEvent): void {
    if (this.mode !== 'replay' || !this.states) return;
    const t = ev.target as HTMLElement | null;
    if (t && t !== this.canvas && t !== this.root && /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
    // A key with Alt, Ctrl or Meta is the browser's (Alt+Left is Back); Shift+Space too, and a held Space does not
    // toggle again on every repeat (R6a.1-4 (1)).
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if ((ev.key === ' ' || ev.key === 'Spacebar') && ev.shiftKey) return;
    // A held Space toggles once; its repeats are still the viewer's, so the page does not scroll on each (R6a.2-1).
    if ((ev.key === ' ' || ev.key === 'Spacebar') && ev.repeat) {
      ev.preventDefault();
      return;
    }
    if (ev.key === ' ' || ev.key === 'Spacebar') {
      if (this.playing) this.pause();
      else this.play();
    }
    else if (ev.key === 'ArrowLeft') this.stepBy(-1);
    else if (ev.key === 'ArrowRight') this.stepBy(1);
    else if (ev.key === 'Home') this.stepBy(-this.tick);
    else if (ev.key === 'End') this.stepBy(this.states.last - this.tick);
    else return;
    ev.preventDefault();
  }

  show(replay: Replay, states: TickStates): void {
    this.pause();
    this.replay = replay;
    this.states = states;
    this.mode = 'replay';
    this.status.hidden = true;
    this.canvas.hidden = false;
    this.controls.hidden = false;
    this.scrub.max = String(states.last);
    this.seek(0);
  }

  get currentTick(): number {
    return this.tick;
  }

  get lastTick(): number {
    return this.states?.last ?? 0;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get currentSpeed(): 1 | 4 {
    return this.speed;
  }

  /** The vision overlay: null for none, or the side whose view is shown (AC-18). */
  setVision(side: Side | null): void {
    this.vision = side;
    this.visionSelect.value = side === null ? 'none' : side === 0 ? 'a' : 'b';
    this.redraw();
  }

  get currentVision(): Side | null {
    return this.vision;
  }

  /** The state drawn at the current tick. */
  stateNow(): GameState | null {
    return this.states ? this.states.at(this.tick) : null;
  }

  seek(t: number): void {
    if (!this.states) return;
    this.tick = Math.max(0, Math.min(this.states.last, Math.trunc(t)));
    this.redraw();
  }

  stepBy(d: number): void {
    this.pause();
    this.seek(this.tick + d);
  }

  setSpeed(s: 1 | 4): void {
    this.speed = s;
    this.speedBtn.textContent = `${s}x`;
    this.speedBtn.setAttribute('aria-label', s === 1 ? 'Speed 1x, press for 4x' : 'Speed 4x, press for 1x');
  }

  play(): void {
    if (!this.states || this.playing) return;
    if (this.tick >= this.states.last) this.seek(0);
    this.playing = true;
    // The tick play starts on was just said (by the seek, a step or the pause), so the first line while playing waits
    // its second like the others: a restart from the end says one line, not two in 30 ms (Manager's minor (b)).
    this.startQuiet = true;
    this.lastTime = null;
    this.carry = 0;
    this.playBtn.textContent = 'Pause';
    this.playBtn.setAttribute('aria-label', 'Pause');
    this.rafId = this.deps.raf((t) => this.frame(t));
  }

  /** Stops the viewer and its theme listener, for a page that mounts a viewer of its own and then goes (a match page). */
  dispose(): void {
    this.pause();
    document.removeEventListener('hw-themechange', this.onTheme);
  }

  pause(): void {
    this.playing = false;
    if (this.rafId !== null) this.deps.cancelRaf(this.rafId);
    this.rafId = null;
    this.playBtn.textContent = 'Play';
    this.playBtn.setAttribute('aria-label', 'Play');
    // On a pause the line says the tick it stopped on.
    if (this.mode === 'replay' && this.states) this.say(true);
  }

  /** The live region's line for the tick shown; while playing, at most once every LIVE_EVERY_MS. */
  private say(now = false): void {
    if (!this.states) return;
    if (!now && this.playing && this.frameNow !== null && this.startQuiet) {
      this.startQuiet = false;
      this.liveAt = this.frameNow;
      return;
    }
    if (!now && this.playing && this.frameNow !== null && this.frameNow - this.liveAt < LIVE_EVERY_MS) return;
    this.live.textContent = tickSummary(this.states.at(this.tick), this.states.last);
    if (this.playing && this.frameNow !== null) this.liveAt = this.frameNow;
  }

  /** One animation frame: advances by the ticks the elapsed time is worth at the current speed. */
  frame(now: number): void {
    if (!this.playing || !this.states) return;
    if (this.lastTime !== null) {
      this.carry += ((now - this.lastTime) * TICKS_PER_SECOND * this.speed) / 1000;
      const whole = Math.floor(this.carry);
      if (whole > 0) {
        this.carry -= whole;
        this.frameNow = now;
        this.seek(this.tick + whole);
      }
    }
    this.lastTime = now;
    if (this.tick >= this.states.last) {
      this.pause();
      return;
    }
    this.rafId = this.deps.raf((t) => this.frame(t));
  }

  redraw(): void {
    if (!this.states || this.mode !== 'replay') return;
    const state = this.states.at(this.tick);
    const items = drawList(state, this.vision);
    const palette = paletteFrom(this.deps.readToken);
    const cell = Math.max(8, Math.min(20, Math.floor(640 / state.map.width)));
    if (this.canvas.width !== state.map.width * cell) this.canvas.width = state.map.width * cell;
    if (this.canvas.height !== state.map.height * cell) this.canvas.height = state.map.height * cell;
    const ctx = this.canvas.getContext('2d');
    if (ctx) paint(ctx, items, palette, cell);
    this.drawn = { tick: this.tick, items, palette };
    this.scrub.value = String(this.tick);
    this.tickLabel.textContent = `Tick ${this.tick} of ${this.states.last}`;
    this.canvas.dataset.tick = String(this.tick);
    this.canvas.dataset.vision = this.visionSelect.value;
    this.say();
    this.deps.onTickShown?.(this.tick);
  }

  get shownReplay(): Replay | null {
    return this.replay;
  }
}
