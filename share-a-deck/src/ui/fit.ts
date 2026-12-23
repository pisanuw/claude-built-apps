/**
 * Shrinks text to fit its box (the print sheet's words, AC-44; the classroom screen's word and clue, AC-39). Each
 * element takes the largest size of `steps` at which it does not overflow; the sizes are written for every element
 * that still overflows, then all are read again, so the browser lays the page out once a step, not once an element.
 * An element that still overflows at the last step gets the class `break`, which lets a long word break anywhere,
 * and is fitted again from the first step, so a word too long for any line breaks at the largest size that fits
 * rather than at the smallest. One that overflows even so keeps the last step.
 */
export type Overflows = (el: HTMLElement) => boolean;

/** True when the content is wider or taller than the box (the scroll sizes against the client sizes). */
export const overflows: Overflows = (e) => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight;

export function fitText(els: readonly HTMLElement[], steps: readonly number[], unit: 'pt' | 'px', over: Overflows = overflows): Map<HTMLElement, number> {
  const size = new Map<HTMLElement, number>();
  // The last word's permission to break never stays on the next one, even with nothing to try (R3.1-6).
  for (const e of els) e.classList.remove('break');
  if (steps.length === 0) return size;
  const broken = new Set<HTMLElement>();
  for (const e of els) {
    e.style.fontSize = `${steps[0]}${unit}`;
    size.set(e, 0);
  }
  let pending = [...els];
  while (pending.length) {
    const tooBig = pending.filter((e) => over(e));
    pending = [];
    for (const e of tooBig) {
      let i = size.get(e)! + 1;
      if (i >= steps.length) {
        if (broken.has(e)) continue;
        // No size fits without breaking a word: allow breaks, and start again from the largest size.
        broken.add(e);
        e.classList.add('break');
        i = 0;
      }
      size.set(e, i);
      e.style.fontSize = `${steps[i]}${unit}`;
      pending.push(e);
    }
  }
  return new Map([...size].map(([e, i]) => [e, steps[i]]));
}
