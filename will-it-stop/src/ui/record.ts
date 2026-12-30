/**
 * "My record" (`#/stats`: AC-41 to AC-43), the admin panel (`#/admin`: AC-45, AC-46) and the privacy note
 * (`#/privacy`: AC-44). Each screen keeps its own state (loading, error with "Try again", empty, loaded) and asks the
 * page to draw it again when that changes. Names and emails are put in as text, never as markup.
 */
import type { Puzzle } from '../core/bank';
import { MSG } from '../core/messages';
import { mostWrong, percent, statsOf, type Count } from '../core/stats';
import { NotAdmin, type AdminStats, type AdminTally, type AdminUser, type Cloud } from '../lib/cloud';
import { rowKey, type ResultRow } from '../lib/saves';
import { el } from './dom';

export interface RecordDeps {
  /** The signed-in person (id and email), or null for the guest. */
  person: { id: string; email: string | null } | null;
  cloud: Cloud | null;
  bank: readonly Puzzle[];
  /** Today's day number (SPEC section 4). */
  today: () => number;
  /** The rows only this browser holds: the guest's history, or the account's saves still to send. */
  localRows: () => ResultRow[];
  /** Removes this person's copy in this browser (and the account's saves still to send), and starts their records afresh. */
  clearLocal: () => void;
  /** Draws the page again, with the focus on the element `focus` names (a selector), if any. */
  redraw: (focus?: string) => void;
  download: (name: string, text: string) => void;
  now: () => number;
  /** True while a stored sign-in is still being read: both screens wait, reading nothing (R5.1-4). */
  waiting?: () => boolean;
  /** The build has sign-in: a signed-out record says that signing in keeps it on any device (acceptance/m5.md). */
  signInOffered?: boolean;
}

type Loaded<T> = { state: 'idle' } | { state: 'loading' } | { state: 'error' } | { state: 'done'; value: T };

const countWords = (c: Count): string => (c.bets === 0 ? 'none' : `${c.bets}, ${percent(c)}% right`);

