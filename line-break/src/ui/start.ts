/**
 * Starts the page (src/main.ts calls it; the tests call it with fakes): the return from a sign-in that left the page
 * (AC-51), the app, the sign-in controls at the right of the top bar (AC-48) and who is signed in.
 *
 * With the Supabase values (`live`), the template's `mountSignIn` and `onAuth` run on the app's client, and the
 * account is the person's own rows. Without them (the preview build and its Playwright runs), the same buttons are
 * drawn with a client that signs nobody in and makes no request.
 */
import { mountSignIn, onAuth, type AuthClient, type SignInOptions } from '../lib/auth';
import { deleteAccountControl } from '../lib/account';
import type { AccountApi } from '../lib/account-api';
import { previewAuthClient, previewSendLink } from '../lib/preview';
import { openReturnRoute, rememberRoute } from '../lib/return-route';
import { localStore } from '../lib/store';
import { makeCtx, mountApp, type App, type Ctx, type CtxDeps } from './app';

export interface StartDeps {
  /** The live client, or none for the preview build. */
  readonly client?: AuthClient;
  readonly account?: AccountApi | null;
  /** More options for the sign-in controls (tests pass fakes). */
  readonly signIn?: Omit<SignInOptions, 'client'>;
  readonly ctx?: Omit<CtxDeps, 'account' | 'accountControl'>;
  readonly storage?: () => Storage | null;
  readonly win?: Window;
}

export interface Started {
  readonly ctx: Ctx;
  readonly app: App;
  readonly stop: () => void;
}

export function startApp(doc: Document, deps: StartDeps = {}): Started {
  const win = deps.win ?? window;
  const storage = deps.storage ?? (() => win.localStorage);
  const main = doc.getElementById('main');
  const signin = doc.getElementById('signin');
  if (!main || !signin) throw new Error('index.html needs <main id="main"> and <div id="signin">');

  openReturnRoute(win, storage);
  const remember = () => rememberRoute(win.location.hash, storage);
  signin.addEventListener('click', remember, true);

  const client = deps.client;
  const ctx = makeCtx(localStore(storage), {
    storage,
    ...deps.ctx,
    account: client ? (deps.account ?? null) : null,
    accountControl: (onDone) => deleteAccountControl({ ...(client ? { client } : {}), ...deps.signIn?.deleteOptions, onDone }),
  });
  const app = mountApp(main, ctx, win);
  let stopAuth = () => {};
  let unmount: () => void;
  if (client) {
    unmount = mountSignIn(signin, { ...deps.signIn, client });
    stopAuth = onAuth((user) => ctx.cloud.setPerson(user ? { id: user.id, email: user.email ?? null } : null), client);
  } else {
    unmount = mountSignIn(signin, { profileClient: false, sendLink: previewSendLink, completeFromUrl: false, storage: null, ...deps.signIn, client: previewAuthClient() });
    ctx.cloud.setPerson(null);
  }
  return {
    ctx,
    app,
    stop: () => {
      stopAuth();
      unmount();
      app.destroy();
      signin.removeEventListener('click', remember, true);
    },
  };
}
