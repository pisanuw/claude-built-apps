/**
 * A small element builder. Every text from a deck or a person goes in as text (a Text node or textContent), never as
 * markup (AC-74 scans src/ for innerHTML and its kin in milestone 5).
 */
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

/** A screen of the page: its node, a call once it is in the document (to measure), and a clean-up on leaving. */
export interface Screen {
  node: HTMLElement;
  mounted?(): void;
  dispose(): void;
}
