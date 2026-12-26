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
   never from the run, and the average of the simulated players. Once a pattern climbs, **Why does that work?**
   explains the trick.

## Showing it in class

Press A, then B, then the suggested mix, with the class watching the chart: two losing games, mixed, win. Then open
**Why does that work?** and the chart's numbers table (**Show the numbers**). The exact drift is the same every time;
the simulated average changes only with the luck of the run.

## What is stored

In this first version, nothing about you: the page keeps only your light or dark choice in this browser. Visits are
counted without cookies in HintWise's own database at Supabase (US East): the page, the site you came from, the kind
of device, time on the page, script errors and the name of a site you leave for by a link; never a pattern, a name or
an email. Signing in to keep your patterns comes in a later version, with its own privacy note.

## One honest limit

The winning effect exists only because game B's odds depend on your chips. It is a lesson in probability, not a way
to beat a casino.

## For developers

Vite and TypeScript, no server: the engine in `src/core/` computes the exact drift from the Markov chain on (chips
mod 3, place in the pattern) and runs 1,000 seeded players in the browser. `supabase/migrations/0001_init.sql` holds
the schema that sign-in will use. Gates, from this folder: `npm run lint`, `npm run typecheck`, `npm run coverage`,
`npm run build`, and `npm run e2e` (Playwright). The database race test needs a Postgres: see
`test/schema-race.test.ts`.