export function recordScreens(d: RecordDeps) {
  let stats: Loaded<ResultRow[]> = { state: 'idle' };
  let confirming = false;
  let deleting: 'idle' | 'working' | 'failed' = 'idle';
  let downloadNote = '';
  let admin: Loaded<{ stats: AdminStats; users: AdminUser[]; tallies: AdminTally[] }> | { state: 'refused' } = { state: 'idle' };

  /** The person's rows: the database's and the ones still to send (signed in), or this browser's (signed out). */
  async function readRows(): Promise<ResultRow[]> {
    if (!d.cloud) return d.localRows();
    const saved = await d.cloud.all();
    const keys = new Set(saved.map(rowKey));
    return [...saved, ...d.localRows().filter((r) => !keys.has(rowKey(r)))];
  }

  function loadStats() {
    stats = { state: 'loading' };
    readRows().then(
      (value) => {
        stats = { state: 'done', value };
        d.redraw();
      },
      () => {
        stats = { state: 'error' };
        d.redraw('.record-retry');
      },
    );
  }

  async function download() {
    if (!d.cloud || !d.person) return;
    const said = downloadNote;
    downloadNote = '';
    try {
      const [person, results] = await Promise.all([d.cloud.person(), d.cloud.all()]);
      const file = {
        exported_at: new Date(d.now()).toISOString(),
        email: d.person.email,
        first_seen: person?.first_seen ?? null,
        last_seen: person?.last_seen ?? null,
        results,
      };
      d.download('will-it-stop-my-data.json', JSON.stringify(file, null, 2));
      // An earlier failure's words go once the file is made.
      if (said) d.redraw('.download-button');
    } catch {
      downloadNote = MSG.downloadFailed;
      d.redraw('.download-button');
    }
  }

  async function deleteHistory() {
    deleting = 'working';
    d.redraw();
    try {
      // The browser's copy and the saves still to send go first, so nothing queued is sent after the deletion.
      d.clearLocal();
      if (d.cloud) await d.cloud.deleteAll();
      deleting = 'idle';
      confirming = false;
      stats = { state: 'done', value: [] };
      d.redraw('#stats-heading');
    } catch {
      deleting = 'failed';
      d.redraw('.delete-history');
    }
  }

  function statsBody(): HTMLElement[] {
    if (d.waiting?.()) return [el('p', { class: 'record-loading', role: 'status' }, MSG.readingRecord)];
    if (stats.state === 'idle') loadStats();
    if (stats.state === 'loading' || stats.state === 'idle') return [el('p', { class: 'record-loading', role: 'status' }, MSG.readingRecord)];
    if (stats.state === 'error')
      return [
        el('p', { class: 'record-error', role: 'alert' }, MSG.recordFailed),
        el('button', { type: 'button', class: 'record-retry', onclick: () => (loadStats(), d.redraw('.record-loading')) }, MSG.tryAgain),
      ];
    if (stats.value.length === 0) return [el('p', { class: 'record-empty' }, MSG.noBets), el('a', { href: '#/', class: 'button-link' }, MSG.toToday)];
    const s = statsOf(stats.value, d.bank, d.today());
    const row = (term: string, value: string) => [el('dt', {}, term), el('dd', {}, value)];
    return [
      el(
        'dl',
        { class: 'record-numbers' },
        ...row('Days played', String(s.daysPlayed)),
        ...row('Days in a row with all five bet', String(s.streak)),
        ...row("Best day's chips", s.bestDay === null ? 'none' : String(s.bestDay)),
        ...row("Bets on today's programs", countWords(s.daily)),
        ...row('Bets on "More programs"', countWords(s.more)),
        ...([10, 25, 50] as const).flatMap((k) => row(`Bets at stake ${k}`, countWords(s.stakes[k]))),
      ),
    ];
  }

  /**
   * Signed in, "Download my data" and "Delete my history" are offered once the record is read, with or without rows
   * (AC-42: the file still holds the email and the two times; and this browser may hold a copy of the account's bets
   * that the database no longer has, R5.1-2). Signed out, "Delete my history" is offered when the guest has bets.
   */
  function actions(): HTMLElement[] {
    const out: HTMLElement[] = [];
    const signedIn = Boolean(d.cloud && d.person);
    if (stats.state !== 'done' || (!signedIn && stats.value.length === 0)) return out;
    if (signedIn)
      out.push(
        el(
          'div',
          { class: 'record-download' },
          el('button', { type: 'button', class: 'download-button', onclick: () => void download() }, MSG.downloadData),
          el('p', { class: 'download-status', role: 'status' }, downloadNote),
        ),
      );
    if (!confirming) out.push(el('button', { type: 'button', class: 'delete-history', onclick: () => ((confirming = true), d.redraw('.delete-confirm')) }, MSG.deleteHistory));
    else
      out.push(
        el(
          'div',
          { class: 'delete-box', role: 'group', 'aria-labelledby': 'delete-question' },
          el('p', { id: 'delete-question' }, MSG.deleteConfirm),
          el('button', { type: 'button', class: 'delete-confirm', disabled: deleting === 'working', onclick: () => void deleteHistory() }, MSG.deleteHistory),
          el('button', { type: 'button', class: 'delete-cancel', onclick: () => ((confirming = false), (deleting = 'idle'), d.redraw('.delete-history')) }, MSG.cancel),
          ...(deleting === 'failed' ? [el('p', { class: 'delete-error', role: 'alert' }, MSG.deleteFailed)] : []),
        ),
      );
    return out;
  }

  /** `#/stats`. */
  function statsScreen(): HTMLElement {
    return el(
      'section',
      { class: 'record', 'aria-labelledby': 'stats-heading' },
      el('h2', { id: 'stats-heading', tabindex: '-1' }, MSG.myRecord),
      el('p', { class: 'record-whose' }, d.person ? `Signed in as ${d.person.email ?? 'you'}: your saved record.` : 'Signed out: the bets kept in this browser.'),
      ...(!d.person && d.signInOffered ? [el('p', { class: 'record-signin' }, MSG.signInToKeep)] : []),
      ...statsBody(),
      ...actions(),
    );
  }

  function loadAdmin() {
    const cloud = d.cloud!;
    admin = { state: 'loading' };
    // The call that decides who may see the panel comes first, alone (AC-45).
    cloud
      .adminStats()
      .then(async (stats) => {
        const [users, tallies] = await Promise.all([cloud.adminUsers(), cloud.adminTallies()]);
        admin = { state: 'done', value: { stats, users, tallies } };
        d.redraw();
      })
      .catch((e: unknown) => {
        admin = e instanceof NotAdmin ? { state: 'refused' } : { state: 'error' };
        d.redraw(e instanceof NotAdmin ? undefined : '.admin-retry');
      });
  }

  function adminBody(): HTMLElement[] {
    if (d.waiting?.()) return [el('p', { class: 'admin-loading', role: 'status' }, MSG.adminLoading)];
    if (!d.cloud || !d.person) return [el('p', { class: 'admin-only' }, MSG.adminsOnly)];
    if (admin.state === 'idle') loadAdmin();
    if (admin.state === 'refused') return [el('p', { class: 'admin-only' }, MSG.adminsOnly)];
    if (admin.state === 'loading' || admin.state === 'idle') return [el('p', { class: 'admin-loading', role: 'status' }, MSG.adminLoading)];
    if (admin.state === 'error')
      return [el('p', { class: 'admin-error', role: 'alert' }, MSG.adminFailed), el('button', { type: 'button', class: 'admin-retry', onclick: () => (loadAdmin(), d.redraw('.admin-loading')) }, MSG.tryAgain)];
    const { stats, users, tallies } = admin.value;
    const term = (t: string, v: number) => [el('dt', {}, t), el('dd', {}, String(v))];
    const fooled = mostWrong(tallies, d.bank);
    return [
      el('h3', {}, 'Totals'),
      el('dl', { class: 'admin-totals' }, ...term('People', stats.people), ...term('New in 7 days', stats.new_7_days), ...term('Saved bets', stats.saved_bets), ...term('Crowd bets', stats.crowd_bets)),
      el('h3', {}, 'People who signed in'),
      users.length === 0
        ? el('p', { class: 'admin-empty' }, MSG.adminEmpty)
        : el(
            'table',
            { class: 'admin-people' },
            el('thead', {}, el('tr', {}, ...['Email', 'Name', 'First seen', 'Last seen', 'Days played', 'Bets'].map((h) => el('th', { scope: 'col' }, h)))),
            el(
              'tbody',
              {},
              ...users.map((u) =>
                el('tr', {}, ...[u.email ?? '', u.display_name ?? '', u.first_seen.slice(0, 10), u.last_seen.slice(0, 10), String(u.days_played), String(u.bets)].map((v) => el('td', {}, v))),
              ),
            ),
          ),
      el('h3', {}, 'Programs the crowd most often gets wrong'),
      fooled.length === 0
        ? el('p', { class: 'admin-empty' }, MSG.adminNoTallies)
        : el(
            'ol',
            { class: 'admin-fooled' },
            ...fooled.map((f) => el('li', {}, el('a', { href: `#/p/${f.id}` }, `Program ${f.id}`), `: ${Math.round((100 * f.wrong) / f.bets)}% of ${f.bets} bets on the wrong side`)),
          ),
    ];
  }

  /** `#/admin`. */
  function adminScreen(): HTMLElement {
    return el('section', { class: 'admin', 'aria-labelledby': 'admin-heading' }, el('h2', { id: 'admin-heading', tabindex: '-1' }, MSG.admin), ...adminBody());
  }

  return {
    stats: statsScreen,
    admin: adminScreen,
    privacy: privacyScreen,
    /** Each visit reads afresh. */
    enter(route: string) {
      if (route === 'stats') {
        stats = { state: 'idle' };
        confirming = false;
        deleting = 'idle';
        downloadNote = '';
      }
      if (route === 'admin') admin = { state: 'idle' };
    },
  };
}

