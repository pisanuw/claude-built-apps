# Heard-As Check

https://heard-as-check.hintwise.org

**For the makers of tools that produce tagged PDFs** (HTML-to-PDF pipelines,
Typst and LaTeX tagging, report and invoice generators) **and for small
PDF-remediation teams.** A validator such as veraPDF tells you whether a file
follows the rules of PDF/UA. It does not tell you what a listener hears.
Heard-As Check shows both: what a PDF viewer's tagged layer actually hands to a
screen reader from your file, the reading your structure tree intended, where
the two differ, and veraPDF's verdict beside them. Faults that a validator
passes, such as a figure with no description that still validates, a table
whose header cells do not fit, Hebrew or Arabic stored in visual order, or text
read in another order than the tags say, are caught before a listener hears
them. It is free, with a daily limit.

Every result says what it is: "Simulated from pdf.js in Chromium; evaluation,
not certification."

## Try it

1. Open the page and press one of the three recorded examples under "See an
   example". Nothing is sent anywhere; you see a full result at once.
2. Sign in with "Sign in with Google" or "Email code" (a 6-digit code by email),
   at the top right.
3. Drop a tagged PDF on the box (up to 10 MB; the first 60 pages are read). The
   check takes from a few seconds to about a minute; the stages are announced
   as they happen, and you can cancel.
