/**
 * About (`#/about`, AC-41): what is stored, in the words of SPEC section 6's privacy rows marked M2 (with the outbound
 * site, S2-8), the first services sentence, what is exact and what is simulated, and the paradox's source. It never
 * names game B's rule or odds (S2-6), and says nothing about accounts until milestone 4 (AC-52). Once sign-in is there
 * (a build with the Supabase values), it also says each M4 row of the privacy table and the second services sentence.
 */
import { el } from './dom';

export const SERVICES_1 = 'Netlify serves this page, Cloudflare handles its address, and visits are counted without cookies in HintWise\'s database at Supabase.';
export const SERVICES_2 =
  'If you sign in, Supabase keeps your account and your patterns, Resend sends the sign-in code, Cloudflare may check that you are a person, and Google is involved only if you choose Google sign-in.';
/** SPEC section 6's sign-in sentence (AC-58), word for word. */
export const SIGN_IN_SENTENCE = 'When you sign in, the page asks before adding the patterns in this browser to your account.';
/**
 * What signing in does to the patterns kept in this browser, as section 6's row says it from milestone 5 (AC-58, AC-56,
 * S2-4), said on About and My data. "Delete my data in this app" leaves them (AC-57), so it is not named here.
 */
export const SIGNED_OUT_PATTERNS_AT_SIGN_IN = `${SIGN_IN_SENTENCE} If you say yes, they join your account and leave this browser; if your list would pass 500, the ones with the highest drift are added first, the rest are deleted from this browser, and the page says how many did not fit. "Clear the patterns on this device" on My data also deletes them.`;
/** The game's events, said on About (AC-39). */
export const EVENTS_SENTENCE = 'Four game events are counted too: a run\'s length and verdict, a goal solved, the reveal shown and a link copied.';
export const PARADOX_URL = 'https://en.wikipedia.org/wiki/Parrondo%27s_paradox';

/** Section 6's rows marked M4, in plain words (AC-52). */
function accountRows(): HTMLElement[] {
  return [
    el(
      'li',
      {},
      el('strong', {}, 'Your email address and name, if you sign in. '),
      'They are your HintWise account, shared by every HintWise app, and kept at Supabase (US East) until you delete your account with "Delete my account"; if another app on the same sign-in still uses your sign-in, they stay with it, and the page tells you. "Delete my data in this app" leaves them. You and HintWise admins see them. They are not in the download.',
    ),
    el(
      'li',
      {},
      el('strong', {}, 'The patterns you tried, when signed in. '),
      'They are kept at Supabase (US East) until you remove them with "Remove", "Delete my data in this app" or "Delete my account". You see them; HintWise admins see how many you have, not which. They are in the download.',
    ),
    el(
      'li',
      {},
      el('strong', {}, 'When you first and last used this app signed in. '),
      'Kept at Supabase (US East) until you delete them with "Delete my data in this app" or "Delete my account" (they are recorded again if you come back signed in). You and HintWise admins see them. They are in the download.',
    ),
    el(
      'li',
      {},
      el('strong', {}, 'On this device when you sign in. '),
      'Your sign-in, as the sign-in service sends it: your email address, your name and picture address (if your sign-in has them), your account\'s id, how and when you signed in, Google\'s id for you if you have used Google sign-in, and the keys that keep you signed in, sent with your requests to Supabase. "Sign out" removes all of it. While a sign-in is under way, a one-time value that checks its answer, until it is used or you sign out. A random id for this browser, sent with each request for a code and each code you type, which the sign-in service uses against abuse; it stays after "Sign out", until you clear the browser\'s data. The time you last asked for a code, until the code or another way signs you in. The last pattern you ran, while a sign-in takes you away from the page, until it is read or the tab closes. They are not in the download.',
    ),
    el(
      'li',
      {},
      el('strong', {}, 'A record of each request for a sign-in code. '),
      'The address and network are scrambled; it is kept at Supabase (US East) for 30 days and then deleted automatically. Only HintWise sees it. It is not in the download.',
    ),
  ];
}

export function createAbout(options: { signIn?: boolean } = {}): HTMLElement {
  const signIn = options.signIn === true;
  return el(
    'section',
    { class: 'about', 'aria-labelledby': 'about-heading', hidden: true },
    el('h2', { id: 'about-heading', tabindex: -1 }, 'About Two Losing Games'),
    el('p', {}, 'Two coin games that each lose play chips, and a puzzle: find the pattern of switching between them that makes your chips climb. There is no money and no betting.'),
    el('h3', {}, 'What is exact and what is simulated'),
    el(
      'p',
      {},
      'The drift beside every run is exact: it is worked out from the games\' rules, not from a simulation, so it is the same every time you run that pattern. It is the change in chips to expect per 1,000 turns in the long run.',
    ),
    el(
      'p',
      {},
      'The average and the chart are a simulation: 1,000 players each play 1,000 turns from 100 chips, with seeded luck, so the same pattern and the same luck number always draw the same lines. One run\'s luck can hide a small drift; the exact number cannot.',
    ),
    el('h3', {}, 'What is stored'),
    el(
      'ul',
      { class: 'stored' },
      el(
        'li',
        {},
        el('strong', {}, signIn ? 'The patterns you tried, when not signed in. ' : 'The patterns you tried. '),
        signIn
          ? 'They are kept in this browser until you remove them with "Remove" in the list or clear the browser\'s data, or until they join your account. Anyone who uses this browser can see them.'
          : 'They are kept in this browser only, until you remove them with "Remove" in the list or clear the browser\'s data. Anyone who uses this browser can see them.',
        ...(signIn ? [` ${SIGNED_OUT_PATTERNS_AT_SIGN_IN}`] : []),
      ),
      el('li', {}, el('strong', {}, 'Your light or dark choice. '), 'It is kept in this browser until you clear the browser\'s data, and only this browser uses it.'),
      el(
        'li',
        {},
        el('strong', {}, 'Visit counts. '),
        'The page, the site you came from, the kind of device, time on the page, errors, and the name of a site you leave for by a link (its name only). Never a pattern, a name or an email. They are kept in HintWise\'s database (Supabase, US East) with no set end date. They are not tied to you, so they cannot be deleted for one person: the code that marks a visitor changes every day. Only HintWise sees them. ',
        EVENTS_SENTENCE,
      ),
      ...(signIn ? accountRows() : []),
    ),
    signIn
      ? el('p', {}, 'Signed in, "My data" downloads your patterns and visit dates, deletes them, or deletes your account: ', el('a', { href: '#/data' }, 'My data'), '.')
      : el('p', {}, 'None of this can be downloaded from the app.'),
    el('p', {}, SERVICES_1),
    ...(signIn ? [el('p', {}, SERVICES_2)] : []),
    el('h3', {}, 'Where the idea comes from'),
    el('p', {}, 'Two games that lose alone and win together are known as ', el('a', { href: PARADOX_URL }, 'Parrondo\'s paradox'), ', after the physicist Juan Parrondo.'),
    el('p', {}, el('a', { href: '#/' }, 'Back to the game')),
  );
}
