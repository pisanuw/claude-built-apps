/** A random source in [0, 1): the round engine and the shuffles take one, so tests pass a seeded one. */
export type Rng = () => number;

/** mulberry32: a small seeded generator for tests and for replaying a round. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The browser's own random source, seeded from crypto when it is there. */
export function browserRng(cryptoObj: Pick<Crypto, 'getRandomValues'> | null = globalThis.crypto ?? null): Rng {
  if (cryptoObj) {
    const buf = new Uint32Array(1);
    cryptoObj.getRandomValues(buf);
    return seeded(buf[0]);
  }
  return Math.random;
}

/** A shuffled copy (Fisher-Yates). */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
