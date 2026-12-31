# Line Break

A typesetting puzzle. Each level is a paragraph and a column width. You choose where every line ends; each line costs
the square of the empty space it leaves at the right edge, and the last line is free. Press "Set it" to see your
setting beside the best one there is, found by the dynamic program behind TeX's line breaking, and the greedy setting
a word processor would make, and to see where your first answer lands among every other player's.

Play it at [line-break.hintwise.org](https://line-break.hintwise.org). No sign-up.

## How to play

- Tap (or click) the word that should end a line. Tap it again to take the break away.
- Drag a line's end marker to another word, or select a break and use "Move left" and "Move right".
- With a keyboard: Tab to the paragraph, move with the arrow keys, and press Enter or Space to end a line.
- "Undo" goes back one step at a time; "Clear" removes every break.
- "Set it" works once every line fits inside the ruled edge (and, in World 2, no line is too loose or too tight).
- After "Set it", "Show how it was found" steps through the dynamic program that found the best setting.

World 1 has eight paragraphs in monospace. World 2 has eight in IBM Plex Serif, whose spaces stretch and shrink, scored
by TeX's badness and demerits. All are in the public domain. Worlds 3 and 4 (hyphens and penalties, and writing the
rule that sets paragraphs on its own) are coming.

## What is stored

Your progress stays in your browser's local storage. Only your first answer to each level is sent, with no name, so
that it can count in that level's histogram; the server scores it again from the break positions. Visits are counted
by HintWise's own analytics, without cookies. The page "About" in the app says exactly what is kept, for how long and
who sees it.

## One honest limitation

The levels are fixed: once you have found the best setting of a paragraph, it stays found.

## For developers

Vite and TypeScript, no framework. `npm install`, then `npm run dev`; the gates are `npm run lint`, `npm run
typecheck`, `npm run coverage`, `npm run build` and `npm run e2e`. The scorer and its dynamic program are in
`src/core/`, the levels in `src/levels/` (World 2's are compiled from `scripts/levels/world2.json` and the font file by
`node scripts/compile-levels.mjs`; CI fails if the compiled file differs), the database schema in `supabase/migrations/0001_init.sql` (tested in
PGlite), and the function `api` in `netlify/functions/api.ts` (its logic in `src/server/`: `/api/health` and
`/api/answers`, tested against PGlite through a stand-in for the Data API).

The finger-drag sweeps in `e2e/m1b.spec.ts` (CDP touches with a contact radius, from points across each end marker)
run a fixed sample of their grid by default, so CI stays well inside its time limit: every case, direction, size and
radius, with the start points rotating through all nine. `LB_FULL_SWEEPS=1 npm run e2e` runs the full grid (about 30
minutes on two workers); run it before review for any change to the end marker, its size or its drag.
