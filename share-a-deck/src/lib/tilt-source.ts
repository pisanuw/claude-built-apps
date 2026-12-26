/**
 * Where tilt readings come from (AC-23, AC-25): the `deviceorientation` listener and iOS Safari's permission. The
 * listener exists only while tilt is on, and is added once. `requestPermission` (iOS) is called only by `turnOn()`,
 * which the page calls inside the click handler of "Turn on tilt", synchronously, so the click counts as the gesture
 * Safari asks for. Where it does not exist (Android, desktop) nothing is asked. A device that sends no reading within
 * 2 seconds of turning on is told so, and tilt goes off.
 */
import type { TiltSample } from '../core/tilt';

export const TILT_WORDS = {
  on: 'Tilt is on. Hold the phone to your forehead.',
  refused: 'Tilt is off. Use the buttons.',
  silent: 'This device did not send tilt readings. Use the buttons.',
} as const;

export const NO_READING_MS = 2000;

type Permission = 'granted' | 'denied' | 'default' | string;
export type OrientationCtor = { requestPermission?: () => Promise<Permission> };

export interface TiltEnv {
  win: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  /** `window.DeviceOrientationEvent`, read when asked, or undefined. */
  orientation: () => OrientationCtor | undefined;
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (h: unknown) => void;
  /** The page's document: the 2 seconds count only while it is shown (R2.1-5). */
  doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
}

export type TiltStatus = 'off' | 'asking' | 'on';

export interface TiltSource {
  readonly status: TiltStatus;
  /** Call inside a click handler. Asks for permission where the device asks, then listens. */
  turnOn(): void;
  /** Stops listening at once. `words` says why, when it is not the person's own choice. */
  turnOff(words?: string): void;
  dispose(): void;
}

export interface TiltCallbacks {
  sample(s: TiltSample): void;
  /** The status changed; `words` is the sentence for the page, or '' for none. */
  change(status: TiltStatus, words: string): void;
}

export function createTiltSource(env: TiltEnv, cb: TiltCallbacks): TiltSource {
  let status: TiltStatus = 'off';
  let listening = false;
  let heard = false;
  let watchdog: unknown = null;
  let generation = 0;

  const onEvent = (e: Event) => {
    const { beta, gamma } = e as DeviceOrientationEvent;
    if (typeof beta !== 'number' || typeof gamma !== 'number') return;
    if (!heard) {
      heard = true;
      clearWatchdog();
    }
    cb.sample({ t: env.now(), beta, gamma });
  };
  // A hidden page gets no readings, so the 2 seconds count only while it is shown (R2.1-5, R2.2-2): while the check
  // runs, hiding the page stops its timer and showing it again starts a fresh 2 seconds.
  let watching = false;
  const onVisibility = () => {
    if (status !== 'on' || heard) return;
    if (env.doc.visibilityState === 'hidden') stopTimer();
    else if (watchdog === null) startTimer();
  };
  const stopTimer = () => {
    if (watchdog !== null) env.clearTimeout(watchdog);
    watchdog = null;
  };
  const clearWatchdog = () => {
    stopTimer();
    if (watching) env.doc.removeEventListener('visibilitychange', onVisibility);
    watching = false;
  };
  const startTimer = () => {
    watchdog = env.setTimeout(() => {
      watchdog = null;
      if (status !== 'on' || heard) return;
      // Hidden without its event yet (a browser that runs a hidden page's late timer first): the event starts it again.
      if (env.doc.visibilityState === 'hidden') return;
      api.turnOff(TILT_WORDS.silent);
    }, NO_READING_MS);
  };
  const startWatchdog = () => {
    if (!watching) {
      watching = true;
      env.doc.addEventListener('visibilitychange', onVisibility);
    }
    if (env.doc.visibilityState !== 'hidden') startTimer();
  };
  const listen = () => {
    if (listening) return;
    listening = true;
    env.win.addEventListener('deviceorientation', onEvent);
  };
  const unlisten = () => {
    if (!listening) return;
    listening = false;
    env.win.removeEventListener('deviceorientation', onEvent);
  };
  const set = (s: TiltStatus, words: string) => {
    status = s;
    cb.change(s, words);
  };
  const begin = () => {
    heard = false;
    listen();
    set('on', TILT_WORDS.on);
    clearWatchdog();
    startWatchdog();
  };

  const api: TiltSource = {
    get status() {
      return status;
    },
    turnOn() {
      if (status !== 'off') return;
      const ctor = env.orientation();
      const ask = ctor && typeof ctor.requestPermission === 'function' ? ctor.requestPermission : null;
      if (!ask) {
        begin();
        return;
      }
      const mine = ++generation;
      let answer: Promise<Permission>;
      try {
        answer = ask.call(ctor);
      } catch {
        set('off', TILT_WORDS.refused);
        return;
      }
      set('asking', '');
      Promise.resolve(answer).then(
        (p) => {
          if (mine !== generation || status !== 'asking') return;
          if (p === 'granted') begin();
          else set('off', TILT_WORDS.refused);
        },
        () => {
          if (mine !== generation || status !== 'asking') return;
          set('off', TILT_WORDS.refused);
        },
      );
    },
    turnOff(words = '') {
      generation++;
      clearWatchdog();
      unlisten();
      if (status !== 'off' || words) set('off', words);
    },
    dispose() {
      generation++;
      clearWatchdog();
      unlisten();
      status = 'off';
    },
  };
  return api;
}
