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

Nothing yet. From milestone 5, saved runs (never your PDF) are kept in
Supabase, US East, only when you choose "Save to history". "Delete my
account", in the account panel at the top right, deletes your account and all
of its rows in every HintWise app.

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
