# Heard-As Check

https://heard-as-check.hintwise.org

For developers of tools that make tagged PDFs (HTML-to-PDF pipelines, Typst,
LaTeX tagging, report and invoice generators): see what a PDF viewer's tagged
layer hands to a screen reader from your PDF, beside veraPDF's verdict, so the
faults a validator passes are caught before a listener hears them.

Every result says what it is: "Simulated from pdf.js in Chromium; evaluation,
not certification." It is not a real screen reader.

**Status (milestone 3 of 7):** anyone can open three recorded examples
("See an example"). Signed in, you can upload a tagged PDF once the checker
is running, and read its transcript: what the viewer's tagged layer gives a
listener, page by page, first the structure, then the text. On the pinned
viewer pair (pdf.js 6.5.438 in Chromium 158) no tag is heard with its text:
headings, list items and table cells are announced first, and their words
follow as plain text. The full README (the CI step, the daily cap, what is
stored) comes with milestone 7.

Your PDF is processed on a HintWise server at Render and deleted when the
check ends; the result stays in that server's memory for at most 10 minutes.

## What is stored

Saved runs (never your PDF) are kept in Supabase, US East, only when you
choose "Save to history", and for every CI run (the baseline needs them).
A saved run holds no transcript text unless its document's "Keep transcript
text" switch is on (1 MB at most, the latest 5 runs). "Your data" has
"Export my data" (one JSON file) and "Delete all my data". "Delete my
account", in the account panel at the top right, deletes your account and all
of its rows in every HintWise app. The page's "What we keep" says it all.

## Run it in CI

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
      - uses: actions/checkout@v4
        with:
          # The job's token is not left in .git/config for the steps after this one.
          persist-credentials: false
      - uses: actions/setup-node@v4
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

## Develop

```sh
npm ci
npm run dev            # preview mode without Supabase values
npm run lint && npm run typecheck && npm run coverage && npm run build
npm run e2e            # Playwright: the walkthrough, the Check screen with stubs, AC-6's request recording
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