4. Read the result:
   - **the verdict**: one of "Passes the validator, reads as intended", "Passes
     the validator, fails the reading", "Fails the validator, reads as
     intended", "Fails the validator and the reading", "No tags found", or "The
     validator did not run; reading shown";
   - **Transcript**: what the viewer gives a listener, page by page, first the
     structure ("heading level 2", "table, 3 rows, 2 columns", "figure, no
     description"), then the text;
   - **Differences**: the file faults (a figure with no description, text
     outside any tag, a table without fitting headers, right-to-left text stored
     reversed, a change of script with no language, alt text that repeats what
     is heard) and the reading differences (text in another order, or text lost,
     added or with another role than the structure tree says), each with its
     page and what was heard against what was intended. Behaviour of the viewer
     itself is listed apart as "Viewer quirks" and never counted against your
     file;
   - **veraPDF**: the profile, the result and the most frequent failed clauses;
   - **Not covered**: what this check cannot see, said plainly.
5. "Download report" gives the result as JSON and as Markdown, for a bug report
   or a ticket.
6. "Save to history" keeps the run under a document name. Save the next version
   of the file to the same document, then compare any two runs: what is new,
   what is fixed, what is unchanged. Pick one run as the baseline.

## Add it to your CI

Create an API key on the "API keys and CI" screen, add it to your repository
as the secret `HEARD_AS_CHECK_KEY`, and copy this workflow to
`.github/workflows/heard-as-check.yml`. It fetches the script
[`heard-as-check-ci.mjs`](https://heard-as-check.hintwise.org/ci/heard-as-check-ci.mjs)
(no dependencies), checks each listed PDF against its first run, posts the
summary on the pull request with the repository's own `GITHUB_TOKEN`, and
runs weekly too. The script exits 0 when every file passes, 1 on a new fault
and 2 when a file could not be checked. Each check counts in your 20 a day,
so send a small set of PDFs per run.

The workflow checks the script it fetched against its sha256 before running
it, and its checkout keeps no token on disk (`persist-credentials: false`).
When the script changes, the pinned check stops the step: copy the workflow
again from the "API keys and CI" screen, which always shows the current
checksum. To run nothing fetched at all, vendor the script: commit
`heard-as-check-ci.mjs` to your repository (it has no dependencies), drop the
"Fetch" step, and update your copy when you choose. A pull request from a fork
gets no repository secrets from GitHub, so there the script exits 2
("HEARD_AS_CHECK_KEY is not set") and the build fails; to skip those runs, add
`if: github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository`
to the job.

```yaml
# Heard-As Check in CI: copy this file to .github/workflows/heard-as-check.yml.
#
# 1. Create an API key on the Keys and CI screen of https://heard-as-check.hintwise.org
#    and add it to the repository as the secret HEARD_AS_CHECK_KEY.
# 2. List a small set of your PDFs under `files` (each check counts in your
#    20 checks a day; each file is its own document, named by its path).
# 3. Each file is compared with its first run (its baseline). The build fails
#    when a file has a new fault; the summary is posted on the pull request.
name: Heard-As Check

on:
  pull_request:
  # A weekly run, so a change of the viewer pair is seen even without a change of yours.
  schedule:
    - cron: '17 6 * * 1'
  workflow_dispatch:

permissions:
  contents: read
  pull-requests: write

jobs:
  heard-as-check:
    runs-on: ubuntu-latest
    env:
      # The PDFs to check, built by your own steps above or committed.
      files: examples/report.pdf examples/invoice.pdf
    steps:
      - uses: actions/checkout@v7
        with:
          # The job's token is not left in .git/config for the steps after this one.
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      # Build your PDFs here, for example: npm ci && npm run build-pdfs
      # The script is pinned by its sha256: if the file served ever differs, the step
      # stops before it runs. Or commit the script to your repository and drop this step.
      - name: Fetch the Heard-As Check script
        run: |
          curl -fsSL -o heard-as-check-ci.mjs https://heard-as-check.hintwise.org/ci/heard-as-check-ci.mjs
          echo "d2f5b0e63e657279455a16e5b63f8ff44681b148679a68210b8aee1fb9bf3289  heard-as-check-ci.mjs" | sha256sum -c -
      - name: Check the PDFs
        id: check
        # Exit 0: every file passed. 1: a new fault. 2: a file could not be checked
        # (the key, the daily limit, the service). To let a 2 pass the build, keep
        # continue-on-error: true and drop the last step's `exit 2` line; to fail on
        # it, keep both.
        continue-on-error: true
        env:
          HEARD_AS_CHECK_KEY: ${{ secrets.HEARD_AS_CHECK_KEY }}
        run: |
          set +e
          node heard-as-check-ci.mjs --summary heard-as-check-summary.md $files
          code=$?
          echo "code=$code" >> "$GITHUB_OUTPUT"
          exit $code
      - name: Post the summary on the pull request
        if: github.event_name == 'pull_request' && hashFiles('heard-as-check-summary.md') != ''
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: gh pr comment "${{ github.event.pull_request.number }}" --repo "${{ github.repository }}" --body-file heard-as-check-summary.md
      - name: Pass or fail the build
        run: |
          if [ "${{ steps.check.outputs.code }}" = "1" ]; then echo "Heard-As Check found a new fault."; exit 1; fi
          if [ "${{ steps.check.outputs.code }}" = "2" ]; then echo "Heard-As Check could not check every file."; exit 2; fi
          echo "Heard-As Check: every file passed."
```

## The daily limit

Each person has **20 checks a day** (UTC), web and CI together, and the service
has a limit for everyone. CI runs count too, so **send a small set of PDFs per
run**: one or two of each kind your tool makes (a report, an invoice, a page
with a table and a figure), not every file of a test suite. Each file is at
most 10 MB, and the first 60 pages are read.

## What is stored, and where

- **Your PDF** is processed on a HintWise server at Render, in Oregon, US, and
  deleted when the check ends. The result stays in that server's memory for at
  most 10 minutes; your page fetches it as soon as the check ends.
- **Nothing is saved unless you press "Save to history"**, except CI runs,
  which are always saved because the baseline needs them.
- **A saved run** holds the file's sha256 and size, its page counts, the
  pdf.js, Chromium and veraPDF versions, the verdict, the counts, the
  transcript's sha256 and line count, and the faults (with at most 60
  characters each of the heard and the intended text). It holds no PDF and no
  transcript text, unless you turn on "Keep transcript text" for that document:
  then its latest 5 runs keep their text (1 MB at most each). CI runs never
  keep text.
- **Saved runs** are stored in Supabase, US East, in this app's own schema, where
  each person can read only their own rows.
- **Your API keys** are stored only as their sha256 and their first 8
  characters; the key itself is shown once, when you make it.
- **Visits** are counted without cookies by HintWise's own analytics. The page
  sends two events of its own: "check done", with the verdict and the counts
  of faults, and "API key created". Neither holds a file name, a document name,
  any text of your file or a key.
- Do not upload files that hold student records or other personal data you are
  not allowed to share.

The page's "What we keep" says the same.

## Take your data, or delete it

- "Your data" (signed in) has **"Export my data"**, one JSON file with your
  documents, runs and API key labels and dates, and **"Delete all my data"**,
  which deletes every document, run and key of yours and keeps your account.
- **"Delete my account"**, in the account panel at the top right (press your
  email address), deletes your data in every HintWise app but UpvoteMe,
  PasteMD, YPai, Chess TD and MeetMe, and your sign-in unless another app on the
  same sign-in still uses it (it tells you). It does not reach those five: if
  you used any of them, delete what you made there, or email
  support@hintwise.org.

## Accessibility

The page is tested at **WCAG 2.2 AA**: axe with the WCAG 2.0, 2.1 and 2.2 A
and AA rules on every screen of the main flow, in the light and the dark theme,
at a 375 px phone and on a desktop; the main flow (sign in, upload, result,
Differences, save) by keyboard alone; every control at least 44 by 44 px on a
phone; and every fault, status and error in words, never only in colour.

## The honest limitation

**This is a simulation, not a real screen reader.** The reading comes from one
pinned viewer pair, pdf.js 6.5.438 in Chromium 158, read through the
browser's accessibility tree. NVDA, JAWS, VoiceOver, Acrobat, Chrome's built-in
viewer and Firefox each build their own reading, and may hear your file
differently. On this pair no tag is heard with its text: headings, list items
and table cells are announced first, and their words follow as plain text; the
transcript shows that faithfully and the result does not count it against your
file. Forms, spoken math, reading of scanned pages and PDF/UA rules beyond what
veraPDF reports are not covered. Use it to catch regressions in what your tool
makes, beside a validator and, before a release that matters, a real screen
reader.

## Develop

For contributors to Heard-As Check itself.


```sh
npm ci
npm run dev            # preview mode without Supabase values
npm run lint && npm run typecheck && npm run coverage && npm run build
npm run e2e            # Playwright on vite preview with fakes: the walkthrough (AC-78), states, axe and phone layout
npm run live-check     # the live check, no sign-in: the page, the recorded examples, the mount's health (AC-79)
npm run fixtures       # writes test/fixtures/out/*.pdf
npm run samples        # captures the recorded fixtures again with the hub's image (Docker)
npm run samples -- --local   # the same with a local Chrome for Testing 158.0.8127.36 (CHROME, VERAPDF_HOME)
npm run test:image     # AC-28 and AC-32 on the hub's image (Docker, SECCOMP)
```

The transcript's golden files are `test/golden/*.transcript.txt`; they are the
grammar and change only by a change request (`npm run samples` reports a
difference and rewrites them only with `--write-goldens`). The recorded
captures are `test/captures/*.json` and the three examples `src/samples/*.json`.

The fixtures' veraPDF results are in `test/fixtures/veraPDF.json`; after a
change to the generator, run `test/fixtures/verapdf.ts` with veraPDF 1.30.4
(see `../heard-as-check-worker/spike/README.md`).
