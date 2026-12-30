/**
 * Loads the signed-in layer (src/ui/account.ts, with the sign-in library) after the first drawing, in its own chunk
 * (AC-38, AC-44). When the chunk cannot be fetched or does not start (the connection dropped after the puzzle arrived),
 * the header's place for sign-in says so, so a player who came to sign in is not left with an empty place; playing is
 * not affected (R4.1-5, D-65).
 */
import type { App } from './app';

export const SIGN_IN_LOAD_FAILED = 'Sign-in could not load. Reload the page to try again.';

type AccountModule = Pick<typeof import('./account'), 'mountAccount'>;

export function startAccount(app: App, root: HTMLElement, load: () => Promise<AccountModule> = () => import('./account')): Promise<void> {
  return load()
    .then((m) => void m.mountAccount(app, root))
    .catch(() => {
      const slot = root.querySelector<HTMLElement>('.signin-slot');
      if (!slot) return;
      const p = document.createElement('p');
      p.className = 'signin-failed';
      p.textContent = SIGN_IN_LOAD_FAILED;
      slot.replaceChildren(p);
    });
}
