/**
 * The words of the introduction on the main page and of the About page
 * (#about), which took over the old About tab's reference notes. Counts and
 * names are read from the core, so they follow it.
 */
import type { AboutContent, IntroContent } from './aboutPage';
import { PRESETS } from './core/trace';
import { QUESTION_TYPES } from './core/quiz';

export const APP_NAME = 'Heap Arena Replay';
export const TAGLINE = 'Watch malloc and free work on a simulated heap, one operation at a time';
export const ABOUT_HREF = '#about';
export const SOURCE_URL = 'https://github.com/pisanuw/claude-built-apps/tree/main/heap-arena-replay';
export const IDEAS_URL = 'https://github.com/pisanuw/daily-project-ideas';

/** What the deploy's analytics script (scripts/site-analytics.mjs) sends. */
export const ANALYTICS_NOTE =
  "Visits are counted by HintWise's own analytics, without cookies: which page was opened and for how long, the sites of links followed, and script errors. Nothing is sent when your browser asks for Global Privacy Control or Do Not Track.";

export const FITS = ['first fit', 'next fit', 'best fit', 'worst fit'] as const;
export const LISTS = ['an implicit list', 'an explicit free list', 'segregated size classes'] as const;

export const INTRO: IntroContent = {
  paragraphs: [
    `${APP_NAME} shows how a memory allocator works: it replays a list of malloc, free and realloc calls on a simulated heap, draws every word of it, and says in a sentence what the allocator did and why. It is for students and instructors in systems courses that teach allocators in the style of the CS:APP textbook.`,
    `Inside: ${PRESETS.length} ready-made traces, ${FITS.length} placement policies on ${LISTS.length} kinds of free list, a Compare tab, a Quiz tab with ${QUESTION_TYPES.length} kinds of question (exported to Markdown or Canvas) and a Diff tab that checks a student allocator's addresses. To start, press Play above the heap: the textbook walk-through is already loaded. No sign-in; everything runs in your browser.`,
  ],
  about: { href: ABOUT_HREF, text: `About ${APP_NAME}` },
};

