/**
 * AC-21 (the tilt machine on synthetic samples) and AC-22 (the word's upright turn). The build has no phone to record
 * from, so a generator makes the samples: a physical hold (the phone's axes in the room), turned by the tilt angle
 * about the screen's horizontal axis, read back as `deviceorientation`'s beta and gamma by the W3C decomposition
 * (R = Rz(alpha) Rx(beta) Ry(gamma)), with up to 3 degrees of noise on each angle.
 */
import { describe, expect, it } from 'vitest';
import { elevation, TILT, TiltMachine, uprightRotation, type Sensitivity, type TiltEvent, type TiltSample } from '../src/core/tilt';
import { seeded } from '../src/core/random';

type V = [number, number, number];
const RAD = Math.PI / 180;
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Turns v by `deg` about the room's east axis (x): positive turns the screen's normal (0,-1,0) towards the floor. */
const aboutEast = (v: V, deg: number): V => {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return [v[0], c * v[1] - s * v[2], s * v[1] + c * v[2]];
};

/**
 * A hold: the device's top (y) and the screen's normal (z) in the room (x east, y north, z up). The viewers stand to
 * the south, facing the screen; "left" is their left (west).
 */
interface Hold {
  name: string;
  y: V;
  z: V;
  /** The counter-clockwise turn, on a page that does not turn (angle 0), that makes the word upright. */
  turnAt0: number;
}
const FACING: V = [0, -1, 0];
const HOLDS: Hold[] = [
  { name: 'portrait, upright', y: [0, 0, 1], z: FACING, turnAt0: 0 },
  { name: 'landscape, top edge to the left (at the forehead)', y: [-1, 0, 0], z: FACING, turnAt0: 270 },
  { name: 'landscape, top edge to the right (at the forehead)', y: [1, 0, 0], z: FACING, turnAt0: 90 },
  { name: 'portrait, upside down', y: [0, 0, -1], z: FACING, turnAt0: 180 },
];

/** beta and gamma for the device axes x, y, z given in the room. */
function anglesOf(x: V, y: V, z: V): { beta: number; gamma: number } {
  // The third row of R: the room's up in the device's axes.
  const [r31, r32, r33] = [x[2], y[2], z[2]];
  let gamma = Math.atan2(-r31, r33);
  let cb = Math.hypot(r31, r33);
  if (r33 < 0) {
    gamma = Math.atan2(r31, -r33);
    cb = -cb;
  }
  return { beta: Math.atan2(r32, cb) / RAD, gamma: gamma / RAD };
}

function sampleAt(hold: Hold, tiltDeg: number, t: number, noise: () => number): TiltSample {
  const y = aboutEast(hold.y, tiltDeg);
  const z = aboutEast(hold.z, tiltDeg);
  const { beta, gamma } = anglesOf(cross(y, z), y, z);
  return { t, beta: beta + noise(), gamma: Math.max(-90, Math.min(89.999, gamma + noise())) };
}

/** A smooth path of tilt angles (positive: the screen to the floor), sampled at `hz`. */
function path(segments: [number, number][], hz: number): { t: number; deg: number }[] {
  // segments: [target angle, ms to reach it], from 0; cosine easing between points.
  const out: { t: number; deg: number }[] = [];
  let t = 0;
  let from = 0;
  const step = 1000 / hz;
  let clock = 0;
  for (const [to, ms] of segments) {
    for (; clock < t + ms; clock += step) {
      const k = (clock - t) / ms;
      out.push({ t: clock, deg: from + (to - from) * (1 - Math.cos(Math.PI * k)) / 2 });
    }
    t += ms;
    from = to;
  }
  return out;
}

/** n deliberate tilts to `peak` and back, with a rest at upright between them. */
const tilts = (n: number, peak: number): [number, number][] => {
  const segs: [number, number][] = [[0, 600]];
  for (let i = 0; i < n; i++) segs.push([peak, 350], [peak, 150], [0, 400], [0, 500]);
  return segs;
};

function run(machine: TiltMachine, hold: Hold, segs: [number, number][], hz: number, noiseDeg: number, seed = 1): TiltEvent[] {
  const rng = seeded(seed);
  const noise = () => (rng() * 2 - 1) * noiseDeg;
  const events: TiltEvent[] = [];
  for (const p of path(segs, hz)) {
    const e = machine.feed(sampleAt(hold, p.deg, p.t, noise));
    if (e) events.push(e);
  }
  return events;
}

const LANDSCAPE = HOLDS.slice(1, 3);

