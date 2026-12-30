// The game's analytics events (AC-33; S3-2, D-48): numbers only, never a network.
//
// The deploy adds `<script defer src="/hw-events.js">` to the page, after the
// app's module script, and that script defines `window.hintwise.track`. The
// app never defines it (hw-events.js does nothing when it is already there),
// and sends nothing when it is missing: a local build, a blocked script, or a
// browser that asks not to be tracked.

export type GameEvent =
  | { readonly name: 'hole_solved'; readonly props: { readonly wires: number } }
  | { readonly name: 'hole_par'; readonly props: { readonly wires: number } }
  | { readonly name: 'card_copied'; readonly props: { readonly holes: number } }
  | { readonly name: 'card_opened'; readonly props: { readonly holes: number } };

type Track = (name: string, props: Record<string, number>) => void;

/** Sends one event through `window.hintwise.track`, if the deploy's script has defined it. */
export function sendEvent(win: Window, event: GameEvent): void {
  const track = (win as unknown as { hintwise?: { track?: unknown } }).hintwise?.track;
  if (typeof track !== 'function') return;
  try {
    (track as Track)(event.name, { ...event.props });
  } catch {
    // An analytics failure never stops the game.
  }
}

/** The part of a document the gate reads. */
export interface DocumentLike {
  readonly readyState: DocumentReadyState;
  addEventListener(type: 'DOMContentLoaded', listener: () => void, options?: AddEventListenerOptions): void;
}

/**
 * Runs work after `DOMContentLoaded`, by which time the deferred hw-events.js
 * has run. `readyState` cannot tell: it is already "interactive" while the
 * app's module runs, before the event (PLAN.md, Notes for Builder). So the
 * gate listens from the module's top level and keeps a flag; "complete" means
 * the event has passed.
 */
export function contentLoadedGate(doc: DocumentLike): (work: () => void) => void {
  let loaded = doc.readyState === 'complete';
  const waiting: (() => void)[] = [];
  if (!loaded) {
    doc.addEventListener(
      'DOMContentLoaded',
      () => {
        loaded = true;
        waiting.splice(0).forEach((work) => work());
      },
      { once: true },
    );
  }
  return (work) => {
    if (loaded) work();
    else waiting.push(work);
  };
}

/** The page's own gate, made while the module first runs. */
export const afterContentLoaded = contentLoadedGate(document);
