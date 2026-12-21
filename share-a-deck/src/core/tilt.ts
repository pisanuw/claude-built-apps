/**
 * Tilt (AC-21, AC-22): pure, samples in, events out. A sample is what a `deviceorientation` event carries (`beta`
 * and `gamma` in degrees, either may be null on a device with no sensor) and the time it came, in milliseconds.
 *
 * The elevation of the screen's normal is `asin(cos(beta) * cos(gamma))`: +90 with the screen to the ceiling, 0 with
 * the screen upright (the phone held to the forehead, facing the others), -90 with the screen to the floor. A down
 * tilt (the screen towards the floor) is Correct, an up tilt is Pass.
 */
export type Sensitivity = 'sensitive' | 'normal' | 'firm';
export type TiltEvent = 'correct' | 'pass';

export interface TiltSample {
  /** Milliseconds, on any clock that only goes forward. */
  t: number;
  beta: number | null;
  gamma: number | null;
}

export const TILT = {
  /** Degrees from horizontal that fire an event, by sensitivity. */
  thresholds: { sensitive: 25, normal: 35, firm: 45 } as Record<Sensitivity, number>,
  /** After an event (and before the first one), the elevation must come back within this of horizontal. */
  rearmWithin: 15,
  /** ... and this long must have passed since the event. */
  refractoryMs: 500,
  /** Past this elevation the phone is near flat and the ceiling's direction in the screen is not read. */
  flatAbove: 70,
  /** A new upright turn needs the ceiling this far from the last one (45 would flicker at the diagonal). */
  turnHysteresis: 55,
} as const;

const RAD = Math.PI / 180;

/** The elevation of the screen's normal above the horizon, in degrees. */
export function elevation(beta: number, gamma: number): number {
  const z = Math.cos(beta * RAD) * Math.cos(gamma * RAD);
  return Math.asin(Math.max(-1, Math.min(1, z))) / RAD;
}

const usable = (s: TiltSample): s is TiltSample & { beta: number; gamma: number } =>
  typeof s.beta === 'number' && typeof s.gamma === 'number' && Number.isFinite(s.beta) && Number.isFinite(s.gamma);

/**
 * The tilt machine. It starts disarmed, so a phone lying flat before the round fires nothing until it has been held
 * upright; after each event it is disarmed until the elevation has come back within 15 degrees of horizontal and
 * 500 ms have passed. A signal that jitters across the threshold therefore gives one event.
 */
export class TiltMachine {
  private returned = false;
  private lastEventAt = Number.NEGATIVE_INFINITY;

  constructor(readonly threshold: number) {}

  static of(sensitivity: Sensitivity): TiltMachine {
    return new TiltMachine(TILT.thresholds[sensitivity]);
  }

  /** Feeds one sample; returns the event it completes, if any. Samples without both angles are ignored. */
  feed(s: TiltSample): TiltEvent | null {
    if (!usable(s)) return null;
    const e = elevation(s.beta, s.gamma);
    if (!this.returned) {
      if (Math.abs(e) > TILT.rearmWithin) return null;
      this.returned = true;
    }
    if (s.t - this.lastEventAt < TILT.refractoryMs) return null;
    const event: TiltEvent | null = e <= -this.threshold ? 'correct' : e >= this.threshold ? 'pass' : null;
    if (event) {
      this.returned = false;
      this.lastEventAt = s.t;
    }
    return event;
  }

  /** Disarms, as at the start: the phone must be held upright again before the next event (a new round). */
  reset(): void {
    this.returned = false;
  }
}

export type QuarterTurn = 0 | 90 | 180 | 270;

const norm = (deg: number) => ((deg % 360) + 360) % 360;

/**
 * The quarter turn, in degrees counter-clockwise on the page (so "Turned left" is 90 and "Turned right" 270), that
 * makes the word's up point to the real ceiling in the screen's plane. `screenAngle` is `screen.orientation.angle`
 * (0 with the rotation lock on, whatever the hold; 90 or 270 when the page itself turned with the phone). The
 * ceiling's direction in the device's own axes is the last row of the rotation matrix of `deviceorientation`
 * (x = -cos(beta) sin(gamma), y = sin(beta)), measured clockwise from the device's top; the page's own up is
 * `screenAngle` clockwise from the device's top, so the word turns by the difference. Near flat the direction is not
 * defined and the last answer stays; near a diagonal the last answer stays until the ceiling is 55 degrees from it.
 */
export function uprightRotation(sample: TiltSample, screenAngle: number, last: QuarterTurn = 0): QuarterTurn {
  if (!usable(sample)) return last;
  if (Math.abs(elevation(sample.beta, sample.gamma)) > TILT.flatAbove) return last;
  const x = -Math.cos(sample.beta * RAD) * Math.sin(sample.gamma * RAD);
  const y = Math.sin(sample.beta * RAD);
  const ceiling = Math.atan2(x, y) / RAD;
  const wanted = norm((Number.isFinite(screenAngle) ? screenAngle : 0) - ceiling);
  const fromLast = Math.abs(((wanted - last + 540) % 360) - 180);
  if (fromLast <= TILT.turnHysteresis) return last;
  return (norm(Math.round(wanted / 90) * 90) as QuarterTurn);
}
