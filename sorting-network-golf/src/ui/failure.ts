// AC-38: an error while the screen is drawn shows one plain sentence, never a stack trace.
import { SOMETHING_WRONG } from '../core/words';
import { h } from './dom';

/** Replaces the screen with the failure sentence; the error itself is never put in the page. */
export function showFailure(root: HTMLElement): void {
  root.replaceChildren(h('section', { class: 'failure', role: 'alert' }, h('h1', {}, SOMETHING_WRONG)));
}

/**
 * Hands the error to the browser as an uncaught one would be (the console, and the deploy's error count,
 * which keeps up to three, redacted), without throwing it again into the code that drew the screen.
 */
export function report(win: Window, error: unknown): void {
  const reportError = (win as Window & { reportError?: (e: unknown) => void }).reportError;
  if (typeof reportError === 'function') reportError.call(win, error);
  else console.error(error);
}

/** Mounts the app; a failure before its first draw shows the same sentence. */
export function boot(root: HTMLElement, mount: () => void, win: Window = window): void {
  try {
    mount();
  } catch (error) {
    showFailure(root);
    report(win, error);
  }
}
