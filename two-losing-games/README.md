# Two Losing Games

Two coin games that each lose chips, and a puzzle: find the pattern of switching between them that makes your chips
climb. Play at **https://two-losing-games.hintwise.org**.

It is free, it uses play chips only, and there is no money or betting of any kind. Two losing games that win
together are known as Parrondo's paradox, after the physicist Juan Parrondo; the page lets you find it for yourself.

## How to play

1. Press **Play game A**, then **Play game B**. Each one sinks: 1,000 players each play 1,000 turns from 100 chips, and
   the chart shows their average.
2. Now mix them. Type a pattern of A and B (up to 20 letters), such as the one the page suggests, and press **Run**.
   The pattern repeats from its first letter for all 1,000 turns.
3. Each run shows its verdict (Climbs, Sinks or Barely moves), its **exact drift**, worked out from the rules and
   never from the run, and the average of the simulated players. **New luck** runs the same pattern with another
   seed (the address shows it), and **Show 5 single players** draws five of the players, to show how much wider one
   player's luck is than the effect. Once a pattern climbs, **Why does that work?** explains the trick: toss turn by
   turn and watch the dial, and compare a fixed pattern with a player who can see the dial.
4. Then work through the six **goals**. Every pattern you run goes into **Patterns you tried**, best first; a
   rotation or a repeat of a pattern counts as the same strategy. A run's address (`#/p/ABB`) opens that run again.
   Sign in at the top to keep your list on every device; you never have to.
5. Send it on: **Copy link to this pattern** copies the run's address, and **Challenge a friend** copies a line with
   your best drift and the address, without the pattern, so your friend still has to find it.

## Showing it in class

Press A, then B, then the suggested mix, with the class watching the chart: two losing games, mixed, win. Then open
**Why does that work?**: toss a few turns by hand with **Next turn** and watch game B land on its bad coin less
often, then press **Run that player** to put the player who sees the dial on the chart. The chart's numbers table is
under **Show the numbers**. The exact drift is the same every time;
the simulated average changes only with the luck of the run.

To set the class a task, open a run's address (`https://two-losing-games.hintwise.org/#/p/ABB`) on the
projector, or press **Copy link to this pattern** and share it; a link to a pattern that climbs opens with the
explanation ready. **Challenge a friend** copies a line with your best drift and no pattern, for the class to beat.
Nobody needs an account, and a shared classroom computer keeps the patterns tried in that browser only: signing in
asks before adding them to anyone's account.

## What is stored

- **The patterns you tried**, when you are not signed in: in this browser (`localStorage`), until you remove them
  with "Remove" in the list, clear them with "Clear the patterns on this device" on My data, or clear the browser's
  data, or until they join your account. Anyone who uses this browser can see them. When you sign in, the page asks
  before adding the patterns in this browser to your account. If you say yes, they join your account and leave the
  browser; if they would pass 500, the ones with the highest drift go first, the rest are deleted from this browser,
  and the page says how many did not fit.
- **Your light or dark choice**: in this browser, until you clear its data.
- **Visit counts**, without cookies, in HintWise's own database at Supabase (US East): the page, the site you came
  from, the kind of device, time on the page, script errors and the name of a site you leave for by a link; never a
  pattern, a name or an email. They are not tied to you, and the code that marks a visitor changes every day. Four
  game events are counted too: a run's length and verdict, a goal solved, the reveal shown and a link copied.

If you sign in (with Google, or with a code sent to your email), also:

- **Your email address and name**: your HintWise account, shared by every HintWise app, at Supabase (US East), until
  you delete your account; if another app on the same sign-in still uses your sign-in, they stay with it, and the page
  tells you. You and HintWise admins see them.
- **The patterns you tried, when signed in**: at Supabase (US East), until you remove them ("Remove", "Delete my data
  in this app" or "Delete my account"). HintWise admins see how many you have, not which.
- **When you first and last used the app signed in**: at Supabase (US East), until you delete them (they are recorded
  again if you come back signed in).
- **On this device**:
  - your sign-in, as the sign-in service sends it: your email address, your name and picture address (if your sign-in
    has them), your account's id, how and when you signed in, Google's id for you if you have used Google sign-in, and
    the keys that keep you signed in, sent with your requests to Supabase. "Sign out" removes all of it;
  - while a sign-in is under way, a one-time value that checks its answer, until it is used or you sign out;
  - a random id for this browser, sent with each request for a code and each code you type, which the sign-in service
    uses against abuse; it stays after "Sign out", until you clear the browser's data;
  - the time you last asked for a code, until the code or another way signs you in;
  - the last pattern you ran while a sign-in takes you away from the page, until it is read or the tab closes.
- **A record of each request for a sign-in code**, with the address and network scrambled, for 30 days.

## How to delete it

**My data** (`#/data`) downloads your patterns and visit dates (`two-losing-games-my-data.json`), deletes them
("Delete my data in this app", which leaves your HintWise account), or deletes your account ("Delete my account", also
in the menu under your address at the top). Neither touches the patterns kept in this browser while signed out (they
may be someone else's); signed out, "Clear the patterns on this device" clears them. Deleting your account removes your
sign-in too, unless another app on the same sign-in still uses it (it tells you). The page's
**About** link says all of this.

## One honest limit

The winning effect exists only because game B's odds depend on your chips. It is a lesson in probability, not a way
to beat a casino.

## For developers

Vite and TypeScript, no server: the engine in `src/core/` computes the exact drift from the Markov chain on (chips
mod 3, place in the pattern) and runs 1,000 seeded players in the browser. `supabase/migrations/0001_init.sql` holds
the schema that sign-in uses (`src/lib/patterns-api.ts` calls it; the sign-in panel is `src/signin.ts`, loaded only by a build with the Supabase values). Gates, from this folder: `npm run lint`, `npm run typecheck`, `npm run coverage`,
`npm run build`, and `npm run e2e` (Playwright: the build without Supabase values, and a build with the production
URL whose sign-in and Data API are answered in the test, the database by a real Postgres with the migration). The database race test needs a Postgres: see
`test/schema-race.test.ts`.
