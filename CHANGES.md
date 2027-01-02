# Changes

Format: `YYYY-MM-DD [type] description` (max 200 chars). Types: decision, plan, doc, scope, code, note.

2026-06-10 [note] Initialized. Two projects shipped: accessibility-lens (WCAG analyzer) and mult-streak/mult-streak-edge (multiplication game on Render + Netlify).
2026-06-10 [code] security(F1): mult-streak + mult-streak-edge config.ts now throws at boot when COOKIE_SECRET missing in production; insecure fallback restricted to non-production only.
2026-06-10 [code] security(F3): accessibility-lens fetchPage.ts: replace redirect:follow with manual hop-by-hop redirect following; each Location URL re-validated by assertSafeUrl; added 100.64.0.0/10 block.
2026-06-10 [code] test: added config.test.ts for mult-streak + mult-streak-edge; 6 redirect/CGN-range tests added to accessibility-lens fetchPage.test.ts; all test suites green.
2026-06-10 [code] ci: rewrote ci.yml - removed stale "move this file" comment, added jobs for mult-streak and mult-streak-edge (were uncovered), no path filters.
2026-06-10 [code] ci: added eslint + typescript-eslint + globals to mult-streak and mult-streak-edge devDeps; created eslint.config.js for each; removed stale eslint-disable in store.ts.
2026-06-10 [doc] ci: added CI badge to README.md.
2026-06-10 [decision] history: adopt Conventional Commits going forward; commit-msg hook added in .git-hooks/commit-msg; git core.hooksPath set.
2026-06-10 [doc] readme: fixed test counts (102→107 accessibility-lens, 34→42 mult-streak/edge); removed stale "activate CI" note; added live URL for accessibility-lens.
2026-06-10 [doc] metadata: added root LICENSE (MIT); set GitHub repo description and 8 topics; created CLAUDE.md with commit convention and project overview.

2026-06-10 [code] security: hardened assertSafeUrl to block IPv6 ULA/link-local (fc00::/7, fe80::/10), IPv4-mapped IPv6 (::ffff:*), and decimal IPv4 encodings; fixed pre-existing [::1] bypass (Node.js URL parser keeps brackets); added 5 new tests.
2026-06-10 [code] security: added schema version field (v:1) to GameState in mult-streak and mult-streak-edge; decodeState rejects cookies where v !== 1, degrading old cookies gracefully; added 3 version tests per package.

2026-06-12 [feat] mult-streak + mult-streak-edge: added factoring mode (factor composites 1000-1000000 into prime factorization). Mode selector shown at streak=0; cookie schema bumped to v:2. 77 tests each, 97.87% coverage.

2026-08-20 [code] schema-storyteller: pinned netlify siteId + accountSlug in deploy/target.yml so deploy skips the create-site fallback once NETLIFY_AUTH_TOKEN is rotated.

2026-08-20 [code] migration-diff-narrator: new package (idea 2026-08-17 n1). Rule-based schema diff for SQL DDL + TS interfaces, 74 vitest tests, 97% stmt coverage; deterministic severity rules replace the suggested Claude API calls.

2026-08-20 [code] shortcut-sprint: new package (idea 2026-08-13 n1). SM-2 shortcut trainer for VS Code/DevTools/Figma/Vim + custom JSON sets, 78 vitest tests, 98.6% stmt coverage; localStorage replaces the suggested Supabase backend.

2026-08-20 [code] ci: deploy workflow now deploys only the target.ymls changed in the push; full redeploy on manual dispatch, runner/workflow changes, or uncomputable diffs.
2026-08-20 [code] ci: shortcut-sprint source changes now select its deployment target so bundled shortcut updates reach Netlify.

2026-08-21 [code] ui-diff-lens: new package (idea 2026-08-16 n1). Classified screenshot diff: YIQ pixel diff + AA detection, clustering, 7-type heuristic classifier; 56 vitest tests, 96.4% stmt coverage.
2026-08-21 [decision] ui-diff-lens: replaced the idea's Claude Vision classification with deterministic heuristics (displacement search, opacity fit, edge correlation); free, offline, private.

2026-08-21 [code] code-review-gauntlet: new package (idea 2026-08-11 n1). Timed bug-spotting game: seeded mutation engine, 11 templates/51 defects, daily challenge, skill radar; 46 vitest tests, 99.8% stmt coverage.
2026-08-21 [decision] code-review-gauntlet: replaced the idea's Claude puzzle generation with a seeded single-line mutation engine and the Supabase leaderboard with a date-seeded daily + localStorage profile.

2026-08-21 [code] sound-sketchpad: new package (idea 2026-08-09 n1). Text-to-sound-effect synthesizer: word-to-DSP lexicon (20 bases, 18 modifiers), pure sample renderer, WAV export; 59 vitest tests, 100% stmt coverage.
2026-08-21 [decision] sound-sketchpad: replaced the idea's Claude API code generation with a deterministic keyword lexicon + seeded DSP engine; same words always yield the same sound, free and offline.

2026-08-21 [code] sql-replay: new package (idea 2026-07-30 n1). Step-by-step SQL SELECT replay: tokenizer/parser/3VL evaluator/staged executor emitting a narrated Step trace; 86 vitest tests, 99.7% stmt coverage.
2026-08-21 [decision] sql-replay: replaced the idea's optional Claude narrator with deterministic per-stage narration generated from execution stats, and Framer Motion with CSS animations; zero runtime deps.

2026-08-23 [code] har-detective: new package (idea 2026-08-21 n1). Client-side HAR analyzer: forgiving parser, 10 deterministic detectors, SVG waterfall, Markdown report; 56 vitest tests, 100% stmt coverage.
2026-08-23 [decision] har-detective: replaced the idea's Claude API analysis with hand-written rule detectors (N+1, caching, compression, redirects, serialized calls, duplicates, errors, TTFB, payload size, HTTP/1.x churn); the HAR never leaves the browser.

2026-08-25 [code] code-analogy-forge: new package (idea 2026-08-25 n1). Audience-calibrated CS analogies: 14 concepts x 3 domains x 4 audiences (168 hand-written texts), keyword + code-shape detector with body-scoped self-call analysis, localStorage library, serverless share links, Markdown export; 61 vitest tests, 99.8% stmt coverage.
2026-08-25 [decision] code-analogy-forge: replaced the idea's Claude API generation with a curated deterministic corpus and Supabase with localStorage + hash-encoded read-only share links; free, offline, reproducible, honest "not detected" outside its 14 concepts.
2026-08-25 [code] code-analogy-forge: fixed audience toggle highlight not moving on click (aria-pressed was set only at creation); verified in headless Chromium, redeployed.
2026-08-25 [code] code-analogy-forge: example button replaced by a 10-example menu (one per concept family, test-pinned to rank its intended concept first); 'function' keyword no longer fires on JS syntax; 74 vitest tests.
2026-08-25 [code] ci: code-analogy-forge source changes now select its deployment target, same as shortcut-sprint.

2026-08-25 [code] code-analogy-forge: corpus grown 14 -> 25 concepts (closures, pointers/references, exceptions, caching, threads/parallelism, Big-O, git, APIs, encryption, binary numbers, graphs): 132 new analogy texts, detector rules for each, examples menu now one per concept (25); 97 vitest tests, 99.9% stmt coverage.

2026-08-26 [code] code-analogy-forge: corpus grown 25 -> 47 concepts (linked lists, sets, heaps, hashing, state machines, boolean logic, scope, abstraction, regex, floating point, compilers, databases, HTTP, DNS, packets, events, debugging, testing, refactoring, GC, randomness, operating systems): 264 new texts, detector rules and a pinned example per concept, menus grouped into ten optgroups; 125 vitest tests, 99.9% stmt coverage.

2026-08-27 [scope] game-palette-inspector: moved in from standalone pisanuw/c1 via git subtree (history preserved). Netlify siteId pinned to the existing site, so the public URL is unchanged.
2026-08-27 [code] ci: added game-palette-inspector job (install/test/build only; app is plain JS with node --test, so no lint/typecheck/coverage scripts exist).
2026-08-27 [scope] pathfinding-playground: moved in from standalone pisanuw/pathfinding-playground via git subtree (history preserved). Netlify siteId pinned to the existing site, so the public URL is unchanged.
2026-08-27 [code] ci: added pathfinding-playground job (install/test/build only; plain JS with vitest, no lint/typecheck/coverage scripts).

2026-08-28 [code] type-witness: new package (idea 2026-08-02 n1). In-browser TypeScript inference visualizer: real compiler (pinned 5.6.3) in a Web Worker over an in-memory FS with the 57-file ES2022 lib closure bundled raw; post-order AST walk emits narrated steps (literals, widening, generic bindings via guarded internal signature.target/mapper, contextual params, narrowing, return inference) with diagnostics threaded in after the offending step; hover-type witness view, autoplay, major-step filter, URL-hash share links. 62 vitest tests, 97.6% stmt coverage.
2026-08-28 [decision] type-witness: the idea had no LLM to replace; kept it fully client-side by bundling the compiler + libs (~1 MB gzipped worker chunk, the one real cost) instead of any server. React swapped for the monorepo's vanilla TS + Vite house pattern.

2026-09-02 [code] cron-cartographer: new package (idea 2026-09-02 n1). Cron/RRULE/GitHub-Actions/plain-English schedule visualizer: calendar heatmap of every firing over 30/90/365 days, dual time-zone pickers backed by exact Intl offset-transition tables (DST gaps reported as skipped, fall-back ambiguity fires once at the earlier instant), plain-English descriptions, next-25 table, query-param share links. 74 vitest tests, 92% stmt coverage.
2026-09-02 [decision] cron-cartographer: replaced the idea's Claude API NL-to-cron with a deterministic rule set that annotates every assumption and returns null honestly, and replaced cronstrue/cron-parser with a hand-written engine; zero runtime dependencies.

2026-09-03 [code] summit-navigator: new package (idea 2026-09-03 n1). Mobile-first conference schedule browser for the ACM AI Leadership Summit: sticky day tabs, track chips, full-text search, localStorage starred agenda, timezone-aware now/next banner, single validated schedule.json. 42 vitest tests, >=85% thresholds.
2026-09-03 [code] ci: added emoji-lingua job (typecheck/coverage/build; package has no lint script).
2026-09-03 [doc] CLAUDE.md: added summit-navigator to the commit scope list.
2026-09-03 [scope] Removed DoProject.md (auto-pick-an-idea prompt); superseded by the weekly build routine, which receives the idea from Yusuf and records it in daily-project-ideas.

2026-09-23 [code] prompt-shrink-ray: new package (idea 2026-09-15 n1). Client-side LLM-prompt compressor: label/heuristic section decomposition, three-level rewrite pipeline (whitespace/filler, verbose-phrase simplification + cross-section duplicate-sentence removal, hedge removal + few-shot trimming), token/cost estimate, word-level LCS diff, and a keyword-retention check (numbers, quotes, inline/fenced code, proper nouns) that names anything dropped. 76 vitest tests, 100% stmt coverage.
2026-09-23 [decision] prompt-shrink-ray: replaced the idea's suggested Claude Haiku compression call and Claude Sonnet equivalence check with a deterministic rule set and a term-retention heuristic; fenced code is hidden behind a placeholder before any rule runs so it is never rewritten.
2026-09-23 [doc] CLAUDE.md: added prompt-shrink-ray to the commit scope list.

2026-09-25 [code] agent-blast-radius: new package (idea 2026-09-23 n1). Client-side scanner for MCP configs (Claude Desktop/Cursor/VS Code/Claude Code), Claude Code permission settings, and browser/VS Code extension manifests; scores filesystem/shell/network/credentials/browser reach with evidence, flags plaintext secrets and risky config. 95 vitest tests, >99% stmt coverage.
2026-09-25 [decision] agent-blast-radius: shipped as a static drop-in-files web app instead of the idea's local CLI, so it deploys to Netlify with zero install; unrecognized local MCP servers are scored as full-privilege code rather than as safe.
2026-09-25 [doc] CLAUDE.md: added agent-blast-radius to the commit scope list; ci: added agent-blast-radius job.

2026-09-28 [code] repo-weight-map: new package (idea 2026-09-28 n1). Browser-only folder walker (File System Access API, webkitdirectory, drag-and-drop), hand-written squarified treemap with zoom, 19 ecosystem-aware junk rules, .gitignore diff, HTML report. 40 vitest tests, 100% stmt coverage on core.
2026-09-28 [decision] repo-weight-map: git history mode (large blobs only in history, filter-repo command) left out; needs a packfile/delta reader and did not fit Weekend size. .git is counted in the treemap but never opened.
2026-09-28 [doc] CLAUDE.md: added repo-weight-map to the commit scope list; ci: added repo-weight-map job.

2026-09-28 [code] cipher-ladder: new package (idea 2026-09-25 n2). Six-rung classical cryptanalysis ladder with frequency/IC/Kasiski workbench, hint budgets, ladder builder encoded in the URL, localStorage progress with JSON export and an instructor dashboard. 65 vitest tests, 100% stmt coverage on core.
2026-09-28 [decision] cipher-ladder: the idea's LLM debrief is a deterministic solver per cipher (chi-squared, IC/Kasiski, permutation search, trigram hill-climb, annealing) with a written step log; Supabase auth/rosters replaced by localStorage plus exported JSON.
2026-09-28 [doc] CLAUDE.md: added cipher-ladder to the commit scope list; ci: added cipher-ladder job.

2026-09-30 [code] where-does-it-say: new package (idea 2026-09-30 n1). Quote-or-refuse course Q&A: verified verbatim spans highlighted in a side-by-side viewer, quote checker with word diff, gap log/report. 91 vitest tests, 99.7% stmt coverage.
2026-09-30 [decision] where-does-it-say: the idea's Claude Haiku proposer is a deterministic BM25 sentence retriever (no API key or server); packs travel deflated in the URL fragment; logs are exported JSON, not a backend.
2026-09-30 [doc] CLAUDE.md: added where-does-it-say to the commit scope list; ci: added where-does-it-say job (Node 22, pdfjs-dist 6 needs it).

2026-10-01 [code] elevator-algorithm-lab: new package (idea 2026-09-29 n2). Student dispatch policies in a Web Worker, seeded scenarios, animated building, side-by-side compare, disk view. 53 vitest tests, 100% stmt coverage.
2026-10-01 [decision] elevator-algorithm-lab: cars stop only where the policy sends them (matches disk scheduling exactly); leaderboard is localStorage + CSV/JSON export, not Supabase; hidden scenarios travel in the share link.
2026-10-01 [doc] CLAUDE.md: added elevator-algorithm-lab to the commit scope list; ci: added elevator-algorithm-lab job.

2026-10-02 [code] reverse-minesweeper-studio: new package (idea 2026-09-29 n1). Mine painter, four-tier no-guess solver, amber stuck/sealed regions, A/B ambiguity layouts, single-edit fix search in a Web Worker, solver replay, URL-fragment play links. 40 vitest tests, 99.9% stmt coverage.
2026-10-02 [decision] reverse-minesweeper-studio: vanilla TS + canvas instead of React/Tailwind; "solved" means every safe cell opened (untouched interior mines need not be identified); frontier search capped at 250k nodes per pass.
2026-10-02 [doc] CLAUDE.md: added reverse-minesweeper-studio to the commit scope list; ci: added reverse-minesweeper-studio job.

2026-10-02 [code] state-space-atlas: new package (idea 2026-10-01 n2). Exhaustive state graphs (Hanoi, tiles, Klotski, Rush Hour) in a Web Worker, layered/radial canvas atlas, steppable BFS/DFS/IDDFS/greedy/A*, heuristic admissibility and consistency checker, challenge links. 65 vitest tests, 99.6% stmt coverage.
2026-10-02 [decision] state-space-atlas: canvas 2D instead of Sigma.js/regl; same-size block pieces and mirror images share one node; IDDFS is the graph variant (skip states reached at the same or smaller depth); all searches test the goal at expansion; state cap 400k.
2026-10-02 [doc] CLAUDE.md: added state-space-atlas to the commit scope list; ci: added state-space-atlas job.

2026-10-03 [code] bombe-bench: new package (idea 2026-10-03 n2). Enigma I with signal-path SVG, crib sliding, menu graph with cycle basis, Bombe search with loop prefilter and diagonal board in a Web Worker, checking machine, hypothesis tracer, challenge links. 55 vitest tests, 98.8% stmt coverage.
2026-10-03 [decision] bombe-bench: vanilla TS + SVG instead of React/Tailwind; loops through the test letter are checked as a fixed-point test before propagation (1M positions in about 1 s); stops report core positions at ring A; single-survivor menu components merge their plugs into the stop.
2026-10-03 [doc] CLAUDE.md: added bombe-bench to the commit scope list; ci: added bombe-bench job.

2026-10-06 [code] heap-arena-replay: new package (idea 2026-10-06 n2). Word-accurate CS:APP-style heap with implicit/explicit/segregated lists, first/next/best/worst fit, immediate/deferred/no coalescing, realloc, mid-replay policy switch, compare tab, simulator-verified quiz with QTI export, student trace diff, share links. 57 vitest tests, 99.1% stmt coverage.
2026-10-06 [decision] heap-arena-replay: vanilla TS + SVG instead of React/Tailwind/Recharts; fixed arena with no sbrk so a failed malloc returns NULL; next-fit only on the implicit list; free lists rebuilt in address order after a policy switch; QTI zip written by a dependency-free stored-zip writer.
2026-10-06 [doc] CLAUDE.md: added heap-arena-replay to the commit scope list; ci: added heap-arena-replay job.

2026-10-17 [code] shortcut-sprint: bundled Excel, Visio, Word, and Acrobat Reader sets (86 shortcuts, Mac bindings from Microsoft/Adobe docs); custom sets reusing a bundled id are hidden. 85 tests.
2026-10-17 [code] accessibility-lens, emoji-lingua: retired claude-sonnet-4-20250514 replaced by claude-sonnet-5-5 (low effort, max_tokens 1024); refusals fall back to the non-AI output.

2026-10-21 [code] code-viva: new package (idea 2026-10-21 n1). Zip/Classroom import, questions from student code and commits, timed link session, scored evidence, flag queue. 79 tests, 99.6% stmt.
2026-10-21 [decision] code-viva: templates and a keyword rubric replace Claude API; no Supabase/Flask (vivas in URL fragment, answers as response codes); mostly pasted replies earn no credit.
2026-10-21 [doc] CLAUDE.md: added code-viva to the commit scope list; ci: added code-viva job.

