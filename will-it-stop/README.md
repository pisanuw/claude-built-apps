# Will It Stop?

**https://will-it-stop.hintwise.org**

Read a program of a few lines, bet whether it ever stops, then see a reason you
can check yourself for why you were right or wrong. No programming background
needed: a program is a few plain sentences about jars of counters ("Start: red
13. Stop when red is even. Otherwise: take 4 from red.").

Each day brings five programs, from gentle to tricky. You start the day with
100 play chips, stake 10, 25 or 50 on each call, and finish with a score.
Chips are only for fun: they cannot be bought, and they reset each day.

## How it decides

A referee written for this game runs each program and gives a verdict you can
check: it stopped after so many turns; it came back to a position it had
already been in, so it goes round for ever; or a fact stays true every turn
and rules out the stop (and, often, a total that grows every turn). The
referee is plain code that runs in your browser.

## What is stored

This release keeps today's bets in your browser only (`localStorage`), so a
reload does not lose them. Your bets are not sent anywhere, and there is no
sign-in yet. Visits to the page are counted without cookies.

## One honest limit

The referee proves only what it can say in one of its few sentences. For some
programs it cannot prove either answer, and those are never in the daily set.

## For developers

Vite and TypeScript, built from the HintWise app template. `npm run lint`,
`npm run typecheck`, `npm run coverage`, `npm run build` and `npm run e2e`.
The database tests need nothing; the race tests run when `WIS_PG_URL` points
at a throwaway Postgres (see `test/schema-race.test.ts`).
