/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before the page draws), the stylesheet as a
 * file (Vite links it in the head, after the theme snippet), then the page, for the guest at once. The crowd counts
 * go to the Data API with the anon key only (AC-28). With the public Supabase values, sign-in loads next
 * (signin-boot.ts) and takes over when a person is signed in (AC-39, AC-40). With a sign-in stored, the first page
 * waits for it (R5.1-4).
 */
import './lib/hw-theme.js';
import './styles.css';
import { crowdFor } from './lib/crowd';
import { browserStore } from './lib/day-store';
import { signInStored, supabaseEnv } from './lib/supabase-env';
import { startSession } from './ui/session';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');
const env = supabaseEnv();
// With a sign-in stored, the first page waits for it, so a signed-in player's first bet is never the guest's (R5.1-4).
const session = startSession({ root, store: browserStore(), app: { crowd: crowdFor(import.meta.env), signInOffered: env !== null }, signInStored: signInStored(env) });
if (env)
  void import('./signin-boot').then(
    (m) => session.attach(m.signIn),
    () => session.release(),
  );
