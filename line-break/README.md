# Line Break

A typesetting puzzle. Each level is a paragraph and a column. You choose where every line ends, and the game shows
what each line costs. Press "Set it" to see your setting beside the best one there is (found by the dynamic program
behind TeX's line breaking), beside the setting a word processor would make, and among every other player's first
try. In the last world you write the small program that does it for you.

Play it at [line-break.hintwise.org](https://line-break.hintwise.org). It is free, and there is nothing to sign up for.

## How to play

- **Tap (or click) the word that should end a line.** Tap it again to take the break away. Each line shows its cost
  beside it; the last line is always free.
- **Move a break** by dragging the small marker at the end of its line, or select a break and use "Move left" and
  "Move right".
- **With a keyboard:** Tab to the paragraph, move with the arrow keys (Left and Right by word, Up and Down by line),
  and press Enter or Space to end a line there. Tab on to "Undo", "Clear" and "Set it".
- **"Undo"** goes back one step at a time, **"Clear"** removes every break, and the move counter counts every change.
- **"Set it"** works once every line fits inside the ruled edge (and, from World 2, no line is too loose or too tight).
  Then you see your setting beside the best one, the lines where they differ, and your mark: "Optimal", "Better than
  greedy" or "Set". "Show how it was found" steps through the table the dynamic program fills.
- **"Try again"** returns to your setting; **"Next level"** opens the next one. The home screen keeps your best mark on
  each level and a "Continue" button.

The four worlds:

1. **Monospace** (8 levels): a line costs the square of the empty space it leaves.
2. **Badness** (8 levels, in IBM Plex Serif): spaces stretch and shrink, and a line's cost is TeX's demerits, (10 +
   badness)², where badness grows with the cube of how far its spaces stretch or shrink.
3. **Penalties** (10 levels): words may break at their hyphenation points, at a price, and TeX's penalties apply to two
   hyphens in a row, a hyphen before the last line and uneven neighbouring lines; this game adds one for a very short
   last line. "Rules of this level" lists every number.
4. **Write the rule**: a program `breakLines(p)` sets ten paragraphs on its own. It starts as greedy filling; make it
   find the best setting, in as few steps as you can, then "Submit" to see where your rule lands.

Every paragraph is in the public domain: each level names its author, work and year on the About page.

## World 4: the rule language

Your rule is a small part of JavaScript, run by the game's own interpreter inside your browser (never on a server,
and never with `eval`). It must define `function breakLines(p)` and return the positions where lines end, with or
without `p.n`.

**What `p` gives you:**

- `p.n`: the paragraph's end. Break positions are 1 to `p.n - 1`: after each word, or inside a word at a hyphenation
  point.
- `p.width`: the column, in thousandths of an em.
- `p.line(i, j)`: the line from position `i` to position `j` (0 ≤ i < j ≤ p.n), with `allowed` (true or false),
  `demerits` (its own: (10 + badness)², plus the hyphen's term and the short last line's; Infinity when not allowed),
  `fitness` (0 very loose, 1 loose, 2 decent, 3 tight), `hyphen` (it ends inside a word) and `width` (its natural
  width, with the hyphen). `p.line(0, 0)` is the line before the first: allowed, no demerits, decent, no hyphen.
- `p.join(before, after)`: the demerits between two neighbouring lines (two hyphens in a row, a hyphen before the last
  line, fitness classes more than one apart). In paragraphs 1 to 6 it is always 0.
- A setting costs, line by line, `p.line(i, j).demerits + p.join(the line before, this line)`. Lowest total wins.

**What the language allows:** `function` (at the top level or directly inside another function), `let` and `const`
with a starting value, `if`, `else`, `for (…; …; …)`, `while`, `break`, `continue`, `return`; numbers, `true`, `false`,
`Infinity`; `+ - * / %`, `< <= > >= === !== == !=` (`==` and `!=` only between values of one kind), `&& || !`,
`= += -= *= /= %= ++ --`; arrays with `[ ]`, `length`, `push`, `pop` and `reverse`; `Math.min`, `Math.max`,
`Math.abs`, `Math.floor`. Anything else (for example `eval`, `this`, `new`, `import`, `constructor`, `__proto__`,
`window` or `fetch`) is refused with its line and column.

**Limits, per paragraph:** 100,000,000 steps (every piece of the rule that runs counts as a step), calls nested at most
1,000 deep, and 200,000 array elements in all. A paragraph that takes more than 10 seconds is stopped on your device
and gets no score. The steps are counted by your browser, and the histogram says so.

The editor: Tab indents, Enter keeps the line's indentation, and Escape then Tab leaves the editor. Three hints, each
closed until you open it, lead from greedy to the full dynamic program.

## For instructors: a class link

Sign in (Google, or a 6-digit code sent to your email address) and open "Teach" (`#/teach`). Type a class name and
press "Make class link": you get a link such as `https://line-break.hintwise.org/#/class/<code>` and "Copy link".

- **Students need no account.** They open the link, get a made-up nickname of two words (with "Another name" to pick
  again), and press "Join". There is no text field: nobody types a name. Every screen then shows "In class <name>:
  <nickname>" with "Leave class".
- **What you see:** a table of nicknames against levels, with each student's first score on each level in the class
  (for World 4, their best result), "Optimal" marked, and "Download CSV" with the same table. You can remove a member.
- **What classmates see:** only the class's results grouped together, beside everyone's, with no nickname.
- **Deleting a class** (one confirmation) deletes its members and their answers; its link then says "That class is not
  here."
- A class holds up to 200 members, and an instructor up to 20 classes.

## What is stored

The About page in the game says exactly what is kept, for how long, who sees it and what deletes it. In short:

- **In your browser:** your progress (breaks, moves, best settings), your World 4 rule, a random device id, your sound
  choice and, if you joined one, your class. "Clear it" on "Your progress" (`#/me`) and "Delete my data" empty your
  progress and your rule and give this browser a new device id. They keep your class and your sound choice: "Leave
  class" at the top of the page removes the class (and your membership), and clearing this site's data removes both.
- **Your first answer to each level** (and World 4 results that beat your best) is sent with no name: its break
  positions, its move count (or steps), and a one-way hash of your device id. The server scores it again from the
  breaks. It is kept with no end date, within fixed limits, and shown to everyone only grouped, as each level's
  histogram. It holds nothing that points to you, so it cannot be picked out to delete.
- **Visits** are counted by HintWise's own analytics, without cookies: pages, and three events of the game (a level
  started, a level solved, a world finished), never anything you type.
