# Two Losing Games

Two coin games that each lose chips, and a puzzle: find the pattern of switching between them that makes your chips
climb. Play at **https://two-losing-games.hintwise.org**.

It is free, it uses play chips only, and there is no money or betting of any kind.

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

## Showing it in class

Press A, then B, then the suggested mix, with the class watching the chart: two losing games, mixed, win. Then open
**Why does that work?**: toss a few turns by hand with **Next turn** and watch game B land on its bad coin less
often, then press **Run that player** to put the player who sees the dial on the chart. The chart's numbers table is
under **Show the numbers**. The exact drift is the same every time;
the simulated average changes only with the luck of the run.

## What is stored

- **The patterns you tried**, when you are not signed in: in this browser only (`localStorage`), until you remove them
  with "Remove" in the list or clear the browser's data. Anyone who uses this browser can see them.
- **Your light or dark choice**: in this browser, until you clear its data.
- **Visit counts**, without cookies, in HintWise's own database at Supabase (US East): the page, the site you came
  from, the kind of device, time on the page, script errors and the name of a site you leave for by a link; never a
  pattern, a name or an email. They are not tied to you, and the code that marks a visitor changes every day.

The page's **About** link says the same. Signing in to keep your patterns comes in a later version, with its own
privacy note.

## One honest limit

The winning effect exists only because game B's odds depend on your chips. It is a lesson in probability, not a way
to beat a casino.

## For developers

Vite and TypeScript, no server: the engine in `src/core/` computes the exact drift from the Markov chain on (chips
mod 3, place in the pattern) and runs 1,000 seeded players in the browser. `supabase/migrations/0001_init.sql` holds
the schema that sign-in will use. Gates, from this folder: `npm run lint`, `npm run typecheck`, `npm run coverage`,
`npm run build`, and `npm run e2e` (Playwright). The database race test needs a Postgres: see
`test/schema-race.test.ts`.
