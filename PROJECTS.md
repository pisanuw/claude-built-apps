# Project write-ups

One section per app, in the order they were built. The [README](./README.md) has the short catalog.


### [`accessibility-lens/`](./accessibility-lens)

**Accessibility Lens** implements idea #2 ("Code Blindfold") from the ideas day of
2026-05-12. Paste a public URL and it analyzes the page against a deterministic
subset of WCAG 2.1, then replays it the way users with low vision, color blindness,
keyboard-only navigation, and screen readers experience it, with a suggested fix for
every issue and optional Claude-generated code rewrites.

TypeScript monorepo (Express + a pure analysis engine on the server, React + Vite +
Tailwind on the client), 107 tests, deployable as a single Node service.
Live: [accessibility-lens.hintwise.org](https://accessibility-lens.hintwise.org).
See its [README](./accessibility-lens/README.md) and
[ASSUMPTIONS](./accessibility-lens/ASSUMPTIONS.md).

### [`mult-streak/`](./mult-streak) and [`mult-streak-edge/`](./mult-streak-edge)

A multiplication-streak game: solve two 2-3 digit factors, ten correct in a row
wins a 24-hour crown, a wrong answer resets the streak. Anonymous cookie identity,
game state in a signed cookie, and a digest email to the admin via Resend, at
most one every 15 minutes, of the players who answered and then stopped.
`mult-streak` runs on **Render** behind the shared
[`backend-hub`](./backend-hub) service at `/mult-streak/` (where its background
sweep sends the digest); `mult-streak-edge` is the same game on **Netlify**, where
answers are kept in Netlify Blobs and a scheduled function sends the same digest
every 15 minutes. Both built from the config-driven deploy pipeline.

### [`backend-hub/`](./backend-hub)

One **Render** web service hosting several low-traffic backends behind path
prefixes, because Render bills per idle service instance. Currently serves
`mult-streak` at `/mult-streak/`; `/chat` (chatwithdigitalme) and `/dsa`
(dsa-instructor) are documented, reserved mount points for future moves.

### [`emoji-lingua/`](./emoji-lingua)

Translate English into emoji and emoji back into English, with a hybrid engine: a
curated dictionary (deterministic, always available) plus optional Claude-powered
translation for context-aware results and interpretive readings. Deployed on
**Netlify** (static page + serverless API).

### [`schema-storyteller/`](./schema-storyteller)

Paste a SQL, Prisma, or JSON Schema and get a plain-English entity-relationship
narrative plus a rule-based review of likely-missing primary keys, foreign-key
indexes, and constraints, exportable as Markdown. Everything runs client-side: a
hand-written parser and a fixed rule set replace the idea's suggested LLM calls,
so the output is free, offline, and reproducible. Deployed on **Netlify**
(static site, no backend).

Live: [schema-storyteller.hintwise.org](https://schema-storyteller.hintwise.org).
See its [README](./schema-storyteller/README.md).

### [`migration-diff-narrator/`](./migration-diff-narrator)

Paste two versions of a SQL schema or TypeScript interfaces and get an
annotated breaking-change diff: every change classified safe / caution /
breaking with a one-sentence migration note, plus rename detection and a
Markdown-checklist export for PR descriptions. A deterministic rule set
replaces the idea's suggested Claude API classification, so verdicts are
instant, offline, and reproducible. Deployed on **Netlify** (static site, no
backend).

Live: [migration-diff-narrator.hintwise.org](https://migration-diff-narrator.hintwise.org).
See its [README](./migration-diff-narrator/README.md).

### [`shortcut-sprint/`](./shortcut-sprint)

A Duolingo-style trainer for keyboard shortcuts: a task prompt ("Go to
definition"), you press the shortcut, and an SM-2 spaced-repetition scheduler
decides when you see it again. Bundled libraries for VS Code, Chrome DevTools,
Figma, Vim (multi-chord sequences included), Emacs, Excel, Visio, Word, and
Acrobat Reader, custom JSON sets uploadable, per-tool mastery radar chart and
a daily streak. Entirely client-side: SM-2 replaces the idea's suggested
backend, progress lives in localStorage.
Deployed on **Netlify** (static site, no backend).

Live: [shortcut-sprint.hintwise.org](https://shortcut-sprint.hintwise.org).
See its [README](./shortcut-sprint/README.md).

### [`ui-diff-lens/`](./ui-diff-lens)

Drag two UI screenshots into the browser and get a classified visual diff:
every changed region labeled as layout shift, spacing nudge, color restyle,
text edit, visibility fade, added, or removed element, each with a confidence
and the measured evidence. A perceptual pixel diff with anti-aliasing
detection, region clustering, and structural heuristics (displacement search,
opacity fit, edge correlation) replace the idea's suggested Claude Vision
calls, so results are deterministic and screenshots never leave the machine.
Exports an annotated PNG or a standalone HTML report. Deployed on **Netlify**
(static site, no backend).

Live: [ui-diff-lens.hintwise.org](https://ui-diff-lens.hintwise.org).
See its [README](./ui-diff-lens/README.md).

### [`code-review-gauntlet/`](./code-review-gauntlet)

A code-review reflex game: a realistic snippet appears with 1-3 planted
defects and a countdown; click every line you would flag, then get an
annotated explainer of every bug, security hole, and code smell — found or
missed. A seeded mutation engine over 11 hand-written templates (JavaScript,
Python, SQL; 51 catalogued single-line defects) replaces the idea's suggested
Claude API generation, and a date-seeded daily challenge plus localStorage
skill radar replace the suggested Supabase leaderboard, so the game is
deterministic, offline, and free. Deployed on **Netlify** (static site, no
backend).

Live: [code-review-gauntlet.hintwise.org](https://code-review-gauntlet.hintwise.org).
See its [README](./code-review-gauntlet/README.md).

### [`sound-sketchpad/`](./sound-sketchpad)

**Sound Sketchpad** implements idea #1 ("Procedural Sound Sketchpad") from the
ideas day of 2026-08-09. Describe a sound effect in plain words ("muffled
explosion heard from underground", "tiny retro laser") and hear it synthesized
instantly: a deterministic word-to-DSP recipe book (20 base sounds, 18
modifiers) replaces the idea's suggested Claude API code generation, and a
pure sample-by-sample DSP engine (oscillators, seeded noise, ADSR, biquad
filters, echo, bit crush) replaces Web Audio graphs, so tests assert on the
exact samples the user hears. Oscilloscope, signal-chain view, tuning
sliders, and 16/24-bit WAV export. Deployed on **Netlify** (static site, no
backend).

Live: [sound-sketchpad.hintwise.org](https://sound-sketchpad.hintwise.org).
See its [README](./sound-sketchpad/README.md).

### [`sql-replay/`](./sql-replay)

**SQL Replay** implements idea #1 ("SQL Replay") from the ideas day of
2026-07-30. Type a SQL SELECT, paste sample CSV data (or use the built-in
demo tables), and watch execution unfold one stage at a time: rows
materialize at FROM, pair up at JOIN (LEFT JOIN survivors get NULL padding),
fail WHERE with the evaluated condition shown, collapse into groups, get
filtered by HAVING, projected, deduplicated, ordered, and trimmed by LIMIT.
A deterministic narrator generates a plain-English sentence per stage from
the real execution stats, replacing the idea's suggested Claude API narrator,
and share links encode the whole workspace into the URL hash. Deployed on
**Netlify** (static site, no backend).

Live: [sql-replay.hintwise.org](https://sql-replay.hintwise.org).
See its [README](./sql-replay/README.md).

### [`har-detective/`](./har-detective)

**HAR Detective** implements idea #1 ("HAR Detective") from the ideas day of
2026-08-21. Drop a browser HAR file on the page and get an interactive
request waterfall plus a ranked, plain-English performance report: N+1 call
patterns, missing cache headers, uncompressed responses, redirect chains,
serialized API waterfalls, duplicate fetches, failing requests, slow server
think-time, oversized payloads, and HTTP/1.x connection churn. Ten
hand-written deterministic detectors replace the idea's suggested Claude API
analysis, so results are instant, reproducible, and the HAR never leaves the
browser. Deployed on **Netlify** (static site, no backend).

Live: [har-detective.hintwise.org](https://har-detective.hintwise.org).
See its [README](./har-detective/README.md).

### [`code-analogy-forge/`](./code-analogy-forge)

**Code Analogy Forge** implements idea #1 ("Code Analogy Forge") from the ideas
day of 2026-08-25. Paste code or name a CS concept, pick your audience (curious
child, high school student, CS undergraduate, or non-technical adult), and get
three hand-written analogies from three different everyday domains, each with a
"this maps to that" table. A keyword + code-shape detector (including real
self-call analysis for recursion) picks the concept; a curated corpus of 47
concepts x 3 domains x 4 audience variants (564 hand-written texts) replaces
the idea's suggested Claude API generation, and a localStorage library with tags, search, Markdown export,
and serverless read-only share links replaces Supabase; a 47-example menu
covers every concept, grouped into ten themed sections. Deployed on **Netlify**
(static site, no backend).

Live: [code-analogy-forge.hintwise.org](https://code-analogy-forge.hintwise.org).
See its [README](./code-analogy-forge/README.md).

### [`prompt-genome/`](./prompt-genome)

**Prompt Genome** implements idea #1 ("Prompt Genome") from the ideas day of
2026-08-23. Paste any AI prompt and see it as a DNA strand of typed,
color-coded genes: role, persona, context, task, constraint, format, example.
A rule-based classifier (explicit section labels plus sentence-level cue
patterns, each gene showing why it got its label) replaces the idea's
suggested Claude API parsing; three hand-written deterministic mutations per
gene type replace "AI suggests three alternatives"; and a word-level LCS diff
of the prompt itself replaces model-response diffing. A lint pass scores the
genome 0-100 (missing task, vague wording, brevity-vs-depth conflicts,
negative-only constraints, and more), genes can be edited, reclassified, and
reordered, a localStorage library keeps reusable genes with tags and search,
and share links carry the whole genome in the URL hash. Deployed on
**Netlify** (static site, no backend).

Live: [prompt-genome.hintwise.org](https://prompt-genome.hintwise.org).
See its [README](./prompt-genome/README.md).

### [`type-witness/`](./type-witness)

**Type Witness** implements idea #1 ("Type Witness") from the ideas day of
2026-08-02. Paste a TypeScript snippet and watch type inference unfold as an
ordered, narrated story: literal types and let/const widening, generic calls
showing the declared signature, the inferred binding (`T = string`), and the
resolved signature, unannotated callback parameters typed from context,
control-flow narrowing with declared-vs-here detail, inferred return types,
and compiler errors threaded in right after the step where inference went
astray. The real TypeScript compiler (pinned 5.6.3) runs in a Web Worker
against an in-memory file system with the full ES2022 lib closure bundled as
raw text, so analysis is exact, offline, and nothing leaves the browser. Hover
any expression for its type, click to jump to its step, autoplay the story, or
share a snippet via a URL-hash link. Deployed on **Netlify** (static site, no
backend).

Live: [type-witness.hintwise.org](https://type-witness.hintwise.org).
See its [README](./type-witness/README.md).

### [`cron-cartographer/`](./cron-cartographer)

**Cron Cartographer** implements idea #1 ("Cron Cartographer") from the ideas
day of 2026-09-02. Paste a cron expression, an RRULE, a GitHub Actions
`on.schedule` snippet, or plain English like "every weekday at 4:15am", and
see every firing over the next 30, 90, or 365 days on a calendar heatmap,
with exact fire times on hover, a plain-English description of the schedule,
and a next-25-firings table. Separate "runs in" and "view in" time-zone
pickers convert exactly: offset transitions are resolved to the minute from
the browser's IANA database, spring-forward gaps are reported as skipped
(like system cron), and ambiguous fall-back times fire once. A deterministic
rule-based English parser replaces the idea's suggested Claude API call, and
a hand-written cron/RRULE engine replaces the suggested npm packages, so the
app has zero runtime dependencies and works offline. Share links carry the
whole state in query params. Deployed on **Netlify** (static site, no
backend).

Live: [cron-cartographer.hintwise.org](https://cron-cartographer.hintwise.org).
See its [README](./cron-cartographer/README.md).

### [`summit-navigator/`](./summit-navigator)

**Summit Navigator** implements idea #1 ("Summit Navigator") from the ideas day
of 2026-09-03: a mobile-first schedule browser for the inaugural ACM AI
Leadership Summit (Hyatt Regency Atlanta, Aug 30 – Sep 2, 2026). Sticky day
tabs, sessions grouped by start time, eleven color-coded track chips,
every-term full-text search across titles/speakers/rooms/descriptions, a
starred "My agenda" persisted in localStorage, and a now/next banner plus a
one-tap toggle between Atlanta wall time and the viewer's own time zone
(exact IANA math, DST-safe). The entire conference lives in one validated
`schedule.json`, so the app doubles as a drop-in template for any conference.
The build environment could not reach the official program page, so the
bundled data is an unofficial snapshot reconstructed from ACM's public
announcements, and the app's footer says so. Deployed on **Netlify** (static
site, no backend).

Live: [summit-navigator.hintwise.org](https://summit-navigator.hintwise.org).
See its [README](./summit-navigator/README.md).

### [`game-palette-inspector/`](./game-palette-inspector)

**Game Palette Inspector** implements idea #1 from the ideas day of 2026-06-19.
Check a game palette against WCAG contrast and eight kinds of colour vision
deficiency, then get replacement colours that keep the art style: build a palette
by hand, load a preset, or drop a screenshot and have its eight dominant colours
extracted. The confusion report measures pairs perceptually in OKLab and names the
worst-case vision type; the fix studio repairs a failing colour by binary-searching
OKLCH lightness with hue pinned, and says so honestly when a contrast target is
unreachable. Simulation is Machado, Oliveira and Fernandes (2009) applied in linear
sRGB, verified against the colour-science reference data.

Moved here on 2026-08-27 from the standalone `pisanuw/c1` repo, with its history,
so every capstone project now lives in one place. The Netlify site id is pinned in
its `deploy/target.yml`, so the public URL did not change.

The one deviation from the house layout: this app predates it and is plain
JavaScript with `node --test`, not TypeScript with vitest, so it has no `lint`,
`typecheck`, or `coverage` script and its CI job runs install, test, and build
only. 11 tests, no backend, no runtime dependencies beyond React.
Live: [game-palette-inspector.hintwise.org](https://game-palette-inspector.hintwise.org).
See its [README](./game-palette-inspector/README.md).

### [`pathfinding-playground/`](./pathfinding-playground)

**Pathfinding Playground** implements idea #1 from the ideas day of 2026-07-26.
Draw a grid map, drop in walls and mud (mud costs 5 to enter), then watch A*,
Dijkstra, BFS, DFS, and greedy best-first think one expansion at a time, each
step narrated from the live algorithm state: which cell got picked, why, and what
its g, h, and f values were. The idea suggested Claude API calls for narration;
every line is instead a template filled with the numbers the algorithm just
computed, so it is free, offline, and cannot drift from what the search did. Each
algorithm is a generator emitting one uniform event trace that the canvas
renderer and the narrator both consume. Compare mode runs two algorithms side by
side, and the whole puzzle (map, start, goal, picks) run-length encodes into the
URL hash, so a class exercise is shareable as a plain link.

Moved here on 2026-08-27 from the standalone `pisanuw/pathfinding-playground`
repo, with its history. The Netlify site id is pinned in its `deploy/target.yml`,
so the public URL did not change.

Like `game-palette-inspector`, this app predates the TypeScript house style: it
is plain JavaScript, and while it does use vitest it has no `lint`, `typecheck`,
or `coverage` script, so its CI job runs install, test, and build only. 20 tests
covering optimality, path validity, maze solvability, and trace determinism.
Live: [pathfinding-playground.hintwise.org](https://pathfinding-playground.hintwise.org).
See its [README](./pathfinding-playground/README.md).

### [`prompt-shrink-ray/`](./prompt-shrink-ray)

Paste an LLM prompt and get it compressed with a live token/cost estimate: a
word-level diff of exactly what changed, and a retention check flagging any
number, quoted string, inline/fenced code, or probable proper noun the
compression dropped. Three levels (light/medium/aggressive) run filler-word
removal, verbose-phrase simplification, cross-section duplicate-instruction
removal, and few-shot example trimming; fenced code blocks are never touched.
A deterministic rule set replaces the idea's suggested Claude Haiku
compression call and Claude Sonnet equivalence check, so results are instant,
offline, and reproducible. Deployed on **Netlify** (static site, no backend).

76 vitest tests, 100% statement coverage.
Live: [prompt-shrink-ray.hintwise.org](https://prompt-shrink-ray.hintwise.org).
See its [README](./prompt-shrink-ray/README.md).

### [`agent-blast-radius/`](./agent-blast-radius)

Drop in MCP configs (Claude Desktop, Cursor, VS Code, Claude Code), Claude Code
settings, and browser or VS Code extension manifests to see what each AI tool
can reach: filesystem, shell/code execution, network egress, credentials, and
browser data, scored 0-100 with a plain-English explanation and the exact
config evidence per capability. It also flags plaintext secrets, unpinned
`npx`/`uvx` packages, auto-approved tools, `bypassPermissions`, Docker socket
mounts, and all-sites extension access. Files are parsed in the tab and never
uploaded; a self-contained HTML report can be downloaded. The idea's suggested
local CLI became a static web app (no install, but you pick the files).
Deployed on **Netlify** (static site, no backend).

95 vitest tests, >99% statement coverage.
Live: [agent-blast-radius.hintwise.org](https://agent-blast-radius.hintwise.org).
See its [README](./agent-blast-radius/README.md).

### [`repo-weight-map/`](./repo-weight-map)

Drop a project folder into the browser and see a zoomable squarified treemap
of where the bytes are, colored by category (source, dependencies, generated
output, data, media, `.git` internals), plus a nineteen-rule junk detector for
committed virtualenvs, `node_modules`, build output, caches, secrets, and
files over 10 MB, each with an explanation and the `.gitignore` lines to fix
it. Untick findings to refine a before/after estimate, copy the lines or a
unified diff against the existing `.gitignore`, or download a standalone HTML
report. The folder is walked for names and sizes only and nothing is
uploaded; the treemap layout is hand-written (no d3). The idea's git history
mode was left out. Deployed on **Netlify** (static site, no backend).

40 vitest tests, 100% statement coverage on the core.
Live: [repo-weight-map.hintwise.org](https://repo-weight-map.hintwise.org).
See its [README](./repo-weight-map/README.md).

### [`cipher-ladder/`](./cipher-ladder)

A classical cryptanalysis ladder: Caesar, affine, Vigenere, columnar
transposition, monoalphabetic substitution and homophonic substitution, each
rung unlocking after a correct solve. The workbench has letter, bigram and
trigram frequencies against English, index of coincidence per period with
per-column charts, a Kasiski table, and keyboard-only substitution and symbol
boards that decrypt live; hints come from an instructor-set budget. After a
solve, a deterministic solver's step-by-step attack on the same ciphertext is
shown beside the student's path, including where it went wrong, in place of
the idea's LLM debrief. Instructors build a ladder into a share link and read
exported progress files in a dashboard (no Supabase, no accounts). Deployed on
**Netlify** (static site, no backend).

65 vitest tests, 100% statement coverage on the core.
Live: [cipher-ladder.hintwise.org](https://cipher-ladder.hintwise.org).
See its [README](./cipher-ladder/README.md).

### [`where-does-it-say/`](./where-does-it-say)

A course Q&A box that can only answer by pointing at the exact sentence: the
instructor drops in the syllabus, specs and policies (PDF, Markdown or text),
and every answer is a passage from them, verified word for word (after
whitespace and typography folding) and highlighted in a side-by-side viewer.
If no passage qualifies it says "Not stated in the course documents" and logs
the question; exported logs become an instructor gap report grouped by week
and wording. A "Check a quote" mode verifies quotes pasted from anywhere and
diffs altered ones against the closest passage. A deterministic BM25 proposer
with numbered-item matching ("lab 3" against "labs 1 to 4") replaces the
idea's Claude Haiku function; course packs travel compressed in the share
link. Deployed on **Netlify** (static site, no backend).

91 vitest tests, 99.7% statement coverage on the core.
Live: [where-does-it-say.hintwise.org](https://where-does-it-say.hintwise.org).
See its [README](./where-does-it-say/README.md).

### [`elevator-algorithm-lab/`](./elevator-algorithm-lab)

A browser sandbox where students write an elevator dispatch policy in
JavaScript (`dispatch(car, state)` returns the next floor) and run it against
seeded traffic scenarios in an animated building: morning rush, lunch spike,
a starvation trap and the textbook disk trace. Each run reports mean, p95 and
max wait (starvation), energy and more; two policies replay side by side on
the same trace; and a disk view redraws the identical run as a head sweeping
across cylinders with time flowing down, so FCFS, SSTF, SCAN and LOOK (all
included as editable presets, with the textbook head-movement numbers pinned
in tests) are visibly elevator algorithms. Instructors author scenarios as
JSON with deterministic generators, mark them hidden for grading and share
them by link; the class leaderboard stores only scores and policy hashes,
locally, with CSV/JSON export and import in place of the idea's Supabase.
Deployed on **Netlify** (static site, no backend).

53 vitest tests, 100% statement coverage on the core.
Live: [elevator-algorithm-lab.hintwise.org](https://elevator-algorithm-lab.hintwise.org).
See its [README](./elevator-algorithm-lab/README.md).

### [`reverse-minesweeper-studio/`](./reverse-minesweeper-studio)

Paint a picture with mines, pick a safe opening, and a tiered client-side
solver (single-cell rules, pairwise overlap, exhaustive frontier search, then
the global mine count) plays the board without ever guessing. Stuck regions
turn amber, two mine layouts that both fit the visible numbers can be toggled
side by side, and a Web Worker searches single-cell edits for the smallest fix
that makes the board guess-free. A slider replays the deduction step by step,
a difficulty meter reports the hardest tier needed, and finished boards travel
as playable URL-fragment links that reveal the drawing on a win. Deployed on
**Netlify** (static site, no backend).

41 vitest tests, 99.9% statement coverage on the core.
Live: [reverse-minesweeper-studio.hintwise.org](https://reverse-minesweeper-studio.hintwise.org).
See its [README](./reverse-minesweeper-studio/README.md).

### [`heap-arena-replay/`](./heap-arena-replay)

A malloc you can watch. Paste or generate a malloc/free/realloc trace and
replay it on a word-accurate CS:APP-style heap (header and footer boundary
tags, prologue and epilogue, alignment padding, pred/succ pointers stored in
free payloads) under first-fit, next-fit, best-fit or worst-fit on an
implicit list, an explicit list or segregated size classes, with immediate,
deferred or no coalescing. Each step draws the strip, highlights what the
search examined and returned, and explains the adjusted size, the split and
the coalescing case in a sentence; the policy can be switched mid-replay with
the blocks left in place. A compare tab replays the same trace under eight
policies with fragmentation and search-cost charts, a quiz generator reads
verified answers off the simulator and exports Markdown or a Canvas QTI zip,
and a diff mode finds the first op where a student allocator's addresses
diverge and flags misalignment, overlap and bounds bugs. Deployed on
**Netlify** (static site, no backend).

57 vitest tests, 99.1% statement coverage on the core.
Live: [heap-arena-replay.hintwise.org](https://heap-arena-replay.hintwise.org).
See its [README](./heap-arena-replay/README.md).

### [`bombe-bench/`](./bombe-bench)

An Enigma I you can open up (rotors I-V, reflectors A/B/C, ring settings,
plugboard, double stepping) with every keypress drawn as a path through
plugboard, rotors and reflector, paired with a working Turing-Welchman
Bombe. Slide a crib along the ciphertext to discard positions where a letter
would encipher to itself, build the menu graph and see its loops, then run
the Bombe over all 60 rotor orders and 17,576 positions in a Web Worker with
a live count of rejected positions and stops; a checking-machine pass thins
the stops, and a tracer follows one hypothesis implication by implication
until the test register is lit twice. Instructors generate challenge
messages with hidden settings as links; answers are graded in the page.
Deployed on **Netlify** (static site, no backend).

55 vitest tests, 98.8% statement coverage on the core.
Live: [bombe-bench.hintwise.org](https://bombe-bench.hintwise.org/).
See its [README](./bombe-bench/README.md).

### [`state-space-atlas/`](./state-space-atlas)

Enumerates every reachable state of a small puzzle (Towers of Hanoi, sliding
tiles up to the 8-puzzle, the classic Klotski, Rush Hour) in a Web Worker,
draws the whole state graph on a canvas with every state in the column of
its distance from the start, and animates BFS, DFS, IDDFS, greedy and A*
across it with live expansion, frontier and peak-memory counters. Students
type a heuristic in JavaScript and, because the atlas knows the true distance
of every state, it is checked for admissibility and consistency on all of
them, with overestimating states painted red. Same-size pieces and mirror
images collapse into one node, hover shows a picture of any state, and
instructors export "expand fewer than N nodes" challenges as links. Deployed
on **Netlify** (static site, no backend).

65 vitest tests, 99.6% statement coverage on the core.
Live: [state-space-atlas.hintwise.org](https://state-space-atlas.hintwise.org).
See its [README](./state-space-atlas/README.md).

### [`program-alarm-1202/`](./program-alarm-1202)

A playable model of the Apollo Guidance Computer's priority Executive during
the lunar descent, built as a tribute to Margaret Hamilton. A cycle-stealing
radar fault makes low-priority jobs pile up in the real pools of 7 core sets
and 5 VAC areas until a request finds nothing free and 1202 (or 1201) fires;
the restart then flushes everything, re-establishes only the restart-protected
jobs at their last phase, and guidance keeps flying a 1D descent to touchdown.
The same load replays on a halt-on-overflow Executive and a naive round-robin
scheduler, with a DSKY panel, live slot gauges, a guidance timeline, a steal
sweep and the real Apollo 11 alarm timeline. Deployed on **Netlify** (static
site, no backend).

36 vitest tests, 100% statement coverage on the core.
Live: [program-alarm-1202.hintwise.org](https://program-alarm-1202.hintwise.org).
See its [README](./program-alarm-1202/README.md).

### [`outguess-me/`](./outguess-me)

A take on Scott Aaronson's oracle demo: press F or J as unpredictably as you
can while an n-gram oracle predicts each key and seals its guess with a
SHA-256 commitment before you press, then reveals it with the nonce so the
page can verify it. Easy mode is the classic 6-gram table with back-off; hard
mode is a weighted-majority mixture of 1- to 6-gram experts. Live hit rate
against a coin-flip band, then a breakdown with a Wilson interval and
binomial p-value, the 6-gram table that read you, run lengths, alternation
rate and Krichevsky-Trofimov bits per press. Paste any two-symbol sequence or
run 200 real coin flips as a control; share links replay the oracle on open.
Deployed on **Netlify** (static site, no backend).

43 vitest tests, 100% statement coverage on the core.
Live: [outguess-me.hintwise.org](https://outguess-me.hintwise.org).
See its [README](./outguess-me/README.md).

### [`code-viva/`](./code-viva)

Short written orals about each student's own code. Import a Gradescope or
Canvas zip or a GitHub Classroom assignment (browser straight to the GitHub
API), and a source analyser plus commit statistics write 4 to 6 questions per
student anchored to their own functions, guards, data structures, vague names
and unusual commits (one-commit submissions, late-night bulk adds, deadline
rushes). Students answer in a timed text session from a personal link (the
questions travel in the URL fragment), with up to two follow-ups aimed at what
a vague answer is missing, and send back a response code. The review tab shows
transcripts with proposed 0-3 rubric scores quoting their evidence, a flag
queue (low scores, pasting, an unexplained commit, focus loss, restarts),
instructor overrides and approval, and CSV exports. Eleven demo courses (C, C++,
C#, Java, Python, JavaScript, TypeScript) load from the top of the page, and a
"How it works" tab walks through the whole workflow. Deterministic templates and
a keyword rubric replace the idea's Claude API calls. Deployed on **Netlify**
(static site, no backend).

117 vitest tests, 99.7% statement coverage on the core.
Live: [code-viva.hintwise.org](https://code-viva.hintwise.org).
See its [README](./code-viva/README.md).

### [`diagram-layout-engine/`](./diagram-layout-engine)

A from-scratch layout engine for a Mermaid flowchart subset, built as the
reference solution for the "Build Your Own Diagram Layout Engine" assignment. A
hand-written recursive-descent parser (14 shapes, labelled links in both forms,
chains, `&` groups, nested subgraphs with their own `direction`, `classDef`,
`style`, `linkStyle`) reports the first error with line, column and a caret.
Layout is the full Sugiyama pipeline: greedy feedback arcs, longest-path or
network-simplex layering, dummy nodes, barycenter/median sweeps with
transposition scored by an accumulator-tree crossing count, Brandes-Koepf or
priority coordinates, then spline, polyline or orthogonal routing. Subgraphs
are laid out bottom-up in their own direction; edges into them get legs that
bend around sibling nodes. Six CSS-variable themes, SVG/PNG export, share
links, a stable-layout visual diff (one union layout, added/removed/changed
colouring), a stage-by-stage pipeline inspector and a 50-graph benchmark that
ranks five configurations. Ten bundled examples. Deployed on **Netlify**
(static site, no backend).

88 vitest tests, 98.9% statement coverage on the core.
Live: [diagram-layout-engine.hintwise.org](https://diagram-layout-engine.hintwise.org).
See its [README](./diagram-layout-engine/README.md).

### [`letter-ledger/`](./letter-ledger)

Recommendation-letter requests for professors. A personal request link carries
the professor's policy (notice period, grade rule, required documents,
questions) and public key; the student form collects programs and letter
deadlines, courses, documents and a signed FERPA release, and seals it all into
one `.ledger` file (ECDH P-256, AES-256-GCM) the student emails. The professor's
dashboard files requests by student, checks them against the policy and the
release, sorts every letter by deadline, exports calendar reminders (.ics) and
writes status emails for the mail app. A notes timeline (with quick capture
during the term) feeds a Markdown fact outline per program that leaves grades
out unless the release covers them. Encrypted backups, deletion on request, a
demo ledger. Deployed on **Netlify** (static site, no backend).

Live: [letter-ledger.hintwise.org](https://letter-ledger.hintwise.org).
See its [README](./letter-ledger/README.md).

### [`brocot-gear-finder/`](./brocot-gear-finder)

Gear trains for any ratio with whole-number teeth. Type a target reduction
(an expression or a:b) and an exhaustive search over a product table lists the
most accurate 1 to 3 stage compound trains in your tooth range, with error in
ppm/ppb and as clock drift in s/day. A continued-fraction panel shows the
Stern-Brocot path and which convergents are buildable (Brocot's point: the
best fraction often has a prime factor no gear can carry). The chosen train is
animated in SVG with involute teeth phased to mesh, a dial shows drift against
an ideal hand, and an SVG cut sheet exports for laser cutting. Share links in
the URL fragment. Deployed on **Netlify** (static site, no backend).

44 vitest tests, 100% statement coverage on the core.
Live: [brocot-gear-finder.hintwise.org](https://brocot-gear-finder.hintwise.org).
See its [README](./brocot-gear-finder/README.md).

### [`fork-count/`](./fork-count)

Fork-output questions for OS courses, answered exhaustively. Paste a short
fork/wait/exit/printf/pipe C snippet: a hand-written interpreter runs every
process (by re-executing main() along each process's fork decisions, so stdio
buffers copied at fork come out right), draws the process tree with an arrow
for each pipe, and enumerates every output any schedule can print, with
symmetry reduction so 16 identical processes need a few hundred states. Pipes,
`dup2`, `exec` of small filters (`wc`, `sort`, `grep`, `tr`, ...) and the
deadlocks a missing `close` causes are modelled. Type an output to learn
whether it is possible and, if not, which fork, wait or pipe edge rules it
out. 37 examples (24 on pipes). A seeded generator writes exam questions whose
answers are verified against every schedule and exports Markdown or QTI 1.2.
Deployed on **Netlify** (static site, no backend).

165 vitest tests (including a brute-force soundness check), 99% statement coverage on the core.
Live: [fork-count.hintwise.org](https://fork-count.hintwise.org).
See its [README](./fork-count/README.md).

### [`assignment-stress-test/`](./assignment-stress-test)

See how AI scores on your assignment before students find out. Paste the
prompt and rubric (one row per line or a Markdown table, rows tagged `{tests}`
go to the autograder), and each Claude model makes three student-style
attempts: a lazy paste, a rubric-aware request and a careful plan/write/revise
conversation. Your pytest suite runs in the browser in Pyodide with a time
limit; the other rows are scored by a judge model against your rubric. The
report shows a model by style matrix, which rows AI meets, gets partway or
cannot meet, editable scores and full transcripts, and exports as a one-page
HTML report. History keeps runs term over term with re-test diffs and flags
assignments that aged badly. Instructors bring their own API key (calls go
straight from the browser to Anthropic) or paste replies from any chat tool.
Ships with a real recorded demo on two sample assignments. Deployed on
**Netlify** (static site, no backend).

53 vitest tests (the pytest harness runs for real under CPython), 99.8% statement coverage on the core.
Live: [assignment-stress-test.hintwise.org](https://assignment-stress-test.hintwise.org).
See its [README](./assignment-stress-test/README.md).

### [`cache-miss-theater/`](./cache-miss-theater)

Watch a loop nest miss. Write a small C kernel (arrays, #define constants,
for/while/if, min/max bounds) and a hand-written interpreter produces its
exact address trace, which runs through a configurable cache (size, line
size, associativity, LRU/FIFO/random, write-allocate, write-back). Every miss
is classified as compulsory, capacity or conflict by running an infinite and
a fully associative cache alongside. Step or play through the trace with an
animated sets × ways grid and a memory map of each array, compare two kernels
side by side, sweep a block size or cache parameter, and generate exam
questions answered by the simulator (Markdown or QTI 1.2). Deployed on
**Netlify** (static site, no backend).

62 vitest tests (the cache is cross-checked against a naive reference), 99.7% statement coverage on the core.
Live: [cache-miss-theater.hintwise.org](https://cache-miss-theater.hintwise.org/).
See its [README](./cache-miss-theater/README.md).

### [`edit-graph-lab/`](./edit-graph-lab)

Diff as a shortest-path search. Type two texts (lines or characters) and see
their edit graph, with Myers' O(ND) algorithm animated step by step: the
furthest-reaching d-paths spread across the grid while the V array fills in,
and the final path becomes a unified diff whose hunks light up their stretch
of the path. A comparison view runs LCS dynamic programming, Myers, patience
and histogram diff on the same input and outlines the hunks where they
disagree, with seven curated "readability trap" examples. A seeded exercise
generator (predict D, fill in V[k], spot the patience diff, count the hunks)
exports Markdown or QTI 1.2. Deployed on **Netlify** (static site, no backend).

36 vitest tests (cross-checked against the `diff` npm package), 99.4% statement coverage on the core.
Live: [edit-graph-lab.hintwise.org](https://edit-graph-lab.hintwise.org).
See its [README](./edit-graph-lab/README.md).

### [`lockstep-lab/`](./lockstep-lab)

Deterministic lockstep and rollback netcode, made visible. Two to four
simulated RTS clients run side by side over a seeded fake network (latency,
jitter, loss, reordering). Toggle a source of nondeterminism (float32 across
two platforms, an unseeded RNG, Map iteration order, frame-rate timestep) and
watch the per-tick state hashes split, with a diff naming the first unit and
field that differ. A sweep compares input-delay lockstep with GGPO-style
rollback (input lag, stalls, re-simulation cost), and five autograded
exercises ask students to make a step function survive 10,000 ticks on two
simulated machines. Deployed on **Netlify** (static site, no backend).

46 vitest tests (rollback's confirmed states are checked against lockstep's), 100% statement coverage on the core.
Live: [lockstep-lab.hintwise.org](https://lockstep-lab.hintwise.org).
See its [README](./lockstep-lab/README.md).

### [`tetromino-arcade/`](./tetromino-arcade)

A feature-rich, Tetris-style falling-block game, built on request rather than
from the ideas list. Guideline rules (SRS kicks, 7-bag, hold, ghost, lock
delay with move reset, T-spins, back-to-back, combos, perfect clears) in a
deterministic 60 fps core; Marathon, Sprint 40L, Ultra, Dig, Master 20G, Zen,
a Daily Sprint and Versus against a Dellacherie/El-Tetris CPU with garbage
exchange. Rebindable keys with DAS/ARR, gamepad and touch controls, themes,
synthesised sound, records, and exact replays from seed plus key log.
58 vitest tests, 99% statement coverage on the core.
Live: [tetromino-arcade.hintwise.org](https://tetromino-arcade.hintwise.org).
See its [README](./tetromino-arcade/README.md).

### [`net-units/`](./net-units)

Measures how much code each solution adds in coding units (names, keywords,
literals and operators on added lines minus deleted lines) rather than lines,
so cramming does not help. Size vs tests-passed scatter with complexity and
duplication overlays, side-by-side diffs with every counted unit highlighted,
a per-function breakdown, and a guess-the-author round with an anonymized
annotation export. Hand-written lexer for Python, JavaScript/TypeScript, Java
and C/C++; no backend or LLM. 39 vitest tests, 99% statement coverage on the
core.
Live: [net-units.hintwise.org](https://net-units.hintwise.org).
See its [README](./net-units/README.md).

### [`study-buddy-matchmaker/`](./study-buddy-matchmaker)

Complementary study pairs from a gradebook. Upload a CSV (topics and maxima
read from headers like `Q3 [recursion] /5`, every guess editable), see each
student's mastery per topic in a colour-coded class table, and get pairs where
each student is strong in what the other is still learning: maximum-weight
matching, exact by subset DP up to 20 students and greedy plus pair swaps
above, with one trio for odd classes and keep-apart constraints. Each group
gets an agenda (who leads which topic, with links) and each student a private
printable card that never shows a groupmate's scores. No backend or LLM;
nothing leaves the browser. 29 vitest tests, 100% statement coverage on the
core.
Live: [study-buddy-matchmaker.hintwise.org](https://study-buddy-matchmaker.hintwise.org).
See its [README](./study-buddy-matchmaker/README.md).

### [`pluck-lab/`](./pluck-lab)

A guitar strummed from the QWERTY keyboard (chord keys plus H/J strums) where
every note is synthesized live by Karplus-Strong in an AudioWorklet: a delay
line of seeded noise, a weighted two-point average, a first-order allpass for
fractional tuning and a comb-filtered pick position. Shows the watched
string's delay line, its harmonics and output, slowed down to one sample per
frame if you like, with seven lecture scenes (noise to note, pitch
quantization at 48 and 8 kHz, why high notes die faster, tone, pick position,
strum timing) and an editable loop filter that is analysed deterministically
(linearity, gain and delay per frequency, predicted ring times) instead of by
an LLM. No samples, no backend. 53 vitest tests, 100% statement coverage on
the core.
Live: [pluck-lab.hintwise.org](https://pluck-lab.hintwise.org).
See its [README](./pluck-lab/README.md).

### [`pull-the-pin/`](./pull-the-pin)

A Ben Eater style SAP-1 8-bit computer simulated pin by pin (11 chip packages,
168 pins, 52 nets, 0/1/Z with wired-AND contention) with one hidden fault:
a stuck net, an open pin, a bus short, a flipped microcode ROM bit or a dead
chip. Students run test programs for free, spend a probe budget on a logic
analyzer, and watch the set of the 3,810 catalog faults still consistent with
their measurements shrink (every fault simulated per program in a Web Worker
and compared by waveform hash). A deterministic "next probe" suggestion
replaces the LLM tutor. Sandbox with healthy-vs-faulty diffs, seeded and
hand-picked challenge links, local attempt log. No backend. 74 vitest tests,
99% statement coverage on the core.
Live: [pull-the-pin.hintwise.org](https://pull-the-pin.hintwise.org).
See its [README](./pull-the-pin/README.md).

### [`leap-second-lab/`](./leap-second-lab)

23:59:60, a timekeeping lab: TAI, UTC, GPS, Unix and UT1 on one zoomable
timeline with a continuous-UTC projection, a step vs 24 h smear vs UTC-SLS vs
monotonic simulator with a seeded two-host log replay (reordered lines,
receives before sends, backwards clocks), and a library bench of ten
leap-second edge cases recorded from real JS Date, Temporal, Python and
Postgres runs. Four fix-the-bug exercises run hidden tests in a Web Worker.
Hand-written notes replace the LLM explainer. No backend. 47 vitest tests,
99.7% statement coverage on the core.
Live: [leap-second-lab.hintwise.org](https://leap-second-lab.hintwise.org).
See its [README](./leap-second-lab/README.md).

### [`data-structure-city/`](./data-structure-city)

Data Structure City: a hash map, a B-tree, a skip list and an LRU cache driven
by one Redis-like console (SET/GET/DEL/EXPIRE/TICK/RANGE). Rehashes, node
splits and merges, tower promotions and evictions are highlighted and narrated,
and each building has a cost meter with last, amortized and worst-case figures.
Five predict-then-reveal guided tours; instructors share their own as JSON in
a URL fragment. Keyboard navigation and a text narration mode. No backend.
71 vitest tests, 99.8% statement coverage on the core.
Live: [data-structure-city.hintwise.org](https://data-structure-city.hintwise.org).
See its [README](./data-structure-city/README.md).

### [`poincare-paint/`](./poincare-paint)

Poincaré Paint, a drawing toy in the Poincaré disk: every stroke is folded
into the fundamental triangle of a {p,q} reflection group and redrawn under
every tile with Möbius maps, so doodles become Circle Limit patterns.
Rotation or kaleidoscope symmetry, any hyperbolic {p,q} up to 20, a geodesic
brush, an HSV colour wheel, drag to translate the plane (the view is rebased onto a group element
after each step so precision holds however far you go), double-click to glide
a point to the centre, and a measure tool for hyperbolic distance and
triangle angle sum and area. PNG, JPG and SVG export and share links that carry the whole
drawing in the URL. No backend. 65 vitest tests, 100% statement coverage on
the core.
Live: [poincare-paint.hintwise.org](https://poincare-paint.hintwise.org).
See its [README](./poincare-paint/README.md).

### [`tamerlane-board/`](./tamerlane-board)

Tamerlane Board: Timur's fourteenth-century chess on its 11×10 board with
giraffes, war engines and citadels, against an alpha-beta engine in a Web
Worker. Every piece is one line of a Betza-like notation (the giraffe is
`F>R{3,}`), read by the move generator, the overlay and the engine alike. A
piece lab animates a new piece's reach with optional blockers, estimates its
value from mobility, drops it into Timur or classic chess, runs
engine-vs-engine balance games and shares it as a link. The LLM
English-to-notation step is replaced by examples and a syntax table. No
backend. 82 vitest tests, 99% statement coverage on the core.
Live: [tamerlane-board.hintwise.org](https://tamerlane-board.hintwise.org).
See its [README](./tamerlane-board/README.md).

### [`tiny-brains-league/`](./tiny-brains-league)

Tiny Brains League, a classroom ML assignment kit: train the smallest Connect
Four policy network you can under a 5,000-parameter budget, by imitating a
house bot (Adam on a legal-masked softmax, mirrored data) or by an evolution
strategy, in a Web Worker. Submissions are plain JSON weight files validated
against a fixed 84-in/7-out interface, so no student code runs. A round-robin
ladder over fixed openings with colour swaps rates bots by a Bradley-Terry
Elo fit plus an Elo-per-1k-parameters board, with milestone badges, a replay
viewer that flags missed wins and blocks, an ablation log export, and a NumPy
reference runtime checked against the browser by a parity fixture. No
backend. 46 vitest tests, 100% statement coverage on the core.
Live: [tiny-brains-league.hintwise.org](https://tiny-brains-league.hintwise.org).
See its [README](./tiny-brains-league/README.md).

### [`gpu-parallel-puzzler/`](./gpu-parallel-puzzler)

GPU Parallel Puzzler: twelve CUDA-style kernel puzzles on a simulated SIMT
GPU (warps, divergence, coalescing, shared memory and bank conflicts,
barriers, atomics) with a cost model, a CPU-vs-GPU estimate, a race
detector, star grading against par, a warp inspector and deterministic hints
in place of the suggested Claude tutor. Students export progress files and
instructors load them into a class table. No backend. 36 vitest tests, 99.2%
statement coverage on the core.
Live: [gpu-parallel-puzzler.hintwise.org](https://gpu-parallel-puzzler.hintwise.org).
See its [README](./gpu-parallel-puzzler/README.md).

### [`modulo-bias-microscope/`](./modulo-bias-microscope)

Modulo Bias Microscope: paste a JavaScript sampling function (pick an
element, shuffle, weighted choice) and see how far its distribution drifts
from the one intended. Exact mode enumerates every draw sequence from a tiny
random source (1 to 16 bits) and reports each probability as a BigInt
fraction; statistical mode runs a chi-square test on a 32-bit xoshiro128**
stream. Seven-bug gallery with fixes, a shuffle position heat map,
permalinks, and instructor exercise links with an exact-first autograder.
JavaScript only (no Pyodide), no LLM, no backend. 68 vitest tests, 100%
statement coverage on the core.
Live: [modulo-bias-microscope.hintwise.org](https://modulo-bias-microscope.hintwise.org).
See its [README](./modulo-bias-microscope/README.md).


### [`consent-leak-watch/`](./consent-leak-watch)

Consent Leak Watch: for small WooCommerce and WordPress shops and the agencies
that maintain them. The owner records two short visits in Chrome (banner left
alone, and after Reject all), saves them as HAR files and drops them in. The
app finds cookies and requests from about 25 advertising, analytics and embed
services that fired before consent or after the rejection, splits the
recording at the click by reading the banner's own consent cookie (Complianz,
CookieYes, Cookiebot, OneTrust, Borlabs, Real Cookie Banner), and treats a
Google Consent Mode hit sent with consent denied as a note rather than a leak.
Each leak is traced to a plugin by following Chrome's `_initiator` chain back
to a `/wp-content/plugins/<slug>/` file, or by the WordPress handle id of the
inline snippet in the page HTML; when a speed plugin has combined the files,
or PHP set the cookie, it says so instead of guessing. A saved check can be
compared with a later one, which names the plugin that changed version and
now sits behind a new leak. The idea's hosted headless-Chromium scanner with
weekly rescans and email diffs was replaced by this do-it-yourself, fully
client-side core: nothing is uploaded and nothing runs on a schedule. 44
vitest tests, 100% statement coverage.
Live: [consent-leak-watch.hintwise.org](https://consent-leak-watch.hintwise.org).
See its [README](./consent-leak-watch/README.md).


### [`acr-draft/`](./acr-draft)

ACR Draft: for small software companies, edtech especially, that are asked
for a VPAT before a university will buy. The vendor describes the product,
answers twelve yes/no questions that settle Not Applicable criteria (video,
live streams, time limits, gestures, forms, payments or test submissions...),
and attaches axe-core results to each key screen: from a console snippet that
loads axe-core 4.11.0 from cdnjs on a signed-in screen and copies the
results, from an `@axe-core/cli` file covering several pages, or by pasting
the page HTML, which the app strips of scripts and handlers and scans in a
sandboxed iframe with the bundled axe-core. A guided review covers all 50
WCAG 2.1 A and AA criteria, each with a plain-language test, the scan's
findings and an outcome plus evidence note. Fixed rules then set each
conformance level and remark: no Supports from a scan alone, a pass that
contradicts scan failures becomes Partially Supports, every claim needs a
note, Not Evaluated (not allowed for A/AA in VPAT 2.5) stamps the report
DRAFT, and 4.1.1 Parsing is Supports per the 2023 errata. Export is the VPAT
2.5 WCAG edition layout as Word (docx library, lazy-loaded), HTML or print to
PDF, with screens tested and an evidence appendix. Saved project files can be
compared release to release (level changes, new and fixed failures, screens
dropped). The idea's hosted Playwright crawler, Supabase storage and Claude
remark drafting were replaced by this fully client-side, rule-based core.
48 vitest tests, 99% statement coverage.
Live: [acr-draft.hintwise.org](https://acr-draft.hintwise.org).
See its [README](./acr-draft/README.md).


### [`student-journey-check/`](./student-journey-check)

Student Journey Check: for coaches, tutors and small academies that sell
courses from their own WordPress site with Tutor LMS. A test student walks
eight steps the way real students do: the site opens (critical error,
maintenance, database error, PHP warnings), login through `/wp-login.php` or
a custom page (wrong password, CAPTCHA, two-factor and silent failures told
apart), the dashboard (bounced back to login, a popup already open, course
not listed), the course page (enrolled or offered "Enroll Now"), a lesson and
its video (access denied, YouTube embeds that hit Error 153 because of a
`no-referrer` policy, empty players), the quiz page (opened, never taken),
the certificate page ("Nonce not matched") and the price a logged-out visitor
sees (struck-through sale prices, missing or changed prices, several
currency formats). Each step reports Works, Look at this, Broken or Not
checked with the page's own words and what to try, plus a ready-to-forward
alert email, a text report and new/fixed/still-broken changes against the
last check on the same device. A demo tab runs the same checker in the
browser against a pretend Tutor LMS academy with seven switchable breakages
taken from 2026 support-forum reports. Real sites are read by one stateless
Netlify function, `POST /api/step`, called once per step so each call fits
the 10-second limit; the session cookies travel with the browser, the
password goes only to the login step and nothing is stored. Requests stay on
the host the owner typed, every hop is DNS-checked against private and
reserved addresses, and redirects are followed by hand. The idea's
Playwright worker, screenshots, Supabase schedules and daily email alerts
were replaced by this on-demand, HTML-reading core: no browser runs, so
script-only problems and actual video playback are out of reach. 141 vitest
tests, 99% statement coverage.
Live: [student-journey-check.hintwise.org](https://student-journey-check.hintwise.org).
See its [README](./student-journey-check/README.md).


### [`dossier-comment-reflector/`](./dossier-comment-reflector)

Dossier Comment Reflector: for faculty preparing a promotion, tenure or
post-tenure dossier that asks how student comments changed their teaching.
Comments come in as CSV exports (the comment, course and term columns are
guessed, several comment columns per file are kept with their question, "N/A"
answers skipped) or as pasted text, one course and term at a time. Term labels
in any common form ("Fall 2024", "SP25", "2024-25 Semester 2") are put in
calendar order. Each comment is split into clauses and sorted into thirteen
built-in themes plus any the user adds by keyword; tone comes from a word list
with negation, intensifiers, "too <word>" and contrast handling, so one comment
can be positive on clarity and critical on exams. A theme-by-term table shows
mentions and critical counts per course. The user records each course change
in their own words with its first term; the app ticks matching themes and
compares mention share and critical share before and after, refusing to judge
with fewer than five mentions on a side. The quote picker balances praise and
criticism, spreads picks across terms, drops near-duplicates, honours pins and
exclusions, and replaces titled names, listed names and emails with
[name]/[email]. The reflection draft (intro, one paragraph per change with
before/after numbers and verbatim excerpts, strengths, still working on) fits
a pages x words-per-page budget by dropping material in a fixed order and saying
what it dropped; bracketed placeholders mark what only the author can write.
It exports to Word (docx, lazy-loaded), plain text, and a coded-comments CSV;
projects save to a local JSON file and nothing is stored or uploaded. The idea's
Claude clustering and drafting, Supabase and Stripe were replaced by this
deterministic, browser-only core. 101 vitest tests, 99% statement coverage;
zero axe WCAG 2.1 AA violations in light and dark mode.
Live: [dossier-comment-reflector.hintwise.org](https://dossier-comment-reflector.hintwise.org).
See its [README](./dossier-comment-reflector/README.md).


### [`accessibility-fleet-log/`](./accessibility-fleet-log)

Accessibility Fleet Log: for web agencies and freelancers who maintain 10 to
100 small-business websites on a care plan and need to show each client,
month after month, where its site stands on accessibility. Results come in
from free checkers the agency already runs, with nothing installed on client
sites: axe-core JSON (the browser extension, a console snippet or bookmarklet
the app provides, or `@axe-core/cli` arrays), pa11y and pa11y-ci JSON,
Lighthouse JSON, or a CSV from any tool (page, issue, WCAG, severity, count and
status columns are guessed, and can be picked by hand). Only failing rule ids,
WCAG criteria, element counts and page addresses are kept; the snippet drops
element HTML and selectors before copying. Imports are matched to a client by
host, with a warning for pages from another site. The issue log replays each
site's checks in date order: an issue (one rule on one page) is found on the
first check that reports it, fixed on the first later check of the same page
that does not, and marked as come back when it returns, so a partial check
never closes issues on pages it skipped. The fleet dashboard shows last check
("check due" after 35 days), open, critical, the change since the previous
check, fixes in 30 days and statement state per site, plus WCAG criteria that
recur across clients. Each site gets a draft statement (EU wording naming EN
301 549 and the BFSG with the MLBF as enforcement body, US wording on the ADA,
or both; WCAG 2.1 or 2.2 AA target) whose status never outruns the evidence:
open target issues give Partially conformant, a clean automated check alone
gives Not yet confirmed, and "meets the standard as far as we know" needs a
manual review in the last year. Statements are saved as dated versions with a
line diff between them. The monthly white-label report (agency name, brand
color darkened to 4.5:1 on white, footer line) lists fixed, new and open
issues and prints to PDF or downloads as HTML. Data is kept in localStorage
with a fleet-file backup. The idea's companion WordPress plugin, Supabase
dashboard and server-side PDFs were replaced by this browser-only core.
72 vitest tests, 99% statement coverage; zero axe WCAG 2.2 AA violations in
light and dark mode.
Live: [accessibility-fleet-log.hintwise.org](https://accessibility-fleet-log.hintwise.org).
See its [README](./accessibility-fleet-log/README.md).


### [`misrepresentation-preflight/`](./misrepresentation-preflight)

Misrepresentation Preflight: for owners of small online stores whose Google
Merchant Center account is suspended (or at risk) for Misrepresentation, a
cross-page consistency check to run before spending a review request. The
owner enters the store address, optionally adds the product feed (Merchant
Center TSV/CSV export, RSS/Atom XML, or a Shopify product export) and what
they told Merchant Center (business name, phone, email, postcode, return
window, handling and transit days). The checker reads robots.txt and the home
page, then the contact, about, shipping, returns, terms, privacy and FAQ pages
(from the home page's links, falling back to each store builder's usual
policy addresses), listing pages and up to 15 product pages, feed links
first: at most 50 pages, two at a time. Each page is reduced to facts: emails,
phones (tel: links and labelled text, compared by their last nine digits),
business names (Organization JSON-LD, og:site_name, the copyright line),
addresses and postcodes, shipping windows split into handling versus delivery
and standard, express or international, return windows and no-returns
statements (conditional and item-specific exceptions excluded), free-shipping
thresholds, product offers from JSON-LD (ProductGroup variants included),
microdata, price meta tags and the visible price and cart button, the number
of Product data blocks, and eight families of risky wording. Checks compare
like with like across pages and against the feed and Merchant Center:
different phones, a personal mailbox next to the store domain, unrelated
business names, different postcodes, clashing handling or delivery times,
feed handling and transit versus the site, different free-shipping minimums,
different return windows, no-returns next to a return window, visible price
or stock versus product data, duplicate Product data that disagrees, feed
price, stock and currency versus the landing page, feed links that 404 or
leave the store, missing contact, shipping, returns and terms pages and
policy links that 404 (guessed addresses and 403 refusals are not counted).
Evidence is grouped by value, so a site-wide banner does not crowd out the
policy page's sentence. Findings are ranked fix first / fix soon / worth a
look and carry the page, the sentence and a fix. Policy and contact pages are
read even where robots.txt disallows them (the owner confirms ownership) and
the report lists them; other disallowed pages are skipped. A Netlify function
(`/api/page`, `/api/robots`) reads one page per call with an SSRF guard and
same-host redirects and returns only the extracted facts, never the HTML.
A dated re-check log in localStorage records each check, notes and what was
fixed or is new since the last check of the same store; it exports as CSV and
the report as Markdown. The built-in sample shop (Fernhill Candle Co.) runs
entirely in the browser with 14 planted contradictions and an "after fixes"
version. The idea's Flask crawler, parsing queue and Supabase scan history
were replaced by this deterministic core. Tried against several live Shopify
and WooCommerce stores during the build, which removed false positives (tel:
links with encoded spaces, section numbers read as phones, "Non-Returnable
Items" headings, conditional no-returns sentences). 99 vitest tests, 99%
statement coverage.
Live: [misrepresentation-preflight.hintwise.org](https://misrepresentation-preflight.hintwise.org).
See its [README](./misrepresentation-preflight/README.md).

### [`popup-check/`](./popup-check)

Popup Check: for owners of small online stores who add email popups, age
gates, cookie banners and chat buttons through apps, a bookmark that checks
each open overlay with the keyboard and a screen-reader view and produces a
dated report. The owner opens their store, waits for the popup and clicks the
bookmark; a panel in a shadow root (ignored by every check) finds the open
overlays: dialogs (`role=dialog`/`alertdialog`, `aria-modal`, open
`<dialog>`) and `position: fixed` elements, merged so a backdrop and its
dialog count once, classified as email/discount popup, age gate, cookie
banner, chat button or other by known-app marks (about 35 apps: Klaviyo,
Privy, OneTrust, Cookiebot, Tidio, Intercom, Shopify Inbox and others, by
id, class, tag and frame/script address), wording, size and position; site
headers, off-screen drawers and hidden elements are skipped. Static checks
read the page: dialog role, dialog name, background hidden (aria-modal,
`:modal`, or every sibling up the tree aria-hidden/inert), close control
(found by name or close/dismiss marks; symbol-only names like a bare × and
unreachable close controls fail), close/chat target size (24 px), field
labels (placeholder-only is a warning), button/link names, image alt,
contrast (WCAG luminance, alpha blending up the ancestor chain, large-text
threshold, pictures and gradients skipped) and "fake buttons" (clickable-
looking elements that cannot take focus, outermost only). Accessible names
follow a practical subset of the accname rules. Keyboard tests: focus-in is
read from where page focus was before the panel took it; the simulated Tab
test focuses the last and first controls, dispatches Tab/Shift+Tab keydowns
(with legacy keyCode) and, when the popup's own code does not move or hold
focus, predicts the browser's next stop from the document Tab order; Escape
is run only on request (it closes the popup) and also checks where focus
lands. The guided test records the owner's real Tab and Escape presses
(focusin and keydown in the capture phase) and its results replace the
simulated ones. Reports pack into the address hash (deflate-raw via
CompressionStream, base64url, plain fallback) for the site, which shows each
check with the fix, whose job the fix is (app settings or support versus the
theme), a support message to copy, a comparison with the previous report of
the same store (fixed, new, still failing, new and gone popups), print to
PDF and copy as text; history lives in localStorage. A practice shop has
five sample popups (badly and well built discount popups, an age gate, a
cookie banner with one fake link, an unnamed chat icon). The idea's
Playwright crawler that triggers popups by timer and scroll, axe-core worker,
Supabase history and weekly re-check were replaced by this browser-only
core; the bookmark is esbuild-bundled from `src/panel/entry.ts` into one
self-contained `javascript:` link (about 60 KB). Tried in Chromium on a page
with a Klaviyo-style popup, including the guided test with real key presses
and the report window. 54 vitest tests, 99% statement coverage; zero axe
WCAG 2.2 AA violations on the site, the report view and the panel in light
and dark mode.
Live: [popup-check.hintwise.org](https://popup-check.hintwise.org).
See its [README](./popup-check/README.md).

### [`health-page-tracker-watch/`](./health-page-tracker-watch)

Health Page Tracker Watch: for therapists, small clinics, med spas and
wellness studios and the people who run their websites, a monthly check of
which outside tools on the booking, intake and service pages send visitor
information to other companies. The owner records their pages in the
browser (a HAR from the Network tab) or pastes a page's source. The HAR
reader assigns every request to its page by `pageref` (falling back to
navigation order), keeps only requests to other sites, and notes whether a
request carried the full page address in its URL, POST body or Referer,
which is what tells a vendor which service the visitor was reading about.
The page-source reader takes `src`/`href`/`action` attributes and addresses
inside inline scripts, after removing ordinary links, meta tags,
canonical/alternate links, comments and JSON-LD. Pages are guessed as
booking, intake, service/condition, contact, home or other from address and
title keywords, and the owner can change any of them. A hand-kept vendor
table of 82 tools (ad pixels, analytics, session recording, chat,
accessibility widgets, booking and practice systems, forms, email
marketing, call tracking, reviews, video, maps, fonts, code libraries,
payments, website platforms) records each maker's public BAA position as
signs, some plans, no, or "ask the vendor" when unconfirmed, with a dated
review stamp on every report. Levels: Review now (a tool that sees what
visitors do or type runs on a health page and its maker does not sign a
BAA or it is unconfirmed), Confirm (BAA on some plans, a file server, or an
unknown company on a health page), Not on health pages, and Signs a BAA.
The practice profile (HIPAA-covered, wellness business, not sure; clients
in Washington, Nevada or Connecticut) changes the explanations, not the
findings. A saved check (JSON the owner keeps) is compared with the next
one: new tools, tools that spread to more health pages, more urgent
levels, tools gone from pages checked again, and vendors whose BAA status
changed in the table. Exports: a Markdown summary for the web person, print
to PDF, and a monthly `.ics` reminder. The idea's Playwright crawler,
Supabase history and monthly email alerts were replaced by this
browser-only core; the example practice uses the reserved `.example`
domain. 53 vitest tests, 99% statement coverage.
Live: [health-page-tracker-watch.hintwise.org](https://health-page-tracker-watch.hintwise.org).
See its [README](./health-page-tracker-watch/README.md).

### [`donation-receipts/`](./donation-receipts)

Donation Receipts: for volunteer treasurers of small Australian charities,
churches and community groups, and the bookkeepers who serve several of
them, numbered donation receipts and 30 June statements made from the gifts
already in Xero or the bank, without invoicing each gift. The treasurer
drops in Xero's Account Transactions report (Excel .xlsx, read by a small
built-in reader: ZIP central directory, `DecompressionStream('deflate-raw')`,
shared and inline strings, sheet found through the workbook relationships)
or a bank CSV. Columns are guessed from the header row, or from cell
contents when a bank file has no header; Xero's per-account section rows
become an account filter that defaults to the donations account; credit,
debit, positive or negative amounts and day- or month-first dates can be
switched with a live preview. Re-importing is safe: lines are keyed by date,
amount and normalised bank text, and only the surplus of identical lines is
added. Donor suggestions come from the bank text after removing bank noise
words (full name, initial plus surname, surname only, first name), from
bank text and envelope or member numbers learned when a gift is linked, and
a bonus for a repeat amount; "link clear matches" links only where one
donor clearly wins. Receipts are numbered with a prefix and a next number
that skips any number already used; voiding needs a reason, keeps the
number in the register and frees the gift for a new receipt. Wording
depends on DGR status and, for gifts before 1 July 2024, the old $2
floor; the ABN is checked
with the ATO check-digit rule. Statements list each donor's gifts in a
financial year with receipt numbers and the deductible total, and flag
gifts with no donor. Output: PDFs from a small writer using the built-in
Helvetica fonts (WinAnsi, AFM widths for wrapping, one page per receipt or
statement, verified with pdfinfo/pdftoppm), mailto links with the receipt
text, a receipt register CSV, a statement list CSV and a JSON backup.
Several organisations per browser for bookkeepers; data in localStorage
with a warning when the browser will not save. The idea's Xero OAuth,
Supabase and Resend email were replaced by this browser-only core.
Example: a made-up community pantry with a Xero-style export. 74 vitest
tests, 99.7% statement coverage; zero axe WCAG 2.2 AA violations in light
and dark mode.
Live: [donation-receipts.hintwise.org](https://donation-receipts.hintwise.org).
See its [README](./donation-receipts/README.md).

### [`us-duty-price-sheet/`](./us-duty-price-sheet)

US Duty Price Sheet: for UK makers who sell handmade goods to US customers
through Folksy or their own shop and post with Royal Mail duty paid (DDP).
Since US de minimis ended for mail, each product needs a US 10-digit code,
the duty has to be folded into the price or the postage, and a whole
catalogue has to be redone at every rate change. The app bundles a slice of
the official US tariff schedule (2026 HTS Revision 22, 6,839 ten-digit lines
from 30 chapters handmade goods fall into, each with its full legal wording
chain and inherited general rate), fetched at development time by
`scripts/fetch-hts.mjs` because the USITC service refuses cross-site browser
calls. A curated map of about 50 handmade product types suggests 1 to 4
codes each with a plain note on when each applies; free search over the
wording and typed codes cover the rest, and the maker confirms every code.
Duty = general rate (parsed from "6.3%", "Free", "25.4¢/kg + 7.7%", "¢
each", "/gross", "/doz."; litre or sugar-based rates fall back to a rate set
by hand) + the hand-curated UK layer (10%, heading 9903.05.81, Section 301
since 24 Jul 2026, cross-checked against the bundled data by a test) + any
weight or per-item part converted at the maker's exchange rate. Two ways to
pass it on: US postage = band label price + duty + Royal Mail's 50p handling
fee, with an each-extra-item figure for Folksy-style postage profiles; or a
US item price = (UK price + fee) / (1 - rate), so the maker keeps their UK
price after duty on the higher price, rounded to a chosen ending in pounds
and dollars. Warnings for value-dependent codes, codes whose rate changed
since confirmation, parcels over the $2,500 duty-paid limit, bands too
light, non-UK goods, and categories US partner agencies watch (toys and
children's products, cosmetics, food, wood, textile labels). "What
changed": the maker saves a snapshot once their shop matches the sheet; a
later data refresh, UK layer change, postage price or product edit lists
each product to update with before and after and the reason. A refresh
records changed rates in `rate-history.json`, which drives a "tariff data
updated" notice for returning makers. What-if UK layer, CSV import (Shopify
export with variant rows, or any spreadsheet; unit-aware weights), postage
table / US price list / full sheet CSV, print, monthly .ics reminder, JSON
backup; localStorage with a not-saving warning. Postage bands start as
clearly labelled examples, not Royal Mail prices. The idea's nightly USITC
job, Supabase and emails are replaced by this browser-only core.
Live: [us-duty-price-sheet.hintwise.org](https://us-duty-price-sheet.hintwise.org).
See its [README](./us-duty-price-sheet/README.md).

### [`qualified-overtime-checker/`](./qualified-overtime-checker)

Qualified Overtime Checker: for owners of small US employers with hourly
staff (trades, restaurants, clinics, shops) and the bookkeepers who prepare
their W-2s. From tax year 2026 the W-2 reports qualified overtime (the
FLSA half-time premium) in Box 12 code TT, and payroll systems often get it
wrong: one rate where an employee worked at two, overtime counted per pay
period instead of per workweek, the whole overtime pay in the box, or a
bonus left out. The first weekly build (seven build days, 10 to 11
November 2026) and the first app on the shared platform. The browser
rebuilds fixed 168-hour workweeks from a timesheet export (Toast time
entries and QuickBooks Online time activities recognised by their columns,
any other CSV mapped once and remembered per file; re-imports add without
duplicates), computes the regular rate from all remuneration (weighted
average across rates, shift differentials, tip-credit hours at the
minimum wage, non-discretionary bonuses and commissions spread back over
their earning weeks with days-weighted edges, tips, gifts and
discretionary pay left out), and assigns each week's premium to the year
of its pay date. With overtime lines in the file the figure is capped at
what was actually paid and the shortfall is flagged. Each employee's
figure is compared with the payroll's, and a difference comes with the
likely cause (blended rate, pay-period overtime, full overtime pay, missed
bonus, year-end week). Social Security numbers are dropped at the parser
by header and by value, never stored or exported. Output: an employer
summary PDF and a worksheet PDF per employee from a small built-in writer
(Letter landscape, Helvetica, tables across pages), the W-2c list CSV of
exactly the flagged employees, results and worksheet CSVs and a print
view. Client files live in the browser, or, after Google or magic-link
sign-in through the platform's Supabase, in schema
`app_qualified_overtime_checker` with row level security per user, a
compact stored form and size and count caps; a file can be moved back to
the browser or deleted at any time. No LLM: every figure is arithmetic
with a cited rule (29 CFR 778, IRS FS-2026-13). 236 vitest tests, 98.6%
statement coverage, and a Playwright walkthrough.
Live: [qualified-overtime-checker.hintwise.org](https://qualified-overtime-checker.hintwise.org).
See its [README](./qualified-overtime-checker/README.md).

### [`four-ghosts/`](./four-ghosts)

Four Ghosts, Four Targets, a maze-chase AI lab: four chasers on an original
maze pick each move with the documented arcade greedy target-tile rule, and
the app draws every target tile, candidate exit and squared distance. Single
tick stepping forward and back, a Ghost cam decision table, the up-direction
overflow bug on a toggle, six lesson scenarios, and a Web Worker that races
target-tile ghosts against BFS and A* pursuit (captures per minute, bunching,
spread). No backend. 55 vitest tests, 99.6% statement coverage on the core.
Live: [four-ghosts.hintwise.org](https://four-ghosts.hintwise.org).
See its [README](./four-ghosts/README.md).

### [`lewis-alt-text/`](./lewis-alt-text)

Lewis Structure Alt Text: upload an image of a Lewis structure or a related
chemistry figure and get alt text for screen reader users. The rules are a
chemistry accessibility skill by a collaborator, sent to Claude unchanged as
one cached system block, with the visitor's answers to the skill's usual
questions (question or answer key, lesson focus, context) in the user turn.
The reply is parsed into alt text, a clarifying question or an error, with an
optional atom-by-atom verification audit, and checked mechanically against
the skill's hard rules (no bond-type names, no Unicode symbols, spaced
two-letter element symbols, at most 20 sentences). Images are resized in the
browser to fit the gateway's 1 MB limit. Model calls go through the LLM
gateway for signed-in visitors or straight to api.anthropic.com with the
visitor's own key; nothing about a figure is stored. A command-line tool runs
the same TypeScript core through the local claude CLI. 126 vitest tests,
99.7% statement coverage, and a Playwright walkthrough with the model faked.
See its [README](./lewis-alt-text/README.md).


### [`delivery-canary/`](./delivery-canary)

Delivery Canary for digital shops: for Shopify shop owners who sell
downloadable files (patterns, ebooks, presets, printables) and find out a
download email went to Spam, or its link broke, only when a customer writes
in. The second weekly build (seven build days, 12 to 18 November 2026), on
the shared platform. One engine checks a delivery email, parsed in the
browser and never uploaded: where it landed, SPF, DKIM, DMARC and DKIM
alignment with the From domain, a free-mailbox sender, transit time, the
delivery app, and the download link, tested server side through an
SSRF-guarded, DNS-pinned fetch (status, type, size, SHA-256) and compared
with the shop's baseline file. Three feeds use that engine: a dropped .eml,
a seed Gmail inbox read over IMAP with a Google app password (read-only,
Gmail's own placement: Primary, Promotions, other tabs, archived, Spam), and
canary orders, free tagged draft orders placed through the shop's own Shopify
Dev Dashboard app (client credentials grant, scopes checked, the secret and
the canary address sealed together with AES-256-GCM). A Netlify Scheduled
Function runs weekly or daily canaries, proves itself to key-checked security
definer functions instead of holding the service-role key, and sends Resend
alerts (Spam, a failed check, no email, a refused order) and a weekly digest
with one-click unsubscribe and caps in SQL. A late download order scan reads
Shopify's Orders CSV through a 12-column allowlist (customer details never
leave the parser) or the Admin API, and lists paid download orders still
unfulfilled after a grace period. Data in schema `app_delivery_canary` with
row level security on every table and rate limits as insert triggers. No LLM:
every finding is a rule. 552 vitest tests, 99% statement coverage, and six
Playwright walkthroughs. The seed inbox, Shopify and scheduled paths have run
only against scripted fakes so far.
Live: [delivery-canary.hintwise.org](https://delivery-canary.hintwise.org).
See its [README](./delivery-canary/README.md).


### [`tagging-doctor/`](./tagging-doctor)

Tagging Doctor for LaTeX courses: for faculty in math, statistics, computer
science, physics and engineering who write their notes and problem sets in
LaTeX, and for the accessibility offices and instructional designers who must
get them into tagged, accessible PDFs before the April 2027 ADA Title II
deadline. The third weekly build (seven build days, 19 to 24 November 2026),
built under the HintWise workflow, with a written spec, code reviews and
acceptance checks by separate roles, on the shared platform. A scan in the browser reads a dropped zip or `.tex` file with its own
zip reader (limits checked before anything is unpacked, student-record files
and folders never read), follows `\input`, `\include`, `\subfile` and the
project's own class and style files, and looks each class and package up in a
converted copy of the LaTeX Project's tagging status list, so every blocker
comes with its file, line, the Project's own words and a fix. Fix cards then
build a copy in the browser: the `\DocumentMetadata` line for PDF/UA-2 in the
document's language, LuaLaTeX and the pdfTeX-only packages removed, tested
package swaps, and the alt texts the person approves (typed, or drafted from the
figure's image and its surrounding text with their own Anthropic key or through
the HintWise LLM gateway), with a unified diff that applies with `patch`.
Signed in, the copy and the original are compiled with LuaLaTeX and checked
with veraPDF against PDF/UA-2 by a checker mounted in backend-hub, which became
a Docker image with TeX Live for it: a separate TeX user, no shell escape, no
network for any tool a job runs, one job at a time, time and memory caps, and
hostile fixtures that try to read other jobs, the environment and the network.
Courses, saved scans, checks and approved alt texts live in schema
`app_tagging_doctor` with row level security; approved texts come back on a new
version of a project by each figure file's SHA-256, and a printable course
report gives each project's verdict, latest check and alt-text coverage. 871
vitest tests at 99% statement coverage, the checker's own tests and image tests
on the hub's image, and a Playwright walkthrough with axe-core on every screen.
The fixes do not make every document pass: the test lecture notes go from
4,785 failed checks to 181, all of one clause that needs work by hand.
Live: [tagging-doctor.hintwise.org](https://tagging-doctor.hintwise.org).
See its [README](./tagging-doctor/README.md).

### [`screen-reader-journeys`](https://github.com/pisan-labs/screen-reader-journeys)

Screen Reader Journeys: walk a website the way a keyboard and screen reader
user does, and write down what they would hear at every step. A journey is a
short script of what a user does ("Home page: Tab order", or "open a shared
STEM image, choose the Braille view, download the file, hear that it
downloaded"), written against roles and accessible names rather than CSS
selectors. A real Chromium runs it with the browser keyboard and records a
transcript: each key press, the focused element's role, name and states from
the accessibility tree, live-region announcements, and, in the virtual mode,
the speech of an emulated screen reader (Guidepup Virtual Screen Reader). It
flags focus with no name, focus inside `aria-hidden`, no visible focus
indicator, keyboard traps and announcements that never come, and compares
modes or two runs of the same site step by step. It was built to check the
STEM Accessibility project's braille, tactile-graphic and sonification
features; the Tab-order journey works on any public site. It lives in its own
repository: a command-line tool with GitHub workflows (including real Orca and
NVDA runs on GitHub's runners), and a hosted HintWise service. The service is
a Vite and TypeScript dashboard on Netlify with the platform's sign-in, a
worker on its own Render service (free plan) that runs the walker and virtual
modes in a sandboxed Chromium for any public address (private, loopback and
link-local addresses refused), and schema `app_screen_reader_journeys` with
row level security; the worker holds no service-role key and reaches the
database only through token-checked functions. Limits: 10 runs a day per
person and 40 in all, three waiting or running per person, and a run stops
after 15 minutes. The free host sleeps when idle and has 0.1 CPU, so the
first run after a quiet spell can wait up to a minute and a run with several journeys or both
modes can hit the time limit. Transcripts are evidence for a reviewer, not a
replacement for testing with real screen readers and the people who use them.
Live: [screen-reader-journeys.hintwise.org](https://screen-reader-journeys.hintwise.org).
See its [README](https://github.com/pisan-labs/screen-reader-journeys#readme).

### [`heard-as-check/`](./heard-as-check)

Heard-As Check for tagged PDFs: for the developers of tools that produce tagged
PDFs (HTML-to-PDF pipelines, Typst and LaTeX tagging, report and invoice
generators) and for small PDF-remediation teams. A validator such as veraPDF
says whether a file follows the rules of PDF/UA; it does not say what a
listener hears. Here a signed-in person drops a PDF, and a sandboxed Chromium on
backend-hub opens it in pdf.js, reads the accessibility tree of pdf.js's tagged
layer through the DevTools Protocol, and reads the file's structure tree and
marked-content text; veraPDF then runs on the same file. In the page, pure
TypeScript turns that into a transcript in a fixed grammar ("heading level 2",
"table, 3 rows, 2 columns", "figure, no description"), the reading the tags
intend, and a diff in eight classes: file faults (a figure with no
description, text outside any tag, a table without fitting headers, Hebrew or
Arabic stored in visual order, a change of script with no language, alt text
that repeats what is heard) and reading differences (text in another order, or
lost, added or with another role). What the viewer pair itself does on every
file, such as hearing no tag with its text, is listed apart as a viewer quirk
and never counted. The verdict puts the validator and the reading side by
side, in one of six plain sentences. Three recorded examples open without
signing in. Saved runs (never the PDF, and transcript text only when asked)
go to a schema of the app's own with row level security, with documents,
comparisons of two runs and a baseline; an API key and a sample GitHub
Actions workflow run the same check in a team's CI and post the new faults on
the pull request, failing the build only on a fault the baseline did not
have. Export and delete everything are one button each. The page is tested at
WCAG 2.2 AA with axe on every screen, by keyboard alone and on a phone. The
one honest limitation: it is a simulation from one pinned viewer pair,
pdf.js 6.5.438 in Chromium 158, not a real screen reader, and NVDA, JAWS,
VoiceOver or Acrobat may read the same file differently.
Live: [heard-as-check.hintwise.org](https://heard-as-check.hintwise.org).
See its [README](./heard-as-check/README.md).

### [`bot-ladder/`](./bot-ladder)

Bot Ladder: a tiny real-time strategy game played by bots that people write in
JavaScript, for hobby programmers, for people comparing coding agents and for
CS instructors who want a class project with a scoreboard. Two bases, workers
that mine ore, a barracks, marines and brutes, fog of war and a seeded random
source, on three maps; the engine in `src/core/` is plain deterministic
TypeScript with its numbers in one rules file, so a match is a seed and a list
of accepted commands, and a replay is re-simulated tick by tick rather than
stored as frames. A bot never runs as JavaScript in the page: it runs in
QuickJS compiled to WebAssembly, in a Web Worker, with a WebAssembly memory of
a fixed maximum, no host function at all, and a fuel budget counted in the
interpreter's own interrupts, so the same bot spends the same fuel on any
machine; built-ins that walk an array or read a string are rewritten or
charged by size, `Date` is frozen at 1 January 1970, and `Math.random`,
`BigInt`, `eval`, `Promise` and async functions are out. Practice needs no
sign-in: write a bot, run it against one of four house bots in a few seconds,
and scrub the replay with a bot console that shows its log lines, its errors
and the commands the engine dropped (the first 100 of each player's), with
the reason. Signed in, bots are saved with every version in a
schema of the app's own with row level security; entering one in a ladder
queues it for the next round, which a mount on backend-hub plays in worker
threads with the same sandbox and the same interpreter build as the page,
byte for byte the same replays, Elo ratings with Wilson intervals, a CPU-time
rule that voids and then rejects a bot that is slow outside its fuel, and a
lock that keeps rounds out of the way of the hub's other heavy jobs. Teachers
get class ladders with join codes; a separate track takes bots a coding agent
wrote, with a self-declared note and a Markdown file of the rules to hand to
the agent; admins can run a round, hide abusive names and see who has signed
in, with each person's first and last visit.
The page has a content security policy that allows the interpreter only from
its own origin, keyboard control of the viewer, a live region, and a 375 px
layout checked by Playwright and axe. The honest limitation: rounds run on one
small shared server, so a new entry waits for the next round rather than
being rated at once, and the agent track's notes are taken on trust.
Live: [bot-ladder.hintwise.org](https://bot-ladder.hintwise.org).
See its [README](./bot-ladder/README.md).

### [AI for Professors](https://github.com/pisan-labs/ai-for-professors) (own repository)

A free online course for college and university teachers in any discipline,
widening Yusuf Pisan's guide for STEM professors: a short history of language
models, choosing one, what students actually do with AI (dated, sourced
surveys), detectors and why they fail, a course AI policy built in the page,
AI literacy, stress-testing and redesigning assignments, secure assessment,
discipline playbooks, feedback and grading, accessibility, and building small
course tools. Twenty-two modules, each with quizzes, and ten small projects (a
comment bank from a rubric, a reading guide, discussion prompts at three
levels, a grade chart, a course FAQ, alt text for figures, a bench checklist).
Every worked example is a real run of the `claude` command-line tool, quoted
verbatim against its saved raw output, run from a clean environment so that no
session context can leak into a transcript, and checked by tests (a canary
run, prompt-token bounds, and a leak scan of every output). Facts are read
from their sources and a module stays marked Draft until each claim holds.
Progress stays in the browser. Signed in through the shared HintWise sign-in
(Google or an emailed code), teachers share their Claude artifacts in a public
gallery with their names and thumbs up, and "Run it here" boxes call Claude on
the HintWise key through the capped gateway (20 runs a day and 60 a week per
person). Built with Astro, in its own repository; the course's backend is a
schema of its own with row level security on the shared database.
Live: [ai-for-professors.hintwise.org](https://ai-for-professors.hintwise.org/).
Code: [pisan-labs/ai-for-professors](https://github.com/pisan-labs/ai-for-professors).

### [`brick-by-constraint/`](./brick-by-constraint)

Brick by Constraint: a shape made of cubes turned into standard bricks you can
buy and snap together, for hobby builders who design their own models, voxel
artists, and teachers and students of graph algorithms and search. A shape
comes from one of six samples, a MagicaVoxel `.vox` file (read in the
browser, scaled down to 48 cells a side and 8,000 cells with a note saying by
how much), a PNG or JPEG read as a height map, a draw editor, or layer text.
The engine in `src/core/` is integer-only TypeScript: a greedy tiler over
eleven brick kinds that staggers the seams from layer to layer, with a
validator; a stud-connection graph and union-find that call each brick
grounded, hung or floating and flag the weak joins that stand on one stud,
with a verdict and "Add supports"; a build order (grounded bricks by layer,
then hung ones by breadth-first search) in steps of twelve; and a seeded local
search in a Web Worker that trades bricks for fewer stacked seams without ever
making the verdict worse, giving the same layout in Chromium, Firefox and
WebKit as in Node. The results are a layer view, an isometric view in four
turns, a turning 3D view drawn on a canvas of its own, above the summary card
and the tabs on every tab and loaded with the bricks, every brick outline
readable on all sixteen colours in both themes, a Steps tab that prints as
instructions, a parts list as CSV, and an LDraw file in build order that
LeoCAD or LDView opens. Signed in, models are saved in a schema of the app's own with row level security; a share link
opens a page with the check, the 3D view and the steps for anyone who has it,
with no public list, and an admin can stop a person's links. About is made
from the same tables the page uses (bricks, colours, limits, keys), and the
README's word list is checked against it; the page is checked with axe in both
themes, by keyboard alone and at 375 px. The honest limitation: it checks how
the bricks connect, stud to stud, not physics; it does not know weight, how
hard studs grip, or glue, so a model that "holds together" here can still tip
or sag.
Live: [brick-by-constraint.hintwise.org](https://brick-by-constraint.hintwise.org).
See its [README](./brick-by-constraint/README.md).

### [`term-puzzle-season/`](./term-puzzle-season)

Term Puzzle Season: a short coding-puzzle season for a class or a coding club,
on the organiser's own calendar, for university CS instructors and club
advisers. An organiser makes a group (it comes with a warm-up season and its
first puzzle), sets a season of puzzles from a library of six original ones at
three levels, daily or weekly, with the first opening and each puzzle's window
in the group's time zone (clock changes handled), states whether AI help is
allowed, and gives out a join code or an invite link. Players join with a
nickname, never their email, and each gets their own input for every puzzle,
made in the organiser's browser from a seed (the engine runs in the page:
every puzzle has a generator, two independent solvers that must agree, and a
worked example), with one answer checked by the database against salted
hashes; the second stage opens when the first is solved. An organiser can also
upload a puzzle of their own as a CSV of inputs and answers, read as UTF-8
only, with the answers hashed in the browser before anything is sent, and
hand out up to 500 inputs without repeats. The board counts the days (or
weeks) a player solved and their streaks, never speed, in SQL and in an
independent TypeScript reference that the tests hold to the same table; it can
be shared as a read-only link and downloaded as CSV. Player data is deleted by
group, a number of days after the group's last puzzle closes in any of its
seasons, by a scheduled Netlify function and whenever someone signs in. Sign-in is the platform's (Google or
an emailed code), and the data is a schema of the app's own with row level
security; the page is checked with axe in both themes, by keyboard alone, at
375 px and with Lighthouse's mobile preset. The honest limitation: it cannot
stop a player from asking an AI, and the library's solvers are published with
the source, so a player who runs one on their own input gets their answer;
per-player inputs stop answers being shared, not that, which is why the board
counts showing up rather than speed and seasons are ungraded.
Live: [term-puzzle-season.hintwise.org](https://term-puzzle-season.hintwise.org).
See its [README](./term-puzzle-season/README.md).

### [Let Me Claude That](https://github.com/pisan-labs/let-me-claude-that-for-you) (own repository)

Let Me Claude That, a HintWise app in the spirit of Let Me Google That For
You: someone asks you a question Claude could answer, and you send them a link
that replays the question being asked and Claude's real answer arriving. The
creator types the question (at most 500 characters) and picks a tone: Snarky,
Kind, or Teach, which adds up to three tips on asking well, picked by simple
rules from the question with no extra model call. Tones change only the
captions and the punchline, never the answer. The answer is made once, when
the link is made, and stored; opening a link never asks Claude again. It comes
from Claude Haiku through the HintWise LLM gateway, which holds the key and
enforces the app's model allow-list, its output limit and its daily, weekly
and monthly caps; the app's Netlify Function calls it with a secret app key,
behind a Cloudflare Turnstile check, and refuses new links when either is
missing rather than falling back to a canned answer. A creator can instead use
their own Anthropic key, which goes from their browser straight to
api.anthropic.com and is never sent to HintWise; such answers are stored as
sent and labelled as made with the sender's own key. Each link is an
unguessable eight-character code in Netlify Blobs holding the question, the
answer, the tone, where the answer came from, the model and the time, plus a
hash of a delete token kept in the creator's browser; no account, name or IP
address. The recipient's page is a mock chat page in HintWise's own look: a
pure timeline types `claude.ai` into a mock address bar, types the question
and streams the AI-made answer in as Markdown (marked, then DOMPurify), with a
"Skip to the answer" button and, under reduced motion, the steps as a list. It
ends with "Continue in Claude", which opens the real claude.ai with the
question filled in, and "Open in the desktop app". Because the question lands
in the recipient's own Claude, invisible characters (Unicode tags,
bidirectional controls, zero-width characters and the other default-ignorable
blocks) are stripped in the browser and again in the function, and a stored
question is cleaned again on every read. The page carries a meta CSP added at
build time, a `strict-origin` referrer policy so that claude.ai never sees a
link's code, and `noindex` on links; analytics masks the code. HintWise admins
have a signed-in panel at `/admin` to search and delete links. The footer,
analytics and theme switch are byte-for-byte copies of the platform's, pinned
by sha256 in the tests. The honest limitation: "Continue in Claude" fills in
the question through the `?q=` address claude.ai accepts today; if claude.ai
stops accepting it, the button opens an empty chat and the recipient pastes
the question. Not affiliated with or endorsed by Anthropic. Claude is a
trademark of Anthropic, PBC.
Live: [letmeclaudethat.hintwise.org](https://letmeclaudethat.hintwise.org/).
Code: [pisan-labs/let-me-claude-that-for-you](https://github.com/pisan-labs/let-me-claude-that-for-you).

### [Frank Verdict](https://github.com/pisan-labs/frank-verdict) (own repository)

Frank Verdict answers one question: is it a hot dog? Take a photo with the
camera, choose one, or check the app's own drawing, and it says "Hot dog.",
"Not a hot dog." or "Hard to say.", with a score out of 100. The idea comes
from a joke in a TV series; the app is not connected with the series and uses
none of its names, art or code. The recognition is a small image network
(EfficientNet-Lite0, 3.5 MB after packing its weights into 8 bits) that runs
in the browser through TensorFlow.js and WebAssembly, so a photo is never
uploaded or saved. Its last layer was trained again for this one question,
because the original took french fries for hot dogs. On 1,312 test photos in
Chromium it found 256 of 280 hot dogs, missed 15 and was unsure of 9, and of
1,032 photos of other things it called 5 a hot dog. The camera goes off
once the picture is taken, and the visit counter gets no photo and no verdict. Unit tests, walkthroughs of the built page with the real network and
a pretend camera, and an axe scan in both themes run in its own CI. The honest
limitation: a hot dog that is small in the photo or hidden under its toppings
can be missed, toys and drawings fool it, and it had not been tried on a real
phone when it was listed.
Live: [frank-verdict.hintwise.org](https://frank-verdict.hintwise.org/).
Code: [pisan-labs/frank-verdict](https://github.com/pisan-labs/frank-verdict).

### [`tangle-to-untie/`](./tangle-to-untie)

Tangle to Untie: a puzzle for anyone with a few minutes, and a classroom
example for teachers of why "always make it simpler" is not always the way.
The loop is Goeritz's 1934 drawing of the unknot with 11 crossings: it is not
knotted, but no Reidemeister move makes it smaller, or even keeps its size,
until the player first makes it bigger. The player twists a strand (four
pictures show the new loop), pushes one strand over or under another, or
takes a lit move (untwist, pull apart, slide) by tapping a tinted region or
its button; Undo, Start again and a chart of the crossing count after every
move are always there. The engine in `src/engine/` is a plane-only TypeScript
port of the spec's reference Python, pinned move for move by fixtures the
Python writes (9,252 moves on 51 positions), and the drawing in `src/draw/`
ports its grid layout point for point (52 drawings) and draws rounded strands
with gaps at every under-crossing, numbered regions and strands, and an
outline of each move's place. Hint runs a port of the reference's best-first
search (never above 12 crossings, or the count it starts from) in a Web Worker, so the page keeps answering;
it finds the 18-move way, says when no short way is left and offers to go
back. A warm-up loop that lit moves alone untie, "Watch a solution" (asked
first), and a replay link that anyone can step through or play on from are
on the same screen, which works by keyboard alone (Tab, Enter, Escape),
speaks each move in a live region and keeps a game over a reload. "How it
works" is drawn at build time by the same drawing code. Signing in is
optional (the platform's Google or emailed code): it keeps the player's
newest 100 solves in a schema of the app's own with row level security, with
an export and "Delete all my solves", and an admin page lists who signed in.
The pages are checked with accessibility-lens in both themes, by keyboard, at
320 and 375 px, and with Lighthouse's mobile preset. The honest limitation:
the loop is drawn on a grid, so it looks like a circuit diagram rather than
the classical rope picture, and the drawing can turn and shift between moves.
Live: [tangle-to-untie.hintwise.org](https://tangle-to-untie.hintwise.org).
See its [README](./tangle-to-untie/README.md).

### [`two-losing-games/`](./two-losing-games)

Two Losing Games: two coin games that each lose play chips, and a puzzle, find
the pattern of switching between them that makes your chips climb (Parrondo's
paradox). Game A is one coin that wins 49.5% of the time; game B has a secret,
which the page reveals only after a pattern climbs. Any pattern of A and B up to
20 letters runs as the average of 1,000 seeded players over 1,000 turns, drawn
as an inline SVG chart with a table beside it, and every run shows its exact
drift per 1,000 turns. The drift is worked out in the browser from the Markov
chain on (chips mod 3, place in the pattern), never estimated from the run, so
the verdict (Climbs, Sinks, Barely moves) is the same every time. A pattern is
kept as its strategy form (the shortest repeating unit, rotated), so ABB, BAB
and ABBABB count as one. Six goals give the puzzle a second act, from "Make your
chips climb" to "The best there is: +65.2", each with a hint that names no
pattern. "Why does that work?" explains the trick with B's two coins, a dial for
the chips divided by 3, a step-by-step player, and a player who sees the dial
and chooses each turn (+314.5). "Copy link to this pattern" and "Challenge a
friend" send a run, or a challenge that gives the best drift and not the answer.
Signed out, the patterns tried stay in the browser. Sign-in (the platform's
panel: Google, or a code by email) keeps them in Supabase under
`app_two_losing_games`, with row level security and a trigger that holds a
person to 500. Before the patterns kept in a browser join an account, the page
asks that person, so on a shared classroom computer nobody's work lands in the
next person's account. My data downloads and deletes them, and the admin page
lists who signed in, with counts and never the patterns. There is no server
code and no model call; four game events are counted through the platform's
cookieless analytics. The honest limitation: the winning effect exists only
because game B's odds depend on your chips; it is a lesson in probability, not
a way to beat a casino.
Live: [two-losing-games.hintwise.org](https://two-losing-games.hintwise.org/).
See its [README](./two-losing-games/README.md).

### [`share-a-deck/`](./share-a-deck)

Share-a-Deck: kid-safe guessing-game decks on any topic, for K-12 and language
teachers, parents and hosts of game nights. A teacher types a topic (with the
cards' language, the players' age and the kind of card) or pastes a word list,
two columns from a spreadsheet giving each card a clue, and gets a deck in an
editor with Undo, where every card, clue, title and note goes through a
kid-safe check written twice: once in the browser and once as a SQL function
that the database runs at sharing and at every write of a shared deck, both
generated from one word list (English and the most common Spanish and French
terms, with whole-phrase exceptions such as "chink in the armour") and held to
the same answers on 383 fixtures in four fields. Decks from a topic come from
the smallest Claude model through the HintWise LLM gateway, behind its daily
and weekly caps, for signed-in adults, or straight from the browser with the
person's own key; typed, pasted and starter decks need no model. A deck plays
four ways: a round on one phone held to the forehead (buttons, or tilt read
from `deviceorientation` with the word turned upright whatever the rotation
lock says, a pause when the page is hidden, sound from an oscillator, the wake
lock, 1 to 6 teams), a classroom screen driven by a presentation remote's keys,
the imposter word game passed round one phone (a seeded, fair deal; the word in
no text, attribute or live region before "Show my word"), and a print sheet of
twelve cards a page fitted to A4 or Letter. A signed-in adult saves decks and
shares one link; anyone plays it without signing in, through `security
definer` functions called with the anon key on a client that carries no
person, and can make their own copy or report it (three reports from distinct
browsers hide it until an admin looks). The whole schema, with row level
security and a trigger that tells the owner's writes from the functions', is
one migration tested in PGlite inside vitest, with a race test on real
Postgres. HintWise admins have a panel for people, reports, hidden decks and
blocked terms that the database checks from then on. The modes and the admin
page are chunks of their own, the page carries a full content security policy
built from the files it allows, and it is checked with axe in both themes, by
keyboard alone, at 375 and 320 px, on a phone turned to landscape and with
Lighthouse's mobile preset. The honest limitation: the kid-safe check is a word
list and a model's care, not a promise that every deck is fit for children;
text in other scripts is not checked by the list, and a shared deck relies on
reports and the admins after that.
Live: [share-a-deck.hintwise.org](https://share-a-deck.hintwise.org).
See its [README](./share-a-deck/README.md).

### [`nobody-said-that/`](./nobody-said-that)

Nobody Said That: a short puzzle about how a language model can say something
false after reading only true sentences, for anyone with a few minutes, and for
a professor showing a class where a false sentence comes from. A tiny AI has
read a notebook of true lines; asked to finish two words, it says something
false that no line says. The player crosses out lines and presses Retrain, and
the case is solved when the AI's sentence is, word for word, a line still in
the notebook, with as few lines crossed out as possible. The AI is the smallest
kind of language model, written out in the page: it counts which word followed
its last two words in the notebook and takes the most common, with a fixed tie
rule, so every answer can be traced to lines and checked by retraining; no
model service is called. Each word of its sentence opens what it counted;
a solved case shows which true line each piece of the false sentence came
from, and what a longer memory would have said. The solver tries every set of
up to four lines, so each of the 24 cases (four chapters, up to fourteen
lines) stores the true fewest, and a test holds the book to it. A player can
write a notebook of their own and send it as a link: the lines travel inside
the link after the #, are checked strictly when opened, and are never sent to
the server. Signing in (the platform's Google or emailed code) keeps progress
in a schema of the app's own with row level security, all of it in the first
migration; guest progress joins an account only after the person says yes. The
page is checked with axe at phone and desktop widths in both themes, by
keyboard, and with Lighthouse's mobile preset; its signed-in browser steps run
against a stand-in of the sign-in service and a real Postgres. The honest
limitation: the AI is a word counter, not a chatbot. Large chatbots are far
bigger and built differently, so the game shows how a likely sentence can be
false, not how any particular product works.
Live: [nobody-said-that.hintwise.org](https://nobody-said-that.hintwise.org).
See its [README](./nobody-said-that/README.md).

### [`sorting-network-golf/`](./sorting-network-golf)

Sorting Network Golf: a puzzle course for anyone who likes one, and a way for
a teacher or a CS student to show the 0-1 principle. Seven holes of 2 to 8
wires; the player joins two wires with a comparator by clicking, dragging,
tapping or typing two digits, and adds comparators until the network sorts,
in as few strokes as they can against par, the proven fewest (1, 3, 5, 9, 12,
16, 19). A checker in `src/core/` runs every one of the 2^n inputs of 0s and
1s through the network on each change, so the failing count is exact, and a
pure rule picks one failing input to trace on the wires: the one traced
before while it still fails (and shows a swap when any input can), else the
first that makes some comparator swap, with the fewest 1s, then the lowest. The board draws that input moving
through the network (a 1 thicker than a 0, each swap outlined, each misplaced
output circled), only the new step after an add and the whole run for
"Replay", with reduced motion honoured; a solved hole runs a list of real
numbers through the same network and says why 2^n inputs prove it sorts
every list. A comparator that swaps on no input is drawn dashed and can be
removed from anywhere in the list, with Undo for every change. Progress is
kept in the browser and shared by its tabs (each write reads the store first
and merges, and a Reset in one tab reaches the others), with honest notes
when storage is blocked or unreadable. "Copy link" puts the solved networks
in the part of the address after `#`, and a friend's page checks every
network again, so a card shows only what its networks earn and a changed link
is refused. The pars of 2 to 6 wires are searched again in the tests (a
breadth-first search over the sets of reachable outputs); 7 and 8 are cited.
Four game events, numbers only, go to the platform's own analytics. There is
no server, sign-in or database. The page is checked with axe in both themes,
by keyboard alone, at 375 px, and with Lighthouse's mobile preset on a copy
with the deploy's footer and analytics tag. The honest limitation: the pars
for 7 and 8 wires are others' proofs, not proved here, and the best networks
are published, so a card proves that its networks sort, not that the player
found them.
Live: [sorting-network-golf.hintwise.org](https://sorting-network-golf.hintwise.org).
See its [README](./sorting-network-golf/README.md).

### [`will-it-stop/`](./will-it-stop)

Will It Stop?: a daily game about the halting problem, for curious players and
for teachers of computing who want the question felt before it is proved. A
program is a few plain sentences about jars of counters ("Start: red 13. Stop
when red is even. Otherwise: take 4 from red."), and the player bets play chips
on whether it ever stops. Each day brings five programs, one from each of five
tiers of a bank of 300 generated from a fixed seed and checked by the tests, the
same for everyone, with a bonus guess about how it ends, a run of the turns, and
a reason the player can check turn by turn: it stopped after so many turns; the
jars came back to a position they had held, so it goes round for ever; or a fact
stays true every turn and rules out the stop. That verdict comes from a referee
written for the game in plain TypeScript, which runs in the browser (in a Web
Worker with a 10-second limit for programs a player makes or is sent). Under
each result is how everyone else called that program, from two counts per
program in the database with nothing about who bet. After the day's five there
are "More programs", a link to any one program, "Why?" (Contrary, the reason no
program can answer for every program) and "The one nobody knows" (the Collatz
problem, for any start up to a million). "Make your own" builds a program from
lists of the same words, asks the referee, and copies a challenge link that
holds only the program, judged again in the friend's browser. Everything plays
without signing in; signing in (the platform's Google or emailed-code sign-in)
keeps the history across devices in a schema of the app's own with row level
security, with My record, "Download my data", "Delete my history" and an admin
panel that shows counts, not bets. The page is checked with axe in both themes,
by keyboard alone, at 375 px, with every network call failing and offline after
load, and with Lighthouse's mobile preset. The honest limitation: the referee
proves only what it can say in one of its few sentences; programs it cannot
prove are never in the daily set, and a program made on the page that it cannot
prove cannot be sent as a challenge.
Live: [will-it-stop.hintwise.org](https://will-it-stop.hintwise.org).
See its [README](./will-it-stop/README.md).
### [`worst-case-workshop/`](./worst-case-workshop)

Worst Case Workshop: an optimisation puzzle about one sorting method, for
anyone who likes a puzzle, with CS students and their teachers a bonus.
Twenty cards hold the numbers 1 to 20; every swap (by mouse, finger or
keyboard) sorts them again with quicksort (the median of the first, middle
and last card as the pivot, and a partition that keeps each side in order)
and shows how many comparisons it took, against an average shuffle of about
80, par 118 and the most possible, 127. The engine in `src/core/` is plain
TypeScript with no DOM, randomness or clock: the counting sort, written as a
loop over an explicit stack so 1,000 items cannot overflow it; McIlroy's
adversary, which gives a card a number only when the sort compares two blank
cards; and `maxComparisons(n)`, checked against every permutation up to 8 and
every split up to 1,000. "Where the comparisons go" lists every call of the
sort as nested lists, each with its cost; the adversary's page replays its run
one comparison at a time, then hands its cards to the workshop, where one
swap beats it; a size slider shows the counts at up to 1,000 cards in a table,
a chart on a logarithmic scale and a dot plot. A link carries an arrangement
after the `#`, so it never reaches a server. Signed in (the platform's Google
or emailed code), arrangements are saved in a schema of the app's own with
row level security, a cap of 50 a person taken under an advisory lock, a
download and a delete; an admin sees who signed in. The page is checked with
axe in both themes at 375 and 1,280 px, by keyboard alone, and with
Lighthouse's mobile preset on the build the deploy makes. The honest
limitation: the counts are for this one version of quicksort; the in-place
versions many textbooks print count differently, so 118 and 127 are this
version's numbers, not every quicksort's.
Live: [worst-case-workshop.hintwise.org](https://worst-case-workshop.hintwise.org).
See its [README](./worst-case-workshop/README.md).
