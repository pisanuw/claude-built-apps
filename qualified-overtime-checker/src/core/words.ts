/** A count and its noun, singular for one: count(1, 'line') is "1 line", count(2, 'bonus', 'bonuses') is "2 bonuses". */
export function count(n: number, noun: string, plural = `${noun}s`): string {
  return `${n} ${n === 1 ? noun : plural}`;
}

/** The verb form that agrees with a count: agree(1, 'was', 'were') is "was". */
export function agree(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}
