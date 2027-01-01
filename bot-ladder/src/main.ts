/** Starts the page. The light and dark switch is defined first, before the header is drawn. */
import './lib/hw-theme.js';
import './styles.css';
import { defaultRedirect, mountSignIn, onAuth, signInWithGoogle } from './lib/auth';
import { hubClient, supabaseLadder } from './lib/ladder';
import { personStores } from './lib/person-client';
import type { StoreClient } from './lib/store';
import { getSupabase, hasSupabase, supabaseEnv } from './lib/supabase';
import { openEmailPanel } from './ui/account';
import { mountApp, type AccountDeps } from './ui/app';
import { rememberRoute, restoreRoute } from './ui/return-route';
import { workerRunner } from './ui/runner';

const tabStore = (() => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
})();
// The page the person left for Google's sign-in from (R2.1-8 (2)).
restoreRoute(tabStore, location, (url) => history.replaceState(history.state, '', url));

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');

// Sign-in, Save and My bots appear only in a build with the public Supabase values (deploy/target.yml); preview builds stay offline.
const env = supabaseEnv();
const account: AccountDeps | undefined = env
  ? {
      onPerson: (cb) => void onAuth((u) => cb(u ? { id: u.id, email: u.email ?? null } : null)),
      // `storeFor` and `ladderFor`: each request carries that person's own token or is not sent.
      ...personStores(getSupabase, env),
      signInWithGoogle: () => {
        rememberRoute(tabStore, location.hash);
        void signInWithGoogle(defaultRedirect());
      },
      openEmailCode: () => openEmailPanel(),
    }
  : undefined;

// The ladders (milestone 5) as a signed-out visitor reads them: only what is public. The hub's admin routes carry the admin's token.
const ladder = hasSupabase() ? supabaseLadder(getSupabase() as unknown as StoreClient) : undefined;
const hub = hasSupabase()
  ? hubClient(async () => {
      const { data } = await getSupabase().auth.getSession();
      return data.session?.access_token ?? null;
    })
  : undefined;

mountApp(root, {
  runMatch: workerRunner(),
  // This tab's Save press survives a reload (R6b.2-1).
  tabStorage: tabStore,
  // The top bar's Google button keeps the route too (R6b.1-2), as the Save prompt's does.
  mountSignIn: hasSupabase() ? (el) => void mountSignIn(el, { beforeGoogle: () => rememberRoute(tabStore, location.hash) }) : undefined,
  account,
  ladder,
  hub,
});
