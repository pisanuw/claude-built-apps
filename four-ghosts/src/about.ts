/**
 * The words of the introduction on the main page and of the About page
 * (#about). Counts and names are read from the core, so they follow it.
 */
import type { AboutContent, IntroContent } from './aboutPage';
import { GHOST_IDS, GHOST_META, STRATEGIES } from './core/ghosts';
import { LINEUPS } from './core/experiment';
import { MAZES } from './core/maze';
import { FREE_PLAY_ID, SCENARIOS } from './core/scenarios';

export const APP_NAME = 'Four Ghosts, Four Targets';
export const ABOUT_HREF = '#about';
export const SOURCE_URL = 'https://github.com/pisanuw/claude-built-apps/tree/main/four-ghosts';
export const IDEAS_URL = 'https://github.com/pisanuw/daily-project-ideas';

/** What the deploy's analytics script (scripts/site-analytics.mjs) sends. */
export const ANALYTICS_NOTE =
  'Visits are counted by HintWise\'s own analytics, without cookies: which page was opened and for how long, the sites of links followed, and script errors. Nothing is sent when your browser asks for Global Privacy Control or Do Not Track.';

const LESSONS = SCENARIOS.filter((s) => s.id !== FREE_PLAY_ID);
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const count = (n: number): string => WORDS[n] ?? String(n);
const Count = (n: number): string => count(n).replace(/^./, (c) => c.toUpperCase());

export const INTRO: IntroContent = {
  paragraphs: [
    `A teaching lab for game-AI and introductory AI courses: it shows how the four ghosts of the 1980 arcade maze game pick their moves. Each one aims at its own target tile and takes the exit closest to it, and the lab draws every target, exit and distance, one tick at a time.`,
    `Inside: ${count(MAZES.length)} mazes, ${count(LESSONS.length)} lesson scenarios (in the Scenario menu on the Maze tab), a greedy-versus-search experiment and the rules written out. To start, pick "1. One decision, by hand" in the Scenario menu and press "Next decision". No sign-in; everything runs in your browser.`,
  ],
  about: { href: ABOUT_HREF, text: `About ${APP_NAME}` },
};

