/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before the page draws), the stylesheet as a
 * file (Vite links it in the head, after the theme snippet), then the page. Sign-in and the database are used only
 * when the build has the Supabase values (deploy/target.yml); a build without them draws the sign-in buttons with a
 * client that signs nobody in and makes no request (src/lib/preview.ts).
 */
import './lib/hw-theme.js';
import './styles.css';
import { mountSignIn, onAuth } from './lib/auth';
import { previewAuthClient, previewSendLink } from './lib/preview';
import { SupabasePersonStore } from './lib/repository';
import { getSupabase, hasSupabase } from './lib/supabase';
import { readDraft } from './core/deck';
import { mountApp } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');

const live = hasSupabase();
mountApp(root, {
  mountSignIn: live
    ? (el) => void mountSignIn(el)
    : (el) => void mountSignIn(el, { client: previewAuthClient(), profileClient: false, sendLink: previewSendLink, completeFromUrl: false, storage: null }),
  onPerson: live ? (cb) => void onAuth((u) => cb(u ? { id: u.id, email: u.email ?? null } : null)) : (cb) => cb(null),
  storeFor: () => (live ? new SupabasePersonStore(getSupabase()) : null),
  // The `#/draft` routes read the tab's draft only in a build without Supabase env until milestone 4's editor writes
  // it, so the Playwright runs can play and print any deck; a live build has no draft yet.
  draft: live ? undefined : () => readDraft(() => window.sessionStorage),
});