/**
 * CR-9 (AC-44, standing requirement 16): what sign-in itself keeps in this browser, and the platform's log of code
 * requests, after Tangle to Untie's `SIGN_IN_KEPT` (same template). Borne out by: supabase-js's session under
 * `sb-auth-auth-token` (`signInKeyOf`), removed by "Sign out" (`signOut({ scope: 'local' })`), by a refused renewal and by
 * "Delete my account" (`src/lib/account.ts` signs out); `BROWSER_ID_KEY`, made by `browserId()` when a code is asked
 * for (`sendMagicLink`) or typed (`verifySignInCode`), sent with both, and removed by nothing in the app (`dropOwner` takes
 * only `wis.` keys); `CODE_ASKED_KEY`, a time only, removed by `forgetCodeAsked` when the panel draws a signed-in
 * person (`src/lib/auth.ts`); the PKCE verifier of a Google sign-in (`flowType: 'pkce'`), which supabase-js 2.121 keeps
 * in a per-flow key with a flow index as well as the plain key, and of these the return removes only the plain key: a
 * sign-out (`removeAllPKCEVerifiers`) or clearing the site removes the rest (CR-13, R7.1-1); Google's `provider_token`,
 * which supabase-js saves with the session if Supabase Auth sends it (R7.1-4; not proven live, so "may"); the
 * platform's `sign_in_requests` (HMAC hashes of email, network address and browser id; `sign_in_prune()`, run only
 * when a later request is logged, deletes rows older than 30 days: CR-14, R7.1-3) and `sign_in_codes` (an HMAC of the code,
 * 10 minutes; the row goes when the code is used or a new one is issued, and an expired one is deleted at a later
 * issue, from an hour after it ran out) (`platform/supabase/shared/0002_sign_in.sql`, `0017_sign_in_codes.sql`).
 */
