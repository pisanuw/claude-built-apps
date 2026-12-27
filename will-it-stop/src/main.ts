/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before the page draws), the stylesheet as a
 * file (Vite links it in the head, after the theme snippet), then the page, for the guest at once. The crowd counts
 * go to the Data API with the anon key only (AC-28). With the public Supabase values, sign-in loads next
 * (signin-boot.ts) and takes over when a person is signed in (AC-39, AC-40).
 */
import './lib/hw-theme.js';
import './styles.css';
import { crowdFor } from './lib/crowd';
import { browserStore } from './lib/day-store';
import { supabaseEnv } from './lib/supabase-env';
import { startSession } from './ui/session';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');
const session = startSession({ root, store: browserStore(), app: { crowd: crowdFor(import.meta.env) } });
if (supabaseEnv()) void import('./signin-boot').then((m) => session.attach(m.signIn));
