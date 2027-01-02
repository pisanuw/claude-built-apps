/**
 * Entry point: the theme switch, the styles, and the app over the one shared supabase-js client (the template's
 * src/lib/supabase.ts). Without the public Supabase values (a preview build) the page shows the signed-out home only.
 */
import './lib/hw-theme.js';
import './styles.css';
import { mountSignIn } from './lib/auth';
import { getSupabase, hasSupabase } from './lib/supabase';
import { makeBackend } from './app/backend';
import { authSource } from './app/auth-source';
import { App } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');

let storage: Storage | null = null;
try {
  storage = window.localStorage;
} catch {
  storage = null;
}

const client = hasSupabase() ? getSupabase() : null;
new App({
  root,
  backend: client ? makeBackend(client, (path, init) => fetch(path, init)) : null,
  auth: client ? authSource(client) : null,
  storage,
  win: window,
  now: () => Date.now(),
  mountSignIn: client ? (slot) => void mountSignIn(slot, { client }) : undefined,
}).start();