export const ABOUT: AboutContent = {
  title: `About ${APP_NAME}`,
  heading: `About ${APP_NAME}`,
  lede: 'How four one-line rules make a chase, drawn step by step so that you can check each decision by hand.',
  sections: [
    {
      heading: 'What it is',
      blocks: [
        {
          kind: 'p',
          text: 'The ghosts in the 1980 arcade maze game do not search for paths. Each one has a target tile. At every tile it lists the exits it may take (never straight back), measures the straight-line distance from each exit to its target, and takes the shortest; a tie goes to up, then left, then down, then right. Each ghost chooses its target in a different way, and that alone gives the four of them four personalities.',
        },
        {
          kind: 'p',
          text: 'This lab runs those rules on an original maze with original characters, and draws what each ghost is thinking: its target tile, its candidate exits and the distances it compared. It is a lab, not the game: there are no dots, fruit, lives or score, and you cannot win.',
        },
      ],
    },
    {
      heading: 'Who it is for',
      blocks: [
        {
          kind: 'ul',
          items: [
            'Instructors of game-AI and introductory AI courses, who want a lecture demonstration of rule-based agents against search.',
            'Students in those courses, who can work a decision on paper and then check it in the lab, tick by tick.',
          ],
        },
      ],
    },
    {
      heading: "What's inside",
      blocks: [
        { kind: 'h3', text: 'Three tabs' },
        {
          kind: 'ul',
          items: [
            'Maze: the simulation, with play from 0.1× to 2× speed, a step one tick forward or back (30 seconds of history), "Next decision" to stop at the next real choice, overlays for every target, and a Ghost cam that lists one ghost\'s next and last decision as a table.',
            'Greedy vs search: seeded games against a computer-steered runner, comparing lineups of ghosts on captures per minute, time to the first capture and how bunched the ghosts are.',
            'The rules: the decision rule as pseudo-code, the four targets, the overflow bug, the modes, the speeds and what this lab simplifies.',
          ],
        },
        { kind: 'h3', text: `The ${count(GHOST_IDS.length)} ghosts` },
        {
          kind: 'table',
          label: 'The four ghosts and their chase targets',
          head: ['Ghost', 'Chase target'],
          rows: GHOST_IDS.map((id) => [GHOST_META[id].name, GHOST_META[id].rule]),
        },
        { kind: 'h3', text: `${Count(MAZES.length)} mazes` },
        {
          kind: 'ul',
          items: MAZES.map((m) =>
            m.id === MAZES[0].id ? `${m.name}, with a ghost house and a slow tunnel.` : `${m.name}, small enough to trace by hand.`,
          ),
        },
        { kind: 'h3', text: `${Count(LESSONS.length)} lesson scenarios, and free play` },
        {
          kind: 'p',
          text: 'Each scenario sets up one situation and lists, under the Scenario menu, what to do and what to look for.',
        },
        { kind: 'ol', items: LESSONS.map((s) => s.title.replace(/^\d+\.\s*/, '')) },
        { kind: 'h3', text: 'Ways to steer the ghosts and the runner' },
        {
          kind: 'ul',
          items: [
            `Each ghost can use the target-tile rule or a shortest path: ${STRATEGIES.map((s) => s.label).join(', ')}.`,
            `The experiment compares ${LINEUPS.map((l) => l.label.replace(/^Four/, 'four')).join(', ')}, and a custom lineup of your own.`,
            'The runner can be on autopilot, steered with the arrow keys, WASD or the on-screen pad, driven to a clicked tile, or made to stand still (Shift-click puts it on a tile).',
            'A toggle switches the overflow bug on and off: in the original code, "four tiles ahead" of a runner facing up was also four tiles to the left.',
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
            'Open the Maze tab (it is the first one) and pick a scenario in the Scenario menu.',
            'Read the steps listed under the menu.',
            'Press "Next decision" to stop each time a ghost has a real choice, or Play to watch. The ghost cards and the Ghost cam say what each ghost aimed at and why it turned.',
            'Turn the overflow bug or the candidate distances on and off, or switch a ghost to BFS or A*, and compare.',
            'For numbers over many games, open "Greedy vs search", choose the lineups and run them.',
          ],
        },
        { kind: 'h3', text: 'A worked example: one decision, by hand' },
        {
          kind: 'p',
          text: 'Pick "1. One decision, by hand". The tracing maze opens with only the Chaser out, heading left toward the tile (3, 5), and the runner standing still at (7, 9). Before stepping, list the Chaser\'s exits at (3, 5): the tile to its right is excluded, because a ghost never turns straight back. Work out the squared distance from each remaining exit to the runner\'s tile: two of them tie at 41. Press "Next decision": the Chaser goes up, because on a tie the order is up, left, down, right.',
        },
      ],
    },
    {
      heading: 'Sign-in and what is stored',
      blocks: [
        {
          kind: 'ul',
          items: [
            'There is no sign-in and no server: the simulation and the experiments run in your browser (the experiments in a background worker).',
            'The only thing kept is your choice of light or dark mode, in this browser.',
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
            'Only the first level\'s timings and speeds are modelled.',
            'Ghosts decide when they arrive at a tile; the arcade decides one tile ahead. They leave the house on a timer instead of dot counters.',
            'The experiment plays against one computer-steered runner, so its results are a demonstration, not a benchmark: a person plays differently.',
            'Capture is a same-tile check, so a ghost and the runner can occasionally pass through each other.',
            'The Rules tab lists every simplification.',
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
            'Built from idea 2026-10-09 n1 in ',
            { href: IDEAS_URL, text: 'pisanuw/daily-project-ideas' },
            '. The targeting rules, tie-break order, schedule and speeds follow two published write-ups of the arcade game, named at the end of the Rules tab. The maze, names, colours and graphics are original.',
          ],
        },
        { kind: 'p', text: ['The source code is in ', { href: SOURCE_URL, text: 'the four-ghosts folder of pisanuw/claude-built-apps on GitHub' }, '.'] },
      ],
    },
  ],
  back: { href: '#maze', text: 'Back to the maze' },
};
