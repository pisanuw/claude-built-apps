/**
 * Entry: the light and dark switch first (its element is in index.html's top bar), then the stylesheet as a file
 * (Vite links it in the head, after the theme snippet), then the page; the sign-in module after it, in its own chunk.
 */
import './lib/hw-theme.js';
import './styles.css';
import { Account, sessionHint, takeRoute, watchPresses } from './ui/account';
import { startApp } from './ui/app';
import { localKey } from './ui/progress-store';

const main = document.getElementById('app');
if (!main) throw new Error('index.html needs <main id="app">');
// Back from Google, which returns to the address without its route (AC-35).
takeRoute(window);
const account = new Account(window, localKey(window), { known: !sessionHint(window, import.meta.env.VITE_SUPABASE_URL as string | undefined) });
startApp(main, window, account);
const slot = document.getElementById('signin');
if (slot) {
  watchPresses(slot, account, window);
  void import('./signin').then(({ startSignIn }) => account.attach(startSignIn(slot)));
}
