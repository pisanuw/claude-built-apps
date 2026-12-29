/**
 * A small element builder. Every text from a deck or a person goes in as text (a Text node or textContent), never as
 * markup (AC-74 scans src/ for innerHTML and its kin in milestone 5).
 */
import { drawable } from '../core/kidsafe';

export type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

/** A button that runs `onClick`, with a class and attributes. */
export function button(label: Child, onClick: () => void, attrs: Record<string, string | boolean | undefined> = {}): HTMLButtonElement {
  const b = el('button', { type: 'button', ...attrs }, label);
  b.addEventListener('click', onClick);
  return b;
}

/**
 * A held Enter or Space repeats its keydown: on a button the repeats are cancelled, so it acts once (S3-4, R1.1-3).
 * A held key in a text box types as it always does (R2.1-10). Each screen listens with it in the capture phase.
 */
export function ignoreHeldKey(e: KeyboardEvent): void {
  if (e.repeat && (e.key === 'Enter' || e.key === ' ') && (e.target as Element | null)?.closest?.('button')) e.preventDefault();
}

/**
 * A mode's round starting and ending (AC-69, AC-75): the page sends `deck_started` and, for a shared deck, counts the
 * play at the start, and sends `round_finished` at the end. Neither may hold up or break the round.
 */
export interface RoundEvents {
  started(): void;
  finished(): void;
}

/** A screen of the page: its node, a call once it is in the document (to measure), and a clean-up on leaving. */
export interface Screen {
  node: HTMLElement;
  mounted?(): void;
  dispose(): void;
  /** True while the screen holds something a person is writing that a change of screen would lose (R5b.F1-1). */
  busy?(): boolean;
  /** A Save waits for the editor while this busy screen stays (Manager's note on D-157): the screen says so. */
  saveWaiting?(action: 'save' | 'share'): void;
}

/**
 * TR-sad-1: a text box never keeps a direction control that reorders what is drawn (U+202A to U+202E, U+2066 to
 * U+2069). Listen with it in the capture phase on a screen's node, so it runs before the box's own listener: the
 * controls are taken out and the caret stays where it was, so the box shows what the check reads.
 */
export function scrubInput(e: Event): void {
  const box = e.target;
  if (!(box instanceof HTMLInputElement) && !(box instanceof HTMLTextAreaElement)) return;
  const v = box.value;
  const clean = drawable(v);
  if (clean === v) return;
  const before = drawable(v.slice(0, box.selectionStart ?? v.length)).length;
  box.value = clean;
  box.setSelectionRange(before, before);
}