export const ABOUT: AboutContent = {
  title: `About ${APP_NAME}`,
  heading: `About ${APP_NAME}`,
  lede: 'A malloc you can watch: every header, footer, padding byte and free-list pointer of a simulated heap, one operation at a time.',
  sections: [
    {
      heading: 'What it is',
      blocks: [
        {
          kind: 'p',
          text: 'A program asks for memory with malloc and gives it back with free. The allocator behind those calls keeps a heap of blocks, each with a header saying its size and whether it is in use. Heap Arena Replay takes a trace of such calls (such as "a 0 24" for p0 = malloc(24) and "f 0" for free(p0)) and replays it, word by word, on a simulated heap in the style of the CS:APP allocator.',
        },
        {
          kind: 'p',
          text: 'Each step draws the whole heap as a strip of words, explains what the allocator did and why (which blocks it examined, whether it split one, which of the four coalescing cases applied), and keeps utilization, fragmentation and search cost over time.',
        },
      ],
    },
    {
      heading: 'Who it is for',
      blocks: [
        {
          kind: 'ul',
          items: [
            'Students in systems courses who are learning, or writing, a dynamic memory allocator, for example for a malloc lab.',
            'Their instructors: for a lecture demonstration, for quiz questions whose answers come from the simulator, and for checking where a student allocator first goes wrong.',
          ],
        },
      ],
    },
    {
      heading: "What's inside",
      blocks: [
        { kind: 'h3', text: 'Four tabs' },
        {
          kind: 'ul',
          items: [
            'Replay: step through a trace with the slider, the arrow keys or Play. Hover any word for its block\'s addresses, size, request and padding. A chart tracks utilization and fragmentation; an optional word dump lists every word\'s value and meaning. A policy can be switched partway through a replay without moving the blocks already placed.',
            'Compare: the same trace replayed under up to eight policies, with a table of failed requests, blocks examined, utilization and fragmentation, charts, and a small strip per policy.',
            `Quiz: ${QUESTION_TYPES.length} kinds of question, each answered by the simulator. Export them as Markdown, with or without the answers, or as a Canvas QTI 1.2 package.`,
            'Diff: paste the trace as a student allocator ran it, with the address each malloc returned, to find the first operation where it differs from the reference, and bugs that are wrong under any policy (misaligned or overlapping blocks, blocks outside the heap, NULL where a block would fit).',
          ],
        },
        { kind: 'h3', text: `${PRESETS.length} ready-made traces` },
        { kind: 'ol', items: PRESETS.map((p) => `${p.title}: ${p.blurb}`) },
        { kind: 'p', text: 'You can also paste your own trace, or generate a random one from a seed.' },
        { kind: 'h3', text: 'Allocator settings' },
        {
          kind: 'ul',
          items: [
            `Placement: ${FITS.join(', ')}.`,
            `Free list: ${LISTS.join(', ')}; explicit and segregated lists insert freed blocks first (LIFO) or in address order.`,
            'Coalescing: immediately, never, or deferred until a malloc fails.',
            'Word size 4 or 8 bytes, and a fixed heap of 64 bytes to 64 KB.',
          ],
        },
        { kind: 'p', text: 'The trace, the settings, any policy switches and the current step travel in a share link ("Copy link").' },
      ],
    },
    {
      heading: 'How to use it',
      blocks: [
        {
          kind: 'ol',
          items: [
            'On the left, pick a preset and press Load, paste a trace, or generate a random one.',
            'Choose the allocator: list, fit, coalescing and insertion order.',
            'On the Replay tab, press Play or step with the slider or the arrow keys, and read the sentence under the heap at each step.',
            'Open Compare to run the same trace under several policies, Quiz to make questions, or Diff to check a student\'s trace.',
          ],
        },
        { kind: 'h3', text: 'A worked example: the textbook walk-through' },
        {
          kind: 'p',
          text: 'It is loaded when the page opens: a heap of 256 bytes and twelve operations. Four mallocs fill the front of the heap, then free(p1) and free(p2) leave two neighbouring free blocks, which coalesce into one. That is why malloc(60) at the seventh step fits in the hole they leave. At the ninth step malloc(120) returns NULL: 152 bytes are free, but the biggest hole is 120 bytes, and the block needs room for its header and footer too. After two more frees the same malloc(120) fits. Press Play and watch the narration say each of these.',
        },
      ],
    },
    {
      heading: 'How it works',
      blocks: [
        { kind: 'h3', text: 'What the strip shows' },
        {
          kind: 'p',
          text: 'Each cell is one word. A block is a header word (size and allocated bit), the payload, any padding needed to reach the alignment, and a footer word that repeats the header so the previous block can be found when coalescing. The heap starts with an alignment word and a prologue block, and ends with a zero-size epilogue header, as in the CS:APP allocator. Free blocks on an explicit or segregated list keep their pred and succ pointers in the first two payload words; arcs above the strip follow succ pointers from the list head.',
        },
        { kind: 'h3', text: 'Block sizes' },
        {
          kind: 'p',
          text: 'A request of n bytes becomes a block of n plus two words, rounded up to the alignment (twice the word size), and never smaller than four words so a free block can hold both pointers. A free block is split when the remainder is at least the minimum block; otherwise the spare bytes stay in the allocated block as padding.',
        },
        { kind: 'h3', text: 'Policies' },
        {
          kind: 'ul',
          items: [
            'First fit takes the first free block that is big enough, scanning from the start of the heap (implicit list) or the head of the free list.',
            'Next fit is first fit that resumes where the previous search ended (the rover marker). Implicit list only.',
            'Best fit takes the smallest block that fits; worst fit the largest.',
            'Segregated lists keep one list per power-of-two size class, starting at the minimum block; a search starts in the class of the request and moves to larger classes.',
            'Coalescing merges a freed block with free neighbours immediately, never, or only in a sweep when a malloc fails (deferred).',
          ],
        },
        { kind: 'h3', text: 'Realloc' },
        {
          kind: 'p',
          text: 'Shrinks in place when the new size fits (releasing the tail if it can form a block), absorbs the next block when it is free and big enough, and otherwise allocates, copies and frees.',
        },
        { kind: 'h3', text: 'Trace format' },
        {
          kind: 'pre',
          label: 'Trace format',
          className: 'ctx',
          text: 'a 0 24        # p0 = malloc(24)\nf 0           # free(p0)\nr 1 48        # p1 = realloc(p1, 48)\na 2 16 -> 0x10  # with the address your allocator returned (diff mode)',
        },
        {
          kind: 'p',
          text: 'Malloc-lab trace files (with their four header lines) paste straight in, and C-style lines such as p0 = malloc(24) work too. Addresses are byte offsets from the start of the heap. Comments start with # or //.',
        },
        { kind: 'h3', text: 'Keys' },
        { kind: 'p', text: 'Left and right arrows step, Home and End jump, and the charts seek on click.' },
      ],
    },
    {
      heading: 'Sign-in and what is stored',
      blocks: [
        {
          kind: 'ul',
          items: [
            'There is no sign-in and no server: the simulator, the quiz and its export run in your browser.',
            'Nothing you paste is kept, except in a share link you choose to copy: the trace travels in the part of the address after #, which is not sent to any server.',
            'Your choice of light or dark mode is kept in this browser.',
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
            'The heap is a fixed arena: there is no sbrk, so a request with no fit returns NULL, and the malloc-lab utilization score is not reproduced.',
            'Payload contents are not modelled, and allocated blocks always carry a footer.',
            'Diff mode rebuilds the student\'s heap from their addresses alone, so it cannot show their headers, footers or free lists.',
            'The Canvas export has been checked against Canvas\'s own exported format, not by importing it into a live Canvas course.',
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
            'Built from idea 2 of the 2026-10-06 ideas day in ',
            { href: IDEAS_URL, text: 'pisanuw/daily-project-ideas' },
            ', prompted by interactive systems explainers and by free, no-login web tools for students.',
          ],
        },
        { kind: 'p', text: ['The source code is in ', { href: SOURCE_URL, text: 'the heap-arena-replay folder of pisanuw/claude-built-apps on GitHub' }, '.'] },
      ],
    },
  ],
  back: { href: '#replay', text: 'Back to the replay' },
};
