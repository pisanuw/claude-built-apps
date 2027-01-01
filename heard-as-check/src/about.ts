/**
 * The words of the introduction on the home screen and of the About page
 * (#about). The facts are the README's and the screens' own: the verdicts,
 * the limits and "What we keep" are read from where the page states them.
 */
import type { AboutContent, IntroContent } from './aboutPage';
import { APP_NAME, SIMULATED_LABEL } from './core/text';
import { VERDICTS } from './core/verdict';
import { SAMPLES } from './samples';

export const ABOUT_HREF = '#about';
export const SOURCE_URL = 'https://github.com/pisanuw/claude-built-apps/tree/main/heard-as-check';
export const WORKER_SOURCE_URL = 'https://github.com/pisanuw/claude-built-apps/tree/main/heard-as-check-worker';
export const IDEAS_URL = 'https://github.com/pisanuw/daily-project-ideas';
/** Checks a day for each person, web and CI together (README, "The daily limit"). */
export const DAILY_CHECKS = 20;

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const count = (n: number): string => WORDS[n] ?? String(n);

export const INTRO: IntroContent = {
  paragraphs: [
    'For the makers of tools that produce tagged PDFs (HTML-to-PDF pipelines, Typst and LaTeX tagging, report and invoice generators) and for small PDF-remediation teams. A validator such as veraPDF says whether a file follows the PDF/UA rules; this check shows what a listener is actually handed, page by page, and where that differs from what your tags intended.',
    `Without signing in, open one of the ${count(SAMPLES.length)} recorded examples below. To check your own PDF (up to 10 MB, ${DAILY_CHECKS} checks a day, free), sign in with Google or an email code at the top right.`,
  ],
  about: { href: ABOUT_HREF, text: `About ${APP_NAME}` },
};

