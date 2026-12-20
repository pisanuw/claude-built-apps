/**
 * The words of the introduction on the main page and of the About page
 * (#about). Counts and names are read from the core, so they follow it.
 */
import type { AboutContent, IntroContent } from './aboutPage';
import { BENCH_CONFIGS } from './core/bench';
import { DIFF_EXAMPLES, EXAMPLES } from './core/examples';
import { THEMES } from './core/themes';

export const APP_NAME = 'Diagram Layout Engine';
/** The tagline under the name, shown at every width (it was hidden on phones, and spoke of the Sugiyama pipeline). */
export const TAGLINE = 'Type a Mermaid flowchart and watch a layout engine, written from scratch, draw it step by step';
export const ABOUT_HREF = '#about';
export const SOURCE_URL = 'https://github.com/pisanuw/claude-built-apps/tree/main/diagram-layout-engine';
export const IDEAS_URL = 'https://github.com/pisanuw/daily-project-ideas';
/** The fifty seeded graphs of the Benchmark tab (src/core/bench.ts). */
export const BENCH_GRAPHS = 50;
/** The line the worked example adds to the CI/CD pipeline example. */
export const EXAMPLE_EDGE = 'lint --> scan';

/** What the deploy's analytics script (scripts/site-analytics.mjs) sends. */
export const ANALYTICS_NOTE =
  "Visits are counted by HintWise's own analytics, without cookies: which page was opened and for how long, the sites of links followed, and script errors. Nothing is sent when your browser asks for Global Privacy Control or Do Not Track.";

const themes = THEMES.map((t) => t.label);

export const INTRO: IntroContent = {
  paragraphs: [
    `Type or paste a Mermaid flowchart and this engine lays it out and draws it, with no Mermaid, dagre or ELK behind it: every step of the classic layered layout method can be switched and inspected. It is for students building their own layout engine as a class project, and their instructors, and it works for anyone who wants a flowchart drawn and exported as SVG or PNG.`,
    `Inside: ${EXAMPLES.length} example diagrams in the Editor, a Diff tab that keeps every node in place between two versions, a Pipeline tab that shows each stage, a Benchmark of ${BENCH_GRAPHS} graphs and a syntax Guide. Pick an example in the Editor to start. No sign-in; everything runs in your browser.`,
  ],
  about: { href: ABOUT_HREF, text: `About ${APP_NAME}` },
};

