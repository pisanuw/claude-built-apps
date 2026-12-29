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
import type { RuleApi } from '../lib/rule-api';
import type { TeachApi } from '../lib/teach-api';
import { mountSoundButton } from '../lib/sound';
import type { Person } from '../lib/cloud';
import { previewAuthClient, previewSendLink } from '../lib/preview';
import { forgetRoute, openReturnRoute, rememberRoute } from '../lib/return-route';
import { localStore } from '../lib/store';
import { makeCtx, mountApp, type App, type Ctx, type CtxDeps } from './app';

/** The person a session names: its id, email and name (AC-53's file). */
export function personOf(user: { id: string; email?: string | null; user_metadata?: Record<string, unknown> }): Person {
  const name = user.user_metadata?.full_name;
  return { id: user.id, email: user.email ?? null, name: typeof name === 'string' && name.trim() ? name : null };
}

export interface StartDeps {
  /** The live client, or none for the preview build. */
  readonly client?: AuthClient;
  readonly account?: AccountApi | null;
  /** The account, given the access token of the session onAuth last delivered (R3.1-14); used over `account`. */
  readonly accountFor?: (token: () => string | null) => AccountApi;
  /** The saved rule's calls (AC-65), given the same token as `accountFor`. */
  readonly rulesFor?: (token: () => string | null) => RuleApi;
  /** The instructor's calls (AC-68, AC-71), given the same token: always sent with it, never without (D-99). */
  readonly teachFor?: (token: () => string | null) => TeachApi;
  /** More options for the sign-in controls (tests pass fakes). */
  readonly signIn?: Omit<SignInOptions, 'client'>;
  readonly ctx?: Omit<CtxDeps, 'account' | 'accountControl' | 'rules' | 'teach'>;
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
  // Only the two presses that start a sign-in which can leave the page note where to come back to (R3.1-6, D-85):
  // "Sign in with Google", and sending the email form (the code's email also holds a link).
  const remember = (e: Event) => {
    const t = e.target instanceof Element ? e.target : null;
    const emailForm = e.type === 'submit' && !!t?.querySelector('input[type="email"]');
    if (emailForm || (e.type === 'click' && t?.closest('.hw-signin-google'))) rememberRoute(win.location.hash, storage);
  };
  signin.addEventListener('click', remember, true);
  signin.addEventListener('submit', remember, true);

  const client = deps.client;
  let token: string | null = null;
  const account = deps.accountFor ? deps.accountFor(() => token) : (deps.account ?? null);
  const ctx = makeCtx(localStore(storage), {
    storage,
    ...deps.ctx,
    account: client ? account : null,
    rules: client && deps.rulesFor ? deps.rulesFor(() => token) : null,
    teach: client && deps.teachFor ? deps.teachFor(() => token) : null,
    accountControl: (onDone) => deleteAccountControl({ ...(client ? { client } : {}), ...deps.signIn?.deleteOptions, onDone }),
  });
  const app = mountApp(main, ctx, win);
  // The header's sound button (AC-74), written statically in index.html.
  const soundButton = doc.getElementById('sound');
  const stopSound = soundButton ? mountSoundButton(soundButton, ctx.sound) : () => undefined;
  // Any change of person on this page (a code typed here, a sign-out, another tab's change) ends the note's use.
  const offPerson = ctx.cloud.on((e) => {
    if (e === 'person') forgetRoute(storage);
  });
  let stopAuth = () => {};
  let unmount: () => void;
  if (client) {
    unmount = mountSignIn(signin, { ...deps.signIn, client });
    stopAuth = onAuth((user, session) => {
      token = session?.access_token ?? null;
      ctx.cloud.setPerson(user ? personOf(user) : null);
    }, client);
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
      signin.removeEventListener('submit', remember, true);
      offPerson();
      stopSound();
    },
  };
}