export const SIGN_IN_KEPT =
  'Signing in also keeps a few things in this browser. While you are signed in, it keeps your sign-in, until you press "Sign out" or the sign-in ends. That is your email address, your account\u2019s id, the keys that keep you signed in, how you signed in, the account\u2019s dates (such as when it was made and last signed in), your name and picture address where the account has them and, if you have used Google sign-in, Google\u2019s own id for you; after a Google sign-in it may also hold the key Google gave for that sign-in. Asking for a code by email keeps a random id for this browser, which the sign-in service uses against abuse. The id is sent with each request for a code and each code you type. It stays after "Sign out", "Delete my account" and "Delete my history", until you clear the site\u2019s data. The time of your last code request (a time only, not your address or the code) is kept until your next sign-in. Signing in with Google keeps a one-time value that checks Google\u2019s answer. It holds nothing about you and cannot be used again once Google has sent you back, and it stays until you sign out or clear the site\u2019s data. HintWise\u2019s sign-in service logs each request for a code for 30 days, then deletes it when a later request is logged. The log holds your email address, your network address and the browser id only as keyed hashes, never as plain text. The code itself is kept only as a keyed hash, until it is used or a new code replaces it; an unused code is deleted an hour or more after its 10 minutes are up.';

/**
 * CR-10 and CR-14 (AC-43, AC-44): the two lists that belong to the browser (`COUNTED_KEY` and `SAID_KEY`, at most
 * `SAID_KEEP` programs, in `src/lib/crowd.ts`). `wis.counted` also gets the programs of a signed-in person's saved
 * record, from any device (`markCounted` in `applyDaily` and `readSaved`, `src/ui/app.ts`), and each `wis.crowd.said`
 * entry keeps `at`, when the bet's call was written. Nothing removes them: clearing them would count a bet twice (AC-28).
 */
export const CROWD_KEPT =
  'This browser also keeps a list of program numbers: the programs bet on here and, once you sign in, every program in your saved record, so that no bet is counted twice. For the last 20 of them it also keeps the counts it was sent and when the bet was sent. The list holds no side and no result, and it stays after "Delete my history", "Sign out" and "Delete my account", until you clear the site\u2019s data.';

/** The privacy note (AC-44): section 5's "Personal data" table, in plain words. */
export const PRIVACY: readonly [string, readonly string[]][] = [
  ['', ['You can play every part of Will It Stop? without signing in. This page says what is kept about you, where, for how long, and who sees it.']],
  [
    'If you sign in',
    [
      'Your email address and your name come from your sign-in (Google, or the emailed code). HintWise\u2019s sign-in service keeps them while your account exists. You and HintWise\u2019s admins can see them. "Delete my account" deletes them, unless another app on HintWise\u2019s shared sign-in still uses your sign-in: then it deletes your data in Will It Stop? but keeps your sign-in, and its message tells you so.',
      'When you first and last used the app is kept while your account exists. You and the admins can see it.',
      'Your bets (the program\u2019s number, the day, whether it was one of today\u2019s five or from "More programs", your side, your stake, any bonus guess and whether it was right, whether you were right, the chips, and when the bet was saved) are kept in the HintWise database until you delete them with "Delete my history" or delete your account. The admins see only how many bets and days you have, not the bets.',
      'Each browser where you were signed in keeps a copy of your bets, and shows it only to your signed-in account. "Delete my history" or "Delete my account" in that browser removes that copy, and so does clearing the browser. Deleting your account in one browser does not reach the copies in other browsers: clear those browsers to remove them.',
      '"Download my data" on My record gives you a file with your email, when you first and last used the app, and every bet saved in your record.',
      SIGN_IN_KEPT,
    ],
  ],
  [
    'If you do not sign in',
    [
      'Your bets stay in this browser until you clear it or use "Delete my history". If you sign in later, they join your account only after you say yes.',
    ],
  ],
  [
    'For everyone',
    [
      'The crowd counts are two numbers per program: how many bets said it stops and how many said it never stops. They hold nothing about who bet.',
      CROWD_KEPT,
      'A challenge link holds only the program, and a bet on a challenge is not kept anywhere.',
      'Visits to the page are counted without cookies, with three game events: a bet (its level, its side and whether it was right), a finished day (its chips) and a copied challenge link.',
    ],
  ],
  [
    'Who handles it',
    [
      'Supabase (the database and sign-in, in the US East region), Netlify (hosting), Resend (the email with your sign-in code), Google (if you sign in with Google) and Cloudflare (DNS and the sign-in check).',
    ],
  ],
];

/** `#/privacy`. */
export function privacyScreen(): HTMLElement {
  return el(
    'section',
    { class: 'privacy', 'aria-labelledby': 'privacy-heading' },
    el('h2', { id: 'privacy-heading', tabindex: '-1' }, MSG.privacy),
    ...PRIVACY.flatMap(([title, lines]) => [...(title ? [el('h3', {}, title)] : []), ...lines.map((l) => el('p', {}, l))]),
  );
}
