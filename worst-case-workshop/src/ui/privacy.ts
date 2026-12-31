/**
 * SPEC section 5, "Personal data": the rows the About page shows word for word under "What is stored" (AC-16 the
 * milestone 1 rows; milestone 5 adds its rows), then the paragraph under that table (CR-3, launch: what the sign-in
 * itself keeps in this browser). Each row's five sentences are, in order: kept until, deleted by, who can see it, in
 * the export, processors. HANDOFF.md lists the file or migration that bears out each sentence.
 */

export interface PrivacyRow {
  name: string;
  sentences: [keptUntil: string, deletedBy: string, whoSees: string, inExport: string, processors: string];
}

export const PRIVACY_M1: PrivacyRow[] = [
  {
    name: 'Your cards and best in this browser',
    sentences: [
      "They are kept in this browser until you clear this site's data.",
      "Clearing this site's data in your browser removes your cards, your best and your light or dark choice.",
      'Only people who use this browser can see them, unless you save them to your account or share a link to them.',
      '"Download my data" holds them only if you saved them to your account.',
      'Netlify serves the page and, like any web host, sees the address each request comes from; your cards are not sent to it, and they leave this browser only if you save them to your account or share a link to them.',
    ],
  },
  {
    name: 'Visit counts',
    sentences: [
      'They are kept with no set end date.',
      'They cannot be picked out and deleted for one person, because they hold no name, email or IP address and cannot be linked from one day to the next.',
      'Nobody sees them as yours: HintWise sees totals, counted without cookies.',
      'No download holds them, because they are not tied to you.',
      'Supabase stores the counts.',
    ],
  },
];

/** Milestone 5's rows (AC-33), word for word from SPEC section 5. */
export const PRIVACY_M5: PrivacyRow[] = [
  {
    name: 'Your email and name',
    sentences: [
      'They are kept until you delete your account; a record of each emailed-code request, with the address and IP hashed, is kept for 30 days. This browser also keeps some things for the sign-in, named at the end of this section.',
      '"Delete my account" removes them; if your sign-in is also used by an app outside HintWise, the sign-in itself stays and the page tells you to email support@hintwise.org.',
      'You and HintWise admins can see your email and your name.',
      'They are not in the download: they belong to your sign-in, shared by all HintWise apps.',
      'Supabase stores them (US East); Google signs you in if you choose Google; Resend emails the code; Cloudflare checks the sign-in form when a check is needed.',
    ],
  },
  {
    name: 'When you used the app',
    sentences: [
      'It is kept until you press "Delete all my data" or delete your account.',
      '"Delete all my data" or "Delete my account" removes it; if you keep using the app signed in, a new visit record starts.',
      'You and HintWise admins can see when you first and last used the app.',
      'It is in the download.',
      'Supabase stores it (US East).',
    ],
  },
  {
    name: 'Arrangements saved to your account',
    sentences: [
      'They are kept until you delete them or your account.',
      '"Delete" on a row, "Delete all my data" or "Delete my account" removes them.',
      'You and HintWise admins can see your saved arrangements.',
      'They are in the download.',
      'Supabase stores them (US East).',
    ],
  },
  {
    name: 'Arrangements saved in this browser',
    sentences: [
      'They are kept in this browser until you delete them, also after you sign out.',
      '"Delete" on a row, "Delete all my data" when signed in, or clearing this site\'s data removes them.',
      'Only people who use this browser can see them.',
      'They are not in the download, which holds what your account keeps.',
      'They are not sent anywhere unless you copy them to your account.',
    ],
  },
];

/**
 * SPEC section 5, the paragraph under the "Personal data" table (CR-3, launch; AC-33, AC-41), word for word: what the
 * sign-in itself keeps in this browser. About shows it after the six rows, at the end of "What is stored"; the README
 * prints it after the rows. Borne out by `src/lib/auth.ts` (`hintwise.browserId`, `hintwise.signInCodeAt`, Google's
 * PKCE start), `src/lib/account.ts` (the sign-outs), `src/lib/supabase.ts` (PKCE, the default storage key) and
 * @supabase/auth-js 2.121.0 (`_saveSession`, `_removeSession`, `storePKCEVerifier`); HANDOFF.md lists each sentence.
 */
export const PRIVACY_SIGN_IN =
  'Signing in also keeps a few things in this browser. While you are signed in, it keeps your sign-in, until you press "Sign out" or "Delete my account", or the page finds that the sign-in has ended. That is your email address, your account\'s id, the keys that keep you signed in, how you signed in, the account\'s dates (such as when it was made and last signed in), your name and picture address where the account has them and, if you have used Google sign-in, Google\'s own id for you. After you sign in with Google it can also hold a key that Google issued for your basic profile, until the sign-in is next renewed or you sign out. Asking for a code by email keeps a random id for this browser. The id is sent with each request for a code and each code you type, and the sign-in service uses it against abuse. The 30-day record of code requests holds it only in hashed form. The id stays after "Sign out" and after "Delete my account", until you clear this site\'s data. The time a code was last emailed to you is kept until your next sign-in, or until you clear this site\'s data. Pressing "Sign in with Google" keeps a one-time value that checks Google\'s answer. It stays, whether or not you finish signing in, until you clear this site\'s data or sign out after any sign-in.';
