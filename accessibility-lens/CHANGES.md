# Changes

Append-only project journal. One line per entry: `YYYY-MM-DD [type] description`.
Types: decision, plan, doc, scope, code, note.

2026-05-21 decision Chose idea #2 "Code Blindfold" from ideas day 2026-05-12; implemented as "Accessibility Lens".
2026-05-21 decision Static-HTML fetch + jsdom instead of Playwright, for instant startup and serverless-friendly deploy.
2026-05-21 decision LLM is an optional enhancement behind AiProvider; app fully functional with no API key (HeuristicProvider).
2026-05-21 plan TypeScript monorepo (npm workspaces): server (engine + Express API) and client (React + Vite + Tailwind).
2026-05-21 code Built 11 deterministic WCAG rules, contrast math, and a screen-reader linearizer; all pure and unit-tested.
2026-05-21 code Added SSRF guard (assertSafeUrl) on the page fetcher; blocks loopback, link-local, metadata, private ranges.
2026-05-21 code React UI with four disability-profile simulations and per-issue fix cards; UI itself built to WCAG (focus rings, ARIA tabs, non-color cues).
2026-05-21 code 102 tests passing (server 88 at ~96% coverage, client 14 at ~96%); thresholds enforced in CI.
2026-05-21 doc Wrote README, ASSUMPTIONS, .env.example; added Dockerfile, render.yaml, and GitHub Actions CI.
2026-10-17 code Default model claude-sonnet-4-20250514 (retired 2026-06-15) replaced by claude-sonnet-5-5 at low effort, max_tokens 1024; refusals and truncated replies fall back to the rule-based fix. SDK 0.32 to 0.135.
2026-11-27 code Light and dark mode switch: the shared <hw-theme-toggle> (platform/src/theme, copied unchanged to client/src/lib/hw-theme.js, pinned by sha256) at the top right of the header, the head snippet in index.html, and a dark palette; the Tailwind colours are now CSS variables (src/index.css), so dark mode only changes their values. client 22 tests (8 new in test/theme.test.tsx, including WCAG AA contrast of every text colour in both themes).
2026-11-27 code Print uses the light set and hides the switch: both dark blocks are for screens only (the dark text on white paper was about 1.2:1); client 25 tests.
2026-12-10 code Rule accuracy (Keeper fix, bug reports of 2026-12-06): a link named by its image's alt text is no longer flagged as having no text; contrast uses 3:1 for large text when an inline px/pt font-size shows it; duplicate ids map to 4.1.2 or 1.3.1 when referenced and to a minor best practice otherwise, never to 4.1.1 (removed in WCAG 2.2, always satisfied for HTML in the current 2.1 text); the screen-reader view reads a paragraph's text and links in order instead of listing the links twice; README, hero and meta description say the low-vision and colour tabs are fixed demonstrations; favicon percent-encoded. server 130, client 26 tests.
2026-12-10 code Review round 1 of the rule-accuracy fix: hidden images and hidden text no longer name a link or button, and an image's aria-label, aria-labelledby or title does; contrast gives 3:1 only when inline styles fix the size of all the element's text, and a weight from the tag alone (headings, th, b, strong) counts as unknown; the duplicate-id message mentions a #id link that is on the page; a decorative image or hidden input no longer splits a paragraph; the tagline and tab heading no longer promise to show the page four ways. server 155, client 26 tests.
2026-12-10 code Review round 2 of the rule-accuracy fix: an image's title names a link only when the image has no alt; a descendant's text counts toward its parent's contrast check unless the rule checks that descendant itself; size, weight, colour and display are read from the declaration the browser uses (the last, an !important one first, comments skipped); a link whose image has alt text but is hidden says so. server 185, client 26 tests.
