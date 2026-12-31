/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before the page draws), the stylesheet as a
 * file (Vite links it in the head, after the theme snippet), then the page and its hash routes. Sign-in (milestone 4)
 * is a separate module, loaded only by a build with the Supabase values, after the game is drawn (src/signin.ts).
 */
import './lib/hw-theme.js';
import './styles.css';
import { isSignInReturn, takeLast } from './lib/last-run';
import { patternHash, parseRoute } from './core/route';
import { strategyForm } from './core/strategy';
import { mountApp } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');
const session = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};
// Read before the sign-in client takes the code or token out of the address.
const comingBack = isSignInReturn(window.location.search);
// The run kept when a sign-in left the page: shown again only on the way back from it, and removed once read (S2-3).
const last = takeLast(session());
// The same test as src/lib/supabase.ts's supabaseEnv, without importing the client library into this chunk.
// Each value read as `import.meta.env.VITE_…` itself, which the build replaces by its text, or by nothing when the variable
// is absent, so a build without them (empty or absent) folds the test away and carries no sign-in chunk (Manager's
// note on milestone 4).
const supabaseUrl: unknown = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey: unknown = import.meta.env.VITE_SUPABASE_ANON_KEY;
const withSignIn = typeof supabaseUrl === 'string' && supabaseUrl !== '' && typeof supabaseKey === 'string' && supabaseKey !== '';
/** A session the sign-in library keeps (`sb-<project>-auth-token`): someone may be signed in, not yet known. */
const sessionStored = (): boolean => {
  try {
    for (let i = 0; i < localStorage.length; i++) if (/^sb-.+-auth-token$/.test(localStorage.key(i) ?? '')) return true;
  } catch {
    /* a browser that keeps nothing keeps no session either */
  }
  return false;
};
// Until sign-in answers, a load that may be someone's (a stored session, or a sign-in coming back) shows nothing of
// this browser's signed-out patterns (R5.1-5).
const app = mountApp(root, { session, signIn: withSignIn, mayBeSignedIn: withSignIn && (comingBack || sessionStored()) });
if (comingBack && last && parseRoute(window.location.hash).kind === 'home') {
  // The run is shown again (AC-32) but not added by itself: its entry is marked as having run it (D-31), so whoever
  // signs in is asked about it with the rest of this browser's patterns, and it joins only on "Add them" (AC-55, D-69).
  const state = history.state && typeof history.state === 'object' ? (history.state as Record<string, unknown>) : {};
  history.replaceState({ ...state, ran: strategyForm(last.pattern) }, '', `${window.location.pathname}${window.location.search}${patternHash(last.pattern, last.seed)}`);
}
// The first route runs an address's pattern before the first paint, so nothing drawn moves (R6.1-1).
void app.route(window.location.hash, { first: true });
window.addEventListener('hashchange', () => void app.route(window.location.hash));

if (withSignIn) {
  const slot = document.createElement('div');
  slot.className = 'signin-slot';
  const bar = root.querySelector('.top-bar');
  bar?.insertBefore(slot, bar.querySelector('hw-theme-toggle'));
  // A module that fails to load, or loads and then throws as it starts (a misconfigured build), counts as signed out,
  // so runs that waited for sign-in's answer still reach the device (R4.F1-1).
  void import('./signin')
    .then(({ startSignIn }) => app.connect(startSignIn({ slot, shown: () => app.shown(), session })))
    .catch(() => app.signInUnavailable());
}
