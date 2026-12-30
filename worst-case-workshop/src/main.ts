/**
 * The page's entry: the theme switch first (so the header's button is defined), the stylesheet, then the app. In a
 * build with the Supabase values, the account (sign-in, the account's list, the admin page) is loaded after the page
 * is drawn, as a module of its own (src/account-boot.ts), so the first script stays small.
 */
import './lib/hw-theme.js';
import './styles.css';
import { mountApp } from './ui/app';

const main = document.getElementById('main');
if (!main) throw new Error('index.html needs <main id="main">');
// Written so that Vite and the minifier fold it: a build without the values has no account module at all.
const live = !!(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
const app = mountApp(main, { accountPending: live });
// A module that cannot be loaded, or a boot that throws before it connects, both give the admin page its error (R6.1-2).
if (live)
  import('./account-boot')
    .then((m) => m.boot(app))
    .catch(() => app.accountFailed());
