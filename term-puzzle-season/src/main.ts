/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before the header is drawn), the stylesheet as a
 * file (Vite links it in the head, after the theme snippet), then the page. Sign-in and the database are used only
 * when the build has the Supabase values (deploy/target.yml); a build without them shows the page signed out.
 */
import './lib/hw-theme.js';
import './styles.css';
import { mountSignIn, onAuth } from './lib/auth';
import { SupabaseApi } from './lib/api';
import { dataClient, freshToken, refreshedToken, SessionBox, type SessionSource } from './lib/data-client';
import { getSupabase, supabaseEnv } from './lib/supabase';
import { mountApp } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');

const tabStore = (() => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
})();

const env = supabaseEnv();
const live = env !== null;
// The session each auth callback hands over, kept for the person's own Data API client (review R1.F1-1).
const sessions = new SessionBox();
mountApp(root, {
  onPerson: live
    ? (cb) =>
        void onAuth((u, s) => {
          sessions.set(u?.id ?? null, s?.access_token ?? null);
          cb(u ? { id: u.id, email: u.email ?? null } : null);
        })
    : (cb) => cb(null),
  // Row level security keeps every call to what the signed-in person may see: the client carries their token, from
  // the callback's session, and never another person's.
  apiFor: (p) =>
    new SupabaseApi(
      dataClient(
        env as NonNullable<typeof env>,
        () => freshToken(sessions, p.id, getSupabase() as unknown as SessionSource),
        undefined,
        // A request refused for an expired token is sent once more with a refreshed one (review R2.3-2).
        (refused) => refreshedToken(sessions, p.id, getSupabase() as unknown as SessionSource, refused),
      ),
    ),
  // The shared board, for a visitor who is not signed in: the anon key only, which reaches shared_board and nothing else.
  publicApi: live ? new SupabaseApi(dataClient(env as NonNullable<typeof env>, () => null)) : null,
  mountSignIn: live ? (el) => void mountSignIn(el) : null,
  storage: tabStore,
});
