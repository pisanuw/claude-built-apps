# Accessibility Lens

**Live:** [accessibility-lens.hintwise.org](https://accessibility-lens.hintwise.org) | TypeScript monorepo | 234 tests | MIT

![Scanning the W3C's deliberately inaccessible demo page gives a score of 0, then the profile tabs show that page as a screen reader's linear stream, and the low-vision and color-blindness demonstrations: blurred sample text and a deuteranopia filter on sample status colors](demo.gif)

**Check your page for four kinds of users.** Paste a public URL and Accessibility
Lens fetches the markup, runs a deterministic subset of WCAG 2.1 checks, and sorts
the issues by who they affect: users with **low vision**, **color blindness**,
**keyboard-only navigation**, and **screen readers**, with a concrete suggested fix
for every issue. The **screen reader** tab shows your page as the stream of roles
and text a screen reader announces, and the **keyboard** tab lists your page's
focus-order problems. The **low-vision** and **color-blindness** tabs do not show
your page: they are demonstrations on fixed sample text and status colors (blur and
zoom, and three color-blindness filters), next to the issues the scan found for
those groups.

Most accessibility checkers hand you a wall of WCAG codes. This one is built as a
teaching tool: it tries to make the failures *visceral*. The signature feature is a
screen-reader view that strips away all layout and shows the page as the linear
stream of roles and text a blind user hears.

> Built as a capstone from the `daily-project-ideas` prompt for 2026-05-12
> ("Code Blindfold"). See [`ASSUMPTIONS.md`](./ASSUMPTIONS.md) for the full set of
> design decisions and known limitations.

## What it checks

Eleven high-signal rules, each mapped to the disability profiles it affects:

| Rule | WCAG | Affects |
| --- | --- | --- |
| Image missing alt text | 1.1.1 | screen reader, low vision |
| Page language not declared | 3.1.1 | screen reader |
| Missing or empty page title | 2.4.2 | screen reader |
| Form control without a label | 4.1.2 | screen reader, low vision |
| Broken heading structure | 1.3.1 | screen reader |
| Unclear or empty link text | 2.4.4 | screen reader |
| Button without an accessible name | 4.1.2 | screen reader, keyboard |
| Zoom disabled by viewport meta | 1.4.4 | low vision |
| Duplicate id attribute | 4.1.2 or 1.3.1 when the id is referenced, else best practice (not 4.1.1, see below) | screen reader |
| Positive tabindex disrupts focus order | 2.4.3 | keyboard |
| Low color contrast (inline styles) | 1.4.3 | low vision, color blindness |

How three of the rules decide:

- **Link text** counts the name of an image inside the link (its `aria-label`,
  `aria-labelledby` or alt text, or its `title` only when it has no alt), so a
  logo link with `<img alt="Home">` has a name. Content hidden from screen
  readers gives no name: an image or text that is `aria-hidden`, `hidden`,
  `display:none` or `visibility:hidden`, and an image with
  `role="presentation"`. An image link whose image has empty or missing alt is
  still flagged.
- **Contrast** uses 4.5:1 for all text. WCAG 1.4.3 allows 3:1 for large-scale
  text (at least 24px, or 18.66px bold), but inline styles do not show reliably
  the size, colour and background text is drawn with, so when the ratio is 3:1 or
  more the finding says that the text passes if it is large. Applying 3:1 to
  large text stays an open item (report 2 of the bug reports of 6 December 2026):
  it needs the rendered page (roadmap item 1).
- **Duplicate ids** are not reported under 4.1.1 Parsing. WCAG 2.2 removed that
  criterion, and the current WCAG 2.1 text says it "should be considered as always
  satisfied for any content using HTML or XML", with wrong names or states caused
  by a duplicate id reported under other criteria
  ([WCAG 2.1, 4.1.1](https://www.w3.org/TR/WCAG21/#parsing),
  [WCAG 2.2](https://www.w3.org/TR/WCAG22/)). A duplicate id that a `label for`,
  `aria-labelledby` or `aria-activedescendant` points at is reported under 4.1.2;
  one that another reference (`aria-describedby`, `aria-controls`, table `headers`
  and similar) points at, under 1.3.1; one nothing points at, as a minor best
  practice.

The optional Claude integration rewrites the offending snippet into a corrected
one; without an API key the app still gives a solid rule-based fix for each issue.

## Architecture

A TypeScript monorepo using npm workspaces.

```
accessibility-lens/
  server/   Express API + the pure analysis engine
    src/engine/   rules, contrast math, screen-reader linearizer  (no I/O, fully tested)
    src/ai/       AiProvider interface, Anthropic + heuristic implementations
    src/api/      scan use case
    src/app.ts    Express app factory (serves the built client + /api)
  client/   React + Vite + Tailwind UI
    src/components/  scan form, score summary, profile tabs, simulations
```

Design principles at work: the engine is **pure and deterministic** (HTML in,
report out, no network or clock), I/O lives at the edges, the LLM sits behind an
interface so it is **optional and mockable**, and everything testable is tested.

## Run it locally

Requires Node 20+.

```bash
cd accessibility-lens
npm install

# Terminal 1: API on :3000
npm run dev:server

# Terminal 2: UI on :5173 (proxies /api to :3000)
npm run dev:client
```

Open http://localhost:5173.

To run the production single-service build (Express serves the built UI and the
API from one port):

```bash
npm run build
npm start            # serves on http://localhost:3000
```

## Configuration

All configuration is via environment variables, documented in
[`.env.example`](./.env.example). **The app runs fully with none of them set.** The
only meaningful one is `ANTHROPIC_API_KEY`, which upgrades the suggested fixes from
rule-based text to Claude-written code rewrites.

```bash
cp .env.example .env   # then edit if you want AI fixes
```

## Deploy to a public URL

It is a single Node service, so any host that runs Node works. Two ready paths:

- **Render**: this repo includes [`render.yaml`](./render.yaml). Create a new
  Blueprint pointing at the repo; Render builds and serves it. Add
  `ANTHROPIC_API_KEY` in the dashboard if you want AI fixes.
- **Docker** (Railway, Fly, Cloud Run, anything): the included
  [`Dockerfile`](./Dockerfile) is a multi-stage build that produces a slim
  production image.

  ```bash
  docker build -t accessibility-lens .
  docker run -p 3000:3000 -e ANTHROPIC_API_KEY=sk-... accessibility-lens
  ```

Health check: `GET /api/health`.

### Automated, config-driven deploy

There is also a one-file deploy system: edit [`deploy/target.yml`](./deploy/target.yml)
(provider, project name, directory, build) and push, and a GitHub Actions
workflow provisions and deploys to Render or Netlify, creating the project if it
does not exist. Provider tokens live as GitHub repo secrets, never in the repo.
Netlify support ships the API as a serverless function (the app is not static),
wired up by [`netlify.toml`](./netlify.toml). Full setup and a safe `--dry-run`
mode are documented in [`deploy/README.md`](./deploy/README.md).

## Quality gates

```bash
npm run lint        # ESLint, both workspaces
npm run typecheck   # tsc --noEmit, both workspaces
npm test            # Vitest, both workspaces
npm run coverage    # with coverage thresholds enforced
```

Current state: **234 tests passing** (server 203, client 31). Server coverage ~98%
(threshold 85%), client ~96% (threshold 70%). CI runs lint, typecheck, coverage, and build on every push
via the repo-root [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

## Limitations (the honest list)

This analyzes server-delivered HTML, not a rendered browser DOM, so it does not see
content injected by client-side JavaScript, and the contrast check only inspects
inline styles. It is a fast, deployable, deterministic *complement* to a real audit
and a manual screen-reader walkthrough, not a replacement. The full reasoning is in
[`ASSUMPTIONS.md`](./ASSUMPTIONS.md).

## Limits

The scan reads a page up to 60,000 elements, 512 levels of nesting (where Chromium's
own parser stops nesting), or until the nesting depths of its elements add up to
1,500,000, whichever comes first; the public pages we measured were far inside all
three. These limits bound the size of the work; they do not guarantee a time, since
the HTML parser and the DOM library can still be slow on some pages within them. A
deadline for the whole scan is a possible later change. When a page goes past a
limit, the report says that only part of it was checked, so a cut page is never
shown as a clean pass, and that a finding near the cut may be caused by the cut.
Names are cut to 500 characters and ids quoted in a finding to 200.

The server also limits requests per address: 30 scans a minute, enough for a person
or a class sharing one network, after which it answers 429 with a short message and
a Retry-After header. An IPv6 address counts by its /64. On Netlify the address is
the one Netlify itself puts in the `x-nf-client-connection-ip` header, and the limit
rests on Netlify replacing any value a visitor sends there; the counts live in each
warm function instance, so the limit is best effort, not a guarantee. The standalone
server (Render, Docker) counts the connection's address, so behind a proxy it counts
all visitors as one address ([`ASSUMPTIONS.md`](./ASSUMPTIONS.md), Security).

## Roadmap: natural extensions

The current build is a complete, deployable v1. The most valuable directions from
here, roughly in order of payoff:

1. **Headless-browser rendering (Playwright).** The single biggest upgrade. Render
   the page in real Chromium instead of fetching raw HTML. This unlocks two things
   at once: support for JavaScript-rendered SPAs, and a *true* computed-contrast
   check against the full CSS cascade (replacing today's inline-style heuristic).
   It is isolated behind `engine/fetchPage.ts`, so the swap is contained.
2. **Real visual overlays.** With a rendered screenshot from Playwright, apply the
   color-blindness and low-vision filters to the *actual page image* (the "visual
   overlays" the original idea called for), not just to a sample palette.
3. **Shareable, persisted reports.** Store each scan and mint a permalink so
   students can attach a report to an assignment submission. Needs a small
   datastore (SQLite, Postgres, or Supabase) and turns the app from stateless to
   stateful; keep it optional behind a feature flag.
4. **CLI and CI gate.** A `lens scan <url> --fail-under 90` command plus a
   reusable GitHub Action, so a student's own pipeline fails when accessibility
   regresses. This fits the teaching context especially well.
5. **Multi-page crawl.** Follow same-origin links to a configurable depth and
   aggregate one site-wide report instead of scanning a single page.
6. **Classroom / professor mode.** Submit a roster of student URLs and get a
   dashboard of scores and common failures across the class, mirroring the
   "professor mode" in the sibling ideas from the same day.
7. **Broader rule coverage.** Move toward fuller WCAG 2.2: table header
   associations, ARIA role and attribute validity, landmark uniqueness, `reflow`
   at 320px, autocomplete tokens, and media captions. The one-file-per-rule
   registry makes each addition cheap.
8. **Regression tracking.** Persist scores per URL over time and show the trend,
   so a team can see accessibility improving (or slipping) release over release.

Operational hardening worth doing before any high-traffic public deploy: a rate
limit shared by all function instances, a short-lived response cache keyed by URL, and running the fetcher
in a network-restricted egress sandbox (the SSRF guard is a first line, not the
last). The handful of `npm audit` advisories are in the dev/build toolchain
(Vite/esbuild), not the runtime path; worth tracking but not shipping blockers.

## License

MIT. See [`LICENSE`](./LICENSE).
