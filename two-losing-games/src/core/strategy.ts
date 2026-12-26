/**
 * A pattern's strategy form (SPEC section 3): its shortest repeating unit, rotated to the alphabetically first
 * rotation. `BBA`, `BAB` and `ABBABB` all give `ABB`. Rotations and repeats play the same game in the long run, so they
 * have the same exact drift; the list of patterns tried and the goals are kept by strategy form.
 */

/** The shortest unit whose repeats make the pattern. */
export function shortestUnit(pattern: string): string {
  const n = pattern.length;
  for (let len = 1; len < n; len++) {
    if (n % len !== 0) continue;
    const unit = pattern.slice(0, len);
    if (unit.repeat(n / len) === pattern) return unit;
  }
  return pattern;
}

/** The alphabetically first rotation (A before B). */
export function firstRotation(pattern: string): string {
  let best = pattern;
  for (let i = 1; i < pattern.length; i++) {
    const r = pattern.slice(i) + pattern.slice(0, i);
    if (r < best) best = r;
  }
  return best;
}

export function strategyForm(pattern: string): string {
  if (!/^[AB]{1,20}$/.test(pattern)) throw new Error(`not a pattern: ${pattern}`);
  return firstRotation(shortestUnit(pattern));
}

/** True when `pattern` is already its own strategy form. */
export function isStrategyForm(pattern: string): boolean {
  return /^[AB]{1,20}$/.test(pattern) && strategyForm(pattern) === pattern;
}

/**
 * Every strategy form of 1 to `max` letters, in alphabetical order: the binary Lyndon words, by Duval's algorithm
 * (each is generated once, in time proportional to the count).
 */
export function allStrategyForms(max: number): string[] {
  const out: string[] = [];
  const w: number[] = [-1];
  while (w.length > 0) {
    w[w.length - 1]++;
    out.push(w.map((c) => (c === 0 ? 'A' : 'B')).join(''));
    const m = w.length;
    while (w.length < max) w.push(w[w.length - m]);
    while (w.length > 0 && w[w.length - 1] === 1) w.pop();
  }
  return out;
}
