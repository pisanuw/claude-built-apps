/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before
 * the header is drawn), the stylesheet as a file (Vite links it in the head,
 * after the theme snippet), then the page. Sign-in, Save and "My models"
 * mount only when the build has the Supabase values (deploy/target.yml);
 * `vite preview` and the Playwright walkthrough run without them.
 *
 * Before the page is drawn, a route kept before leaving for Google's sign-in
 * is put back (AC-55, src/ui/return-route.ts).
 */
import './lib/hw-theme.js';
import './styles.css';
import { defaultRedirect, mountSignIn, onAuth, signInWithGoogle } from './lib/auth';
import { SupabaseAdmin, SupabaseModels, SupabaseShared, waitForSession } from './lib/models';
import { getSupabase, hasSupabase } from './lib/supabase';
import { mountApp, openEmailPanel, type AccountDeps } from './ui/app';
import { rememberRoute, restoreRoute } from './ui/return-route';

const tabStore = (() => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
})();
restoreRoute(tabStore, location, (url) => history.replaceState(history.state, '', url));

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');

/** The person whose session this tab's client holds now (M5a-O1: another tab's sign-in can be heard first). */
const sessionUser = async (): Promise<string | null> => (await getSupabase().auth.getSession()).data.session?.user.id ?? null;

const account: AccountDeps | null = hasSupabase()
  ? {
      onPerson: (cb) => void onAuth((u) => cb(u ? { id: u.id, email: u.email ?? null } : null)),
      // Row level security keeps every call to the signed-in person's rows (the client carries their token).
      repoFor: (id) => waitForSession(new SupabaseModels(getSupabase()), id, sessionUser),
      // A shared model is read with whatever this tab holds: the anon key signed out, the person's token signed in.
      shared: () => new SupabaseShared(getSupabase()),
      adminFor: (id) => waitForSession(new SupabaseAdmin(getSupabase()), id, sessionUser),
      signInWithGoogle: () => {
        rememberRoute(tabStore, location.hash);
        void signInWithGoogle(defaultRedirect());
      },
      openEmailCode: () => openEmailPanel(),
    }
  : null;

mountApp(root, {
  account,
  tabStorage: tabStore,
  // The top bar's Google button keeps the route too, as the Save prompt's does (AC-55).
  mountSignIn: hasSupabase()
    ? (el) => {
        mountSignIn(el, { beforeGoogle: () => rememberRoute(tabStore, location.hash) });
      }
    : null,
});
