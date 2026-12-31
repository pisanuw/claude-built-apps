/**
 * The round's sounds (AC-28), all made by the oscillator: no audio file, no request. The context is created, or
 * resumed, only by `unlock()`, which the page calls inside a click ("Start round", "Play again", "Start <team>'s
 * round"); every other call plays on the context that exists, or does nothing. With sound off, or with no
 * `AudioContext` on the device, nothing is created and nothing is played, and no error reaches the page.
 */
export type AudioContextCtor = new () => AudioContext;

export interface Sound {
  /** Inside a user gesture: makes the context, or resumes it. */
  unlock(): void;
  setOn(on: boolean): void;
  tick(): void;
  correct(): void;
  pass(): void;
  end(): void;
  /** Closes the context, so it holds no audio thread after the round screen is left (R2.1-3). */
  close(): void;
}

interface Note {
  /** Seconds after now. */
  at: number;
  dur: number;
  freq: number;
  /** Frequency at the end, for a slide. */
  to?: number;
  type: OscillatorType;
  gain: number;
}

export const SOUNDS: Record<'tick' | 'correct' | 'pass' | 'end', Note[]> = {
  tick: [{ at: 0, dur: 0.05, freq: 1200, type: 'square', gain: 0.08 }],
  // A rising chime: two notes, the second a fifth above.
  correct: [
    { at: 0, dur: 0.12, freq: 660, type: 'sine', gain: 0.25 },
    { at: 0.1, dur: 0.2, freq: 990, type: 'sine', gain: 0.25 },
  ],
  pass: [{ at: 0, dur: 0.25, freq: 220, to: 180, type: 'triangle', gain: 0.3 }],
  end: [{ at: 0, dur: 0.6, freq: 140, type: 'sawtooth', gain: 0.25 }],
};

export function createSound(getCtor: () => AudioContextCtor | undefined, on: boolean): Sound {
  let ctx: AudioContext | null = null;
  let enabled = on;

  const play = (notes: Note[]) => {
    if (!enabled || !ctx) return;
    try {
      const t0 = ctx.currentTime;
      for (const n of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = n.type;
        osc.frequency.setValueAtTime(n.freq, t0 + n.at);
        if (n.to !== undefined) osc.frequency.linearRampToValueAtTime(n.to, t0 + n.at + n.dur);
        gain.gain.setValueAtTime(n.gain, t0 + n.at);
        gain.gain.linearRampToValueAtTime(0, t0 + n.at + n.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0 + n.at);
        osc.stop(t0 + n.at + n.dur);
      }
    } catch {
      /* a device that refuses a sound plays the round silently */
    }
  };

  return {
    unlock() {
      if (!enabled) return;
      try {
        if (!ctx) {
          const Ctor = getCtor();
          if (!Ctor) return;
          ctx = new Ctor();
        }
        // Safari also has 'interrupted' (a call, the lock screen): resume anything but running or closed (R2.1-3).
        if (ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => undefined);
      } catch {
        ctx = null;
      }
    },
    setOn(v) {
      enabled = v;
    },
    tick: () => play(SOUNDS.tick),
    correct: () => play(SOUNDS.correct),
    pass: () => play(SOUNDS.pass),
    end: () => play(SOUNDS.end),
    close() {
      const c = ctx;
      ctx = null;
      if (!c) return;
      try {
        void c.close().catch(() => undefined);
      } catch {
        /* already gone */
      }
    },
  };
}

/** The browser's constructor, or undefined (older Safari has only the prefixed one). */
export function browserAudioContext(win: Window): AudioContextCtor | undefined {
  const w = win as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext;
}