export const ABOUT: AboutContent = {
  title: `About ${APP_NAME}`,
  heading: `About ${APP_NAME}`,
  lede: 'A layout engine for Mermaid flowcharts, written from scratch, with every step on show.',
  sections: [
    {
      heading: 'What it is',
      blocks: [
        {
          kind: 'p',
          text: [
            'Mermaid lets you write a flowchart as text, such as ',
            { code: 'A --> B' },
            '. Something then has to decide where every box goes and how every arrow bends, so that the drawing is readable. This app does that from scratch: a parser for a subset of Mermaid\'s flowchart syntax, the layered layout method of Sugiyama and others in five steps (remove cycles, assign layers, order each layer to cut crossings, assign coordinates, route the edges), and a writer for themeable SVG.',
          ],
        },
        {
          kind: 'p',
          text: 'Every step has a switch, and the Pipeline tab shows what each one did to your diagram. Nothing calls Mermaid, dagre or ELK.',
        },
      ],
    },
    {
      heading: 'Who it is for',
      blocks: [
        {
          kind: 'ul',
          items: [
            'Students building their own diagram layout engine. The original idea is a five-week class assignment, and this site is a reference solution and a test harness for it; the Guide has a week-by-week plan.',
            'Instructors who set that assignment, or who teach graph drawing and want to show each stage on a real diagram.',
            'Anyone who writes Mermaid flowcharts and wants one laid out, themed and exported as SVG or PNG, or two versions compared.',
          ],
        },
      ],
    },
    {
      heading: "What's inside",
      blocks: [
        { kind: 'h3', text: 'Five tabs' },
        {
          kind: 'ul',
          items: [
            'Editor: type Mermaid and the diagram is laid out again as you type. Switch each step of the layout, see crossings, layers, dummy nodes, reversed edges, area, edge length, bends and time, pan and zoom, and click a node to jump to its line. The first parse error shows its line and column with a "Go to error" button.',
            `Diff: paste two versions, or load one of the ${DIFF_EXAMPLES.length} bundled pairs. Both are laid out together, so every node keeps its place; removals, additions and changes are marked, and the change list highlights each one.`,
            'Pipeline: the current diagram stage by stage: the parsed tables, the edges cycle removal reversed, two layerings side by side, the dummy nodes, every crossing-minimisation sweep with its crossing count, the coordinates and the routed result.',
            `Benchmark: ${BENCH_GRAPHS} seeded graphs laid out with ${BENCH_CONFIGS.length} configurations and ranked on crossings, area, edge length and bends, with a CSV download.`,
            'Guide: a syntax cheat sheet, how the layout works, the assignment week by week, and the limitations.',
          ],
        },
        { kind: 'h3', text: `${EXAMPLES.length} example diagrams` },
        { kind: 'ol', items: EXAMPLES.map((e) => `${e.title}: ${e.blurb}`) },
        { kind: 'h3', text: 'Themes and export' },
        {
          kind: 'ul',
          items: [
            `${themes.length} diagram themes: ${themes.join(', ')}, or Auto, which follows the page's light or dark mode.`,
            'Export as SVG (standalone, with the theme inside) or PNG at twice the size, copy the SVG, or make a share link that carries the diagram in the address.',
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
            ['On the Editor tab, pick an example in the Example menu, or type your own flowchart starting with ', { code: 'flowchart TD' }, ' (or LR, BT, RL).'],
            'Open "Layout options" to change the direction, any step of the layout, the edge style, the gaps or the theme, and watch the metrics strip.',
            'Open Pipeline to see what each stage did, or Diff to compare two versions.',
            'Export the result, or press "Share link" to copy an address that opens the same diagram.',
          ],
        },
        { kind: 'h3', text: 'A worked example: one more edge' },
        {
          kind: 'p',
          text: [
            'Pick "CI/CD pipeline" in the Example menu. It flows left to right, from a git push through lint, tests and a build to staging and production. Add the line ',
            { code: EXAMPLE_EDGE },
            ` at the end of the source: the diagram is laid out again at once. The new edge skips the build layer, so the engine adds dummy nodes to carry it across the layers between, and the metrics strip counts them. Now set Direction to TB and Theme to Blueprint in Layout options: the same diagram is drawn top to bottom on a dark blue background. Open the Pipeline tab to see the dummy nodes and how the sweeps reordered each layer.`,
          ],
        },
      ],
    },
    {
      heading: 'Sign-in and what is stored',
      blocks: [
        {
          kind: 'ul',
          items: [
            'There is no sign-in and no server: the parser, the layout and the benchmark run in your browser.',
            'Your last diagram, the two diff versions, the options and the theme are kept in this browser\'s storage, so they are there when you come back. Nothing is sent anywhere.',
            'A share link carries the diagram in the part of the address after #, which is not sent to any server.',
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
            'Only flowcharts, and only the syntax in the Guide: no Markdown labels, icons, shape metadata or click handlers.',
            'Subgraphs are laid out as fixed boxes, so a densely connected subgraph can come out wider than dagre or ELK would draw it.',
            'Crossings are counted per subgraph on the layered graph; edges into subgraphs and self-loops are not in that count.',
            'Text is measured in the browser, so an exported SVG opened where the theme\'s font is missing can look a little tight or loose.',
            'Very large graphs (thousands of nodes) would be slow: one step uses a simple method that is instant for diagrams people write by hand.',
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
            'Built from the 2026-10-18 idea "Build Your Own Diagram Layout Engine" in ',
            { href: IDEAS_URL, text: 'pisanuw/daily-project-ideas' },
            ', a five-week classroom assignment. It was prompted by a Hacker News thread about a themeable Mermaid renderer, where people mostly asked for readable large diagrams and for visual diffs.',
          ],
        },
        { kind: 'p', text: ['The source code is in ', { href: SOURCE_URL, text: 'the diagram-layout-engine folder of pisanuw/claude-built-apps on GitHub' }, '.'] },
      ],
    },
  ],
  back: { href: '#editor', text: 'Back to the editor' },
};
