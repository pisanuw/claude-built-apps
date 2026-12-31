/**
 * The words of the introduction on the main page and of the About page
 * (#about). Counts and names are read from the core and the recorded bench,
 * so they follow them.
 */
import type { AboutContent, IntroContent } from './aboutPage';
import { BENCH, RUNTIMES, RUNTIME_LABEL } from './core/bench';
import { EXERCISES } from './core/exercises';
import { HISTORICAL_LEAPS } from './core/leaps';

export const APP_NAME = '23:59:60';
/** The name the About link and title use: the clock face alone says little to a newcomer or a screen reader. */
export const LONG_NAME = '23:59:60, the Leap Second Lab';
export const ABOUT_HREF = '#about';
export const SOURCE_URL = 'https://github.com/pisanuw/claude-built-apps/tree/main/leap-second-lab';
export const IDEAS_URL = 'https://github.com/pisanuw/daily-project-ideas';

/** What the deploy's analytics script (scripts/site-analytics.mjs) sends. */
export const ANALYTICS_NOTE =
  "Visits are counted by HintWise's own analytics, without cookies: which page was opened and for how long, the sites of links followed, and script errors. Nothing is sent when your browser asks for Global Privacy Control or Do Not Track.";

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const count = (n: number): string => WORDS[n] ?? String(n);
const runtimes = RUNTIMES.map((r) => RUNTIME_LABEL[r]);
const list = (xs: readonly string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export const INTRO: IntroContent = {
  paragraphs: [
    `A lab for systems and databases courses about the leap second: the extra second, 23:59:60, that UTC has inserted ${HISTORICAL_LEAPS.length} times since 1972 and that still breaks software. Four tabs: a timeline of the time scales (TAI, UTC, GPS, Unix and UT1), a step-versus-smear clock simulator, a bench of what ${list(runtimes)} really do with leap-second inputs, and ${count(EXERCISES.length)} fix-the-bug exercises with hidden tests.`,
    'Start on the Timeline tab, or open "Step vs smear" and drag the instant slider through the leap second. No sign-in; everything runs in your browser.',
  ],
  about: { href: ABOUT_HREF, text: `About ${LONG_NAME}` },
};

export const ABOUT: AboutContent = {
  title: `About ${LONG_NAME}`,
  heading: `About ${LONG_NAME}`,
  lede: 'A lab for the second that breaks software: how computers count time around a leap second, and what goes wrong.',
  sections: [
    {
      heading: 'What it is',
      blocks: [
        {
          kind: 'p',
          text: `UTC follows the Earth's rotation, which is irregular, so from time to time a minute has 61 seconds: the clock reads 23:59:60 before midnight. That has happened ${HISTORICAL_LEAPS.length} times, the last at the end of 2016-12-31. Most software assumes every minute has 60 seconds, and so timeouts, rate limiters, billing and log merging can go wrong for that one second. Leap seconds are to stop: the 2022 CGPM resolution says by or before 2035.`,
        },
        {
          kind: 'p',
          text: 'This lab puts the time scales on one timeline, replays a leap second through four kinds of clocks and a log written by two machines, shows what real libraries do with leap-second inputs, and ends with exercises in which you fix code that breaks.',
        },
      ],
    },
    {
      heading: 'Who it is for',
      blocks: [
        {
          kind: 'ul',
          items: [
            'Students in systems and databases courses, who can see a leap second happen and fix code that fails on it.',
            'Their instructors, for a lecture demonstration and ready-made exercises with hidden tests.',
          ],
        },
      ],
    },
    {
      heading: "What's inside",
      blocks: [
        { kind: 'h3', text: 'Timeline' },
        {
          kind: 'p',
          text: 'TAI − UTC, GPS − UTC, UT1 − UTC and Unix − UTC as offsets from UTC in seconds, from 1972 to the year 6000; zoom and pan. Inputs set when leap seconds stop, how much longer than 86,400 seconds a day is, how fast that grows, and an optional hypothetical negative leap second. Readouts say when UT1 and UTC would drift a minute and an hour apart. A converter turns any UTC time, including 23:59:60.5, into TAI, GPS week and time of week, the value a stepping computer clock reports, and UT1 − UTC, and rejects times that never existed.',
        },
        { kind: 'h3', text: 'Step vs smear' },
        {
          kind: 'p',
          text: 'The inserted second at the end of 2016-12-31, or a hypothetical removed second at the end of 2029-12-31. A chart shows how far four clocks are from UTC: a POSIX clock that steps (it repeats 23:59:59, or skips it), a 24-hour smear from noon to noon, UTC-SLS (a smear over the last 1,000 seconds) and a monotonic clock. A slider reads every clock at one instant. A two-machine log simulator merges the logs of host A and host B by timestamp and counts the rows that come out in the wrong order.',
        },
        { kind: 'h3', text: `Library bench: ${BENCH.cases.length} cases in ${count(RUNTIMES.length)} runtimes` },
        {
          kind: 'p',
          text: `Each case was run in ${list(runtimes)}, recorded on ${BENCH.recordedOn}, and each result is marked right, error (it fails where you can see it) or silently wrong, beside the answer of this app's own leap-second-aware code.`,
        },
        { kind: 'ol', items: BENCH.cases.map((c) => c.title) },
        { kind: 'h3', text: `${count(EXERCISES.length).replace(/^./, (c) => c.toUpperCase())} exercises` },
        {
          kind: 'p',
          text: 'Each has buggy starter code in JavaScript. Hidden tests replay the leap second through a simulated clock; your code runs in a background worker with a 3-second limit.',
        },
        { kind: 'ol', items: EXERCISES.map((e) => e.title) },
      ],
    },
    {
      heading: 'How to use it',
      blocks: [
        {
          kind: 'ol',
          items: [
            'On the Timeline tab, zoom to 2015 → 2018 to see the last leap second as a step in TAI − UTC, then try the converter.',
            'On "Step vs smear", drag the instant slider through the leap second and compare the four clocks, then run the two-host log.',
            'On "Library bench", read what each runtime did with each case, and open the code of any result.',
            'On Exercises, pick one, read the prompt, edit the code and run the hidden tests.',
          ],
        },
        { kind: 'h3', text: 'A worked example: a second that never existed' },
        {
          kind: 'p',
          text: 'The converter on the Timeline tab starts with 2016-12-31T23:59:60.500Z, half a second into the last leap second. It shows that instant in TAI, in GPS week and time of week, and as the value a stepping clock reports. Now type 2017-06-30T23:59:60: the converter rejects it, because no leap second was inserted that day. On the bench, the case "Seconds from 23:59:59 to midnight" shows every runtime answering 1 second at the end of 2016, when it was 2.',
        },
      ],
    },
    {
      heading: 'Sign-in and what is stored',
      blocks: [
        {
          kind: 'ul',
          items: [
            'There is no sign-in and no server: everything runs in your browser.',
            'Your drafts of the exercises and your choice of light or dark mode are kept in this browser only. If the browser blocks storage, the page still works and drafts are not kept.',
            ANALYTICS_NOTE,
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
            'UT1 before the cutover is a schematic sawtooth, not measured data; after it, a two-number model. Nobody can predict the Earth\'s rotation decades ahead.',
            'The cutover date (20 May 2027 by default) is the date in the idea brief and could not be confirmed; it is an input you can change.',
            'The bench is recorded, not live: it shows one version of each runtime.',
            'The exercises are JavaScript only.',
            'The smears are idealized straight ramps, not traces of any provider\'s time servers.',
            'Time before 1972, when UTC did not yet step in whole seconds, is out of scope.',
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
            'Built from idea 2026-10-17 n2 in ',
            { href: IDEAS_URL, text: 'pisanuw/daily-project-ideas' },
            ', which was prompted by the decision to stop inserting leap seconds. A hand-written note explains each recorded bench result.',
          ],
        },
        { kind: 'p', text: ['The source code is in ', { href: SOURCE_URL, text: 'the leap-second-lab folder of pisanuw/claude-built-apps on GitHub' }, '.'] },
      ],
    },
  ],
  back: { href: '#timeline', text: 'Back to the timeline' },
};