2026-10-21 [decision] deploy: only main deploys; a missing base diffs the tip commit, not deploy-all; editing deploy.yml alone deploys nothing. New daily workflow deletes merged claude/* branches.

2026-10-21 [code] code-viva: 10 more demo courses (C, C++, C#, Java, Python, JS, TS) in a picker at the top; How it works tab and per-step help; late/single-commit checks from 20 lines; siteId pinned.

2026-10-22 [code] diagram-layout-engine: new package (idea 2026-10-18 n3). Mermaid-subset parser, Sugiyama pipeline, routing, subgraphs, themes, diff, inspector, benchmark. 88 tests, 98.9% stmt.
2026-10-22 [decision] diagram-layout-engine: subgraphs laid out bottom-up as fixed boxes with obstacle-aware legs; barycenter default after the 50-graph benchmark; no dagre/ELK comparison.
2026-10-22 [doc] CLAUDE.md: added diagram-layout-engine to the commit scope list; ci: added diagram-layout-engine job.
2026-10-22 [code] diagram-layout-engine: deployed to diagram-layout-engine.netlify.app; siteId pinned.

2026-10-22 [code] letter-ledger: new package (idea 2026-10-22 n3). Request link with policy, sealed .ledger packets, FERPA release check, deadline dashboard, .ics, status emails, notes, fact outline. 58 tests.
2026-10-22 [decision] letter-ledger: no Supabase/Resend/Stripe/Claude API; packets emailed as files sealed to the professor's ECDH key; reminders as .ics, status as mailto drafts; outline only, no AI drafting.
2026-10-22 [doc] CLAUDE.md: added letter-ledger to the commit scope list; ci: added letter-ledger job.
2026-10-22 [code] letter-ledger: deployed to letter-ledger.netlify.app; siteId pinned.

2026-10-23 [code] brocot-gear-finder: new package (idea 2026-10-05 n1). Product-table train search, continued fraction and Stern-Brocot panel, meshing SVG animation, drift dial, laser-cut SVG. 44 tests.
2026-10-23 [decision] brocot-gear-finder: trains come from an exhaustive smooth-product search (tree shown for teaching); max 3 stages and 200 teeth; plain TypeScript, no React/Tailwind.
2026-10-23 [doc] CLAUDE.md: added brocot-gear-finder to the commit scope list; ci: added brocot-gear-finder job.
2026-10-23 [code] brocot-gear-finder: deployed to brocot-gear-finder.netlify.app; siteId pinned.

2026-10-23 [code] fork-count: new package (idea 2026-10-09 n2). C-subset interpreter, process tree, exhaustive schedule search, possibility checker with happens-before reasons, quiz generator. 94 tests.
2026-10-23 [decision] fork-count: processes run by re-executing main() along fork decisions; canonical-state symmetry reduction plus a 50k-state budget; no D3, no LLM.
2026-10-23 [doc] CLAUDE.md: added fork-count to the commit scope list; ci: added fork-count job.
2026-10-23 [code] fork-count: deployed to fork-count.netlify.app; siteId pinned.

2026-10-23 [code] assignment-stress-test: new package (idea 2026-10-23 n1). Rubric parser, 3 student-style prompts, judge + pytest in Pyodide, report, diff, term history, paste mode. 53 tests.
2026-10-23 [decision] assignment-stress-test: no backend; BYOK Claude API from the browser, paste mode instead of a Gemini client, Pyodide worker as sandbox; refusals score zero, no fallback model.
2026-10-23 [note] assignment-stress-test: demo recorded with the claude CLI in a whitelisted env; Sonnet 5.5 rejected effort high via the CLI, so attempts retry once at default effort.
2026-10-23 [doc] CLAUDE.md: added assignment-stress-test to the commit scope list; ci: added assignment-stress-test job (installs pytest).
2026-10-23 [code] assignment-stress-test: deployed to assignment-stress-test.netlify.app; siteId pinned.

2026-10-24 [code] cache-miss-theater: new package (idea 2026-10-10 n2). C loop-nest parser, exact address trace, set-assoc cache sim, 3C classification, theater, compare, sweep, quiz; 62 tests.

2026-10-24 [decision] cache-miss-theater: interpreter instead of affine-only analysis (supports min() bounds, branches); array contents not modelled; plain DOM + canvas, no React/D3.

2026-10-24 [doc] CLAUDE.md: added cache-miss-theater to the commit scope list; ci: added cache-miss-theater job.

2026-10-24 [code] cache-miss-theater: deployed to cache-miss-theater.netlify.app; siteId pinned.

2026-10-25 [decision] edit-graph-lab: quadratic-space forward Myers so every step and the V array can be replayed; histogram uses a simplified rarest-then-longest rule; no git indent heuristic.

2026-10-25 [doc] CLAUDE.md: added edit-graph-lab to the commit scope list; ci: added edit-graph-lab job.

2026-10-25 [code] edit-graph-lab: deployed to edit-graph-lab.netlify.app; siteId pinned.

2026-10-26 [decision] lockstep-lab: one main-thread sim in 1 ms steps (reproducible from seed) instead of a worker per client; float platforms simulated; grader in a Web Worker.

2026-10-26 [doc] CLAUDE.md: added lockstep-lab to the commit scope list; ci: added lockstep-lab job.

2026-10-26 [code] lockstep-lab: deployed to lockstep-lab.netlify.app; siteId pinned.

2026-10-27 [decision] tetromino-arcade: built on direct user request (not from the ideas list); named Tetromino Arcade to avoid using the Tetris trademark as a product name.

2026-10-27 [decision] tetromino-arcade: deterministic 60 fps core with seeded bag so replays are seed + key log; CPU uses El-Tetris weights over hard-drop placements, no LLM.

2026-10-27 [doc] CLAUDE.md: added tetromino-arcade to the commit scope list; ci: added tetromino-arcade job.

2026-10-27 [code] tetromino-arcade: deployed to tetromino-arcade.netlify.app; siteId pinned.

2026-10-27 [decision] net-units: hand-written lexer instead of tree-sitter, no backend or LLM; AI baselines are bundled hand-written examples (labelled so) or instructor uploads; tests passed entered by hand.

2026-10-27 [doc] CLAUDE.md: added net-units to the commit scope list; ci: added net-units job.

2026-10-27 [code] net-units: deployed to net-units.netlify.app; siteId pinned.

2026-10-27 [decision] study-buddy-matchmaker: deterministic mastery profiles and max-weight matching (exact DP up to 20 students) instead of Claude clustering; no backend, data stays in the browser.

2026-10-27 [doc] CLAUDE.md: added study-buddy-matchmaker to the commit scope list; ci: added study-buddy-matchmaker job.

2026-10-27 [code] study-buddy-matchmaker: deployed to study-buddy-matchmaker.netlify.app; siteId pinned.

2026-10-27 [decision] fork-count: pipes modelled with one writer and one reader per pipe and each write() delivered whole, so reads are schedule-independent; runner suspends and re-runs readers.

2026-10-27 [code] fork-count: added pipe/read/close/dup/dup2, int and char arrays, char * strings, exec filters (wc, sort, grep, tr, ...), deadlock detection, 24 pipe examples, a pipe quiz template.

2026-10-27 [fix] repo-weight-map: findings were gitignore-blind — a rule fired on disk presence, so an already-ignored node_modules/ read as "Committed node_modules" and its bytes landed in the "should not be in git" tile. Added src/core/ignore.ts, a real gitignore matcher (anchoring, **, ?, classes, ! last-match-wins, no descent into excluded dirs), cross-checked against git check-ignore on 27 paths / 17 pattern forms.
2026-10-27 [decision] repo-weight-map: findings now carry coverage none/partial/all from the root .gitignore; fully-covered ones stay visible badged "Already ignored" rather than disappearing, and the headline tile shows actionableBytes (flagged and not yet ignored) instead of all flagged bytes. Root .gitignore only: nested ignores, .git/info/exclude, global excludes and tracked-but-ignored files are out of a browser's reach and documented as such.

2026-10-28 [decision] pluck-lab: vanilla TS + AudioWorklet, one Engine class shared by worklet, ScriptProcessor fallback and tests; views run a seeded mirror of the watched string so they can slow down.

2026-10-28 [decision] pluck-lab: deterministic filter analysis (linearity, randomness, least-squares gain/phase per frequency, predicted T60) replaces the suggested Claude explanation; no backend.

2026-10-28 [doc] CLAUDE.md: added pluck-lab to the commit scope list; ci: added pluck-lab job.

2026-10-28 [code] pluck-lab: deployed to pluck-lab.netlify.app; siteId pinned.

2026-10-29 [decision] pull-the-pin: SAP-1 modules as idealized single chip packages; fault set = consistent-by-waveform-hash over a 3,810 single-fault catalog, computed in a Web Worker.

2026-10-29 [decision] pull-the-pin: deterministic best-next-probe (min expected remaining faults) replaces the suggested Claude hints; attempts kept in localStorage instead of Supabase.

2026-10-29 [doc] CLAUDE.md: added pull-the-pin to the commit scope list; ci: added pull-the-pin job.

2026-10-31 [decision] Shared "built by" footer for every deployed app, injected at deploy time from scripts/site-footer.mjs instead of copied into 45 app sources; one edit changes all sites.

2026-10-31 [code] deploy.mjs injects the footer after each Netlify build (`footer: false` opts out); mult-streak's build runs it for Render; deploy.yml redeploys every target once when it changes.

2026-10-31 [code] emoji-lingua: body flex switched from row to column so the footer sits below the app. Checked footer on all 45 apps (desktop and mobile) in Playwright.

2026-10-31 [decision] Footer wording set by the owner: "I build apps like this one..." signed "Professor Yusuf Pisan"; emitted as ASCII entities so it survives pages without a UTF-8 charset.

2026-10-31 [code] brocot-gear-finder, type-witness: fixed sideways page scroll on phones (convergents table in .table-wrap; wrapping toolbar and step controls). Checked at 320/360/390px.
2026-10-31 [decision] tiny-brains-league: static app; Flask ladder, React viewer and Supabase replaced by in-browser training/ladder (Web Worker) and localStorage; instructor runs the official ladder locally.
2026-10-31 [decision] tiny-brains-league: ratings are a Bradley-Terry fit on the Elo scale (order-independent), Random pinned at 1000; efficiency = Elo above Random per 1k params.

2026-11-01 [code] modulo-bias-microscope: new package (idea 2026-10-08 n2). Exact enumeration over a 1-16 bit source with BigInt fractions, chi-square on 32-bit xoshiro128**, 7-bug gallery, exercise links; 68 tests.
2026-11-01 [decision] modulo-bias-microscope: JavaScript only (Pyodide dropped), no LLM/backend; exercises live in URL fragments; grader is exact-first with a chi-square fallback at a stated false-fail rate.

2026-11-02 [decision] Repo refocused on getting users and custom-build clients: "built by Claude" headline, pisan.me subdomains, pisan-labs org, flagships bombe-bench and cache-miss-theater.

2026-11-02 [doc] README rewritten as a pitch plus a catalog grouped by audience; the per-app write-ups moved unchanged to PROJECTS.md. CLAUDE.md step 3 updated to match.

2026-11-02 [code] Footer text set to the owner-approved wording ("Built by Claude, guided by me..."), signed Yusuf Pisan; still links aiprojects.html.

2026-11-02 [code] Added mirror.yml: subtree-splits bombe-bench and cache-miss-theater to pisan-labs/<app> on push to main; skips until MIRROR_TOKEN exists. Each app carries its own CI for the mirror.

2026-11-02 [code] mirror.yml: checkout with persist-credentials false; the first run pushed as github-actions[bot] and pisan-labs refused it.

2026-11-02 [note] Mirrors live: pisan-labs/bombe-bench and pisan-labs/cache-miss-theater pushed by mirror.yml after MIRROR_TOKEN was scoped to the org.

2026-11-02 [decision] pisan.me DNS moves to Cloudflare, all records DNS-only. App subdomains are named after the package folder (pull-the-pin.pisan.me, mult-streak.pisan.me); cPanel extras and three typo CNAMEs dropped.

2026-11-02 [code] deploy.mjs: netlify.customDomain in target.yml sets the Netlify primary domain and requests its certificate; bombe-bench and cache-miss-theater move to <app>.pisan.me.

2026-11-02 [code] deploy.mjs: with customDomain set, a first _redirects rule 301s <siteName>.netlify.app to the pisan.me domain; Netlify served both. bombe-bench and cache-miss-theater live at <app>.pisan.me.

2026-11-02 [code] deploy.mjs: the netlify.app redirect rule is now written after the SPA fallback, which had been replacing _redirects and erasing it.

2026-11-02 [note] Deploy run 41391791124 failed on 51 Netlify targets with "JSONHTTPError: Forbidden" at netlify deploy; env:set still worked. Four full redeploys today (~200 deploys) likely hit a Netlify account limit. Sites stayed up.

2026-11-02 [decision] Deploys cost Netlify credits: a push now deploys only targets whose target.yml changed. Runner or footer changes need a manual Deploy run naming apps or `all`.

2026-11-02 [code] bombe-bench and cache-miss-theater live at <app>.pisan.me; their .netlify.app addresses 301 there (path and query kept). README links updated.

2026-11-02 [code] All 51 Netlify apps get netlify.customDomain <folder>.pisan.me (mult-streak-edge -> mult-streak.pisan.me); every README link moves to pisan.me. One deploy per app.

2026-11-02 [doc] Demo GIFs (about 15 s, 2.1 MB each) for bombe-bench and cache-miss-theater, in their READMEs and the root "Start here".

2026-11-02 [code] bombe-bench and cache-miss-theater carry their own copy of the MIT LICENSE, so the pisan-labs mirrors are licensed; mirror.yml notes the step.

2026-11-02 [code] Mirroring extended to 50 apps via .github/mirrors.txt (changed apps only per push); each app has LICENSE and its own CI; docs-only app changes no longer deploy. tetromino-arcade left out (trademark).

2026-11-02 [doc] Demo GIFs for 46 of 48 mirrored apps (37 MB total, each under 1.5 MB); none for emoji-lingua (live site always calls Claude) or mult-streak (page load runs the email sweep).

2026-11-02 [doc] scripts/pisan-labs-repos.csv: description, website and topics for all 50 pisan-labs repos; scripts/pisan_labs_setup.py applies it with gh.

2026-11-02 [decision] accessibility-lens: ANTHROPIC_API_KEY removed from the live site (envRemove in target.yml); every scan was sending issues to Claude on the owner key. Rule-based fixes only.

2026-11-02 [doc] Footer wording revised by the owner: "I create tools like this ... Want something like this for your own work?". All sites redeployed once to carry it.

2026-11-02 [doc] HANDOFF.md for the next session; launch drafts saved to docs/launch-drafts.md.

2026-11-02 [decision] emoji-lingua: ANTHROPIC_API_KEY removed from the live site (envRemove); translations use the dictionary engine only.

2026-11-02 [decision] Build routine moved to BUILD_ROUTINE.md: small-business ideas picked first, pisan-labs mirror files per app, first deploy on netlify.app until the owner adds the CNAME.

2026-11-02 [code] mirror.yml skips an app whose pisan-labs repo does not exist yet instead of failing the run.

2026-11-02 [code] Added consent-leak-watch (ideas 2026-11-02 n1): client-side HAR audit of cookie-banner leaks with plugin attribution and saved-check diff. First app in the "Tools for small businesses" table.

2026-11-02 [note] 30-day analytics (owner export): Code Viva 751 visitors, 452 from LinkedIn; most apps 100-180, largely bots; 24 sites have analytics off. Recommended next: Code Viva, Accessibility Lens, Fork Count.

2026-11-02 [decision] Promote next: Code Viva, Accessibility Lens, Fork Count, MyChessMaster (owner). README Start here shows six apps; launch drafts 3-6 added.

2026-11-02 [note] Netlify Analytics off on: accessibility-lens-pisanuw, mult-streak-edge-pisan, data-structure-city, gpu-parallel-puzzler, modulo-bias-microscope, poincare-paint, tamerlane-board, tiny-brains-league, consent-leak-watch.

2026-11-02 [code] Deploy runner checks a custom domain's DNS first: creates the CNAME with CLOUDFLARE_API_TOKEN (DNS only, never edits an existing record), else stays on netlify.app with a warning.

2026-11-02 [doc] Cloudflare token: My Profile > API Tokens > Create Token > "Edit zone DNS" template, zone pisan.me; repo secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID (zone Overview page).

2026-11-02 [note] Cloudflare secrets verified read-only (Check Cloudflare token run 41450700693); record creation untested until the next new app deploys.

2026-11-02 [decision] Every site's primary address is <app>.pisan.me (owner); BUILD_ROUTINE.md and CLAUDE.md require customDomain from the first deploy.

2026-11-02 [code] Consent Leak Watch moved to consent-leak-watch.pisan.me; first CNAME created by the deploy runner (run 41452636626).

2026-11-02 [note] Owner turned on Netlify Analytics for the sites that lacked it; the build routine now asks for it on each new site.

2026-11-02 [decision] Build routine writes publicNotes for visitors (what it does, who for, one limitation; no build time, stack or test counts); notes stays technical for the owner.

2026-11-02 [doc] Ideas site now customer-facing (daily-project-ideas 9f5bb63); built apps carry publicNotes; owner notes at daily-project-ideas.pisan.me/notes/ behind a password.

2026-11-02 [doc] README rewritten for visitors (what the apps are, try them, want one built, working with me); build, CI and local-run details moved to DEVELOPING.md.

2026-11-02 [code] ACR Draft (acr-draft/) live at https://acr-draft.pisan.me: axe-core scans plus guided WCAG 2.1 AA review, rule-based VPAT 2.5 WCAG edition export to Word/HTML. 48 tests.

2026-11-02 [decision] BUILD_ROUTINE.md: delete only the run's own claude/* branches (the first run tried to delete other sessions' branches); never invent first-person facts in aiprojects entries.

2026-11-03 [code] scripts/halflife/: daily launchd job for the owner's Mac that runs pisan_labs_setup.py in its own clone and starts Mirror apps (gh workflow run); install.sh installs or removes it.

2026-11-03 [doc] BUILD_ROUTINE.md: owner actions give the direct Netlify analytics link for the new site, and point at the halflife job for the pisan-labs repo.

2026-11-03 [note] halflife pisan-labs sync installed; first run created and mirrored pisan-labs/acr-draft and consent-leak-watch. ACR Draft analytics on.

2026-11-03 [code] pisan_labs_setup.py reports what it did per repo (created, updated, topics) and a summary line; it was silent on changes, so the 2026-11-03 run looked like it skipped the two repos it created.

2026-11-03 [doc] README: "My biggest project" section for Digital Student Assistant (digital-student-assistant.com), above Start here.

2026-11-03 [code] .claude/cloud-setup.sh: warms the npm cache from the newest app's package.json for the shared EnvFull cloud environment; the build routine's install drops from ~21 s to ~10 s.

2026-11-03 [code] Student Journey Check (ideas 2026-11-03 #1, tier a: the only un-built small-business idea) live at https://student-journey-check.pisan.me; static page plus a stateless /api/step function.

2026-11-03 [fix] student-journey-check: removed the esbuild import.meta banner that crashed the function under Netlify's CommonJS re-bundle (first deploy /api/health 502); redeployed, health OK.

2026-11-03 [doc] docs/envfull-setup.sh: the git copy of the setup script of EnvFull, the cloud environment the routines share; it runs each attached repo's .claude/cloud-setup.sh. Caches are kept per repo.

2026-11-03 [code] dossier-comment-reflector: new app (ideas 2026-10-25 #3, tier b: no small-business idea left, Micro-SaaS is the only tier-b category with ideas). Course-evaluation comments to themes, before/after evidence for recorded course changes, balanced redacted quotes and a page-limited reflection draft for Word; browser-only, no AI. Live at https://dossier-comment-reflector.pisan.me (Deploy run 41640581885 created the CNAME and certificate; netlify.app 301s there). Mirror files, CI job, catalog row and PROJECTS.md entry added.

2026-11-03 [doc] README headline count 51 -> 53 apps, matching the catalog (ACR Draft and Student Journey Check had not bumped it).

2026-11-03 [note] Measured in EnvFull: setup 27 s for this repo; a new app's npm install 13.5 s (21 s without the cache on 2026-11-02), not the ~10 s estimated; an existing app's npm ci 4.6 s.

2026-11-04 [note] Routine runs keep their own cache per environment, seeded by their first run after the setup script; the build routine's first EnvFull run installed a new app in 4 s (21 s before).

2026-11-04 [note] Accessibility Fleet Log (ideas 2026-11-04 #2, tier a) built: browser-only fleet dashboard, dated issue log, statements and monthly client reports; 72 tests, 99% coverage.

2026-11-04 [code] Poincaré Paint: brush colour now picked from an HSV colour wheel (hue/saturation disc, brightness slider, hex box); 61 tests.

2026-11-04 [note] Misrepresentation Preflight (ideas 2026-11-03 #2, tier a) built: cross-page consistency check for stores suspended by Merchant Center (contact details, shipping and return windows, prices, stock, product data, feed) with a Netlify function reading one page per call, a sample shop and a dated re-check log; 99 tests, 99% coverage.

2026-11-04 [deploy] Misrepresentation Preflight live on https://misrepresentation-preflight.pisan.me (Deploy run 41894506042); links in README, PROJECTS.md, implemented.json and aiprojects.md.

2026-11-04 [deploy] Accessibility Fleet Log live on https://accessibility-fleet-log.pisan.me (Deploy run 41861381957); links in README, PROJECTS.md, implemented.json and aiprojects.md.

2026-11-05 [code] Attach custom domain workflow (attach-domain.mjs): CNAME, Netlify primary domain and certificate for an existing site, no deploy; first used for chess-tournament-director.pisan.me.

2026-11-05 [code] Popup Check (ideas 2026-11-03 #3, tier a) built in popup-check/: bookmark that checks open popups, age gates, cookie banners and chat buttons with simulated and guided keyboard tests, dated reports in the browser, practice shop; CI job and pisan-labs mirror files added.

2026-11-05 [deploy] Popup Check live on https://popup-check.pisan.me (Deploy run 42017674116: site, CNAME and certificate created); links in README, PROJECTS.md, implemented.json and aiprojects.md. popup-check.netlify.app answered Netlify's 'Page not found' instead of the usual 301 at verification.

2026-11-05 [doc] README: StepWise (stepwise.pisan.me, pisan-labs/visualizing-data-structures) added to Start here with a recorded AVL-insert GIF, and to Interactive CS lessons.

2026-11-06 [doc] Session relay set up (hourly report, 13:56 handover check, 14:52 session start, Europe/Berlin); HANDOFF.md rewritten as the rolling handoff and handed over at 74% context.

2026-11-06 [code] Poincaré Paint: Save PNG and Save JPG (2400 px, page background, same scene code as the canvas); owner-approved deploy. Mirror check: nothing to port.

2026-11-06 [doc] docs/launch-drafts.md: draft 7, Digital Student Assistant (SIGCSE list and LinkedIn), from README and arXiv abstract facts only.

2026-11-06 [code] attach-domain.mjs keeps the old primary domain as a Netlify alias when it sets a new one (chess TD rename to chesstd.pisan.me).

2026-11-06 [code] Health Page Tracker Watch (ideas 2026-11-04 #3, tier a: Small Business Ops) built in health-page-tracker-watch/: HAR or page-source check of a practice site's outside tools against an 82-tool BAA vendor table, health-page levels, monthly diff, .ics reminder. Browser-only.

2026-11-06 [deploy] Health Page Tracker Watch live on https://health-page-tracker-watch.pisan.me (Deploy run 42207616171: site, CNAME and certificate created, netlify.app 301s to it); ideas entry marked implemented, aiprojects section added.

2026-11-06 [note] Ideas routine replaced by an agent-created copy, trig_01K986yzFbf3noGkLA6RgZkn (owner deleted the old trig_01SRpCBczLpJRc3VDeTtyBWG), so a failed run can be re-fired from a session.

2026-11-07 [doc] PROJECTS.md Poincaré Paint entry: add the colour wheel, test count 58 -> 65. Monorepo and pisan-labs/poincare-paint trees already match at 8870751.
2026-11-07 [code] Donation Receipts (ideas 2026-11-07 #1, tier a: buyer is a small organisation or its bookkeeper; no idea anywhere is validated, so picked by score 21) built in donation-receipts/: Xero Account Transactions (.xlsx/CSV) or bank CSV import, donor suggestions learned from bank text, numbered ABN/DGR receipts with void, 30 June statements, register CSV, PDFs. Browser-only; named without "Xero" in the domain.

2026-11-07 [deploy] Donation Receipts live on https://donation-receipts.pisan.me (Deploy run 42375748144: site, CNAME and certificate created, netlify.app 301s to it); ideas entry marked implemented, aiprojects section added (Student Journey Check moved out of Latest; Course & Department Tools split, new group Grades & Evaluations).

2026-11-07 [note] Owner turned on Netlify Analytics for the seven apps built since 3 Nov (through donation-receipts).

2026-11-07 [note] popup-check.pisan.me answers 200 (owner checked); popup-check.netlify.app still 404s, most likely because the Netlify site name is suffixed. Nothing links to it, so closed.

2026-11-07 [code] deploy.mjs uses the Netlify site name it actually gets (a taken name is suffixed, as popup-check-629) and finds existing sites by custom domain, so a later deploy does not create a duplicate site.

2026-11-07 [code] Site footer keeps its line breaks: four lines (<br>) and a no-break space so ":-)" never wraps alone. Not deployed; needs a manual Deploy run.
2026-11-07 [decision] Footer: "Email builder@pisan.me." stays together on phones. Owner: no footer deploy; apps pick it up on their next deploy for another reason.
2026-11-07 [code] popup-check: copy-report UI test waits for the copy instead of two fixed ticks (failed once on CI, run 42400569149).
2026-11-08 [code] Set CNAME workflow (set-cname.mjs): DNS-only CNAME to any host, deletes A/AAAA. Used for chesstd -> chess-td-web.onrender.com (owner request).
2026-11-08 [code] Remove Netlify domain workflow (remove-domain.mjs). Used to take chesstd.pisan.me off chess-tournament-director (owner request; chesstd now on Render).
2026-11-08 [note] chesstd.pisan.me is on no Netlify site: chess-tournament-director no longer exists on Netlify (404) and none of the 87 sites has the domain. chesstd -> Render now.
2026-11-08 [decision] Owner: hourly checks with nothing new produce no output at all, not even a chat line.
2026-11-08 [plan] Move all apps from pisan.me to hintwise.org: docs/hintwise-migration.md (code/docs on branches first, then DNS, then links, then pisan.me redirect rule).
2026-11-08 [decision] Showcase: daily-project-ideas site becomes the HintWise showcase at hintwise.org; ideas stay public as "Next up"; 6 featured apps chosen (docs/hintwise-migration.md).
2026-11-08 [decision] Owner: Resend sends all email from hintwise.org; Google sign-in (Chess TD) must be updated in the move. Steps in docs/hintwise-migration.md.
2026-11-08 [decision] Showcase address is studio.hintwise.org (owner correction); hintwise.org apex will 301 there.
2026-11-08 [decision] Owner answers on the hintwise move: apex->studio, meetme moves, ypdsa stays, Netlify site renamed to hintwise in Phase 2, showcase lists all apps.
2026-11-08 [doc] Docs move app and site addresses from <x>.pisan.me to <x>.hintwise.org and builder@ to hintwise.org (README, PROJECTS, app READMEs, CLAUDE.md, BUILD_ROUTINE, DEVELOPING, HANDOFF, launch drafts); target.yml keeps the pisan.me form, mapped by APP_DOMAIN. Kept: ypdsa, td, mult-streak@, personal site, history.
2026-11-08 [note] Resend: hintwise.org verified by owner; test email from builder@hintwise.org delivered (Test email workflow, Resend id 01a1ba54). Phase 1 combined on branch hintwise (9b694fd); sender target.yml change held on hintwise-apps fcb3044.
2026-11-08 [doc] docs/google-oauth.md: every app using Google sign-in, its redirect URIs / JS origins for the new HintWise Google Cloud client, and where to set the new IDs.
2026-11-08 [note] Pilot: bombe-bench.hintwise.org live (CNAME + Netlify alias; cert needed POST /ssl/renew, fixed 7f70a3a). Switch step blocked: Cloudflare token lacks the redirect-rules permission.
2026-11-08 [code] hintwise merged to main (owner: do the whole move incl. redeploying all Netlify sites). Chess TD hintwise merged; td/chesstd.hintwise.org on Render; WEB_ORIGINS both, SMTP_FROM td@hintwise.org.
2026-11-08 [note] Owner set FROM_EMAIL (daily-project-ideas digest) to an @hintwise.org sender. Hosts step re-run as 8 parallel batches (~4.5 min/app serial was too slow).
2026-11-08 [code] us-duty-price-sheet built by the build routine (ideas 2026-11-08 #1, tier a: small business): US code per product, duty with the 10% UK layer, US postage or price table, what-changed list. Live at https://us-duty-price-sheet.hintwise.org (CNAME and certificate created by the runner).
2026-11-08 [code] hintwise move done for all 64 Netlify hosts: <x>.hintwise.org live (DNS only, direct to Netlify), <x>.pisan.me proxied + one Single Redirect rule (wildcard_replace) 301s with path and query; hintwise.org apex -> studio (rule moved above two older rules); daily-project-ideas site renamed hintwise at studio.hintwise.org. Deploy all started for the new footer.
2026-11-08 [code] Deploy all succeeded (63 jobs): HintWise footer live, netlify.app -> hintwise.org. Google sign-in switched to the HintWise client on 9 hosts (Netlify builds + Render deploys); chess-td-server PUBLIC_URL=https://td.hintwise.org; chesstd.pisan.me now redirects (td.pisan.me does not).
2026-11-08 [code] Sign-in fixes after the move: meetme-2 APP_URL -> meetme.hintwise.org (Env pisan.me workflow); digitalme backend CORS allows ypai.hintwise.org (pisanuw/digitalme f93102b). Owner confirmed DSA Google sign-in works. ypai email uses reply.pisan.me (Resend inbound) - answers the open reply.pisan.me question.

2026-11-08 [code] Google switch incomplete: 6 secret Netlify vars (paste-md, upvoteme AUTH_GOOGLE_*, chatwithdigitalme VITE_GOOGLE_CLIENT_ID) kept old client; PUT asked post_processing scope, 200 no-op. Apply fixed (1e61568); re-run awaits owner yes.

2026-11-08 [note] poincare-paint mirror failure cause: mirror main (6 Nov reset) is a different split than CI's full-history split; files equal but README link. Fix = one force_app run (ecda717), awaits owner yes.

2026-11-08 [code] Owner said yes: Google client re-applied to the 6 secret vars (per deploy context; 3955226), poincare-paint mirror force-reset to fcd51f9. Owner added GOOGLE_SECRET himself. Studio restyled (daily-project-ideas 307ba51).

2026-11-09 [decision] Owner: one substantial project per week instead of one small app per day; fresh daily session resuming from <slug>/HANDOFF.md; up to 7 run-days per project (HANDOFF.md section 14).
2026-11-09 [decision] Owner: reuse and restructure Supabase project arktxlrlyceffyozdwhq (schema per app); Google sign-in + magic link via Resend; LLM bring-your-own-key plus owner key capped $2/day $10/week $20/month per app with usage reports.
2026-11-09 [note] BUILD_ROUTINE.md paused (65466f1) during the rewrite; the notice must go before the 10 Nov 11:49 CET run. Owner paused the session at 95% quota; resume 14:40 Lisbon.
2026-11-09 [note] Supabase project arktxlrlyceffyozdwhq is UpvoteMe's (us-east-1) and hosts live apps (UpvoteMe, a quiz app, chess_kv, WCV Live Together in schema wcv): the platform restructure is additive; shared tables go in schema `platform`.
2026-11-09 [note] Incident: the first Supabase inspect run printed jwt_secret in a public Actions log (6 min); logs deleted, script fixed (9f1efff). Owner asked to rotate the JWT secret and update dependent keys.
2026-11-09 [code] BUILD_ROUTINE.md rewritten for weekly builds (day state machine, pick/plan/slice, one milestone a day with review, polish, finish); pause notice removed; templates docs/templates/PROJECT_HANDOFF.md and PLAN.md; docs/platform.md.
2026-11-09 [code] Platform scaffolding merged (platform/): shared SQL, Supabase admin commands, llm-gateway edge function with tests, LLM usage email workflow, app template, Deploy migrations step for supabase: true targets.
2026-11-09 [code] apply-shared failed safely (no trigger allowed on auth.users); platform.ensure_profile(), called by apps after sign-in, replaces the trigger. Template gains ensureProfile().
2026-11-09 [code] Live Supabase changes (owner: run 1-3): schema platform applied, exposed through PostgREST; auth gains https://*.hintwise.org/** redirects, Resend SMTP from sign-in@hintwise.org, email limit 30/hour.
2026-11-09 [note] Side effect: WCV Live Together and how-of-happiness auth emails now send from HintWise <sign-in@hintwise.org> via Resend instead of Supabase's default sender.
2026-11-09 [code] research-map.hintwise.org set as the primary domain of Netlify site uw-research-maps (owner request; Set Netlify domain workflow).
2026-11-09 [decision] Default taken (owner silent 15 min): Supabase plan for research-map (schema app_research_map, pgvector in extensions, function research-map-search) sent to its session for it to carry out with the owner's yes.
2026-11-09 [doc] README lists Research Map (pisan-labs/research-map) under Tools for teachers; app count corrected to 61 (the catalog had 60 rows under a 58 heading).
2026-11-09 [decision] Owner: Google sign-in through Supabase, with Supabase's custom domain add-on (owner buys it). docs/platform.md section 2 has the order.
2026-11-09 [code] Supabase admin gains check-google (tests the sign-in request without a login) and domain-setup/domain-status/domain-activate; template asks Google for the account chooser and creates profiles after sign-in.
2026-11-09 [note] check-google baseline: the project's Google provider uses client 989071206831-; Google accepts the request. The move to the HintWise client waits for the owner's redirect URIs.
2026-11-09 [code] Supabase Google provider moved to the HintWise client (configure-auth --google, owner added the redirect URIs); check-google passed 17:35 CET.
2026-11-09 [decision] Owner: custom domain add-on delayed; JWT rotation reminder dropped (risk accepted); Anthropic monthly spend limit set.

2026-11-09 [code] LLM gateway live: ANTHROPIC_API_KEY function secret set, llm-gateway deployed, platform/supabase.json committed; smoke test 401 without a session; usage report dry run OK, no apps registered.

2026-11-09 [note] PasteMD Google sign-in fails on paste-md.hintwise.org: APP_URL sends Google back to paste-md.netlify.app, where the state cookie is missing. Hintwise callbacks for PasteMD and UpvoteMe not registered yet.
2026-11-09 [code] Netlify env workflow (netlify-env.mjs): show a site's domains and URL variables; set a plain URL variable, re-creating a secret one.

2026-11-09 [note] Owner: UpvoteMe loads and Google sign-in works; the app still sends Google the upvoteme.netlify.app callback (hintwise.org callback not registered). PasteMD on hintwise.org still fails.

2026-11-09 [code] PasteMD APP_URL and UpvoteMe NEXTAUTH_URL now plain hintwise.org addresses (owner yes); both rebuilt and send Google the hintwise callbacks, which Google accepts.
2026-11-09 [code] pisanuw/pastemd branch feat/supabase-google-signin: Google sign-in through Supabase (PKCE, users kept by email), first old app moved off its own Google client. Not merged.

2026-11-09 [decision] Owner bought the Supabase custom domain add-on: auth.hintwise.org. domain-setup created its CNAME and two TXT records in Cloudflare; verification pending.
2026-11-09 [code] PasteMD PR #2 merged (owner yes) and live: Google sign-in through Supabase; paste-md.netlify.app 301s to paste-md.hintwise.org.

2026-11-09 [code] auth.hintwise.org active (verified 20:03 CET, activated 20:04): Google returns to https://auth.hintwise.org/auth/v1/callback; check-google passed. platform/supabase.json url is auth.hintwise.org; keys writes it while the domain is active.

2026-11-10 [code] qualified-overtime-checker day 1: weekly build picked (2026-11-07 #2, tier a small business; three provisional ideas tied at 19, oldest won), PLAN.md and HANDOFF.md written; milestone 1 live: timesheet CSV import with SSN columns dropped, FLSA workweek engine (weighted-average regular rate, half-time premium, year by pay date), comparison with named likely causes, sample employer, CSV downloads; code review (high) found 13 issues, all fixed. Template copy command fixed (APP_SLUG).

2026-11-10 [note] Owner: PasteMD Google sign-in through Supabase works. Its two Google redirect URIs (paste-md.netlify.app, paste-md.hintwise.org) can be removed from the HintWise client.
2026-11-10 [decision] Owner: Qualified Overtime Checker may save client files in Supabase for signed-in users (browser-only choice, delete button); app stays free. Answered to the build session, which continues with day 2 today.
2026-11-10 [code] UpvoteMe: pisanuw/upvote#3 merged (ce9549c); upvoteme.netlify.app/* now 301s to upvoteme.hintwise.org with path and query kept, so sign-in stays on one host. Checked live 12:37 UTC.
2026-11-10 [code] UpvoteMe signs in to Google through Supabase (pisanuw/upvote#4): NextAuth provider `supabase`, PKCE, users linked by verified email; rollback NEXT_PUBLIC_GOOGLE_AUTH_VIA=direct.
2026-11-10 [doc] Sent StepWise how to use the shared project: auth.hintwise.org, PKCE, schema app_stepwise, shared links via an RPC. Plabs applies its migration after the owner's yes.
2026-11-10 [note] Owner: UpvoteMe Google sign-in through Supabase works. Its two Google redirect URIs (upvoteme.hintwise.org, upvoteme.netlify.app /api/auth/callback/google) can be removed.
2026-11-10 [decision] Owner: yes to applying StepWise's migration (schema app_stepwise) to the shared project and exposing the schema once its SQL arrives.
2026-11-10 [plan] BUILD_ROUTINE.md: "The usual architecture" table (owner: paid Netlify, Render, Supabase, Resend; Google via Supabase); stale supabase.json and migration notes fixed.

2026-11-10 [code] platform: expose-schema now waits until the Data API serves the new schema and re-sends the list once (PostgREST kept the old db_schema for 25 minutes after the qualified-overtime-checker deploy, until expose-schema --reapply); deploy runner passes target.yml env VITE_* values to the local build (they only reached the Netlify site before).

2026-11-10 [code] qualified-overtime-checker day 2: milestone 2 live, saved client files (this browser, or the signed-in account in app_qualified_overtime_checker.client_files with RLS), file list with open/new/move/delete, debounced autosave; code review (high) found 10 issues, all fixed (write queue, failed-save prompt, sign-out and user-switch safety, pagehide save, damaged-file handling). First app through the Deploy migrations step.
2026-11-10 [decision] Owner: auth email limit 30 -> 200 an hour (configure-auth --email-rate=200); backend-hub to Render Starter; magic-link rate limiting with Turnstile approved.
2026-11-10 [plan] BUILD_ROUTINE.md: same-day continue, apps free unless the owner says, security-review on auth/RLS/functions/email milestones. Template: local sign-out, PKCE.
2026-11-10 [decision] Owner: no Resend sending subdomains (each counts against the plan's domain limit); app mail is <slug>@hintwise.org with the app's name as display name.
2026-11-10 [code] backend-hub on a paid Render instance: owner set it in the dashboard (API showed 0.5c-512mb); the deploy then set plan starter from target.yml; health 200.
2026-11-10 [decision] Owner: apps follow Google's sign-in branding guidelines; BUILD_ROUTINE.md lists the custom-button rules (text, G logo, themes, type, padding, prominence).
2026-11-10 [code] StepWise schema app_stepwise: its 0001 migration copied into stepwise/ (sha256 checked) and applied with migrate stepwise (owner's yes); external repo.
2026-11-10 [note] app_stepwise exposed; check-schema passed (2 expected advisor warnings on shared_example); check-google to stepwise.hintwise.org accepted. StepWise told to commit its VITE_ values.
2026-11-10 [code] platform: sign-in-link and auth-email-hook functions (ladder, Turnstile, hashed log, alerts), 0002_sign_in.sql; template sign-in panel with branded Google button. Not deployed.
2026-11-10 [code] platform sign-in-link security review fixes: canonical mailbox and IPv6 /64 keys, hard per-IP limit, project brake, app allow-list, laddered hook for external hosts. Not deployed.
2026-11-10 [code] Sign-in links: 0002_sign_in.sql applied, check-schema platform passed, sign-in-link and auth-email-hook deployed (hook off). Secrets wait on the TURNSTILE_SECRET_KEY repo secret.
2026-11-10 [code] Sign-in-link live: 7 function secrets set (Turnstile secret read from repo secret TURNSTILE_SECRET); HOOK_EXTERNAL_HOSTS how-of-happiness, wcv-live-together; hook still off.
2026-11-10 [note] Live IP check: 9 invalid requests; spoofed X-Forwarded-For values do not set the IP key (same value, different keys; different values, same key). The function uses a trusted header.
2026-11-10 [code] StepWise migrations 0002 (preferences, delete-my-data) and 0003 (lesson lists) added under stepwise/, sha256 checked; owner's yes. Applied next.
2026-11-10 [code] StepWise 0002 and 0003 applied (run 45); check-schema app_stepwise passed (4 tables, RLS on, stranger sees 0; advisor warns only on the 2 public share functions).
2026-11-10 [decision] Owner: StepWise carries the shared HintWise footer. Sent its session footerHtml('stepwise') (sha256 f40ff32d), on every page. UpvoteMe and PasteMD (own repos) lack it too.
2026-11-10 [code] UpvoteMe #5 (335af9e) and PasteMD #3 (904fe66) live: Google-compliant buttons and the shared footer, checked live. StepWise: button and footer approved, deploy pending.
2026-11-11 [note] StepWise b418072 live (00:04): shared footer byte-identical once per page (home + 6 sampled of 204); Google button meets Google's light and dark specs. Checked by Plabs.

2026-11-11 [code] qualified-overtime-checker day 3: milestone 3 live (bonuses spread over the weeks earned, differentials, tip credit at the minimum wage, tips and gifts left out, cap at the premium paid; sample now 8 staff); sign-in moved to the top right with the Google-branded template button and the platform sign-in-link service; migration 0002 (owner-scoped key) applied; code review 10 and security review 3 findings fixed; template fix: a stale switch offer is dropped when the account changes.
2026-11-11 [decision] Owner's yes: Send Email hook on (run 42990951896, 08:56; check passed 08:50). Direct Auth email now refused except 2 external hosts. Undo: email-hook off.
2026-11-11 [note] Owner: the 08:56 Qualified Overtime Checker sign-in link (sign-in-link service, hook on) arrived and signed in. Email sign-in verified end to end.
2026-11-11 [note] Owner: Qualified Overtime Checker signed-in save works after migration 0002 (sample saved, survived reload, deleted). Its owner action 1 is done.

2026-11-11 [code] qualified-overtime-checker day 4: milestone 4 live: Toast time entries recognised from its published columns, QuickBooks Online time activities as an inferred layout, hourly rates typed per employee for hours-only files, column choices saved per layout, add a second export without duplicates (Toast by GUID), weekly totals checked by week, pay-period totals refused; EasyACCT not supported (no dated hours found); code review 10 findings fixed.

2026-11-11 [code] qualified-overtime-checker day 5: milestone 5 live: employer summary PDF, worksheet PDFs (total equals the results figure), W-2c list CSV, print view; a small Letter-landscape PDF writer with tables across pages; code review 11 findings fixed.

2026-11-11 [code] qualified-overtime-checker day 6: milestone 6 live: README for the business owner with a screenshot, weeks shown as cards on a phone, focusable labelled scroll regions and focus to the results after the sample, dark-theme Google button, storage-blocked notice, IRS FS-2026-13 cited in the method; security review nothing serious, fixes for long cells (PDF freeze), stale imports, a 50 MB upload cap and storage caps (migration 0003).
2026-11-11 [decision] HintWise logo (owner): A1, Outfit 400/700 wordmark, deep indigo #312E81, coral #FF7A45 sparks, sparks on tiny icons too. Outlined SVGs and PNGs in platform/brand.
2026-11-11 [note] StepWise final deploy 70155fe (10:32); its session relay ended at the owner's request. New StepWise work starts by hand from HANDOFF.md on next in its repo.
2026-11-11 [code] qualified-overtime-checker day 7, finished: whole-app review (11 findings) and a second review of the fixes (8 more) fixed and deployed with migration 0004 (name and summary caps); dev tooling on vitest 4; catalog row, PROJECTS.md write-up, pisan-labs mirror files, implemented.json and aiprojects.md.
2026-11-11 [code] Email footer, logo header (EMAIL_LOGO_URL), Reply-To support@, global opt-out (email-optout page, platform.email_optouts), brand-upload; on feat/email-footer-optout, not deployed.

2026-11-11 [code] Shared site footer shows the HintWise icon (28px) above the text; owner default taken 14:21 Lisbon, undo: git revert the merge. Apps get it on next deploy.

2026-11-11 [doc] BUILD_ROUTINE.md MARK IMPLEMENTED: add the studio.json entry and the Studio image (studio_media.js); QOC shipped without either.

2026-11-11 [code] Email footer, logo header and opt-out shipped (owner yes 14:26): 0003 applied, brand bucket, secrets (EMAIL_OPTOUT_SECRET new), email-optout, sign-in-link, auth-email-hook deployed; hook check green.

2026-11-11 [note] Email ship live test passed: owner checked the email, Stop and Undo; email-optout status shows "email on", log has only the hash prefix.

2026-11-11 [code] PasteMD footer was unstyled: its CSP blocked the footer style. Fixed there by hash; site-footer.mjs exports FOOTER_STYLE_CSP for any strict-CSP app.

2026-11-11 [decision] Account deletion: option 1 by default (15:08, no answer): delete HintWise data; delete the sign-in only if no other app on the project uses it. Built on feat/account-deletion, reviewed; go-live waits for a yes.

2026-11-11 [code] teacher-catalog-kit day 1: idea 2026-11-10 #1 claimed; milestone 1 live: TPT Exclusive/Basic rule check per resource, browser or account catalog (RLS); 10 review fixes.

2026-11-11 [code] HintWise icon as favicon for the 7 apps that had none (owner default 15:32); 5 here on main, shortcut-sprint on branch feat/shortcut-sprint-favicon, paste-md in its repo. Ships on each next deploy.

2026-11-11 [note] Account deletion live: 0004 applied, delete-account deployed. Live test: sign-in kept for everyone (public.handle_new_user makes public.profiles per sign-in). Fix 0005 on fix/account-deletion-auto-rows, not applied; QOC button not deployed.

2026-11-11 [decision] Account deletion fix: option 1 by default (16:01): ignore public.profiles (auto-made per sign-in) in the other-app check (0005, branch fix/account-deletion-auto-rows). Not applied; waits for a yes.

2026-11-11 [code] Account deletion live: 0005 applied, account-deletion-test passed (sign-in, profile and file gone), Qualified Overtime Checker redeployed with Delete my account.

2026-11-11 [decision] teacher-catalog-kit aborted by the owner after day 1: no further development; placeholder removed; live site and schema kept pending a decision.

2026-11-11 [code] teacher-catalog-kit taken down (owner): Netlify site, hintwise.org CNAME, schema and migration records, CI job, deploy target and sign-in host removed; folder kept as the abort record.

2026-11-11 [decision] app-notify stays transactional only (owner, option 1): no postal address in email footers; a PO box only if promotional email is ever sent.

2026-11-11 [code] shortcut-sprint favicon shipped (owner): merged 7943cac, deploy run 175 green, icon and footer logo verified live.

2026-11-11 [code] four-ghosts: rebased the never-merged 31 Oct branch (claude/magical-cray-8vo07d) onto main as feat/four-ghosts; hintwise domain, README row, PROJECTS entry, CI job. Not deployed.

2026-11-11 [code] four-ghosts shipped (owner, option 1, names kept): live at four-ghosts.hintwise.org, footer and phone width checked; idea marked implemented in daily-project-ideas.

2026-11-11 [code] platform: app-hosts.ts regenerated for four-ghosts (CI red since b86b9ad). sign-in-link not redeployed: four-ghosts has no sign-in.
2026-11-12 [code] delivery-canary day 1: picked 2026-11-08 #3 (tier a, 19); milestone 1 live: .eml check (SPF/DKIM/DMARC, placement, transit), SSRF-guarded link test, baseline, history.

2026-11-12 [decision] delivery-canary: owner answered 1 yes (DELIVERY_CANARY_KEY repo secret), 2 and 3 defaults; deploy.yml maps the secret for envPassthrough.

2026-11-12 [note] delivery-canary: owner added the DELIVERY_CANARY_KEY repo secret (not readable from here; the first deploy with envPassthrough confirms it).

2026-11-12 [code] platform: photo2pgn (own repo photo2png, owner) added to EXTERNAL_APP_LABELS for sign-in-link and delete-account; functions not redeployed yet (needs the owner yes).

2026-11-12 [plan] photo2pgn: platform instructions sent to its session (own repo photo2png); Plabs applies its migration, redeploys sign-in functions and attaches the domain on the owner yes.

2026-11-12 [doc] docs/new-app-guide.md: standard instructions for any new HintWise app (deployment systems, sign-in, data, gateway, email, footer, logo, favicon); favicon tag in platform/brand/favicon-link.html.
2026-11-12 [note] photo2pgn: repo pisan-labs/photo2png is misnamed and must be renamed photo2pgn before it is deployed (owner).

2026-11-12 [code] platform: sign-in-link and delete-account redeployed with photo2pgn allowed (owner yes; Supabase admin runs 43240247361, 43240356141); preflight from photo2pgn.hintwise.org answers 204.

2026-11-12 [code] platform gateway: optional per-app caps for one user (day, week) via shared/0006 and llm_spend_app_user, for apps with their own stricter limits (owner: photo2pgn). Not applied or deployed yet.

2026-11-12 [note] photo2pgn: owner renamed the repo to pisan-labs/photo2pgn before any deploy.

2026-11-12 [code] photo2pgn: Netlify project created by the owner; Attach custom domain run 43252288065 set photo2pgn.hintwise.org (CNAME DNS only, primary domain); 404 until the app is deployed; certificate to recheck after the first deploy.

2026-11-12 [decision] photo2pgn limits (owner "yes those numbers"): app $1/day, $5/week, $10/month; per person in photo2pgn $0.10/day, $0.40/week; across apps $0.25/day unchanged. Shipping 0006 and the gateway ("yes limits").

2026-11-12 [code] platform: shared/0006 applied, gateway redeployed with per-app user caps, photo2pgn row set ($1/$5/$10; $0.10/day and $0.40/week per person). Runs 43253879189, 43254024843, 43254164148, 43254295194.

2026-11-12 [doc] new-app-guide: "Spending limits" (the six cap scopes, defaults, an app's own limits with photo2pgn as the example, choosing numbers, what the app shows on a 429).

2026-11-12 [code] photo2pgn: its 0001_init.sql (llm_apps insert only; sha256 1832745b...) copied byte for byte into photo2pgn/supabase/migrations; not applied yet (no-op: the row exists).

2026-11-12 [decision] photo2pgn max_tokens 8000 (owner); its 0001_init.sql applied with migrate (owner yes).

2026-11-12 [code] photo2pgn: 0001_init.sql applied (run 43257164982); max_tokens 8000 (run 43257279804). Owner: turn on the CLI reader (local-then-gateway; token set by the owner in Netlify).

2026-11-12 [code] photo2pgn live on hintwise.org (cert OK, footer 1). Its 0002_games.sql copied (4c74dc6), waits for owner yes; max_tokens stays 8000.

2026-11-12 [note] photo2pgn: PGN_WORKER_TOKEN active; CLI reader switch on its branch (2cb5ff3), waits for the owner's merge. Sign-in CORS OK.

2026-11-12 [note] photo2pgn main fc30b1c deployed (owner merge): CLI reader on with gateway fallback, netlify.app 301, manifest type; verified live. Chess TD asked for a reading API: undecided.

2026-11-12 [note] photo2pgn measured ~$0.12 a sheet; 8000 max_tokens fails past ~75 moves. Asked the owner: max_tokens 12000, caps.

2026-11-12 [code] photo2pgn: 0002_games applied, app_photo2pgn exposed, check-schema passed; max_tokens 12000 (owner yes).

2026-11-12 [decision] photo2pgn per-person caps $0.25/day, $1.00/week (owner "Yes caps"), applied. Studio listing prepared, waits for owner.

2026-11-13 [note] photo2pgn: owner wants no truncated PGNs (guess, backtrack, flag); relayed. Credits design reviewed for photo2pgn, nothing built; owner decides.

2026-11-13 [code] Gateway: per-app user caps in successful calls (shared/0007, scopes app-user-*-calls) and a check mode ({app, check: true} -> allowance()); photo2pgn 3 readings a day, 9 a week.

2026-11-13 [code] Credits slice 1 (owner "1 yes"): shared/0008 (credits, ledger, admins, paid_with_credit), gateway pays with a credit after the free allowance, credits-grant function, workflow admin command.

2026-11-13 [decision] photo2pgn: public readings through the gateway only (owner, via its session); the halflife CLI reader gets no jobs.
2026-11-13 [code] delivery-canary day 2: late download order scan from the Shopify Orders CSV (allowlist import, saved and compared scans, migration 0002); reviews fixed; deployed.

2026-11-13 [note] Ideas routine stalled at 10:19 UTC after a model fallback; resumed by Plabs at 11:07 (owner silent past the 15-min check-in); ideas pushed 02b2135 at 11:11.

2026-11-13 [code] Admin list of an app's people (owner): shared/0009 app_users (recorded by the gateway, backfilled), credits-grant {app, list: true} with free readings left and paid credits.

2026-11-13 [note] Handover day: session_01JyJzMXxeHu9P7By5BXRNJv (Plabs: Nov 11, depth 3/8) hands over at 57% context; HANDOFF.md rewritten. The 14:52 CET start routine creates the next session.

2026-11-13 [code] Admin list: names (shared/0010 app_people) and app counts (app_<slug>.admin_user_counts; photo2pgn 0003 games), owner "Yes, do what photos asked".

2026-11-13 [note] photo2pgn deployed "List users" with names and games counts (its main 6f8fb46); 0003 copied byte for byte. Not yet checked as a signed-in admin.

2026-11-13 [code] platform: app-notify sender on feat/app-notify (registry, per-app opt-out, one-click unsubscribe); not applied or deployed.

2026-11-13 [note] Owner confirmed photo2pgn admin list and real-account grant/reading/My games work. Halflife reading charge dropped from Plabs (owner handles it).

2026-11-13 [code] platform: app-notify 0011 applied (owner yes, sending off); live check found service_role cannot read auth.users, so 0012 makes notify_opted_in security definer.

2026-11-13 [code] platform: app-notify prepared, sending off: 0011+0012 applied, email-optout and app-notify deployed; APP_NOTIFY_SECRET unset (503 to all), no app registered.

2026-11-13 [code] ci: Supabase admin notify-schedule (status|on|off): APP_NOTIFY_SECRET in function and Vault, pg_cron job app-notify-daily 15:17 UTC.

2026-11-13 [code] fide-lookup.hintwise.org live (owner): DNS-only CNAME to fide-lookup.onrender.com, Render custom domain verified, TLS valid, /api/health 200.

2026-11-13 [note] StepWise notify-feed.json live (visualizing-data-structures 2228ae7); passes the platform parser (3 items, 0 skipped). Registration SQL ready, waits for the owner yes.

2026-11-13 [decision] StepWise app-notify switched on (owner, option 1): registered with enabled=true; first run 14 Nov 15:17 UTC seeds, emails nobody (0 opted in).

2026-11-13 [code] GitHub actions moved off Node 20: checkout v4→v7, setup-node v4→v7, setup-python v5→v7, supabase/setup-cli v1→v2 (root and per-app CI); owner asked.

2026-11-13 [code] Node 22 everywhere in CI (owner yes, one commit per app): 24 app jobs, site-footer, deploy job (builds apps at next deploy), 13 ops workflows. All CI green.

2026-11-14 [code] Node 20 leftovers set to 22: .env.example NODE_VERSION, accessibility-lens render.yaml and Dockerfile (both dormant; it deploys to Netlify).

2026-11-14 [code] CI concurrency group ci-<ref> with cancel-in-progress: a newer push to a branch cancels its older CI run (owner asked).

2026-11-14 [code] Node 24 in all monorepo workflows (owner yes): 67 app commits, tooling, deploy job; 2 lockfiles regenerated for npm 11. upvote on Node 24; live-together CI fixed + actions v7.
2026-11-14 [code] delivery-canary day 3: seed inbox check (own IMAP client, Gmail placement incl. tabs and Spam, sealed app password, migration 0003); reviews fixed; deployed.

2026-11-14 [note] MeetMe Resend webhook failed from 9 Nov (meetme.pisan.me 301s; Resend does not follow) and was disabled; owner moved it to meetme.hintwise.org, bounce test passed. Migration doc notes outside webhooks.

2026-11-14 [doc] Handoff of 14 November on the owner's request (17% context after a compaction): next is the app-notify seeding check and StepWise wave 10.

2026-11-14 [note] app-notify first StepWise run 15:17 UTC: HTTP 200, seeded 4 feed items, 0 sends; ops/notify-status.sql added (read-only counts)

2026-11-14 [code] supabase-admin: setup-cli gets github-token; resolving "latest" unauthenticated hit the rate limit and failed notify-schedule status

2026-11-14 [note] StepWise wave 10 live (39 pages) with the footer logo; app-notify first real send due 15 Nov 15:17 UTC

2026-11-15 [code] udebt platform files: migrations 0001/0002 and three sample SQLs copied from understanding-debt a141646; SHARED_TABLES gains app_udebt.repositories and analyses

2026-11-15 [note] udebt on Supabase (owner yes): migrate udebt (0001, 0002), expose-schema app_udebt, 3 samples loaded via sql, check-schema passed (runs 43706780478..43706985331)

2026-11-15 [code] platform: udebt added to EXTERNAL_APP_LABELS (owner yes, DEPLOY.md step 3); udebt gateway row set to Sonnet with default caps
2026-11-15 [feat] delivery-canary day 4: canary orders from the shop's own Shopify app (sealed secret and canary address, free tagged draft order, timed seed inbox looks), orders from the Admin API

2026-11-15 [note] udebt live: udebt.hintwise.org (Netlify) and udebt-api.hintwise.org (Render free); DEPLOY.md curl checks pass; Netlify SUPABASE_ANON_KEY left to the owner

2026-11-15 [decision] Delivery Canary questions 4 and 5: owner says skip the live Shopify/IMAP tests and continue the build

2026-11-15 [note] udebt: fourth sample understanding-debt.sql (sha 11af30cb) loaded on the owner yes (run 43715703125); check-schema passed, 4 repositories, 4 analyses

2026-11-15 [note] app-notify first real StepWise send 15:17 UTC: 1 sent, 0 failed, HTTP 200; Resend accepted it with the List-Unsubscribe headers; items_seen 5

2026-11-15 [decision] udebt gateway limits (owner "1 yes, 2 yes"): $1.00/day per person via udebt; app $5/day, $20/week, $40/month; other apps unchanged (run 43732364337)

2026-11-15 [note] udebt: Netlify SUPABASE_ANON_KEY was a wrong value (database "Invalid API key"); owner set the anon key and redeployed ~17:00 UTC; functions now reach PostgREST correctly

2026-11-15 [code] platform: anonymous gateway use per app (shared/0013 llm_app_anon, x-hintwise-app-key, anon-setup/anon-off); built for udebt (owner "1a"), not deployed

2026-11-15 [code] platform: anon gateway review fixes: service_role grant on llm_app_anon (was a blocker), generic 500, stand-in banned from interactive sign-in, random-key rule in the guide

2026-11-15 [code] lewis-alt-text: new app (alt text for Lewis structure images, skill v8 as cached system block, gateway or own key, CLI via claude); no per-user data

2026-11-15 [decision] lewis-alt-text gateway limits (owner "3 ok"): 20 alt texts a person a day; app $3/day, $15/week, $40/month; Plabs sets them

2026-11-15 [note] anonymous gateway use live for udebt (owner yes): 0013 applied, llm-gateway redeployed, anon-setup udebt (stand-in visitors+udebt banned from sign-in, key f1cdfee9...); shared $1/day; no Turnstile for now

2026-11-15 [note] lewis-alt-text live at lewis-alt-text.hintwise.org (Deploy 43740334178, owner yes); sign-in-link and delete-account redeployed; caps 20 calls/day/person, $1 cross-app via it, app $3/$15/$40

2026-11-15 [decision] lewis-alt-text per-person cross-app cap raised to $1.50 (owner), so 20 uncached Opus calls fit
2026-11-16 [code] delivery-canary day 5: scheduled canaries every 10 min (Netlify Scheduled Function), alert and digest email via Resend, 8-week placement table, migration 0005

2026-11-16 [code] sign-in links wait for a "Finish signing in" click (template, lewis-alt-text): mail scanners such as Safe Links were spending single-use links on page load

2026-11-16 [code] lewis-alt-text deployed with the Finish signing in fix (owner yes; deploy run 43934158919); live page verified: no auth request on load

2026-11-16 [code] Finish signing in fix applied to delivery-canary, qualified-overtime-checker, teacher-catalog-kit (owner yes); the first two deployed

2026-11-17 [code] lewis-alt-text: CLI calls the live app through the gateway as the signed-in person; /terminal/ page shows a one-time sign-in code (never used in the browser); --local keeps the claude CLI path

2026-11-17 [code] First-party analytics: shared/0014 (app_events, analytics_apps, daily-salt visitor ids), app-events function, hw-events.js client; MyUni (branch analytics-events) and StepWise (next) wired; not deployed

2026-11-17 [decision] Owner: report times in Barcelona time (Europe/Madrid) until further notice; hourly routine prompt and HANDOFF updated

2026-11-17 [code] app-events live (owner yes): 0014 applied (run 44049803587), function deployed (run 44049873064); checked 405/400/204 from outside. MyUni PR #5 open (preview sends 204); StepWise next 732e4bf (analytics + Finish signing in) deploys when CI is green (check scheduled 11:55 Barcelona)

2026-11-17 [code] Analytics totals for pisan-analytics: shared/0015 app_events_summary (aggregates, plus sign-ins and model calls per app), app-events-report function (shared secret), report-secret admin command (function secret + pisan-analytics env); not deployed

2026-11-17 [code] Dashboard live (owner: "merge and deploy dashboards"): 0015 applied, app-events-report deployed, report-secret on; new Deploy dashboards workflow deploys pisanuw/dashboards to pisan-analytics (refuses without DASHBOARD_PASSWORD). MyUni PR #5 merged
2026-11-17 [code] delivery-canary day 6: polish: job token pinned (0006), canary row guards (0007, security review), phone layout, static shell, README, demo GIF

2026-11-17 [code] Analytics for every app (owner: "add analytics to the rest of the apps but do not deploy"): deploy-time injection (scripts/site-analytics.mjs, analytics: false opts out), origin registered by the deploy, ids and quoted text masked; branch analytics-all-apps, not merged or deployed

2026-11-17 [code] Analytics branches for the own-repository apps (udebt, upvote, pastemd, photo2pgn, chess-tournament-director: branch analytics; MyUni analytics-masking; StepWise next); script data-mask option for share codes; shared/0016 registers their origins (not applied)

2026-11-17 [code] analytics-all-apps merged to main 741b225 without a deploy (owner: "merge do not deploy"; the code-analogy-forge line held on branch analytics-code-analogy-forge, since its source deploys on push); 0016 applied (run 44125037294); app-events redeployed with masking (run 44125496750); td.pisan.me not registered (owner OK)

2026-11-17 [decision] Owner: apps in this repo get analytics at their next deploy (no batch redeploy); Chess TD CI trim #227 merged with the nightly Oracle moved to weekly (owner yes, 21:5x Barcelona)

2026-11-18 [doc] Handoff of 18 November on the owner's "/handoff now" (53% context); fact-checked; LLM usage report 409 fix and node_modules link removal landed first

2026-11-18 [decision] .claude/settings.json allows mcp__claude-code-remote__create_trigger (owner, 18 Nov): the auto-mode check refused moving the hourly report routine.

2026-11-18 [plan] Drafted hintwise-workflow/ (owner request): ten roles, charter, pipeline, routines; moves to its own repo once created; 11 open questions in OPEN-QUESTIONS.md.

2026-11-18 [doc] hintwise-workflow/ moved to its own private repository, pisan-labs/hintwise-workflow (c03ed21), which the owner created; removed here.

2026-11-18 [decision] Owner approval gate (workflow Q7, owner yes): Supabase admin write commands, the domain/DNS workflows and Retire Netlify site run on environment owner-approval; owner adds himself as required reviewer.

2026-11-18 [decision] From 19 Nov new projects follow pisan-labs/hintwise-workflow routines/build-day.md (owner answers Q1, Q3); Delivery Canary finishes today under Steps 1-5. Build task prompt gets the tier map.

2026-11-18 [decision] HintWise workflow adopted (owner answers to 11 questions): Monitor/Keeper/Marketer routines created, hourly status report replaced by PManager hourly check and Needs-you cards; see pisan-labs/hintwise-workflow.

2026-11-18 [decision] Reporting zone: Los Angeles by default, Barcelona while the owner travels until 6 Jan 2027; relay routines moved from Berlin to LA schedules (same instants).

2026-11-18 [code] Render domain workflow gains a guarded delete (suspended services with no custom domain, name typed twice); owner said yes to deleting the superseded mult-streak and accessibility-lens services.

2026-11-18 [decision] Sign-in look (owner): UpvoteMe layout in every app, two buttons top right; round icon-only buttons below 640 px. BUILD_ROUTINE.md Google button rule amended.

2026-11-18 [code] platform: llm-gateway streams ("stream": true, events unchanged, one llm_usage row per call), passes allow-listed thinking/effort; claude-sonnet-5-5 cache reads $0.10.

2026-11-18 [code] platform: gateway review r1: a stream whose caller left is read to its end and counted; max_tokens when output is unknown; refunded rows not paid_with_credit.

2026-11-18 [code] platform: Supabase admin gateway-check: post-deploy check of llm-gateway as test app gateway-check (a call, a stream, a stream left early; 3 ok rows expected).

2026-11-18 [code] platform: gateway-check review r1: call (c) a long stream at 512 tokens with a 200-token floor; test app switched off after every run; (c) errors printed.

2026-11-18 [code] delivery-canary day 7: finished (Step 5): LICENSE, mirror CI, mirrors and pisan-labs rows, README catalog row, PROJECTS.md write-up; marked implemented; no app change, no deploy.

2026-11-19 [code] mult-streak: express 4.22.3 (range ^4.22.3), body-parser 1.20.9, proxy-addr 2.0.8, qs 6.16.2 for the proxy-addr (critical), body-parser (high) and qs (moderate) advisories; production audit 3 -> 0; its code runs inside backend-hub; not deployed.

2026-11-19 [code] backend-hub: express 4.22.3 (range ^4.22.3), body-parser 1.20.9, proxy-addr 2.0.8, qs 6.16.2 for the proxy-addr (critical), body-parser (high) and qs (moderate) advisories; the mounted mult-streak gets the same from its own lockfile; production audit 3 -> 0; Render service, not deployed.

2026-11-19 [code] emoji-lingua: express 4.22.3 (range ^4.22.3), body-parser 1.20.9, proxy-addr 2.0.8, qs 6.16.2 for the proxy-addr (critical), body-parser (high) and qs (moderate) advisories; production audit 3 -> 0; not deployed.

2026-11-19 [code] mult-streak-edge: express 4.22.3 (range ^4.22.3), body-parser 1.20.9, proxy-addr 2.0.8, qs 6.16.2 for the proxy-addr (critical), body-parser (high) and qs (moderate) advisories; production audit 3 -> 0; not deployed.

2026-11-19 [code] accessibility-lens: express 4.22.3 (server range ^4.22.3), body-parser 1.20.9, proxy-addr 2.0.8, qs 6.16.2, form-data 4.0.6 and ws 8.23.0 (both through jsdom) for the proxy-addr (critical), body-parser, form-data and ws (high) and qs (moderate) advisories; production audit 5 -> 0; not deployed.

2026-11-19 [note] PManager: Nov 19 (session_01JyJzMZdo2cwHjA4hcPLrcu, depth 1 of 8) took over at 18:47 UTC and moved the five relay routines to itself.

2026-11-19 [note] The YPai relay handed over: YPai: Nov 19 is session_01JyJzMYdcL21t1LrX7eujSq (routines moved 18:53 UTC). Workflow PRs #2 and #3 approved by a fresh Reviewer; carded to the owner at 19:06 UTC.

2026-11-19 [code] platform: Render deploys now wait for the new deploy to go live (fail on build_failed etc., 20 min timeout) before the health check; render-wait.mjs + tests.

2026-11-19 [note] lewis-alt-text: owner verified the CLI live (login through /terminal/, status, alt text through the gateway); deploy run 44545724344

2026-11-20 [doc] HANDOFF.md rewritten for the handover of PManager: Nov 19 at the owner's request; checks every two hours; the new relay session archives the old one.
2026-11-19 [code] tagging-doctor day 1: spec approved in round 3; milestone 1 (in-browser LaTeX tagging-compatibility scan, HTML and JSON reports)
2026-11-20 [code] tagging-doctor day 2: milestone 2 (sign-in, courses, saved scans and history, course report, export and delete, app_tagging_doctor schema); record folders left out (CR-1, CR-6), class fixes (CR-2), copy-named zips and the course report's data line (CR-4, CR-5)
2026-11-21 [code] tagging-doctor day 3: milestone 3a (tagging-doctor-worker: LuaLaTeX and veraPDF checker for Render's free instance, isolation, limits, hostile fixtures; Docker services in the Render deploy runner); code review escalated after round 3 on one finding
2026-11-22 [code] tagging-doctor day 4: milestone 3a fix after the ruling (linear .bcf check and page count on capped input; queue matches `compile`); diff check APPROVE; release requested
2026-11-22 [code] tagging-doctor day 4: milestone 3b (Compile and check on the live checker, plain-words TeX errors, veraPDF clauses, job rows; owner-run AC-68 zips, CR-11); review r2 APPROVE

2026-11-22 [code] lewis-alt-text: CLI is now one downloadable file (dist/cli/lewis-alt-text.mjs, link on /terminal/), hardened for newcomers; cli/INSTRUCTIONS.md for people with no terminal experience

2026-11-22 [note] lewis-alt-text: deployed de888ab on the owner's yes (run 45000683908); live /cli/lewis-alt-text.mjs downloads and runs; instructions stay on GitHub (owner, question 3)

2026-11-22 [code] lewis-alt-text CLI: --use-own-key (own Anthropic key) and --use-local-subscription (replaces --local); every run prints who pays; subscription mode strips API keys and refuses a key

2026-11-22 [note] lewis-alt-text deployed (run 45004414936): the CLI download now has --use-own-key and --use-local-subscription

2026-11-22 [decision] lewis-alt-text CLI keeps the server-side refusal fallback for --use-own-key on Opus and Sonnet (owner approved)

2026-11-22 [decision] platform: email sign-in is a 6-digit emailed code like UpvoteMe, the default for new apps (owner); the email keeps the link until every app has the code box

2026-11-22 [code] platform: sign-in-link emails its own 6-digit code (withCode) and checks it (action verify, 0017 sign_in_codes); template panel gets the code box (branch feat/sign-in-code)

2026-11-22 [doc] Added the session-relay skill at .claude/skills/session-relay/ (from the owner's zip), so every session on this repo, relay successors included, can load the skill HANDOFF.md names.

2026-11-22 [code] platform: auth-email-hook never emails Auth's own code (email type as a link, reauthentication refused); configure-auth --otp-length=N sets mailer_otp_length (owner: 10)

2026-11-23 [code] platform: inspect reports Auth's email templates (set, prints code); configure-auth --templates-no-code rewrites only those that print Auth's code (owner: take code out)
2026-11-23 [code] tagging-doctor days 5-6: milestone 4a (fix cards with a patched zip and a diff, engine and language lines, package swaps, the running check's count and polite progress, CR-12, CR-14); review r3 APPROVE, accepted; release requested
2026-11-23 [code] tagging-doctor day 6: milestone 4b (CR-13): the checker mounted in backend-hub at /tagging-doctor, the hub a Docker image with TeX Live and veraPDF, the deploy runner switches an existing service's runtime; the worker's target.yml removed; the compare's words by count; m4a's carried findings
2026-11-23 [code] tagging-doctor day 6: milestone 4b (the checker into backend-hub, CR-13; release in two steps) and 5a (alt text for figures: own key or the gateway, approve, into the copy); 4b r2 APPROVE and diff check, accepted on re-check; 5a r2 APPROVE, accepted on re-check; releases requested
2026-11-23 [code] tagging-doctor day 6: milestone 5b (saved alt texts restored on a new drop and cleared on a change of person; the course report's compile and alt-text columns; drafts left today); r3 APPROVE, accepted on re-check; release requested
2026-11-24 [code] tagging-doctor day 7: milestone 6, polish and finish: the minors carried to m6 (R5b.3-1 to R5b.3-4, R5b.1-8 f, lazy thumbnails, R4b.2-5 a, c, d); the page drawn before the sign-in chunk (AC-53); tables that scroll instead of breaking mid-word at 375 px, 1280 px and in print; axe-core and a keyboard walk in Playwright; the deployed build (compare on) walked, with AC-51 and AC-52; README for faculty; demo GIF; LICENSE, mirror CI, mirrors.txt, pisan-labs CSV, catalog row and PROJECTS.md section
2026-11-24 [doc] screen-reader-journeys launch: root README row (Developer and web tools, code in pisan-labs/screen-reader-journeys) and PROJECTS.md write-up; launched 25 November 2026
2026-11-25 [code] tagging-doctor fix after m6's live check: the page no longer shifts on load (AC-53): the shell's top bar drawn statically, the sign-in slot sized, #app a screen tall so the footer starts below the first screen; a layout-shift guard in Playwright with the footer injected; review APPROVE
2026-11-27 [code] heard-as-check day 1: milestone 1 (spike, page, sign-in, light/dark switch, schema app_heard_as_check in migration 0001, fixtures; first deploy file), approved and accepted; release request filed
2026-11-28 [code] heard-as-check day 2: milestone 2 (the capture mount in backend-hub: pinned pdf.js and Chromium with the sandbox, a job user of its own, the heavy-job lock, memory kill, caps, health and self-test, `owns`), three review rounds and acceptance (REJECT, then ACCEPT after CR-4 to CR-6); escalated after round 3 on two majors, not released
2026-11-29 [code] heard-as-check m3: the transcript grammar over the heard tree's two layers (CR-4) with golden files, three recorded examples a visitor opens without a request to the checker, the upload behind the mount's payloadVersion, the Check screen's live region, the result screen with Copy transcript and the JSON and Markdown reports; page only, target.yml touched; not reviewed yet
2026-11-29 [code] heard-as-check m4: the intended reading from the structure tree (joined, and as two projections), a bounded diff of the heard tree's two layers page by page (64 steps per line, 5000 lines), the six file faults and two reading differences with stable keys and a multiset comparison, fault-classes.json, the Differences tab and the faults in the JSON and Markdown reports; ten new fixtures; page only, target.yml touched; not reviewed yet
2026-11-29 [code] heard-as-check day 3: milestone 2's fix after the last review round (PManager's ruling of 2026-11-28T18:48Z): the in-uid kill helper starts with an empty environment and drops its ids itself, so the job user can neither read nor trace it (R2.3-1); stopUid kills before it scans and clears only after a helper exit of 0 (R2.3-2, R2.1-2); the minors R2.3-3 to R2.3-5; one diff check APPROVE and Manager's ACCEPT at e51c539. Milestones 3 and 4 (page only) stacked on it as build/heard-as-check-m3 and -m4.
2026-11-29 [code] diagram-layout-engine: rollback drill H13, one line no reader sees (data-drill on <html>); rolled back the same day
2026-11-30 [code] heard-as-check day 4: main merged into milestone 4 (no app change); PManager's ruling fix for m4 (segment fix D-116 for right-to-left reading order, D-117 to D-119) and CR-7 ("Language in the structure tree", AC-44, goldens rebuilt), head 4512f00; Manager ACCEPT at 4512f00; the one diff check CHANGES (R4.1-2 reopened for glyph-per-string lines with dates), to the owner (T2); m2 and m3 live-accepted
2026-11-30 [code] heard-as-check day 5: milestone 4's fix after the owner's answer (fix first): right-to-left lines drawn one glyph per string with dates or numbers no longer give a false error (D-116 amended), unheard untagged runs show nothing heard (D-118); APPROVE (review-m4-fix2) and ACCEPT at 347e522; page only, for the combined release
2026-11-30 [code] heard-as-check day 5: milestone 5 (page only): veraPDF's result and the verdict beside the reading, viewer quirks generated from control fixtures (ActualText not applied; no tag heard with its text; a link heard by its URL), the Not covered panel, and history (save, documents, compare, baseline) on migration 0001's tables; carried R4.F-1, R4.F-2, R4.F2-1 fixed
2026-11-30 [code] heard-as-check day 5: milestone 5, veraPDF beside the reading with fixed verdict words, viewer quirks generated from controls (ActualText, untagged elements, links heard by their URL) and not counted, the Not covered panel, history (save, documents, runs, compare across pages and with the baseline); three review rounds, APPROVE and ACCEPT at df46e2e; image tests 4 of 4; page only, for the combined release
2026-11-30 [code] heard-as-check day 6: milestone 6, keep transcript text, export and delete all my data (per person, never the next person's rows), What we keep, API keys (hashed, shown once), the CI routes in backend-hub with the page's engine in the image (run as the job user under the lock; 345 to 380 MB of 450 on the heaviest files), the CI script and sample workflow (pinned by sha256); two review rounds, APPROVE and ACCEPT at eb0b8cd; hub and page, for the combined release
2026-11-30 [code] heard-as-check m7 (page only): README for PDF-tool makers, phone layout, themed sign-in, screen states, two app events, live check, demo, mirror files, catalog row

2026-12-01 [doc] Launch step: after studio_media.js, run daily-project-ideas scripts/studio_thumbs.py <slug> for the Studio thumbnail (review R4-2 of the Studio navigation).

2026-12-01 [decision] Build pick: score before validated, fun ideas eligible (owner: "loosen the commercial demand component, fun projects are ok once again"; hintwise-workflow 102e452).
2026-12-01 [code] bot-ladder day 1: spec approved (owner's ruling on S3-1); milestone 1 built (practice arena, sandbox spike GO, sign-in, schema app_bot_ladder) in pull request #45 at 2b4b4cc; Manager ACCEPT WITH CHANGE REQUESTS; code review escalated after round 3 on two majors (AC-11).
2026-12-02 [code] bot-ladder day 2: milestone 1 fixed after PManager's ruling (a746202), diff check APPROVE, released and live (first deploy, #45); milestone 2 (saved bots, replays, editor comforts) built in #46 and reviewed in three rounds; escalated after round 3 on one major (R2.3-1, a signed-out Save lost when kept text is restored).
2026-12-03 [code] Platform analytics: hw-events.js makes the path canonical before data-mask (one /, unreserved escapes decoded, any case, :id from an encoded slash on).
2026-12-03 [code] Platform analytics, review fixes: data-mask read like the path, longest prefix first, %40 and accented names in idLike, events.ts cleanPath canonical too.
2026-12-03 [code] bot-ladder day 3: milestone 1 live-accepted; milestone 2's fix after the ruling (1708872) and a second fix (09179c1) on #46, each failing its one diff check on a two-tab sign-in case, back to the owner; milestone 3 split, m3a (fuel charged for native built-ins, the sandbox factory in src/core) built in #49 at 000c3c2 and reviewed in three rounds, escalated to PManager on the completeness of the charge.
2026-12-04 [code] bot-ladder day 4: milestone 2's third fix (b5d0122, D-58 out) approved and accepted, released by PManager (fb3e30b); milestone 3a fixed twice after PManager's rulings (8f44594, 2fad38f), each failing its checks on new backreference forms, now with the owner; milestone 3b, the hub's runner mount (bot-ladder-worker, CR-10, CR-13), built on #50 except the hub image (CR-16 waits); CR-10 to CR-16 filed, criteria 99; the build continues to day 11 by the owner's yes.
2026-12-05 [code] bot-ladder day 5: milestone 2 live-accepted; milestone 3a rebuilt to the owner's option 1 (483eccb, D-72), its check failing on v-flag classes of strings, back to the owner; milestone 3b's hub image with bot-ladder-worker and src/core (CR-16), CR-14 and CR-15, and three review rounds (aaa8a9a, 59e9ee2, 8e550f6), escalated to PManager on uncharged native regex work and the named-group price; CR-14 to CR-16 into criteria (100), CR-17 and CR-18 filed.
2026-12-06 [code] bot-ladder day 6: milestone 3a rebuilt to the owner's option 2 (12392d8, D-88, a v-flag backreference pays the rest squared), its diff check APPROVE; milestone 3b merges it and, after PManager's ruling and the owner's CR-17 and CR-18, keeps named-group patterns native with their groups objects charged (R3b.3-2, D-89), takes out the reading's unreachable v branches (R3a.F4-2, D-90), refuses a computed name on process (R3b.3-3, D-91), and bounds AC-46 (iii) on the CPU time of the bot's own thread with the mixed case counted (CR-17, D-92)
2026-12-06 [code] bot-ladder day 6 (conductor): milestone 3a accepted and released by PManager (merged as 56cff60, not deployed); milestone 3b's diff check after the ruling found R3b.F1-1 (native match and split leave capture arrays uncharged), with the owner (T2); milestone 4, rounds and the hub release, built stacked on 3b (PR #52) and reviewed in three rounds, APPROVE at 95d9900; Manager accepts every criterion but AC-88's page clause, which waits on CR-20; CR-19 to CR-22 with the owner.
2026-12-06 [code] Platform favicon: favicon-link.html percent-encodes the spaces in its data: address so the HTML validator accepts it (same icon); the new-app guide says to encode own icons too.
2026-12-07 [code] bot-ladder day 7: milestone 3b's fix after the owner's option 1: captures and d indices charged (R3b.F1-1), a still CPU counter falls back (R3b.F1-2), AC-46 (iv) at 3.5 s of CPU (CR-19), and the top-tier rechecks' TR3a-1 to TR3a-3 and TR3b-1 to TR3b-3 (D-93 to D-99)
2026-12-07 [code] backend-hub: a malformed request could end the hub process; fixed in mult-streak and mult-streak-edge (JSON 500 and a kind-only log line for any route error). The hub logs a rejection nobody handled and goes on serving, and a failed start exits 1; the mount guard cannot throw in its own failure path, says what it did and where, and drops staged headers; the checker's and the capture's background work and timers cannot end the process (#53).
2026-12-07 [code] bot-ladder day 7: milestone 3b's fix 3 on build/bot-ladder-m3b-fix3 (R3b.F2-1 to R3b.F2-4, D-140 to D-144): no own matcher symbol on the native path and lastIndex copied back without a throw, the hub's rest only for a full checker queue, split's bound not divided by the groups, the self-test's clock and log
2026-12-07 [code] bot-ladder day 7 (the conductor): CR-19 to CR-23 built; top-tier rechecks of m3a, m3b and m4 and their fixes; m3b fixes 2 and 3 (fix 4 waits on the owner); m4's CR-20 to CR-23, MALLOC_ARENA_MAX=2 and the merges of m3b and main (PR #53), diff check APPROVE at 20d8459, Manager ACCEPT; not deployed.
2026-12-07 [code] bot-ladder day 7: milestone 3b's fix 4 on build/bot-ladder-m3b-fix4 (R3b.F3-1, R3b.F3-3; D-146 to D-149): the native path's check runs no bot code (no own value or get on Object.prototype, one own-keys read), a compile before the engine's call throws, the self-test's log after a failure and its clock after a fallback
2026-12-08 [code] bot-ladder: CR-24 (the owner's yes of 2026-12-08T06:32Z): the image test holds AC-59's worst legal matches, AC-89's three among them, to 15 s read with the sample run alone, not 12 s; AC-46 (ii)'s 12 s of one bot's own calls and AC-89's own 12 s test are unchanged; no app code (D-156)

2026-12-06 [code] Platform favicon: favicon-link.html percent-encodes the spaces in its data: address so the HTML validator accepts it (same icon); the new-app guide says to encode own icons too.

2026-12-07 [code] backend-hub: a malformed request could end the hub process; fixed in mult-streak and mult-streak-edge (JSON 500 and a kind-only log line for any route error). The hub logs a rejection nobody handled and goes on serving, and a failed start exits 1; the mount guard cannot throw in its own failure path, says what it did and where, and drops staged headers; the checker's and the capture's background work and timers cannot end the process (#53).
2026-12-07 [code] Footer: "More apps" links hintwise.org (owner, 7 Dec; studio.hintwise.org 301s there). footer-audit counts the old link as current, so no app redeploys for it.
2026-12-07 [code] mult-streak, mult-streak-edge: the activity store keeps at most 10,000 players for at most a day, drops a player once emailed, and writes its file at most every 5 seconds.
2026-12-07 [code] mult-streak, mult-streak-edge: a cookie or answer the game cannot use is the visitor's mistake, not a 500; only body errors get a 4xx; a 500 sets no cookie; the log says where.
2026-12-07 [code] backend-hub: the process handler's log line says where a rejection was thrown (path:line:col), as the mount guard does, also for Node's own errors.
2026-12-07 [code] tagging-doctor-worker: a job file that cannot be removed is retried at each expiry and holds up neither later jobs nor the queue; a path that is not a URL answers 404.
2026-12-07 [code] heard-as-check-worker: a failed clean-up closes the runner; a memory sample or kill that throws is tried again; a log line cannot keep the lock; a non-URL path answers 404.
2026-12-07 [code] mult-streak, mult-streak-edge: a request no longer waits for its idle emails, whose failure cannot reach it, and two sweeps at once send one email for one player.
2026-12-07 [code] mult-streak, mult-streak-edge: the per-player idle email is a digest, at most one every 15 minutes, of players who answered and then stopped; only the background sweep sends.
2026-12-07 [code] mult-streak, mult-streak-edge: a digest keeps a player who played again while it was sent, is written to the file at once, and the start counts as one; bad compression is a 400.
2026-12-07 [code] mult-streak, mult-streak-edge: over the store's cap the visitors who never answered go before the players, and players past the day are not loaded from the file.
2026-12-07 [code] tagging-doctor-worker, heard-as-check-worker: the logger cannot throw, so no log line can keep the hub's lock or leave a job running or unforgotten.
2026-12-07 [code] mult-streak-edge: on Netlify, answers go to Netlify Blobs (one key each) and a scheduled function sends the same digest every 15 minutes; two runs at once send one.
2026-12-07 [code] mult-streak-edge: the Netlify digest counts in quarter hours, deletes to a deadline so it keeps up under load, ends inside 30 s; a failing store pauses answers a minute.
2026-12-08 [code] bot-ladder: milestone 5: ladder, bot and match pages, entries, class ladders, agent track, admin panel, privacy note; migrations 0002 (moderation locks) and 0003 (match list).
2026-12-08 [code] bot-ladder day 8: m5 built, three reviews, AC-72 escalated to PManager; fix approved and accepted on its branch; release waits on the owner.
2026-12-08 [code] platform: check-schema counts column-level grants (has_any_column_privilege): the stranger check counts such tables and an anon column grant fails it; DELETE stays table-level.
2026-12-08 [code] bot-ladder day 8 (continued): m5 released and live-accepted; m6a (viewer keys, README, /docs) approved and accepted, release waits a day.
2026-12-09 [code] bot-ladder M7 (finish): CR-29's recursion words (src/core/sandbox.ts's catch only, [skip render]), the m6b minors, the mirror files, the catalog row and the PROJECTS.md write-up.
2026-12-09 [code] bot-ladder day 10: AC-102, five sample bots (page code only) in a Samples list on the home page and on /docs, with tests.
2026-12-10 [code] platform: the four one-off SQL files of UpvoteMe's schema move (precheck, migrate, cleanup, rollback) leave platform/supabase/ops/upvoteme-schema-move/, so the admin sql command can no longer run them from main (TR-UV-3; rollback.sql would now take the site down); postcheck.sql stays, read-only; the originals stay in pisanuw/upvote.
2026-12-10 [code] platform: footer audit marks apps still on the old studio.hintwise.org link (oldLink, a count); Redirect rule drops its apex-to-studio option; guide: favicon encoding.
2026-12-10 [code] platform: the email footer's More apps link goes to hintwise.org (was studio.hintwise.org, which 301s there); reaches people at each email function's next deploy.
2026-12-11 [code] bot-ladder: your own bot's page has a real Rename; the admin action reads "Remove name (admin)" and asks in the page, not with confirm(), on the bot page and in the admin panel.
2026-12-11 [code] brick-by-constraint day 1: milestone 1, the vertical slice (samples or layer text to bricks, layer view, parts list and CSV, LDraw export, sign-in, the whole schema app_brick_by_constraint in migration 0001); spec approved in round 3, Reviewer APPROVE at 3f77667 (round without the top tier), Manager ACCEPT; first deploy waits for PManager's release (PR #78).
2026-12-11 [code] brick-by-constraint day 2: milestone 2, bring your own shape (.vox files, a picture as a heightmap, the draw editor, Undo and Redo, the draft kept in the browser, one limits sentence, the isometric view with four turns); picking a sample now makes its bricks and brings the result into view (the owner's report, CR-2).
2026-12-11 [code] brick-by-constraint day 3: milestone 3, does it hold together (connections and pieces, grounded, hung, floating and weak bricks, the verdict and summary card, flags in both views, Add supports, build steps and the Steps tab with print, LDraw in build order with 0 STEP; outlines and studs readable on every brick colour, CR-3); review rounds 1 to 3 CHANGES, the last on the 3D weak-join dot at phone size (R3.3-1), escalated to PManager (PR #80).
2026-12-11 [code] brick-by-constraint day 4: milestone 3's fix after the ruling (the 3D view's weak-join dot has a pixel floor and is painted after every face, so it shows on a 375 px phone; side-dot tests); review fix check APPROVE, acceptance re-check ACCEPT
2026-12-12 [code] brick-by-constraint day 4 (continued): milestone 4, a better layout (a seeded search for fewer pieces, hung bricks and stacked seams, run in a Web Worker with progress and Cancel, before and after numbers with Undo, the stacked-seam overlay) and the turning 3D view (the owner's CR-1); review r1 CHANGES, r2 APPROVE; acceptance ACCEPT
2026-12-12 [code] brick-by-constraint day 5: milestone 5a (milestone 5 split, D-68), Save, My models (open, rename, delete, share), export and delete my data, drafts per person, a change of person that closes the last person's work; the AC-49 Cancel step held open so it cannot race on CI; review r1 CHANGES, r2 APPROVE; acceptance ACCEPT
2026-12-12 [code] brick-by-constraint day 5: milestone 5b, the shared page (link only, read without an account; untrusted payloads refused), I built this and the events with no share code in any request, the admin page (people, shares, stop sharing, allow again), About with what is stored and the one disclaimer line; m5a's carried findings closed; review r1 APPROVE; acceptance ACCEPT
2026-12-12 [code] brick-by-constraint day 6: milestone 6, polish: README for hobby builders, phone layout at 375 px, keyboard and screen-reader pass, axe in both themes, speed checks, honest states, About from the sources, public source maps off, every carried finding closed, the mirror's CI that runs in the app folder alone, and the launch files (LICENSE, mirror CI, catalog row, PROJECTS.md write-up, public notes, demo and screenshots); review r1 CHANGES, r2 APPROVE, two fix checks APPROVE; acceptance ACCEPT
2026-12-12 [code] brick-by-constraint day 7: launch day, no app change: Manager's live acceptance of milestone 6 (no live failure: the live bundle matches 5429f41, Lighthouse mobile 99 to 100, accessibility-lens 100, axe in both themes, the signed-out walk 30 of 30); implemented.json, the Studio entry and image prepared for the launch; the portfolio entry drafted
2026-12-12 [code] brick-by-constraint day 7: milestone 7, the owner's layout (CR-4 and CR-5): the turning 3D view moves out of the "3D" tab to the top of the results, above the summary card, on every tab (in the first screen after a pick at 1280 x 800 and 375 x 812, its chunk loaded with the bricks while its box keeps its height); "Start from" becomes one pull-down (a disclosure button that names the chosen sample, Escape closes it); screenshots and demo GIF retaken; review r1 APPROVE with five minors (R7.1-1 to R7.1-5), all fixed before the release (the canvas keeps its size when only the window height changes, the focus follows a replaced view, a failed chunk keeps the box, a drop closes the list, leftovers)
2026-12-12 [code] term-puzzle-season day 1: spec approved in two rounds (59 criteria); milestone 1, one puzzle and one group: platform sign-in, schema app_term_puzzle_season (0001, row level security, the assign race on Postgres 17.6 in CI), the original puzzle p01 with per-player inputs checked by salted hashes, make a group, join by code and nickname, check an answer, the group's players, the theme switch; review r2 APPROVE at 923cef4, acceptance REJECT (AC-6, AC-8), Unicode name and nickname rules in 757e531, fix check APPROVE, re-check ACCEPT WITH CHANGE REQUESTS (CR-1, wording); pull request #86, waiting for PManager's release
2026-12-13 [code] term-puzzle-season day 2: milestone 2, seasons on the organiser's calendar (AC-20 to AC-28, AC-60 from CR-2): buildSchedule with daylight saving rules, the season setup page (cadence, first opening in the group's zone, window, library puzzles p01 to p03, AI-use policy, show times, retention), inputs for every puzzle, the season page, the stage-2 reveal, the closed and not-yet-open pages decided by the database's clock, another season, zone names under their current IANA names; m1 live acceptance PASS; three review rounds (CHANGES at d536c31, 9cca71d, cae15c1), acceptance REJECT (AC-23, AC-25) then ACCEPT at 9cca71d and cae15c1; round 3's major R2.3-1 escalated to PManager; pull request #88
2026-12-14 [code] term-puzzle-season day 3: milestone 2's fix after PManager's ruling for Reviewer: a failed schedule save carries an "unfinished" mark, so the next save writes every time from buildSchedule (R2.3-1, D-50); typing during a save or a reload is kept, and the row actions read the database again after a failed reload (R2.3-3); main merged in (72e5558); fix check APPROVE at 335f7e2 (top tier), Manager ACCEPT at 335f7e2; three minors carried to m3; pull request #88, waiting for PManager's release
2026-12-14 [code] platform: the deploy runner writes robots.txt and sitemap.xml (scripts/site-sitemap.mjs) for each Netlify app's served address, https://<app>.hintwise.org, where the app ships none: the root plus top-level .html pages, 404.html and noindex pages skipped; sitemap: false in target.yml opts out; no app has a forced catch-all that would shadow them; each app picks it up at its next deploy
2026-12-15 [code] term-puzzle-season day 4: milestone 3, streak board, share link, my data, admin (AC-29 to AC-39): the board by days solved and streaks (SQL and a TypeScript reference that agree), the read-only share link and New link, CSV download, remove a player, leave a group and New code, export and delete my data, the daily retention purge (a Netlify scheduled function, also after sign-in), the admin panel, the three events; migration 0002 (functions only) with an upload budget; three review rounds, Reviewer APPROVE and Manager ACCEPT at 2b3cbba.
2026-12-16 [code] platform: AI for Professors (pisan-labs/ai-for-professors) as an external sign-in app; its gallery migration copied byte for byte into ai-for-professors/supabase/migrations/ (0001_gallery.sql, sha256 0eb9fb4e...); its HintWise-key caps in platform/supabase/ops/ai-for-professors-llm-caps.sql (owner's question 24).
2026-12-16 [code] ai-for-professors: 0002_service_role_usage.sql copied byte for byte (sha256 9f25a274...); its HintWise-key caps doubled to 20 calls a person a day and 60 a week (owner, 16 Dec).
2026-12-16 [code] term-puzzle-season day 5: milestone 4, the library (AC-40 to AC-44): puzzles p04 to p06 with a second solver for each of the six, the picker by level with Try it, Move up, Move down and Remove; Vault Clock at 10^15 ticks (CR-5); m3 live acceptance; Reviewer APPROVE at 5aa0bca, Manager ACCEPT
2026-12-17 [code] platform: llm_apps.app_key_only (shared/0018): the gateway refuses with 403 app any call for an app-key-only app without the app's own key, check included (TR-lmct-1; owner, 14 Dec "14dec06:46 yes all"); anon-setup --app-key-only; ops/letmeclaudethat-app-key-only.sql to turn it on for Let Me Claude That (branch fix/platform-gateway-app-only).

2026-12-17 [doc] README lists the 77 live apps hintwise.org shows (was headed 61 with 71 rows): adds Chess TD, Summit Navigator, Digital Student Assistant, Tetromino Arcade, MyChessMaster, Photo to PGN; scripts/readme-app-count.test.mjs (CI) keeps heading and rows equal
2026-12-17 [code] term-puzzle-season day 6: milestone 5, my own puzzles (AC-45 to AC-49): an organiser uploads a CSV of input and answer pairs (UTF-8 with commas; legacy-encoded and semicolon files refused with a sentence, CR-6), answers hashed in the page, inputs handed out without repeats, Add more pairs, Preview as a player; m4 live acceptance; Reviewer APPROVE at d565666 (round 1 CHANGES, finished without the top tier after its limit), Manager ACCEPT.

2026-12-18 [decision] BUILD_ROUTINE.md: a project takes three build days, was up to seven (owner: "shorten the development time down to 3 days"); fun projects first (hintwise-workflow roles/picker)
2026-12-18 [decision] BUILD_ROUTINE.md: projects start one after another; about three build days, more or less as needed (owner)
2026-12-18 [code] term-puzzle-season day 7: milestone 6, polish (AC-50 to AC-57): README for the instructor, the privacy page, 375 px and keyboard and screen-reader checks, every screen's states from one file, Lighthouse and axe in both themes, the full walkthrough, the lookalike, host and Google-button checks; the m5 findings carried (R5.1-10, R5.2-1 to R5.2-5); milestone 7's finish files (catalog row, PROJECTS.md, mirror files, LICENSE, CI, screenshots, demo GIF).
2026-12-20 [code] term-puzzle-season: an introduction on the signed-out home for a new visitor (owner): who it is for, a season in four steps, the six puzzles by level, own puzzles, limits.
2026-12-20 [code] term-puzzle-season: an About page (#/about) with the full introduction, linked below every page; the signed-out home keeps a short one (owner: about page for every app).
2026-12-20 [code] About pages, batch c: introduction and about.html for elevator-algorithm-lab, poincare-paint, type-witness, emoji-lingua, mult-streak-edge (owner); not deployed.
2026-12-20 [code] summit-navigator, shortcut-sprint, tiny-brains-league, gpu-parallel-puzzler, bombe-bench: a short introduction on the main page and a detailed About page (about.html) for each (owner, "All 16 apps should have a detailed about page and a shorter introduction on the main page"); Summit Navigator says its event ended on 2 Sep 2026; Bombe Bench's footer panel moves to its About page.
2026-12-20 [code] about pages, batch b (owner: "All 16 apps should have a detailed about page and a shorter introduction on the main page"): an introduction on the main page and an About page at #about for four-ghosts, leap-second-lab, heap-arena-replay (its About tab becomes the page), diagram-layout-engine (tagline in plain words, shown on phones) and heard-as-check
2026-12-20 [doc] Let Me Claude That (pisan-labs/let-me-claude-that-for-you) launched: catalog row in Games and toys, PROJECTS.md write-up with the disclaimer, heading 79 apps (owner, "lmct 1").
2026-12-20 [code] share-a-deck day 1: spec approved (89 criteria, 7 milestones); milestone 1, the vertical slice and first deploy (AC-1 to AC-20): ten starter decks, a button round with countdown, pause and results, sign-in and the theme switch, migration 0001 with the whole schema and the kid-safe check in the browser and the database (CR-1 and CR-2 narrowed and widened the word list), the CI job and the app-hosts label; PR #111
2026-12-21 [doc] term-puzzle-season: the privacy page, README and PROJECTS.md say what the code does (top-tier recheck TR-tps-11 to 13): player data is deleted by group, after the last puzzle of any of its seasons; the shared board and what admins see; what the export holds (no own-puzzle input text, wrong answers as a count); not deployed.
2026-12-21 [code] share-a-deck day 2: milestone 2 (AC-21 to AC-33), tilt with its permission flow and the word turned upright, round options, sound, vibration, wake lock, live announcements, four card themes, reduced motion, and 1 to 6 teams with a play-off; a failed sign-in now returns home (TR-sad-5); review r1 CHANGES (R2.1-1 tilt armed after Resume) fixed, r2 APPROVE at 4f9f62e; CR-3 (landscape round) added to M6 as AC-90.
2026-12-22 [code] platform: delete-account asks every outside app (platform/src/account/outside-apps.ts; first Autocomplete Mess, POST /api/forget with the person's session) to forget the person before it deletes anything, and deletes nothing unless all answer done or nothing stored (owner, "Do the full fix afterwards"); the success messages name what is not reached yet (UpvoteMe, PasteMD, YPai), in the function and the template; not redeployed (needs the owner's yes).
2026-12-22 [code] platform: delete-account review round 1 (PD.1, PD.2, PD.4 to PD.8): an outside app's failure now says "your account was not deleted" ("try again later" after a 429); the template's description says before deleting what is not reached and to delete it there first; a forget address needs a label on the sign-in allow-list; the rule for NOT_REACHED_APPS is written down and adds Chess TD and MeetMe; the contract says an app never logs, stores or forwards the token.
2026-12-22 [code] platform: delete-account diff check DC.1: an outside app's failure now reads "We could not confirm that your data in <app> was removed, so your account was not deleted." (a late or lost answer may follow a removal).
2026-12-22 [code] share-a-deck day 3: milestone 3 (AC-34 to AC-45), three more ways to play every deck: the classroom screen (one big word, timer bar, keys and a presentation remote, Back, hide word, clue, auto-advance, full screen, teams), the imposter word game on one phone (pass round with the word hidden until shown, 15-second auto-hide, discussion timer, reveal), and the print sheet (12 cards a page on A4 or Letter, cut lines, clues, word list); R2.2-1 (name box at its limit) and S3-4's classroom keys taken; no migration.
2026-12-23 [code] share-a-deck day 4: milestone 4 (AC-46 to AC-57), "Make a deck": a pasted or typed word list (bullets, numbers, repeats, the 200 limit), the editor (add, edit in place, remove, Undo for 10 removals, kid-safe marks with their category, "Remove not kid-safe cards"), a deck from a topic with the person's own key or through the LLM gateway (check mode and the allowance line, every 429 and the not-switched-on 403 in words, Cancel, a 60-second limit), the unsaved deck kept in the tab and played from #/draft; the gateway row as an ops file (platform/supabase/ops/share-a-deck-llm-app.sql, run after the release); R2.1-7, TR-sad-1 and S3-4's editor part taken; no migration.
2026-12-24 [code] share-a-deck day 5: milestone 5a (AC-58 to AC-62, AC-70; M5 split into 5a and 5b, no criterion moved), keeping decks: the adult confirmation once before the first save or share, Save and Share in the editor, a saved deck's editor with "Changes show on your link right away" and the database's refusals named field by field, "My decks" (Play, Edit, Duplicate, Share or Stop sharing, Delete deck, the hidden reasons), a signed-out Save completed after sign-in (also through Google and a reload at /?code=), the clean-up at a change of person, and "My data" (download, delete all, Delete my account); the shared page, reports and the admin page are 5b's; no migration.
2026-12-25 [code] share-a-deck day 6: milestone 5b (AC-63 to AC-69, AC-71 to AC-75), sharing and the admin: the shared page at #/d/<code> from one shared_deck call on a client that carries no person, every mode from it without signing in, plays counted per round start, "Report this deck" with a device id made at the first report, hidden and missing links in words, the fixture decks in the build without env, "Make my own copy" (also after signing in, through Google's return), the admin panel (summary, people, reports with every action asked first, blocked terms; a block and a term repeated for a share under way), text never as markup, and the events; TR-sad-1, TR-sad-2, TR-sad-4 (shared page) and RC-2 taken, with a minimal _headers; no migration, deploy/target.yml unchanged (released with 5a).
2026-12-25 [code] share-a-deck day 6: milestone 5b round 1 fixes (Reviewer CHANGES, Manager REJECT at 0e61ca1): with a Save and a Make my own copy both waiting at a sign-in, the Save completes and the copy is said not made with a link back to its deck (both orders, emailed code and Google); a waiting copy ends with its sign-in; a change of person leaves a shared deck's rounds and report form alone; the admin panel says an action is done apart from whether its lists could be read again; README and help sentences; the 5a/5b release comment in deploy/target.yml; the admin table's scroll box reachable by keyboard; no migration.
2026-12-25 [code] share-a-deck day 6: milestone 5b fix after round 2's APPROVE: the "copy not made" sentence says it was not made because a Save was waiting too, true whatever the Save does (R5b.2-1, M5b-D3); a Save waiting at a sign-in on a deck's page (starter or shared) completes there too, rounds keep going (R5b.2-4); two tests for untested guards (R5b.2-5); no migration, deploy/target.yml untouched.
2026-12-26 [decision] Full speed on builds (owner, 26 Dec): no day limit, parallel projects, restart at usage-limit resets; BUILD_ROUTINE.md note, details in hintwise-workflow build-day.md
2026-12-26 [code] two-losing-games day 1: milestone 1 (AC-1 to AC-12, AC-26, AC-27, AC-40, AC-42), "The surprise, live": games A and B each sink, any pattern of A and B up to 20 letters runs as 1,000 seeded players with its exact drift beside it, the "Why does that work?" reveal after a climb, light and dark theme; the whole schema app_two_losing_games in one migration (per-person 500 limit, lock first); first deploy files (target.yml, app-hosts, CI job, README row)
2026-12-26 [code] two-losing-games day 1: milestone 2 (AC-16, AC-19 to AC-24, AC-41, AC-53, AC-54), "Goals": six goals with hints, "Patterns you tried" kept on the device (Remove sticks across tabs, reloads, Back and session restore), a pattern opened from its address, the About page with its privacy text, and the "Why does that work?" button under a climbing result (CR-1); stacked on milestone 1
2026-12-26 [code] sorting-network-golf day 1: milestone 1 (AC-1 to AC-17), "Play the seven holes": holes of 2 to 8 wires with proven pars, comparators by mouse, touch or keyboard, the failing count and one traced failing input, the solved state against par, light and dark, phone layout; first-deploy files (PR #124)
2026-12-26 [code] sorting-network-golf day 1: milestone 2 (AC-18 to AC-22), "Why green means proven": the movement, real numbers through a solved hole, the proof sentences, "How it works", the screen-reader live region; m1 review findings fixed; CR-2, a first visit opens the four-wire hole (PR #129, stacked on #124)
2026-12-26 [code] share-a-deck day 7: milestone 6, polish (AC-76 to AC-87, AC-90, CR-3): the findings carried to it (S3-5, R2.2-2, R3.2-3, R3.2-4, R4.F1-1, R5b.2-2, R5b.2-3, R5b.F1-1, R5b.F1-2); the classroom screen, imposter, print and admin as chunks of their own; the full content security policy in public/_headers, built from the files it allows and checked in a browser with the deploy's footer and analytics; #/privacy and a README for teachers and parents; the round on a phone turned to landscape; 44 px targets and 16 px text at 375 and 320 px; axe in both themes and by keyboard alone; Share and Report ask in labelled dialogs; the empty, loading and error states with "Try again"; the walkthrough under the policy; Lighthouse's mobile preset; the tests that read the monorepo's files skip in the mirror (R1.1-4); no migration, deploy/target.yml unchanged.
2026-12-26 [docs] share-a-deck day 7: milestone 7's finish files (AC-88, AC-89): a row in the README's "Games and toys" (80 apps), the PROJECTS.md write-up, LICENSE and the mirror's CI workflow, the mirrors.txt line and the Pisan Labs row, the draft publicNotes in share-a-deck/docs/, four screenshots and a demo animation taken from the built app; the launch steps are PManager's.
2026-12-26 [code] share-a-deck day 7: milestone 6 fix after round 1's APPROVE (R6.1-1 to R6.1-4): a numbered or bulleted sheet's blank card cell is an empty card, its clue no card (a blank column is an empty card where the sheet rows hold their cards); a report that could not be sent, or was written and cancelled, keeps the shared page at a sign-in with a Save waiting; the README says signing in makes decks from a topic (the allowance is on); tests for the X7 guard and five surviving mutants; no migration.
2026-12-26 [code] share-a-deck day 7: Manager's m6 observations taken (T0): the classroom screen's counters, team, clue and key hints at least 16 px on a phone; "Try again" after a mode's chunk failed asks for it again and, when it fails again online (a tab opened before a later deploy), loads the page again; a Share pressed signed out says it asks whether to share after the sign-in, not that it saves; "Forget my key" asks first in a dialog; no migration.
2026-12-26 [code] share-a-deck day 7: milestone 6 second fix after APPROVE (R6.F1-1, R6.F1-2, Manager's note on D-157): "Try again" after a mode chunk failed draws the screen again ("Opening the deck..." while it waits) and an answer that comes after the person moved on is dropped, the reload only for the screen still drawn; tests for a numbered line without a clue and for a report's reason or note alone; a Save kept waiting by a report on a shared page says so there, with a link to finish it; no migration.
2026-12-26 [code] nobody-said-that day 1: spec approved (r3); milestone 1 "The first lie" (AC-1 to AC-13): the tiny word-counting AI and the fewest-lines solver in the browser, cases 01, 07 and 13 with no account, light and dark, schema app_nobody_said_that (0001), deploy/target.yml, app-hosts, CI job; review APPROVE r2 at fa82143 (PR #127)
2026-12-26 [code] sorting-network-golf: milestone 3 (AC-23 to AC-28), "Scorecard and idle comparators": best scores kept, Remove any comparator, idle ones shown, reset (PR #134, stacked on #129)
2026-12-26 [code] worst-case-workshop day 1: milestone 1 (AC-1 to AC-9, AC-11 to AC-17), the workshop: 20 cards swapped by drag, press or keyboard, the comparison count of median-of-three quicksort with a stable partition (sorted 68, par 118, the adversary; the maximum 127 proved for every size to 1,000), Sorted, Reversed, Shuffle and Undo, the best kept per device across tabs, the theme switch, About with what is stored; the first deploy files (target.yml, 0001_init.sql in app_worst_case_workshop with the whole schema, app-hosts, the CI job).
2026-12-26 [code] worst-case-workshop day 1: milestone 2 (AC-18 to AC-23), improve on purpose and send it: the "Where the comparisons go" panel (every call of the sort, nested, with its pivot and cost), the rungs from "Better than an average shuffle" to par 118 and the maximum 127, Copy link (#/c/ with the 20 numbers; refused clipboards show the link) and opening a link without touching the best, About "How it counts" with McIlroy cited and a spoiler for 127; R1.2-1 and R1.2-2 fixed; no migration.
2026-12-27 [code] two-losing-games day 1 (continued): milestone 3 (AC-13, AC-14, AC-15, AC-17, AC-18), "The dial and the luck": the step-by-step player with the mod-3 dial and its counts, the player who sees the dial (+314.5) as a line on the chart, "New luck" with the seed in the address, and five single players on request; stacked on milestone 2
2026-12-27 [doc] Frank Verdict (pisan-labs/frank-verdict, live 27 Dec) added to the catalog, 80 apps, and to the footer audit's own-repository list (owner's request in his Duet session)
2026-12-27 [code] tangle-to-untie milestone 1: Goeritz's 11-crossing unknot untied by lit Reidemeister moves and twists (plane only), with undo, Start again, the crossing-count chart, the winning panel, Copy link and replay links; a grid layout ported from the reference, both themes; the first deploy's schema app_tangle_to_untie (solves, row level security; no sign-in control until milestone 4); M1-D1 (first tap after a move lost) fixed.
2026-12-27 [code] tangle-to-untie milestone 2: play it anywhere: a phone layout with the picker as a bottom sheet, the whole puzzle by keyboard (strand numbers and buttons) and a screen reader's live status, a 300 ms cross-fade and the move's outline, the game kept in the browser across a reload, and the failed-drawing box with a static first drawing for browsers without JavaScript; no migration.
2026-12-27 [code] two-losing-games day 1 (continued): milestone 4 (AC-25, AC-28 to AC-35, AC-52, AC-59), "Sign in and your data": HintWise sign-in (Google and email code) in the top bar, the patterns tried on the device join the account at sign-in (up to 500), saved and removed in the account, nothing of one person kept or shown for the next, My data (download, delete my data, clear the device), the admin page, About with the signed-in privacy rows; stacked on milestone 3
2026-12-27 [code] two-losing-games day 1 (continued): milestone 5 (AC-36 to AC-39, AC-55 to AC-58), "Send it on": copy a link to a pattern or a challenge that names the best drift without the answer, a link preview with its image, the game's four events with no pattern, seed or email; the page asks before adding this browser's patterns to an account, and a yes counts only for the person who gave it; stacked on milestone 4
2026-12-27 [code] nobody-said-that day 2: milestone 2 "Look inside" (AC-14 to AC-18, AC-46, AC-47): press a word to see what the AI counted, tries and "Perfect.", the receipt of which line each word came from, a longer memory, keyboard and screen-reader play, the phone view after Retrain, Back and Forward at the top, two columns from 960 px; review APPROVE r2 and fix1 at fed4843, accepted (PR #132, stacked on #127)
2026-12-27 [code] nobody-said-that day 2: milestone 3 "The case book" (AC-19 to AC-23, AC-48 to AC-50): 24 cases about everyday facts in four chapters, the case list, progress kept in the browser, Send to a friend; the screen-reader and big-notebook fixes; deploy/target.yml names milestones 2 and 3; review APPROVE r2 at 8385be5, accepted (PR #145, stacked on #132)
2026-12-27 [code] nobody-said-that day 2: milestone 4 "Make your own" (AC-24 to AC-31, AC-51): write true lines, see what the tiny AI says that nobody said, send it as a link a friend can solve (the notebook travels only after the #; nothing stored on the server); "Copied" kept in view; review APPROVE r1 at a6c0fb9, accepted (PR #150, stacked on #145)
2026-12-27 [code] sorting-network-golf: milestone 4 (AC-29 to AC-33), "Challenge a friend": a card link the app re-checks, "Their card", copy by hand, four game events (PR #144, stacked on #134)
2026-12-27 [code] worst-case-workshop: milestone 3 (AC-24 to AC-27), the adversary: #/adversary replays McIlroy's adversary one comparison at a time (Next comparison, Play at 4 a second, Skip to the end, Start again; reduced motion honoured), ends on the arrangement it wrote (118) with the never-given place marked, and "Use these cards" loads it into the workshop, where one swap can beat it; R2.1-1, R2.1-2 and R2.1-4 fixed; no migration.
2026-12-27 [code] worst-case-workshop: milestone 4 (AC-28, AC-29), 1,000 cards: #/scale, a Size slider from 20 to 1,000 cards with sorted, average, adversary and maximum counts and the adversary-to-sorted ratio (1.7 times at 20, 28.0 at 1,000), a log chart of the four over six sizes with a table for screen readers and print, and a dot plot of the adversary's arrangement with its description; R3.1-1 and R3.1-3 fixed; no migration.
2026-12-27 [code] worst-case-workshop: milestone 5 (AC-10, AC-30 to AC-34), keep them: optional sign-in (Google and emailed code, light and dark buttons), arrangements saved in this browser or to the account (50 each), copying browser saves to the account, the JSON download, "Delete all my data", and an admin page gated by the server; each person's Data API calls bound to that person's token, so a change of person in another tab sends nothing on the old person's behalf (R5.1-1); CR-1's privacy sentence; no migration.
2026-12-27 [code] worst-case-workshop: milestone 6 (AC-35 to AC-42), polish and finish: every state in one file, axe with no serious issue on every screen in both themes, 44 px controls at 375 px (the account deletion form included), Lighthouse mobile 100, keyboard-only main flow, five analytics events with no property, the README for a player or teacher, CR-2's privacy words, demo.gif, and the launch files (LICENSE, the mirror CI, mirrors.txt, pisan-labs-repos.csv, the catalog row, PROJECTS.md); no migration.
2026-12-27 [code] line-break day 1: milestone 1a (AC-1 to AC-14, AC-21 to AC-38): World 1's eight monospace levels with no sign-up, per-line costs, the optimal reveal, the whole schema app_line_break (0001, with row and byte ceilings), the api function's health route, the deploy files; first deploy; PR #128
2026-12-28 [code] tangle-to-untie milestone 3 fix (R3.1-1, option 1): Back or Forward from the page cache removes a finished warm-up; a failed drawing moves the focus to Undo (R3.3-1)
2026-12-28 [code] tangle-to-untie milestone 4 round 1: an offline renewal is a failure with Try again; what sign-in keeps (AC-50); panels inside phones (AC-51); R4.1-3 to R4.1-5
2026-12-28 [code] tangle-to-untie milestone 5: Lighthouse and accessibility-lens checks, social preview, README for players, CR-4 wording, R4.2-1, R4.2-2, focus in view; finish files and catalog row
2026-12-28 [code] tangle-to-untie milestone 5 fix: replay links opened fresh now counted (L-1); README delete wording (L-2); admin Sign out; win focus in view; HINT_T 1322; chrome-launcher declared
2026-12-28 [code] two-losing-games day 1 (continued): milestone 6 (AC-43 to AC-51), "Polish and finish": phone, keyboard and screen-reader pass with axe on every route and state, a shared pattern link that arrives drawn and never jumps, every control at least 44 px, load speed checked with Lighthouse, the README for players and teachers, the PROJECTS.md write-up, a first-visit walkthrough, and the mirror files for the pisan-labs copy; stacked on milestone 5
2026-12-28 [code] share-a-deck: fix after the top-tier recheck, part 1: src/lib/account.ts is the template's again (deletion names the five apps it does not reach, and the function's own message is shown); the privacy page and the README say the same; the Share dialog, the privacy page and the README say a copy made with Make my own copy stays after Stop sharing or a deletion; no migration.
2026-12-28 [code] share-a-deck: fix after the top-tier recheck, part 2: the test that catches a waiting-Save sentence with nothing waiting (R6.F2-1); a Share kept waiting by a report on a shared page says it is not shared yet, with "Open my deck to share it" (Manager's note on D-163); no migration.
2026-12-28 [code] nobody-said-that day 3: milestone 5 "Sign in, keep my progress, and the admin panel" (AC-32 to AC-37, AC-52 to AC-54): sign in with Google or an emailed code through the shared sign-in, solved cases kept in the account (guest cases join only after a yes), #/data to download or delete what is kept, #/admin for admins, each account request carrying its own person's token (two tabs); review r3 CHANGES, ruling (PManager), fix APPROVE on the top tier at 5e7c001, accepted (PR #156, stacked on #150)
2026-12-28 [code] sorting-network-golf: milestone 5 (AC-34 to AC-40), "Polish and finish": keyboard, phone, axe at 320 px (CR-5), speed; README and launch files (PR #151, stacked on #144)
2026-12-29 [code] share-a-deck: fix of the top-tier two-tab probe (RTT-1 to RTT-3): each account request carries the token of the person it is for (the stored session's when it is theirs, else the one the last sign-in event carried), and a request for anybody but the person the page was last told of is not sent; the gateway's calls carry the shown person's token; a Delete deck the database did not do says so; no migration.
2026-12-29 [code] share-a-deck: fix 5 after the two-tab diff check (R6.F4-1 to R6.F4-3): with no session in storage a request waits up to 3 s for the storage to show the person's session and is otherwise not sent, so a session that "Sign out" removed is never used again (Nobody Said That's D-102); a deck deleted in another tab leaves My decks when Delete deck finds it gone; the Reviewer's tests for four surviving mutants; the two-tab stand-in step leaves the template's ensure_profile out of its token check; no migration.
2026-12-29 [code] nobody-said-that day 4: milestone 6 "Polish and finish" (AC-38 to AC-45, AC-55 to AC-58): #how explains the counting rule with the privacy sentences P-1 to P-7 (CR-13), cookieless events that carry the case and never a line (kept until the analytics script loads), axe and Lighthouse checks, every account state in plain words, the "Delete my account" notice until the platform redeploy, sign-in panels at 320 px, a failed merge said out loud, finish files (LICENSE, mirror CI, catalog row, PROJECTS.md); review r3 APPROVE at f47d897, accepted (PR #159, stacked on #156)
2026-12-30 [code] ci: the five Postgres jobs install postgresql-17 from apt.postgresql.org (.github/actions/postgres); ECR Public refused the anonymous image pulls ("Data limit exceeded").
2026-12-30 [code] line-break hotfix (AC-36 live): an event asked for before the deploy's tracker exists (a level opened as the first page, since /hw-events.js runs after the app's module script) waits for it, at DOMContentLoaded or load, at most 16, and is marked as sent only when a tracker takes it; nothing is marked or kept when no tracker comes (D-194).

2026-12-31 [code] will-it-stop: milestone 7, launch text (#171): the privacy note names the sign-in's own browser data, an About page, a link preview

2026-12-31 [code] worst-case-workshop: launch text (#170): what the sign-in keeps in the browser, who the app is for, a link preview

2026-12-31 [code] two-losing-games: release l1 (#172): a pattern link opened fresh counts its run and its reveal; About names what the sign-in keeps

2026-12-31 [code] share-a-deck: fix L-2 (#173): every dialog fits the window and scrolls inside it, so "Send report" can be reached on laptops

2026-12-31 [code] nobody-said-that: "Delete my account" switched on (#177), after the platform's delete-account function was redeployed for the app

2026-12-31 [code] four flaky tests made steady: bot-ladder-worker AC-41, bot-ladder m3b-core, delivery-canary seal test, two-losing-games AC-47 Lighthouse (#178); test files only

2027-01-01 [code] worst-case-workshop: the Play test's clock starts at a fixed time; its pause at 2027-01-01 had passed and failed CI on every pull request (#186); test only

2026-12-31 [code] platform: the deploy runner adds nosniff, Referrer-Policy and X-Frame-Options to every Netlify app's _headers; an app's own file wins; target.yml key: headers. Nothing deployed

2026-12-31 [code] cron-cartographer: a comment after a plain cron never replaces it, and several plain crons are refused; live only after a deploy/target.yml change

2027-01-01 [code] link previews (og and twitter tags, og.png) for sorting-network-golf (#179), share-a-deck (#180) and nobody-said-that (#181, with the DELETE box kept inside the panel at 320 px)

2026-12-31 [code] platform: "Delete my account" names the person the panel shows (`expectedUserId`): the template sends nothing when the session getSession() answers with is someone else's, and delete-account refuses a token that is not that person's (409 `session-changed`); a request without the field is answered as before. Needs `deploy-function delete-account`, then the apps' copies of account.ts and auth.ts.
2026-12-31 [code] share-a-deck, term-puzzle-season: account.ts and auth.ts follow the platform template, so "Delete my account" only deletes the person the panel shows; share-a-deck's My data page passes that person's id too. Not deployed by this change (no target.yml changed).

2027-01-01 [plan] Made-Up Chat (made-up-chat), the owner's idea: a page that makes pictures of made-up chats; build started, no deploy approved

2027-01-01 [code] practice-desk: migration copy for app_practice_desk (weeks, certificates) and its label for the shared sign-in. Nothing applied or redeployed; the owner decides.
2027-01-01 [code] made-up-chat day 1: milestone 1 (choose a look, type both sides, save or share the picture; everything in the browser, nothing stored), spec approved in round 2, code review APPROVE in round 3 at 9283a30, Manager ACCEPT after the re-check of AC-1. Not deployed: the first deploy waits for the owner (T3).

2027-01-01 [doc] docs/design-guide.md: how a new app, or an older app with a new look, is designed (owner, "1jan18:48 yes all"); linked from docs/new-app-guide.md
2027-01-01 [code] movie-recommender day 1: milestone 1 built on build/movie-recommender (not deployed): migration 0001 (every table, the M1 functions, grants per role, the 10,000-mark cap under a lock), the /api function (health, titles) with made-up TMDB answers, pair up by invitation, tap and rate 1990s films and series, Both liked; tests in PGlite, on a real Postgres, under jsdom and in Playwright; target.yml with footer: false, the CI job, app-hosts and the TMDB_READ_TOKEN mapping
2027-01-02 [code] movie-recommender milestone 2 "Rate fast" on build/movie-recommender-m2 (not deployed): migration 0002 (the nine M2 functions, the other-rated queue order, a random partner key per membership, anon may run only purge_stale_titles), decades and a language filter on the grid, Your ratings, rating keys, "Put each other's titles first" with Keep to myself, Download and Delete my data, /api/details, and a daily scheduled purge of TMDB facts older than 180 days; twin tests for AC-14 and AC-34
2027-01-02 [code] movie-recommender milestone 3 "Bring in what we watched" on build/movie-recommender (not deployed): migration 0003 (import_marks, set_together, answer_together; next_to_rate, my_ratings, set_private replaced; no new table), POST /api/search (names in the body, at most 5 TMDB searches at once, nothing logged), the Netflix and Prime Video imports with a review before anything is saved, the queue ordered by episodes and votes, and "We watched this together" with its "Seen it?" question to the other. Every fixture invented.
2027-01-02 [code] movie-recommender milestone 4 "New for both" on build/movie-recommender-m4 (not deployed): migration 0004 (missing_details, my_seeds, new_for_both, test_suggestions for members; nine closed helpers; save_titles replaced; no new table), suggestions neither person has seen that both would probably like, scored by fixed counting rules in SQL (no model), each person's honest test against hidden ratings with "These are guesses" until it passes, TMDB details with time limits and a resumable import, and the plain disclosure the owner chose on the Accept screen, About and README. Every fixture invented.
2027-01-01 [code] made-up-chat run 2: milestone 2 (AI plays one part with the visitor's own key: three editable replies, the key kept in this browser until forgotten, a Content-Security-Policy built and tested; the fixes carried from milestone 1), code review APPROVE in round 3 at db404ae (strong tier; top-tier recheck owed), Manager ACCEPT WITH CHANGE REQUESTS; release waits for the owner (T3). Not deployed by this change.