describe('AC-21 the tilt machine', () => {
  it('reads the elevation of the screen normal as asin(cos(beta) cos(gamma))', () => {
    expect(elevation(0, 0)).toBeCloseTo(90);
    expect(elevation(180, 0)).toBeCloseTo(-90);
    expect(elevation(90, 0)).toBeCloseTo(0);
    expect(elevation(60, 0)).toBeCloseTo(30);
    expect(elevation(0, 60)).toBeCloseTo(30);
    expect(elevation(120, 0)).toBeCloseTo(-30);
    expect(elevation(Math.acos(0.5) / RAD, Math.acos(0.8) / RAD)).toBeCloseTo(Math.asin(0.4) / RAD);
    // The generator agrees: a hold turned by d degrees has elevation -d.
    for (const h of HOLDS) for (const d of [-60, -20, 0, 35, 70]) {
      const s = sampleAt(h, d, 0, () => 0);
      expect(elevation(s.beta!, s.gamma!), `${h.name} ${d}`).toBeCloseTo(-d, 2);
    }
  });

  for (const hz of [20, 50, 60]) {
    for (const hold of LANDSCAPE) {
      it(`${hz} samples a second, ${hold.name}, 3 degrees of noise: 10 down tilts give 10 Correct, 10 up tilts 10 Pass`, () => {
        for (const seed of [1, 2, 3]) {
          expect(run(TiltMachine.of('normal'), hold, tilts(10, 60), hz, 3, seed)).toEqual(Array(10).fill('correct'));
          expect(run(TiltMachine.of('normal'), hold, tilts(10, -60), hz, 3, seed)).toEqual(Array(10).fill('pass'));
        }
        // Mixed, in order.
        const mixed: [number, number][] = [[0, 600], ...tilts(1, 55).slice(1), ...tilts(1, -55).slice(1), ...tilts(1, 55).slice(1)];
        expect(run(TiltMachine.of('normal'), hold, mixed, hz, 3)).toEqual(['correct', 'pass', 'correct']);
      });
    }
  }

  it('fires at each sensitivity’s threshold below or above horizontal: Sensitive 25, Normal 35, Firm 45', () => {
    const hold = HOLDS[1];
    const cases: [Sensitivity, number][] = [
      ['sensitive', 25],
      ['normal', 35],
      ['firm', 45],
    ];
    for (const [s, deg] of cases) {
      expect(TILT.thresholds[s]).toBe(deg);
      expect(run(TiltMachine.of(s), hold, tilts(3, deg + 1), 60, 0), `${s} just past`).toEqual(['correct', 'correct', 'correct']);
      expect(run(TiltMachine.of(s), hold, tilts(3, -(deg + 1)), 60, 0)).toEqual(['pass', 'pass', 'pass']);
      expect(run(TiltMachine.of(s), hold, tilts(3, deg - 1), 60, 0), `${s} just short`).toEqual([]);
      expect(run(TiltMachine.of(s), hold, tilts(3, -(deg - 1)), 60, 0)).toEqual([]);
    }
    // A Normal tilt to 40 is enough for Sensitive and Normal, not for Firm.
    expect(run(TiltMachine.of('sensitive'), hold, tilts(2, 40), 50, 0)).toHaveLength(2);
    expect(run(TiltMachine.of('firm'), hold, tilts(2, 40), 50, 0)).toHaveLength(0);
  });

  it('a sequence that never reaches the threshold gives none, with the noise', () => {
    for (const hz of [20, 50, 60]) for (const seed of [4, 5, 6]) {
      expect(run(TiltMachine.of('normal'), HOLDS[1], tilts(10, 28), hz, 3, seed)).toEqual([]);
      expect(run(TiltMachine.of('normal'), HOLDS[2], tilts(10, -28), hz, 3, seed)).toEqual([]);
    }
  });

  it('a signal that jitters across the threshold between 33 and 37 degrees gives one event', () => {
    const m = TiltMachine.of('normal');
    const hold = HOLDS[1];
    const events: TiltEvent[] = [];
    let t = 0;
    for (let i = 0; i < 30; i++, t += 20) if (m.feed(sampleAt(hold, 0, t, () => 0))) events.push('correct');
    for (let i = 0; i < 300; i++, t += 20) {
      const e = m.feed(sampleAt(hold, i % 2 ? 33 : 37, t, () => 0));
      if (e) events.push(e);
    }
    expect(events).toEqual(['correct']);
  });

  it('after an event nothing fires until the elevation is back within 15 degrees and 500 ms have passed', () => {
    const hold = HOLDS[1];
    const at = (m: TiltMachine, deg: number, t: number) => m.feed(sampleAt(hold, deg, t, () => 0));
    // Back to 20 degrees (not within 15), then down again: nothing.
    let m = new TiltMachine(35);
    at(m, 0, 0);
    expect(at(m, 50, 100)).toBe('correct');
    expect(at(m, 20, 700)).toBeNull();
    expect(at(m, 50, 900)).toBeNull();
    expect(at(m, 14, 1500)).toBeNull();
    expect(at(m, 50, 1600)).toBe('correct');
    // Back within 15 at once, but down again before 500 ms: nothing; then after 500 ms it fires.
    m = new TiltMachine(35);
    at(m, 0, 0);
    expect(at(m, 50, 100)).toBe('correct');
    expect(at(m, 0, 200)).toBeNull();
    expect(at(m, 50, 450)).toBeNull();
    expect(at(m, 50, 599)).toBeNull();
    expect(at(m, 50, 600)).toBe('correct');
    // Readings without both angles change nothing.
    expect(m.feed({ t: 2000, beta: null, gamma: 10 })).toBeNull();
    expect(m.feed({ t: 2001, beta: Number.NaN, gamma: 0 })).toBeNull();
  });

  it('a phone flat on a table for 5 seconds before the round fires nothing until it has come back within 15 degrees', () => {
    for (const [beta, gamma] of [
      [0, 0],
      [180, 0],
      [2, -1],
      [-178, 3],
    ]) {
      const m = TiltMachine.of('sensitive');
      for (let t = 0; t < 5000; t += 20) expect(m.feed({ t, beta, gamma }), `${beta},${gamma}`).toBeNull();
      // Picked up face down then held up: the first reading near horizontal arms it, and only then a tilt counts.
      expect(m.feed({ t: 5020, beta: 100, gamma: 0 })).toBeNull();
      expect(m.feed({ t: 5600, beta: 125, gamma: 0 })).toBe('correct');
    }
    // reset() disarms it as at the start.
    const m = TiltMachine.of('normal');
    m.feed({ t: 0, beta: 90, gamma: 0 });
    m.reset();
    expect(m.feed({ t: 1000, beta: 140, gamma: 0 })).toBeNull();
  });
});

