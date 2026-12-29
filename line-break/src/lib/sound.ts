/**
 * Optional sound (AC-74): off on the first visit, the choice remembered in this browser (`line-break:sound`). When it is
 * on, placing a break, an overfull line, "Set it" and an optimal result each play a short sound made in the browser
 * with the Web Audio API (an oscillator and a gain envelope, at most 300 ms; no audio file). When it is off, no audio
 * context is ever created. The context is made only inside a press (the sound button, or a press that plays a sound),
 * so nothing plays by itself. Every event a sound marks is also said in words on the page, so nothing is conveyed by
 * sound alone.
 */

export const SOUND_KEY = 'line-break:sound';
/** The longest any sound lasts, in seconds. */
export const MAX_SOUND_S = 0.3;

export type SoundName = 'break' | 'overfull' | 'set' | 'optimal';

/** Each sound: notes of (frequency in Hz, start and length in seconds), a wave and a peak level. */
export const SOUNDS: Record<SoundName, { wave: OscillatorType; peak: number; notes: readonly { hz: number; at: number; len: number }[] }> = {
  // A short tick, like type set in a stick.
  break: { wave: 'triangle', peak: 0.16, notes: [{ hz: 880, at: 0, len: 0.05 }] },
  // A low buzz.
  overfull: { wave: 'square', peak: 0.07, notes: [{ hz: 140, at: 0, len: 0.16 }] },
  // Two notes rising.
  set: { wave: 'triangle', peak: 0.15, notes: [{ hz: 523.25, at: 0, len: 0.09 }, { hz: 659.25, at: 0.09, len: 0.12 }] },
  // Three notes rising, a major chord.
  optimal: { wave: 'sine', peak: 0.18, notes: [{ hz: 659.25, at: 0, len: 0.08 }, { hz: 783.99, at: 0.08, len: 0.08 }, { hz: 1046.5, at: 0.16, len: 0.13 }] },
};

/** How long a sound lasts, in seconds. */
export const soundLength = (name: SoundName): number => Math.max(...SOUNDS[name].notes.map((n) => n.at + n.len));

/** The part of the Web Audio API the sounds use (tests pass a fake). */
export type AudioMaker = new () => Pick<AudioContext, 'currentTime' | 'destination' | 'createOscillator' | 'createGain' | 'state' | 'resume'>;

export class Sound {
  private ctx: InstanceType<AudioMaker> | null = null;
  private memory: boolean | null = null;
  private queue = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly storage: () => Storage | null,
    private readonly maker: () => AudioMaker | null = () => (typeof window !== 'undefined' ? ((window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioMaker }).webkitAudioContext) as AudioMaker | undefined) ?? null : null),
  ) {}

  /** Whether sound is on: off unless this browser chose it. */
  isOn(): boolean {
    try {
      const s = this.storage();
      if (s && this.memory === null) return s.getItem(SOUND_KEY) === 'on';
    } catch {
      // blocked: the page's own choice
    }
    return this.memory === true;
  }

  /** Turns sound on or off and remembers it. Turning it on plays the tick, so the player hears what it does. */
  setOn(on: boolean): void {
    try {
      const s = this.storage();
      if (s) {
        if (on) s.setItem(SOUND_KEY, 'on');
        else s.removeItem(SOUND_KEY);
        this.memory = null;
      } else this.memory = on;
    } catch {
      this.memory = on;
    }
    for (const f of [...this.listeners]) f();
    if (on) this.play('break');
  }

  on(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  /** Whether an audio context was ever made (AC-74: never while sound is off). */
  hasContext(): boolean {
    return this.ctx !== null;
  }

  /**
   * Plays a sound when sound is on; does nothing (and makes no audio context) when it is off. Sounds asked for by one
   * press play one after another (a "Set it" that is optimal: the set sound, then the optimal one).
   */
  play(name: SoundName): void {
    if (!this.isOn()) return;
    if (!this.ctx) {
      const Maker = this.maker();
      if (!Maker) return;
      try {
        this.ctx = new Maker();
      } catch {
        return;
      }
    }
    const ctx = this.ctx;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const spec = SOUNDS[name];
    const start = Math.max(ctx.currentTime, this.queue);
    for (const n of spec.notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = spec.wave;
      osc.frequency.value = n.hz;
      const t0 = start + n.at;
      const t1 = t0 + n.len;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(spec.peak, t0 + Math.min(0.01, n.len / 4));
      gain.gain.exponentialRampToValueAtTime(0.0001, t1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t1);
    }
    this.queue = start + soundLength(name);
  }
}

/** The speaker drawn in the header's sound button: its outline, then waves when on or a cross when off. */
export const SPEAKER = 'M4 9.5h3.5L12 5.5v13l-4.5-4H4z';
export const WAVES = 'M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11';
export const CROSS = 'M16 9.5l5 5M21 9.5l-5 5';

/** The icon as SVG elements (no markup from text). */
export function speakerIcon(doc: Document, on: boolean): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '22', height: '22', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' }))
    svg.setAttribute(k, v);
  for (const d of [SPEAKER, on ? WAVES : CROSS]) {
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/**
 * The header's sound button (written statically in index.html, so the bar does not move when the script arrives):
 * "Sound" with `aria-pressed`, at least 44 x 44 px, hidden in print.
 */
export function mountSoundButton(button: HTMLElement, sound: Sound): () => void {
  const draw = () => {
    const on = sound.isOn();
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('title', on ? 'Sound is on' : 'Sound is off');
    button.querySelector('.sound-icon')?.replaceChildren(speakerIcon(button.ownerDocument, on));
  };
  const press = () => sound.setOn(!sound.isOn());
  button.addEventListener('click', press);
  const off = sound.on(draw);
  draw();
  return () => {
    button.removeEventListener('click', press);
    off();
  };
}
