/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before the header is drawn), the stylesheet as a
 * file (Vite links it in the head, after the theme snippet), then the page. Sign-in and the database are used only
 * when the build has the Supabase values (deploy/target.yml); a build without them shows the page signed out.
 */
import './lib/hw-theme.js';
import './styles.css';
import { mountSignIn, onAuth } from './lib/auth';
import { SupabaseApi } from './lib/api';
import { getSupabase, hasSupabase } from './lib/supabase';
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

const live = hasSupabase();
mountApp(root, {
  onPerson: live ? (cb) => void onAuth((u) => cb(u ? { id: u.id, email: u.email ?? null } : null)) : (cb) => cb(null),
  // Row level security keeps every call to what the signed-in person may see (the client carries their token).
  apiFor: () => new SupabaseApi(getSupabase()),
  mountSignIn: live ? (el) => void mountSignIn(el) : null,
  storage: tabStore,
});