describe('AC-22 the word turned upright', () => {
  it('a table of 12 holds: the same physical turn whatever the screen angle, once it is taken out', () => {
    let rows = 0;
    for (const hold of HOLDS) {
      for (const angle of [0, 90, 270]) {
        const s = sampleAt(hold, 0, 0, () => 0);
        const turn = uprightRotation(s, angle);
        // The page's own up is `angle` clockwise from the device's top; the word turns counter-clockwise on the page.
        const expected = (((hold.turnAt0 + angle) % 360) + 360) % 360;
        expect(turn, `${hold.name} at ${angle}`).toBe(expected);
        expect(((turn - angle) % 360 + 360) % 360, `${hold.name}: the physical turn`).toBe(hold.turnAt0);
        // Tilted 20 degrees either way, and with noise, it is the same.
        const rng = seeded(rows + 11);
        for (const d of [-20, 20]) expect(uprightRotation(sampleAt(hold, d, 0, () => (rng() * 2 - 1) * 3), angle)).toBe(expected);
        rows++;
      }
    }
    expect(rows).toBe(12);
  });

  it('near flat the ceiling is not in the screen’s plane, and the last answer stays', () => {
    for (const last of [0, 90, 180, 270] as const) {
      expect(uprightRotation({ t: 0, beta: 1, gamma: 2 }, 0, last)).toBe(last);
      expect(uprightRotation({ t: 0, beta: 179, gamma: -2 }, 90, last)).toBe(last);
      expect(uprightRotation(sampleAt(HOLDS[1], 75, 0, () => 0), 0, last)).toBe(last);
      expect(uprightRotation({ t: 0, beta: null, gamma: null }, 0, last)).toBe(last);
    }
    // Just inside the limit it reads the ceiling.
    expect(uprightRotation(sampleAt(HOLDS[1], 65, 0, () => 0), 0, 0)).toBe(270);
  });

  it('near a diagonal the last answer stays; past 55 degrees from it the nearest quarter turn is taken', () => {
    const portrait = HOLDS[0];
    // Roll the phone about its normal: the ceiling moves round the screen.
    const rolled = (deg: number) => {
      const c = Math.cos(deg * RAD);
      const s = Math.sin(deg * RAD);
      const y: V = [-s * 1, 0, c];
      return sampleAt({ ...portrait, y }, 0, 0, () => 0);
    };
    expect(uprightRotation(rolled(50), 0, 0)).toBe(0);
    expect(uprightRotation(rolled(60), 0, 0)).toBe(270);
    expect(uprightRotation(rolled(40), 0, 270)).toBe(270);
    expect(uprightRotation(rolled(30), 0, 270)).toBe(0);
    expect(uprightRotation(rolled(-60), 0, 0)).toBe(90);
  });

  it('the app never calls screen.orientation.lock', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
    for (const f of walk('src')) expect(readFileSync(f, 'utf8'), f).not.toMatch(/orientation\s*\.\s*lock|lockOrientation/);
  });
});
