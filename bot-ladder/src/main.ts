/** Starts the page. The light and dark switch is defined first, before the header is drawn. */
import './lib/hw-theme.js';
import './styles.css';
import { defaultRedirect, mountSignIn, onAuth, signInWithGoogle } from './lib/auth';
import { supabaseStore, type StoreClient } from './lib/store';
import { getSupabase, hasSupabase } from './lib/supabase';
import { mountApp, type AccountDeps } from './ui/app';
import { workerRunner } from './ui/runner';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');

// Sign-in, Save and My bots appear only in a build with the public Supabase values (deploy/target.yml); preview builds stay offline.
const account: AccountDeps | undefined = hasSupabase()
  ? {
      onPerson: (cb) => void onAuth((u) => cb(u ? { id: u.id, email: u.email ?? null } : null)),
      storeFor: (id) => supabaseStore(getSupabase() as unknown as StoreClient, id),
      signInWithGoogle: () => void signInWithGoogle(defaultRedirect()),
      openEmailCode: () => (document.querySelector('#signin button.hw-signin-magic') as HTMLButtonElement | null)?.click(),
    }
  : undefined;

mountApp(root, {
  runMatch: workerRunner(),
  mountSignIn: hasSupabase() ? (el) => void mountSignIn(el) : undefined,
  account,
});