export const ABOUT: AboutContent = {
  title: `About ${APP_NAME}`,
  heading: `About ${APP_NAME}`,
  lede: 'What a listener hears from your tagged PDF, beside what the validator says about it.',
  sections: [
    {
      heading: 'What it is',
      blocks: [
        {
          kind: 'p',
          text: 'A tagged PDF carries a structure tree, the tags, that tells a screen reader what each part of the page is: a heading, a list, a table cell, a figure and its description. A validator such as veraPDF tells you whether a file follows the rules of PDF/UA, the standard for accessible PDF. It does not tell you what a listener hears.',
        },
        {
          kind: 'p',
          text: 'Heard-As Check shows both. It opens your PDF in a PDF viewer (pdf.js in Chromium), reads what that viewer hands to a screen reader, compares it with the reading your structure tree intended, and puts veraPDF\'s verdict beside them. Faults a validator can pass are listed: a figure with no description that still validates, a table whose header cells do not fit, Hebrew or Arabic stored in visual order, text read in another order than the tags say.',
        },
        { kind: 'p', text: `Every result says what it is: "${SIMULATED_LABEL}"` },
      ],
    },
    {
      heading: 'Who it is for',
      blocks: [
        {
          kind: 'ul',
          items: [
            'Developers of tools that produce tagged PDFs: HTML-to-PDF pipelines, Typst and LaTeX tagging, report and invoice generators. The CI script catches a change in what a listener hears before it ships.',
            'Small PDF-remediation teams, who fix PDFs for others and want to see what their fixes change.',
          ],
        },
      ],
    },
    {
      heading: "What's inside",
      blocks: [
        { kind: 'h3', text: `${count(SAMPLES.length).replace(/^./, (c) => c.toUpperCase())} recorded examples, no sign-in needed` },
        { kind: 'ul', items: SAMPLES.map((s) => s.title) },
        { kind: 'p', text: 'Opening an example sends nothing to the checker: the results were recorded from test files.' },
        { kind: 'h3', text: 'A result' },
        {
          kind: 'ul',
          items: [
            `The verdict, one of ${VERDICTS.length}: ${VERDICTS.map((v) => `"${v}"`).join(', ')}.`,
            'Transcript: what the viewer gives a listener, page by page: first the structure ("heading level 2", "table, 3 rows, 2 columns", "figure, no description"), then the text.',
            'Differences: the faults in the file, and the places where the reading differs from what the structure tree says, each with its page and what was heard against what was intended. Behaviour of the viewer itself is listed apart, as viewer quirks, and never counted against your file.',
            'veraPDF: the profile, the result and the most frequent failed clauses.',
            'Not covered: what this check cannot see, said plainly.',
            '"Download report": the result as JSON and as Markdown, for a bug report or a ticket.',
          ],
        },
        { kind: 'h3', text: 'Signed in' },
        {
          kind: 'ul',
          items: [
            'Check your own PDF: up to 10 MB, the first 60 pages read. A check takes from a few seconds to about a minute, its stages are announced as they happen, and it can be cancelled.',
            'History: save a run under a document name, save the next version of the file to the same document, and compare any two runs: what is new, what is fixed, what is unchanged.',
            'API keys and CI: a key and a GitHub Actions workflow that checks a small set of your PDFs on every pull request, compares each with its first run, posts the summary on the pull request and runs weekly too.',
            'Your data: "Export my data" (one JSON file) and "Delete all my data".',
          ],
        },
      ],
    },
    {
      heading: 'How to use it',
      blocks: [
        {
          kind: 'ol',
          items: [
            'Press one of the recorded examples under "See an example" to see a full result at once.',
            'To check your own file, sign in with "Sign in with Google" or "Email code" (a 6-digit code by email) at the top right.',
            'Drop a tagged PDF on the box, or choose it.',
            'Read the verdict, then the Transcript, Differences, veraPDF and Not covered tabs.',
            'Download the report, or save the run to your history and compare it with the next version.',
          ],
        },
        { kind: 'h3', text: 'A worked example: a figure with no description' },
        {
          kind: 'p',
          text: 'Press "A figure with no description" under "See an example". The verdict is "Fails the validator and the reading", with 1 error counted against the file. The Transcript shows what a listener hears on page 1: a heading, a paragraph, then "figure, no description", then another paragraph. Differences lists the fault, "Figure with no description (error), page 1".',
        },
      ],
    },
    {
      heading: 'Sign-in and what is stored',
      blocks: [
        {
          kind: 'ul',
          items: [
            'The recorded examples need no sign-in. Checking your own PDF does, with Google or an email code; the account is shared with the other HintWise apps.',
            `Each person has ${DAILY_CHECKS} checks a day (UTC), web and CI together, and the service has a limit for everyone.`,
            'Your PDF is processed on a HintWise server at Render, in Oregon, US, and deleted when the check ends. The result stays in that server\'s memory for at most 10 minutes.',
            'Nothing is saved unless you press "Save to history", except CI runs, which are always saved because the baseline needs them.',
            'A saved run holds the file\'s sha256 and size, its page counts, the viewer and validator versions, the verdict, the counts and the faults (with at most 60 characters each of the heard and the intended text). It holds no PDF and no transcript text, unless you turn on "Keep transcript text" for that document.',
            'Saved runs are stored in Supabase, US East, where each person can read only their own rows. API keys are stored only as their sha256 and their first 8 characters.',
            'Visits are counted by HintWise\'s own analytics, without cookies. The page sends two events of its own: "check done", with the verdict and the counts of faults, and "API key created"; neither holds a file name, a document name, any text of your file or a key.',
            '"Export my data" and "Delete all my data" are under "Your data"; "Delete my account", in the account menu, deletes your data in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe, and your sign-in unless another app on the same sign-in still uses it (it tells you). It does not reach those five: if you used any of them, delete what you made there, or email support@hintwise.org. "What we keep", on the home screen, lists all of this.',
            'Do not upload files that hold student records or other personal data you are not allowed to share.',
          ],
        },
      ],
    },
    {
      heading: 'Limits',
      blocks: [
        {
          kind: 'ul',
          items: [
            'This is a simulation, not a real screen reader. The reading comes from one pinned viewer, pdf.js in Chromium, read through the browser\'s accessibility tree. NVDA, JAWS, VoiceOver, Acrobat, Chrome\'s built-in viewer and Firefox each build their own reading and may hear your file differently.',
            'On this viewer no tag is heard with its text: headings, list items and table cells are announced first and their words follow as plain text. The transcript shows that faithfully, and it is not counted against your file.',
            'Forms, spoken math, scanned pages and PDF/UA rules beyond what veraPDF reports are not covered.',
            'Use it to catch regressions in what your tool makes, beside a validator and, before a release that matters, a real screen reader.',
          ],
        },
      ],
    },
    {
      heading: 'Where it came from',
      blocks: [
        {
          kind: 'p',
          text: [
            'Built from the idea "Heard-As Check for Tagged PDFs" of 26 November 2026 in ',
            { href: IDEAS_URL, text: 'pisanuw/daily-project-ideas' },
            ', and launched on 30 November 2026. It builds on two earlier HintWise apps: Tagging Doctor (veraPDF and tagged PDFs) and Screen Reader Journeys (screen-reader transcripts).',
          ],
        },
        {
          kind: 'p',
          text: [
            'The source code is in ',
            { href: SOURCE_URL, text: 'the heard-as-check folder' },
            ' (this page) and ',
            { href: WORKER_SOURCE_URL, text: 'the heard-as-check-worker folder' },
            ' (the capture service that reads the PDF) of pisanuw/claude-built-apps on GitHub.',
          ],
        },
      ],
    },
  ],
  back: { href: '#', text: 'Back to the check' },
};
