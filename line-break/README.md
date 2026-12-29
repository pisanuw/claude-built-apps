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
- "Set it" works once every line fits inside the ruled edge (and, in Worlds 2 and 3, no line is too loose or too tight).
- In World 3 the small marks inside words are hyphenation points: tap the part before a mark to break the word there.
- After "Set it", "Show how it was found" steps through the dynamic program that found the best setting.

World 1 has eight paragraphs in monospace. World 2 has eight in IBM Plex Serif, whose spaces stretch and shrink, scored
by TeX's badness and demerits. World 3 has ten that may also break inside words, at the hyphenation points of TeX's US
English patterns, and adds TeX's penalties: for a hyphen, two hyphens in a row, a hyphen before the last line and uneven
neighbouring lines, and this game's own for a short last line ("Rules of this level" lists each level's numbers). All
are in the public domain. World 4 (writing the rule that sets paragraphs on its own) is coming.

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
`src/core/`, the levels in `src/levels/` (Worlds 2 and 3 are compiled from `scripts/levels/world2.json`,
`scripts/levels/world3.json`, the font file and, for World 3, the hyphenation patterns in `scripts/hyphenation/` by
`node scripts/compile-levels.mjs`; CI fails if a compiled file differs), the database schema in `supabase/migrations/0001_init.sql` (tested in
PGlite), and the function `api` in `netlify/functions/api.ts` (its logic in `src/server/`: `/api/health` and
`/api/answers`, tested against PGlite through a stand-in for the Data API).

The finger-drag sweeps in `e2e/m1b.spec.ts` (CDP touches with a contact radius, from points across each end marker)
run a fixed sample of their grid by default, so CI stays well inside its time limit: every case, direction, size and
radius, with the start points rotating through all nine. `LB_FULL_SWEEPS=1 npm run e2e` runs the full grid (about 30
minutes on two workers); run it before review for any change to the end marker, its size or its drag.
