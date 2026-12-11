/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before
 * the header is drawn), the stylesheet as a file (Vite links it in the head,
 * after the theme snippet), then the page. Sign-in mounts only when the build
 * has the Supabase values (deploy/target.yml); `vite preview` and the
 * Playwright walkthrough run without them.
 */
import './lib/hw-theme.js';
import './styles.css';
import { mountSignIn } from './lib/auth';
import { hasSupabase } from './lib/supabase';
import { mountApp } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');

mountApp(root, {
  mountSignIn: hasSupabase()
    ? (el) => {
        mountSignIn(el);
      }
    : null,
});