- **Signing in is optional.** Signed in, your best settings and your rule are also kept in your account, so they show on
  your other devices, with a sign-in record (your email address and name, and when you first and last came).
- **A class** keeps each member as a nickname (two word numbers) and a one-way hash, with their first setting of each
  level in the class and their best World 4 results. A membership is not tied to an account: it stays until the member
  presses "Leave class" or the instructor removes them or deletes the class. Students' requests for a class never
  carry a sign-in.
- **Who handles data:** Netlify (the pages and the function that checks answers), Cloudflare (DNS, and a sign-in
  check), Supabase in the US East region (the database and sign-in), Resend (the sign-in email) and Google (if you
  choose "Sign in with Google").

**To get or delete your data:** on "Your progress" (`#/me`), signed in:
- "Download my data" saves a file with your progress, your saved rule, the classes you made as an instructor (with
  their members and answers), your first and last visit, and your email address and name. A class you joined as a
  student is left out of it: what that class recorded is in your instructor's file.
- "Delete my data" deletes your progress, your rule and the classes you made (it keeps your sign-in record and a class
  you joined as a student).
- "Delete my account" deletes your progress, your rule, the classes you made and your sign-in record in Line Break
  (and what most other HintWise apps keep; the page names the few that keep their own), then your HintWise sign-in.
  If another app on the same sign-in service still uses that sign-in, it is kept and the page says so. A class you
  joined as a student stays: press "Leave class" first, because the deletion signs you out, which forgets the class
  on this browser, and then only the instructor can remove you.

Signed out, "Clear it" empties this browser's progress and rule.

## One honest limitation

The paragraphs are fixed: once you have found the best setting of a level, it stays found, and the rule world's ten
paragraphs are the same for everyone. Also, the step counts in World 4 are counted by each player's browser, so a
determined player could send a smaller number; the scores themselves are always checked by the server.

## Accessibility

Every level can be played with the keyboard alone and with a screen reader (each break is announced with the line's
state in words); everything shown by colour is also shown by text or shape; the page follows your light or dark
setting and has its own switch; nothing animates. Sound is off until you turn it on, and nothing is said by sound
alone.

## Licences

- The game's code: MIT (`LICENSE`).
- IBM Plex Mono and IBM Plex Serif: SIL Open Font License 1.1, served unmodified, with their licences in
  `public/licences/`.
- The hyphenation points of World 3 come from TeX's US English hyphenation patterns (hyph-en-us.tex of the hyph-utf8
  package; Frank M. Liang, Donald E. Knuth, Gerard D.C. Kuiken), under the licence in
  `public/licences/hyphenation-patterns.txt`; the pages ship only the points, not the patterns.
- Google's "G" on the sign-in button is Google's own asset, used as its branding guidelines allow.
- The paragraphs are in the public domain (first published in 1930 or earlier, by authors and translators who died in
  1955 or earlier).
- Libraries: acorn (MIT) parses World 4's rules; supabase-js (MIT) talks to the database.

## For developers

Vite and TypeScript, no framework. `npm ci`, then `npm run dev`. The gates: `npm run lint`, `npm run typecheck`,
`npm run coverage` (vitest with jsdom, and migration 0001's Postgres tests in PGlite), `npm run build` and
`npm run e2e` (Playwright against `vite preview`, built once without the Supabase values and once with them and a
stand-in of the database; set `LB_PREVIEW_PORT` and `LB_LIVE_PORT` to move its ports).

- The scorer and its dynamic program are in `src/core/`, the levels in `src/levels/`. Worlds 2 to 4 are compiled from
  `scripts/levels/*.json`, the font file and, for World 3, the hyphenation patterns in `scripts/hyphenation/`, by
  `node scripts/compile-levels.mjs`; `--check` (and CI) fails when a compiled file differs.
- The rule language is `src/rules/` (parsed with acorn, then interpreted step by step in a Web Worker).
- The database schema is `supabase/migrations/0001_init.sql`, tested in PGlite; the function `api`
  (`netlify/functions/api.ts`, its logic in `src/server/`) answers `/api/health` and `/api/answers`.
- The pages' security headers (a content security policy with no inline script, no framing, nosniff, the referrer
  policy) are `public/_headers`, written by `scripts/csp.ts`: after changing `index.html`, the sign-in panel's style or
  Google's G, run `UPDATE_HEADERS=1 npx vitest run test/csp.test.ts`. No element may be given a `style` attribute.
- The finger-drag sweeps in `e2e/m1b.spec.ts` run a fixed sample of their grid by default; `LB_FULL_SWEEPS=1
  npm run e2e` runs all of it (about 30 minutes on two workers): run it for any change to the end marker or its drag.
- `scripts/lighthouse.mjs` measures the deployed page's Lighthouse figures on this machine, with no request reaching
  a live host (it needs the monorepo's `scripts/` and a folder with Lighthouse installed; its header says how). It
  is not part of CI.
